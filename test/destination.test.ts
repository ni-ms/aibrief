import { test } from "node:test";
import assert from "node:assert/strict";
import type { Source, Story } from "../shared/types.ts";
import {
  applyContentFilter,
  contentFilterFor,
  destinationFromLegacy,
  destinationTitle,
  storyMatchesSource,
  storiesForDestination,
  supportsContentFilter,
  withContentFilter,
  type FeedDestination,
} from "../src/lib/destination.ts";

let nextGroupId = 0;
function story(partial: Partial<Story>): Story {
  nextGroupId += 1;
  return {
    id: nextGroupId,
    groupId: nextGroupId,
    sourceId: "src-1",
    sourceName: "Source One",
    externalId: `ext-${nextGroupId}`,
    canonicalUrl: "https://example.com/item",
    title: `Story ${nextGroupId}`,
    abstract: "",
    releaseText: "",
    publishedAt: "2026-10-23T00:00:00.000Z",
    firstSeenAt: "2026-10-23T00:00:00.000Z",
    lastFetchedAt: "2026-10-23T00:00:00.000Z",
    contentHash: `hash-${nextGroupId}`,
    topics: [],
    kind: "research",
    links: [],
    sources: [],
    read: false,
    saved: false,
    dismissed: false,
    feedback: 0,
    score: 0,
    reasons: [],
    ...partial,
  } as Story;
}

function source(partial: Partial<Source>): Source {
  return {
    id: "src-1",
    kind: "rss",
    name: "Source One",
    enabled: true,
    config: {},
    lastSuccess: null,
    lastAttempt: null,
    error: null,
    ...partial,
  };
}

const ids = (stories: Story[]) => stories.map((s) => s.groupId);

test("FeedDestination legacy mapping covers every CommandPalette view", () => {
  assert.deepEqual(destinationFromLegacy("focus"), { kind: "briefing" });
  assert.deepEqual(destinationFromLegacy("all"), {
    kind: "latest",
    contentFilter: "all",
  });
  assert.deepEqual(destinationFromLegacy("all", "all"), {
    kind: "latest",
    contentFilter: "all",
  });
  assert.deepEqual(destinationFromLegacy("papers", "research"), {
    kind: "papers",
  });
  assert.deepEqual(destinationFromLegacy("all", "tools"), { kind: "tools" });
  assert.deepEqual(destinationFromLegacy("all", "news"), {
    kind: "articles",
  });
  assert.deepEqual(destinationFromLegacy("all", "research"), {
    kind: "papers",
  });
  assert.deepEqual(destinationFromLegacy("saved"), {
    kind: "saved",
    contentFilter: "all",
  });
  assert.deepEqual(destinationFromLegacy("dismissed"), {
    kind: "dismissed",
  });
  assert.deepEqual(destinationFromLegacy("unknown"), {
    kind: "latest",
    contentFilter: "all",
  });
});

test("dead-end combinations cannot be constructed via pills or legacy pairs", () => {
  // Papers + Tools pill collapses to plain Papers (no content filter field).
  const papers = destinationFromLegacy("papers", "tools");
  assert.deepEqual(papers, { kind: "papers" });
  assert.equal(contentFilterFor(papers), "research");
  assert.equal(supportsContentFilter(papers), false);
  // Even an explicit withContentFilter call cannot add a Tools pill to Papers.
  assert.deepEqual(withContentFilter(papers, "tools"), { kind: "papers" });
  assert.deepEqual(withContentFilter({ kind: "tools" }, "research"), {
    kind: "tools",
  });
  assert.deepEqual(withContentFilter({ kind: "briefing" }, "news"), {
    kind: "briefing",
  });
  assert.deepEqual(withContentFilter({ kind: "dismissed" }, "tools"), {
    kind: "dismissed",
  });
  assert.deepEqual(withContentFilter({ kind: "articles" }, "all"), {
    kind: "articles",
  });
});

