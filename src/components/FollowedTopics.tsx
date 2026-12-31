import { useState } from "react";
import type { DiscoveryProvider, FollowedTopic } from "../../shared/types.ts";
import { ago } from "../lib/format";
import "./settings-v3.css";

export function FollowedTopics({
  topics,
  providers,
  onUpdate,
  onRemove,
}: {
  topics: FollowedTopic[];
  providers: DiscoveryProvider[];
  onUpdate: (
    id: string,
    patch: { name?: string; paused?: boolean },
  ) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [error, setError] = useState("");

  async function change(id: string, action: () => Promise<void>) {
    setBusy(id);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function commitRename(topic: FollowedTopic) {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    if (trimmed === topic.name) {
      setEditingId(null);
      return;
    }
    await change(topic.id, async () => {
      await onUpdate(topic.id, { name: trimmed });
      setEditingId(null);
    });
  }

  return (
    <section className="v3-panel is-card" aria-label="Followed topics">
      <div className="is-card-head">
        <h2 className="is-card-title">Followed Topics</h2>
        <span className="v3-tag">{topics.length}/20</span>
      </div>
      <div>
        {!topics.length && (
          <p className="field-note" style={{marginTop:"8px"}}>No topics followed yet.</p>
        )}
        {topics.map((topic) => {
          const isEditing = editingId === topic.id;
          return (
          <div className="is-topic" key={topic.id}>
            <span className={`v3-dot ${topic.paused ? "warn" : "ok"}`} />
            <div className="is-grow">
              {isEditing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commitRename(topic);
                  }}
                >
                  <input
                    aria-label={`Rename ${topic.name}`}
                    value={draftName}
                    maxLength={160}
                    required
                    autoFocus
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="is-input is-rename"
                  />
                </form>
              ) : (
                <div className="is-topic-name">{topic.name}</div>
              )}
              <div className="is-topic-src">
                {topic.providers.map((id) => {
                  const check = topic.checks[id];
                  return (
                    <span key={id}>
                      {providers.find((p) => p.id === id)?.name || id}
                      <span style={{margin:"0 8px",color:"var(--muted)"}}>·</span>
                      Last success: {ago(check?.lastSuccess || null)}
                      {check?.error && (
                        <span className="error-text" role="status" style={{marginLeft:"8px"}}>
                          {" "}· {check.error}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
            <span className={`v3-tag ${topic.paused ? "warn" : "ok"}`}>
              {topic.paused ? "paused" : "ok"}
            </span>
            <div className="is-actions">
              <button
                type="button"
                className="is-mini"
                disabled={busy === topic.id}
                onClick={() => {
                  if (isEditing) {
                    void commitRename(topic);
                  } else {
                    setEditingId(topic.id);
                    setDraftName(topic.name);
                  }
                }}
              >
                {isEditing ? "Save" : "Rename"}
              </button>
              <button
                type="button"
                className="is-mini"
                disabled={busy === topic.id}
                onClick={() =>
                  void change(topic.id, () =>
                    onUpdate(topic.id, { paused: !topic.paused }),
                  )
                }
              >
                {topic.paused ? "Resume" : "Pause"}
              </button>
              <button
                type="button"
                className="is-mini danger"
                disabled={busy === topic.id}
                onClick={() => void change(topic.id, () => onRemove(topic.id))}
              >
                Remove
              </button>
            </div>
          </div>
          );
        })}
      </div>
      {error && (
        <p className="error-message" role="alert" style={{marginTop:"12px"}}>
          {error}
        </p>
      )}
    </section>
  );
}