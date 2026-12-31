// Synthetic fixtures only; no user database or network access is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.ts";
import { BriefService } from "../server/briefs.ts";
import { briefRoutes } from "../server/routes/briefs.ts";
import {
  applyBriefEdit,
  BriefEditError,
  draftFeatureBrief,
  type BriefSourceInput,
  type FeatureBriefInput,
} from "../shared/feature-brief.ts";
import type { FeatureBrief, Source } from "../shared/types.ts";

function ingestFixture(store: Store) {
  const arxiv = store.sources().find((s) => s.kind === "arxiv")!;
  const hn = store.sources().find((s) => s.kind === "hn")!;
  // Paper + Hacker News discussion share an arXiv identity and cluster together.
  store.ingest(arxiv, [
    {
      externalId: "fixture-arxiv-1",
      canonicalUrl: "https://arxiv.org/abs/2610.10001",
      title: "Evidence-linked research trails for claim verification",
      abstract:
        "Researchers struggle to trace claims across papers because citations are scattered. We present evidence-linked trails with pinned versions. However, manual verification remains a limitation and our evaluation is preliminary.",
      releaseText: "",
      publishedAt: "2026-10-01T00:00:00Z",
      topics: ["AI & machine learning"],
      kind: "research",
      metadata: {
        arxivId: "2610.10001",
        authors: ["Ada Lovelace", "Alan Turing"],
      },
      links: [
        { label: "arXiv", url: "https://arxiv.org/abs/2610.10001" },
      ],
    },
  ]);
  store.ingest(hn, [
    {
      externalId: "fixture-hn-1",
      canonicalUrl: "https://news.ycombinator.com/item?id=990001",
      title: "Show HN: Evidence-linked trails for tracing research citations",
      abstract:
        "Users need a faster way to verify citations and trace claims across papers. Manual provenance tracking is tedious and difficult.",
      releaseText: "",
      publishedAt: "2026-10-15T00:00:00Z",
      topics: ["AI & machine learning"],
      kind: "news",
      links: [
        { label: "arXiv", url: "https://arxiv.org/abs/2610.10001" },
      ],
    },
  ]);
  // A separate paper without a shared identity tests clustering by theme only when similar enough.
  store.ingest(arxiv, [
    {
      externalId: "fixture-arxiv-2",
      canonicalUrl: "https://arxiv.org/abs/2610.10002",
      title: "Evidence provenance for automated claim verification systems",
      abstract:
        "Existing tools fail to verify claims without source provenance. We show citations improve trust but our study has a small sample. In contrast, prior systems reported mixed results for provenance checks.",
      releaseText: "",
      publishedAt: "2026-11-01T00:00:00Z",
      topics: ["AI & machine learning"],
      kind: "research",
      metadata: {
        arxivId: "2610.10002",
        authors: ["Grace Hopper"],
      },
      links: [
        { label: "arXiv", url: "https://arxiv.org/abs/2610.10002" },
      ],
    },
  ]);
  // Article source with readable text saved in the local library.
  const blog: Source = {
    id: "fixture-blog",
    kind: "rss",
    name: "Research Notes Blog",
    enabled: true,
    config: { url: "https://blog.example.org/feed" },
    lastSuccess: null,
    lastAttempt: null,
    error: null,
  };
  store.ingest(blog, [
    {
      externalId: "fixture-blog-1",
      canonicalUrl: "https://blog.example.org/claim-provenance",
      title: "Tracing citation provenance in evidence briefs",
      abstract: "",
      releaseText: "",
      publishedAt: "2026-09-20T00:00:00Z",
      topics: ["Research workflow"],
      kind: "news",
      links: [
        { label: "Blog", url: "https://blog.example.org/claim-provenance" },
      ],
    },
  ]);
  const articleItem = store
    .items()
    .find((item) => item.canonicalUrl === "https://blog.example.org/claim-provenance")!;
  store.db
    .prepare("INSERT INTO readable_articles VALUES(?,?,?,?,?)")
    .run(
      articleItem.id,
      articleItem.contentHash,
      articleItem.canonicalUrl,
      "Product teams need traceable evidence when turning research into requirements. Citations connect each claim to its collected source, yet manual evidence gathering is slow. A structured brief should preserve provenance and flag uncertainty.",
      "2026-12-01T00:00:00.000Z",
    );

  const story1 = store
    .stories()
    .find((story) => story.title.includes("Evidence-linked research trails"))!;
  store.setState(story1.groupId, {
    saved: true,
    note: "We need to trace citations back to the original paper when drafting a brief.",
  });

  // Unrelated story must never be cited.
  store.ingest(arxiv, [
    {
      externalId: "fixture-unrelated",
      canonicalUrl: "https://arxiv.org/abs/2610.99999",
      title: "Sourdough fermentation schedules and hydration",
      abstract:
        "Bread dough fermentation and hydration ratios for artisan sourdough baking.",
      releaseText: "",
      publishedAt: "2026-10-05T00:00:00Z",
      topics: ["Food"],
      kind: "research",
      metadata: { arxivId: "2610.99999" },
      links: [
        { label: "arXiv", url: "https://arxiv.org/abs/2610.99999" },
      ],
    },
  ]);
  // Dismissed matching story must not be cited.
  store.ingest(arxiv, [
    {
      externalId: "fixture-dismissed",
      canonicalUrl: "https://arxiv.org/abs/2610.10003",
      title: "Citation provenance dashboards for claim verification",
      abstract:
        "Researchers need provenance dashboards to trace citations and verify claims.",
      releaseText: "",
      publishedAt: "2026-10-10T00:00:00Z",
      topics: ["AI & machine learning"],
      kind: "research",
      metadata: { arxivId: "2610.10003" },
      links: [
        { label: "arXiv", url: "https://arxiv.org/abs/2610.10003" },
      ],
    },
  ]);
  const dismissedStory = store
    .stories()
    .find((story) => story.canonicalUrl.includes("2610.10003"))!;
  store.setState(dismissedStory.groupId, { dismissed: true });

  store.meta(
    "preference:feedback-log",
    JSON.stringify([
      {
        id: "fb-trace",
        category: "ui",
        message:
          "I need to trace citations back to the collected paper when drafting a brief.",
        createdAt: "2026-10-20T00:00:00.000Z",
      },
      {
        id: "fb-bread",
        category: "other",
        message: "The sourdough recipe timer should support bread baking.",
        createdAt: "2026-10-21T00:00:00.000Z",
      },
    ]),
  );
}

