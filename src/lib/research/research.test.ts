import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildBibliography,
  fromCrossref,
  fromOpenAlex,
  makeCiteKey,
  normalizeDoi,
  parseBibtex,
  parseName,
  parseReferenceFile,
  parseRis,
  sanitizeRef,
  type RefData,
  type StoredReference,
} from "./citations";
import { guideForChecks, nextStepFor, percentDone, portfolioChecklist, stageOf, stageStep, type NextStepInput } from "./dashboardRules";
import { citationsCheck, figuresCheck, readinessScore, statementsCheck, structureCheck, type HealthCheck } from "./health";
import { latexToMathml } from "./math";
import { countWords, renderPaper, sanitizeSectionHtml, sectionWords, type PaperDoc } from "./render";
import { templateById } from "./templates";

const smith: RefData = {
  type: "article",
  authors: [{ family: "Smith", given: "Jane Anne" }, { family: "Lee", given: "Kim" }],
  title: "Sleep and memory in students",
  container: "Journal of Learning",
  year: "2020",
  volume: "12",
  issue: "3",
  pages: "45-67",
  doi: "10.1000/jl.2020.12",
};
const brown: RefData = { type: "book", authors: [{ family: "Brown", given: "Ann" }, { family: "Cole", given: "B" }, { family: "Dye", given: "C" }], title: "Research methods", year: "2018", publisher: "Example Press", edition: "2nd" };
const refs: StoredReference[] = [
  { key: "smith2020", data: smith },
  { key: "brown2018", data: brown },
];

