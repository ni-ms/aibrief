import type { Store } from "./db.ts";
import { normalizeUrl } from "./normalize.ts";
import {
  arxivIdentity,
  githubRepository,
  itemClusterKey,
} from "../shared/trail.ts";
import {
  applyBriefEdit,
  BriefEditError,
  draftFeatureBrief,
  type BriefEditInput,
  type BriefSourceInput,
} from "../shared/feature-brief.ts";
import type {
  BriefDetail,
  BriefEvidenceKind,
  BriefSummary,
  BriefTicket,
  FeatureBrief,
  FeedbackSubmission,
  Story,
} from "../shared/types.ts";

const FEEDBACK_CATEGORIES = new Set([
  "source",
  "ui",
  "ranking",
  "bug",
  "other",
]);

/** Parse the locally stored feedback log defensively; malformed entries are skipped. */
export function storedFeedback(store: Store): FeedbackSubmission[] {
  const raw = store.meta("preference:feedback-log");
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: FeedbackSubmission[] = [];
  for (let index = 0; index < parsed.length && out.length < 30; index++) {
    const entry = parsed[index] as Record<string, unknown>;
    if (!entry || typeof entry !== "object") continue;
    const message = typeof entry.message === "string" ? entry.message.trim() : "";
    if (!message) continue;
    const category =
      typeof entry.category === "string" &&
      FEEDBACK_CATEGORIES.has(entry.category)
        ? (entry.category as FeedbackSubmission["category"])
        : "other";
    const id =
      typeof entry.id === "string" && entry.id.trim()
        ? entry.id.trim().slice(0, 80)
        : `entry-${index + 1}`;
    const createdAt =
      typeof entry.createdAt === "string" &&
      !Number.isNaN(Date.parse(entry.createdAt))
        ? entry.createdAt
        : new Date(0).toISOString();
    out.push({
      id,
      category,
      message: message.slice(0, 4000),
      url:
        typeof entry.url === "string" && entry.url.trim()
          ? entry.url.trim().slice(0, 1500)
          : undefined,
      createdAt,
    });
  }
  return out;
}

function evidenceKind(
  item: Pick<Story, "kind" | "sourceKind">,
): BriefEvidenceKind {
  if (
    item.sourceKind === "hn" ||
    item.sourceKind === "reddit" ||
    item.sourceKind === "lobsters" ||
    item.sourceKind === "bluesky"
  )
    return "discussion";
  if (
    item.kind === "research" ||
    item.sourceKind === "arxiv" ||
    item.sourceKind === "openreview" ||
    item.sourceKind === "hf-papers"
  )
    return "paper";
  if (item.kind === "tools" || item.sourceKind === "github") return "release";
  return "article";
}

function addRawKeys(keys: Set<string>, raw: string) {
  if (!raw) return;
  const arxiv = arxivIdentity(raw);
  if (arxiv) keys.add(`arxiv:${arxiv.id}`);
  const github = githubRepository(raw);
  if (github) keys.add(`github:${github}`);
  try {
    keys.add(`url:${normalizeUrl(raw)}`);
  } catch {
    // Keep only normalizable/valid links as clustering keys.
  }
}

function clusterKeysFor(story: Story): string[] {
  const keys = new Set<string>();
  if (Number.isFinite(story.groupId)) {
    keys.add(`story:${story.groupId}`);
    keys.add(`group:${story.groupId}`);
  }
  const primary = itemClusterKey(story);
  if (primary) keys.add(primary);
  addRawKeys(keys, story.canonicalUrl);
  for (const link of story.links || []) addRawKeys(keys, link.url);
  return [...keys];
}

function storyArticleText(store: Store, item: Pick<Story, "id" | "contentHash" | "canonicalUrl">): string | undefined {
  const row = store.db
    .prepare(
      "SELECT text FROM readable_articles WHERE item_id=? AND content_hash=? AND url=?",
    )
    .get(item.id, item.contentHash, item.canonicalUrl) as
    | { text: string }
    | undefined;
  return row?.text;
}

