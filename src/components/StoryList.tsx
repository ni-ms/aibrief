import {
  Bookmark,
  Check,
  ExternalLink,
  StickyNote,
  X,
} from "lucide-react";
import type { Story } from "../../shared/types.ts";
import { ago, date } from "../lib/format";
import "./story-list.css";

export function sourceBadgeInfo(
  sourceName: string,
  sourceKind?: string,
  canonicalUrl?: string,
): { label: string; className: string } {
  const name = (sourceName || "").toLowerCase();
  const url = (canonicalUrl || "").toLowerCase();

  for (const [match, label, className] of [
    ["product hunt", "Product Hunt", "badge-producthunt"],
    ["alternativeto", "AlternativeTo", "badge-alternativeto"],
    ["betalist", "BetaList", "badge-betalist"],
    ["startupbase", "StartupBase", "badge-startupbase"],
  ]) {
    if (name.includes(match)) return { label, className };
  }

  if (
    sourceKind === "arxiv" ||
    name.includes("arxiv") ||
    url.includes("arxiv.org")
  ) {
    return { label: "arXiv", className: "badge-arxiv" };
  }
  if (
    sourceKind === "hf-papers" ||
    name.includes("hugging face") ||
    url.includes("huggingface.co")
  ) {
    return { label: "HF Papers", className: "badge-hf" };
  }
  if (
    sourceKind === "github" ||
    name.includes("github") ||
    url.includes("github.com")
  ) {
    return { label: "GitHub", className: "badge-gh" };
  }
  if (
    sourceKind === "hn" ||
    name.includes("hacker news") ||
    url.includes("ycombinator.com")
  ) {
    return { label: "HN", className: "badge-hn" };
  }
  if (
    sourceKind === "reddit" ||
    name.includes("reddit") ||
    url.includes("reddit.com")
  ) {
    const subMatch = name.match(/r\/([a-zA-Z0-9_]+)/i);
    return {
      label: subMatch ? `r/${subMatch[1]}` : "Reddit",
      className: "badge-reddit",
    };
  }
  if (
    sourceKind === "medium" ||
    name.includes("medium") ||
    url.includes("medium.com")
  ) {
    return { label: "Medium", className: "badge-medium" };
  }
  if (
    sourceKind === "substack" ||
    name.includes("substack") ||
    url.includes("substack.com")
  ) {
    return { label: "Substack", className: "badge-substack" };
  }
  if (
    sourceKind === "lobsters" ||
    name.includes("lobste.rs") ||
    url.includes("lobste.rs")
  ) {
    return { label: "Lobste.rs", className: "badge-lobsters" };
  }
  if (
    sourceKind === "bluesky" ||
    name.includes("bluesky") ||
    url.includes("bsky.app")
  ) {
    return { label: "Bluesky", className: "badge-bluesky" };
  }
  if (
    sourceKind === "openreview" ||
    name.includes("openreview") ||
    url.includes("openreview.net")
  ) {
    return { label: "OpenReview", className: "badge-openreview" };
  }
  return {
    label: sourceName.split(" · ")[0] || "Blog",
    className: "badge-rss",
  };
}

function formatTopMetadata(s: Story, mainBadge: ReturnType<typeof sourceBadgeInfo>): string {
  const parts: string[] = [mainBadge.label];

  // Paper version (v2, v3, etc.)
  if (s.metadata?.arxivVersion) {
    parts.push(`v${s.metadata.arxivVersion}`);
  }

  // Multi-source indicator (+HN, +Reddit, etc.)
  if (s.sources && s.sources.length > 1) {
    const otherSources = s.sources.filter((name) => name !== s.sourceName).slice(0, 2);
    for (const name of otherSources) {
      const badge = sourceBadgeInfo(name);
      parts.push(`+${badge.label}`);
    }
  }

  // Relative timestamp
  if (s.publishedAt) {
    parts.push(ago(s.publishedAt));
  }

  return parts.join(" · ");
}

function getFirstTopicOrKind(s: Story): string {
  return s.topics[0] || s.metadata?.venue || s.kind;
}