const topic = "How can we help researchers trace claims and citations with provenance?";

function baseSources(): BriefSourceInput[] {
  return [
    {
      id: "paper:1",
      kind: "paper",
      title: "Evidence-linked research trails for claim verification",
      body: "Researchers struggle to trace claims across papers because citations are scattered. We present evidence-linked trails with pinned versions. However, manual verification remains a limitation and our evaluation is preliminary.",
      sourceName: "arXiv",
      sourceKind: "arxiv",
      url: "https://arxiv.org/abs/2610.10001",
      publishedAt: "2026-10-01T00:00:00Z",
      authors: ["Ada Lovelace"],
      clusterKeys: ["arxiv:2610.10001", "url:https://arxiv.org/abs/2610.10001"],
      scope: "abstract",
    },
    {
      id: "discussion:1",
      kind: "discussion",
      title: "Show HN: Evidence-linked trails for tracing research citations",
      body: "Users need a faster way to verify citations and trace claims across papers. Manual provenance tracking is tedious and difficult.",
      sourceName: "Hacker News",
      sourceKind: "hn",
      url: "https://news.ycombinator.com/item?id=1",
      publishedAt: "2026-10-15T00:00:00Z",
      clusterKeys: ["arxiv:2610.10001", "url:https://arxiv.org/abs/2610.10001"],
      scope: "post",
    },
    {
      id: "article:1",
      kind: "article",
      title: "Tracing citation provenance in evidence briefs",
      body: "Product teams need traceable evidence when turning research into requirements. Citations connect each claim to its collected source. However, prior studies disagree about whether provenance checks improve trust.",
      sourceName: "Research Blog",
      sourceKind: "rss",
      url: "https://blog.example.org/post",
      publishedAt: "2026-11-10T00:00:00Z",
      clusterKeys: ["url:https://blog.example.org/post"],
      scope: "article",
    },
    {
      id: "feedback:1",
      kind: "feedback",
      title: "Feedback · ui",
      body: "I need to trace citations back to the collected paper when drafting a brief.",
      sourceName: "Your feedback",
      publishedAt: "2026-11-20T00:00:00Z",
      clusterKeys: ["feedback:fb-1"],
      scope: "feedback",
    },
    {
      id: "unrelated:1",
      kind: "paper",
      title: "Sourdough fermentation schedules",
      body: "Bread dough needs rest and hydration for artisan baking.",
      sourceName: "arXiv",
      url: "https://arxiv.org/abs/2610.99999",
      clusterKeys: ["arxiv:2610.99999"],
    },
    {
      id: "dismissed:1",
      kind: "paper",
      title: "Citation provenance dashboards",
      body: "Researchers need provenance dashboards to trace citations.",
      sourceName: "arXiv",
      clusterKeys: ["arxiv:2610.00004"],
      dismissed: true,
    },
  ];
}