describe("citations", () => {
  it("normalizes DOIs", () => {
    assert.equal(normalizeDoi("https://doi.org/10.1000/ABC.1."), "10.1000/ABC.1");
    assert.equal(normalizeDoi("doi: 10.12345/x-y"), "10.12345/x-y");
    assert.equal(normalizeDoi("not a doi"), undefined);
  });

  it("parses names in both orders and keeps particles", () => {
    assert.deepEqual(parseName("Smith, Jane"), { family: "Smith", given: "Jane" });
    assert.deepEqual(parseName("Ludwig van Beethoven"), { family: "van Beethoven", given: "Ludwig" });
    assert.deepEqual(parseName("{World Health Organization}"), { literal: "World Health Organization" });
  });

  it("formats APA entries and in-text citations", () => {
    const bib = buildBibliography(refs, "apa", ["smith2020", "brown2018"]);
    assert.equal(bib.entries[0].key, "brown2018"); // alphabetical
    assert.match(bib.entries[1].html, /^Smith, J\. A\., &amp; Lee, K\. \(2020\)\. Sleep and memory in students\. <i>Journal of Learning<\/i>, <i>12<\/i>\(3\), 45–67\. https:\/\/doi\.org\/10\.1000\/jl\.2020\.12$/);
    assert.equal(bib.cite(["smith2020"]), "(Smith &amp; Lee, 2020)");
    assert.equal(bib.cite(["brown2018", "smith2020"]), "(Brown et al., 2018; Smith &amp; Lee, 2020)");
    assert.equal(bib.cite(["nope"]), "(?nope)");
  });

  it("numbers IEEE and Vancouver by first citation", () => {
    const ieee = buildBibliography(refs, "ieee", ["brown2018", "smith2020"]);
    assert.equal(ieee.cite(["smith2020"]), "[2]");
    assert.match(ieee.entries[0].html, /^\[1\] A\. Brown, B\. Cole, and C\. Dye, <i>Research methods<\/i>/);
    assert.match(ieee.entries[1].html, /"Sleep and memory in students," <i>Journal of Learning<\/i>, vol\. 12, no\. 3, pp\. 45–67, 2020, doi: 10\.1000/);
    const van = buildBibliography(refs, "vancouver", ["smith2020", "brown2018"]);
    assert.equal(van.cite(["brown2018", "smith2020"]), "(1, 2)");
    assert.match(van.entries[0].html, /^1\. Smith JA, Lee K\. Sleep and memory in students\. Journal of Learning\. 2020;12\(3\):45-67\. doi:10\.1000/);
  });

  it("adds a/b to same-author same-year works", () => {
    const two: StoredReference[] = [
      { key: "a", data: { ...smith, title: "Alpha" } },
      { key: "b", data: { ...smith, title: "Beta" } },
    ];
    const bib = buildBibliography(two, "harvard", []);
    assert.equal(bib.cite(["a", "b"]), "(Smith and Lee, 2020a; Smith and Lee, 2020b)");
  });

  it("formats MLA and Chicago", () => {
    const mla = buildBibliography(refs, "mla", []);
    assert.match(mla.entries[1].html, /^Smith, Jane Anne, and Kim Lee\. "Sleep and memory in students\." <i>Journal of Learning<\/i>, vol\. 12, no\. 3, 2020, pp\. 45–67\./);
    assert.equal(mla.cite(["smith2020"]), "(Smith and Lee)");
    const chi = buildBibliography(refs, "chicago", []);
    assert.equal(chi.cite(["brown2018"]), "(Brown, Cole, and Dye 2018)");
    assert.match(chi.entries[1].html, /^Smith, Jane Anne, and Kim Lee\. 2020\. "Sleep and memory in students\." <i>Journal of Learning<\/i> 12 \(3\): 45–67\./);
  });

  it("escapes HTML in reference fields", () => {
    const bib = buildBibliography([{ key: "x", data: { ...smith, title: "<script>alert(1)</script>" } }], "apa", []);
    assert.doesNotMatch(bib.entries[0].html, /<script>/);
  });

  it("parses BibTeX with nested braces and accents", () => {
    const items = parseBibtex(`@article{smith2020,
      author = {Smith, Jane and Jos{\\'e} Garc{\\'\\i}a},
      title = {The {DNA} of learning},
      journal = "Nature",
      year = 2020, pages = {1--10}, doi = {https://doi.org/10.1000/abc}
    }
    @comment{ignore me}
    @inproceedings{conf1, title={A talk}, booktitle={Proc. X}, year={2019}, author={Lee, K}}`);
    assert.equal(items.length, 2);
    assert.equal(items[0].key, "smith2020");
    assert.equal(items[0].data.title, "The DNA of learning");
    assert.equal(items[0].data.authors[1].given, "José");
    assert.equal(items[0].data.pages, "1–10");
    assert.equal(items[0].data.doi, "10.1000/abc");
    assert.equal(items[1].data.type, "conference");
  });

  it("parses RIS", () => {
    const items = parseRis("TY  - JOUR\nAU  - Smith, Jane\nAU  - Lee, Kim\nTI  - Sleep\nJO  - J Learn\nPY  - 2020/01/02\nSP  - 4\nEP  - 9\nDO  - 10.1000/x\nER  - \nTY  - BOOK\nTI  - Methods\nPB  - Press\nER  - ");
    assert.equal(items.length, 2);
    assert.equal(items[0].data.year, "2020");
    assert.equal(items[0].data.pages, "4–9");
    assert.equal(items[1].data.type, "book");
  });

  it("detects the import format", () => {
    assert.equal(parseReferenceFile('[{"type":"article-journal","title":"T","author":[{"family":"A","given":"B"}],"issued":{"date-parts":[[2021]]}}]').format, "csl");
    assert.equal(parseReferenceFile("TY  - JOUR\nTI  - X\nER  -").format, "ris");
    assert.equal(parseReferenceFile("@book{k, title={X}}").format, "bibtex");
    assert.equal(parseReferenceFile("hello").format, null);
  });

  it("maps Crossref and OpenAlex records", () => {
    const cr = fromCrossref({ type: "journal-article", title: ["Deep sleep"], author: [{ family: "Ng", given: "A" }], "container-title": ["Sleep"], issued: { "date-parts": [[2019, 4]] }, DOI: "10.5/zz", volume: "3", page: "1-2" });
    assert.equal(cr?.title, "Deep sleep");
    assert.equal(cr?.year, "2019");
    const oa = fromOpenAlex({ display_name: "Graphs", publication_year: 2022, doi: "https://doi.org/10.9999/g", type: "article", authorships: [{ author: { display_name: "Ada Lovelace" } }], primary_location: { source: { display_name: "J Graphs" } }, biblio: { volume: "1", issue: null, first_page: "5", last_page: "9" } });
    assert.equal(oa?.doi, "10.9999/g");
    assert.equal(oa?.authors[0].family, "Lovelace");
    assert.equal(oa?.pages, "5–9");
  });

  it("makes unique citation keys", () => {
    const taken = new Set<string>();
    const k1 = makeCiteKey(smith, taken);
    taken.add(k1);
    const k2 = makeCiteKey(smith, taken);
    assert.equal(k1, "smith2020sleep");
    assert.equal(k2, "smith2020sleepb");
  });

  it("sanitizes stored references", () => {
    assert.equal(sanitizeRef({ title: "" }), null);
    const r = sanitizeRef({ type: "bogus", title: "T", url: "javascript:alert(1)", authors: [{ family: "A" }, "x"] });
    assert.equal(r?.type, "article");
    assert.equal(r?.url, undefined);
    assert.equal(r?.authors.length, 1);
  });
});

