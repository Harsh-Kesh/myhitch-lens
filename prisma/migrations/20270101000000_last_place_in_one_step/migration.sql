-- The last place of something limited, decided inside the database in one step: lock, count, take. Many people asking at
-- the same moment then wait for each other for a few milliseconds instead of several trips between Lens and the database,
-- and never get more places than there are. Called by lib/institutions.ts and lib/publicationOrders.ts.

-- A member place at an institution. 'joined' | 'full' | 'exists'. [p_limit] null = no limit. With an invitation, someone
-- who was removed comes back; without one (joining by domain) an existing row is left as it is.
CREATE OR REPLACE FUNCTION "lens_take_member_place"(
  p_id text, p_institution text, p_user text, p_limit integer, p_role text, p_department text, p_joined_via text, p_pending boolean, p_invite text
) RETURNS text LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  existing record;
  taken integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lens-members:' || p_institution));
  SELECT "removedAt" INTO existing FROM "InstitutionMember" WHERE "institutionId" = p_institution AND "userId" = p_user;
  IF FOUND AND p_invite IS NULL THEN RETURN 'exists'; END IF;
  IF p_limit IS NOT NULL AND (NOT FOUND OR existing."removedAt" IS NOT NULL) THEN
    SELECT count(*) INTO taken FROM "InstitutionMember" WHERE "institutionId" = p_institution AND "removedAt" IS NULL;
    IF taken >= p_limit THEN RETURN 'full'; END IF;
  END IF;
  INSERT INTO "InstitutionMember" ("id", "institutionId", "userId", "role", "departmentId", "joinedVia", "pendingApproval", "updatedAt")
  VALUES (p_id, p_institution, p_user, p_role::"InstitutionRole", p_department, p_joined_via, p_pending, now() AT TIME ZONE 'utc')
  ON CONFLICT ("institutionId", "userId") DO UPDATE SET
    "role" = excluded."role",
    "removedAt" = NULL,
    "pendingApproval" = false,
    "departmentId" = COALESCE(excluded."departmentId", "InstitutionMember"."departmentId"),
    "updatedAt" = excluded."updatedAt";
  IF p_invite IS NOT NULL THEN
    UPDATE "InstitutionInvite" SET "acceptedAt" = now() AT TIME ZONE 'utc' WHERE "id" = p_invite;
  END IF;
  RETURN 'joined';
END $$;

-- An advertisement's space in a magazine issue. 'approved' | 'full' | 'not_waiting'. The lock is the one
-- lib/publicationOrders.ts withIssueLock takes, so a payment that books a space at the same moment waits too.
CREATE OR REPLACE FUNCTION "lens_approve_ad"(p_booking text, p_month text, p_format text, p_capacity integer, p_hold_days integer, p_staff text)
RETURNS text LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  right_now timestamp := now() AT TIME ZONE 'utc';
  taken integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lens-ad:' || p_month || ':' || p_format));
  PERFORM 1 FROM "AdBooking" WHERE "id" = p_booking AND "status" = 'submitted';
  IF NOT FOUND THEN RETURN 'not_waiting'; END IF;
  SELECT count(*) INTO taken FROM "AdBooking"
  WHERE "issueMonth" = p_month AND "format" = p_format AND "id" <> p_booking
    AND ("status" = 'booked' OR ("status" = 'approved' AND "holdUntil" > right_now));
  IF taken >= p_capacity THEN RETURN 'full'; END IF;
  UPDATE "AdBooking" SET "status" = 'approved', "holdUntil" = right_now + make_interval(days => p_hold_days),
    "reviewedById" = p_staff, "reviewedAt" = right_now, "reviewNote" = NULL, "updatedAt" = right_now
  WHERE "id" = p_booking;
  RETURN 'approved';
END $$;

-- A paid advertisement takes its space: at once while its hold lasts, otherwise only if space is still free.
-- 'booked' | 'unallocated' | 'unchanged' (it was already dealt with). Safe to call again.
CREATE OR REPLACE FUNCTION "lens_book_paid_ad"(p_booking text, p_month text, p_format text, p_capacity integer)
RETURNS text LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  right_now timestamp := now() AT TIME ZONE 'utc';
  hold timestamp;
  taken integer;
  result text := 'booked';
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lens-ad:' || p_month || ':' || p_format));
  SELECT "holdUntil" INTO hold FROM "AdBooking" WHERE "id" = p_booking AND "status" = 'approved';
  IF NOT FOUND THEN RETURN 'unchanged'; END IF;
  IF hold IS NULL OR hold <= right_now THEN
    SELECT count(*) INTO taken FROM "AdBooking"
    WHERE "issueMonth" = p_month AND "format" = p_format AND "id" <> p_booking
      AND ("status" = 'booked' OR ("status" = 'approved' AND "holdUntil" > right_now));
    IF taken >= p_capacity THEN result := 'unallocated'; END IF;
  END IF;
  UPDATE "AdBooking" SET "status" = result::"AdBookingStatus", "updatedAt" = right_now WHERE "id" = p_booking;
  RETURN result;
END $$;

-- Only Lens's own connection may call them (Supabase lets its public API roles call new functions unless told not to).
DO $$
DECLARE
  fn text;
  api_role text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['lens_take_member_place(text, text, text, integer, text, text, text, boolean, text)', 'lens_approve_ad(text, text, text, integer, integer, text)', 'lens_book_paid_ad(text, text, text, integer)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || fn || ' FROM PUBLIC';
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE 'REVOKE ALL ON FUNCTION ' || fn || ' FROM ' || quote_ident(api_role);
      END IF;
    END LOOP;
  END LOOP;
END $$;
