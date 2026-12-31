import { z } from "zod";
import type {
  BriefCitation,
  BriefConfidence,
  BriefConfidenceLevel,
  BriefDisagreement,
  BriefEvidenceCluster,
  BriefEvidenceKind,
  BriefPriority,
  BriefProblemSignal,
  BriefProvenance,
  BriefQuoteRef,
  BriefRepoReference,
  BriefRequirement,
  BriefUserNeed,
  FeatureBrief,
} from "./types.ts";
import { cosineSimilarity, embedText, stemWord } from "./semantic.ts";

/**
 * Deterministic, extractive evidence-to-brief engine.
 *
 * It never calls a network service and never writes free-form claims. Every
 * evidence-backed sentence is selected from a collected source, and every
 * citation must come from a real source supplied by the worker/API layer.
 * Candidate requirements are clearly labelled proposals, not commitments.
 */
export const BRIEF_ENGINE_VERSION = "library-extract-v1";
export const BRIEF_SOURCE_LIMIT = 12;
const MAX_SIGNALS = 6;
const MAX_NEEDS = 5;
const MAX_REQUIREMENTS = 5;
const MAX_DISAGREEMENTS = 6;

export interface BriefSourceInput {
  /** Stable worker-side identity, e.g. `story:12` or `feedback:ab12cd34`. */
  id: string;
  kind: BriefEvidenceKind;
  title: string;
  /** Body used for retrieval and exact quote extraction. */
  body: string;
  sourceName: string;
  sourceKind?: string;
  url?: string;
  publishedAt?: string | null;
  authors?: string[];
  topics?: string[];
  provenance?: BriefProvenance[];
  clusterKeys?: string[];
  saved?: boolean;
  dismissed?: boolean;
  scope?: BriefCitation["scope"];
}

export interface FeatureBriefInput {
  topic: string;
  sources: BriefSourceInput[];
  totalStories: number;
  totalFeedback: number;
  generatedAt?: string;
  briefId?: string;
}

interface RepoModule {
  id: string;
  name: string;
  keywords: string;
  fact: string;
  opportunityTitle: string;
  opportunity: string;
  files: BriefRepoReference[];
  acceptanceCriteria: string[];
}

/**
 * Curated repo facts, kept next to the engine so the fallback is auditable and
 * cannot claim capabilities that are not in the repository.
 */
export const REPO_GROUNDING: RepoModule[] = [
  {
    id: "reader",
    name: "Reader, notes & summaries",
    keywords:
      "reader article summary summarize abstract full text local ai citation bibtex export notes",
    fact: "The reader opens selected stories with original text, on-demand readable article extraction, cached source-only summaries, personal notes, BibTeX, and HTML/Markdown export.",
    opportunityTitle: "Connect reader evidence to saved feature briefs",
    opportunity:
      "Add a reading-side action that sends a story, its readable excerpt, or a personal note into a feature brief as cited evidence.",
    files: [
      {
        path: "src/components/StoryReader.tsx",
        note: "Reader tabs, source links, notes, summary controls and project actions.",
      },
      {
        path: "shared/summary.ts",
        note: "Source-only summary contracts, depth settings and input limits.",
      },
      {
        path: "src/lib/article.ts",
        note: "On-demand readable article retrieval used before summarization.",
      },
    ],
    acceptanceCriteria: [
      "A reader action adds the selected story or note as a citation without fetching a new external source from React.",
      "The saved brief preserves the source URL, excerpt and provenance after reload.",
    ],
  },
  {
    id: "trails",
    name: "Evidence-linked research trails",
    keywords:
      "trail citation citations provenance evidence version code follow-up arxiv github semantic scholar",
    fact: "Research trails pin arXiv paper versions, extract explicit GitHub code links, and store labeled follow-up citation evidence with manual link controls.",
    opportunityTitle: "Feed trail evidence into brief clustering",
    opportunity:
      "Treat pinned versions, code links, and citation follow-ups from existing research trails as clusterable evidence inputs when drafting a brief.",
    files: [
      {
        path: "shared/trail.ts",
        note: "Exact arXiv/GitHub identity rules and version diffing.",
      },
      {
        path: "server/trails/service.ts",
        note: "Serialized trail refresh and citation evidence collection.",
      },
      {
        path: "src/components/ResearchTrail.tsx",
        note: "Trail evidence, version comparison and manual link UI.",
      },
    ],
    acceptanceCriteria: [
      "Trail evidence appears in a brief only with its recorded relation and source URL.",
      "Missing or failed trail checks do not fabricate evidence or overwrite prior observations.",
    ],
  },
  {
    id: "discovery",
    name: "Search & topic discovery",
    keywords:
      "search find discover topic follow query feed source platform library semantic filter relevant browse",
    fact: "Fieldnotes combines local hybrid semantic/keyword search with followed topics and clearly separated live discovery providers.",
    opportunityTitle: "Seed brief topics from local search and followed topics",
    opportunity:
      "Let a followed topic or local library search prefill a feature-brief question while keeping evidence retrieval scoped to collected records.",
    files: [
      {
        path: "shared/semantic.ts",
        note: "Local embeddings, stemming, cosine similarity and hybrid RRF search.",
      },
      {
        path: "server/topics.ts",
        note: "Followed topics and upstream discovery provider orchestration.",
      },
      {
        path: "src/components/SearchAndFollow.tsx",
        note: "Library vs. live search scope and topic follow controls.",
      },
    ],
    acceptanceCriteria: [
      "Brief topic suggestions disclose whether they search collected records or live platforms.",
      "Draft evidence retrieval uses the same deterministic lexical/semantic primitives without React-side fetches.",
    ],
  },
  {
    id: "library",
    name: "Library triage & ranking",
    keywords:
      "saved read dismiss bookmark feedback ranking personal notes triage list triage",
    fact: "Stories keep personal read/saved/dismissed state, notes, explicit thumbs feedback and deterministic relevance ranking with transparent score reasons.",
    opportunityTitle: "Expose saved and dismissed signals in brief evidence",
    opportunity:
      "Use explicit save and feedback state to prioritize matching evidence while keeping dismissed stories out of brief citations.",
    files: [
      {
        path: "server/store.ts",
        note: "Story grouping, personal state and SQLite persistence.",
      },
      {
        path: "shared/ranking.ts",
        note: "Deterministic relevance and feedback weighting.",
      },
      {
        path: "src/components/StoryList.tsx",
        note: "Story cards, save/read/dismiss/feedback actions.",
      },
    ],
    acceptanceCriteria: [
      "Dismissed stories are excluded from brief evidence and citations.",
      "Explicit saves or feedback can affect ranking only when shown transparently in the brief.",
    ],
  },
  {
    id: "feedback",
    name: "Local feedback intake",
    keywords:
      "feedback suggestion request bug ui source survey form local log users needs pain",
    fact: "The feedback dialog stores up to 30 categorized suggestions locally in the shared preferences store and can export them as JSON.",
    opportunityTitle: "Turn local feedback entries into searchable brief evidence",
    opportunity:
      "Index stored feedback messages alongside collected stories so explicit user requests can support problem signals and user-needs sections.",
    files: [
      {
        path: "shared/feedback.ts",
        note: "Feedback history and preference size limits.",
      },
      {
        path: "src/components/FeedbackModal.tsx",
        note: "Feedback categories, local save and JSON export.",
      },
      {
        path: "server/routes/preferences.ts",
        note: "Shared preference storage available to both runtimes.",
      },
    ],
    acceptanceCriteria: [
      "Matching feedback appears as a distinct citation kind with category and timestamp.",
      "Brief draft states when no feedback matched instead of implying user research was conducted.",
    ],
  },
  {
    id: "briefs",
    name: "Feature brief workspace",
    keywords:
      "brief feature requirements ticket roadmap evidence edit save promote export",
    fact: "Feature briefs draft structured, cited requirements from collected evidence, persist edits in SQLite, and promote selected requirements to draft tickets without external writes.",
    opportunityTitle: "Extend saved briefs with export and ticket tracking",
    opportunity:
      "Build on the persisted brief and draft-ticket records with Markdown/JSON export, side-by-side revision comparison, or local ticket status tracking.",
    files: [
      {
        path: "shared/feature-brief.ts",
        note: "Deterministic evidence retrieval, clustering, extraction and fallback.",
      },
      {
        path: "server/routes/briefs.ts",
        note: "Brief draft, edit, promotion and ticket API routes.",
      },
      {
        path: "src/components/FeatureBriefs.tsx",
        note: "Brief composer, structured view, editor and ticket promotion UI.",
      },
    ],
    acceptanceCriteria: [
      "Exports preserve citation ids, provenance and the distinction between evidence and proposals.",
      "Promoted tickets remain draft/proposed until a person explicitly acts outside the app.",
    ],
  },
  {
    id: "data",
    name: "Dual-runtime storage & backups",
    keywords:
      "sqlite backup export import data storage schema migration html markdown persistence browser server",
    fact: "Browser SQLite WASM snapshots and Node SQLite both run additive migrations over one schema, with backup import validation and JSON/HTML/Markdown exports.",
    opportunityTitle: "Add brief-specific backup and migration checks",
    opportunity:
      "Include saved briefs and draft tickets in backup validation tests and offer a portable Markdown/JSON brief export.",
    files: [
      {
        path: "server/storage/schema.sql",
        note: "Shared additive SQLite schema.",
      },
      {
        path: "server/storage/migrate-schema.ts",
        note: "In-place additive migration for existing libraries.",
      },
      {
        path: "src/browser/restore.ts",
        note: "Backup validation and migration before replacement.",
      },
    ],
    acceptanceCriteria: [
      "Existing databases upgrade without losing stories, personal state or trails.",
      "Exported briefs include citations and clearly mark repo-grounded proposals.",
    ],
  },
];

