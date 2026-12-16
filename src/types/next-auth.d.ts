import type { UserRole } from "@/generated/prisma/client";
import type { DefaultSession } from "next-auth";

/** Add `id` and `role` to the session/user and JWT types. */
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
    } & DefaultSession["user"];
  }

  interface User {
    role: UserRole;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid: string;
    role: UserRole;
    /**
     * Epoch ms of the original sign-in. Our own claim because Auth.js re-stamps `iat` every time it
     * re-issues the cookie, so `iat` cannot say when the person actually signed in.
     */
    signedInAt?: number;
  }
}
