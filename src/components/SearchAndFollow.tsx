import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import type {
  Discovery,
  DiscoveryProvider,
  FollowedTopic,
  Source,
  Story,
} from "../../shared/types.ts";
import { matches } from "../../shared/interests.ts";
import { api } from "../lib/api";
import { ago, date } from "../lib/format";
import "./search-and-follow.css";

export interface SearchAndFollowProps {
  query: string;
  onQuery: (value: string) => void;
  mode: "library" | "discover";
  onMode: (value: "library" | "discover") => void;
  providers: DiscoveryProvider[];
  onFollow: (query: string, providers: string[]) => Promise<FollowedTopic>;
  onOpenTopic: (id: string) => void;
  scopeLabel: string;
  stories?: Story[];
  sources?: Source[];
  onSelectStory?: (s: Story) => void;
  onOpenSources?: () => void;
}

const PLATFORM_CHIPS = [
  { id: "arxiv", label: "arXiv" },
  { id: "hf-papers", label: "HF Papers" },
  { id: "hn-algolia", label: "HN Algolia" },
  { id: "github-search", label: "GitHub" },
  { id: "substack", label: "Substack" },
  { id: "medium", label: "Medium" },
  { id: "lobsters", label: "Lobste.rs" },
] as const;

const queryWordsOf = (value: string) =>
  value.match(/[\p{L}\p{N}]+/gu) || [];

type LiveItem = Discovery["results"][number];

