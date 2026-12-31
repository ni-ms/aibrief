import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  FileText,
  LoaderCircle,
  Pencil,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { date } from "../lib/format";
import type {
  BriefCitation,
  BriefDetail,
  BriefEvidenceKind,
  BriefRepoReference,
  BriefSummary,
} from "../../shared/types.ts";
import type { BriefEditInput } from "../../shared/feature-brief.ts";
import "./feature-briefs.css";

const KIND_LABEL: Record<BriefEvidenceKind, string> = {
  paper: "Paper",
  article: "Article",
  discussion: "Discussion",
  release: "Release",
  feedback: "Feedback",
  note: "Note",
};

function levelLabel(level: "low" | "medium" | "high") {
  return level === "high" ? "High" : level === "medium" ? "Medium" : "Low";
}

function safeUrl(url?: string) {
  return url && /^https?:\/\//i.test(url) ? url : undefined;
}

function toEditInput(brief: BriefDetail["brief"]): BriefEditInput {
  return {
    topic: brief.topic,
    problemSignals: brief.problemSignals.map((item) => ({
      id: item.id,
      text: item.text,
    })),
    userNeeds: brief.userNeeds.map((item) => ({
      id: item.id,
      text: item.text,
    })),
    disagreements: brief.disagreements.map((item) => ({
      id: item.id,
      text: item.text,
    })),
    confidence: {
      level: brief.confidence.level,
      rationale: [...brief.confidence.rationale],
    },
    candidateRequirements: brief.candidateRequirements.map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      priority: item.priority,
      rationale: item.rationale,
      acceptanceCriteria: [...item.acceptanceCriteria],
    })),
  };
}

function CitationChips({
  ids,
  citationMap,
}: {
  ids: string[];
  citationMap: Map<string, BriefCitation>;
}) {
  if (!ids.length) return null;
  return (
    <span className="briefs-cites" aria-label="Citations">
      {ids.map((id) => {
        const citation = citationMap.get(id);
        return (
          <a
            key={id}
            className="briefs-cite"
            href={`#citation-${id}`}
            title={
              citation
                ? `${citation.title} — ${citation.sourceName}`
                : `Citation ${id}`
            }
          >
            {id}
          </a>
        );
      })}
    </span>
  );
}

function RepoRefs({ refs }: { refs?: BriefRepoReference[] }) {
  if (!refs?.length) return null;
  return (
    <ul className="briefs-repo-refs">
      {refs.map((ref) => (
        <li key={ref.path}>
          <code>{ref.path}</code>
          <span>{ref.note}</span>
        </li>
      ))}
    </ul>
  );
}