test("content pills are supported only on mixed-type destinations", () => {
  const mixed: FeedDestination[] = [
    { kind: "latest", contentFilter: "all" },
    { kind: "saved", contentFilter: "tools" },
    { kind: "topic", topicId: "t1" },
    { kind: "source", sourceId: "src-1" },
  ];
  for (const d of mixed) assert.equal(supportsContentFilter(d), true, d.kind);
  const single: FeedDestination[] = [
    { kind: "briefing" },
    { kind: "papers" },
    { kind: "tools" },
    { kind: "articles" },
    { kind: "dismissed" },
  ];
  for (const d of single) assert.equal(supportsContentFilter(d), false, d.kind);
});

test("withContentFilter preserves destination identity fields", () => {
  assert.deepEqual(
    withContentFilter({ kind: "latest", contentFilter: "all" }, "news"),
    { kind: "latest", contentFilter: "news" },
  );
  assert.deepEqual(
    withContentFilter(
      { kind: "topic", topicId: "t1", contentFilter: "all" },
      "tools",
    ),
    { kind: "topic", topicId: "t1", contentFilter: "tools" },
  );
  assert.deepEqual(
    withContentFilter({ kind: "source", sourceId: "src-9" }, "research"),
    { kind: "source", sourceId: "src-9", contentFilter: "research" },
  );
  assert.equal(
    contentFilterFor({ kind: "topic", topicId: "t1" }),
    "all",
  );
  assert.equal(contentFilterFor({ kind: "tools" }), "tools");
  assert.equal(contentFilterFor({ kind: "articles" }), "news");
});

test("storiesForDestination selects briefing, latest, saved and dismissed", () => {
  const fresh = story({ kind: "research" });
  const savedTool = story({ kind: "tools", saved: true });
  const gone = story({ kind: "news", dismissed: true, saved: true });
  const all = [fresh, savedTool, gone];
  assert.deepEqual(ids(storiesForDestination(all, { kind: "briefing" }, { briefing: [fresh] })), [fresh.groupId]);
  assert.deepEqual(ids(storiesForDestination(all, { kind: "latest", contentFilter: "all" })), [fresh.groupId, savedTool.groupId]);
  assert.deepEqual(ids(storiesForDestination(all, { kind: "saved", contentFilter: "all" })), [savedTool.groupId]);
  assert.deepEqual(ids(storiesForDestination(all, { kind: "dismissed" })), [gone.groupId]);
});

test("storiesForDestination papers uses rankedPapers and stable paperOrder", () => {
  const low = story({ kind: "research", score: 1 });
  const high = story({ kind: "research", score: 9 });
  const tool = story({ kind: "tools", score: 99 });
  const dismissedPaper = story({ kind: "research", score: 50, dismissed: true });
  const all = [low, high, tool, dismissedPaper];
  assert.deepEqual(ids(storiesForDestination(all, { kind: "papers" })), [
    high.groupId,
    low.groupId,
  ]);
  const byGroup = new Map(all.map((s) => [s.groupId, s]));
  assert.deepEqual(
    ids(
      storiesForDestination(all, { kind: "papers" }, {
        paperOrder: [low.groupId, dismissedPaper.groupId, high.groupId],
        storiesByGroup: byGroup,
      }),
    ),
    [low.groupId, high.groupId],
  );
});

test("storiesForDestination tools and articles are single-kind and exclude dismissed", () => {
  const paper = story({ kind: "research" });
  const tool = story({ kind: "tools" });
  const deadTool = story({ kind: "tools", dismissed: true });
  const article = story({ kind: "news" });
  const all = [paper, tool, deadTool, article];
  assert.deepEqual(ids(storiesForDestination(all, { kind: "tools" })), [tool.groupId]);
  assert.deepEqual(ids(storiesForDestination(all, { kind: "articles" })), [article.groupId]);
});