export function SearchAndFollow(props: SearchAndFollowProps) {
  const {
    query,
    mode,
    providers,
    onFollow,
    onOpenTopic,
    stories,
    onSelectStory,
    onOpenSources,
  } = props;
  const [selected, setSelected] = useState<string[]>(["arxiv"]);
  const [result, setResult] = useState<Discovery | null>(null);
  const [busy, setBusy] = useState(false);
  const [following, setFollowing] = useState(false);
  const [followedId, setFollowedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const chipsInit = useRef(false);
  const request = useRef(0);

  useEffect(() => {
    if (chipsInit.current || !providers.length) return;
    chipsInit.current = true;
    const enabled = PLATFORM_CHIPS.map((c) => c.id).filter((id) =>
      providers.some((p) => p.id === id && p.enabled),
    );
    if (enabled.length) setSelected(enabled);
  }, [providers]);

  useEffect(() => {
    ++request.current;
    setBusy(false);
    setResult(null);
    setFollowedId(null);
    setError("");
    setSelectedKey(null);
  }, [query, selected.join(","), mode]);
  useEffect(
    () => () => {
      ++request.current;
    },
    [],
  );

  const trimmed = query.trim();
  const words = queryWordsOf(trimmed);
  const libraryMatches =
    stories && words.length
      ? stories.filter((s) =>
          words.every((w) =>
            matches(`${s.title} ${s.abstract} ${s.releaseText}`, w),
          ),
        )
      : [];

  useEffect(() => {
    if (selectedKey) {
      const exists =
        result?.results.some(
          (r) => `${r.providerId}:${r.externalId}` === selectedKey,
        ) ||
        libraryMatches.some(
          (s) => `lib:${s.groupId}:${s.canonicalUrl}` === selectedKey,
        );
      if (exists) return;
    }
    const firstLive = result?.results[0];
    if (firstLive) {
      setSelectedKey(`${firstLive.providerId}:${firstLive.externalId}`);
      return;
    }
    const firstLib = libraryMatches[0];
    if (firstLib) setSelectedKey(`lib:${firstLib.groupId}:${firstLib.canonicalUrl}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, libraryMatches.length]);

  async function discover() {
    const enabledSelection = selected.filter((id) =>
      providers.some((p) => p.id === id && p.enabled),
    );
    if (trimmed.length < 2 || !enabledSelection.length || busy) return;
    const current = ++request.current;
    setBusy(true);
    setResult(null);
    setError("");
    setFollowedId(null);
    try {
      const found = await api<Discovery>("/discover", "POST", {
        query: trimmed,
        providers: enabledSelection,
      });
      if (current === request.current) setResult(found);
    } catch (e) {
      if (current === request.current) setError((e as Error).message);
    } finally {
      if (current === request.current) setBusy(false);
    }
  }

  if (mode !== "discover") return null;

  const liveItem: LiveItem | undefined = result?.results.find(
    (r) => `${r.providerId}:${r.externalId}` === selectedKey,
  );
  const libraryItem = libraryMatches.find(
    (s) => `lib:${s.groupId}:${s.canonicalUrl}` === selectedKey,
  );
  const matchedStoryForLive = liveItem
    ? stories?.find((s) => s.canonicalUrl === liveItem.canonicalUrl)
    : undefined;
  const previewStory = libraryItem || matchedStoryForLive;
  const previewCheck = liveItem ? result?.checks[liveItem.providerId] : undefined;

  function openPreview() {
    if (previewStory && onSelectStory) onSelectStory(previewStory);
    else if (liveItem) window.open(liveItem.canonicalUrl, "_blank", "noreferrer");
    else if (libraryItem) window.open(libraryItem.canonicalUrl, "_blank", "noreferrer");
  }

  const canSearch =
    !busy &&
    trimmed.length >= 2 &&
    selected.some((id) => providers.some((p) => p.id === id && p.enabled));

  return (
    <section className="sf" aria-label="Live search">
      <form
        className="sf-bar"
        onSubmit={(e) => {
          e.preventDefault();
          void discover();
        }}
      >
        <span className="sf-query">
          Live ·{" "}
          {trimmed ? <strong>{trimmed}</strong> : "Enter a query above"}
        </span>
        <button
          type="submit"
          className="sf-btn"
          disabled={!canSearch}
        >
          {busy ? "Searching…" : "Search"}
        </button>
        {followedId ? (
          <button
            type="button"
            className="sf-btn primary"
            onClick={() => onOpenTopic(followedId)}
          >
            Following ✓ <ArrowRight size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="sf-btn primary"
            disabled={
              following ||
              !result ||
              trimmed.length < 2
            }
            onClick={async () => {
              if (!result) return;
              const current = request.current;
              setFollowing(true);
              setError("");
              try {
                const topic = await onFollow(result.query, result.providers);
                if (request.current === current) setFollowedId(topic.id);
              } catch (e) {
                if (request.current === current)
                  setError((e as Error).message);
              } finally {
                setFollowing(false);
              }
            }}
          >
            <Plus size={14} />
            {following ? "Following…" : "Follow topic"}
          </button>
        )}
      </form>

      <div className="sf-chips" role="group" aria-label="Platform filters">
        {PLATFORM_CHIPS.map((chip) => {
          const provider = providers.find((p) => p.id === chip.id);
          const enabled = !!provider?.enabled;
          const count = result?.results.filter(
            (r) => r.providerId === chip.id,
          ).length;
          const check = result?.checks[chip.id];
          return (
            <button
              type="button"
              key={chip.id}
              className="sf-chip"
              aria-pressed={enabled && selected.includes(chip.id)}
              disabled={!enabled}
              title={
                !provider
                  ? "Not available"
                  : !enabled
                    ? `${chip.id === "substack" || chip.id === "medium" || chip.id === "lobsters" ? "No feeds enabled in Sources" : "Source off"}`
                    : (check?.error ?? provider.name)
              }
              onClick={() =>
                setSelected((prior) =>
                  prior.includes(chip.id)
                    ? prior.filter((id) => id !== chip.id)
                    : [...prior, chip.id],
                )
              }
            >
              {chip.label}
              {count !== undefined ? <span className="n">({count})</span> : null}
              {check?.error ? <span className="sf-dot warn" aria-hidden="true" /> : null}
            </button>
          );
        })}
        <span className="sf-pill">
          <span className="sf-dot warn" aria-hidden="true" />
          Reddit <span className="n">API token needed</span>
        </span>
        <span className="sf-pill">
          <span className="sf-dot warn" aria-hidden="true" />
          OpenReview <span className="n">Cached only</span>
        </span>
        {onOpenSources && (
          <button type="button" className="sf-chip" onClick={onOpenSources}>
            Sources <ArrowUpRight size={12} />
          </button>
        )}
      </div>

      {error && (
        <p className="sf-error" role="alert">
          {error}
        </p>
      )}
      {!providers.length && <p className="sf-status">Loading search sources…</p>}
      {busy && (
        <p className="sf-status" role="status">
          Searching…
        </p>
      )}

      {(result || stories) && (
        <div className="sf-split">
          <div className="sf-results">
            <p className="sf-group-label">
              Live upstream results
              {result ? ` (${result.results.length})` : ""}
            </p>
            {result && (
              <div className="sf-checks">
                {Object.entries(result.checks).map(([id, check]) => (
                  <p
                    key={id}
                    className={check.error ? "sf-check err" : "sf-check"}
                  >
                    {providers.find((p) => p.id === id)?.name ?? id}:{" "}
                    {check.error ?? ago(check.lastSuccess)}
                  </p>
                ))}
              </div>
            )}
            {result && !result.results.length && (
              <p className="sf-empty">No matches.</p>
            )}
            {result?.results.map((item) => {
              const key = `${item.providerId}:${item.externalId}`;
              return (
                <button
                  type="button"
                  key={key}
                  className={`sf-card${selectedKey === key ? " selected" : ""}`}
                  aria-pressed={selectedKey === key}
                  onClick={() => setSelectedKey(key)}
                >
                  <span className="sf-card-title">{item.title}</span>
                  <span className="sf-card-meta">
                    {item.providerName} · {date(item.publishedAt)}
                  </span>
                </button>
              );
            })}

            {stories && (
              <>
                <p className="sf-group-label">
                  Matched in your library &amp; cached feeds ({libraryMatches.length})
                </p>
                {!libraryMatches.length && (
                  <p className="sf-empty">No library matches.</p>
                )}
                {libraryMatches.map((story) => {
                  const key = `lib:${story.groupId}:${story.canonicalUrl}`;
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`sf-card${selectedKey === key ? " selected" : ""}`}
                      aria-pressed={selectedKey === key}
                      onClick={() => setSelectedKey(key)}
                    >
                      <span className="sf-card-title">{story.title}</span>
                      <span className="sf-card-meta">
                        {story.sourceName} · {date(story.publishedAt)}
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>

          <div className="sf-preview" aria-label="Selected result">
            {liveItem || libraryItem ? (
              <>
                <h3 className="sf-preview-title">
                  {(liveItem || libraryItem)!.title}
                </h3>
                <p className="sf-preview-meta">
                  {liveItem
                    ? `${liveItem.providerName} · ${date(liveItem.publishedAt)}`
                    : `${libraryItem!.sourceName} · ${date(libraryItem!.publishedAt)}`}
                  {(liveItem || libraryItem)?.metadata?.authors?.length
                    ? ` · ${(liveItem || libraryItem)!.metadata!.authors!.join(", ")}`
                    : ""}
                </p>
                <p className="sf-preview-snippet">
                  {(
                    (liveItem || libraryItem)!.abstract ||
                    (liveItem || libraryItem)!.releaseText ||
                    "Title and original link only."
                  ).slice(0, 600)}
                </p>
                <div className="sf-preview-actions">
                  <button type="button" className="sf-btn primary" onClick={openPreview}>
                    Open Reader &amp; Trail <ArrowRight size={13} />
                  </button>
                  <a
                    className="sf-btn"
                    href={(liveItem || libraryItem)!.canonicalUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open <ArrowUpRight size={13} />
                  </a>
                </div>
                <div className="sf-panel">
                  <div className="sf-panel-head">Platform Checks</div>
                  {liveItem && previewCheck ? (
                    <div className="sf-check-row">
                      <span
                        className={`sf-dot ${previewCheck.error ? "warn" : "ok"}`}
                        aria-hidden="true"
                      />
                      <span className="grow">
                        {liveItem.providerName}{" "}
                        <span>
                          · {previewCheck.error ?? ago(previewCheck.lastSuccess)}
                        </span>
                      </span>
                      <span className={`sf-tag ${previewCheck.error ? "warn" : "ok"}`}>
                        {previewCheck.error ? "Error" : "OK"}
                      </span>
                    </div>
                  ) : (
                    <div className="sf-check-row">
                      <span className="sf-dot ok" aria-hidden="true" />
                      <span className="grow">
                        {(libraryItem || previewStory)?.sourceName ?? "Library"}{" "}
                        <span>· cached</span>
                      </span>
                      <span className="sf-tag ok">OK</span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="sf-empty">Select a result.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
