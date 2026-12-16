/**
 * Research Studio guides: short how-tos for students, written for Lens. Client-safe.
 */

export interface GuideBlock {
  heading: string;
  text?: string[];
  bullets?: string[];
}

export interface Guide {
  slug: string;
  title: string;
  summary: string;
  minutes: number;
  blocks: GuideBlock[];
}

export const GUIDES: Guide[] = [
  {
    slug: "research-question",
    title: "Writing a research question",
    summary: "Turn a broad interest into a question you can actually answer.",
    minutes: 4,
    blocks: [
      {
        heading: "Start broad, then narrow",
        text: [
          "Most projects start as a topic (\"social media and sleep\"). A research question says exactly what you will find out: who, what, where, when, and how you'll know.",
          "Narrow by population (first-year university students), place (in Australia), time (during exam periods) and outcome (hours of sleep, sleep quality).",
        ],
      },
      {
        heading: "Check it with FINER",
        bullets: [
          "Feasible: can you get the data or sources in the time you have?",
          "Interesting: to you, your supervisor and your field.",
          "Novel: does it add something, even a new place or group?",
          "Ethical: would it pass your institution's ethics review?",
          "Relevant: does the answer matter to anyone?",
        ],
      },
      {
        heading: "Match the question to the method",
        bullets: [
          "\"How much / how many / is there a difference\": usually quantitative (surveys, experiments, existing data).",
          "\"How / why do people experience…\": usually qualitative (interviews, focus groups, document analysis).",
          "\"Does X cause Y\": needs an experiment or a careful design; a survey shows association, not cause.",
        ],
      },
      { heading: "In the Studio", text: ["The Topic refiner in the Assistant tab suggests focused versions of your idea and explains the trade-offs. Choose and reword one yourself."] },
    ],
  },
  {
    slug: "imrad",
    title: "Structuring a research paper (IMRaD)",
    summary: "What goes in the Introduction, Methods, Results and Discussion, and what doesn't.",
    minutes: 5,
    blocks: [
      { heading: "Introduction", bullets: ["The problem and why it matters.", "What is known, with citations.", "The gap your study fills.", "Your question or aim, stated plainly at the end."] },
      { heading: "Methods", bullets: ["Design, participants or materials, and how they were chosen.", "Procedure and measures, in enough detail for someone to repeat it.", "How you analysed the data (name tests and software).", "Ethics approval and consent, if people took part."] },
      { heading: "Results", bullets: ["Findings in the order of your questions.", "Full statistics (test, value, degrees of freedom, p, effect size).", "Tables and figures with captions, each referred to in the text.", "No interpretation yet: save it for the Discussion."] },
      { heading: "Discussion", bullets: ["What the results mean for your question.", "How they compare with earlier studies.", "Limitations, honestly.", "Implications and what should come next."] },
      { heading: "Common mistakes", bullets: ["Methods written as a story instead of a recipe.", "Results repeated in the Discussion without interpretation.", "A conclusion that claims more than the data show."] },
    ],
  },
  {
    slug: "literature-review",
    title: "Writing a literature review",
    summary: "Synthesise sources by theme instead of summarising them one by one.",
    minutes: 5,
    blocks: [
      { heading: "Search systematically", bullets: ["List your key concepts and their synonyms.", "Search more than one index (the Literature finder covers OpenAlex, Crossref and Semantic Scholar).", "Record your search terms, dates and what you included and excluded."] },
      { heading: "Read with a purpose", text: ["For each source note its question, method, findings and limitations. The Summarise tool helps you decide whether a source is relevant; always read the source itself before you cite it."] },
      { heading: "Organise by theme", text: ["Group studies that agree, disagree or use different approaches. Each paragraph should make a point about the literature, supported by several sources, rather than describing one paper."] },
      { heading: "Find the gap", text: ["End by showing what the literature doesn't yet answer. That gap is the reason for your study."] },
    ],
  },
  {
    slug: "referencing",
    title: "Citing, referencing and avoiding plagiarism",
    summary: "When to cite, how to paraphrase, and how the Studio formats references for you.",
    minutes: 4,
    blocks: [
      { heading: "Cite whenever you use someone else's", bullets: ["Ideas, findings, data, figures or theories.", "Words: put exact words in quotation marks and cite with a page number.", "Common knowledge in your field needs no citation; when unsure, cite."] },
      { heading: "Paraphrase properly", text: ["Read the passage, close it, write the idea in your own words and structure, then check against the original and cite it. Changing a few words is still plagiarism."] },
      { heading: "In the Studio", bullets: ["Add sources by DOI, from the Literature finder, or import BibTeX, RIS or CSL-JSON from Zotero, Mendeley or EndNote.", "Cite with the Cite button: it inserts [@key].", "Pick APA, Harvard, MLA, IEEE, Chicago or Vancouver; the reference list is built for you.", "The health report checks every citation has a reference, DOIs exist, and nothing cited has been retracted."] },
    ],
  },
  {
    slug: "abstract",
    title: "Writing an abstract",
    summary: "A complete, accurate summary in 150 to 300 words.",
    minutes: 3,
    blocks: [
      { heading: "Four parts", bullets: ["Purpose: the problem and your question.", "Method: what you did, briefly.", "Results: the main findings, with key numbers.", "Conclusion: what it means."] },
      { heading: "Tips", bullets: ["Write it last, once you know your findings.", "No citations, abbreviations or new information.", "Keep to the word limit; the Studio counts it for you.", "Keywords should be terms a database searcher would use, not words already in your title."] },
    ],
  },
  {
    slug: "statistics",
    title: "Reporting statistics",
    summary: "What to report for common tests so readers can check your results.",
    minutes: 4,
    blocks: [
      { heading: "Always report", bullets: ["The test used and why.", "The statistic, degrees of freedom and exact p value (p = .032; p < .001 for very small values, never p = .000).", "An effect size with a confidence interval where possible.", "Descriptives: means and standard deviations, or counts and percentages."] },
      { heading: "Examples", bullets: ["t test: t(48) = 2.31, p = .025, d = 0.65.", "Chi-square: χ²(2, N = 120) = 7.4, p = .025, V = .25.", "Correlation: r(98) = .32, p = .001.", "Regression: report the model fit (R², F) and each predictor's B, SE and p."] },
      { heading: "Check consistency", text: ["Sample sizes should add up across tables and text, percentages should total 100, and the Discussion should match the Results. The health report's methods check looks for these."] },
    ],
  },
  {
    slug: "using-ai",
    title: "Using AI responsibly in research",
    summary: "What AI can help with, what it can't, and how to declare it.",
    minutes: 4,
    blocks: [
      { heading: "Good uses", bullets: ["Narrowing a topic and testing a question.", "Planning an outline.", "Explaining a method or test you're learning.", "Feedback on tone and clarity of your own sentences.", "Checking your abstract covers each part."] },
      { heading: "Not acceptable", bullets: ["Having AI write sections you submit as your own.", "Citing sources an AI suggested without finding and reading them: AI tools can invent references. The Studio's literature finder only returns real records.", "Putting confidential data or participants' information into AI tools."] },
      { heading: "Declare it", text: ["Every paper in the Studio carries an AI use declaration. The tools you used are listed automatically; you add a sentence or two on how you used them. Your supervisor sees the same declaration."] },
      { heading: "About AI detectors", text: ["Detectors estimate whether text reads as AI-generated and are often wrong. The Studio shows the estimate only as a signal for your supervisor to discuss with you; it never decides anything on its own."] },
    ],
  },
  {
    slug: "ethics",
    title: "Ethics approval and consent",
    summary: "When research needs ethics approval and what to write in your paper.",
    minutes: 3,
    blocks: [
      { heading: "When you need approval", text: ["Research with people (surveys, interviews, observation), their data, or animals usually needs approval from your institution's human research ethics committee before you start. Ask your supervisor early."] },
      { heading: "What to write", bullets: ["The committee and approval number.", "How consent was obtained.", "How data are stored and kept confidential.", "\"Not applicable\" with a reason when no approval was needed (for example, a review of published literature)."] },
      { heading: "Other statements", bullets: ["Funding: who paid for the work, or that it had no specific funding.", "Conflicts of interest: anything that could be seen to influence you.", "Data availability: where readers can get your data, or why they can't."] },
    ],
  },
  {
    slug: "feedback",
    title: "Working with supervisor and peer feedback",
    summary: "Use comments and suggested edits to improve the paper.",
    minutes: 3,
    blocks: [
      { heading: "Read everything first", text: ["Read all the comments before changing anything; several may point at the same underlying problem."] },
      { heading: "In the Studio", bullets: ["Accept a suggested edit to put it into the text, or decline it with a reply saying why.", "Resolve comments you've dealt with; they stay in the feedback history.", "Save a version before big changes so you can compare or go back.", "Run the health report again before sending the paper back."] },
      { heading: "Giving peer reviews", text: ["Be specific and kind: name what works and why, then the most important improvements. Reviews the author marks helpful earn you Contributor Score points."] },
    ],
  },
];

export function guideBySlug(slug: string): Guide | null {
  return GUIDES.find((g) => g.slug === slug) ?? null;
}
