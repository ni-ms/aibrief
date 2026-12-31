import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Download,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import type { Resource, Source } from "../../shared/types.ts";
import { normalizeSubreddit } from "../../shared/reddit.ts";
import { mediumDisplayName, normalizeMedium } from "../../shared/medium.ts";
import {
  substackDisplayName,
  normalizeSubstack,
} from "../../shared/substack.ts";
import {
  detectSmartSource,
  exportOpml,
  inferFeedName,
  normalizeFeedUrl,
  parseOpml,
} from "../../shared/feeds.ts";
import { OpenSource } from "./OpenSource";
import { ago } from "../lib/format";
import "./sources.css";
import {
  DISCOVERY_DIRECTORIES,
  directoryForSource,
} from "../../shared/discovery-sources.ts";

const group = (s: Source) =>
  directoryForSource(s)?.id ||
  s.resourceId ||
  (s.kind === "openreview" && s.config.venue?.startsWith("NeurIPS.cc/")
    ? "neurips"
    : s.kind);

const BADGE_CLASS: Record<string, string> = {
  arxiv: "arxiv",
  "hf-papers": "hf",
  github: "github",
  substack: "substack",
  hn: "hn",
  openreview: "openreview",
  reddit: "reddit",
  rss: "rss",
  lobsters: "lobsters",
  medium: "medium",
  bluesky: "bluesky",
  neurips: "openreview",
};

const BADGE_LABEL: Record<string, string> = {
  arxiv: "aX",
  "hf-papers": "HF",
  github: "GH",
  substack: "S",
  hn: "HN",
  openreview: "OR",
  reddit: "r/",
  rss: "RSS",
  lobsters: "L",
  medium: "M",
  bluesky: "B",
  neurips: "N",
};