describe("render", () => {
  const doc: PaperDoc = {
    title: "Sleep",
    abstract: "We studied sleep.",
    keywords: ["sleep"],
    citationStyle: "apa",
    references: refs,
    figures: [
      { id: "f1", kind: "figure", label: "model", caption: "The model", imageUrl: "https://example.com/a.png" },
      { id: "t1", kind: "table", label: "results", caption: "Results", rows: [["Group", "Mean"], ["A", "3.2"]] },
    ],
    sections: [
      { id: "introduction", heading: "Introduction", html: "<p>Sleep matters [@smith2020, p. 4].[^A footnote.] As [fig:model] shows, $x^2$ grows.</p><p>[[fig:model]]</p>" },
      { id: "results", heading: "Results", html: "<p>See [tab:results] and [@ghost]. It cost $5 and $10.</p><p>$$\\frac{a}{b}$$</p>" },
    ],
  };

  it("renders citations, footnotes, maths and figures", () => {
    const r = renderPaper(doc);
    assert.match(r.bodyHtml, /\(Smith &amp; Lee, 2020, p\. 4\)/);
    assert.match(r.bodyHtml, /<sup class="paper-fn-ref"><a href="#fn-1"/);
    assert.match(r.bodyHtml, /<a class="paper-figref" href="#fig-model">Figure 1<\/a>/);
    assert.match(r.bodyHtml, /<figure class="paper-figure" id="fig-model"><img src="https:\/\/example.com\/a.png"/);
    assert.match(r.bodyHtml, /<msup><mi>x<\/mi><mn>2<\/mn><\/msup>/);
    assert.match(r.bodyHtml, /<mfrac>/);
    assert.match(r.bodyHtml, /\$5 and \$10/); // money is not maths
    assert.match(r.bodyHtml, /Table 1/);
    assert.deepEqual(r.missingKeys, ["ghost"]);
    assert.deepEqual(r.uncitedKeys, ["brown2018"]);
    assert.deepEqual(r.unplacedFigures, ["results"]);
    assert.equal(r.equations, 1);
    assert.match(r.referencesHtml, /<li id="ref-smith2020">/);
    assert.match(r.footnotesHtml, /A footnote\./);
  });

  it("sanitizes editor HTML", () => {
    const html = sanitizeSectionHtml('<p onclick="x()">Hi <script>bad()</script><a href="javascript:x">l</a><a href="https://a.b/?q=1&amp;r=2">ok</a><img src=x onerror=y> <b>b</b></p>');
    assert.equal(html, '<p>Hi <a>l</a><a href="https://a.b/?q=1&amp;r=2" rel="noopener noreferrer nofollow" target="_blank">ok</a> <b>b</b></p>');
    assert.equal(sanitizeSectionHtml("a <scr<script>ipt>x"), "a ipt&gt;x");
  });

  it("counts words without tokens", () => {
    assert.equal(countWords("It's a well-known fact."), 4);
    assert.equal(sectionWords("<p>One two [@smith2020] three [^not counted here] $x$.</p>"), 4);
  });
});

