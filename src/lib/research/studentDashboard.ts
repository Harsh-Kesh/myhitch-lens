import "server-only";

import type { HealthCheck } from "@/lib/research/health";
import { resolveMembership, type Membership } from "@/lib/institutions";
import { institutionOpen } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import { aiAllowanceFor } from "@/lib/research/allowance";
import type { AiAllowance } from "@/lib/research/access";
import { myPortfolio, opportunityBoard } from "@/lib/research/career";
import { eventsFor, listMentors, type EventView } from "@/lib/research/community";
import { guideForChecks, nextStepFor, percentDone, portfolioChecklist, stageOf, type NextStep, type PaperStage, type PortfolioItem } from "@/lib/research/dashboardRules";
import { guideBySlug } from "@/lib/research/guides";
import { parseSections } from "@/lib/research/papers";
import { sectionWords } from "@/lib/research/render";
import { templateById } from "@/lib/research/templates";

/**
 * Everything the student dashboard shows, for a student member of an open institution: their papers and where each
 * stands, deadlines, feedback, what to do next, peer reviews, published work, opportunities, a guide and the portfolio.
 */

export interface DashPaper {
  id: string;
  title: string;
  templateName: string;
  role: "owner" | "coauthor";
  ownerName: string;
  stage: PaperStage;
  words: number;
  targetWords: number;
  score: number | null;
  /** The latest report ran after the last edit. */
  scoreFresh: boolean;
  dueAt: string | null;
  supervisors: string[];
  openFeedback: number;
  suggestions: number;
  hasDeclaration: boolean;
  references: number;
  updatedAt: string;
  next: NextStep;
  topIssues: { id: string; title: string; summary: string; status: string }[];
  article: { id: string; slug: string; status: string; views: number; publishedAt: string | null } | null;
  award: string | null;
}

export interface TodoItem {
  kind: "returned" | "suggestions" | "due" | "overdue" | "approved" | "changes" | "submitting" | "peer_review" | "challenge" | "mentor" | "declaration";
  text: string;
  href: string;
  /** Sorting: lower first. */
  rank: number;
}

export interface StudentDashboardData {
  name: string;
  username: string;
  institution: { name: string; slug: string };
  department: string | null;
  allowance: AiAllowance;
  papers: DashPaper[];
  /** The paper to continue: the most recently edited one still in the student's hands, else the latest. */
  current: DashPaper | null;
  todo: TodoItem[];
  deadlines: { paperId: string; title: string; dueAt: string; overdue: boolean; days: number }[];
  peer: { toReview: { paperId: string; title: string; author: string }[]; given: number; helpful: number; points: number };
  contributor: { points: number; tier: string };
  published: { articleId: string; slug: string; title: string; views: number; publishedAt: string | null; paperId: string | null; award: string | null }[];
  events: EventView[];
  opportunities: { id: string; title: string; platform: string; category: string | null }[];
  interest: { articleTitle: string; organisation: string | null; purpose: string }[];
  mentors: { userId: string; name: string; topics: string[]; department: string | null; match: boolean }[];
  guide: { slug: string; title: string; summary: string; minutes: number; reason: string };
  portfolio: { items: PortfolioItem[]; percent: number; public: boolean; username: string };
}

const DAY = 24 * 3600_000;

/** The student's membership when they are a student of an open institution (joining by email domain first), else null. */
export async function studentMembership(userId: string): Promise<Membership | null> {
  const m = await resolveMembership(userId);
  return m && m.role === "student" && institutionOpen(m.institution.status) ? m : null;
}

