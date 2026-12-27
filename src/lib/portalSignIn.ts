import "server-only";

import { Prisma, type UserRole } from "@/generated/prisma/client";

import { normalizeAbn } from "@/lib/abn";
import {
  loadPortalBusiness,
  loadPortalProfile,
  PortalDbError,
  type PortalBusiness,
  type PortalProfile,
} from "@/lib/portalDb";
import { prisma } from "@/lib/prisma";
import { syncVerification } from "@/lib/verification";

/** What Auth.js needs from a successful portal sign-in. */
export type PortalSignedInUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

/**
 * New accounts always start as "author" (see `resolveNewUserRole`). "editor"
 * and "admin" are never assignable through SSO: staff are promoted internally
 * (scripts/grantRole.ts).
 */

const MAX_USERNAME_ATTEMPTS = 8;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function toSignedIn(user: {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
}): PortalSignedInUser {
  return { id: user.id, name: user.displayName, email: user.email, role: user.role };
}

/** `jane.doe+x@example.com` → `jane_doe_x`. Lens usernames are lower-case [a-z0-9_]. */
function usernameBase(email: string, displayName: string | null): string {
  const local = email.split("@")[0] || displayName || "user";
  const base = local.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return (base || "user").slice(0, 24);
}

export async function uniqueUsername(email: string, displayName: string | null): Promise<string> {
  const base = usernameBase(email, displayName);
  for (let attempt = 0; attempt < MAX_USERNAME_ATTEMPTS; attempt++) {
    const suffix = attempt === 0 ? "" : `_${Math.floor(1000 + Math.random() * 9000)}`;
    const candidate = `${base}${suffix}`;
    const taken = await prisma.user.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new Error("Could not allocate a unique username.");
}

/**
 * Decide the role of a brand-new Lens user. Every new account is an author and
 * lands on the Author Dashboard, whatever the browser's intent hint or the
 * portal business status says. Existing accounts keep whatever role they
 * already have.
 */
function resolveNewUserRole(): { role: UserRole; org?: { name: string; abn: string | null } } {
  return { role: "author" };
}

/** Step 1 below: the portal profile, when it exists and its email is verified. Null (logged) refuses the sign-in. */
async function verifiedPortalProfile(auth0UserId: string): Promise<PortalProfile | null> {
  let profile: PortalProfile | null;
  try {
    profile = await loadPortalProfile(auth0UserId);
  } catch (error) {
    if (error instanceof PortalDbError) {
      console.error("[sso] portal unavailable during sign-in", { error: error.message });
      return null; // fail closed
    }
    throw error;
  }
  if (!profile) {
    console.error("[sso] no portal profile for ticket subject");
    return null;
  }
  if (!profile.emailVerified) {
    console.error("[sso] refusing sign-in: portal email not verified");
    return null;
  }
  return profile;
}

/**
 * Sign a portal-authenticated person into Lens: find, link or create the Lens
 * user for an Auth0 identity that has ALREADY been proven by a redeemed
 * ticket. Returns null (never throws) when sign-in must be refused; every
 * refusal is logged with an `[sso]` tag.
 *
 *  1. The portal profile must exist and its email must be verified.
 *  2. Already linked (PlatformIdentity.myhitchId)? → that user.
 *  3. A Lens user with the same verified email and NO identity yet? → link it,
 *     mark the email verified, and clear any password (pre-hijack defence: a
 *     squatter may have registered this email with a password they know).
 *     An email already linked to a DIFFERENT identity is refused, never
 *     overwritten.
 *  4. Otherwise create a new user (+ profile, wallet, rank, identity).
 *  5. A pending company invite for the verified email is activated (see
 *     `activatePendingInvite`) on every successful sign-in path.
 */
async function findLinkOrCreate(auth0UserId: string, profile: PortalProfile): Promise<PortalSignedInUser | null> {
  const email = profile.email.trim().toLowerCase();

  // 2. Already linked.
  const linked = await prisma.platformIdentity.findUnique({
    where: { myhitchId: auth0UserId },
    include: { user: true },
  });
  if (linked) {
    // The portal is the source of truth for the email: when it changed there (and is verified, checked above), Lens
    // follows, so notifications, invites and domain checks use the current address. Never onto an email another Lens
    // account already holds; that is logged and the old address kept.
    if (linked.user.email !== email && !linked.user.deletedAt) {
      try {
        const updated = await prisma.user.update({ where: { id: linked.user.id }, data: { email, emailVerified: new Date() } });
        return toSignedIn(updated);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        console.error("[sso] portal email changed to one another Lens account holds; keeping the old Lens email", { userId: linked.user.id });
      }
    }
    return toSignedIn(linked.user);
  }

  // 3. Same verified email.
  const byEmail = await prisma.user.findUnique({
    where: { email },
    include: { platformIdentity: true },
  });
  if (byEmail) {
    if (byEmail.platformIdentity) {
      console.error("[sso] refusing sign-in: email already linked to a different identity", {
        userId: byEmail.id,
      });
      return null;
    }
    try {
      const updated = await prisma.$transaction(async (tx) => {
        await tx.platformIdentity.create({ data: { userId: byEmail.id, myhitchId: auth0UserId } });
        return tx.user.update({
          where: { id: byEmail.id },
          data: { emailVerified: new Date(), passwordHash: null },
        });
      });
      return toSignedIn(updated);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Lost a race with a concurrent sign-in for the same identity.
      const winner = await prisma.platformIdentity.findUnique({
        where: { myhitchId: auth0UserId },
        include: { user: true },
      });
      return winner ? toSignedIn(winner.user) : null;
    }
  }

  // 4. New user.
  const decided = resolveNewUserRole();
  // Someone a company invited before they ever signed in starts as a reader, so
  // `activatePendingInvite` below can turn them into that company's member
  // (an author is never converted). If activation fails, `upgradeLegacyReader`
  // still makes them an author, as for anyone else.
  const invited = await prisma.orgInvite.findFirst({ where: { email, acceptedAt: null }, select: { id: true } });
  if (invited && !decided.org) decided.role = "reader";

  const displayName = profile.displayName?.trim() || email.split("@")[0] || "Member";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const created = await prisma.user.create({
        data: {
          username: await uniqueUsername(email, profile.displayName),
          email,
          emailVerified: new Date(),
          passwordHash: null,
          role: decided.role,
          displayName,
          profile: { create: {} },
          wallet: { create: {} },
          rank: { create: {} },
          platformIdentity: { create: { myhitchId: auth0UserId } },
          ...(decided.org
            ? {
                memberships: {
                  create: {
                    isAdmin: true,
                    orgRole: "owner",
                    org: { create: { name: decided.org.name, abn: decided.org.abn } },
                  },
                },
              }
            : {}),
        },
      });
      return toSignedIn(created);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Either this identity was just created by a concurrent request, or the
      // generated username collided. Re-check the identity, else retry.
      const winner = await prisma.platformIdentity.findUnique({
        where: { myhitchId: auth0UserId },
        include: { user: true },
      });
      if (winner) return toSignedIn(winner.user);
    }
  }
  console.error("[sso] could not create user after retries");
  return null;
}