function input(overrides: Partial<FeatureBriefInput> = {}): FeatureBriefInput {
  return {
    topic,
    sources: baseSources(),
    totalStories: 6,
    totalFeedback: 1,
    generatedAt: "2026-12-31T00:00:00.000Z",
    briefId: "brief-fixed",
    ...overrides,
  };
}

function allCitationRefs(brief: FeatureBrief) {
  const ids = new Set(brief.citations.map((citation) => citation.id));
  const refs: { where: string; id: string }[] = [];
  for (const signal of brief.problemSignals) {
    for (const id of signal.citationIds) refs.push({ where: `signal:${signal.id}`, id });
    for (const quote of signal.quotes) refs.push({ where: `signal-quote:${signal.id}`, id: quote.citationId });
  }
  for (const need of brief.userNeeds) {
    for (const id of need.citationIds) refs.push({ where: `need:${need.id}`, id });
    for (const quote of need.quotes) refs.push({ where: `need-quote:${need.id}`, id: quote.citationId });
  }
  for (const item of brief.disagreements) {
    for (const id of item.citationIds) refs.push({ where: `disagreement:${item.id}`, id });
    for (const quote of item.quotes) refs.push({ where: `disagreement-quote:${item.id}`, id: quote.citationId });
  }
  for (const req of brief.candidateRequirements) {
    for (const id of req.citationIds) refs.push({ where: `requirement:${req.id}`, id });
    for (const quote of req.quotes) refs.push({ where: `requirement-quote:${req.id}`, id: quote.citationId });
  }
  for (const cluster of brief.evidenceClusters) {
    for (const id of cluster.citationIds) refs.push({ where: `cluster:${cluster.id}`, id });
  }
  for (const ref of refs) {
    assert.ok(ids.has(ref.id), `${ref.where} references unknown citation ${ref.id}`);
  }
  return refs;
}