export async function studentDashboard(userId: string, m: Membership, now = new Date()): Promise<StudentDashboardData> {
  const [user, department, rows, allowance, events, portfolio, board, mentorRows, myReviews, toReviewRows, myMentorRequests] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { displayName: true, username: true } }),
    m.departmentId ? prisma.department.findUnique({ where: { id: m.departmentId }, select: { name: true } }) : Promise.resolve(null),
    prisma.researchPaper.findMany({
      where: { OR: [{ ownerId: userId }, { members: { some: { userId, role: "coauthor" } } }] },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        paperType: true,
        status: true,
        sections: true,
        dueAt: true,
        aiDeclaredAt: true,
        updatedAt: true,
        award: true,
        ownerId: true,
        owner: { select: { displayName: true } },
        article: { select: { id: true, slug: true, status: true, viewsCount: true, publishedAt: true } },
        members: { where: { role: { in: ["supervisor", "co_supervisor"] } }, select: { userId: true, user: { select: { displayName: true } } } },
        healthReports: { orderBy: { createdAt: "desc" }, take: 1, select: { score: true, checks: true, createdAt: true } },
        comments: { where: { status: "open", parentId: null, authorId: { not: userId } }, select: { suggestion: true } },
        _count: { select: { references: true } },
      },
    }),
    aiAllowanceFor(userId, now),
    eventsFor(userId),
    myPortfolio(userId),
    opportunityBoard(userId),
    listMentors(userId),
    prisma.peerReview.findMany({ where: { reviewerId: userId }, select: { helpful: true, pointsAwarded: true } }),
    prisma.researchPaper.findMany({
      where: { circle: { members: { some: { userId } } }, ownerId: { not: userId }, peerReviews: { none: { reviewerId: userId } } },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { id: true, title: true, owner: { select: { displayName: true } } },
    }),
    prisma.mentorRequest.findMany({
      where: { fromUserId: userId, status: "accepted", answeredAt: { gte: new Date(now.getTime() - 14 * DAY) } },
      orderBy: { answeredAt: "desc" },
      take: 3,
      select: { toUser: { select: { displayName: true } } },
    }),
  ]);

  // The supervisor's latest decision on each paper: "Returned for changes: …" or "Approved: …". Only comments written by one of
  // the paper's supervisors count, so a co-author can't fake a decision by typing the same words.
  const decisions = rows.length
    ? await prisma.paperComment.findMany({
        where: { paperId: { in: rows.map((r) => r.id) }, parentId: null, OR: [{ body: { startsWith: "Returned for changes:" } }, { body: { startsWith: "Approved:" } }] },
        orderBy: { createdAt: "desc" },
        select: { paperId: true, body: true, authorId: true },
      })
    : [];
  const lastDecision = new Map<string, string>();
  const supervisorsOf = new Map(rows.map((r) => [r.id, new Set(r.members.map((m) => m.userId))]));
  for (const d of decisions) {
    if (!lastDecision.has(d.paperId) && d.authorId && supervisorsOf.get(d.paperId)?.has(d.authorId)) lastDecision.set(d.paperId, d.body);
  }

  const papers: DashPaper[] = rows.map((r) => {
    const template = templateById(r.paperType);
    const sections = parseSections(r.sections);
    const wordsOf = new Map(sections.map((s) => [s.id, sectionWords(s.html)]));
    const words = [...wordsOf.values()].reduce((n, w) => n + w, 0);
    const emptyRequired = template.sections.filter((t) => t.required && !(wordsOf.get(t.id) ?? 0)).map((t) => t.heading);
    const targetWords = template.sections.reduce((n, t) => n + (t.minWords ?? 0), 0);
    const report = r.healthReports[0] ?? null;
    const scoreFresh = Boolean(report && report.createdAt >= new Date(r.updatedAt.getTime() - 60_000));
    const returned = r.status === "draft" && (lastDecision.get(r.id) ?? "").startsWith("Returned for changes:");
    const stage = stageOf(r.status, r.article?.status ?? null, returned);
    const checks = report && Array.isArray(report.checks) ? (report.checks as unknown as HealthCheck[]) : [];
    const topIssues = [...checks.filter((c) => c.status === "fail"), ...checks.filter((c) => c.status === "warn")]
      .filter((c) => c.id !== "readiness")
      .slice(0, 3)
      .map((c) => ({ id: c.id, title: c.title, summary: c.summary, status: c.status }));
    const openFeedback = r.comments.length;
    return {
      id: r.id,
      title: r.title || "Untitled paper",
      templateName: template.name,
      role: r.ownerId === userId ? "owner" : "coauthor",
      ownerName: r.owner.displayName,
      stage,
      words,
      targetWords,
      score: report?.score ?? null,
      scoreFresh,
      dueAt: r.dueAt?.toISOString() ?? null,
      supervisors: r.members.map((x) => x.user.displayName),
      openFeedback,
      suggestions: r.comments.filter((c) => c.suggestion).length,
      hasDeclaration: Boolean(r.aiDeclaredAt),
      references: r._count.references,
      updatedAt: r.updatedAt.toISOString(),
      next: nextStepFor({
        stage,
        words,
        emptyRequired,
        references: r._count.references,
        openFeedback,
        hasSupervisor: r.members.length > 0,
        hasDeclaration: Boolean(r.aiDeclaredAt),
        freshScore: scoreFresh ? (report?.score ?? null) : null,
      }),
      topIssues,
      article: r.article ? { id: r.article.id, slug: r.article.slug, status: r.article.status, views: r.article.viewsCount, publishedAt: r.article.publishedAt?.toISOString() ?? null } : null,
      award: r.award,
    };
  });

  // The paper to continue: one waiting on the student first (returned, changes asked, approved, unfinished submission),
  // then the draft edited most recently (papers come newest first, and the sort keeps that order within a stage).
  const urgency: Partial<Record<PaperStage, number>> = { returned: 0, changes: 1, approved: 2, submitting: 3, draft: 4 };
  const current = papers.filter((p) => urgency[p.stage] !== undefined).sort((x, y) => urgency[x.stage]! - urgency[y.stage]!)[0] ?? papers[0] ?? null;

  // Deadlines: papers still being worked on, soonest first.
  const deadlines = papers
    .filter((p) => p.dueAt && p.stage !== "published" && p.stage !== "rejected")
    .map((p) => {
      const due = new Date(p.dueAt!);
      const days = Math.ceil((due.getTime() - now.getTime()) / DAY);
      return { paperId: p.id, title: p.title, dueAt: p.dueAt!, overdue: due < now, days };
    })
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const paperHref = (id: string, tab: string) => `/research/${id}?tab=${tab}`;
  const todo: TodoItem[] = [];
  for (const p of papers) {
    if (p.stage === "returned") todo.push({ kind: "returned", text: `Your supervisor returned "${p.title}" with changes to make.`, href: paperHref(p.id, "feedback"), rank: 1 });
    if (p.stage === "changes") todo.push({ kind: "changes", text: `Changes were requested on "${p.title}" before it can be published.`, href: `/submit?draft=${p.article?.id ?? ""}`, rank: 1 });
    if (p.stage === "submitting") todo.push({ kind: "submitting", text: `Finish submitting "${p.title}".`, href: `/submit?draft=${p.article?.id ?? ""}`, rank: 2 });
    if (p.stage === "approved") todo.push({ kind: "approved", text: `"${p.title}" is approved: send it to publishing.`, href: paperHref(p.id, "publish"), rank: 2 });
    if (p.suggestions > 0 && (p.stage === "draft" || p.stage === "returned")) {
      todo.push({ kind: "suggestions", text: `${p.suggestions} suggested edit${p.suggestions === 1 ? "" : "s"} to accept or decline on "${p.title}".`, href: paperHref(p.id, "feedback"), rank: 3 });
    }
    if (p.role === "owner" && !p.hasDeclaration && p.words > 0 && (p.stage === "draft" || p.stage === "returned")) {
      todo.push({ kind: "declaration", text: `Add the AI use declaration to "${p.title}".`, href: paperHref(p.id, "integrity"), rank: 6 });
    }
  }
  for (const d of deadlines) {
    if (d.overdue) todo.push({ kind: "overdue", text: `"${d.title}" was due ${-d.days === 0 ? "today" : `${-d.days} day${-d.days === 1 ? "" : "s"} ago`}.`, href: paperHref(d.paperId, "write"), rank: 0 });
    else if (d.days <= 7) todo.push({ kind: "due", text: `"${d.title}" is due ${d.days <= 0 ? "today" : `in ${d.days} day${d.days === 1 ? "" : "s"}`}.`, href: paperHref(d.paperId, "write"), rank: 1 });
  }
  for (const r of toReviewRows) todo.push({ kind: "peer_review", text: `Review "${r.title || "Untitled paper"}" by ${r.owner.displayName} for your circle.`, href: paperHref(r.id, "peer"), rank: 4 });
  for (const e of events) {
    if (e.kind !== "challenge" || !e.endsAt || e.myEntry) continue;
    const days = Math.ceil((new Date(e.endsAt).getTime() - now.getTime()) / DAY);
    if (days >= 0 && days <= 14) todo.push({ kind: "challenge", text: `The "${e.title}" challenge closes in ${days} day${days === 1 ? "" : "s"}.`, href: "/research/events", rank: 5 });
  }
  for (const r of myMentorRequests) todo.push({ kind: "mentor", text: `${r.toUser.displayName} accepted your mentor request. Their email is on the Mentors page.`, href: "/research/mentors", rank: 5 });
  todo.sort((a, b) => a.rank - b.rank);

  // Mentors whose topics match the student's keywords come first.
  const keywords = new Set(
    (
      await prisma.researchPaper.findMany({ where: { id: { in: papers.filter((p) => p.role === "owner").map((p) => p.id) } }, select: { keywords: true } })
    ).flatMap((r) => r.keywords.map((k) => k.toLowerCase())),
  );
  const mentors = mentorRows
    .filter((x) => x.userId !== userId)
    .map((x) => ({ ...x, match: x.topics.some((t) => [...keywords].some((k) => t.toLowerCase().includes(k) || k.includes(t.toLowerCase()))) }))
    .sort((a, b) => Number(b.match) - Number(a.match))
    .slice(0, 3);

  // Published work: the student's own published articles, with the paper's certificate where it came from the Studio.
  const publishedArticles = await prisma.article.findMany({
    where: { authorId: userId, status: "published" },
    orderBy: { publishedAt: "desc" },
    take: 10,
    select: { id: true, slug: true, title: true, viewsCount: true, publishedAt: true, researchPaper: { select: { id: true, award: true } } },
  });

  const guideChecks = current && current.scoreFresh ? current.topIssues.map((i) => ({ id: i.id, status: i.status })) : [];
  const slug = guideForChecks(guideChecks);
  const g = guideBySlug(slug) ?? guideBySlug("research-question")!;
  const reason = guideChecks.length && current?.topIssues[0] ? `Suggested because of "${current.topIssues[0].title}" in your latest health report.` : current ? "A good next read for your paper." : "Start here before you choose a topic.";

  const items = portfolio
    ? portfolioChecklist({
        avatarUrl: portfolio.avatarUrl,
        bio: portfolio.bio,
        education: portfolio.education,
        skills: portfolio.skills,
        orcidId: portfolio.orcidId,
        portfolioPublic: portfolio.portfolioPublic,
        publications: portfolio.publications.length,
      })
    : [];

  return {
    name: user?.displayName ?? "",
    username: user?.username ?? "",
    institution: { name: m.institution.name, slug: m.institution.slug },
    department: department?.name ?? null,
    allowance,
    papers,
    current,
    todo,
    deadlines,
    peer: {
      toReview: toReviewRows.map((r) => ({ paperId: r.id, title: r.title || "Untitled paper", author: r.owner.displayName })),
      given: myReviews.length,
      helpful: myReviews.filter((r) => r.helpful).length,
      points: myReviews.reduce((n, r) => n + r.pointsAwarded, 0),
    },
    contributor: { points: portfolio?.contributorPoints ?? 0, tier: portfolio?.contributorTier ?? "" },
    published: publishedArticles.map((a) => ({
      articleId: a.id,
      slug: a.slug,
      title: a.title,
      views: a.viewsCount,
      publishedAt: a.publishedAt?.toISOString() ?? null,
      paperId: a.researchPaper?.id ?? null,
      award: a.researchPaper?.award ?? null,
    })),
    events: events.slice(0, 4),
    opportunities: board.listed.slice(0, 4).map((o) => ({ id: o.id, title: o.title, platform: o.platform, category: o.category })),
    interest: board.interest.slice(0, 3).map((i) => ({ articleTitle: i.articleTitle, organisation: i.organisation, purpose: i.purpose })),
    mentors,
    guide: { slug: g.slug, title: g.title, summary: g.summary, minutes: g.minutes, reason },
    portfolio: { items, percent: percentDone(items), public: portfolio?.portfolioPublic ?? false, username: user?.username ?? "" },
  };
}
