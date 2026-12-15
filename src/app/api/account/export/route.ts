import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { exportAccountData } from "@/lib/accountData";

export const dynamic = "force-dynamic";

/** The signed-in person's own data as a JSON download (Profile > Your data). */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: { "cache-control": "no-store" } });
  const data = await exportAccountData(session.user.id);
  if (!data) return NextResponse.json({ error: "Account not found." }, { status: 404, headers: { "cache-control": "no-store" } });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="lens-account-${day}.json"`,
      "cache-control": "no-store",
    },
  });
}