test("feature brief engine clusters multi-source evidence, cites real records, and extracts structured sections", () => {
  const brief = draftFeatureBrief(input());
  assert.equal(brief.mode, "evidence");
  assert.equal(brief.id, "brief-fixed");
  assert.equal(brief.topic, topic);
  assert.equal(brief.library.matchedStories, 3);
  assert.equal(brief.library.matchedFeedback, 1);
  assert.equal(brief.citations.length, 4);

  const kinds = new Set(brief.citations.map((citation) => citation.kind));
  assert.ok(kinds.has("paper"));
  assert.ok(kinds.has("discussion"));
  assert.ok(kinds.has("article"));
  assert.ok(kinds.has("feedback"));
  assert.ok(!brief.citations.some((citation) => citation.title.includes("Sourdough")));
  assert.ok(!brief.citations.some((citation) => citation.title.includes("dashboards")));

  const linked = brief.citations.filter((citation) =>
    citation.clusterId === brief.evidenceClusters.find((cluster) => cluster.citationIds.includes(citation.id))?.id,
  );
  const multiSourceCluster = brief.evidenceClusters.find(
    (cluster) => cluster.citationIds.length >= 2 && cluster.kind === "mixed",
  );
  assert.ok(multiSourceCluster, "linked paper + discussion + note should share a cluster");
  assert.ok(multiSourceCluster!.citationIds.length >= 2);
  assert.equal(linked.length, brief.citations.length);

  assert.ok(brief.problemSignals.length > 0);
  assert.ok(brief.problemSignals.some((signal) => signal.kind === "feedback"));
  assert.ok(brief.userNeeds.length > 0);
  assert.ok(brief.userNeeds.some((need) => need.confidence === "high"));
  assert.ok(brief.disagreements.some((item) => item.kind === "disagreement"));
  assert.ok(brief.disagreements.some((item) => item.kind === "uncertainty"));
  assert.ok(brief.confidence.score >= 40);
  assert.ok(brief.confidence.rationale.length >= 2);
  assert.ok(brief.candidateRequirements.length >= 2);
  const scores = brief.candidateRequirements.map((req) => req.priorityScore);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.equal(brief.candidateRequirements[0].priority, "P1");

  // Every reference resolves to a real citation, and every quote is in its cited body.
  const refs = allCitationRefs(brief);
  assert.ok(refs.length > 0);
  const sourceById = new Map(baseSources().map((source) => [source.id, source]));
  const citationByTitle = new Map(
    baseSources().map((source) => [source.title, source]),
  );
  for (const quote of [
    ...brief.problemSignals.flatMap((signal) => signal.quotes),
    ...brief.userNeeds.flatMap((need) => need.quotes),
    ...brief.disagreements.flatMap((item) => item.quotes),
    ...brief.candidateRequirements.flatMap((req) => req.quotes),
  ]) {
    const citation = brief.citations.find((item) => item.id === quote.citationId)!;
    const source = citationByTitle.get(citation.title) || sourceById.get(citation.title);
    assert.ok(source, `missing source for ${citation.title}`);
    const body = source!.body.replace(/\s+/g, " ");
    assert.ok(
      body.includes(quote.quote.replace(/…$/, "")),
      `quote must come from cited source: ${quote.quote}`,
    );
  }
  assert.equal(
    (brief.evidenceClusters.flatMap((cluster) => cluster.citationIds)).sort().join(","),
    brief.citations.map((citation) => citation.id).sort().join(","),
  );

  // Deterministic when identity/time inputs are fixed.
  assert.deepEqual(draftFeatureBrief(input()), brief);
});

