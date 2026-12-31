// Synthetic excerpts and a fake local engine; no model download or remote inference.
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.ts";
import { Collector } from "../server/collector.ts";
import { createApp } from "../server/app.ts";
import { LocalAI } from "../src/local-ai.ts";
import {
  DEPTH_SETTINGS,
  LEGACY_PROMPT_VERSION,
  SUMMARY_DEPTHS,
  SOURCE_LIMIT,
  SummarySchema,
  summaryInput,
  summaryInterests,
  summaryScope,
} from "../shared/summary.ts";
import type { Story } from "../shared/types.ts";
const result = {
  whatChanged: "A bounded method.",
  whyItMatters: "Relevant to the query.",
  evidence: "Methods missing from this abstract.",
  topics: ["Test"],
};
const resultWithProject = {
  ...result,
  nextSteps: [
    "Trace equation 3 in Section 2 against the reported speedup",
    "Inspect the benchmark script named in the abstract",
  ],
  projectIdea: {
    title: "Bounded Method Reproduction",
    estimate: "~2 hrs",
    stack: "Python",
    goal: "Reproduce the bounded method on the synthetic fixture.",
    milestones: ["Build the fixture", "Run the bounded method"],
  },
};
function fixture(store: Store): Story {
  store.ingest(store.sources()[0], [
    {
      externalId: "2610.12345",
      canonicalUrl: "https://arxiv.org/abs/2610.12345",
      title: "TEST FIXTURE: bounded abstract",
      abstract: "Only a short abstract is supplied.",
      releaseText: "",
      publishedAt: null,
      kind: "research",
      topics: [],
      links: [],
    },
  ]);
  return store.stories()[0];
}
test("every depth sends its prompt and output budget with the same bounded exact source input", async () => {
  const store = new Store(":memory:");
  try {
    const story = { ...fixture(store), abstract: "x".repeat(6000) };
    for (const depth of SUMMARY_DEPTHS) {
      const ai = new LocalAI();
      let request: any;
      ai.engine = {
        chat: {
          completions: {
            create: async (options: unknown) => {
              request = options;
              return {
                choices: [{ message: { content: JSON.stringify(result) } }],
              };
            },
          },
        },
      } as unknown as NonNullable<LocalAI["engine"]>;
      assert.deepEqual(await ai.summarize(story, "quantum", depth), result);
      assert.equal(request.max_tokens, DEPTH_SETTINGS[depth].tokens);
      assert.ok(
        request.messages[0].content.includes(DEPTH_SETTINGS[depth].instruction),
      );
      const input = request.messages.at(-1).content;
      assert.equal(input, summaryInput(story, "quantum"));
      assert.equal(JSON.parse(input).SOURCE.length, SOURCE_LIMIT);
      assert.equal(JSON.parse(input).sourceScope, "Abstract only");
    }
    assert.equal(
      summaryScope({ ...story, abstract: "", releaseText: "Notes" }),
      "Release excerpt",
    );
    assert.equal(
      summaryScope({ ...story, kind: "news", sourceKind: "rss" }),
      "Article excerpt",
    );
    assert.equal(summaryScope({ ...story, sourceKind: "hn" }), "Post excerpt");
  } finally {
    store.close();
  }
});
test("canceling an active generation rejects its result and interrupts the local engine", async () => {
  const store = new Store(":memory:");
  try {
    const ai = new LocalAI();
    let interrupted = false;
    ai.engine = {
      chat: { completions: { create: () => new Promise(() => {}) } },
      interruptGenerate: () => {
        interrupted = true;
      },
    } as unknown as NonNullable<LocalAI["engine"]>;
    const work = ai.summarize(fixture(store), "quantum", "detailed");
    ai.cancel();
    await assert.rejects(work, /canceled/);
    assert.equal(interrupted, true);
    assert.equal(ai.engine, undefined);
  } finally {
    store.close();
  }
});
test("summary API isolates depths, exact input, interests and model; stale writes are rejected", async () => {
  const store = new Store(":memory:");
  const story = fixture(store);
  const server = createApp(store, new Collector(store)).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as { port: number };
  const root = `http://127.0.0.1:${address.port}/api/summaries/${story.id}`;
  async function write(depth = "brief", patch: Record<string, unknown> = {}) {
    return fetch(root, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contentHash: story.contentHash,
        inputText: summaryInput(story, summaryInterests(store.profile())),
        depth,
        model: "fixture-model",
        interestKey: "fixture-interests",
        result,
        ...patch,
      }),
    });
  }
  async function read(depth = "brief", extra = "") {
    return (
      await fetch(
        `${root}?model=fixture-model&interestKey=fixture-interests&depth=${depth}${extra}`,
      )
    ).json();
  }
  try {
    assert.equal((await write()).status, 200);
    assert.deepEqual((await read()).result, result);
    assert.equal(await read("detailed"), null);
    assert.equal(await read("standard"), null);
    assert.equal((await write("detailed")).status, 200);
    assert.equal((await read("detailed")).depth, "detailed");
    assert.equal((await write("invalid")).status, 400);
    assert.equal(
      (await write("brief", { inputText: "Different source" })).status,
      409,
    );
    assert.equal(
      (await write("brief", { contentHash: "a".repeat(64) })).status,
      409,
    );
    assert.equal(
      await (
        await fetch(
          `${root}?model=other&interestKey=fixture-interests&depth=brief`,
        )
      ).json(),
      null,
    );
    const before = summaryInput(story, summaryInterests(store.profile()));
    store.saveProfile({ ...store.profile(), prompt: "Changed priorities" });
    assert.equal(await read(), null);
    assert.equal((await write("brief", { inputText: before })).status, 409);
    store.ingest(store.sources()[0], [
      { ...story, abstract: "Changed evidence." },
    ]);
    assert.equal(await read("detailed"), null);
    assert.equal((await write()).status, 409);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
    store.close();
  }
});
test("SummarySchema keeps legacy rows valid and rejects URL-bearing or malformed project fields", () => {
  assert.deepEqual(SummarySchema.parse(result), result);
  assert.deepEqual(
    SummarySchema.parse(resultWithProject),
    resultWithProject,
  );
  // URL-bearing strings are rejected wherever generated text appears.
  assert.equal(
    SummarySchema.safeParse({
      ...resultWithProject,
      nextSteps: ["Read https://example.org/paper section 2", "Run it"],
    }).success,
    false,
  );
  assert.equal(
    SummarySchema.safeParse({
      ...resultWithProject,
      projectIdea: {
        ...resultWithProject.projectIdea,
        goal: "Clone www.example.org/repo and run it",
      },
    }).success,
    false,
  );
  assert.equal(
    SummarySchema.safeParse({
      ...result,
      whatChanged: "See https://example.org/paper",
    }).success,
    false,
  );
  // Malformed project shapes are rejected.
  assert.equal(
    SummarySchema.safeParse({ ...result, nextSteps: ["Only one"] }).success,
    false,
  );
  assert.equal(
    SummarySchema.safeParse({
      ...result,
      nextSteps: ["a", "b", "c", "d"],
    }).success,
    false,
  );
  assert.equal(
    SummarySchema.safeParse({
      ...result,
      projectIdea: { ...resultWithProject.projectIdea, milestones: [] },
    }).success,
    false,
  );
  assert.equal(
    SummarySchema.safeParse({
      ...result,
      projectIdea: { ...resultWithProject.projectIdea, extra: "nope" },
    }).success,
    false,
  );
  assert.equal(
    SummarySchema.safeParse({ ...result, surprise: true }).success,
    false,
  );
});
test("local model generation returns Project & Next Steps in the same structured response", async () => {
  const store = new Store(":memory:");
  try {
    const story = fixture(store);
    const ai = new LocalAI();
    let request: any;
    ai.engine = {
      chat: {
        completions: {
          create: async (options: unknown) => {
            request = options;
            return {
              choices: [
                { message: { content: JSON.stringify(resultWithProject) } },
              ],
            };
          },
        },
      },
    } as unknown as NonNullable<LocalAI["engine"]>;
    assert.deepEqual(
      await ai.summarize(story, "quantum", "standard"),
      resultWithProject,
    );
    assert.ok(request.messages[0].content.includes("nextSteps"));
    assert.ok(request.messages[0].content.includes("projectIdea"));
    assert.ok(request.messages[0].content.includes("milestones"));
  } finally {
    store.close();
  }
});
test("project_checks migration persists across reopen and legacy summary rows still read", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fieldnotes-project-"));
  const path = join(directory, "db.sqlite");
  let store = new Store(path);
  let listener: any;
  try {
    const story = fixture(store);
    store.setState(story.groupId, { projectChecks: [true, false, true] });
    assert.deepEqual(store.stories()[0].projectChecks, [true, false, true]);
    store.close();
    store = new Store(path);
    assert.deepEqual(
      store.stories()[0].projectChecks,
      [true, false, true],
      "checks survive a database reopen",
    );
    // Simulate a pre-migration database: the column is re-added additively.
    store.db.exec("ALTER TABLE personal_state DROP COLUMN project_checks");
    store.close();
    store = new Store(path);
    assert.deepEqual(store.stories()[0].projectChecks, []);
    const columns = store.db
      .prepare("PRAGMA table_info(personal_state)")
      .all() as { name: string }[];
    assert.ok(columns.some((c) => c.name === "project_checks"));
    assert.equal(store.stories().length, 1, "items are retained");
    // Legacy prompt-version rows are still served by the summary API.
    const current = store.stories()[0];
    store.db
      .prepare("INSERT INTO summary_results VALUES(?,?,?,?,?,?,?)")
      .run(
        summaryInput(current, summaryInterests(store.profile())),
        "brief",
        "fixture-model",
        LEGACY_PROMPT_VERSION,
        "fixture-interests",
        JSON.stringify(result),
        new Date().toISOString(),
      );
    const app = createApp(store, new Collector(store));
    listener = app.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const port = (listener.address() as { port: number }).port;
    const summary = await (
      await fetch(
        `http://127.0.0.1:${port}/api/summaries/${current.id}?model=fixture-model&interestKey=fixture-interests&depth=brief`,
      )
    ).json();
    assert.deepEqual(summary.result, result);
    // PATCH validates and persists projectChecks.
    const bad = await fetch(
      `http://127.0.0.1:${port}/api/stories/${current.groupId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectChecks: Array.from({ length: 21 }, () => true),
        }),
      },
    );
    assert.equal(bad.status, 400);
    const good = await fetch(
      `http://127.0.0.1:${port}/api/stories/${current.groupId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectChecks: [false, true] }),
      },
    );
    assert.equal(good.status, 200);
    assert.deepEqual(store.stories()[0].projectChecks, [false, true]);
  } finally {
    if (listener)
      await new Promise<void>((resolve, reject) =>
        listener.close((e: Error) => (e ? reject(e) : resolve())),
      );
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