export function StoryList({
  stories,
  selected,
  onSelect,
  onAction,
  empty,
  offset: _offset = 0,
  showSemanticBadge = false,
}: {
  stories: Story[];
  selected: number | null;
  onSelect: (s: Story) => void;
  onAction?: (story: Story, patch: Record<string, unknown>) => void;
  empty: string;
  offset?: number;
  showSemanticBadge?: boolean;
}) {
  return (
    <div className="story-list" aria-label="Developments">
      {stories.length ? (
        stories.map((s) => {
          const mainBadge = sourceBadgeInfo(
            s.sourceName,
            s.sourceKind,
            s.canonicalUrl,
          );
          const excerpt = (s.abstract || s.releaseText || "").slice(0, 220).trim();
          const isSelected = selected === s.groupId;
          const topMetadata = formatTopMetadata(s, mainBadge);
          const topicTag = getFirstTopicOrKind(s);
          const hasReasons = s.reasons && s.reasons.length > 0;
          const firstReason = hasReasons ? s.reasons[0] : null;

          return (
            <article
              key={s.groupId}
              data-story-id={s.groupId}
              tabIndex={0}
              role="button"
              className={`v3-card ${isSelected ? "selected" : ""} ${s.read ? "read" : ""}`}
              onClick={() => onSelect(s)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(s);
                }
              }}
              aria-current={isSelected ? "true" : undefined}
              aria-label={s.title}
            >
              {/* Single top metadata line: source · version · +other · time */}
              <div className="v3-card-top">
                <span title={date(s.publishedAt)}>{topMetadata}</span>
                {showSemanticBadge &&
                  typeof s.semanticScore === "number" &&
                  s.semanticScore >= 16 && (
                    <span
                      className="v3-tag"
                      title="Local semantic similarity score"
                    >
                      Semantic · {s.semanticScore}%
                    </span>
                  )}
              </div>

              <h3 className="v3-card-title">{s.title}</h3>

              {excerpt && <p className="v3-card-excerpt">{excerpt}</p>}

              {/* Compact triage controls */}
              <div className="v3-card-actions">
                <span />
                {onAction && (
                  <div className="v3-card-btns" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className={`v3-chip-btn ${s.saved ? "active" : ""}`}
                      data-action="save"
                      title={s.saved ? "Saved (s)" : "Save for later (s)"}
                      aria-label={s.saved ? "Unsave" : "Save"}
                      aria-pressed={s.saved}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAction(s, { saved: !s.saved });
                      }}
                    >
                      <Bookmark
                        size={13}
                        fill={s.saved ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      type="button"
                      className={`v3-chip-btn ${s.read ? "active" : ""}`}
                      data-action="read"
                      title={s.read ? "Mark unread (m)" : "Mark read (m)"}
                      aria-label={s.read ? "Mark unread" : "Mark read"}
                      aria-pressed={s.read}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAction(s, { read: !s.read });
                      }}
                    >
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      className={`v3-chip-btn ${s.feedback === 1 ? "active ok" : ""}`}
                      data-action="feedback"
                      title="More like this (+)"
                      aria-label="More like this"
                      aria-pressed={s.feedback === 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAction(s, { feedback: s.feedback === 1 ? 0 : 1 });
                      }}
                    >
                      <svg
                        className="thumb"
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="v3-chip-btn"
                      data-action="dismiss"
                      title="Dismiss (e)"
                      aria-label="Dismiss"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAction(s, { dismissed: !s.dismissed });
                      }}
                    >
                      <X size={12} />
                    </button>
                    <button
                      type="button"
                      className="v3-chip-btn"
                      data-action="open"
                      title="Open original (o)"
                      aria-label="Open original link"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(s.canonicalUrl, "_blank", "noreferrer");
                      }}
                    >
                      <ExternalLink size={12} />
                    </button>
                  </div>
                )}
              </div>

              {/* Footer: topic tag, reason snippet, status icons */}
              <div className="v3-card-footer-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "2px", fontSize: "11.5px" }}>
                <span className="card-topic-tag" style={{ color: "var(--quiet)", fontWeight: 500 }}>
                  {topicTag}
                </span>
                {firstReason && (
                  <span
                    className="card-reason"
                    title={s.reasons!.join(" · ")}
                    style={{ color: "var(--quiet)", maxWidth: "240px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", opacity: 0.8 }}
                  >
                    {firstReason}
                  </span>
                )}
                <div className="v3-card-status" style={{ display: "flex", alignItems: "center", gap: "4px", color: "var(--quiet)" }}>
                  {s.note?.trim() && (
                    <span title={`Note: ${s.note.trim()}`}>
                      <StickyNote size={11} className="note-icon" />
                    </span>
                  )}
                  {s.saved && (
                    <Bookmark size={11} fill="currentColor" className="saved-icon" />
                  )}
                  {s.read && <Check size={11} className="read-icon" />}
                </div>
              </div>
            </article>
          );
        })
      ) : (
        <div className="empty-list">
          <span>∅</span>
          <p>{empty}</p>
        </div>
      )}
    </div>
  );
}