test("feature brief engine falls back to clearly labeled repo-grounded proposals with real file references", () => {
  const empty = draftFeatureBrief({
    topic: "browser notifications for mobile users",
    sources: [],
    totalStories: 0,
    totalFeedback: 0,
    generatedAt: "2026-12-31T00:00:00.000Z",
    briefId: "repo-fixed",
  });
  assert.equal(empty.mode, "repo_grounded");
  assert.equal(empty.citations.length, 0);
  assert.equal(empty.evidenceClusters.length, 0);
  assert.match(empty.notice, /No relevant collected evidence/i);
  assert.match(empty.notice, /repo-grounded proposal/i);
  assert.equal(empty.confidence.level, "low");
  assert.equal(empty.library.matchedStories, 0);
  assert.ok(empty.candidateRequirements.length >= 1);
  assert.ok(empty.problemSignals.every((signal) => signal.basis === "repo"));
  assert.ok(empty.userNeeds.every((need) => need.basis === "repo"));
  assert.ok(empty.disagreements.some((item) => item.kind === "uncertainty"));
  for (const req of empty.candidateRequirements) {
    assert.equal(req.basis, "repo");
    assert.deepEqual(req.citationIds, []);
    assert.deepEqual(req.quotes, []);
    assert.ok(req.repoReferences && req.repoReferences.length > 0);
    for (const ref of req.repoReferences || []) {
      assert.ok(existsSync(ref.path), `repo reference must exist: ${ref.path}`);
    }
    assert.notEqual(req.priority, "P1");
  }

  // Unrelated collected items still qualify as "no relevant evidence".
  const unrelated = draftFeatureBrief({
    topic: "browser notifications for mobile users",
    sources: baseSources(),
    totalStories: 6,
    totalFeedback: 1,
    generatedAt: "2026-12-31T00:00:00.000Z",
    briefId: "repo-unrelated",
  });
  assert.equal(unrelated.mode, "repo_grounded");
  assert.equal(unrelated.library.matchedStories, 0);
  assert.equal(unrelated.library.totalStories, 6);
  assert.equal(unrelated.citations.length, 0);
  // Stop-word-only topics must not invent evidence.
  const stopwords = draftFeatureBrief({
    topic: "how can we help users improve the product",
    sources: baseSources(),
    totalStories: 6,
    totalFeedback: 1,
    briefId: "repo-stopword",
  });
  assert.equal(stopwords.mode, "repo_grounded");
  assert.equal(stopwords.citations.length, 0);
});

test("feature brief relevance rejects single generic term matches for multi-term topics", () => {
  const brief = draftFeatureBrief({
    topic: "browser notifications for mobile users",
    sources: [
      {
        id: "mobile-only",
        kind: "paper",
        title: "Mobile sensor calibration",
        body: "Mobile sensors mounted on vehicles measure air quality.",
        sourceName: "arXiv",
        clusterKeys: ["arxiv:mobile-only"],
        scope: "abstract",
      },
      {
        id: "relevant",
        kind: "article",
        title: "Browser notifications on mobile devices",
        body: "Notifications help users return to important updates on mobile browsers.",
        sourceName: "Blog",
        clusterKeys: ["url:relevant"],
        scope: "article",
      },
    ],
    totalStories: 2,
    totalFeedback: 0,
    generatedAt: "2026-12-31T00:00:00.000Z",
    briefId: "relevance-filter",
  });
  assert.equal(brief.mode, "evidence");
  assert.deepEqual(
    brief.citations.map((citation) => citation.title),
    ["Browser notifications on mobile devices"],
  );
});

