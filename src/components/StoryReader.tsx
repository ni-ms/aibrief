import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  FileText,
  LoaderCircle,
  StickyNote,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import type { Story, Summary, SummaryDepth } from "../../shared/types.ts";
import {
  DEPTH_SETTINGS,
  SUMMARY_DEPTHS,
  SOURCE_LIMIT,
  summaryScope,
} from "../../shared/summary.ts";
import { generateBibtex } from "../../shared/export-briefing.ts";
import { ResearchTrail } from "./ResearchTrail";
import { date } from "../lib/format";
import "./story-reader.css";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
function SummaryPoints({ text }: { text: string }) {
  const lines = text
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  const points =
    lines.length > 1
      ? lines
      : [...sentences.segment(lines[0] || "")].map((part) =>
          part.segment.trim(),
        );
  return (
    <ul className="summary-points">
      {points.map((point, index) => (
        <li key={index}>{point}</li>
      ))}
    </ul>
  );
}

/** Split dense single-block abstracts into readable 3-sentence paragraphs. */
function formatReadableParagraphs(raw: string): string[] {
  const explicit = raw
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (explicit.length > 1) return explicit;
  const parts = [...sentences.segment(raw)]
    .map((s) => s.segment.trim())
    .filter(Boolean);
  if (parts.length <= 3) return [raw];
  const chunks: string[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    chunks.push(parts.slice(i, i + 3).join(" "));
  }
  return chunks;
}

function projectBriefText(summary: Summary): string {
  const lines: string[] = [];
  if (summary.nextSteps?.length) {
    lines.push("Next Steps");
    for (const step of summary.nextSteps) lines.push(`- ${step}`);
  }
  if (summary.projectIdea) {
    const p = summary.projectIdea;
    lines.push("", `Mini-Project: ${p.title}`, `${p.estimate} · ${p.stack}`, p.goal);
    lines.push("Milestones");
    p.milestones.forEach((m, i) => lines.push(`${i + 1}. ${m}`));
  }
  return lines.join("\n");
}

