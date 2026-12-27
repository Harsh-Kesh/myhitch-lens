import { adProducts, articleFees, offeredPrices } from "@/lib/lensPrices";
import { payPerArticleOn } from "@/lib/publishPackages";

import { PricingView } from "./PricingView";

// The prices are read from Lens's database on each visit (NexBoard can change them).
export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const [prices, fees, ads] = await Promise.all([offeredPrices(), articleFees(), adProducts()]);
  return <PricingView prices={prices} fees={payPerArticleOn() ? fees : null} ads={ads} />;
}