test("feature brief edit merge preserves immutable provenance and rejects structural injection", () => {
  const brief = draftFeatureBrief(input());
  const edit = {
    topic: "Edited topic: traceable citations",
    problemSignals: brief.problemSignals.map((item) => ({
      id: item.id,
      text: `Edited ${item.text}`,
    })),
    userNeeds: brief.userNeeds.map((item) => ({
      id: item.id,
      text: `Edited ${item.text}`,
    })),
    disagreements: brief.disagreements.map((item) => ({
      id: item.id,
      text: `Edited ${item.text}`,
    })),
    confidence: { level: "medium" as const, rationale: ["Edited rationale."] },
    candidateRequirements: brief.candidateRequirements.map((item) => ({
      id: item.id,
      title: `Edited ${item.title}`,
      description: `Edited ${item.description}`,
      priority: item.priority,
      rationale: `Edited ${item.rationale}`,
      acceptanceCriteria: ["Edited acceptance criterion."],
    })),
  };
  const edited = applyBriefEdit(brief, edit, "2026-12-31T01:00:00.000Z");
  assert.equal(edited.topic, edit.topic);
  assert.equal(edited.editedAt, "2026-12-31T01:00:00.000Z");
  assert.equal(edited.updatedAt, "2026-12-31T01:00:00.000Z");
  assert.deepEqual(edited.citations, brief.citations);
  assert.deepEqual(edited.evidenceClusters, brief.evidenceClusters);
  assert.deepEqual(
    edited.candidateRequirements.map((r) => r.citationIds),
    brief.candidateRequirements.map((r) => r.citationIds),
  );
  assert.deepEqual(
    edited.candidateRequirements.map((r) => r.quotes),
    brief.candidateRequirements.map((r) => r.quotes),
  );
  assert.deepEqual(
    edited.problemSignals.map((r) => r.quotes),
    brief.problemSignals.map((r) => r.quotes),
  );
  assert.equal(edited.confidence.score, brief.confidence.score);
  assert.equal(edited.confidence.level, "medium");
  assert.throws(
    () =>
      applyBriefEdit(brief, {
        ...edit,
        candidateRequirements: edit.candidateRequirements.slice(1),
      }),
    BriefEditError,
  );
  assert.throws(
    () =>
      applyBriefEdit(brief, {
        ...edit,
        problemSignals: [
          ...edit.problemSignals,
          { id: "injected", text: "Invented signal" },
        ],
      }),
    BriefEditError,
  );
});

