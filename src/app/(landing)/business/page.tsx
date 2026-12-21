import { offeredPrices } from "@/lib/lensPrices";

import { BusinessView } from "./BusinessView";

// The prices are read from Lens's database on each visit (NexBoard can change them), as /pricing does.
export const dynamic = "force-dynamic";

export default async function BusinessPage() {
  return <BusinessView prices={await offeredPrices()} />;
}
