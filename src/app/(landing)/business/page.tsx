import { auth } from "@/auth";
import { getPlanCode } from "@/lib/entitlements";
import { offeredPrices } from "@/lib/lensPrices";

import { BusinessView } from "./BusinessView";

// The prices are read from Lens's database on each visit (NexBoard can change them), as /pricing does.
export const dynamic = "force-dynamic";

export default async function BusinessPage() {
  const session = await auth().catch(() => null);
  const staff = session?.user.role === "editor" || session?.user.role === "admin";
  // Someone already on Lens Business is shown the way to their page, not a second checkout.
  const onBusiness = !!session?.user && !staff && (await getPlanCode(session.user.id).catch(() => "free")) === "business";
  return <BusinessView prices={await offeredPrices()} onBusiness={onBusiness} />;
}