test("storiesForDestination topic matches followedTopicIds and excludes dismissed", () => {
  const hit = story({ followedTopicIds: ["t1", "t2"] });
  const miss = story({ followedTopicIds: ["t2"] });
  const deadHit = story({ followedTopicIds: ["t1"], dismissed: true });
  const untagged = story({});
  assert.deepEqual(
    ids(
      storiesForDestination([hit, miss, deadHit, untagged], {
        kind: "topic",
        topicId: "t1",
      }),
    ),
    [hit.groupId],
  );
});

test("source destination matches by sourceId and by non-arXiv source name", () => {
  const rss = source({ id: "rss-1", kind: "rss", name: "My Blog" });
  const arxiv = source({ id: "ax-1", kind: "arxiv", name: "arXiv" });
  const byId = story({ sourceId: "rss-1", sources: ["Elsewhere"] });
  const byName = story({ sourceId: "other", sources: ["My Blog"] });
  const deadByName = story({
    sourceId: "other",
    sources: ["My Blog"],
    dismissed: true,
  });
  const arxivById = story({ sourceId: "ax-1", sources: [] });
  const arxivByNameOnly = story({ sourceId: "hn-1", sources: ["arXiv"] });
  const all = [byId, byName, deadByName, arxivById, arxivByNameOnly];

  assert.equal(storyMatchesSource(byId, "rss-1", rss), true);
  assert.equal(storyMatchesSource(byName, "rss-1", rss), true);
  // arXiv is excluded from name matching (merged HN discussions etc.).
  assert.equal(storyMatchesSource(arxivByNameOnly, "ax-1", arxiv), false);
  assert.equal(storyMatchesSource(arxivById, "ax-1", arxiv), true);
  // Without a resolved source object, only the id match applies.
  assert.equal(storyMatchesSource(byName, "rss-1", undefined), false);

  assert.deepEqual(
    ids(
      storiesForDestination(all, { kind: "source", sourceId: "rss-1" }, {
        sources: [rss, arxiv],
      }),
    ).sort(),
    [byId.groupId, byName.groupId].sort(),
  );
  assert.deepEqual(
    ids(
      storiesForDestination(all, { kind: "source", sourceId: "ax-1" }, {
        sources: [rss, arxiv],
      }),
    ),
    [arxivById.groupId],
  );
});

test("applyContentFilter narrows only mixed-type destinations", () => {
  const paper = story({ kind: "research" });
  const tool = story({ kind: "tools" });
  const article = story({ kind: "news" });
  const all = [paper, tool, article];
  assert.deepEqual(
    ids(applyContentFilter(all, { kind: "latest", contentFilter: "tools" })),
    [tool.groupId],
  );
  assert.deepEqual(
    ids(applyContentFilter(all, { kind: "source", sourceId: "s", contentFilter: "news" })),
    [article.groupId],
  );
  assert.deepEqual(
    ids(applyContentFilter(all, { kind: "topic", topicId: "t", contentFilter: "research" })),
    [paper.groupId],
  );
  // Single-kind destinations pass through untouched (already kind-scoped).
  assert.deepEqual(applyContentFilter(all, { kind: "papers" }), all);
  assert.deepEqual(applyContentFilter(all, { kind: "briefing" }), all);
});

test("destinationTitle labels every kind", () => {
  assert.equal(destinationTitle({ kind: "briefing" }), "For you");
  assert.equal(destinationTitle({ kind: "latest", contentFilter: "all" }), "Latest");
  assert.equal(destinationTitle({ kind: "papers" }), "Papers");
  assert.equal(destinationTitle({ kind: "tools" }), "Tools");
  assert.equal(destinationTitle({ kind: "articles" }), "Articles");
  assert.equal(destinationTitle({ kind: "saved", contentFilter: "all" }), "Saved");
  assert.equal(destinationTitle({ kind: "dismissed" }), "Dismissed");
  assert.equal(
    destinationTitle({ kind: "topic", topicId: "t1" }, { topicName: "Quantum" }),
    "Quantum",
  );
  assert.equal(
    destinationTitle({ kind: "source", sourceId: "s1" }, { sourceName: "arXiv" }),
    "arXiv",
  );
});