export function FeatureBriefs() {
  const [briefs, setBriefs] = useState<BriefSummary[]>([]);
  const [detail, setDetail] = useState<BriefDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<BriefEditInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [selectedReqIds, setSelectedReqIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refreshList() {
    setBriefs(await api<BriefSummary[]>("/briefs"));
  }

  async function loadBrief(id: string) {
    setSelectedId(id);
    setLoadingDetail(true);
    setError("");
    setNotice("");
    try {
      const next = await api<BriefDetail>(`/briefs/${id}`);
      setDetail(next);
      setEditing(false);
      setEditDraft(null);
      setSelectedReqIds(new Set());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    let active = true;
    api<BriefSummary[]>("/briefs")
      .then(async (list) => {
        if (!active) return;
        setBriefs(list);
        if (list[0]) {
          setSelectedId(list[0].id);
          setLoadingDetail(true);
          try {
            const next = await api<BriefDetail>(`/briefs/${list[0].id}`);
            if (active) setDetail(next);
          } catch (e) {
            if (active) setError((e as Error).message);
          } finally {
            if (active) setLoadingDetail(false);
          }
        }
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, []);

  const citationMap = useMemo(
    () =>
      new Map(
        (detail?.brief.citations || []).map((citation) => [
          citation.id,
          citation,
        ]),
      ),
    [detail?.brief.citations],
  );
  const ticketByRequirement = useMemo(
    () =>
      new Map(
        (detail?.tickets || []).map((ticket) => [
          ticket.requirementId,
          ticket,
        ]),
      ),
    [detail?.tickets],
  );

  async function handleDraft(event: React.FormEvent) {
    event.preventDefault();
    const cleanTopic = topic.trim();
    if (drafting || cleanTopic.length < 2) return;
    setDrafting(true);
    setError("");
    setNotice("");
    try {
      const next = await api<BriefDetail>("/briefs/draft", "POST", {
        topic: cleanTopic,
      });
      setDetail(next);
      setSelectedId(next.brief.id);
      setEditing(false);
      setEditDraft(null);
      setSelectedReqIds(new Set());
      await refreshList();
      setNotice(
        next.brief.mode === "evidence"
          ? "Brief drafted from collected evidence."
          : "No relevant collected evidence matched; drafted a repo-grounded proposal.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDrafting(false);
    }
  }

  function startEdit() {
    if (!detail) return;
    setEditDraft(toEditInput(detail.brief));
    setEditing(true);
    setError("");
    setNotice("");
  }

  function cancelEdit() {
    setEditing(false);
    setEditDraft(null);
    setError("");
  }

  function updateSignal(id: string, text: string) {
    setEditDraft((draft) =>
      draft
        ? {
            ...draft,
            problemSignals: draft.problemSignals.map((item) =>
              item.id === id ? { ...item, text } : item,
            ),
          }
        : draft,
    );
  }

  function updateNeed(id: string, text: string) {
    setEditDraft((draft) =>
      draft
        ? {
            ...draft,
            userNeeds: draft.userNeeds.map((item) =>
              item.id === id ? { ...item, text } : item,
            ),
          }
        : draft,
    );
  }

  function updateDisagreement(id: string, text: string) {
    setEditDraft((draft) =>
      draft
        ? {
            ...draft,
            disagreements: draft.disagreements.map((item) =>
              item.id === id ? { ...item, text } : item,
            ),
          }
        : draft,
    );
  }

  function updateRequirement(
    id: string,
    patch: Partial<BriefEditInput["candidateRequirements"][number]>,
  ) {
    setEditDraft((draft) =>
      draft
        ? {
            ...draft,
            candidateRequirements: draft.candidateRequirements.map((item) =>
              item.id === id ? { ...item, ...patch } : item,
            ),
          }
        : draft,
    );
  }

  async function handleSave() {
    if (!detail || !editDraft || saving) return;
    if (editDraft.topic.trim().length < 2) {
      setError("Topic needs at least 2 characters.");
      return;
    }
    const payload: BriefEditInput = {
      ...editDraft,
      topic: editDraft.topic.trim(),
      problemSignals: editDraft.problemSignals.map((item) => ({
        id: item.id,
        text: item.text.trim(),
      })),
      userNeeds: editDraft.userNeeds.map((item) => ({
        id: item.id,
        text: item.text.trim(),
      })),
      disagreements: editDraft.disagreements.map((item) => ({
        id: item.id,
        text: item.text.trim(),
      })),
      confidence: {
        level: editDraft.confidence.level,
        rationale: editDraft.confidence.rationale
          .map((line) => line.trim())
          .filter(Boolean),
      },
      candidateRequirements: editDraft.candidateRequirements.map((item) => ({
        ...item,
        title: item.title.trim(),
        description: item.description.trim(),
        rationale: item.rationale.trim(),
        acceptanceCriteria: item.acceptanceCriteria
          .map((line) => line.trim())
          .filter(Boolean),
      })),
    };
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const next = await api<BriefDetail>(
        `/briefs/${detail.brief.id}`,
        "PUT",
        payload,
      );
      setDetail(next);
      setEditing(false);
      setEditDraft(null);
      await refreshList();
      setNotice("Brief saved. Citations and provenance stayed intact.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!detail || deleting) return;
    if (!window.confirm("Delete this brief and its draft tickets?")) return;
    setDeleting(true);
    setError("");
    setNotice("");
    try {
      await api(`/briefs/${detail.brief.id}`, "DELETE");
      const list = await api<BriefSummary[]>("/briefs");
      setBriefs(list);
      setDetail(null);
      setSelectedId(null);
      setEditing(false);
      setEditDraft(null);
      setSelectedReqIds(new Set());
      setNotice("Brief deleted.");
      if (list[0]) await loadBrief(list[0].id);
      setNotice("Brief deleted.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  function toggleRequirement(id: string) {
    setSelectedReqIds((prior) => {
      const next = new Set(prior);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handlePromote() {
    if (!detail || promoting || selectedReqIds.size === 0) return;
    const count = selectedReqIds.size;
    setPromoting(true);
    setError("");
    setNotice("");
    try {
      const next = await api<BriefDetail>(
        `/briefs/${detail.brief.id}/tickets`,
        "POST",
        { requirementIds: [...selectedReqIds] },
      );
      setDetail(next);
      setSelectedReqIds(new Set());
      await refreshList();
      setNotice(
        `${count} requirement${count === 1 ? "" : "s"} promoted to local draft ticket${count === 1 ? "" : "s"}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPromoting(false);
    }
  }

  const brief = detail?.brief;
  const tickets = detail?.tickets || [];
  const unpromotedCount = brief
    ? brief.candidateRequirements.filter(
        (req) => !ticketByRequirement.has(req.id),
      ).length
    : 0;

  return (
    <main className="page v3-subpage is-main briefs-page">
      <div className="briefs-shell">
        <header className="briefs-header">
          <span className="v3-kicker">Research → Feature brief</span>
          <h1 className="briefs-title">Feature Briefs</h1>
          <p className="briefs-sub">
            Draft cited briefs from collected evidence, edit them, and promote
            selected requirements to draft tickets.
          </p>
        </header>

        {error && (
          <div className="briefs-alert error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {notice && (
          <div className="briefs-alert notice" role="status">
            {notice}
          </div>
        )}

        <div className="briefs-layout">
          <aside className="briefs-sidebar" aria-label="Brief library">
            <form
              className="briefs-card briefs-composer"
              onSubmit={(event) => void handleDraft(event)}
            >
              <h2 className="briefs-card-title">
                <Sparkles size={15} /> New brief
              </h2>
              <label className="briefs-label" htmlFor="brief-topic">
                Product question or topic
              </label>
              <textarea
                id="brief-topic"
                className="briefs-textarea"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                rows={3}
                maxLength={300}
                disabled={drafting}
                placeholder="How can we help researchers trace claims across papers?"
              />
              <p className="briefs-hint">
                Searches collected library items and local feedback only; no
                external research fetch.
              </p>
              <button
                type="submit"
                className="v3-chip-btn primary briefs-btn"
                disabled={drafting || topic.trim().length < 2}
              >
                {drafting ? (
                  <LoaderCircle size={14} className="spin" />
                ) : (
                  <Sparkles size={14} />
                )}
                {drafting ? "Drafting…" : "Draft brief"}
              </button>
            </form>

            <section
              className="briefs-card briefs-list-card"
              aria-label="Saved briefs"
            >
              <div className="briefs-card-head">
                <h2 className="briefs-card-title">Saved briefs</h2>
                <span className="v3-tag">{briefs.length}</span>
              </div>
              {!briefs.length ? (
                <p className="briefs-empty-note">No saved briefs yet.</p>
              ) : (
                <ul className="briefs-list">
                  {briefs.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={`briefs-list-item ${selectedId === item.id ? "active" : ""}`}
                        aria-current={
                          selectedId === item.id ? "true" : undefined
                        }
                        onClick={() => void loadBrief(item.id)}
                      >
                        <span className="briefs-list-topic">{item.topic}</span>
                        <span className="briefs-list-meta">
                          <span
                            className={`briefs-mode ${item.mode === "evidence" ? "evidence" : "repo"}`}
                          >
                            {item.mode === "evidence"
                              ? "Evidence"
                              : "Repo-grounded"}
                          </span>
                          <span>
                            {levelLabel(item.confidence.level)} ·{" "}
                            {item.citationCount} cited
                          </span>
                          <span>{date(item.updatedAt)}</span>
                        </span>
                        {item.ticketCount > 0 && (
                          <span className="briefs-list-tickets">
                            {item.ticketCount} draft ticket
                            {item.ticketCount === 1 ? "" : "s"}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>

          <section className="briefs-main" aria-label="Brief details">
            {loadingDetail ? (
              <div className="briefs-card briefs-empty" role="status">
                <LoaderCircle size={18} className="spin" />
                <span>Loading brief…</span>
              </div>
            ) : !brief || !detail ? (
              <div className="briefs-card briefs-empty">
                <FileText size={24} />
                <h2 className="briefs-card-title">No brief selected</h2>
                <p className="briefs-hint">
                  Ask a product question to draft a cited brief, or choose a
                  saved brief.
                </p>
              </div>
            ) : editing && editDraft ? (
              <div className="briefs-editor">
                <section className="briefs-card briefs-hero">
                  <div className="briefs-hero-top">
                    <div className="briefs-badges">
                      <span
                        className={`briefs-mode ${brief.mode === "evidence" ? "evidence" : "repo"}`}
                      >
                        {brief.mode === "evidence"
                          ? "Evidence-backed draft"
                          : "Repo-grounded proposal"}
                      </span>
                      <span className="v3-tag">Editing</span>
                    </div>
                    <div className="briefs-actions">
                      <button
                        type="button"
                        className="v3-chip-btn primary briefs-btn"
                        disabled={saving}
                        onClick={() => void handleSave()}
                      >
                        {saving ? (
                          <LoaderCircle size={14} className="spin" />
                        ) : (
                          <Check size={14} />
                        )}
                        {saving ? "Saving…" : "Save changes"}
                      </button>
                      <button
                        type="button"
                        className="v3-chip-btn briefs-btn"
                        disabled={saving}
                        onClick={cancelEdit}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <p className="briefs-hint">
                    Edits change wording only. Citations, quotes, clusters and
                    provenance stay unchanged.
                  </p>
                  <div className="briefs-field">
                    <label className="briefs-label" htmlFor="edit-topic">
                      Topic
                    </label>
                    <input
                      id="edit-topic"
                      className="briefs-input"
                      value={editDraft.topic}
                      maxLength={300}
                      onChange={(event) =>
                        setEditDraft((draft) =>
                          draft
                            ? { ...draft, topic: event.target.value }
                            : draft,
                        )
                      }
                    />
                  </div>
                </section>

                <section className="briefs-card" aria-label="Edit problem signals">
                  <h2 className="briefs-card-title">Problem signals</h2>
                  {editDraft.problemSignals.map((item) => {
                    const original = brief.problemSignals.find(
                      (signal) => signal.id === item.id,
                    );
                    return (
                      <div className="briefs-edit-item" key={item.id}>
                        <div className="briefs-item-head">
                          <span className="briefs-id">{item.id}</span>
                          <CitationChips
                            ids={original?.citationIds || []}
                            citationMap={citationMap}
                          />
                          <RepoRefs refs={original?.repoReferences} />
                        </div>
                        <textarea
                          className="briefs-textarea"
                          aria-label={`Edit problem signal ${item.id}`}
                          value={item.text}
                          rows={2}
                          maxLength={2400}
                          onChange={(event) =>
                            updateSignal(item.id, event.target.value)
                          }
                        />
                      </div>
                    );
                  })}
                </section>

                <section className="briefs-card" aria-label="Edit user needs">
                  <h2 className="briefs-card-title">
                    {brief.mode === "repo_grounded"
                      ? "User needs (repo-grounded)"
                      : "Evidence-backed user needs"}
                  </h2>
                  {editDraft.userNeeds.map((item) => {
                    const original = brief.userNeeds.find(
                      (need) => need.id === item.id,
                    );
                    return (
                      <div className="briefs-edit-item" key={item.id}>
                        <div className="briefs-item-head">
                          <span className="briefs-id">{item.id}</span>
                          <CitationChips
                            ids={original?.citationIds || []}
                            citationMap={citationMap}
                          />
                          <RepoRefs refs={original?.repoReferences} />
                        </div>
                        <textarea
                          className="briefs-textarea"
                          aria-label={`Edit user need ${item.id}`}
                          value={item.text}
                          rows={2}
                          maxLength={2400}
                          onChange={(event) =>
                            updateNeed(item.id, event.target.value)
                          }
                        />
                      </div>
                    );
                  })}
                </section>

                <section
                  className="briefs-card"
                  aria-label="Edit disagreements and uncertainty"
                >
                  <h2 className="briefs-card-title">
                    Disagreements &amp; uncertainty
                  </h2>
                  {editDraft.disagreements.map((item) => {
                    const original = brief.disagreements.find(
                      (entry) => entry.id === item.id,
                    );
                    return (
                      <div className="briefs-edit-item" key={item.id}>
                        <div className="briefs-item-head">
                          <span className="briefs-id">{item.id}</span>
                          <span className="v3-tag">
                            {original?.kind === "disagreement"
                              ? "Disagreement"
                              : "Uncertainty"}
                          </span>
                          <CitationChips
                            ids={original?.citationIds || []}
                            citationMap={citationMap}
                          />
                        </div>
                        <textarea
                          className="briefs-textarea"
                          aria-label={`Edit disagreement or uncertainty ${item.id}`}
                          value={item.text}
                          rows={2}
                          maxLength={3000}
                          onChange={(event) =>
                            updateDisagreement(item.id, event.target.value)
                          }
                        />
                      </div>
                    );
                  })}
                </section>

                <section className="briefs-card" aria-label="Edit confidence">
                  <h2 className="briefs-card-title">Confidence</h2>
                  <div className="briefs-field">
                    <label className="briefs-label" htmlFor="edit-confidence">
                      Confidence level
                    </label>
                    <select
                      id="edit-confidence"
                      className="briefs-select"
                      value={editDraft.confidence.level}
                      onChange={(event) =>
                        setEditDraft((draft) =>
                          draft
                            ? {
                                ...draft,
                                confidence: {
                                  ...draft.confidence,
                                  level: event.target.value as
                                    | "low"
                                    | "medium"
                                    | "high",
                                },
                              }
                            : draft,
                        )
                      }
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                  <div className="briefs-field">
                    <label
                      className="briefs-label"
                      htmlFor="edit-confidence-rationale"
                    >
                      Rationale (one per line)
                    </label>
                    <textarea
                      id="edit-confidence-rationale"
                      className="briefs-textarea"
                      rows={3}
                      value={editDraft.confidence.rationale.join("\n")}
                      onChange={(event) =>
                        setEditDraft((draft) =>
                          draft
                            ? {
                                ...draft,
                                confidence: {
                                  ...draft.confidence,
                                  rationale: event.target.value.split("\n"),
                                },
                              }
                            : draft,
                        )
                      }
                    />
                  </div>
                </section>

                <section
                  className="briefs-card"
                  aria-label="Edit candidate requirements"
                >
                  <h2 className="briefs-card-title">
                    Candidate requirements
                  </h2>
                  {editDraft.candidateRequirements.map((item) => {
                    const original = brief.candidateRequirements.find(
                      (req) => req.id === item.id,
                    );
                    return (
                      <div className="briefs-edit-item" key={item.id}>
                        <div className="briefs-item-head">
                          <span className="briefs-id">{item.id}</span>
                          <select
                            className="briefs-select briefs-priority-select"
                            aria-label={`Edit priority for ${item.id}`}
                            value={item.priority}
                            onChange={(event) =>
                              updateRequirement(item.id, {
                                priority: event.target.value as
                                  | "P1"
                                  | "P2"
                                  | "P3",
                              })
                            }
                          >
                            <option value="P1">P1</option>
                            <option value="P2">P2</option>
                            <option value="P3">P3</option>
                          </select>
                          <CitationChips
                            ids={original?.citationIds || []}
                            citationMap={citationMap}
                          />
                        </div>
                        <label className="briefs-label">
                          Title
                          <input
                            className="briefs-input"
                            value={item.title}
                            maxLength={300}
                            onChange={(event) =>
                              updateRequirement(item.id, {
                                title: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label className="briefs-label">
                          Description
                          <textarea
                            className="briefs-textarea"
                            rows={3}
                            maxLength={4000}
                            value={item.description}
                            onChange={(event) =>
                              updateRequirement(item.id, {
                                description: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label className="briefs-label">
                          Rationale
                          <textarea
                            className="briefs-textarea"
                            rows={2}
                            maxLength={2400}
                            value={item.rationale}
                            onChange={(event) =>
                              updateRequirement(item.id, {
                                rationale: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label className="briefs-label">
                          Acceptance criteria (one per line)
                          <textarea
                            className="briefs-textarea"
                            rows={3}
                            value={item.acceptanceCriteria.join("\n")}
                            onChange={(event) =>
                              updateRequirement(item.id, {
                                acceptanceCriteria:
                                  event.target.value.split("\n"),
                              })
                            }
                          />
                        </label>
                        <RepoRefs refs={original?.repoReferences} />
                      </div>
                    );
                  })}
                </section>
              </div>
            ) : (
              <div className="briefs-view">
                <section className="briefs-card briefs-hero">
                  <div className="briefs-hero-top">
                    <div className="briefs-badges">
                      <span
                        className={`briefs-mode ${brief.mode === "evidence" ? "evidence" : "repo"}`}
                      >
                        {brief.mode === "evidence"
                          ? "Evidence-backed draft"
                          : "Repo-grounded proposal"}
                      </span>
                      <span className="v3-tag">Draft · not committed</span>
                    </div>
                    <div className="briefs-actions">
                      <button
                        type="button"
                        className="v3-chip-btn primary briefs-btn"
                        onClick={startEdit}
                      >
                        <Pencil size={14} /> Edit brief
                      </button>
                      <button
                        type="button"
                        className="v3-chip-btn briefs-btn briefs-danger"
                        disabled={deleting}
                        onClick={() => void handleDelete()}
                      >
                        {deleting ? (
                          <LoaderCircle size={14} className="spin" />
                        ) : (
                          <Trash2 size={14} />
                        )}
                        Delete
                      </button>
                    </div>
                  </div>
                  <h2 className="briefs-topic">{brief.topic}</h2>
                  <p
                    className={`briefs-notice ${brief.mode === "repo_grounded" ? "repo" : ""}`}
                    role="note"
                  >
                    {brief.mode === "repo_grounded" && (
                      <ShieldAlert size={15} aria-hidden="true" />
                    )}
                    <span>{brief.notice}</span>
                  </p>
                  <div className="briefs-meta-grid">
                    <span>
                      <strong>{brief.library.matchedStories}</strong> of{" "}
                      {brief.library.totalStories} collected stories
                    </span>
                    <span>
                      <strong>{brief.library.matchedFeedback}</strong> of{" "}
                      {brief.library.totalFeedback} feedback/notes
                    </span>
                    <span>
                      <strong>{brief.citations.length}</strong> cited source
                      {brief.citations.length === 1 ? "" : "s"}
                    </span>
                    <span>
                      Updated {date(brief.updatedAt)}
                      {brief.editedAt ? " · edited" : ""}
                    </span>
                  </div>
                </section>

                {brief.mode === "evidence" && (
                  <>
                    <section className="briefs-card" aria-label="Evidence clusters">
                      <div className="briefs-card-head">
                        <h2 className="briefs-card-title">Evidence clusters</h2>
                        <span className="v3-tag">
                          {brief.evidenceClusters.length} cluster
                          {brief.evidenceClusters.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <ul className="briefs-clusters">
                        {brief.evidenceClusters.map((cluster) => (
                          <li key={cluster.id} className="briefs-cluster">
                            <div className="briefs-cluster-top">
                              <strong>{cluster.label}</strong>
                              <span className="briefs-list-meta">
                                {cluster.documentCount} source
                                {cluster.documentCount === 1 ? "" : "s"} ·{" "}
                                {levelLabel(cluster.confidence)} confidence
                              </span>
                            </div>
                            <div className="briefs-cluster-bottom">
                              <span className="briefs-hint">
                                {cluster.sourceNames.join(" · ")}
                              </span>
                              <CitationChips
                                ids={cluster.citationIds}
                                citationMap={citationMap}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>

                    <section className="briefs-card" aria-label="Citations and provenance">
                      <div className="briefs-card-head">
                        <h2 className="briefs-card-title">
                          Citations &amp; provenance
                        </h2>
                        <span className="v3-tag">
                          {brief.citations.length} source
                          {brief.citations.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <ol className="briefs-citations">
                        {brief.citations.map((citation) => {
                          const href = safeUrl(citation.url);
                          return (
                            <li
                              key={citation.id}
                              id={`citation-${citation.id}`}
                              className="briefs-citation"
                            >
                              <div className="briefs-citation-head">
                                <span className="briefs-cite">{citation.id}</span>
                                <span className="v3-tag">
                                  {KIND_LABEL[citation.kind]}
                                </span>
                                {citation.sourceKind && (
                                  <span className="briefs-hint">
                                    {citation.sourceKind}
                                  </span>
                                )}
                                <span className="briefs-hint">
                                  {citation.sourceName} ·{" "}
                                  {date(citation.publishedAt || null)}
                                  {citation.scope ? ` · ${citation.scope}` : ""}
                                </span>
                              </div>
                              <div className="briefs-citation-title">
                                {href ? (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {citation.title}
                                    <ArrowUpRight size={12} />
                                  </a>
                                ) : (
                                  <span>{citation.title}</span>
                                )}
                              </div>
                              <blockquote className="briefs-quote">
                                “{citation.excerpt}”
                              </blockquote>
                              {citation.authors?.length ? (
                                <p className="briefs-hint">
                                  {citation.authors.slice(0, 5).join(", ")}
                                  {citation.authors.length > 5 ? " et al." : ""}
                                </p>
                              ) : null}
                              {citation.provenance &&
                                citation.provenance.length > 0 && (
                                  <div className="briefs-provenance">
                                    {citation.provenance.map((link) => {
                                      const linkHref = safeUrl(link.url);
                                      return linkHref ? (
                                        <a
                                          key={link.url}
                                          href={linkHref}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          {link.label}
                                          <ArrowUpRight size={11} />
                                        </a>
                                      ) : (
                                        <span key={link.url}>
                                          {link.label}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  </>
                )}

                <section className="briefs-card" aria-label="Problem signals">
                  <h2 className="briefs-card-title">Problem signals</h2>
                  {brief.problemSignals.length ? (
                    <ul className="briefs-items">
                      {brief.problemSignals.map((signal) => (
                        <li key={signal.id} className="briefs-item">
                          <div className="briefs-item-head">
                            <span className="briefs-id">{signal.id}</span>
                            {signal.basis === "repo" && (
                              <span className="v3-tag">Repo-grounded</span>
                            )}
                            <span className="v3-tag">
                              {signal.kind === "limitation"
                                ? "Limitation"
                                : signal.kind === "need"
                                  ? "Need"
                                  : signal.kind === "feedback"
                                    ? "Feedback"
                                    : "Context"}
                            </span>
                            <CitationChips
                              ids={signal.citationIds}
                              citationMap={citationMap}
                            />
                          </div>
                          <p>{signal.text}</p>
                          <RepoRefs refs={signal.repoReferences} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="briefs-hint">No problem signals found.</p>
                  )}
                </section>

                <section className="briefs-card" aria-label="User needs">
                  <h2 className="briefs-card-title">
                    {brief.mode === "repo_grounded"
                      ? "User needs (repo-grounded)"
                      : "Evidence-backed user needs"}
                  </h2>
                  {brief.userNeeds.length ? (
                    <ul className="briefs-items">
                      {brief.userNeeds.map((need) => (
                        <li key={need.id} className="briefs-item">
                          <div className="briefs-item-head">
                            <span className="briefs-id">{need.id}</span>
                            {need.basis === "repo" && (
                              <span className="v3-tag">Repo-grounded</span>
                            )}
                            <span className="v3-tag">
                              {levelLabel(need.confidence)} confidence
                            </span>
                            {need.derived && (
                              <span className="v3-tag">Derived from signal</span>
                            )}
                            <CitationChips
                              ids={need.citationIds}
                              citationMap={citationMap}
                            />
                          </div>
                          <p>{need.text}</p>
                          <RepoRefs refs={need.repoReferences} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="briefs-hint">No user needs found.</p>
                  )}
                </section>

                <section className="briefs-card" aria-label="Disagreements and uncertainty">
                  <h2 className="briefs-card-title">
                    Disagreements &amp; uncertainty
                  </h2>
                  <ul className="briefs-items">
                    {brief.disagreements.map((item) => (
                      <li key={item.id} className="briefs-item">
                        <div className="briefs-item-head">
                          <span className="briefs-id">{item.id}</span>
                          <span
                            className={`v3-tag ${item.kind === "disagreement" ? "ok" : "warn"}`}
                          >
                            {item.kind === "disagreement"
                              ? "Disagreement"
                              : "Uncertainty"}
                          </span>
                          <CitationChips
                            ids={item.citationIds}
                            citationMap={citationMap}
                          />
                        </div>
                        <p>{item.text}</p>
                        <RepoRefs refs={item.repoReferences} />
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="briefs-card" aria-label="Confidence">
                  <div className="briefs-card-head">
                    <h2 className="briefs-card-title">Confidence</h2>
                    <span
                      className={`v3-tag briefs-confidence ${brief.confidence.level}`}
                    >
                      {levelLabel(brief.confidence.level)} ·{" "}
                      {brief.confidence.score}/100
                    </span>
                  </div>
                  <div
                    className="briefs-meter"
                    role="meter"
                    aria-label="Confidence score"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={brief.confidence.score}
                  >
                    <span
                      className={`briefs-meter-fill ${brief.confidence.level}`}
                      style={{ width: `${brief.confidence.score}%` }}
                    />
                  </div>
                  <ul className="briefs-bullets">
                    {brief.confidence.rationale.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </section>

                <section className="briefs-card" aria-label="Candidate requirements">
                  <div className="briefs-card-head">
                    <div>
                      <h2 className="briefs-card-title">
                        Candidate requirements
                      </h2>
                      <p className="briefs-hint">
                        Proposals only. Promotion creates local draft tickets;
                        no commitment, merge, or deploy.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="v3-chip-btn primary briefs-btn"
                      disabled={
                        promoting ||
                        selectedReqIds.size === 0 ||
                        unpromotedCount === 0
                      }
                      onClick={() => void handlePromote()}
                    >
                      {promoting ? (
                        <LoaderCircle size={14} className="spin" />
                      ) : (
                        <FileText size={14} />
                      )}
                      {promoting
                        ? "Promoting…"
                        : `Promote selected (${selectedReqIds.size})`}
                    </button>
                  </div>
                  <ol className="briefs-requirements">
                    {brief.candidateRequirements.map((req) => {
                      const ticket = ticketByRequirement.get(req.id);
                      return (
                        <li
                          key={req.id}
                          className={`briefs-requirement ${ticket ? "promoted" : ""}`}
                        >
                          <div className="briefs-req-head">
                            <label className="briefs-check">
                              <input
                                type="checkbox"
                                checked={
                                  selectedReqIds.has(req.id) || Boolean(ticket)
                                }
                                disabled={Boolean(ticket)}
                                onChange={() => toggleRequirement(req.id)}
                                aria-label={`Select requirement ${req.id}: ${req.title}`}
                              />
                              <span className="briefs-id">{req.id}</span>
                            </label>
                            <span
                              className={`briefs-priority ${req.priority.toLowerCase()}`}
                            >
                              {req.priority}
                            </span>
                            <span className="v3-tag">
                              {req.basis === "repo"
                                ? "Repo-grounded"
                                : "Evidence-backed"}
                            </span>
                            {ticket && (
                              <span className="v3-tag ok">
                                Draft ticket created
                              </span>
                            )}
                          </div>
                          <h3>{req.title}</h3>
                          <p>{req.description}</p>
                          <p className="briefs-hint">{req.rationale}</p>
                          <ul className="briefs-bullets">
                            {req.acceptanceCriteria.map((criterion, index) => (
                              <li key={index}>{criterion}</li>
                            ))}
                          </ul>
                          <div className="briefs-req-foot">
                            <CitationChips
                              ids={req.citationIds}
                              citationMap={citationMap}
                            />
                            <span className="briefs-hint">
                              Priority score {req.priorityScore}
                            </span>
                          </div>
                          <RepoRefs refs={req.repoReferences} />
                        </li>
                      );
                    })}
                  </ol>
                </section>

                <section className="briefs-card" aria-label="Draft tickets">
                  <div className="briefs-card-head">
                    <h2 className="briefs-card-title">Draft tickets</h2>
                    <span className="v3-tag">
                      {tickets.length} draft
                      {tickets.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p className="briefs-hint">
                    Local drafts only — nothing is committed, merged, deployed,
                    or sent automatically.
                  </p>
                  {tickets.length ? (
                    <ul className="briefs-tickets">
                      {tickets.map((ticket) => (
                        <li key={ticket.id} className="briefs-ticket">
                          <div className="briefs-req-head">
                            <span className="briefs-id">
                              {ticket.requirementId}
                            </span>
                            <span
                              className={`briefs-priority ${ticket.priority.toLowerCase()}`}
                            >
                              {ticket.priority}
                            </span>
                            <span className="v3-tag">Proposed</span>
                            <span className="v3-tag">
                              {ticket.basis === "repo"
                                ? "Repo-grounded"
                                : "Evidence-backed"}
                            </span>
                          </div>
                          <h3>{ticket.title}</h3>
                          <p>{ticket.description}</p>
                          <ul className="briefs-bullets">
                            {ticket.acceptanceCriteria.map((criterion, index) => (
                              <li key={index}>{criterion}</li>
                            ))}
                          </ul>
                          {ticket.provenance.length > 0 && (
                            <div className="briefs-ticket-provenance">
                              {ticket.provenance.map((item) => {
                                const href = safeUrl(item.url);
                                return (
                                  <span key={item.citationId}>
                                    <span className="briefs-cite">
                                      {item.citationId}
                                    </span>{" "}
                                    {href ? (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        {item.sourceName}: {item.title}
                                        <ArrowUpRight size={11} />
                                      </a>
                                    ) : (
                                      <span>
                                        {item.sourceName}: {item.title}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          <p className="briefs-hint">
                            Created {date(ticket.createdAt)} · {ticket.topic}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="briefs-empty-note">
                      Select requirements above and promote them to draft
                      tickets.
                    </p>
                  )}
                </section>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
