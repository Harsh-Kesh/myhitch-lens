import { offeredPrices } from "@/lib/lensPrices";

import { FunctionsView } from "./FunctionsView";

// Section 02 shows the plan prices from Lens's database (NexBoard can change them), as /pricing does.
export const dynamic = "force-dynamic";

export default async function FunctionsPage() {
  return <FunctionsView prices={await offeredPrices()} />;
}