describe("math", () => {
  it("converts common LaTeX", () => {
    assert.match(latexToMathml("\\sqrt[3]{x}"), /<mroot><mrow><mi>x<\/mi><\/mrow><mrow><mn>3<\/mn><\/mrow><\/mroot>/);
    assert.match(latexToMathml("\\alpha \\leq \\beta"), /<mi>α<\/mi><mo>≤<\/mo><mi>β<\/mi>/);
    assert.match(latexToMathml("\\sum_{i=1}^{n} i", true), /display="block".*<munderover><mo largeop="true"/);
    assert.match(latexToMathml("\\text{mean} = \\bar{x}"), /<mtext>mean<\/mtext>.*<mover accent="true">/);
  });

  it("never passes markup through", () => {
    const out = latexToMathml("<img src=x onerror=alert(1)> \\unknown{a}");
    assert.doesNotMatch(out, /<img/);
    assert.match(out, /<mtext>\\unknown<\/mtext>/);
  });
});

describe("health checks", () => {
  const template = templateById("imrad");
  const empty: PaperDoc = { title: "", abstract: "", keywords: [], citationStyle: "apa", references: [], figures: [], sections: [{ id: "introduction", heading: "Introduction", html: "" }] };

  it("fails a paper with missing parts", () => {
    const s = structureCheck(empty, template);
    assert.equal(s.status, "fail");
    assert.ok(s.items.some((i) => i.includes("Add a title")));
    assert.ok(s.items.some((i) => i.includes('"Methods" is empty')));
  });

  it("flags citations with no reference", () => {
    const c = citationsCheck({ ...empty, sections: [{ id: "introduction", heading: "Introduction", html: "<p>[@nobody]</p>" }] });
    assert.equal(c.status, "fail");
  });

  it("checks figures and statements", () => {
    const f = figuresCheck({ ...empty, figures: [{ id: "1", kind: "figure", label: "a", caption: "" }] });
    assert.equal(f.status, "fail");
    const st = statementsCheck({ ...empty, sections: [{ id: "declarations", heading: "Declarations", html: "<p>Ethics approval was granted. No funding. The authors declare no conflict of interest. Data are available on request.</p>" }] }, template);
    assert.equal(st.status, "pass");
  });

  it("scores readiness without counting the AI-text signal", () => {
    const checks: HealthCheck[] = [
      { id: "ai_text", title: "", status: "fail", summary: "", items: [] },
      { id: "structure", title: "", status: "fail", summary: "", items: [] },
      { id: "figures", title: "", status: "warn", summary: "", items: [] },
    ];
    assert.equal(readinessScore(checks), Math.round(100 - 12 * 1.3 - 4 * 0.8));
  });
});

describe("reference lookups", () => {
  it("accepts valid ISBNs only", async () => {
    const { normalizeIsbn } = await import("@/lib/research/literature");
    assert.equal(normalizeIsbn("978-0-19-953556-9"), "9780199535569");
    assert.equal(normalizeIsbn("0-19-953556-6"), "0199535566");
    assert.equal(normalizeIsbn("0-19-953556-5"), null);
    assert.equal(normalizeIsbn("0306406152"), "0306406152");
    assert.equal(normalizeIsbn("080442957X"), "080442957X");
    assert.equal(normalizeIsbn("9780199535560"), null);
    assert.equal(normalizeIsbn("abc"), null);
  });

  it("finds a DOI inside a link", async () => {
    const { doiFromUrl } = await import("@/lib/research/literature");
    assert.equal(doiFromUrl("https://doi.org/10.1038/s41586-020-2649-2"), "10.1038/s41586-020-2649-2");
    assert.equal(doiFromUrl("https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0123456"), "10.1371/journal.pone.0123456");
    assert.equal(doiFromUrl("https://example.com/blog/post"), undefined);
    assert.equal(doiFromUrl("https://example.com/%E0%A4%A"), undefined);
  });
});

