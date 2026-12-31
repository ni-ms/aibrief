import { useEffect, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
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

type Tab = "active" | "catalog" | "discovery" | "github" | "opml";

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
  arxiv: "aχ",
  "hf-papers": "HF",
  github: "GH",
  substack: "S",
  hn: "HN",
  openreview: "OR",
  reddit: "r/",
  rss: "📡",
  lobsters: "L",
  medium: "M",
  bluesky: "B",
  neurips: "N",
};

const group = (s: Source) =>
  directoryForSource(s)?.id ||
  s.resourceId ||
  (s.kind === "openreview" && s.config.venue?.startsWith("NeurIPS.cc/")
    ? "neurips"
    : s.kind);

function safeHost(url?: string) {
  if (!url) return "";
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function sourceTarget(s: Source) {
  if (s.config.categories?.length) return s.config.categories.join(", ");
  return (
    s.config.repo ||
    s.config.subreddit ||
    s.config.venue ||
    s.config.medium ||
    s.config.substack ||
    s.config.lobsters ||
    s.config.actor ||
    safeHost(s.config.url) ||
    ""
  );
}

function defaultNameForValue(
  r: Resource,
  value: string,
  fallback: string,
): string {
  if (r.field === "subreddit") {
    try {
      return `Reddit · r/${normalizeSubreddit(value)}`;
    } catch {
      return fallback;
    }
  }
  if (r.field === "medium") {
    try {
      return mediumDisplayName(value);
    } catch {
      return fallback;
    }
  }
  if (r.field === "substack") {
    try {
      return substackDisplayName(value);
    } catch {
      return fallback;
    }
  }
  if (r.field === "lobsters") {
    const cleaned =
      value.replace(/^tag:/i, "").trim().toLowerCase() || "hottest";
    return cleaned === "hottest" ? "Lobste.rs · Hottest" : `Lobste.rs · #${cleaned}`;
  }
  if (r.field === "url") return inferFeedName(value);
  if (r.field === "repo") return `GitHub · ${value.trim()}`;
  if (r.field === "venue") return `${r.name} · ${value.trim()}`;
  if (r.field === "actor") return `Bluesky · @${value.trim().replace(/^@/, "")}`;
  if (r.field === "categories") return `${r.name} · ${value.trim()}`;
  return fallback;
}

function normalizeFieldValue(
  field: NonNullable<Resource["field"]>,
  raw: string,
): string | string[] {
  if (field === "categories")
    return raw
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  if (field === "subreddit") return normalizeSubreddit(raw);
  if (field === "medium") return normalizeMedium(raw);
  if (field === "substack") return normalizeSubstack(raw);
  if (field === "url") return normalizeFeedUrl(raw);
  if (field === "lobsters") {
    const cleaned = raw.replace(/^tag:/i, "").trim().toLowerCase() || "hottest";
    if (!/^[a-z0-9_-]{1,40}$/.test(cleaned))
      throw new Error(
        "Use 'hottest' or a Lobste.rs tag such as ai, ml, plt, or security",
      );
    return cleaned;
  }
  const value = raw.trim();
  if (!value) throw new Error("Enter a value.");
  return value;
}

function fieldLabel(field?: Resource["field"]) {
  switch (field) {
    case "repo":
      return "Repository";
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
      return "Feed (hottest or tag like ai, ml, plt, security)";
    case "url":
      return "Blog, Substack, or RSS/Atom URL";
    case "categories":
      return "Categories";
    default:
      return "Value";
  }
}

function fieldValue(source: Source, field?: Resource["field"]) {
  if (!field) return "";
  const v = source.config[field];
  return Array.isArray(v) ? v.join(", ") : v || "";
}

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
  const [activeTab, setActiveTab] = useState<Tab>(
    initialCategory === "GitHub Stars" ? "github" : "active",
  );
  useEffect(() => {
    setActiveTab(initialCategory === "GitHub Stars" ? "github" : "active");
  }, [initialCategory]);

  const [query, setQuery] = useState("");
  const [smartInput, setSmartInput] = useState("");
  const [smartError, setSmartError] = useState("");
  const [opmlNotice, setOpmlNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editValue, setEditValue] = useState("");
  const [editError, setEditError] = useState("");
  const [catalogOpen, setCatalogOpen] = useState<string | null>(null);
  const [catalogValue, setCatalogValue] = useState("");
  const [catalogName, setCatalogName] = useState("");
  const [catalogError, setCatalogError] = useState("");

  useEffect(() => {
    if (!openMenuId) return;
    const onDoc = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  async function save(source: Source) {
    setSmartError("");
    setBusy(source.id);
    try {
      await onSave(source);
      return true;
    } catch (e) {
      setSmartError((e as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  }

  async function removeSource(id: string) {
    if (!onRemove) return false;
    setSmartError("");
    setBusy(id);
    try {
      await onRemove(id);
      return true;
    } catch (e) {
      setSmartError((e as Error).message);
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
      setOpmlNotice(`Imported ${added} new feed${added === 1 ? "" : "s"} from OPML.`);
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
        ? sources.find((source) => directoryForSource(source)?.id === directory.id)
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

  const needsAttention = sources.filter((s) => s.enabled && s.error);
  const attentionCount = needsAttention.length;
  const hasCorsLikeError = needsAttention.some(
    (s) =>
      s.error?.includes("CORS") ||
      s.error?.includes("Failed to fetch") ||
      s.error?.toLowerCase().includes("network"),
  );

  const activeFeeds = [...sources].sort((a, b) => {
    if (!!a.error !== !!b.error) return a.error ? -1 : 1;
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return (b.lastSuccess || "").localeCompare(a.lastSuccess || "");
  });

  const q = query.trim().toLowerCase();
  const catalogResources = resources.filter(
    (r) =>
      r.kind !== null &&
      r.id !== "x" &&
      (!q ||
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)),
  );
  const discoveryDirectories = DISCOVERY_DIRECTORIES.filter(
    (d) =>
      !q ||
      d.name.toLowerCase().includes(q) ||
      d.description.toLowerCase().includes(q),
  );

  function resourceForSource(s: Source) {
    return resources.find((r) => r.preset && group(r.preset) === group(s));
  }

  function startEdit(s: Source) {
    const r = resourceForSource(s);
    setEditingId(s.id);
    setEditName(s.name);
    setEditValue(fieldValue(s, r?.field) || (s.kind === "rss" ? s.config.url || "" : ""));
    setEditError("");
    setOpenMenuId(null);
  }

  async function submitEdit(s: Source) {
    const r = resourceForSource(s);
    const field = r?.field || (s.kind === "rss" ? "url" : undefined);
    setEditError("");
    try {
      const config = { ...s.config };
      if (field) {
        const normalized = normalizeFieldValue(field, editValue);
        (config as Record<string, unknown>)[field] = normalized;
      }
      const nextName =
        editName.trim() ||
        (field && typeof (config as Record<string, unknown>)[field] === "string"
          ? defaultNameForValue(
              r || ({ ...({} as Resource), id: s.resourceId || s.kind, name: s.name, field } as Resource),
              String((config as Record<string, unknown>)[field]),
              s.name,
            )
          : s.name);
      const ok = await save({ ...s, name: nextName, config });
      if (ok) setEditingId(null);
    } catch (err) {
      setEditError((err as Error).message);
    }
  }

  function openCatalog(r: Resource) {
    setCatalogOpen(r.id);
    setCatalogError("");
    const presetValue = r.preset && r.field ? fieldValue(r.preset, r.field) : "";
    setCatalogValue(presetValue);
    setCatalogName(r.preset?.name || r.name);
  }

  async function submitCatalog(r: Resource) {
    if (!r.preset) return;
    setCatalogError("");
    try {
      const config = { ...r.preset.config };
      if (r.field) {
        const normalized = normalizeFieldValue(r.field, catalogValue);
        (config as Record<string, unknown>)[r.field] = normalized;
      }
      const name =
        catalogName.trim() ||
        (r.field ? defaultNameForValue(r, catalogValue, r.name) : r.preset.name);
      const ok = await save({
        ...r.preset,
        id: `${r.id}-${crypto.randomUUID().slice(0, 8)}`,
        resourceId: r.id,
        name,
        config,
        enabled: true,
        lastAttempt: null,
        lastSuccess: null,
        error: null,
      });
      if (ok) {
        setCatalogOpen(null);
        setCatalogValue("");
      }
    } catch (err) {
      setCatalogError((err as Error).message);
    }
  }

  return (
    <main className="page v3-subpage sources-page">
      <div className="sources-page-inner">
        <div className="v3-subpage-head">
          <div>
            <p className="v3-subpage-kicker">Library inputs</p>
            <h1 className="v3-subpage-title">Sources</h1>
            <p className="v3-subpage-lead">
              Add feeds, manage what syncs, and keep source health visible.
            </p>
          </div>
        </div>

        <div className="v3-toolbar src-toolbar">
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
              <span className="v3-detected" id="detected-badge">
                {detectedPreview.name}
              </span>
            )}
            <button
              type="button"
              className="v3-chip-btn primary"
              id="add-btn"
              onClick={() => void handleSmartAdd()}
              disabled={!smartInput.trim() || !!busy}
            >
              Add
            </button>
          </div>
          <div className="v3-toolbar-actions">
            <button
              className="v3-chip-btn"
              type="button"
              id="import-opml"
              onClick={() => fileInputRef.current?.click()}
            >
              Import OPML
            </button>
            <button
              className="v3-chip-btn"
              type="button"
              id="export-opml"
              onClick={handleExportOpml}
            >
              Export OPML
            </button>
            <button
              className="v3-chip-btn"
              type="button"
              id="refresh-all"
              onClick={onRefresh}
              disabled={syncing}
            >
              {syncing ? "Refreshing…" : "Refresh all"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".opml,.xml,text/xml"
              style={{ display: "none" }}
              onChange={(e) => void handleImportOpmlFile(e)}
            />
          </div>
          <p className="v3-hint" id="detect-hint">
            {detectedPreview
              ? `Detected: ${detectedPreview.name}. Ready to add.`
              : "Paste a feed URL, subreddit, GitHub repo, Medium/Substack handle, or arXiv category."}
          </p>
          {smartError && (
            <p className="error-message" role="alert">
              {smartError}
            </p>
          )}
          {opmlNotice && (
            <p className="src-notice" role="status">
              {opmlNotice}
            </p>
          )}
        </div>

        {attentionCount > 0 && (
          <div className="v3-status-line warn" role="status" aria-live="polite">
            <span className="v3-tag warn">{attentionCount} need attention</span>
            <span className="src-attention-list">
              {needsAttention.map((s) => {
                const msg =
                  s.error?.includes("CORS") || s.error?.includes("Failed to fetch")
                    ? `${s.name} (blocked by browser/source access — Local browser mode: use npm run dev or npm run dev:server for proxy)`
                    : s.error?.toLowerCase().includes("verification") ||
                        s.error?.toLowerCase().includes("challenge")
                      ? `${s.name} (verification challenge — cached items remain available)`
                      : s.error?.toLowerCase().includes("token") ||
                          s.error?.toLowerCase().includes("api")
                        ? `${s.name} (requires server configuration/token)`
                        : `${s.name} (${s.error})`;
                return <span key={s.id} className="src-attention-item">{msg}</span>;
              })}
            </span>
            {hasCorsLikeError && (
              <span className="v3-tag info src-attention-hint">
                Local browser mode — use npm run dev or npm run dev:server for proxy
              </span>
            )}
          </div>
        )}

        <div className="v3-tabs-row" role="tablist" aria-label="Source sections">
          {(
            [
              ["active", `Active Feeds (${activeFeeds.length})`],
              ["catalog", `Catalog (${catalogResources.length})`],
              [
                "discovery",
                `Discovery Directories (${discoveryDirectories.filter((d) => d.status === "feed").length}/${discoveryDirectories.length})`,
              ],
              ["github", "GitHub Stars"],
              ["opml", "OPML"],
            ] as [Tab, string][]
          ).map(([tab, label]) => (
            <button
              key={tab}
              className={`v3-tab-btn ${activeTab === tab ? "active" : ""}`}
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>

        <section
          className={`v3-panel ${activeTab !== "active" ? "hidden" : ""}`}
          role="tabpanel"
          aria-label="Active Feeds"
        >
          {activeFeeds.length === 0 ? (
            <div className="v3-empty">
              <p>No feeds yet.</p>
              <p className="v3-empty-hint">
                Use Smart Add above or browse the Catalog to add your first source.
              </p>
            </div>
          ) : (
            <div className="src-table-wrap">
              <table className="v3-table src-table" role="grid">
                <thead>
                  <tr>
                    <th scope="col" aria-label="Status"></th>
                    <th scope="col">Name</th>
                    <th scope="col">Type / Config</th>
                    <th scope="col">Last Sync</th>
                    <th scope="col">Collecting</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeFeeds.map((s) => {
                    const resource = resourceForSource(s);
                    const badgeKey = s.resourceId === "neurips" ? "neurips" : s.kind;
                    const isError = !!s.error;
                    const editing = editingId === s.id;
                    const field = resource?.field || (s.kind === "rss" ? "url" : undefined);
                    return (
                      <tr key={s.id} className={!s.enabled ? "src-row-paused" : ""}>
                        <td>
                          <span
                            className={`v3-dot ${isError ? "warn" : s.enabled ? "ok" : ""}`}
                            aria-hidden="true"
                          />
                        </td>
                        <td className="v3-feed-name">
                          <span className={`v3-badge ${BADGE_CLASS[badgeKey] || "rss"}`}>
                            {BADGE_LABEL[badgeKey] || "📡"}
                          </span>
                          <span className="src-name-text">{s.name}</span>
                          {!s.enabled && <span className="src-paused-pill">Paused</span>}
                        </td>
                        <td className="src-config">
                          <span className="src-config-type">{resource?.name || s.kind}</span>
                          {sourceTarget(s) && (
                            <span className="src-config-target"> / {sourceTarget(s)}</span>
                          )}
                          {editing && (
                            <form
                              className="src-edit-form"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void submitEdit(s);
                              }}
                            >
                              <label className="src-edit-label">
                                <span>Name</span>
                                <input
                                  className="src-edit-input"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  disabled={busy === s.id}
                                />
                              </label>
                              {field && (
                                <label className="src-edit-label">
                                  <span>{fieldLabel(field)}</span>
                                  <input
                                    className="src-edit-input"
                                    value={editValue}
                                    onChange={(e) => setEditValue(e.target.value)}
                                    disabled={busy === s.id}
                                    required={field !== "categories"}
                                  />
                                </label>
                              )}
                              {editError && (
                                <p className="error-message" role="alert">
                                  {editError}
                                </p>
                              )}
                              <div className="src-edit-actions">
                                <button
                                  type="submit"
                                  className="v3-chip-btn primary"
                                  disabled={busy === s.id}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="v3-chip-btn"
                                  onClick={() => setEditingId(null)}
                                  disabled={busy === s.id}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          )}
                        </td>
                        <td>
                          {s.lastSuccess ? ago(s.lastSuccess) : "Never"}
                          {s.error && <span className="v3-sync-error"> (error)</span>}
                        </td>
                        <td>
                          <button
                            className={`v3-switch ${s.enabled ? "on" : ""}`}
                            type="button"
                            role="switch"
                            aria-label={s.enabled ? `Pause ${s.name}` : `Enable ${s.name}`}
                            aria-checked={s.enabled}
                            disabled={!!busy}
                            onClick={() => void save({ ...s, enabled: !s.enabled })}
                          >
                            <span />
                          </button>
                        </td>
                        <td>
                          <div
                            className="v3-dropdown-wrapper"
                            ref={openMenuId === s.id ? menuRef : null}
                          >
                            <button
                              className="v3-menu-btn"
                              type="button"
                              aria-label={`More actions for ${s.name}`}
                              aria-expanded={openMenuId === s.id}
                              aria-haspopup="menu"
                              onClick={() =>
                                setOpenMenuId((id) => (id === s.id ? null : s.id))
                              }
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
                            <div
                              className={`v3-dropdown ${openMenuId === s.id ? "show" : ""}`}
                              role="menu"
                            >
                              <button
                                role="menuitem"
                                type="button"
                                onClick={() => startEdit(s)}
                              >
                                Edit
                              </button>
                              <button
                                role="menuitem"
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onRefresh();
                                }}
                              >
                                Refresh
                              </button>
                              {s.error && (
                                <>
                                  <hr />
                                  <button
                                    role="menuitem"
                                    type="button"
                                    className="danger"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      void save({ ...s, enabled: true, error: null });
                                      onRefresh();
                                    }}
                                  >
                                    Retry
                                  </button>
                                </>
                              )}
                              <hr />
                              <button
                                role="menuitem"
                                type="button"
                                className="danger"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  void removeSource(s.id);
                                }}
                              >
                                Remove
                              </button>
                            </div>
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

        <section
          className={`v3-panel ${activeTab !== "catalog" ? "hidden" : ""}`}
          role="tabpanel"
          aria-label="Catalog"
        >
          <div className="src-catalog-toolbar">
            <label className="src-search-label" htmlFor="catalog-search">
              Filter catalog
            </label>
            <input
              id="catalog-search"
              className="v3-smart-input src-search-input"
              placeholder="Search catalog sources…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="v3-grid">
            {catalogResources.map((r) => {
              const badgeKey = r.id === "neurips" ? "neurips" : r.kind || "rss";
              const isConfigurable = !!r.field;
              const isOpen = catalogOpen === r.id;
              return (
                <article key={r.id} className="v3-grid-item" data-source={r.id}>
                  <div className="v3-grid-head">
                    <h3 className="v3-grid-title">
                      <span className={`v3-badge ${BADGE_CLASS[badgeKey] || "rss"}`}>
                        {BADGE_LABEL[badgeKey] || "📡"}
                      </span>{" "}
                      {r.name}
                    </h3>
                    <span className={`v3-grid-status ${r.preset ? "ready" : "unavail"}`}>
                      {r.preset ? "Ready" : r.unavailable || "Unavailable"}
                    </span>
                  </div>
                  <p className="v3-grid-desc">{r.description}</p>
                  {r.caveat && <p className="v3-grid-caveat">{r.caveat}</p>}
                  {r.connectionLabel && <p className="v3-grid-connection">{r.connectionLabel}</p>}
                  {r.unavailable && <p className="v3-grid-unavailable">{r.unavailable}</p>}
                  {isOpen && r.preset && (
                    <form
                      className="src-catalog-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitCatalog(r);
                      }}
                    >
                      {isConfigurable && (
                        <label className="src-edit-label">
                          <span>{fieldLabel(r.field)}</span>
                          <input
                            className="src-edit-input"
                            value={catalogValue}
                            onChange={(e) => {
                              const next = e.target.value;
                              setCatalogValue(next);
                              setCatalogName((prev) => {
                                const prevAuto =
                                  !prev.trim() ||
                                  prev === r.preset?.name ||
                                  prev === r.name ||
                                  prev === defaultNameForValue(r, catalogValue, r.name);
                                return prevAuto ? defaultNameForValue(r, next, r.preset?.name || r.name) : prev;
                              });
                            }}
                            placeholder={r.placeholder}
                            disabled={!!busy}
                          />
                        </label>
                      )}
                      <label className="src-edit-label">
                        <span>Feed name</span>
                        <input
                          className="src-edit-input"
                          value={catalogName}
                          onChange={(e) => setCatalogName(e.target.value)}
                          disabled={!!busy}
                        />
                      </label>
                      {catalogError && (
                        <p className="error-message" role="alert">
                          {catalogError}
                        </p>
                      )}
                      <div className="src-edit-actions">
                        <button type="submit" className="v3-chip-btn primary" disabled={!!busy}>
                          Add
                        </button>
                        <button
                          type="button"
                          className="v3-chip-btn"
                          onClick={() => setCatalogOpen(null)}
                          disabled={!!busy}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                  {!isOpen && (
                    <button
                      className="v3-grid-add"
                      type="button"
                      disabled={!r.preset || !!busy}
                      onClick={() => {
                        if (!r.preset) return;
                        if (isConfigurable) openCatalog(r);
                        else void save({ ...r.preset, id: `${r.id}-${crypto.randomUUID().slice(0, 8)}` });
                      }}
                    >
                      {r.preset ? "Add feed" : "Unavailable"}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>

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
                  <span className={`v3-grid-status ${dir.status === "feed" ? "ready" : "unavail"}`}>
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
                      config: { url: dir.feedUrl! },
                      enabled: true,
                      lastAttempt: null,
                      lastSuccess: null,
                      error: null,
                    })
                  }
                >
                  {dir.status === "feed" ? "Add feed" : "Unavailable"}
                </button>
              </article>
            ))}
          </div>
        </section>

        <section
          className={`v3-panel ${activeTab !== "github" ? "hidden" : ""}`}
          role="tabpanel"
          aria-label="GitHub Stars Explorer"
        >
          <OpenSource sources={sources} onSave={onSave} embedded />
        </section>

        <section
          className={`v3-panel ${activeTab !== "opml" ? "hidden" : ""}`}
          role="tabpanel"
          aria-label="OPML Import/Export"
        >
          <div className="v3-opml-section">
            <h3>Export your feeds</h3>
            <p className="v3-opml-desc">
              Download an OPML file with all your RSS/Atom feed subscriptions. Compatible with most feed readers.
            </p>
            <button
              className="v3-chip-btn primary"
              onClick={handleExportOpml}
              disabled={!sources.length || syncing}
            >
              <Download size={13} /> Export OPML (
              {sources.filter((s) => ["rss", "medium", "substack", "arxiv", "github", "lobsters", "hn"].includes(s.kind)).length} feeds)
            </button>

            <hr style={{ margin: "24px 0", borderColor: "var(--border-subtle)" }} />

            <h3>Import feeds from OPML</h3>
            <p className="v3-opml-desc">
              Upload an OPML file to add multiple feeds at once. Duplicate feeds are skipped.
            </p>
            <button className="v3-chip-btn" type="button" onClick={() => fileInputRef.current?.click()}>
              <Upload size={13} /> Choose OPML file
            </button>
            {opmlNotice && <p className="v3-opml-notice" role="status">{opmlNotice}</p>}
            {smartError && <p className="error-message" role="alert">{smartError}</p>}
          </div>
        </section>

        <p className="footnote">
          Pause a feed with its switch. Previously collected items stay in your library. Your source choices are saved on this computer.
        </p>
      </div>
    </main>
  );
}