test("brief API drafts, lists, edits, promotes selected requirements idempotently, and deletes", async () => {
  const store = new Store(":memory:");
  const router = briefRoutes(store);
  try {
    ingestFixture(store);
    const list0 = await router.dispatch("/briefs", "GET");
    assert.equal(list0?.status, 200);
    assert.deepEqual(list0?.body, []);

    const draft = await router.dispatch("/briefs/draft", "POST", { topic });
    assert.equal(draft?.status, 201);
    const created = draft!.body as {
      brief: FeatureBrief;
      tickets: unknown[];
    };
    const brief = created.brief;
    assert.equal(brief.mode, "evidence");
    assert.deepEqual(created.tickets, []);
    assert.equal(brief.library.totalStories, 5);
    assert.ok(brief.citations.some((citation) => citation.kind === "paper"));
    assert.ok(brief.citations.some((citation) => citation.kind === "discussion"));
    assert.ok(brief.citations.some((citation) => citation.kind === "article"));
    assert.ok(brief.citations.some((citation) => citation.kind === "feedback"));
    assert.ok(brief.citations.some((citation) => citation.kind === "note"));
    assert.ok(!brief.citations.some((citation) => citation.title.includes("dashboards")));
    const refs = allCitationRefs(brief);
    assert.ok(refs.length > 0);

    const list1 = await router.dispatch("/briefs", "GET");
    assert.equal(list1?.status, 200);
    const summaries = list1!.body as Array<{
      id: string;
      mode: string;
      citationCount: number;
      requirementCount: number;
      ticketCount: number;
    }>;
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].id, brief.id);
    assert.equal(summaries[0].mode, "evidence");
    assert.equal(summaries[0].citationCount, brief.citations.length);
    assert.equal(summaries[0].ticketCount, 0);

    const detail = await router.dispatch(`/briefs/${brief.id}`, "GET");
    assert.equal(detail?.status, 200);
    assert.equal((detail!.body as { brief: FeatureBrief }).brief.id, brief.id);

    const editBody = {
      topic: "Edited: traceable citations for product decisions",
      problemSignals: brief.problemSignals.map((item) => ({
        id: item.id,
        text: `Edited signal: ${item.text}`,
      })),
      userNeeds: brief.userNeeds.map((item) => ({
        id: item.id,
        text: `Edited need: ${item.text}`,
      })),
      disagreements: brief.disagreements.map((item) => ({
        id: item.id,
        text: `Edited caveat: ${item.text}`,
      })),
      confidence: { level: "medium", rationale: ["Edited by the user."] },
      candidateRequirements: brief.candidateRequirements.map((item) => ({
        id: item.id,
        title: `Edited ${item.title}`,
        description: `Edited ${item.description}`,
        priority: item.priority,
        rationale: `Edited ${item.rationale}`,
        acceptanceCriteria: ["User-edited acceptance criterion."],
      })),
    };
    const saved = await router.dispatch(`/briefs/${brief.id}`, "PUT", editBody);
    assert.equal(saved?.status, 200);
    const savedBrief = (saved!.body as { brief: FeatureBrief }).brief;
    assert.equal(savedBrief.topic, editBody.topic);
    assert.equal(savedBrief.problemSignals[0].text, editBody.problemSignals[0].text);
    assert.equal(savedBrief.candidateRequirements[0].title, editBody.candidateRequirements[0].title);
    assert.deepEqual(
      savedBrief.citations,
      JSON.parse(JSON.stringify(brief.citations)),
    );
    assert.deepEqual(savedBrief.evidenceClusters, brief.evidenceClusters);
    assert.ok(savedBrief.editedAt);
    assert.deepEqual(savedBrief.candidateRequirements[0].citationIds, brief.candidateRequirements[0].citationIds);
    assert.deepEqual(savedBrief.candidateRequirements[0].quotes, brief.candidateRequirements[0].quotes);

    const invalidEdit = await router.dispatch(`/briefs/${brief.id}`, "PUT", {
      ...editBody,
      problemSignals: editBody.problemSignals.slice(1),
    });
    assert.equal(invalidEdit?.status, 400);
    const missingBrief = await router.dispatch("/briefs/missing", "PUT", editBody);
    assert.equal(missingBrief?.status, 404);

    const chosen = savedBrief.candidateRequirements.slice(0, 2).map((r) => r.id);
    const promoted = await router.dispatch(`/briefs/${brief.id}/tickets`, "POST", {
      requirementIds: chosen,
    });
    assert.equal(promoted?.status, 201);
    const promotedBody = promoted!.body as {
      brief: FeatureBrief;
      tickets: Array<{
        id: string;
        briefId: string;
        requirementId: string;
        title: string;
        status: string;
        priority: string;
        basis: string;
        citationIds: string[];
        acceptanceCriteria: string[];
        provenance: Array<{ citationId: string; title: string; sourceName: string; url?: string }>;
      }>;
    };
    assert.equal(promotedBody.tickets.length, 2);
    assert.deepEqual(
      promotedBody.tickets.map((t) => t.requirementId).sort(),
      [...chosen].sort(),
    );
    for (const ticket of promotedBody.tickets) {
      const req = savedBrief.candidateRequirements.find((r) => r.id === ticket.requirementId)!;
      assert.equal(ticket.briefId, brief.id);
      assert.equal(ticket.status, "proposed");
      assert.equal(ticket.title, req.title);
      assert.equal(ticket.basis, "evidence");
      assert.equal(ticket.priority, req.priority);
      assert.deepEqual(ticket.citationIds, req.citationIds);
      assert.deepEqual(ticket.acceptanceCriteria, req.acceptanceCriteria);
      for (const citationId of ticket.citationIds)
        assert.ok(brief.citations.some((citation) => citation.id === citationId));
      assert.equal(ticket.provenance.length, req.citationIds.length);
    }

    // Promoting the same requirements again is idempotent and returns 200.
    const again = await router.dispatch(`/briefs/${brief.id}/tickets`, "POST", {
      requirementIds: chosen,
    });
    assert.equal(again?.status, 200);
    assert.equal((again!.body as { tickets: unknown[] }).tickets.length, 2);
    const unknownReq = await router.dispatch(`/briefs/${brief.id}/tickets`, "POST", {
      requirementIds: ["R999"],
    });
    assert.equal(unknownReq?.status, 400);
    assert.equal(
      (await router.dispatch("/briefs/missing/tickets", "POST", {
        requirementIds: chosen,
      }))?.status,
      404,
    );

    const list2 = await router.dispatch("/briefs", "GET");
    assert.equal((list2!.body as Array<{ ticketCount: number }>)[0].ticketCount, 2);

    const removed = await router.dispatch(`/briefs/${brief.id}`, "DELETE");
    assert.equal(removed?.status, 200);
    assert.equal((await router.dispatch(`/briefs/${brief.id}`, "GET"))?.status, 404);
    assert.equal((await router.dispatch(`/briefs/${brief.id}`, "DELETE"))?.status, 404);
    assert.equal(
      (store.db.prepare("SELECT COUNT(*) AS n FROM brief_tickets").get() as { n: number }).n,
      0,
    );
  } finally {
    store.close();
  }
});