describe("student dashboard rules", () => {
  it("places a paper on its way to publication", () => {
    assert.equal(stageOf("draft", null, false), "draft");
    assert.equal(stageOf("draft", null, true), "returned");
    assert.equal(stageOf("in_review", null, false), "with_supervisor");
    assert.equal(stageOf("approved", null, false), "approved");
    assert.equal(stageOf("sent", "draft", false), "submitting");
    assert.equal(stageOf("sent", "institution_review", false), "university_review");
    assert.equal(stageOf("sent", "in_review", false), "lens_review");
    assert.equal(stageOf("sent", "scheduled", false), "lens_review");
    assert.equal(stageOf("sent", "changes_requested", false), "changes");
    assert.equal(stageOf("sent", "published", false), "published");
    assert.equal(stageOf("sent", "rejected", false), "rejected");
    assert.equal(stageOf("sent", null, false), "draft", "sent without an article (deleted) falls back");
    assert.equal(stageStep("draft"), 0);
    assert.equal(stageStep("with_supervisor"), 1);
    assert.equal(stageStep("university_review"), 2);
    assert.equal(stageStep("lens_review"), 3);
    assert.equal(stageStep("published"), 4);
  });

  it("picks one next step in the right order", () => {
    const base: NextStepInput = { stage: "draft", words: 900, emptyRequired: [], references: 6, openFeedback: 0, hasSupervisor: true, hasDeclaration: true, freshScore: 85 };
    assert.equal(nextStepFor({ ...base, words: 0, emptyRequired: ["Introduction"] }).label, "Start writing");
    assert.equal(nextStepFor({ ...base, openFeedback: 2 }).tab, "feedback");
    assert.equal(nextStepFor({ ...base, emptyRequired: ["Methods", "Results"] }).label, "Write: Methods");
    assert.equal(nextStepFor({ ...base, references: 0 }).tab, "references");
    assert.equal(nextStepFor({ ...base, freshScore: null }).tab, "health");
    assert.equal(nextStepFor({ ...base, freshScore: 45 }).label, "Fix the health report issues");
    assert.equal(nextStepFor({ ...base, hasDeclaration: false }).tab, "integrity");
    assert.equal(nextStepFor({ ...base, hasSupervisor: false }).tab, "people");
    assert.equal(nextStepFor(base).label, "Send to your supervisor");
    assert.equal(nextStepFor({ ...base, stage: "returned" }).tab, "feedback");
    assert.equal(nextStepFor({ ...base, stage: "approved" }).tab, "publish");
    assert.equal(nextStepFor({ ...base, stage: "changes" }).inStudio, false);
    assert.equal(nextStepFor({ ...base, stage: "submitting" }).inStudio, false);
  });

  it("suggests the guide for the weakest check", () => {
    assert.equal(guideForChecks([]), "research-question");
    assert.equal(guideForChecks([{ id: "structure", status: "warn" }, { id: "citations", status: "fail" }]), "referencing", "a failure beats a warning");
    assert.equal(guideForChecks([{ id: "statements", status: "warn" }]), "ethics");
    assert.equal(guideForChecks([{ id: "readiness", status: "fail" }, { id: "methods", status: "pass" }]), "feedback");
  });

  it("measures the portfolio", () => {
    const empty = portfolioChecklist({ avatarUrl: null, bio: " ", education: null, skills: [], orcidId: null, portfolioPublic: false, publications: 0 });
    assert.equal(percentDone(empty), 0);
    const full = portfolioChecklist({ avatarUrl: "/uploads/a.png", bio: "Marine science", education: "BSc", skills: ["reefs"], orcidId: "0000-0002-1825-0097", portfolioPublic: true, publications: 1 });
    assert.equal(percentDone(full), 100);
    assert.equal(full.length, 7);
  });
});