const STOP_WORDS = new Set(
  "the and for with that this from are was were have has had our their into using through based which can could should would will may might must not also results method data new one two three more between over under such when where while after before than then them they you your we us about across per via just very much many any all some each other others how what why who whom whose does did doing done make makes made help helps helping improve improving better best product app tool tools feature features user users people team teams need needs needed want wants want to be or of in on at as by an is it its if but however so do not".split(
    " ",
  ),
);

const NEED_CUE =
  /\b(need|needs|needed|require|requires|required|should|must|essential|important|expect|expects|want|wants|enable|enables|allow|allows|help users|would benefit|benefit from|easier|struggle|struggles|hard to|difficult to|cannot|can't|lack|lacks|missing|pain|bottleneck|manual|time[- ]consuming|tedious)\b/i;
const PROBLEM_CUE =
  /\b(limitation|limited|limitations|challenge|challenges|problem|problems|gap|gaps|issue|issues|difficult|hard|costly|inefficient|slow|risk|risks|uncertain|uncertainty|fail|fails|failed|failure|however|but|although|constraint|constraints|trade[- ]?off|trade[- ]?offs|drawback|drawbacks|lack|lacks|missing|not enough|understudied|unclear|barrier|barriers|friction)\b/i;
const CONTRADICTION_CUE =
  /\b(disagree|disagreement|contradict|contradicts|contradictory|conflicting|inconsistent|mixed results|whereas|in contrast|by contrast|unlike)\b/i;
const POSITIVE_CUE =
  /\b(improve[sd]?|outperform[sd]?|effective|efficient|faster|better|success(?:ful)?|demonstrate[sd]?|reduc(?:e|es|ed)|increas(?:e|es|ed)|gain(?:s|ed)?|accurate|accuracy|speeds? up)\b/i;
const NEGATIVE_CUE =
  /\b(fail(?:s|ed|ure)?|worse|slower|limited|limitation(?:s)?|ineffective|degrad(?:e|es|ed)|unable|cannot|can't|risk(?:s)?|costly|difficult|hard|uncertain|unclear|not tested|not enough|challenge(?:s)?|friction|barrier(?:s)?|small sample|preliminary)\b/i;
const UNCERTAINTY_CUE =
  /\b(limitation(?:s)?|unclear|uncertain|not (?:yet )?tested|future work|remain(?:s|ing)? open|cannot (?:conclude|verify)|we do not|further (?:research|study|work)|only [a-z0-9-]+ (?:dataset|benchmark|model)|small sample|preliminary)\b/i;

/** Split text into display-safe exact excerpts without inventing words. */
export function splitSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const split = normalized.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"'(\[])/u);
  const parts = split.length > 1 ? split : normalized.split(/(?<=[.!?])\s+/u);
  return parts
    .map((part) => part.trim())
    .filter((part) => part.length >= 8);
}

export function clipQuote(text: string, max = 300): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.replace(/\s+\S*$/, "").trimEnd()}…`;
}

export function queryTerms(topic: string): string[] {
  const raw = topic
    .toLowerCase()
    .match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu)
    ?.map((t) => t.replace(/^-+|-+$/g, ""))
    .filter(Boolean);
  if (!raw?.length) return [];
  const meaningful = raw.filter(
    (token) => !STOP_WORDS.has(token) && token.length > 1,
  );
  return [...new Set(meaningful)].slice(0, 12);
}

function allTokens(text: string): string[] {
  return (
    text
      .toLowerCase()
      .match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu)
      ?.map((t) => t.replace(/^-+|-+$/g, ""))
      .filter(Boolean) || []
  );
}

function tokenStems(text: string): Set<string> {
  const stems = new Set<string>();
  for (const token of allTokens(text)) {
    if (STOP_WORDS.has(token) || token.length < 2) continue;
    if (/^[a-z]/.test(token)) stems.add(stemWord(token));
    else stems.add(token);
  }
  return stems;
}

function termStems(terms: string[]): string[] {
  return terms.map((term) => (/^[a-z]/.test(term) ? stemWord(term) : term));
}

function uniqueByStem(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const term of terms) {
    const key = /^[a-z]/.test(term) ? stemWord(term) : term;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

function countPhrase(text: string, terms: string[]): number {
  const lower = text.toLowerCase();
  let count = 0;
  for (const term of terms) if (term.length > 2 && lower.includes(term)) count++;
  return count;
}

interface ScoredSource {
  source: BriefSourceInput;
  index: number;
  terms: string[];
  matchedTerms: string[];
  lexicalScore: number;
  semanticScore: number;
  relevanceScore: number;
  vector: Float32Array;
  titleStems: Set<string>;
  bodyStems: Set<string>;
}

function scoreSource(
  source: BriefSourceInput,
  index: number,
  terms: string[],
  qStems: string[],
  queryVec: Float32Array,
): ScoredSource | null {
  if (source.dismissed) return null;
  const titleStems = tokenStems(`${source.title} ${(source.topics || []).join(" ")}`);
  const bodyStems = tokenStems(
    `${source.body.slice(0, 12000)} ${source.sourceName} ${source.sourceKind || ""}`,
  );
  const bodyText = `${source.body.slice(0, 12000)} ${source.title} ${source.sourceName} ${(source.topics || []).join(" ")}`;
  const lowerTitle = source.title.toLowerCase();
  const lowerBody = source.body.slice(0, 12000).toLowerCase();
  const matchedTerms: string[] = [];
  let lexicalScore = 0;

  for (let i = 0; i < terms.length; i++) {
    const term = terms[i];
    const stem = qStems[i];
    const inTitle = titleStems.has(stem) || lowerTitle.includes(term);
    const inBody = bodyStems.has(stem) || lowerBody.includes(term);
    if (!inTitle && !inBody) continue;
    matchedTerms.push(term);
    if (inTitle) lexicalScore += 4.5;
    else if (inBody) lexicalScore += 1.5;
  }
  if (matchedTerms.length > 1) {
    lexicalScore += Math.min(3, (matchedTerms.length - 1) * 1.2);
  }
  if (terms.length && lowerTitle.includes(terms.join(" "))) lexicalScore += 1.5;

  const vector = embedText(
    `${source.body.slice(0, 4000)} ${(source.topics || []).join(" ")} ${source.sourceName}`,
    source.title,
  );
  const semanticScore = Math.max(0, cosineSimilarity(queryVec, vector));
  const feedbackLike = source.kind === "feedback" || source.kind === "note";
  const qualifies = feedbackLike
    ? lexicalScore > 0
    : terms.length >= 2
      ? matchedTerms.length >= 2 ||
        (semanticScore >= 0.34 && matchedTerms.length >= 1) ||
        semanticScore >= 0.48
      : lexicalScore > 0 || semanticScore >= 0.3;
  if (!qualifies) return null;

  const coverage = terms.length ? matchedTerms.length / terms.length : 0;
  const relevanceScore =
    lexicalScore +
    semanticScore * 8 +
    coverage * 2 +
    (feedbackLike ? 0.8 : 0) +
    (source.saved ? 0.6 : 0) +
    Math.min(1, countPhrase(bodyText, matchedTerms) * 0.15);

  return {
    source,
    index,
    terms,
    matchedTerms,
    lexicalScore,
    semanticScore,
    relevanceScore,
    vector,
    titleStems,
    bodyStems,
  };
}

function salientStems(source: BriefSourceInput): Set<string> {
  const stems = new Set<string>();
  const text = `${source.title} ${(source.topics || []).join(" ")} ${source.body.slice(0, 600)}`;
  for (const token of allTokens(text)) {
    if (STOP_WORDS.has(token) || token.length < 4) continue;
    stems.add(/^[a-z]/.test(token) ? stemWord(token) : token);
  }
  return stems;
}

function shareCount(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const value of a) if (b.has(value)) n++;
  return n;
}

class UnionFind {
  private parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]];
      i = this.parent[i];
    }
    return i;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

interface ClusterDraft {
  docs: ScoredSource[];
  keys: Set<string>;
  totalRelevance: number;
  topTerms: string[];
  label: string;
  id: string;
}

function clusterLabel(scored: ScoredSource[], queryStems: string[]): {
  label: string;
  topTerms: string[];
} {
  const counts = new Map<string, { display: string; count: number; query: boolean }>();
  for (const doc of scored) {
    const titleTokens = new Set(allTokens(doc.source.title));
    const topicTokens = new Set((doc.source.topics || []).flatMap(allTokens));
    const bodyTokens = allTokens(doc.source.body.slice(0, 1600));
    const add = (token: string, weight: number) => {
      if (STOP_WORDS.has(token) || token.length < 3) return;
      if (/^\d+$/.test(token)) return;
      const stem = /^[a-z]/.test(token) ? stemWord(token) : token;
      const prior = counts.get(stem) || {
        display: token,
        count: 0,
        query: queryStems.includes(stem),
      };
      prior.count += weight;
      if (queryStems.includes(stem)) prior.query = true;
      counts.set(stem, prior);
    };
    for (const token of titleTokens) add(token, 3);
    for (const token of topicTokens) add(token, 2);
    for (const token of bodyTokens.slice(0, 80)) add(token, 0.25);
  }
  const ranked = [...counts.values()]
    .sort(
      (a, b) =>
        Number(b.query) - Number(a.query) ||
        b.count - a.count ||
        a.display.localeCompare(b.display),
    )
    .slice(0, 3);
  const topTerms = ranked.map((entry) => entry.display);
  if (!topTerms.length) return { label: "matching evidence", topTerms };
  const label = topTerms.join(" · ");
  return { label, topTerms };
}

function kindGroup(profile: ScoredSource[]): BriefEvidenceCluster["kind"] {
  const kinds = new Set(profile.map((d) => d.source.kind));
  const feedbackOnly = [...kinds].every(
    (kind) => kind === "feedback" || kind === "note",
  );
  if (feedbackOnly) return "feedback";
  if (kinds.size === 1) return "source";
  return "mixed";
}

function clusterConfidence(profile: ScoredSource[]): BriefConfidenceLevel {
  const citations = profile.length;
  const kinds = new Set(profile.map((d) => d.source.kind));
  const hasFeedback = [...kinds].some((k) => k === "feedback" || k === "note");
  const hasDiscussion = kinds.has("discussion");
  if ((citations >= 3 && (hasFeedback || hasDiscussion)) || citations >= 4)
    return "high";
  if (citations >= 2 || hasFeedback) return "medium";
  return "low";
}

interface ExtractedSentence {
  citationId: string;
  doc: ScoredSource;
  text: string;
  quote: string;
  sourceSentence: string;
  queryHits: number;
  hasProblemCue: boolean;
  hasNeedCue: boolean;
  hasContradictionCue: boolean;
  hasPositiveCue: boolean;
  hasNegativeCue: boolean;
  hasUncertaintyCue: boolean;
  score: number;
}

function extractSentences(
  doc: ScoredSource,
  citationId: string,
  terms: string[],
): ExtractedSentence[] {
  const stems = termStems(terms);
  const raw = splitSentences(doc.source.body);
  const sentences = raw.length
    ? raw
    : doc.source.title
      ? [clipQuote(doc.source.title)]
      : [];
  const seen = new Set<string>();
  const out: ExtractedSentence[] = [];
  for (const sentence of sentences) {
    const clean = sentence.replace(/\s+/g, " ").trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    const sentenceStems = tokenStems(clean);
    const lower = clean.toLowerCase();
    let queryHits = 0;
    for (let i = 0; i < terms.length; i++) {
      if (
        sentenceStems.has(stems[i]) ||
        (terms[i].length > 2 && lower.includes(terms[i]))
      )
        queryHits++;
    }
    const hasProblemCue = PROBLEM_CUE.test(clean);
    const hasNeedCue = NEED_CUE.test(clean);
    const hasContradictionCue = CONTRADICTION_CUE.test(clean);
    const hasPositiveCue = POSITIVE_CUE.test(clean);
    const hasNegativeCue = NEGATIVE_CUE.test(clean);
    const hasUncertaintyCue = UNCERTAINTY_CUE.test(clean);
    const feedbackLike =
      doc.source.kind === "feedback" || doc.source.kind === "note";
    const score =
      queryHits * 3 +
      (hasProblemCue ? 2 : 0) +
      (hasNeedCue ? 2 : 0) +
      (feedbackLike ? 4 : 0) +
      (doc.source.saved ? 0.5 : 0) +
      Math.min(1.5, doc.relevanceScore * 0.12);
    out.push({
      citationId,
      doc,
      text: clipQuote(clean),
      quote: clipQuote(clean, 320),
      sourceSentence: clean,
      queryHits,
      hasProblemCue,
      hasNeedCue,
      hasContradictionCue,
      hasPositiveCue,
      hasNegativeCue,
      hasUncertaintyCue,
      score,
    });
  }
  return out;
}

function quoteRef(sentence: ExtractedSentence): BriefQuoteRef {
  return { citationId: sentence.citationId, quote: sentence.quote };
}

function requirementCategory(text: string): {
  key: string;
  title: (label: string) => string;
  criteria: string[];
} {
  if (
    /\b(trace|traceab\w*|provenance|citation|cited|cite|evidence|source|verify|claim|reference|attribut\w*)\b/i.test(
      text,
    )
  )
    return {
      key: "provenance",
      title: (label) => `Make ${label} traceable to cited evidence`,
      criteria: [
        "Each surfaced claim shows a citation to its collected source with provenance.",
        "Users can inspect the source record without losing the current brief.",
      ],
    };
  if (
    /\b(find|finding|search|discover\w*|retriev\w*|relevant|filter|browse|navigat\w*)\b/i.test(
      text,
    )
  )
    return {
      key: "discovery",
      title: (label) => `Improve discovery of relevant ${label}`,
      criteria: [
        "Matching evidence is ranked by relevance to the question, not popularity alone.",
        "Each result shows why it matched with at least one cited passage.",
      ],
    };
  if (
    /\b(summari\w*|brief|synthesi\w*|cluster\w*|organi[sz]\w*|structure\w*|draft)\b/i.test(
      text,
    )
  )
    return {
      key: "synthesis",
      title: (label) => `Turn ${label} into a structured, editable brief`,
      criteria: [
        "The brief separates cited evidence from candidate proposals.",
        "Users can edit and save the brief while citations stay intact.",
      ],
    };
  if (
    /\b(manual\w*|time[- ]consuming|slow|faster|effort|bottleneck|tedious|cost\w*|latency)\b/i.test(
      text,
    )
  )
    return {
      key: "effort",
      title: (label) => `Reduce manual effort for ${label}`,
      criteria: [
        "The workflow removes manual steps described in the cited evidence.",
        "Progress is visible without blocking the rest of the workspace.",
      ],
    };
  if (
    /\b(edit|control|correct\w*|feedback|transparen\w*|trust|review|commit\w*)\b/i.test(
      text,
    )
  )
    return {
      key: "control",
      title: (label) => `Give users control over ${label}`,
      criteria: [
        "Users can edit, save, and promote only requirements they select.",
        "No change is committed, merged, or deployed automatically.",
      ],
    };
  return {
    key: "workflow",
    title: (label) => `Address evidence-backed gaps in ${label}`,
    criteria: [
      "The behavior is grounded in at least one cited collected source.",
      "Empty or unmatched states explain what evidence is missing.",
    ],
  };
}

function confidenceLevel(score: number): BriefConfidenceLevel {
  return score >= 70 ? "high" : score >= 40 ? "medium" : "low";
}

function moduleText(module: RepoModule): string {
  return `${module.name} ${module.keywords} ${module.fact} ${module.opportunity}`;
}

function repoModulesFor(
  topic: string,
  terms: string[],
  queryVec: Float32Array,
): { module: RepoModule; score: number }[] {
  const stems = termStems(terms);
  return REPO_GROUNDING.map((module) => {
    const haystack = moduleText(module).toLowerCase();
    const hayStems = tokenStems(haystack);
    let lexical = 0;
    for (let i = 0; i < terms.length; i++) {
      if (hayStems.has(stems[i]) || haystack.includes(terms[i])) lexical += 3;
    }
    const semantic = Math.max(
      0,
      cosineSimilarity(queryVec, embedText(moduleText(module), module.name)),
    );
    return { module, score: lexical + semantic * 4 };
  }).sort(
    (a, b) =>
      b.score - a.score || a.module.id.localeCompare(b.module.id),
  );
}

function buildRepoGroundedBrief(input: FeatureBriefInput, now: string): FeatureBrief {
  const topic = input.topic.trim();
  const terms = queryTerms(topic);
  const queryVec = embedText(topic, topic);
  const rankedModules = repoModulesFor(topic, terms, queryVec);
  const selected = rankedModules
    .filter((entry) => entry.score > 0.6)
    .slice(0, 3)
    .map((entry) => entry.module);
  if (selected.length < 2) {
    for (const entry of rankedModules) {
      if (selected.length >= 2) break;
      if (selected.some((module) => module.id === entry.module.id)) continue;
      selected.push(entry.module);
    }
  }
  if (selected.length === 0) selected.push(REPO_GROUNDING[0]);
  const selectedWithScore = selected.map((module) => ({
    module,
    score: rankedModules.find((entry) => entry.module.id === module.id)?.score || 0,
  }));

  const problemSignals: BriefProblemSignal[] = selectedWithScore.map(
    ({ module }, index) => ({
      id: `S${index + 1}`,
      text: module.fact,
      kind: "context",
      basis: "repo",
      citationIds: [],
      quotes: [],
      strong: false,
      repoReferences: module.files,
    }),
  );
  const userNeeds: BriefUserNeed[] = selectedWithScore.map(({ module }, index) => ({
    id: `N${index + 1}`,
    text: `Potential need in ${module.name}: ${module.opportunity}`,
    basis: "repo",
    citationIds: [],
    quotes: [],
    confidence: "low",
    derived: false,
    repoReferences: module.files,
  }));
  const candidateRequirements: BriefRequirement[] = selectedWithScore
    .map(({ module, score }, index) => {
      const priorityScore = Math.max(
        18,
        Math.min(55, Math.round(26 + score * 2.5 - index * 8)),
      );
      return {
        id: `R${index + 1}`,
        title: module.opportunityTitle,
        description: `Repo-grounded proposal (not evidence-backed): ${module.opportunity}`,
        priority:
          index === 0 && priorityScore >= 35
            ? ("P2" as BriefPriority)
            : ("P3" as BriefPriority),
        priorityScore,
        basis: "repo" as const,
        rationale: `${module.fact} Selected from repository capabilities matching "${clipQuote(topic, 120)}".`,
        citationIds: [],
        quotes: [],
        acceptanceCriteria: [
          ...module.acceptanceCriteria,
          "Label the proposal as repository-grounded when no collected evidence matches.",
        ],
        needIds: [`N${index + 1}`],
        repoReferences: module.files,
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .map((req, index) => ({ ...req, id: `R${index + 1}` }));

  const paths = selectedWithScore
    .flatMap(({ module }) => module.files.map((file) => file.path))
    .filter((path, index, list) => list.indexOf(path) === index);
  const notice =
    "No relevant collected evidence matched this topic. This is a clearly labeled repo-grounded proposal, not cited research evidence.";

  return {
    id: input.briefId || crypto.randomUUID(),
    topic,
    mode: "repo_grounded",
    status: "draft",
    notice,
    library: {
      totalStories: input.totalStories,
      totalFeedback: input.totalFeedback,
      matchedStories: 0,
      matchedFeedback: 0,
      searchedAt: now,
    },
    evidenceClusters: [],
    citations: [],
    problemSignals,
    userNeeds,
    disagreements: [
      {
        id: "D1",
        kind: "uncertainty",
        text: `No relevant collected evidence matched this topic in ${input.totalStories} collected stories and ${input.totalFeedback} feedback entries. This proposal is grounded only in existing repository capabilities: ${paths.join(", ")}.`,
        basis: "repo",
        citationIds: [],
        quotes: [],
        repoReferences: selectedWithScore.flatMap(({ module }) => module.files),
      },
    ],
    confidence: {
      level: "low",
      score: 15,
      rationale: [
        `No collected library source or feedback matched "${clipQuote(topic, 120)}".`,
        `Proposal is grounded only in ${selected.length} repository module${selected.length === 1 ? "" : "s"}.`,
      ],
    },
    candidateRequirements,
    generatedAt: now,
    updatedAt: now,
    editedAt: null,
    engineVersion: BRIEF_ENGINE_VERSION,
  };
}

/** Draft a structured feature brief from collected evidence, or a repo-only proposal. */
export function draftFeatureBrief(input: FeatureBriefInput): FeatureBrief {
  const now = input.generatedAt || new Date().toISOString();
  const topic = input.topic.trim();
  const terms = queryTerms(topic);
  const qStems = termStems(terms);
  const queryVec = embedText(topic, topic);

  const scored = input.sources
    .map((source, index) =>
      scoreSource(source, index, terms, qStems, queryVec),
    )
    .filter((item): item is ScoredSource => Boolean(item))
    .sort(
      (a, b) =>
        b.relevanceScore - a.relevanceScore ||
        b.lexicalScore - a.lexicalScore ||
        b.semanticScore - a.semanticScore ||
        a.source.id.localeCompare(b.source.id),
    )
    .slice(0, BRIEF_SOURCE_LIMIT);

  if (!terms.length || scored.length === 0) {
    return buildRepoGroundedBrief(input, now);
  }

  // Cluster matched sources by shared story/identity keys or strong similarity.
  const uf = new UnionFind(scored.length);
  const salient = scored.map((doc) => salientStems(doc.source));
  for (let i = 0; i < scored.length; i++) {
    for (let j = i + 1; j < scored.length; j++) {
      const a = scored[i];
      const b = scored[j];
      const keysA = new Set(a.source.clusterKeys || []);
      const sharedKey = (b.source.clusterKeys || []).some((key) =>
        keysA.has(key),
      );
      if (sharedKey) {
        uf.union(i, j);
        continue;
      }
      const semantic = cosineSimilarity(a.vector, b.vector);
      const sharedTerms = shareCount(salient[i], salient[j]);
      const unionSize = salient[i].size + salient[j].size - sharedTerms;
      const jaccard = unionSize ? sharedTerms / unionSize : 0;
      if (
        (semantic >= 0.58 && sharedTerms >= 2) ||
        (sharedTerms >= 2 && jaccard >= 0.22)
      ) {
        uf.union(i, j);
      }
    }
  }
  const byRoot = new Map<number, ScoredSource[]>();
  scored.forEach((doc, index) => {
    const root = uf.find(index);
    byRoot.set(root, [...(byRoot.get(root) || []), doc]);
  });
  const drafts: ClusterDraft[] = [...byRoot.values()]
    .map((docs) => {
      const sortedDocs = docs
        .slice()
        .sort(
          (a, b) =>
            b.relevanceScore - a.relevanceScore ||
            a.source.id.localeCompare(b.source.id),
        );
      const { label, topTerms } = clusterLabel(sortedDocs, qStems);
      return {
        docs: sortedDocs,
        keys: new Set(sortedDocs.flatMap((d) => d.source.clusterKeys || [])),
        totalRelevance: sortedDocs.reduce(
          (sum, doc) => sum + doc.relevanceScore,
          0,
        ),
        topTerms,
        label,
        id: "",
      };
    })
    .sort(
      (a, b) =>
        b.totalRelevance - a.totalRelevance ||
        b.docs.length - a.docs.length ||
        a.label.localeCompare(b.label),
    );

  // Assign citation ids in cluster order so citations are deterministic.
  let citationCounter = 0;
  const citations: BriefCitation[] = [];
  const citationById = new Map<string, BriefCitation>();
  const docCitationIds = new Map<number, string>();
  for (let c = 0; c < drafts.length; c++) {
    drafts[c].id = `C${c + 1}`;
    for (const doc of drafts[c].docs) {
      citationCounter++;
      const citationId = `E${citationCounter}`;
      docCitationIds.set(doc.index, citationId);
      const sentences = extractSentences(doc, citationId, terms);
      const excerpt = sentences.length
        ? [...sentences].sort((a, b) => b.score - a.score)[0].quote
        : clipQuote(doc.source.body || doc.source.title);
      const citation: BriefCitation = {
        id: citationId,
        kind: doc.source.kind,
        title: doc.source.title,
        sourceName: doc.source.sourceName,
        sourceKind: doc.source.sourceKind,
        url: doc.source.url,
        publishedAt: doc.source.publishedAt || null,
        authors: doc.source.authors,
        provenance: doc.source.provenance,
        excerpt,
        clusterId: drafts[c].id,
        scope: doc.source.scope,
        matchedTerms: doc.matchedTerms,
      };
      citations.push(citation);
      citationById.set(citationId, citation);
    }
  }
  const clusters: BriefEvidenceCluster[] = drafts.map((draft) => ({
    id: draft.id,
    label: draft.label,
    kind: kindGroup(draft.docs),
    citationIds: draft.docs
      .map((doc) => docCitationIds.get(doc.index))
      .filter((id): id is string => Boolean(id)),
    documentCount: draft.docs.length,
    sourceNames: [
      ...new Set(draft.docs.map((doc) => doc.source.sourceName)),
    ],
    topTerms: draft.topTerms,
    confidence: clusterConfidence(draft.docs),
  }));

  const clusterSentences = new Map<string, ExtractedSentence[]>();
  for (const draft of drafts) {
    const sentences: ExtractedSentence[] = [];
    for (const doc of draft.docs) {
      const citationId = docCitationIds.get(doc.index)!;
      sentences.push(...extractSentences(doc, citationId, terms));
    }
    clusterSentences.set(draft.id, sentences);
  }

  let signalCounter = 0;
  let needCounter = 0;
  const problemSignals: BriefProblemSignal[] = [];
  const userNeeds: BriefUserNeed[] = [];
  const usedSignalQuotes = new Set<string>();
  const usedNeedQuotes = new Set<string>();

  const rankedSentences = (list: ExtractedSentence[]) =>
    list
      .slice()
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.citationId.localeCompare(b.citationId) ||
          a.quote.localeCompare(b.quote),
      );

  for (const draft of drafts) {
    if (problemSignals.length >= MAX_SIGNALS) break;
    const sentences = clusterSentences.get(draft.id) || [];
    const feedbackSentences = rankedSentences(
      sentences.filter(
        (s) =>
          s.doc.source.kind === "feedback" || s.doc.source.kind === "note",
      ),
    );
    const problemSentences = rankedSentences(
      sentences.filter((s) => s.hasProblemCue || s.hasNeedCue),
    );
    const contextSentences = rankedSentences(
      sentences.filter((s) => s.queryHits > 0),
    );
    const candidates: {
      sentence: ExtractedSentence;
      kind: BriefProblemSignal["kind"];
      strong: boolean;
    }[] = [];
    for (const sentence of feedbackSentences.slice(0, 2))
      candidates.push({ sentence, kind: "feedback", strong: true });
    for (const sentence of problemSentences) {
      if (candidates.length >= 2) break;
      candidates.push({
        sentence,
        kind: sentence.hasProblemCue ? "limitation" : "need",
        strong: true,
      });
    }
    if (!candidates.length && contextSentences.length) {
      candidates.push({
        sentence: contextSentences[0],
        kind: "context",
        strong: false,
      });
    }
    let added = 0;
    for (const candidate of candidates) {
      if (problemSignals.length >= MAX_SIGNALS || added >= 2) break;
      const key = `${candidate.sentence.citationId}:${candidate.sentence.sourceSentence}`;
      if (usedSignalQuotes.has(key)) continue;
      usedSignalQuotes.add(key);
      added++;
      signalCounter++;
      problemSignals.push({
        id: `S${signalCounter}`,
        text: candidate.sentence.text,
        kind: candidate.kind,
        basis: "evidence",
        citationIds: [candidate.sentence.citationId],
        quotes: [quoteRef(candidate.sentence)],
        strong: candidate.strong,
      });
    }

    if (userNeeds.length >= MAX_NEEDS) continue;
    const explicitNeeds = rankedSentences(
      sentences.filter(
        (s) =>
          s.doc.source.kind === "feedback" ||
          s.doc.source.kind === "note" ||
          s.hasNeedCue,
      ),
    );
    const clusterSignals = problemSignals.filter((signal) =>
      signal.citationIds.some((id) => citationById.get(id)?.clusterId === draft.id),
    );
    let addedNeeds = 0;
    for (const sentence of explicitNeeds) {
      if (userNeeds.length >= MAX_NEEDS || addedNeeds >= 2) break;
      const key = `${sentence.citationId}:${sentence.sourceSentence}`;
      if (usedNeedQuotes.has(key)) continue;
      usedNeedQuotes.add(key);
      addedNeeds++;
      needCounter++;
      userNeeds.push({
        id: `N${needCounter}`,
        text: sentence.text,
        basis: "evidence",
        citationIds: [sentence.citationId],
        quotes: [quoteRef(sentence)],
        confidence:
          sentence.doc.source.kind === "feedback" ||
          sentence.doc.source.kind === "note"
            ? "high"
            : "medium",
        derived: false,
      });
    }
    if (addedNeeds === 0) {
      const sourceSignal = clusterSignals[0];
      const fallbackSentence =
        (sourceSignal?.quotes[0] &&
          sentences.find(
            (s) => s.citationId === sourceSignal.quotes[0].citationId,
          )) ||
        rankedSentences(sentences)[0];
      if (fallbackSentence && userNeeds.length < MAX_NEEDS) {
        const key = `${fallbackSentence.citationId}:${fallbackSentence.sourceSentence}`;
        if (!usedNeedQuotes.has(key)) {
          usedNeedQuotes.add(key);
          needCounter++;
          userNeeds.push({
            id: `N${needCounter}`,
            text: `Users need a way to address the reported issue: "${clipQuote(sourceSignal?.text || fallbackSentence.text, 220)}"`,
            basis: "evidence",
            citationIds: [fallbackSentence.citationId],
            quotes: [quoteRef(fallbackSentence)],
            confidence: "low",
            derived: true,
          });
          addedNeeds++;
        }
      }
    }
  }

  // Disagreements, tensions and explicit uncertainty/computed caveats.
  const disagreements: BriefDisagreement[] = [];
  const usedDisagreementKeys = new Set<string>();
  const addDisagreement = (item: Omit<BriefDisagreement, "id">) => {
    if (disagreements.length >= MAX_DISAGREEMENTS) return;
    const key = `${item.kind}:${item.text}`;
    if (usedDisagreementKeys.has(key)) return;
    usedDisagreementKeys.add(key);
    disagreements.push({ ...item, id: `D${disagreements.length + 1}` });
  };

  const allSentences = [...clusterSentences.values()].flat();
  for (const sentence of rankedSentences(
    allSentences.filter((s) => s.hasContradictionCue),
  ).slice(0, 2)) {
    addDisagreement({
      kind: "disagreement",
      text: `Source reports a contrast or disagreement: "${sentence.quote}"`,
      basis: "evidence",
      citationIds: [sentence.citationId],
      quotes: [quoteRef(sentence)],
    });
  }

  for (const draft of drafts) {
    if (disagreements.length >= 4) break;
    if (draft.docs.length < 2) continue;
    const sentences = clusterSentences.get(draft.id) || [];
    const positives = rankedSentences(
      sentences.filter(
        (s) =>
          s.hasPositiveCue &&
          !s.hasNegativeCue &&
          !s.hasNeedCue &&
          !s.hasProblemCue &&
          !s.hasUncertaintyCue,
      ),
    );
    const negatives = rankedSentences(
      sentences.filter(
        (s) => (s.hasNegativeCue || s.hasUncertaintyCue) && !s.hasPositiveCue,
      ),
    );
    for (const negative of negatives.slice(0, 2)) {
      const positive = positives.find(
        (candidate) =>
          candidate.citationId !== negative.citationId &&
          candidate.quote !== negative.quote,
      );
      if (!positive) continue;
      addDisagreement({
        kind: "disagreement",
        text: `Sources emphasize different outcomes: "${clipQuote(positive.quote, 160)}" vs. "${clipQuote(negative.quote, 160)}".`,
        basis: "evidence",
        citationIds: [positive.citationId, negative.citationId],
        quotes: [quoteRef(positive), quoteRef(negative)],
      });
      break;
    }
  }

  const usedExplicitUncertainty = new Set<string>();
  for (const sentence of rankedSentences(
    allSentences.filter((s) => s.hasUncertaintyCue),
  )) {
    if (disagreements.length >= 4) break;
    if (usedExplicitUncertainty.size >= 2) break;
    if (
      disagreements.some((item) =>
        item.quotes.some((quote) => quote.quote === sentence.quote),
      )
    )
      continue;
    usedExplicitUncertainty.add(sentence.quote);
    addDisagreement({
      kind: "uncertainty",
      text: `Source notes an uncertainty or limitation: "${sentence.quote}"`,
      basis: "evidence",
      citationIds: [sentence.citationId],
      quotes: [quoteRef(sentence)],
    });
  }

  const matchedFeedback = scored.filter(
    (doc) => doc.source.kind === "feedback" || doc.source.kind === "note",
  ).length;
  const matchedStories = scored.length - matchedFeedback;
  const abstractOnly = citations.filter(
    (c) =>
      (c.kind === "paper" || c.kind === "article") &&
      (c.scope === "abstract" || c.scope === "excerpt"),
  ).length;

  if (matchedFeedback === 0) {
    addDisagreement({
      kind: "uncertainty",
      text: "No collected feedback or personal note matched this topic; needs are inferred from published material only.",
      basis: "evidence",
      citationIds: [],
      quotes: [],
    });
  }
  if (abstractOnly > 0) {
    addDisagreement({
      kind: "uncertainty",
      text: `${abstractOnly} of ${citations.length} matching source${citations.length === 1 ? "" : "s"} are abstract/excerpt-only; full texts were not inspected.`,
      basis: "evidence",
      citationIds: [],
      quotes: [],
    });
  }
  if (clusters.length === 1) {
    addDisagreement({
      kind: "uncertainty",
      text: "Only one evidence cluster matched this topic, so findings may reflect a single line of work.",
      basis: "evidence",
      citationIds: [],
      quotes: [],
    });
  }
  if (citations.length < 3) {
    addDisagreement({
      kind: "uncertainty",
      text: `Limited evidence base: only ${citations.length} matching source${citations.length === 1 ? "" : "s"} in the collected library.`,
      basis: "evidence",
      citationIds: [],
      quotes: [],
    });
  }
  if (!disagreements.some((item) => item.kind === "disagreement")) {
    addDisagreement({
      kind: "uncertainty",
      text: "No explicit disagreement was detected across the matched sources; absence of contradiction does not confirm consensus.",
      basis: "evidence",
      citationIds: [],
      quotes: [],
    });
  }

  // Confidence score from independent clusters, source mix, depth and recency.
  const kinds = new Set(citations.map((c) => c.kind));
  let kindScore = 0;
  if (kinds.has("paper")) kindScore += 5;
  if (kinds.has("article")) kindScore += 5;
  if (kinds.has("release")) kindScore += 3;
  if (kinds.has("discussion")) kindScore += 8;
  if (kinds.has("feedback")) kindScore += 12;
  if (kinds.has("note")) kindScore += 6;
  kindScore = Math.min(22, kindScore);
  const hasDeepText = citations.some(
    (c) => c.scope === "article" || c.scope === "post",
  );
  const textScore = hasDeepText ? 8 : citations.length ? 4 : 0;
  let recencyScore = 0;
  const nowMs = Date.parse(now);
  const dates = citations
    .map((c) => (c.publishedAt ? Date.parse(c.publishedAt) : Number.NaN))
    .filter((value) => Number.isFinite(value));
  if (dates.length && Number.isFinite(nowMs)) {
    const latest = Math.max(...dates);
    const ageDays = Math.max(0, (nowMs - latest) / 86400000);
    recencyScore = ageDays <= 90 ? 8 : ageDays <= 365 ? 5 : ageDays <= 730 ? 2 : 0;
  }
  const rawScore =
    Math.min(28, clusters.length * 10) +
    Math.min(20, citations.length * 4) +
    kindScore +
    textScore +
    recencyScore;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const kindSummary = Object.entries(
    citations.reduce<Record<string, number>>((acc, citation) => {
      acc[citation.kind] = (acc[citation.kind] || 0) + 1;
      return acc;
    }, {}),
  )
    .map(([kind, count]) => `${count} ${kind}`)
    .join(", ");
  const rationale: string[] = [
    `${clusters.length} independent evidence cluster${clusters.length === 1 ? "" : "s"} from ${citations.length} cited source${citations.length === 1 ? "" : "s"}.`,
    `Source mix: ${kindSummary}.`,
  ];
  if (matchedFeedback > 0)
    rationale.push(
      `${matchedFeedback} matching feedback/note entr${matchedFeedback === 1 ? "y" : "ies"} included.`,
    );
  if (abstractOnly > 0)
    rationale.push(
      `${abstractOnly} source${abstractOnly === 1 ? " is" : "s are"} abstract/excerpt-only; full texts were not inspected.`,
    );
  if (clusters.length === 1)
    rationale.push(
      "Only one evidence cluster matched, so findings may reflect one line of work.",
    );
  if (citations.length < 3)
    rationale.push("Small evidence base (fewer than three matching sources).");
  if (dates.length) {
    const latest = Math.max(...dates);
    const ageDays = Math.max(0, Math.round((nowMs - latest) / 86400000));
    rationale.push(`Most recent matching source is ${ageDays} day${ageDays === 1 ? "" : "s"} old.`);
  }
  const confidence: BriefConfidence = {
    level: confidenceLevel(score),
    score,
    rationale,
  };

  // Prioritized candidate requirements, one per evidence cluster (max 5).
  const requirementDrafts: {
    draft: ClusterDraft;
    req: BriefRequirement;
    order: number;
  }[] = [];
  for (let order = 0; order < Math.min(drafts.length, MAX_REQUIREMENTS); order++) {
    const draft = drafts[order];
    const needIds = userNeeds
      .filter((need) =>
        need.citationIds.some(
          (id) => citationById.get(id)?.clusterId === draft.id,
        ),
      )
      .map((need) => need.id);
    const topNeed =
      userNeeds.find((need) => needIds.includes(need.id) && !need.derived) ||
      userNeeds.find((need) => needIds.includes(need.id));
    const clusterSignals = problemSignals.filter((signal) =>
      signal.citationIds.some(
        (id) => citationById.get(id)?.clusterId === draft.id,
      ),
    );
    const quotes = (topNeed?.quotes.length
      ? topNeed.quotes
      : clusterSignals.flatMap((signal) => signal.quotes)
    ).slice(0, 2);
    const citationIds = [
      ...new Set([
        ...(topNeed?.citationIds || []),
        ...quotes.map((quote) => quote.citationId),
        ...draft.docs
          .map((doc) => docCitationIds.get(doc.index))
          .filter((id): id is string => Boolean(id))
          .slice(0, 3),
      ]),
    ].slice(0, 4);
    const supportText = `${topNeed?.text || clusterSignals[0]?.text || draft.label} ${draft.label}`;
    const category = requirementCategory(supportText);
    const label = draft.label || clipQuote(topic, 60);
    const feedbackCount = draft.docs.filter(
      (d) => d.source.kind === "feedback" || d.source.kind === "note",
    ).length;
    const discussionCount = draft.docs.filter(
      (d) => d.source.kind === "discussion",
    ).length;
    const kindsInCluster = new Set(draft.docs.map((d) => d.source.kind));
    const avgRelevance =
      draft.docs.reduce((sum, doc) => sum + doc.relevanceScore, 0) /
      Math.max(1, draft.docs.length);
    const priorityScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          Math.min(45, draft.docs.length * 15) +
            Math.min(25, feedbackCount * 20) +
            Math.min(15, discussionCount * 10) +
            (topNeed && !topNeed.derived ? 12 : 0) +
            Math.min(12, avgRelevance * 1.2) +
            (kindsInCluster.size > 1 ? 8 : 0),
        ),
      ),
    );
    const req: BriefRequirement = {
      id: "",
      title: category.title(label),
      description: `Evidence-backed candidate requirement (not a commitment). Grounded in ${citationIds.length} cited source${citationIds.length === 1 ? "" : "s"} across ${draft.docs.length} matching item${draft.docs.length === 1 ? "" : "s"} in the "${label}" cluster.${topNeed ? ` Supporting need: "${clipQuote(topNeed.text, 220)}"` : ""}`,
      priority: "P3",
      priorityScore,
      basis: "evidence",
      rationale: `Cluster "${label}" matched with ${avgRelevance.toFixed(1)} average relevance across ${draft.docs.length} source${draft.docs.length === 1 ? "" : "s"}${feedbackCount ? `, including ${feedbackCount} feedback/note entr${feedbackCount === 1 ? "y" : "ies"}` : ""}.`,
      citationIds,
      quotes,
      acceptanceCriteria: [
        ...category.criteria,
        "Acceptance is verified with focused tests and desktop/mobile checks.",
      ],
      needIds,
    };
    requirementDrafts.push({ draft, req, order });
  }
  requirementDrafts.sort(
    (a, b) =>
      b.req.priorityScore - a.req.priorityScore || a.order - b.order,
  );
  const candidateRequirements: BriefRequirement[] = requirementDrafts.map(
    ({ req }, index) => {
      const priority: BriefPriority =
        req.priorityScore >= 60 || (index === 0 && req.priorityScore >= 45)
          ? "P1"
          : req.priorityScore >= 35
            ? "P2"
            : "P3";
      return { ...req, id: `R${index + 1}`, priority };
    },
  );

  const notice = `Drafted from ${citations.length} matching collected source${citations.length === 1 ? "" : "s"} in ${clusters.length} cluster${clusters.length === 1 ? "" : "s"}. Candidate requirements are proposals, not commitments.`;

  return {
    id: input.briefId || crypto.randomUUID(),
    topic,
    mode: "evidence",
    status: "draft",
    notice,
    library: {
      totalStories: input.totalStories,
      totalFeedback: input.totalFeedback,
      matchedStories,
      matchedFeedback,
      searchedAt: now,
    },
    evidenceClusters: clusters,
    citations,
    problemSignals,
    userNeeds,
    disagreements,
    confidence,
    candidateRequirements,
    generatedAt: now,
    updatedAt: now,
    editedAt: null,
    engineVersion: BRIEF_ENGINE_VERSION,
  };
}

/** Return all citation ids referenced by a brief's evidence-backed fields. */
export function referencedCitationIds(brief: FeatureBrief): Set<string> {
  const ids = new Set<string>();
  for (const citation of brief.citations) ids.add(citation.id);
  return ids;
}

export function briefCitationMap(brief: FeatureBrief): Map<string, BriefCitation> {
  return new Map(brief.citations.map((citation) => [citation.id, citation]));
}

export function briefLevelLabel(level: BriefConfidenceLevel): string {
  return level === "high" ? "High" : level === "medium" ? "Medium" : "Low";
}

/** Editable brief fields. Citations, quotes, clusters and provenance are immutable. */
export const BriefEditSchema = z
  .object({
    topic: z.string().trim().min(2).max(300),
    problemSignals: z
      .array(
        z
          .object({
            id: z.string().min(1).max(20),
            text: z.string().trim().min(1).max(2400),
          })
          .strict(),
      )
      .max(6),
    userNeeds: z
      .array(
        z
          .object({
            id: z.string().min(1).max(20),
            text: z.string().trim().min(1).max(2400),
          })
          .strict(),
      )
      .max(5),
    disagreements: z
      .array(
        z
          .object({
            id: z.string().min(1).max(20),
            text: z.string().trim().min(1).max(3000),
          })
          .strict(),
      )
      .max(6),
    confidence: z
      .object({
        level: z.enum(["low", "medium", "high"]),
        rationale: z
          .array(z.string().trim().min(1).max(1200))
          .min(1)
          .max(10),
      })
      .strict(),
    candidateRequirements: z
      .array(
        z
          .object({
            id: z.string().min(1).max(20),
            title: z.string().trim().min(1).max(300),
            description: z.string().trim().min(1).max(4000),
            priority: z.enum(["P1", "P2", "P3"]),
            rationale: z.string().trim().min(1).max(2400),
            acceptanceCriteria: z
              .array(z.string().trim().min(1).max(800))
              .min(1)
              .max(12),
          })
          .strict(),
      )
      .min(1)
      .max(5),
  })
  .strict();
export type BriefEditInput = z.infer<typeof BriefEditSchema>;

export class BriefEditError extends Error {}

function mergeById<T extends { id: string }>(
  existing: T[],
  edited: { id: string }[],
  label: string,
): string[] {
  const existingIds = new Set(existing.map((item) => item.id));
  const editedIds = edited.map((item) => item.id);
  if (new Set(editedIds).size !== editedIds.length)
    throw new BriefEditError(`${label} contains a duplicate id.`);
  if (
    editedIds.length !== existing.length ||
    editedIds.some((id) => !existingIds.has(id))
  )
    throw new BriefEditError(
      `${label} structure changed; reload the brief before saving.`,
    );
  return editedIds;
}

/** Apply a user edit while preserving all immutable citation/provenance data. */
export function applyBriefEdit(
  existing: FeatureBrief,
  edit: BriefEditInput,
  now = new Date().toISOString(),
): FeatureBrief {
  mergeById(existing.problemSignals, edit.problemSignals, "problemSignals");
  mergeById(existing.userNeeds, edit.userNeeds, "userNeeds");
  mergeById(existing.disagreements, edit.disagreements, "disagreements");
  mergeById(
    existing.candidateRequirements,
    edit.candidateRequirements,
    "candidateRequirements",
  );
  const signalById = new Map(edit.problemSignals.map((item) => [item.id, item]));
  const needById = new Map(edit.userNeeds.map((item) => [item.id, item]));
  const disagreementById = new Map(
    edit.disagreements.map((item) => [item.id, item]),
  );
  const requirementById = new Map(
    edit.candidateRequirements.map((item) => [item.id, item]),
  );
  return {
    ...existing,
    topic: edit.topic,
    problemSignals: existing.problemSignals.map((item) => ({
      ...item,
      text: signalById.get(item.id)!.text,
    })),
    userNeeds: existing.userNeeds.map((item) => ({
      ...item,
      text: needById.get(item.id)!.text,
    })),
    disagreements: existing.disagreements.map((item) => ({
      ...item,
      text: disagreementById.get(item.id)!.text,
    })),
    confidence: {
      ...existing.confidence,
      level: edit.confidence.level,
      rationale: edit.confidence.rationale,
    },
    candidateRequirements: existing.candidateRequirements.map((item) => {
      const patch = requirementById.get(item.id)!;
      return {
        ...item,
        title: patch.title,
        description: patch.description,
        priority: patch.priority,
        rationale: patch.rationale,
        acceptanceCriteria: patch.acceptanceCriteria,
      };
    }),
    updatedAt: now,
    editedAt: now,
  };
}
