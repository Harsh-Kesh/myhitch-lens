-- Staff now join a university by invitation only (lib/institutions.ts autoJoin). Accounts a staff domain added on its
-- own, still as plain staff, go back to being plain authors/readers: their membership is set removed (not deleted),
-- and an invitation from the university brings it back. Students, invited people, and anyone given another role keep theirs.
UPDATE "InstitutionMember"
SET "removedAt" = CURRENT_TIMESTAMP
WHERE "joinedVia" = 'domain' AND "role" = 'staff' AND "removedAt" IS NULL;
