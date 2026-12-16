"use client";

import { SubmitEditor } from "../SubmitEditor";

/**
 * Write a standalone article (Independent Article Exchange): picked from a template, filed under the category
 * the author chooses, checked like every article, published on its own page and never placed in the magazine.
 */
export default function StandaloneSubmitPage() {
  return <SubmitEditor startFormat="standalone" />;
}
