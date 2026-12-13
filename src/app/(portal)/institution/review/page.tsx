import { institutionReviewQueue } from "@/lib/academicSubmission";

import { ReviewQueue } from "../ConsoleClient";
import { requirePage } from "../context";

export default async function InstitutionReviewPage() {
  const m = await requirePage("review");
  return <ReviewQueue items={await institutionReviewQueue(m)} />;
}
