import type { Source, Story } from "../../shared/types.ts";
import { rankedPapers } from "../../shared/pagination.ts";

/** Content-type filter offered only on destinations that mix study types. */
export type ContentFilter = "all" | "research" | "tools" | "news";

/**
 * Single discriminated destination for the feed. This replaces the old
 * independent `mode` + `filter` + `topicId` states, which allowed dead-end
 * combinations such as Papers view + Tools filter (always empty).
 */
export type FeedDestination =
  | { kind: "briefing" }
  | { kind: "latest"; contentFilter: ContentFilter }
  | { kind: "papers" }
  | { kind: "tools" }
  | { kind: "articles" }
  | { kind: "saved"; contentFilter: ContentFilter }
  | { kind: "dismissed" }
  | {
      kind: "topic";
      topicId: string;
      contentFilter?: ContentFilter;
    }
  | {
      kind: "source";
      sourceId: string;
      contentFilter?: ContentFilter;
    };

export const CONTENT_FILTERS: ContentFilter[] = [
  "all",
  "research",
  "tools",
  "news",
];

function normalizeContentFilter(value: unknown): ContentFilter {
  return value === "research" || value === "tools" || value === "news"
    ? value
    : "all";
}

/**
 * Map a legacy `(mode, filter)` pair (CommandPalette `onSelectView`,
 * onboarding, wordmark) onto a destination. Dead ends collapse onto the
 * single-kind destination: e.g. legacy Papers + Tools becomes Papers,
 * never a Papers view carrying a Tools pill.
 */
export function destinationFromLegacy(
  view: string,
  filter?: string,
): FeedDestination {
  const contentFilter = normalizeContentFilter(filter);
  switch (view) {
    case "focus":
    case "briefing":
      return { kind: "briefing" };
    case "papers":
      return { kind: "papers" };
    case "tools":
      return { kind: "tools" };
    case "articles":
    case "news":
      return { kind: "articles" };
    case "saved":
      return { kind: "saved", contentFilter };
    case "dismissed":
      return { kind: "dismissed" };
    case "all":
    case "latest":
    default:
      if (contentFilter === "tools") return { kind: "tools" };
      if (contentFilter === "news") return { kind: "articles" };
      if (contentFilter === "research") return { kind: "papers" };
      return { kind: "latest", contentFilter: "all" };
  }
}

/** Content pills render only on mixed-type destinations. */
export function supportsContentFilter(destination: FeedDestination): boolean {
  return (
    destination.kind === "latest" ||
    destination.kind === "saved" ||
    destination.kind === "topic" ||
    destination.kind === "source"
  );
}

/** Effective content filter for a destination (fixed for single-kind views). */
export function contentFilterFor(destination: FeedDestination): ContentFilter {
  switch (destination.kind) {
    case "latest":
    case "saved":
      return destination.contentFilter;
    case "topic":
    case "source":
      return destination.contentFilter ?? "all";
    case "papers":
      return "research";
    case "tools":
      return "tools";
    case "articles":
      return "news";
    default:
      return "all";
  }
}

/**
 * Return the destination with a new content filter. Destinations that do
 * not support mixed types are returned unchanged, so a stray pill click
 * can never create a dead-end combination.
 */
export function withContentFilter(
  destination: FeedDestination,
  contentFilter: ContentFilter,
): FeedDestination {
  switch (destination.kind) {
    case "latest":
      return { kind: "latest", contentFilter };
    case "saved":
      return { kind: "saved", contentFilter };
    case "topic":
      return { kind: "topic", topicId: destination.topicId, contentFilter };
    case "source":
      return { kind: "source", sourceId: destination.sourceId, contentFilter };
    default:
      return destination;
  }
}

