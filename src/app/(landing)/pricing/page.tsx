import { offeredPrices } from "@/lib/lensPrices";
import { payPerArticleOn } from "@/lib/publishPackages";

import { PricingView } from "./PricingView";

// The prices are read from Lens's database on each visit (NexBoard can change them).
export const dynamic = "force-dynamic";

export default async function PricingPage() {
  return <PricingView prices={await offeredPrices()} perArticle={payPerArticleOn()} />;
}