/**
 * Join the company that invited this verified email, if any. Runs after every
 * successful sign-in so it also catches people who were invited AFTER they first
 * signed in. Never converts platform authors/editors/admins (their role stays),
 * never moves someone who already belongs to a company, and never creates an
 * owner (owners come only from an approved portal business).
 */
async function activatePendingInvite(user: PortalSignedInUser): Promise<PortalSignedInUser> {
  if (user.role !== "reader" && user.role !== "corporate") return user;
  const email = user.email.trim().toLowerCase();

  const invite = await prisma.orgInvite.findFirst({
    where: { email, acceptedAt: null },
    orderBy: { createdAt: "asc" },
  });
  if (!invite) return user;

  const alreadyInCompany = await prisma.orgMembership.findFirst({
    where: { userId: user.id },
    select: { id: true },
  });
  if (alreadyInCompany) return user;

  try {
    await prisma.$transaction([
      prisma.orgMembership.create({
        data: {
          orgId: invite.orgId,
          userId: user.id,
          orgRole: invite.orgRole,
          isAdmin: false,
          canWrite: invite.canWrite,
          canReview: invite.canReview,
          canMagazine: invite.canMagazine,
          canAnalytics: invite.canAnalytics,
        },
      }),
      prisma.user.update({ where: { id: user.id }, data: { role: "corporate" } }),
      prisma.orgInvite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } }),
    ]);
    return { ...user, role: "corporate" };
  } catch (error) {
    if (isUniqueViolation(error)) return user; // lost a race; membership already exists
    console.error("[sso] could not activate company invite", {
      error: error instanceof Error ? error.message : String(error),
    });
    return user; // sign-in itself still succeeds
  }
}