/** Convert collected items, readable text, notes and feedback into engine inputs. */
export function buildBriefSources(store: Store): {
  sources: BriefSourceInput[];
  totalStories: number;
  totalFeedback: number;
} {
  const stories = store.stories();
  const storyByUrl = new Map<string, Story>();
  for (const story of stories) {
    try {
      storyByUrl.set(normalizeUrl(story.canonicalUrl), story);
    } catch {
      // Skip malformed URLs defensively.
    }
    for (const link of story.links || []) {
      try {
        storyByUrl.set(normalizeUrl(link.url), story);
      } catch {
        // Skip malformed URLs defensively.
      }
    }
  }
  const storyByGroup = new Map(stories.map((story) => [story.groupId, story]));
  const sources: BriefSourceInput[] = [];
  let notes = 0;

  for (const item of store.items()) {
    let normalized = "";
    try {
      normalized = normalizeUrl(item.canonicalUrl);
    } catch {
      normalized = item.canonicalUrl;
    }
    const matchedStory =
      storyByUrl.get(normalized) || storyByGroup.get(item.groupId);
    const articleText = storyArticleText(store, item);
    const body = articleText
      ? articleText
      : [item.abstract, item.releaseText].filter(Boolean).join("\n");
    const kind = evidenceKind(item);
    const keys = new Set<string>();
    if (matchedStory) keys.add(`story:${matchedStory.groupId}`);
    const primary = itemClusterKey(item);
    if (primary) keys.add(primary);
    addRawKeys(keys, item.canonicalUrl);
    for (const link of item.links || []) addRawKeys(keys, link.url);
    const provenance = [
      { label: item.sourceName, url: item.canonicalUrl },
      ...(item.links || []).map((link) => ({
        label: link.label || "Source",
        url: link.url,
      })),
    ]
      .filter((link) => link.url)
      .filter(
        (link, index, list) =>
          list.findIndex((other) => other.url === link.url) === index,
      )
      .slice(0, 8);
    const scope: BriefSourceInput["scope"] = articleText
      ? "article"
      : kind === "discussion"
        ? "post"
        : kind === "release"
          ? "release"
          : kind === "paper"
            ? "abstract"
            : "excerpt";
    sources.push({
      id: `item:${item.id}`,
      kind,
      title: item.title,
      body,
      sourceName: item.sourceName,
      sourceKind: item.sourceKind,
      url: item.canonicalUrl,
      publishedAt: item.publishedAt,
      authors: item.metadata?.authors,
      topics: item.topics,
      provenance,
      clusterKeys: [...keys],
      saved: matchedStory?.saved,
      dismissed: matchedStory?.dismissed,
      scope,
    });
  }

  // Notes are personal annotations tied to the story cluster; keep them as feedback-like citations.
  for (const story of stories) {
    const note = (story.note || "").trim();
    if (!note) continue;
    notes++;
    const keys = clusterKeysFor(story);
    const provenance = (story.links || [])
      .filter((link) => link?.url)
      .map((link) => ({ label: link.label || "Source", url: link.url }))
      .filter(
        (link, index, list) =>
          list.findIndex((other) => other.url === link.url) === index,
      )
      .slice(0, 8);
    sources.push({
      id: `note:${story.groupId}`,
      kind: "note",
      title: `Note on ${story.title}`,
      body: note,
      sourceName: "Your note",
      url: story.canonicalUrl,
      publishedAt: null,
      provenance,
      clusterKeys: keys,
      saved: story.saved,
      scope: "feedback",
    });
  }

  const feedback = storedFeedback(store);
  for (const entry of feedback) {
    sources.push({
      id: `feedback:${entry.id}`,
      kind: "feedback",
      title: `Feedback · ${entry.category}`,
      body: entry.message,
      sourceName: "Your feedback",
      url: entry.url,
      publishedAt: entry.createdAt,
      clusterKeys: [`feedback:${entry.id}`],
      scope: "feedback",
    });
  }

  return {
    sources,
    totalStories: stories.length,
    totalFeedback: feedback.length + notes,
  };
}

function parseBrief(payload: string): FeatureBrief | null {
  try {
    const value = JSON.parse(payload) as Partial<FeatureBrief> | null;
    if (
      !value ||
      typeof value !== "object" ||
      typeof value.id !== "string" ||
      typeof value.topic !== "string" ||
      !Array.isArray(value.citations) ||
      !Array.isArray(value.evidenceClusters) ||
      !Array.isArray(value.problemSignals) ||
      !Array.isArray(value.userNeeds) ||
      !Array.isArray(value.disagreements) ||
      !Array.isArray(value.candidateRequirements) ||
      !value.library ||
      !value.confidence
    )
      return null;
    return value as FeatureBrief;
  } catch {
    return null;
  }
}

function parseTicket(payload: string): BriefTicket | null {
  try {
    const value = JSON.parse(payload) as Partial<BriefTicket> | null;
    if (
      !value ||
      typeof value !== "object" ||
      typeof value.id !== "string" ||
      typeof value.briefId !== "string" ||
      typeof value.requirementId !== "string" ||
      Array.isArray(value.acceptanceCriteria) === false
    )
      return null;
    return value as BriefTicket;
  } catch {
    return null;
  }
}

/** Persistence and promotion for evidence-backed feature briefs. */
export class BriefService {
  private store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  list(): BriefSummary[] {
    const rows = this.store.db
      .prepare(
        "SELECT payload, created_at, updated_at FROM feature_briefs ORDER BY updated_at DESC, rowid DESC",
      )
      .all() as { payload: string; created_at: string; updated_at: string }[];
    return rows.flatMap((row) => {
      const brief = parseBrief(row.payload);
      if (!brief) return [];
      const ticketCount = (
        this.store.db
          .prepare("SELECT COUNT(*) AS n FROM brief_tickets WHERE brief_id=?")
          .get(brief.id) as { n: number }
      ).n;
      return [
        {
          id: brief.id,
          topic: brief.topic,
          mode: brief.mode,
          notice: brief.notice,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          editedAt: brief.editedAt,
          confidence: brief.confidence,
          citationCount: brief.citations.length,
          requirementCount: brief.candidateRequirements.length,
          ticketCount: Number(ticketCount) || 0,
          library: brief.library,
        },
      ];
    });
  }