function StepList({
  steps,
  checks,
  onToggle,
}: {
  steps: string[];
  checks: boolean[];
  onToggle: (index: number, checked: boolean) => void;
}) {
  return (
    <ul className="v3-step-list">
      {steps.map((step, index) => (
        <li key={index} className="v3-step-item">
          <label className={`v3-step-label${checks[index] ? " done" : ""}`}>
            <input
              type="checkbox"
              checked={!!checks[index]}
              aria-label={`Mark step ${index + 1} done`}
              onChange={(e) => onToggle(index, e.target.checked)}
            />
            <span className="v3-step-text">{step}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

type ReaderTab = "summary" | "source" | "trail" | "project" | "notes";

export function StoryReader({
  story: s,
  summary,
  articleText,
  fetchingArticle = false,
  articleError,
  error,
  modelStatus,
  preferSummary = false,
  depth,
  onDepth,
  onAction,
  onSummary,
  onRegenerate,
  onFetchArticle,
  onCancel,
  onBack,
}: {
  story: Story | null;
  summary?: Summary;
  articleText?: string;
  fetchingArticle?: boolean;
  articleError?: string;
  error?: string;
  modelStatus: string;
  preferSummary?: boolean;
  depth: SummaryDepth;
  onDepth: (depth: SummaryDepth) => void;
  onAction: (patch: Record<string, unknown>) => Promise<boolean>;
  onSummary: () => void;
  onRegenerate?: () => void;
  onFetchArticle: () => void;
  onCancel: () => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<ReaderTab>(preferSummary ? "summary" : "source");
  const [draftDepth, setDraftDepth] = useState(depth);
  const [draftNote, setDraftNote] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  const [bibtexCopied, setBibtexCopied] = useState(false);
  const [briefCopied, setBriefCopied] = useState(false);
  const [briefSaved, setBriefSaved] = useState(false);
  const [checks, setChecks] = useState<boolean[]>([]);
  const savedNote = useRef(s?.note || "");

  useEffect(() => setDraftDepth(depth), [depth]);
  useEffect(() => {
    setTab(preferSummary ? "summary" : "source");
    setDraftNote(s?.note || "");
    setNoteSaved(false);
    setBibtexCopied(false);
    setBriefCopied(false);
    setBriefSaved(false);
    setChecks(s?.projectChecks || []);
  }, [s?.groupId]);
  useEffect(() => {
    if (preferSummary) setTab("summary");
  }, [preferSummary]);
  useEffect(() => {
    const previous = savedNote.current;
    setDraftNote((prior) => (prior === previous ? s?.note || "" : prior));
    savedNote.current = s?.note || "";
  }, [s?.note]);
  if (!s)
    return (
      <div className="reader reader-empty">
        <FileText size={26} />
        <span>Select a development</span>
      </div>
    );
  const text = articleText || s.abstract || s.releaseText;
  const summarySource = { ...s, articleText };
  const canSummarize = !!(text || s.canonicalUrl);
  const busy =
    fetchingArticle || modelStatus === "working" || modelStatus === "loading";
  const type =
    s.metadata?.publicationType ||
    (s.sourceKind === "arxiv"
      ? "preprint"
      : s.sourceKind === "github"
        ? "release"
        : s.kind === "research"
          ? "paper"
          : "article");

  const arxivId =
    s.metadata?.arxivId ||
    s.canonicalUrl.match(/arxiv\.org\/abs\/([^/?#]+)/i)?.[1];
  const repoLink = s.links.find((l) => /github\.com/i.test(l.url));
  const hasProject = !!(summary?.nextSteps?.length || summary?.projectIdea);
  const modelLabel =
    modelStatus === "ready"
      ? "Local AI · Ready"
      : modelStatus === "working"
        ? "Local AI · Working"
        : modelStatus === "loading"
          ? "Local AI · Loading"
          : modelStatus === "error"
            ? "Local AI · Error"
            : "Local AI · Off";

  const regenerate = () => (onRegenerate ? onRegenerate() : onSummary());

  async function handleCopyBibtex() {
    if (!s) return;
    const bib = generateBibtex(s);
    try {
      await navigator.clipboard.writeText(bib);
      setBibtexCopied(true);
      setTimeout(() => setBibtexCopied(false), 2500);
    } catch {}
  }

  async function saveNoteNow() {
    if (!s) return;
    if (draftNote !== (s.note || "")) {
      const saved = await onAction({ note: draftNote });
      if (saved) {
        setNoteSaved(true);
        setTimeout(() => setNoteSaved(false), 2000);
      }
    }
  }

  function toggleStep(index: number, checked: boolean) {
    const steps = summary?.nextSteps || [];
    const next = steps.map((_, i) =>
      i === index ? checked : !!checks[i],
    );
    setChecks(next);
    void onAction({ projectChecks: next });
  }

  async function copyProjectBrief() {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(projectBriefText(summary));
      setBriefCopied(true);
      setTimeout(() => setBriefCopied(false), 2500);
    } catch {}
  }

  async function saveProjectToFieldnotes() {
    if (!summary) return;
    const brief = projectBriefText(summary);
    const base = (draftNote || s?.note || "").trim();
    const note = base ? `${base}\n\n${brief}` : brief;
    const saved = await onAction({ note });
    if (saved) {
      setBriefSaved(true);
      setTimeout(() => setBriefSaved(false), 2500);
    }
  }

  function selectDepth(value: SummaryDepth) {
    setDraftDepth(value);
    if (value !== depth) onDepth(value);
  }

  const paragraphs = text ? formatReadableParagraphs(text) : [];

  const regenRow = (
    <div className="v3-regen-row">
      <span>AI Project &amp; Next Steps are not in this cached summary.</span>
      <button
        type="button"
        className="v3-project-btn"
        disabled={busy}
        onClick={regenerate}
      >
        Regenerate to add AI Project &amp; Next Steps
      </button>
    </div>
  );

  const projectCard = summary ? (
    <div className="v3-project-card flush">
      <div className="v3-project-header">
        <span className="v3-project-title">AI Next Steps &amp; Project</span>
        <span className="v3-model-tag">{modelLabel}</span>
      </div>
      {summary.nextSteps?.length ? (
        <>
          <div className="v3-steps-header">Next Steps</div>
          <StepList
            steps={summary.nextSteps}
            checks={checks}
            onToggle={toggleStep}
          />
        </>
      ) : null}
      {summary.projectIdea && (
        <div className="v3-project-section">
          <div className="v3-project-name">Hands-on Mini-Project</div>
          <p className="v3-project-desc">
            <strong>{summary.projectIdea.title}</strong>
          </p>
          <p className="v3-project-desc">
            {summary.projectIdea.estimate} · {summary.projectIdea.stack}
          </p>
          <p className="v3-project-desc">Goal: {summary.projectIdea.goal}</p>
          <ol className="v3-milestones">
            {summary.projectIdea.milestones.map((m, i) => (
              <li key={i} className="v3-milestone">
                <span className="v3-milestone-num">{i + 1}</span>
                <span>{m}</span>
              </li>
            ))}
          </ol>
          <div className="v3-project-footer">
            <button type="button" className="v3-project-btn" onClick={() => void copyProjectBrief()}>
              {briefCopied ? <Check size={13} /> : <Copy size={13} />}
              {briefCopied ? "Copied" : "Copy project brief"}
            </button>
            <button
              type="button"
              className="v3-project-btn primary"
              onClick={() => void saveProjectToFieldnotes()}
            >
              {briefSaved ? "Saved to Fieldnotes" : "Save to Fieldnotes"}
            </button>
            <button
              type="button"
              className="v3-project-btn"
              disabled={busy}
              onClick={regenerate}
            >
              Regenerate
            </button>
          </div>
        </div>
      )}
    </div>
  ) : null;

  return (
    <article className="reader">
      <button type="button" className="reader-back" onClick={onBack}>
        ← Back
      </button>
      <div className="v3-reader-header">
        <div className="v3-kicker">
          {type.toUpperCase()}
          {s.publishedAt ? ` · ${date(s.publishedAt)}` : ""}
          {s.topics[0] ? ` · ${s.topics[0]}` : ""}
        </div>
        <div className="v3-reader-actions">
          <button
            type="button"
            className={`v3-action-btn${s.saved ? " selected-action" : ""}`}
            aria-pressed={s.saved}
            onClick={() => onAction({ saved: !s.saved })}
          >
            {s.saved ? "Saved" : "Save"}
          </button>
          <button
            type="button"
            className={`v3-action-btn${s.read ? " selected-action" : ""}`}
            aria-pressed={s.read}
            onClick={() => onAction({ read: !s.read })}
          >
            <Check size={14} />
            Read
          </button>
          <button
            type="button"
            className={`v3-action-btn${s.feedback === 1 ? " selected-action" : ""}`}
            aria-label="Useful"
            title="Useful"
            aria-pressed={s.feedback === 1}
            onClick={() => onAction({ feedback: s.feedback === 1 ? 0 : 1 })}
          >
            <ThumbsUp size={15} />
          </button>
          <button
            type="button"
            className={`v3-action-btn${s.feedback === -1 ? " selected-action" : ""}`}
            aria-label="Not useful"
            title="Not useful"
            aria-pressed={s.feedback === -1}
            onClick={() => onAction({ feedback: s.feedback === -1 ? 0 : -1 })}
          >
            <ThumbsDown size={15} />
          </button>
          <button
            type="button"
            className="v3-action-btn"
            aria-label={s.dismissed ? "Restore story" : "Dismiss story"}
            onClick={() => onAction({ dismissed: !s.dismissed })}
          >
            <X size={15} />
            {s.dismissed ? "Restore" : "Dismiss"}
          </button>
          {s.kind === "research" && (
            <>
              <span className="v3-sep" aria-hidden="true" />
              <button
                type="button"
                className="v3-action-btn"
                title="Copy BibTeX citation"
                onClick={() => void handleCopyBibtex()}
              >
                {bibtexCopied ? <Check size={13} /> : <Copy size={13} />}
                {bibtexCopied ? "Copied" : "BibTeX"}
              </button>
            </>
          )}
          {arxivId && (
            <>
              <a
                className="v3-action-btn"
                href={`https://arxiv.org/pdf/${arxivId}.pdf`}
                target="_blank"
                rel="noreferrer"
              >
                PDF <ArrowUpRight size={12} />
              </a>
              <a
                className="v3-action-btn"
                href={`https://ar5iv.labs.arxiv.org/html/${arxivId}`}
                target="_blank"
                rel="noreferrer"
              >
                ar5iv <ArrowUpRight size={12} />
              </a>
            </>
          )}
          {repoLink && (
            <a
              className="v3-action-btn"
              href={repoLink.url}
              target="_blank"
              rel="noreferrer"
            >
              GitHub <ArrowUpRight size={12} />
            </a>
          )}
        </div>
      </div>
      <h2>{s.title}</h2>
      {s.metadata?.authors?.length ? (
        <p className="authors">
          {s.metadata.authors.slice(0, 5).join(", ")}
          {s.metadata.authors.length > 5 ? " et al." : ""}
        </p>
      ) : null}
      <div className="source-links">
        {s.links.map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
            {l.label}
            <ArrowUpRight size={12} />
          </a>
        ))}
        {s.kind !== "research" && (!text || text.length < 600) && (
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setTab("source");
              onFetchArticle();
            }}
            disabled={busy}
            style={{ fontSize: "10px" }}
          >
            <BookOpen size={12} />
            {fetchingArticle ? "Fetching article…" : "Fetch readable article"}
          </button>
        )}
      </div>
      {articleError && (
        <p className="field-note error-text" role="status">
          {articleError}
        </p>
      )}
      <div className="v3-tabs" role="tablist" aria-label="Reader">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "summary"}
          className={tab === "summary" ? "active" : ""}
          onClick={() => {
            setTab("summary");
            if (!summary && !busy) onSummary();
          }}
        >
          Summary
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "source"}
          className={tab === "source" ? "active" : ""}
          onClick={() => setTab("source")}
        >
          Original
        </button>
        {s.kind === "research" && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "trail"}
            className={tab === "trail" ? "active" : ""}
            onClick={() => setTab("trail")}
          >
            Trail
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={tab === "project"}
          className={tab === "project" ? "active" : ""}
          onClick={() => setTab("project")}
        >
          Project &amp; Next Steps
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "notes"}
          className={tab === "notes" ? "active" : ""}
          onClick={() => setTab("notes")}
        >
          Notes
        </button>
      </div>

      {tab === "trail" ? (
        <ResearchTrail key={s.groupId} groupId={s.groupId} />
      ) : tab === "source" ? (
        <div className="reader-body">
          <div className="generated-label">
            SOURCE {articleText ? "article" : summaryScope(summarySource)}
          </div>
          {paragraphs.length ? (
            paragraphs.map((para, idx) => <p key={idx}>{para}</p>)
          ) : (
            <p>This source provides a title and link only.</p>
          )}
        </div>
      ) : tab === "project" ? (
        summary ? (
          hasProject ? (
            projectCard
          ) : (
            <div className="v3-project-card flush">{regenRow}</div>
          )
        ) : (
          <div className="v3-project-card flush">
            <div className="v3-regen-row">
              <span>
                {busy
                  ? "Local AI is working."
                  : "Generate a summary to create AI Project & Next Steps."}
              </span>
              {canSummarize && !busy && (
                <button type="button" className="v3-project-btn" onClick={onSummary}>
                  Generate summary
                </button>
              )}
            </div>
          </div>
        )
      ) : tab === "notes" ? (
        <section className="personal-fieldnotes" aria-label="Personal fieldnotes">
          <div className="fieldnotes-header">
            <label htmlFor="story-fieldnote">
              <StickyNote size={13} /> My Fieldnotes
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              {noteSaved && (
                <span className="field-note" style={{ margin: 0 }}>
                  Saved
                </span>
              )}
              {draftNote !== (s.note || "") && (
                <button
                  type="button"
                  className="button"
                  style={{ padding: "3px 8px", fontSize: "10px" }}
                  onClick={saveNoteNow}
                >
                  Save note
                </button>
              )}
            </div>
          </div>
          <textarea
            id="story-fieldnote"
            rows={3}
            maxLength={10000}
            placeholder="Notes, questions, follow-ups…"
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            onBlur={saveNoteNow}
          />
        </section>
      ) : summary ? (
        <div>
          <div className="v3-panel-head">
            <div className="v3-depth-seg" role="group" aria-label="Summary depth">
              {SUMMARY_DEPTHS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={draftDepth === d ? "active" : ""}
                  aria-pressed={draftDepth === d}
                  disabled={!canSummarize || busy}
                  onClick={() => selectDepth(d)}
                >
                  {DEPTH_SETTINGS[d].label}
                </button>
              ))}
            </div>
            <div className="v3-summary-tools">
              <span className="v3-tag">
                {summaryScope(summarySource)}
                {text.length > SOURCE_LIMIT ? " · first 4,800 chars" : ""}
              </span>
              <span className="v3-model-status">{modelLabel}</span>
              <button
                type="button"
                className="button"
                disabled={!canSummarize && !busy}
                onClick={busy ? onCancel : regenerate}
              >
                {busy ? (
                  <LoaderCircle size={14} className="spin" />
                ) : (
                  <FileText size={14} />
                )}{" "}
                {busy ? "Cancel" : error ? "Retry" : "Regenerate"}
              </button>
            </div>
          </div>
          <div className="reader-body generated">
            <h3>
              {depth === "detailed" ? "Contribution & methods" : "What changed"}
            </h3>
            <SummaryPoints text={summary.whatChanged} />
            <h3>Why it may matter</h3>
            <SummaryPoints text={summary.whyItMatters} />
            <h3>
              {depth === "detailed"
                ? "Evidence, limitations & open questions"
                : "Evidence & limits"}
            </h3>
            <SummaryPoints text={summary.evidence} />
            <p className="field-note">
              Source claims, not independently verified.
            </p>
          </div>
          {hasProject ? (
            <div className="v3-project-card">
              <div className="v3-project-header">
                <span className="v3-project-title">
                  Next Steps &amp; Build-to-Learn Project
                </span>
                {summary.projectIdea && (
                  <span className="v3-tag accent">
                    {summary.projectIdea.estimate} · {summary.projectIdea.stack}
                  </span>
                )}
              </div>
              {summary.nextSteps?.length ? (
                <>
                  <div className="v3-steps-header">Next Steps</div>
                  <StepList
                    steps={summary.nextSteps}
                    checks={checks}
                    onToggle={toggleStep}
                  />
                </>
              ) : null}
              {summary.projectIdea && (
                <p className="v3-mini-goal">
                  <strong>{summary.projectIdea.title}</strong> —{" "}
                  {summary.projectIdea.goal}
                </p>
              )}
              <button
                type="button"
                className="v3-proj-link"
                onClick={() => setTab("project")}
              >
                Open full project &amp; trail →
              </button>
            </div>
          ) : (
            <div className="v3-project-card">{regenRow}</div>
          )}
        </div>
      ) : (
        <div className="summary-empty">
          <div className="v3-panel-head">
            <div className="v3-depth-seg" role="group" aria-label="Summary depth">
              {SUMMARY_DEPTHS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={draftDepth === d ? "active" : ""}
                  aria-pressed={draftDepth === d}
                  disabled={!canSummarize || busy}
                  onClick={() => selectDepth(d)}
                >
                  {DEPTH_SETTINGS[d].label}
                </button>
              ))}
            </div>
            <div className="v3-summary-tools">
              <span className="v3-tag">
                {summaryScope(summarySource)}
                {text.length > SOURCE_LIMIT ? " · first 4,800 chars" : ""}
              </span>
              <span className="v3-model-status">{modelLabel}</span>
              {canSummarize && (
                <button className="button" onClick={busy ? onCancel : onSummary}>
                  {busy ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <FileText size={14} />
                  )}{" "}
                  {busy ? "Cancel" : error ? "Retry summary" : "Generate summary"}
                </button>
              )}
            </div>
          </div>
          <p>
            {fetchingArticle
              ? "Fetching readable article…"
              : busy
                ? "Local AI is working."
                : error
                  ? "The summary could not be completed. You can try again."
                  : !text
                    ? "Fetch the linked article and summarize it on demand."
                    : "Summarize this source with your model. Cached downloads and summaries are reused."}
          </p>
          {text && (
            <div className="reader-body source-fallback">
              <div className="generated-label">
                SOURCE {articleText ? "article" : summaryScope(summarySource)}
              </div>
              {paragraphs.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}

      <details className="match-details">
        <summary>Why this matched</summary>
        <div>
          {s.ranking && (
            <div className="v3-matched">
              {[
                ["BM25F", s.ranking.lexical],
                ["Focus", s.ranking.focus],
                ["Rocchio", s.ranking.feedback],
                ["Freshness", s.ranking.freshness],
                ["Context", s.ranking.context],
              ].map(([label, value]) => (
                <span className="v3-matched-item" key={label as string}>
                  <span>{label}</span>
                  <span className="v3-matched-value">
                    {Number(value).toFixed(1)}
                  </span>
                </span>
              ))}
            </div>
          )}
          {s.reasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
          <p className="field-note">
            Collected {new Date(s.lastFetchedAt).toLocaleString()}. First seen{" "}
            {date(s.firstSeenAt)}.
          </p>
        </div>
      </details>
    </article>
  );
}