/**
 * Lens no longer has a Reader mode: everyone is an author, and admins can view
 * the app as author or admin. A legacy reader account is therefore upgraded to
 * author the next time they sign in (same effect as the old "Become an Author"
 * button: no approval, profile and history kept). Company members are already
 * "corporate" by now and are not touched.
 */
async function upgradeLegacyReader(user: PortalSignedInUser): Promise<PortalSignedInUser> {
  if (user.role !== "reader") return user;
  await prisma.user.update({ where: { id: user.id }, data: { role: "author" } });
  await syncVerification(user.id);
  return { ...user, role: "author" };
}

/** Countries Lens's profile form offers; a portal value is only copied if it matches one. */
const KNOWN_COUNTRIES = ["Australia", "New Zealand", "United Kingdom", "United States", "Canada", "Singapore"];

/**
 * Fill the author's profile from what they already entered when registering
 * with MYHitch Business, so they don't type it twice. It only ever FILLS EMPTY
 * fields (and a display name that is still the auto-generated default): anything
 * the person has written in Lens is never overwritten. Best effort: if the
 * portal is unreachable or has nothing, sign-in carries on unchanged.
 */
async function autofillFromPortal(user: PortalSignedInUser, loading: Promise<PortalBusiness | null>): Promise<PortalSignedInUser> {
  try {
    const business = await loading;
    if (!business) return user;

    const [row, profile] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: { displayName: true, username: true, email: true } }),
      prisma.profile.findUnique({ where: { userId: user.id }, select: { bio: true, website: true, country: true, abn: true } }),
    ]);
    if (!row) return user;

    const emailLocal = row.email.split("@")[0];
    const portalName = business.contactFullName?.trim() || business.tradingName?.trim() || business.legalEntityName?.trim();
    const stillDefaultName = row.displayName === row.username || row.displayName === emailLocal;

    const country = KNOWN_COUNTRIES.find((c) => c.toLowerCase() === business.countryOfRegistration?.trim().toLowerCase());
    const next = {
      bio: !profile?.bio?.trim() && business.businessDescription?.trim() ? business.businessDescription.trim().slice(0, 600) : undefined,
      website: !profile?.website?.trim() && business.website?.trim() ? business.website.trim() : undefined,
      country: !profile?.country?.trim() && country ? country : undefined,
      abn: !profile?.abn?.trim() && business.abn && (profile?.country || country) === "Australia" ? normalizeAbn(business.abn) : undefined,
    };
    const hasProfileChange = Object.values(next).some((v) => v !== undefined);

    if (hasProfileChange) {
      const data = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
      await prisma.profile.upsert({ where: { userId: user.id }, update: data, create: { userId: user.id, ...data } });
    }
    if (stillDefaultName && portalName && portalName !== row.displayName) {
      await prisma.user.update({ where: { id: user.id }, data: { displayName: portalName } });
      return { ...user, name: portalName };
    }
    return user;
  } catch (error) {
    console.error("[sso] profile autofill skipped", { error: error instanceof Error ? error.message : String(error) });
    return user;
  }
}

/**
 * A company member who was removed before removal reset the role is left as
 * "corporate" with no company. Make them an author again (their work is kept).
 */
async function releaseOrphanCorporate(user: PortalSignedInUser): Promise<PortalSignedInUser> {
  if (user.role !== "corporate") return user;
  const member = await prisma.orgMembership.findFirst({ where: { userId: user.id }, select: { id: true } });
  if (member) return user;
  await prisma.user.updateMany({ where: { id: user.id, role: "corporate" }, data: { role: "author" } });
  return { ...user, role: "author" };
}

export async function signInPortalUser(auth0UserId: string): Promise<PortalSignedInUser | null> {
  const profile = await verifiedPortalProfile(auth0UserId);
  if (!profile) return null;
  // Read while the account is looked up; autofillFromPortal handles a failure (this only keeps it from being unhandled).
  const business = loadPortalBusiness(profile.profileId);
  business.catch(() => {});
  const user = await findLinkOrCreate(auth0UserId, profile);
  if (!user) return null;
  const upgraded = await releaseOrphanCorporate(await upgradeLegacyReader(await activatePendingInvite(user)));
  return autofillFromPortal(upgraded, business);
}