  get(id: string): BriefDetail | null {
    const row = this.store.db
      .prepare("SELECT payload FROM feature_briefs WHERE id=?")
      .get(id) as { payload: string } | undefined;
    if (!row) return null;
    const brief = parseBrief(row.payload);
    if (!brief) return null;
    const tickets = (
      this.store.db
        .prepare(
          "SELECT payload FROM brief_tickets WHERE brief_id=? ORDER BY created_at ASC, rowid ASC",
        )
        .all(id) as { payload: string }[]
    )
      .map((ticket) => parseTicket(ticket.payload))
      .filter((ticket): ticket is BriefTicket => Boolean(ticket));
    return { brief, tickets };
  }

  draft(topic: string, generatedAt?: string): BriefDetail {
    const { sources, totalStories, totalFeedback } = buildBriefSources(this.store);
    const brief = draftFeatureBrief({
      topic,
      sources,
      totalStories,
      totalFeedback,
      generatedAt,
    });
    this.store.db
      .prepare(
        "INSERT INTO feature_briefs(id,topic,payload,created_at,updated_at) VALUES(?,?,?,?,?)",
      )
      .run(
        brief.id,
        brief.topic,
        JSON.stringify(brief),
        brief.generatedAt,
        brief.updatedAt,
      );
    return { brief, tickets: [] };
  }

  update(id: string, edit: BriefEditInput): BriefDetail | null {
    const existing = this.get(id);
    if (!existing) return null;
    const updated = applyBriefEdit(existing.brief, edit);
    this.store.db
      .prepare(
        "UPDATE feature_briefs SET topic=?, payload=?, updated_at=? WHERE id=?",
      )
      .run(updated.topic, JSON.stringify(updated), updated.updatedAt, id);
    return { brief: updated, tickets: existing.tickets };
  }

  /**
   * Promote selected candidate requirements to local draft tickets.
   * Promotion is idempotent per requirement and never contacts external services.
   */
  promote(
    id: string,
    requirementIds: string[],
  ): { detail: BriefDetail; created: number } | null {
    const existing = this.get(id);
    if (!existing) return null;
    const uniqueIds = [...new Set(requirementIds)];
    const requirements = new Map(
      existing.brief.candidateRequirements.map((req) => [req.id, req]),
    );
    const missing = uniqueIds.filter((reqId) => !requirements.has(reqId));
    if (missing.length)
      throw new BriefEditError(
        `Unknown requirement id${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`,
      );
    const now = new Date().toISOString();
    let created = 0;
    const priorTickets = new Map(
      existing.tickets.map((ticket) => [ticket.requirementId, ticket]),
    );
    const citations = new Map(
      existing.brief.citations.map((citation) => [citation.id, citation]),
    );
    this.store.db.exec("BEGIN");
    try {
      for (const requirementId of uniqueIds) {
        const req = requirements.get(requirementId)!;
        const prior = priorTickets.get(requirementId);
        const payload: BriefTicket = {
          id: prior?.id || crypto.randomUUID(),
          briefId: id,
          requirementId: req.id,
          title: req.title,
          description: req.description,
          priority: req.priority,
          status: "proposed",
          basis: req.basis,
          topic: existing.brief.topic,
          acceptanceCriteria: [...req.acceptanceCriteria],
          citationIds: [...req.citationIds],
          provenance: req.citationIds
            .map((citationId) => citations.get(citationId))
            .filter((citation): citation is NonNullable<typeof citation> =>
              Boolean(citation),
            )
            .map((citation) => ({
              citationId: citation.id,
              title: citation.title,
              sourceName: citation.sourceName,
              url: citation.url,
            })),
          rationale: req.rationale,
          createdAt: prior?.createdAt || now,
          updatedAt: now,
        };
        if (prior) {
          this.store.db
            .prepare(
              "UPDATE brief_tickets SET payload=?, updated_at=? WHERE id=? AND brief_id=?",
            )
            .run(JSON.stringify(payload), now, prior.id, id);
        } else {
          created++;
          this.store.db
            .prepare(
              "INSERT INTO brief_tickets(id,brief_id,requirement_id,payload,created_at,updated_at) VALUES(?,?,?,?,?,?)",
            )
            .run(payload.id, id, req.id, JSON.stringify(payload), now, now);
        }
      }
      this.store.db.exec("COMMIT");
    } catch (error) {
      this.store.db.exec("ROLLBACK");
      throw error;
    }
    return { detail: this.get(id)!, created };
  }

  delete(id: string): boolean {
    if (!this.get(id)) return false;
    this.store.db.exec("BEGIN");
    try {
      this.store.db
        .prepare("DELETE FROM brief_tickets WHERE brief_id=?")
        .run(id);
      this.store.db
        .prepare("DELETE FROM feature_briefs WHERE id=?")
        .run(id);
      this.store.db.exec("COMMIT");
    } catch (error) {
      this.store.db.exec("ROLLBACK");
      throw error;
    }
    return true;
  }
}
