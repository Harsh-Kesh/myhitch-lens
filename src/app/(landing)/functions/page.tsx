import { offeredPrices } from "@/lib/lensPrices";

import { FunctionsView } from "./FunctionsView";

// The plan prices are read from Lens's database on each visit (NexBoard can change them), as /pricing does.
export const dynamic = "force-dynamic";

export default async function FunctionsPage() {
  return <FunctionsView prices={await offeredPrices()} />;
}
