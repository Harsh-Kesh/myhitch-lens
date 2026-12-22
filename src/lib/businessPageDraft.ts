/**
 * Turns the words the AI wrote for a company's page (lib/businessPageAi.ts draftPageCopy) into a laid-out magazine
 * page the company can then edit like any other. Plain data with no server imports.
 */

import { DESIGN_VERSION, newBlock, type Block, type PageDesign, type PageTheme } from "./businessPageDesign";

/** The words for a new page, as the AI writes them. */
export interface PageCopy {
  label: string;
  heading: string;
  intro: string;
  body: string;
  highlights: { title: string; text: string }[];
  stats: { value: string; label: string }[];
  points: string[];
  callout: { heading: string; text: string; buttonLabel: string };
}

/** A page in [theme] laid out from [copy]: only the parts the AI filled in become blocks. */
export function pageFromCopy(copy: PageCopy, theme: PageTheme): PageDesign {
  const blocks: Block[] = [];
  if (copy.label) blocks.push({ ...newBlock("label"), text: copy.label });
  blocks.push({ ...newBlock("heading"), text: copy.heading, size: "2xl" });
  if (copy.intro) blocks.push({ ...newBlock("text"), text: copy.intro, size: "lg" });
  blocks.push(newBlock("divider"));
  blocks.push({ ...newBlock("text"), text: copy.body, dropCap: true });
  if (copy.stats.length) blocks.push({ ...newBlock("stats"), items: copy.stats });
  if (copy.highlights.length) blocks.push({ ...newBlock("cards"), items: copy.highlights.map((h) => ({ ...h, url: null })), look: "filled" });
  if (copy.points.length) blocks.push({ ...newBlock("list"), items: copy.points, look: "check" });
  if (copy.callout.heading || copy.callout.text) {
    blocks.push({ ...newBlock("callout"), heading: copy.callout.heading, text: copy.callout.text, buttonLabel: copy.callout.buttonLabel, buttonUrl: "" });
  }
  return { version: DESIGN_VERSION, theme: structuredClone(theme), blocks };
}