function safeHostname(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function sourceTargetSummary(s: Source): string {
  if (s.config.categories?.length) return s.config.categories.join(", ");
  if (s.config.repo) return s.config.repo;
  if (s.config.subreddit) return `r/${s.config.subreddit}`;
  if (s.config.venue) return s.config.venue;
  if (s.config.url) return safeHostname(s.config.url);
  if (s.config.actor) return `@${s.config.actor}`;
  if (s.config.medium) return s.config.medium;
  if (s.config.substack) return s.config.substack;
  if (s.config.lobsters) return s.config.lobsters;
  return "";
}

function fieldValueFromSource(
  field: Resource["field"] | undefined,
  s?: Source,
): string {
  if (!field || !s) return "";
  switch (field) {
    case "categories":
      return (s.config.categories || []).join(", ");
    case "repo":
      return s.config.repo || "";
    case "venue":
      return s.config.venue || "";
    case "url":
      return s.config.url || "";
    case "actor":
      return s.config.actor || "";
    case "subreddit":
      return s.config.subreddit || "";
    case "medium":
      return s.config.medium || "";
    case "substack":
      return s.config.substack || "";
    case "lobsters":
      return s.config.lobsters || "";
  }
}

function fieldPromptLabel(field: Resource["field"]): string {
  switch (field) {
    case "repo":
      return "Repository (owner/repo)";
    case "venue":
      return "Venue ID";
    case "actor":
      return "Account handle";
    case "subreddit":
      return "Subreddit name or URL";
    case "medium":
      return "Author (@handle), publication, #tag, or URL";
    case "substack":
      return "Publication subdomain, @handle, or URL";
    case "lobsters":
      return "Feed ('hottest' or tag like ai, ml, plt, security)";
    case "url":
      return "Blog, Substack, or RSS/Atom URL";
    default:
      return "Categories (comma-separated)";
  }
}

type DraftState = {
  resource: Resource;
  editing?: Source;
  input: string;
  name: string;
  customName: boolean;
  formError: string;
};

export function ResourceLibrary({
  resources,
  sources,
  onSave,
  onRemove,
  onRefresh,
  syncing,
  initialCategory = "All",
}: {
  resources: Resource[];
  sources: Source[];
  onSave: (s: Source) => Promise<void>;
  onRemove?: (id: string) => Promise<void>;
  onRefresh: () => void;
  syncing: boolean;
  initialCategory?: string;
}) {
  const [activeTab, setActiveTab] = useState<
    "active" | "catalog" | "discovery" | "github" | "opml"
  >(initialCategory === "GitHub Stars" ? "github" : "active");
  useEffect(() => {
    if (initialCategory === "GitHub Stars") setActiveTab("github");
    else setActiveTab("active");
  }, [initialCategory]);

  const [smartInput, setSmartInput] = useState("");
  const [smartError, setSmartError] = useState("");
  const [opmlNotice, setOpmlNotice] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<{
    resourceId: string;
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  async function save(source: Source) {
    setError(null);
    setBusy(source.id);
    try {
      await onSave(source);
      return true;
    } catch (e) {
      setError({ resourceId: group(source), message: (e as Error).message });
      return false;
    } finally {
      setBusy("");
    }
  }

  async function remove(id: string) {
    if (!onRemove) return false;
    setError(null);
    setBusy(id);
    try {
      await onRemove(id);
      return true;
    } catch (e) {
      const target = sources.find((s) => s.id === id);
      setError({
        resourceId: target ? group(target) : id,
        message: (e as Error).message,
      });
      return false;
    } finally {
      setBusy("");
    }
  }

  function handleExportOpml() {
    const xml = exportOpml(sources);
    const blob = new Blob([xml], { type: "text/x-opml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fieldnotes-sources-${new Date().toISOString().slice(0, 10)}.opml`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportOpmlFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSmartError("");
    setOpmlNotice("");
    try {
      const xml = await file.text();
      const parsed = parseOpml(xml);
      if (!parsed.length) {
        setSmartError("No valid HTTPS RSS/Atom feeds found in that OPML file.");
        return;
      }
      let added = 0;
      for (const item of parsed) {
        const exists = sources.some(
          (s) => s.config.url?.toLowerCase() === item.url.toLowerCase(),
        );
        if (exists) continue;
        const ok = await save({
          id: `rss-${crypto.randomUUID().slice(0, 8)}`,
          kind: "rss",
          resourceId: "rss",
          name: item.name.slice(0, 100),
          config: { url: item.url },
          enabled: true,
          lastAttempt: null,
          lastSuccess: null,
          error: null,
        });
        if (ok) added++;
      }
      setOpmlNotice(
        `Imported ${added} new feed${added === 1 ? "" : "s"} from OPML.`,
      );
    } catch (err) {
      setSmartError((err as Error).message);
    }
  }

  const detectedPreview = (() => {
    if (!smartInput.trim()) return null;
    try {
      return detectSmartSource(smartInput);
    } catch {
      return null;
    }
  })();

  async function handleSmartAdd() {
    setSmartError("");
    try {
      const detected = detectSmartSource(smartInput);
      const directory = DISCOVERY_DIRECTORIES.find(
        (site) => site.id === detected.resourceId,
      );
      const existing = directory?.feedUrl
        ? sources.find(
            (source) => directoryForSource(source)?.id === directory.id,
          )
        : undefined;
      const saved = await save({
        ...existing,
        id:
          existing?.id ||
          `${detected.resourceId}-${crypto.randomUUID().slice(0, 8)}`,
        kind: detected.kind,
        resourceId: detected.resourceId,
        name: existing?.name || detected.name,
        config: detected.config,
        enabled: true,
        lastAttempt: null,
        lastSuccess: null,
        error: null,
      });
      if (saved) setSmartInput("");
    } catch (e) {
      setSmartError((e as Error).message);
    }
  }

  function openConfigurator(resource: Resource, editing?: Source) {
    setDraft({
      resource,
      editing,
      input:
        fieldValueFromSource(resource.field, editing) ||
        fieldValueFromSource(resource.field, resource.preset),
      name: editing?.name || resource.preset?.name || resource.name,
      customName: !!editing,
      formError: "",
    });
  }

  function updateDraftInput(value: string) {
    setDraft((prev) => {
      if (!prev) return prev;
      let nextName = prev.name;
      if (!prev.customName) {
        const field = prev.resource.field;
        if (field === "subreddit") {
          try {
            nextName = `Reddit · r/${normalizeSubreddit(value)}`;
          } catch {
            nextName = prev.resource.name;
          }
        } else if (field === "medium") {
          try {
            nextName = mediumDisplayName(value);
          } catch {
            nextName = prev.resource.name;
          }
        } else if (field === "substack") {
          try {
            nextName = substackDisplayName(value);
          } catch {
            nextName = prev.resource.name;
          }
        } else if (field === "lobsters") {
          const cleaned =
            value.replace(/^tag:/i, "").trim().toLowerCase() || "hottest";
          nextName =
            cleaned === "hottest"
              ? "Lobste.rs · Hottest"
              : `Lobste.rs · #${cleaned}`;
        } else if (field === "url") {
          nextName = inferFeedName(value);
        }
      }
      return { ...prev, input: value, name: nextName, formError: "" };
    });
  }

  async function saveDraft() {
    if (!draft) return;
    const { resource, editing, input, name } = draft;
    const kind = editing?.kind || resource.preset?.kind || resource.kind;
    if (!kind) return;
    const raw = input.trim();
    let normalizedValue = raw;
    try {
      if (resource.field === "subreddit") {
        normalizedValue = normalizeSubreddit(raw);
      } else if (resource.field === "medium") {
        normalizedValue = normalizeMedium(raw);
      } else if (resource.field === "substack") {
        normalizedValue = normalizeSubstack(raw);
      } else if (resource.field === "lobsters") {
        const cleaned =
          raw.replace(/^tag:/i, "").trim().toLowerCase() || "hottest";
        if (!/^[a-z0-9_-]{1,40}$/.test(cleaned)) {
          throw new Error(
            "Use 'hottest' or a Lobste.rs tag such as ai, ml, plt, or security",
          );
        }
        normalizedValue = cleaned;
      } else if (resource.field === "url") {
        normalizedValue = normalizeFeedUrl(raw);
      }
    } catch (err) {
      setDraft((prev) =>
        prev ? { ...prev, formError: (err as Error).message } : prev,
      );
      return;
    }

    const baseConfig = editing?.config || resource.preset?.config || {};
    const config: Source["config"] = {
      ...baseConfig,
      ...(resource.field
        ? {
            [resource.field]:
              resource.field === "categories"
                ? raw
                    .split(",")
                    .map((v) => v.trim())
                    .filter(Boolean)
                : normalizedValue,
          }
        : {}),
    };

    const ok = await save({
      id: editing?.id || `${resource.id}-${crypto.randomUUID().slice(0, 8)}`,
      kind,
      resourceId: editing?.resourceId || resource.id,
      name: name.trim() || resource.name,
      config,
      enabled: editing?.enabled ?? true,
      lastAttempt: editing?.lastAttempt ?? null,
      lastSuccess: editing?.lastSuccess ?? null,
      error: editing?.error ?? null,
    });
    if (ok) setDraft(null);
  }

  const needsAttention = sources.filter((s) => s.enabled && s.error);
  const attentionCount = needsAttention.length;

  // Include all configured sources (enabled AND paused) so paused feeds can be resumed.
  const activeFeeds = [...sources].sort((a, b) => {
    if (a.error && !b.error) return -1;
    if (!a.error && b.error) return 1;
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return (b.lastSuccess || "").localeCompare(a.lastSuccess || "");
  });

  const catalogResources = resources.filter(
    (r) => !DISCOVERY_DIRECTORIES.some((d) => d.id === r.id),
  );
  const discoveryDirectories = DISCOVERY_DIRECTORIES;

  return (
    <main className="page v3-subpage sources-page">
      {/* Smart Add & Actions Bar */}
      <form
        className="v3-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSmartAdd();
        }}
      >
        <div className="v3-smart-add">
          <label htmlFor="smart-input">Smart Add</label>
          <input
            type="text"
            id="smart-input"
            className="v3-smart-input"
            placeholder="Paste URL, @handle, r/subreddit, owner/repo, or cs.LG…"
            autoComplete="off"
            value={smartInput}
            onChange={(e) => {
              setSmartInput(e.target.value);
              setSmartError("");
            }}
            disabled={!!busy}
          />
          {detectedPreview && (
            <span className="v3-detected">{detectedPreview.name}</span>
          )}
          <button
            type="submit"
            className="v3-chip-btn primary"
            disabled={!smartInput.trim() || !!busy}
          >
            Add
          </button>
          <div className="v3-toolbar-actions">
            <button
              className="v3-chip-btn"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!!busy}
            >
              <Upload size={12} /> Import OPML
            </button>
            <button
              className="v3-chip-btn"
              type="button"
              onClick={handleExportOpml}
              disabled={!sources.length}
            >
              <Download size={12} /> Export OPML
            </button>
            <button
              className="v3-chip-btn"
              type="button"
              onClick={onRefresh}
              disabled={syncing}
            >
              <RefreshCw size={12} className={syncing ? "spin" : ""} />
              {syncing ? "Checking…" : "Refresh all"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".opml,.xml,text/xml"
              style={{ display: "none" }}
              onChange={(e) => void handleImportOpmlFile(e)}
            />
          </div>
        </div>
        {smartError && (
          <p className="error-message" role="alert" style={{ marginTop: "8px" }}>
            {smartError}
          </p>
        )}
        {opmlNotice && (
          <p className="v3-hint" role="status" style={{ color: "var(--ok)" }}>
            {opmlNotice}
          </p>
        )}
        {error && (
          <p className="error-message" role="alert" style={{ marginTop: "8px" }}>
            {error.message}
          </p>
        )}
      </form>

      {/* Needs Attention Health Bar */}
      {attentionCount > 0 && (
        <div className="v3-status-line warn" role="status" aria-live="polite">
          <span className="v3-tag warn">{attentionCount} need attention</span>
          <span>
            {needsAttention
              .map((s) => {
                if (
                  s.error?.includes("CORS") ||
                  s.error?.includes("Failed to fetch")
                )
                  return `${s.name} (CORS block in static browser — run npm run dev or npm run dev:server)`;
                if (
                  s.error?.includes("verification") ||
                  s.error?.includes("challenge")
                )
                  return `${s.name} (Verification challenge — cached items retained)`;
                if (s.error?.includes("token") || s.error?.includes("API"))
                  return `${s.name} (Requires server REDDIT_ACCESS_TOKEN)`;
                return `${s.name} (${s.error})`;
              })
              .join(" · ")}
          </span>
        </div>
      )}

      {/* Inline Source Add / Edit Drawer */}
      {draft && (
        <form
          className="src-config-form"
          onSubmit={(e) => {
            e.preventDefault();
            void saveDraft();
          }}
        >
          <div className="src-config-head">
            <strong>
              {draft.editing
                ? `Edit ${draft.editing.name}`
                : `Add ${draft.resource.name}`}
            </strong>
            <button
              type="button"
              className="v3-icon-btn"
              aria-label="Cancel source configuration"
              onClick={() => setDraft(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="src-config-fields">
            {draft.resource.field && (
              <label>
                <span>{fieldPromptLabel(draft.resource.field)}</span>
                <input
                  value={draft.input}
                  placeholder={draft.resource.placeholder}
                  onChange={(e) => updateDraftInput(e.target.value)}
                  required
                  autoFocus
                  disabled={!!busy}
                />
              </label>
            )}
            <label>
              <span>Label</span>
              <input
                value={draft.name}
                maxLength={100}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev
                      ? { ...prev, name: e.target.value, customName: true }
                      : prev,
                  )
                }
                required
                disabled={!!busy}
              />
            </label>
          </div>
          {draft.formError && (
            <p className="error-message" role="alert">
              {draft.formError}
            </p>
          )}
          <div className="src-config-actions">
            <button
              type="button"
              className="v3-chip-btn"
              onClick={() => setDraft(null)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="v3-chip-btn primary"
              disabled={!!busy}
            >
              {draft.editing ? "Save changes" : "Save feed"}
            </button>
          </div>
        </form>
      )}

      {/* Sub-tabs */}
      <div className="v3-tabs-row" role="tablist" aria-label="Source sections">
        <button
          type="button"
          className={`v3-tab-btn ${activeTab === "active" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "active"}
          onClick={() => setActiveTab("active")}
        >
          Active Feeds{" "}
          <span className="v3-tab-count">({activeFeeds.length})</span>
        </button>
        <button
          type="button"
          className={`v3-tab-btn ${activeTab === "catalog" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "catalog"}
          onClick={() => setActiveTab("catalog")}
        >
          Catalog{" "}
          <span className="v3-tab-count">({catalogResources.length})</span>
        </button>
        <button
          type="button"
          className={`v3-tab-btn ${activeTab === "discovery" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "discovery"}
          onClick={() => setActiveTab("discovery")}
        >
          Discovery Directories{" "}
          <span className="v3-tab-count">
            ({discoveryDirectories.filter((d) => d.status === "feed").length}/
            {discoveryDirectories.length})
          </span>
        </button>
        <button
          type="button"
          className={`v3-tab-btn ${activeTab === "github" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "github"}
          onClick={() => setActiveTab("github")}
        >
          GitHub Stars
        </button>
        <button
          type="button"
          className={`v3-tab-btn ${activeTab === "opml" ? "active" : ""}`}
          role="tab"
          aria-selected={activeTab === "opml"}
          onClick={() => setActiveTab("opml")}
        >
          OPML
        </button>
      </div>

      {/* Panel: Active Feeds */}
      <section
        className={`v3-panel ${activeTab !== "active" ? "hidden" : ""}`}
        role="tabpanel"
        aria-label="Active Feeds"
      >
        {activeFeeds.length === 0 ? (
          <div className="v3-empty">
            <p>No feeds configured yet.</p>
            <p className="v3-empty-hint">
              Use Smart Add above or browse the Catalog to add your first source.
            </p>
          </div>
        ) : (
          <div className="v3-table-wrap">
            <table className="v3-table">
              <thead>
                <tr>
                  <th scope="col" aria-label="Status" />
                  <th scope="col">Name</th>
                  <th scope="col">Target</th>
                  <th scope="col">Last Sync</th>
                  <th scope="col">Enabled</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeFeeds.map((s) => {
                  const matchedResource =
                    resources.find((r) => r.preset && group(r.preset) === group(s)) ||
                    resources.find((r) => r.kind === s.kind);
                  const badgeKey =
                    s.resourceId === "neurips" ? "neurips" : s.kind;
                  const target = sourceTargetSummary(s);
                  const isMenuOpen = openMenuId === s.id;
                  return (
                    <tr
                      key={s.id}
                      style={s.enabled ? undefined : { opacity: 0.72 }}
                    >
                      <td>
                        <span
                          className={`v3-dot ${s.error ? "warn" : s.enabled ? "ok" : ""}`}
                          aria-hidden="true"
                        />
                      </td>
                      <td className="v3-feed-name">
                        <span
                          className={`v3-badge ${BADGE_CLASS[badgeKey] || "rss"}`}
                        >
                          {BADGE_LABEL[badgeKey] || "RSS"}
                        </span>
                        <span>{s.name}</span>
                      </td>
                      <td>
                        {matchedResource?.name || s.kind}
                        {target ? ` / ${target}` : ""}
                      </td>
                      <td>
                        {s.lastSuccess ? ago(s.lastSuccess) : "Never"}
                        {s.error && (
                          <span className="v3-sync-error"> · error</span>
                        )}
                      </td>
                      <td>
                        <button
                          role="switch"
                          className={`v3-switch ${s.enabled ? "on" : ""}`}
                          type="button"
                          aria-label={
                            s.enabled ? `Pause ${s.name}` : `Enable ${s.name}`
                          }
                          aria-checked={s.enabled}
                          disabled={!!busy}
                          onClick={() => void save({ ...s, enabled: !s.enabled })}
                        >
                          <span />
                        </button>
                      </td>
                      <td>
                        <div className="v3-dropdown-wrapper">
                          <button
                            className="v3-menu-btn"
                            type="button"
                            aria-label={`Actions for ${s.name}`}
                            aria-expanded={isMenuOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(isMenuOpen ? null : s.id);
                            }}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            >
                              <circle cx="12" cy="12" r="1" />
                              <circle cx="12" cy="5" r="1" />
                              <circle cx="12" cy="19" r="1" />
                            </svg>
                          </button>
                          {isMenuOpen && (
                            <div
                              className="v3-dropdown show"
                              role="menu"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {matchedResource && (
                                <button
                                  role="menuitem"
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    openConfigurator(matchedResource, s);
                                  }}
                                >
                                  Edit
                                </button>
                              )}
                              <button
                                role="menuitem"
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onRefresh();
                                }}
                              >
                                Refresh all
                              </button>
                              {onRemove && (
                                <>
                                  <hr />
                                  <button
                                    role="menuitem"
                                    type="button"
                                    className="danger"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      void remove(s.id);
                                    }}
                                  >
                                    Remove
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Panel: Catalog */}
      <section
        className={`v3-panel ${activeTab !== "catalog" ? "hidden" : ""}`}
        role="tabpanel"
        aria-label="Catalog"
      >
        <div className="v3-grid">
          {catalogResources.map((r) => {
            const badgeKey = r.id === "neurips" ? "neurips" : r.kind || "rss";
            const ready = !r.unavailable && (!!r.preset || !!r.field);
            return (
              <article key={r.id} className="v3-grid-item" data-source={r.id}>
                <div className="v3-grid-head">
                  <h3 className="v3-grid-title">
                    <span
                      className={`v3-badge ${BADGE_CLASS[badgeKey] || "rss"}`}
                    >
                      {BADGE_LABEL[badgeKey] || "RSS"}
                    </span>
                    <span>{r.name}</span>
                  </h3>
                  <span className={`v3-grid-status ${ready ? "ready" : "unavail"}`}>
                    {ready ? "Ready" : "Unavailable"}
                  </span>
                </div>
                <p className="v3-grid-desc">{r.description}</p>
                {r.caveat && <p className="v3-grid-caveat">{r.caveat}</p>}
                {r.unavailable && (
                  <p className="v3-grid-unavailable">{r.unavailable}</p>
                )}
                <div className="src-grid-actions">
                  <button
                    className="v3-grid-add"
                    type="button"
                    disabled={!ready || !!busy}
                    onClick={() => {
                      if (r.field) {
                        openConfigurator(r);
                      } else if (r.preset) {
                        void save({ ...r.preset, enabled: true });
                      }
                    }}
                  >
                    {ready ? (r.field ? "Configure & add" : "Add feed") : "Unavailable"}
                  </button>
                  <a
                    className="v3-chip-btn"
                    href={r.docs}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${r.name} documentation`}
                    title="Documentation"
                  >
                    Docs <ArrowUpRight size={12} />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Panel: Discovery Directories */}
      <section
        className={`v3-panel ${activeTab !== "discovery" ? "hidden" : ""}`}
        role="tabpanel"
        aria-label="Discovery Directories"
      >
        <div className="v3-grid">
          {discoveryDirectories.map((dir) => (
            <article
              key={dir.id}
              className={`v3-grid-item ${dir.status !== "feed" ? "unavailable" : ""}`}
              data-source={dir.id}
            >
              <div className="v3-grid-head">
                <h3 className="v3-grid-title">{dir.name}</h3>
                <span
                  className={`v3-grid-status ${dir.status === "feed" ? "ready" : "unavail"}`}
                >
                  {dir.status === "feed"
                    ? "Active"
                    : dir.status === "api-key"
                      ? "API key"
                      : dir.status === "unverified"
                        ? "Unverified"
                        : "No feed"}
                </span>
              </div>
              <p className="v3-grid-desc">{dir.description}</p>
              <p className="v3-grid-note">{dir.note}</p>
              <div className="src-grid-actions">
                <button
                  className="v3-grid-add"
                  type="button"
                  disabled={dir.status !== "feed" || !!busy}
                  onClick={() =>
                    dir.feedUrl &&
                    void save({
                      id: dir.id,
                      kind: "rss",
                      resourceId: dir.id,
                      name: dir.feedName || dir.name,
                      config: { url: dir.feedUrl },
                      enabled: true,
                      lastAttempt: null,
                      lastSuccess: null,
                      error: null,
                    })
                  }
                >
                  {dir.status === "feed" ? "Add feed" : "Unavailable"}
                </button>
                <a
                  className="v3-chip-btn"
                  href={dir.website}
                  target="_blank"
                  rel="noreferrer"
                >
                  Site <ArrowUpRight size={12} />
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Panel: GitHub Stars */}
      <section
        className={`v3-panel ${activeTab !== "github" ? "hidden" : ""}`}
        role="tabpanel"
        aria-label="GitHub Stars Explorer"
      >
        <OpenSource sources={sources} onSave={onSave} embedded />
      </section>

      {/* Panel: OPML */}
      <section
        className={`v3-panel ${activeTab !== "opml" ? "hidden" : ""}`}
        role="tabpanel"
        aria-label="OPML Import/Export"
      >
        <div className="v3-opml-section">
          <h3>Export your feeds</h3>
          <p className="v3-opml-desc">
            Download an OPML file containing your configured RSS, Substack,
            Medium, arXiv, and GitHub subscriptions.
          </p>
          <button
            type="button"
            className="v3-chip-btn primary"
            onClick={handleExportOpml}
            disabled={!sources.length || syncing}
          >
            <Download size={13} /> Export OPML ({sources.length} sources)
          </button>

          <hr style={{ margin: "24px 0", borderColor: "var(--border-subtle)" }} />

          <h3>Import feeds from OPML</h3>
          <p className="v3-opml-desc">
            Upload an OPML file to add multiple public HTTPS RSS/Atom feeds at
            once. Duplicate URLs are skipped.
          </p>
          <button
            className="v3-chip-btn"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={!!busy}
          >
            <Upload size={13} /> Choose OPML file
          </button>
          {opmlNotice && (
            <p className="v3-opml-notice" role="status">
              {opmlNotice}
            </p>
          )}
        </div>
      </section>

      <p className="footnote">
        Sources update automatically when running. Paused feeds keep existing
        items in your library.
      </p>
    </main>
  );
}