test("brief API returns a repo-grounded draft and promotes repo proposal tickets when no evidence matches", async () => {
  const store = new Store(":memory:");
  const router = briefRoutes(store);
  try {
    const draft = await router.dispatch("/briefs/draft", "POST", {
      topic: "browser notifications for mobile users",
    });
    assert.equal(draft?.status, 201);
    const body = draft!.body as { brief: FeatureBrief; tickets: unknown[] };
    const brief = body.brief;
    assert.equal(brief.mode, "repo_grounded");
    assert.equal(brief.citations.length, 0);
    assert.match(brief.notice, /No relevant collected evidence/i);
    assert.equal(brief.library.totalStories, 0);
    assert.ok(brief.candidateRequirements.length >= 1);
    assert.ok(brief.candidateRequirements.every((r) => r.basis === "repo"));
    assert.ok(
      brief.candidateRequirements.every((r) =>
        r.repoReferences?.some((ref) => existsSync(ref.path)),
      ),
    );
    const reqId = brief.candidateRequirements[0].id;
    const promoted = await router.dispatch(`/briefs/${brief.id}/tickets`, "POST", {
      requirementIds: [reqId],
    });
    assert.equal(promoted?.status, 201);
    const tickets = (promoted!.body as { tickets: Array<{ status: string; basis: string; citationIds: string[]; provenance: unknown[] }> }).tickets;
    assert.equal(tickets.length, 1);
    assert.equal(tickets[0].status, "proposed");
    assert.equal(tickets[0].basis, "repo");
    assert.deepEqual(tickets[0].citationIds, []);
    assert.deepEqual(tickets[0].provenance, []);
  } finally {
    store.close();
  }
});

test("brief drafts and tickets persist across reopening and additive migration recreates missing tables", () => {
  const directory = mkdtempSync(join(tmpdir(), "fieldnotes-briefs-"));
  const path = join(directory, "briefs.sqlite");
  let store = new Store(path);
  try {
    ingestFixture(store);
    const service = new BriefService(store);
    const detail = service.draft(topic, "2026-12-31T00:00:00.000Z");
    const reqId = detail.brief.candidateRequirements[0].id;
    const promoted = service.promote(detail.brief.id, [reqId]);
    assert.equal(promoted?.created, 1);
    const story = store
      .stories()
      .find((item) => item.title.includes("Evidence-linked research trails"))!;
    assert.equal(story.saved, true);
    store.close();

    // Simulate an older database missing the new additive tables.
    store = new Store(path);
    store.db.exec("DROP TABLE brief_tickets; DROP TABLE feature_briefs;");
    store.close();

    store = new Store(path);
    const migrated = new BriefService(store);
    assert.deepEqual(migrated.list(), []);
    const reopenedStory = store
      .stories()
      .find((item) => item.title.includes("Evidence-linked research trails"))!;
    assert.equal(reopenedStory.saved, true);
    const redraft = migrated.draft(topic, "2026-12-31T00:00:00.000Z");
    assert.ok(redraft.brief.citations.length > 0);
    const again = migrated.promote(redraft.brief.id, [
      redraft.brief.candidateRequirements[0].id,
    ]);
    assert.equal(again?.created, 1);
    assert.equal(again?.detail.tickets.length, 1);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