export function destinationTitle(
  destination: FeedDestination,
  names: { topicName?: string; sourceName?: string } = {},
): string {
  switch (destination.kind) {
    case "briefing":
      return "For you";
    case "latest":
      return destination.contentFilter === "research"
        ? "Papers"
        : destination.contentFilter === "tools"
          ? "Tools"
          : destination.contentFilter === "news"
            ? "Articles"
            : "Latest";
    case "papers":
      return "Papers";
    case "tools":
      return "Tools";
    case "articles":
      return "Articles";
    case "saved":
      return "Saved";
    case "dismissed":
      return "Dismissed";
    case "topic":
      return names.topicName ?? "Topic";
    case "source":
      return names.sourceName ?? "Source";
  }
}

/**
 * A story belongs to a source when its primary `sourceId` matches, or —
 * for non-arXiv sources only — when the source name appears in the
 * story's merged `sources` list (arXiv merges versions from HN etc., so
 * name matching there would over-match).
 */
export function storyMatchesSource(
  story: Story,
  sourceId: string,
  source?: Source,
): boolean {
  if (story.sourceId === sourceId) return true;
  return (
    source?.kind !== "arxiv" &&
    !!source?.name &&
    story.sources.includes(source.name)
  );
}

export interface DestinationContext {
  briefing?: Story[];
  sources?: Source[];
  paperOrder?: number[] | null;
  storiesByGroup?: Map<number, Story>;
  sortBy?: "newest" | "relevance";
}

function sortStories(stories: Story[], sortBy: "newest" | "relevance"): Story[] {
  return [...stories].sort(
    (a, b) =>
      (sortBy === "relevance" ? b.score - a.score : 0) ||
      (b.publishedAt || b.firstSeenAt).localeCompare(
        a.publishedAt || a.firstSeenAt,
      ) ||
      a.groupId - b.groupId,
  );
}

/**
 * Base candidate list for a destination, before any content filter or
 * text search is applied. Briefing and ranked-paper order are preserved;
 * every other view is sorted newest-first (or by relevance on request).
 */
export function storiesForDestination(
  stories: Story[],
  destination: FeedDestination,
  context: DestinationContext = {},
): Story[] {
  const sortBy = context.sortBy ?? "newest";
  switch (destination.kind) {
    case "briefing":
      return [...(context.briefing ?? [])];
    case "papers": {
      if (context.paperOrder) {
        return context.paperOrder
          .map((id) => context.storiesByGroup?.get(id))
          .filter((s): s is Story => !!s && !s.dismissed);
      }
      return rankedPapers(stories);
    }
    case "tools":
      return sortStories(
        stories.filter((s) => !s.dismissed && s.kind === "tools"),
        sortBy,
      );
    case "articles":
      return sortStories(
        stories.filter((s) => !s.dismissed && s.kind === "news"),
        sortBy,
      );
    case "saved":
      return sortStories(
        stories.filter((s) => s.saved && !s.dismissed),
        sortBy,
      );
    case "dismissed":
      return sortStories(
        stories.filter((s) => s.dismissed),
        sortBy,
      );
    case "topic":
      return sortStories(
        stories.filter(
          (s) =>
            !s.dismissed && s.followedTopicIds?.includes(destination.topicId),
        ),
        sortBy,
      );
    case "source": {
      const source = context.sources?.find((s) => s.id === destination.sourceId);
      return sortStories(
        stories.filter(
          (s) =>
            !s.dismissed &&
            storyMatchesSource(s, destination.sourceId, source),
        ),
        sortBy,
      );
    }
    case "latest":
    default:
      return sortStories(
        stories.filter((s) => !s.dismissed),
        sortBy,
      );
  }
}

/** Apply the destination's content filter (no-op for single-kind views). */
export function applyContentFilter(
  stories: Story[],
  destination: FeedDestination,
): Story[] {
  if (!supportsContentFilter(destination)) return stories;
  const contentFilter = contentFilterFor(destination);
  if (contentFilter === "all") return stories;
  return stories.filter((s) => s.kind === contentFilter);
}
