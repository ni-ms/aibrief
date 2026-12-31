import { preferences } from "./lib/preferences";
import { browserStorage } from "./lib/api";
import { initialTheme } from "./lib/appearance";
import { readOnboarding, type OnboardingRecord } from "../shared/onboarding.ts";
import type { Profile } from "../shared/types.ts";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  ChevronDown,
  Cpu,
  Layers,
  MessageSquarePlus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Settings2,
  LoaderCircle,
  Sun,
  X,
} from "lucide-react";
import type { Story } from "../shared/types.ts";
import { paginate, pageSize } from "../shared/pagination.ts";
import {
  applyContentFilter,
  contentFilterFor,
  destinationFromLegacy,
  destinationTitle,
  storiesForDestination,
  supportsContentFilter,
  withContentFilter,
  type ContentFilter,
  type FeedDestination,
} from "./lib/destination";
import { SearchAndFollow } from "./components/SearchAndFollow";
import { FollowedTopics } from "./components/FollowedTopics";
import { Pagination } from "./components/Pagination";
import { selectBriefing, categorizeBriefing } from "../shared/briefing.ts";
import { hybridSearchStories } from "../shared/semantic.ts";
import {
  generateBriefingHtml,
  generateBriefingMarkdown,
} from "../shared/export-briefing.ts";
import { useFeed } from "./hooks/useFeed";
import { useLocalAI } from "./hooks/useLocalAI";
import { StoryList } from "./components/StoryList";
import { StoryReader } from "./components/StoryReader";
import { useShortcuts } from "./hooks/useShortcuts";
import "./styles.css";
import "./intuitive.css";
import "./workspace.css";

const DataSettings = lazy(() =>
  import("./components/DataSettings").then((m) => ({
    default: m.DataSettings,
  })),
);
const Onboarding = lazy(() =>
  import("./components/Onboarding").then((m) => ({ default: m.Onboarding })),
);
const Settings = lazy(() =>
  import("./components/Settings").then((m) => ({ default: m.Settings })),
);
const ResourceLibrary = lazy(() =>
  import("./components/ResourceLibrary").then((m) => ({
    default: m.ResourceLibrary,
  })),
);
const Interests = lazy(() =>
  import("./components/Interests").then((m) => ({ default: m.Interests })),
);
const ModelSettings = lazy(() =>
  import("./components/ModelSettings").then((m) => ({
    default: m.ModelSettings,
  })),
);
const CommandPalette = lazy(() =>
  import("./components/CommandPalette").then((m) => ({
    default: m.CommandPalette,
  })),
);
const ShortcutsHelp = lazy(() =>
  import("./components/ShortcutsHelp").then((m) => ({
    default: m.ShortcutsHelp,
  })),
);
const FeedbackModal = lazy(() =>
  import("./components/FeedbackModal").then((m) => ({
    default: m.FeedbackModal,
  })),
);
const FeatureBriefs = lazy(() =>
  import("./components/FeatureBriefs").then((m) => ({
    default: m.FeatureBriefs,
  })),
);
const EMPTY_STORIES: Story[] = [];

/** Page composition only. Collection/personal state and model lifecycle live in hooks. */
export default function App() {
  const feed = useFeed();
  const [storageError, setStorageError] = useState("");
  useEffect(() => {
    const onError = (event: Event) =>
      setStorageError((event as CustomEvent<string>).detail);
    window.addEventListener("fieldnotes:storage-error", onError);
    return () =>
      window.removeEventListener("fieldnotes:storage-error", onError);
  }, []);

  const [theme, setTheme] = useState<"light" | "dark">(() =>
    initialTheme(preferences.get("theme")),
  );
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#12141a" : "#f6f5f0");
    if (preferences.get("theme") !== theme) {
      preferences.set("theme", theme);
    }
  }, [theme]);

  const toggleTheme = () =>
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(
    () => !readOnboarding(preferences.get("onboarding")),
  );
  const [replayingOnboarding, setReplayingOnboarding] = useState(false);

  const [page, setPage] = useState("read");
  const [resourcesCategory, setResourcesCategory] = useState("All");
  const [destination, setDestination] = useState<FeedDestination>({
    kind: "latest",
    contentFilter: "all",
  });
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLSpanElement>(null);
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    if (!query.trim()) {
      setSearchQuery("");
      return;
    }
    const timer = setTimeout(() => setSearchQuery(query), 180);
    return () => clearTimeout(timer);
  }, [query]);
  const [searchMode, setSearchMode] = useState<"library" | "discover">(
    "library",
  );
  const [searchType, setSearchType] = useState<
    "hybrid" | "keyword" | "semantic"
  >(() => {
    const saved = preferences.get("search-mode-type");
    return saved === "keyword" || saved === "semantic" ? saved : "hybrid";
  });
  function changeSearchType(next: "hybrid" | "keyword" | "semantic") {
    setSearchType(next);
    preferences.set("search-mode-type", next);
  }

  const activeTopic =
    destination.kind === "topic"
      ? feed.data?.followedTopics.find((t) => t.id === destination.topicId)
      : undefined;
  const activeSource =
    destination.kind === "source"
      ? feed.data?.sources.find((s) => s.id === destination.sourceId)
      : undefined;
  const contentFilter = contentFilterFor(destination);
  const showContentPills = supportsContentFilter(destination);
  const [pageNumber, setPageNumber] = useState(1);
  const [perPage, setPerPage] = useState(() =>
    pageSize(preferences.get("page-size")),
  );
  const [paperOrder, setPaperOrder] = useState<number[] | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<"newest" | "relevance">("newest");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => preferences.get("sidebar-collapsed") === "true",
  );
  useEffect(() => {
    if (preferences.get("sidebar-collapsed") !== String(sidebarCollapsed)) {
      preferences.set("sidebar-collapsed", String(sidebarCollapsed));
    }
  }, [sidebarCollapsed]);

  const all = feed.data?.stories || EMPTY_STORIES;
  const storiesByGroup = useMemo(
    () => new Map(all.map((s) => [s.groupId, s])),
    [all],
  );
  const briefing = useMemo(
    () => selectBriefing(all, feed.since),
    [all, feed.since],
  );
  const categorizedBriefing = useMemo(
    () => categorizeBriefing(briefing),
    [briefing],
  );

  const unreadBriefingCount = briefing.filter((s) => !s.read).length;
  const unreadPapersCount = all.filter(
    (s) => s.kind === "research" && !s.read && !s.dismissed,
  ).length;
  const unreadToolsCount = all.filter(
    (s) => s.kind === "tools" && !s.read && !s.dismissed,
  ).length;
  const unreadNewsCount = all.filter(
    (s) => s.kind === "news" && !s.read && !s.dismissed,
  ).length;
  const savedCount = all.filter((s) => s.saved && !s.dismissed).length;
  const dismissedCount = all.filter((s) => s.dismissed).length;

  const candidates = useMemo(
    () =>
      storiesForDestination(all, destination, {
        briefing,
        sources: feed.data?.sources,
        paperOrder,
        storiesByGroup,
        sortBy,
      }),
    [all, destination, feed.data?.sources, paperOrder, storiesByGroup, briefing, sortBy],
  );

  const filtered = useMemo(() => {
    const byContentKind = applyContentFilter(candidates, destination);
    if (searchMode === "discover" || !searchQuery.trim()) {
      return byContentKind;
    }
    return hybridSearchStories(byContentKind, searchQuery, searchType).map(
      (m) => m.story,
    );
  }, [candidates, destination, searchMode, searchQuery, searchType]);

  const pagination = paginate(filtered, pageNumber, perPage);
  const shown = pagination.items;
  const selected =
    shown.find((s) => s.groupId === selection) || shown[0] || null;

  useEffect(() => {
    const pane = document.querySelector<HTMLElement>(".workspace-reader-pane");
    if (pane) pane.scrollTop = 0;
  }, [selected?.groupId]);

  useEffect(() => {
    if (selection === null || !window.matchMedia("(max-width: 900px)").matches)
      return;
    const reader = document.querySelector<HTMLElement>(".reader");
    reader
      ?.querySelector<HTMLButtonElement>(".reader-back")
      ?.focus({ preventScroll: true });
    reader?.scrollIntoView({ block: "start" });
  }, [selection]);

  const ai = useLocalAI(
    feed.data?.profile,
    !onboardingOpen && page === "read" && searchMode === "library"
      ? selected
      : null,
  );
  const enabledSources = feed.data?.sources.filter((s) => s.enabled) || [];
  const syncingSourceIds = new Set(feed.data?.syncingSourceIds || []);

  const viewName = destinationTitle(destination, {
    topicName: activeTopic?.name,
    sourceName: activeSource?.name,
  });

  function goTo(next: FeedDestination) {
    setDestination(next);
    setSortBy(next.kind === "papers" ? "relevance" : "newest");
    setSearchMode("library");
    setQuery("");
    setPageNumber(1);
    setPaperOrder(null);
    setSelection(null);
    setExportOpen(false);
  }

  /** Legacy `(view, filter)` entry point (CommandPalette, onboarding). */
  function chooseMode(value: string, legacyFilter = "all") {
    goTo(destinationFromLegacy(value, legacyFilter));
  }

  function openTopic(id: string) {
    goTo({ kind: "topic", topicId: id, contentFilter: "all" });
  }

  function openSource(sourceId: string) {
    if (destination.kind === "source" && destination.sourceId === sourceId) {
      goTo({ kind: "latest", contentFilter: "all" });
      return;
    }
    goTo({ kind: "source", sourceId, contentFilter: "all" });
  }

  function changeContentFilter(next: ContentFilter) {
    setDestination((prev) => withContentFilter(prev, next));
    setPageNumber(1);
    setPaperOrder(null);
    setSelection(null);
  }

  function exportTarget(): Story[] {
    return destination.kind === "briefing"
      ? briefing
      : filtered.slice(0, 30);
  }

  // Close the Export menu on outside click / Escape.
  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!exportRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [exportOpen]);

  function exportStoriesAsHtml(targetStories: Story[], title: string) {
    const html = generateBriefingHtml(targetStories, { title });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fieldnotes-briefing-${new Date().toISOString().slice(0, 10)}.html`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function openStoriesAsWebpage(targetStories: Story[], title: string) {
    const html = generateBriefingHtml(targetStories, { title });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
  }

  function exportStoriesAsMarkdown(targetStories: Story[], title: string) {
    const md = generateBriefingMarkdown(targetStories, { title });
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fieldnotes-briefing-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // Keyboard navigation & triage shortcuts
  useShortcuts({
    currentStory: !onboardingOpen && page === "read" ? selected : null,
    isModalOpen:
      commandPaletteOpen ||
      shortcutsHelpOpen ||
      feedbackModalOpen ||
      onboardingOpen ||
      page !== "read",
    onNext: () => {
      if (!shown.length) return;
      const currentIndex = shown.findIndex(
        (s) => s.groupId === selected?.groupId,
      );
      const nextIndex = (currentIndex + 1) % shown.length;
      setSelection(shown[nextIndex].groupId);
    },
    onPrev: () => {
      if (!shown.length) return;
      const currentIndex = shown.findIndex(
        (s) => s.groupId === selected?.groupId,
      );
      const prevIndex = currentIndex <= 0 ? shown.length - 1 : currentIndex - 1;
      setSelection(shown[prevIndex].groupId);
    },
    onToggleSave: (story) => void feed.act(story, { saved: !story.saved }),
    onToggleRead: (story) => void feed.act(story, { read: !story.read }),
    onDismiss: (story) => {
      const currentIndex = shown.findIndex((s) => s.groupId === story.groupId);
      void feed.act(story, { dismissed: !story.dismissed });
      if (currentIndex + 1 < shown.length) {
        setSelection(shown[currentIndex + 1].groupId);
      }
    },
    onOpenOriginal: (story) =>
      window.open(story.canonicalUrl, "_blank", "noreferrer"),
    onFocusSearch: () => {
      const el = document.getElementById(
        "feed-search-input",
      ) as HTMLInputElement | null;
      el?.focus();
    },
    onToggleCommandPalette: () => {
      if (!onboardingOpen) setCommandPaletteOpen((prev) => !prev);
    },
    onToggleSidebar: () => setSidebarCollapsed((prev) => !prev),
    onToggleHelp: () => setShortcutsHelpOpen((prev) => !prev),
  });

  function redoOnboarding() {
    if (ai.status === "working" || ai.status === "loading") ai.cancel();
    setReplayingOnboarding(true);
    setOnboardingOpen(true);
    setCommandPaletteOpen(false);
  }

  async function finishOnboarding(
    profile: Profile,
    record: OnboardingRecord,
    starterIds?: string[],
  ) {
    await feed.saveProfile(profile);
    if (!replayingOnboarding && starterIds && feed.data) {
      const STARTER_IDS = ["arxiv", "hf-papers", "hn", "github", "substack"];
      const chosenSet = new Set(starterIds);
      for (const id of STARTER_IDS) {
        const resource = feed.resources.find((r) => r.id === id);
        if (!resource?.preset) continue;
        const want = chosenSet.has(id);
        const existing = feed.data.sources.find(
          (s) =>
            s.id === resource.preset!.id || s.kind === resource.preset!.kind,
        );
        if (want && !existing) {
          await feed.saveSource({ ...resource.preset, enabled: true });
        } else if (existing && existing.enabled !== want) {
          await feed.saveSource({ ...existing, enabled: want });
        }
      }
    }
    await preferences.save("onboarding", JSON.stringify(record));
    feed.resetSince();
    chooseMode("focus");
    setPage("read");
    setOnboardingOpen(false);
    feed.setNotice("Your feed is personalized.");
  }

  async function skipOnboarding() {
    if (!replayingOnboarding) {
      await preferences.save(
        "onboarding",
        JSON.stringify({
          version: 1,
          topicIds: [],
          custom: "",
          prompt: feed.data!.profile.prompt,
          skipped: true,
        } satisfies OnboardingRecord),
      );
    }
    setOnboardingOpen(false);
  }

  if (onboardingOpen)
    return (
      <Suspense
        fallback={
          <main className="page" role="status">
            Opening personalization…
          </main>
        }
      >
        {feed.data ? (
          <Onboarding
            profile={feed.data.profile}
            replaying={replayingOnboarding}
            onComplete={finishOnboarding}
            onSkip={skipOnboarding}
          />
        ) : (
          <main className="page" role="status">
            <h1>Fieldnotes</h1>
            <p>{feed.error || "Opening your reading desk…"}</p>
            {feed.error && (
              <button className="button" onClick={() => void feed.load()}>
                Try again
              </button>
            )}
          </main>
        )}
      </Suspense>
    );

  return (
    <div className={`app ${page === "read" ? "app-desk" : ""}`}>
      <header className="app-header v3-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {page === "read" && (
            <button
              type="button"
              className="sidebar-collapse-btn"
              title={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar ([)`}
              aria-label={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar`}
              onClick={() => setSidebarCollapsed((prev) => !prev)}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen size={16} />
              ) : (
                <PanelLeftClose size={16} />
              )}
            </button>
          )}
          <a
            className="wordmark v3-brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setPage("read");
              chooseMode("all");
            }}
          >
            fieldnotes
            <span className="wordmark-square" />
          </a>
        </div>

        <nav className="v3-nav" aria-label="Main navigation">
          {[
            ["read", "Desk"],
            ["briefs", "Briefs"],
            ["resources", "Sources"],
            ["interests", "Interests"],
            ["settings", "Settings"],
          ].map(([id, label]) => (
            <button
              key={id}
              className={
                page === id ||
                (id === "settings" && (page === "data" || page === "model"))
                  ? "active"
                  : ""
              }
              aria-current={
                page === id ||
                (id === "settings" && (page === "data" || page === "model"))
                  ? "page"
                  : undefined
              }
              onClick={() => {
                if (id === "resources") setResourcesCategory("All");
                setPage(id);
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <button
          className="command-palette-trigger v3-chip-btn"
          title="Open Command Palette (⌘K)"
          aria-label="Open command palette"
          aria-keyshortcuts="Meta+k Control+k"
          onClick={() => setCommandPaletteOpen(true)}
        >
          <kbd>⌘K</kbd>
        </button>

        <div className="model-header-controls v3-topbar-right">
          <button
            className={`model-indicator v3-tag ${ai.status === "ready" ? "ready ok" : ""}`}
            title={
              ai.status === "loading"
                ? ai.message
                : "Load a model for AI summaries"
            }
            onClick={() =>
              ai.status === "loading" || ai.status === "working"
                ? ai.cancel()
                : ai.status === "ready"
                  ? setPage("model")
                  : void ai.enable()
            }
          >
            {ai.status === "loading" || ai.status === "working" ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Cpu size={15} />
            )}
            <span>
              {ai.status === "loading"
                ? `Loading ${Math.round(ai.progress * 100)}% · Cancel`
                : ai.status === "working"
                  ? "Summarizing · Cancel"
                  : ai.status === "ready"
                    ? "Model ready"
                    : ai.status === "error"
                      ? "Retry model"
                      : "Load model"}
            </span>
          </button>
          <button
            className="model-settings-trigger"
            aria-label="Model settings"
            title="Model settings"
            onClick={() => setPage("model")}
          >
            <Settings2 size={16} />
          </button>
        </div>
      </header>

      {feed.notice && (
        <div className="toast" role="status">
          {feed.notice}
          <button aria-label="Close notice" onClick={() => feed.setNotice("")}>
            <X size={14} />
          </button>
        </div>
      )}

      {storageError && (
        <div className="global-error" role="alert">
          Could not save your data: {storageError}
          <button onClick={() => location.reload()}>Reload</button>
        </div>
      )}

      {feed.error && (
        <div className="global-error" role="alert">
          {feed.error}
          <button onClick={() => void feed.load()}>Retry</button>
        </div>
      )}

      {ai.status === "error" && page !== "model" && (
        <div className="global-error" role="alert">
          {ai.message}
          <button onClick={() => setPage("model")}>Model options</button>
        </div>
      )}

      {/* Modals: Command Palette, Shortcuts Help & Feedback */}
      <Suspense fallback={null}>
        {commandPaletteOpen && (
          <CommandPalette
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            onSelectView={(v, f) => chooseMode(v, f || "all")}
            onSelectPage={(p) => {
              if (p === "open-source") {
                setResourcesCategory("GitHub Stars");
                setPage("resources");
              } else {
                if (p === "resources") setResourcesCategory("All");
                setPage(p);
              }
            }}
            onRefreshAll={() => void feed.refresh(true)}
            onRefreshSource={(sId) => void feed.refreshSource(sId)}
            onToggleTheme={toggleTheme}
            onSummarizeStory={(s) => void ai.summarize([s])}
            onOpenDiscover={(initialQ) => {
              setPage("read");
              setSearchMode("discover");
              if (initialQ) setQuery(initialQ);
            }}
            onQuickAddSource={(src) => feed.saveSource(src)}
            onExportBriefingHtml={() =>
              exportStoriesAsHtml(
                briefing.length ? briefing : filtered.slice(0, 20),
                "Today's Fieldnotes Briefing",
              )
            }
            onOpenFeedback={() => setFeedbackModalOpen(true)}
            onRedoOnboarding={redoOnboarding}
            currentStory={selected}
            sources={feed.data?.sources || []}
            isDark={theme === "dark"}
          />
        )}

        {shortcutsHelpOpen && (
          <ShortcutsHelp
            open={shortcutsHelpOpen}
            onClose={() => setShortcutsHelpOpen(false)}
          />
        )}

        {feedbackModalOpen && (
          <FeedbackModal
            open={feedbackModalOpen}
            onClose={() => setFeedbackModalOpen(false)}
          />
        )}
      </Suspense>

      <Suspense
        fallback={
          <div className="page" role="status">
            Opening your workspace…
          </div>
        }
      >
        {page === "briefs" ? (
          <FeatureBriefs />
        ) : page === "settings" ? (
          <Settings
            theme={theme}
            onTheme={setTheme}
            onOnboarding={redoOnboarding}
            onModel={() => setPage("model")}
            onData={browserStorage ? () => setPage("data") : undefined}
          />
        ) : page === "data" ? (
          <DataSettings />
        ) : page === "resources" ? (
          <ResourceLibrary
            resources={feed.resources}
            sources={feed.data?.sources || []}
            onSave={feed.saveSource}
            onRemove={feed.removeSource}
            onRefresh={() => void feed.refresh(true)}
            syncing={!!feed.data?.syncing}
            initialCategory={resourcesCategory}
          />
        ) : page === "interests" ? (
          feed.data && (
            <Interests
              profile={feed.data.profile}
              onSave={async (p) => {
                await feed.saveProfile(p);
                setPageNumber(1);
                setPaperOrder(null);
              }}
            >
              <FollowedTopics
                topics={feed.data.followedTopics}
                providers={feed.providers}
                onUpdate={feed.updateTopic}
                onRemove={feed.removeTopic}
              />
            </Interests>
          )
        ) : page === "model" ? (
          <ModelSettings ai={ai} />
        ) : (
          /* 3-Pane Workspace UI */
          <div
            className={`workspace-layout ${selection !== null ? "has-selection" : ""} ${searchMode === "discover" ? "is-discover" : ""}`}
          >
            {/* Left Sidebar (250px) */}
            <aside
              className={`workspace-sidebar v3-rail ${sidebarCollapsed ? "collapsed" : ""}`}
              aria-label="Workspace Sidebar"
            >
              <div className="sidebar-main">
                {/* Primary Views */}
                <div className="sidebar-section">
                  <div className="sidebar-section-title">Views</div>
                  <div className="sidebar-nav-list">
                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "briefing" && searchMode === "library" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "briefing" })}
                    >
                      <span className="sidebar-item-left">
                        <Sparkles size={15} />
                        <span>For you</span>
                      </span>
                      {unreadBriefingCount > 0 && (
                        <span className="sidebar-badge">
                          {unreadBriefingCount}
                        </span>
                      )}
                    </button>

                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "latest" && destination.contentFilter === "all" && searchMode === "library" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "latest", contentFilter: "all" })}
                    >
                      <span className="sidebar-item-left">
                        <BookOpen size={15} />
                        <span>Latest</span>
                      </span>
                      <span className="sidebar-badge">{all.length}</span>
                    </button>

                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "papers" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "papers" })}
                    >
                      <span className="sidebar-item-left">
                        <Layers size={15} />
                        <span>Papers</span>
                      </span>
                      {unreadPapersCount > 0 && (
                        <span className="sidebar-badge">
                          {unreadPapersCount}
                        </span>
                      )}
                    </button>

                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "tools" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "tools" })}
                    >
                      <span className="sidebar-item-left">
                        <Radio size={15} />
                        <span>Tools</span>
                      </span>
                      {unreadToolsCount > 0 && (
                        <span className="sidebar-badge">
                          {unreadToolsCount}
                        </span>
                      )}
                    </button>

                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "articles" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "articles" })}
                    >
                      <span className="sidebar-item-left">
                        <BookOpen size={15} />
                        <span>Articles</span>
                      </span>
                      {unreadNewsCount > 0 && (
                        <span className="sidebar-badge">{unreadNewsCount}</span>
                      )}
                    </button>

                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "saved" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "saved", contentFilter: "all" })}
                    >
                      <span className="sidebar-item-left">
                        <Bookmark size={15} />
                        <span>Saved</span>
                      </span>
                      {savedCount > 0 && (
                        <span className="sidebar-badge">{savedCount}</span>
                      )}
                    </button>

                    <button
                      className={`sidebar-nav-item v3-rail-item ${destination.kind === "dismissed" ? "active" : ""}`}
                      onClick={() => goTo({ kind: "dismissed" })}
                    >
                      <span className="sidebar-item-left">
                        <X size={15} />
                        <span>Dismissed</span>
                      </span>
                      {dismissedCount > 0 && (
                        <span className="sidebar-badge">{dismissedCount}</span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Followed Topics Section */}
                <div className="sidebar-section">
                  <div className="sidebar-section-title">
                    <span>Topics</span>
                    <button
                      title="Find and follow a new topic"
                      onClick={() => setSearchMode("discover")}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  <div className="sidebar-nav-list">
                    {!feed.data?.followedTopics.length && (
                      <span
                        className="desk-description"
                        style={{ fontSize: "11.5px", padding: "0 8px" }}
                      >
                        No topics followed yet.
                      </span>
                    )}
                    {feed.data?.followedTopics.map((topic) => (
                      <button
                        key={topic.id}
                        className={`sidebar-topic-row ${destination.kind === "topic" && destination.topicId === topic.id ? "active" : ""}`}
                        onClick={() => openTopic(topic.id)}
                      >
                        <span className="sidebar-item-left">
                          <span
                            className={`sidebar-topic-dot ${topic.paused ? "paused" : ""}`}
                          />
                          <span>{topic.name}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Connected Sources Section */}
                <div className="sidebar-section">
                  <div className="sidebar-section-title">
                    <span>Platforms</span>
                    <button
                      title="Add a new source"
                      onClick={() => setPage("resources")}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  <div className="sidebar-nav-list">
                    {!enabledSources.length && (
                      <span
                        className="desk-description"
                        style={{ fontSize: "11.5px", padding: "0 8px" }}
                      >
                        No sources enabled.
                      </span>
                    )}
                    {enabledSources.map((source) => {
                      const isSyncing = syncingSourceIds.has(source.id);
                      const isActiveSource =
                        destination.kind === "source" &&
                        destination.sourceId === source.id;
                      return (
                        <div
                          key={source.id}
                          className={`sidebar-source-row ${isActiveSource ? "active" : ""}`}
                        >
                          <button
                            type="button"
                            className="sidebar-source-select"
                            title={source.name}
                            aria-pressed={isActiveSource}
                            onClick={() => openSource(source.id)}
                          >
                            <span
                              className={`v3-dot connection-dot ${isSyncing ? "collecting accent" : source.error ? "warning warn" : source.lastSuccess ? "on ok" : ""}`}
                            />
                            <span className="sidebar-source-name">
                              {source.name}
                            </span>
                          </button>
                          <div className="sidebar-source-actions">
                            <button
                              className="source-refresh-btn"
                              title={`Refresh ${source.name}`}
                              onClick={() => void feed.refreshSource(source.id)}
                              disabled={isSyncing}
                            >
                              <RefreshCw
                                size={12}
                                className={isSyncing ? "spin" : ""}
                              />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sidebar Footer Controls */}
              <div className="sidebar-footer">
                <div className="sidebar-footer-row">
                  <button
                    className="theme-toggle-btn"
                    onClick={toggleTheme}
                    title="Theme — Light/Dark"
                  >
                    {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                    <span>{theme === "dark" ? "Light" : "Dark"}</span>
                  </button>

                  <button
                    className="theme-toggle-btn"
                    onClick={() => setShortcutsHelpOpen(true)}
                    title="Keyboard shortcuts (?)"
                    aria-label="Keyboard shortcuts"
                  >
                    <span aria-hidden="true" style={{ fontWeight: 700, fontSize: "13px" }}>?</span>
                    <span>Shortcuts</span>
                  </button>
                </div>
                <button
                  className="theme-toggle-btn"
                  style={{ width: "100%", justifyContent: "flex-start" }}
                  onClick={() => setFeedbackModalOpen(true)}
                  title="Suggest a new source, feature, or improvement"
                >
                  <MessageSquarePlus size={14} />
                  <span>Suggest</span>
                </button>
              </div>
            </aside>

            {/* Center Feed Pane */}
            <main
              className="workspace-center-feed v3-feed"
              aria-busy={query !== searchQuery && searchMode === "library"}
            >
              {/* Sync Progress Bar */}
              {feed.data?.syncing && (
                <div className="sync-progress-bar">
                  <div className="sync-progress-fill" />
                </div>
              )}

              {/* Top Toolbar */}
              <div className="feed-toolbar">
                <div className="feed-toolbar-top v3-search-row">
                  <div className="feed-search-wrapper">
                    <Search size={14} className="feed-search-icon" />
                    <input
                      id="feed-search-input"
                      className="feed-search-input"
                      type="text"
                      aria-label={`Search ${viewName}`}
                      placeholder={`Search ${viewName}…`}
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setSelection(null);
                        setPageNumber(1);
                      }}
                    />
                    {query ? (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setQuery("")}
                        style={{
                          position: "absolute",
                          right: "8px",
                          color: "var(--quiet)",
                          padding: "2px",
                        }}
                      >
                        <X size={13} />
                      </button>
                    ) : (
                      <kbd className="feed-search-kbd">/</kbd>
                    )}
                  </div>

                  <span
                    className="v3-seg search-mode-seg"
                    role="group"
                    aria-label="Search scope"
                  >
                    <button
                      type="button"
                      className={searchMode === "library" ? "active" : ""}
                      aria-pressed={searchMode === "library"}
                      onClick={() => {
                        setSearchMode("library");
                        setSelection(null);
                        setPageNumber(1);
                      }}
                    >
                      Library
                    </button>
                    <button
                      type="button"
                      className={searchMode === "discover" ? "active" : ""}
                      aria-pressed={searchMode === "discover"}
                      onClick={() => {
                        setSearchMode("discover");
                        setSelection(null);
                        setPageNumber(1);
                      }}
                    >
                      Live
                    </button>
                  </span>

                  <select
                    className="feed-sort-select"
                    value={searchType}
                    onChange={(e) =>
                      changeSearchType(
                        e.target.value as "hybrid" | "keyword" | "semantic",
                      )
                    }
                    aria-label="Search matching"
                    title="Choose how to match your search"
                  >
                    <option value="hybrid">Smart match</option>
                    <option value="semantic">By meaning</option>
                    <option value="keyword">Keywords</option>
                  </select>

                  <button
                    type="button"
                    className="button refresh-button v3-icon-btn"
                    title="Refresh all feeds"
                    aria-label="Refresh all feeds"
                    onClick={() => void feed.refresh(true)}
                    disabled={!!feed.data?.syncing}
                  >
                    <RefreshCw
                      size={14}
                      className={feed.data?.syncing ? "spin" : ""}
                    />
                  </button>
                </div>

                <nav
                  className="mobile-destinations v3-chips-mobile"
                  aria-label="Feed views"
                >
                  {(
                    [
                      [{ kind: "briefing" } as FeedDestination, "For you"],
                      [
                        { kind: "latest", contentFilter: "all" } as FeedDestination,
                        "Latest",
                      ],
                      [{ kind: "papers" } as FeedDestination, "Papers"],
                      [{ kind: "tools" } as FeedDestination, "Tools"],
                      [{ kind: "articles" } as FeedDestination, "Articles"],
                      [
                        { kind: "saved", contentFilter: "all" } as FeedDestination,
                        "Saved",
                      ],
                    ] as [FeedDestination, string][]
                  ).map(([dest, label]) => (
                    <button
                      key={label}
                      type="button"
                      role="tab"
                      aria-selected={destination.kind === dest.kind}
                      className={`v3-chip-mobile ${destination.kind === dest.kind ? "active" : ""}`}
                      onClick={() => goTo(dest)}
                    >
                      {label}
                    </button>
                  ))}
                  {enabledSources.map((source) => (
                    <button
                      key={source.id}
                      type="button"
                      role="tab"
                      aria-selected={
                        destination.kind === "source" &&
                        destination.sourceId === source.id
                      }
                      className={`v3-chip-mobile ${destination.kind === "source" && destination.sourceId === source.id ? "active" : ""}`}
                      onClick={() => openSource(source.id)}
                    >
                      {source.name}
                    </button>
                  ))}
                  {(feed.data?.followedTopics || []).map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      role="tab"
                      aria-selected={
                        destination.kind === "topic" &&
                        destination.topicId === topic.id
                      }
                      className={`v3-chip-mobile ${destination.kind === "topic" && destination.topicId === topic.id ? "active" : ""}`}
                      onClick={() => openTopic(topic.id)}
                    >
                      {topic.name}
                    </button>
                  ))}
                </nav>

                <div className="v3-stream-bar feed-stream-bar">
                  <h1 className="stream-bar-title" role="status">
                    {searchMode === "discover" ? "Find a topic" : viewName} ·{" "}
                    {query !== searchQuery
                      ? "Searching…"
                      : feed.data?.syncing
                        ? "Updating sources…"
                        : `${filtered.length.toLocaleString()} ${filtered.length === 1 ? "item" : "items"}`}
                  </h1>
                  {destination.kind === "source" && (
                    <button
                      type="button"
                      className="source-pill"
                      title="Clear source filter"
                      aria-label={`Source: ${activeSource?.name ?? destination.sourceId}. Clear filter`}
                      onClick={() =>
                        goTo({ kind: "latest", contentFilter: "all" })
                      }
                    >
                      Source: {activeSource?.name ?? destination.sourceId}{" "}
                      <X size={12} />
                    </button>
                  )}
                  <span className="stream-bar-actions">
                    <select
                      className="feed-sort-select v3-select"
                      value={sortBy}
                      onChange={(e) => {
                        setSortBy(e.target.value as "newest" | "relevance");
                        setPageNumber(1);
                        setSelection(null);
                        setPaperOrder(null);
                      }}
                      aria-label="Sort order"
                    >
                      <option value="newest">Newest first</option>
                      <option value="relevance">Most relevant</option>
                    </select>
                    <span className="export-wrap" ref={exportRef}>
                      <button
                        type="button"
                        className="v3-chip-btn export-btn"
                        aria-haspopup="menu"
                        aria-expanded={exportOpen}
                        disabled={!exportTarget().length}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExportOpen((prev) => !prev);
                        }}
                      >
                        Export <ChevronDown size={12} />
                      </button>
                      {exportOpen && (
                        <span className="export-menu open" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportOpen(false);
                              openStoriesAsWebpage(
                                exportTarget(),
                                `Fieldnotes · ${viewName}`,
                              );
                            }}
                          >
                            Open Webpage
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportOpen(false);
                              exportStoriesAsHtml(
                                exportTarget(),
                                `Fieldnotes · ${viewName}`,
                              );
                            }}
                          >
                            .HTML
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportOpen(false);
                              exportStoriesAsMarkdown(
                                exportTarget(),
                                `Fieldnotes · ${viewName}`,
                              );
                            }}
                          >
                            .MD
                          </button>
                        </span>
                      )}
                    </span>
                    {(ai.status === "ready" || ai.status === "working") && (
                      <button
                        type="button"
                        className="v3-chip-btn primary stream-summarize"
                        disabled={ai.status === "ready" && !exportTarget().length}
                        onClick={() =>
                          ai.status === "working"
                            ? ai.cancel()
                            : void ai.summarize(exportTarget())
                        }
                      >
                        {ai.status === "working"
                          ? "Summarizing · Cancel"
                          : `Summarize (${exportTarget().length})`}
                      </button>
                    )}
                  </span>
                </div>

                {showContentPills && searchMode === "library" && (
                  <div className="content-pills feed-content-pills">
                    {(
                      [
                        ["all", "All"],
                        ["research", "Papers"],
                        ["tools", "Tools"],
                        ["news", "Articles & Discussions"],
                      ] as [ContentFilter, string][]
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={`content-pill ${contentFilter === id ? "active" : ""}`}
                        aria-pressed={contentFilter === id}
                        onClick={() => changeContentFilter(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Upstream Topic Search / Discover Mode */}
              {searchMode === "discover" ? (
                <div style={{ padding: "16px" }}>
                  <SearchAndFollow
                    query={query}
                    onQuery={(value) => {
                      setQuery(value);
                      setSelection(null);
                      setPageNumber(1);
                    }}
                    mode={searchMode}
                    onMode={(value) => {
                      setSearchMode(value);
                      setSelection(null);
                      setPageNumber(1);
                    }}
                    providers={feed.providers}
                    onFollow={feed.followTopic}
                    onOpenTopic={openTopic}
                    scopeLabel={viewName}
                    stories={all}
                    sources={feed.data?.sources}
                    onSelectStory={(s) => {
                      setSearchMode("library");
                      setSelection(s.groupId);
                    }}
                    onOpenSources={() => setPage("resources")}
                  />
                </div>
              ) : null}

              {/* Feed List / Structured Briefing */}
              {searchMode === "library" && (
                <>
                  {!shown.length ? (
                    <div className="feed-empty" role="status">
                      {feed.data?.syncing || !feed.data ? (
                        <RefreshCw className="spin" size={25} />
                      ) : (
                        <BookOpen size={28} />
                      )}
                      <h2>
                        {!feed.data
                          ? "Loading your feed…"
                          : query.trim()
                            ? "No matches in this view"
                            : contentFilter !== "all"
                              ? "No items of this type yet"
                              : destination.kind === "saved"
                                ? "Nothing saved yet"
                                : destination.kind === "dismissed"
                                  ? "Nothing dismissed"
                                  : feed.data.syncing
                                    ? "Collecting your sources…"
                                    : activeTopic
                                      ? "No updates for this topic yet"
                                      : activeSource
                                        ? `No items from ${activeSource.name} yet`
                                        : destination.kind === "briefing"
                                          ? "You’re all caught up"
                                          : destination.kind === "papers"
                                            ? "No matching papers yet"
                                            : destination.kind === "tools"
                                              ? "No tools yet"
                                              : destination.kind === "articles"
                                                ? "No articles yet"
                                                : enabledSources.length
                                                  ? "No items yet"
                                                  : "Your feed is ready for sources"}
                      </h2>
                      {feed.data && (
                        <div className="empty-actions">
                          {query.trim() ? (
                            <>
                              <button
                                className="button"
                                onClick={() => setQuery("")}
                              >
                                Clear search
                              </button>
                              <button
                                className="button primary"
                                onClick={() => setSearchMode("discover")}
                              >
                                Search live platforms <ArrowRight size={14} />
                              </button>
                            </>
                          ) : showContentPills && contentFilter !== "all" ? (
                            <button
                              className="button"
                              onClick={() => changeContentFilter("all")}
                            >
                              Show all
                            </button>
                          ) : destination.kind !== "latest" ||
                            contentFilter !== "all" ? (
                            <button
                              className="button"
                              onClick={() =>
                                goTo({ kind: "latest", contentFilter: "all" })
                              }
                            >
                              Browse Latest <ArrowRight size={14} />
                            </button>
                          ) : enabledSources.length ? (
                            <button
                              className="button primary"
                              disabled={!!feed.data.syncing}
                              onClick={() => void feed.refresh(true)}
                            >
                              <RefreshCw
                                size={14}
                                className={feed.data.syncing ? "spin" : ""}
                              />{" "}
                              {feed.data.syncing
                                ? "Collecting updates…"
                                : "Refresh sources"}
                            </button>
                          ) : (
                            <button
                              className="button primary"
                              onClick={() => setPage("resources")}
                            >
                              <Plus size={14} /> Add a source
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : destination.kind === "briefing" && !query.trim() ? (
                    <div className="briefing-sections">
                      {/* Batch Summary Progress Strip */}
                      {(ai.status === "working" || ai.status === "loading") && (
                        <div className="v3-progress-strip" role="status" aria-live="polite">
                          {(() => {
                            const bp = ai.batchProgress;
                            if (bp && bp.total > 0) {
                              const pct = Math.round((bp.completed / bp.total) * 100);
                              const current = bp.currentTitle ? ` · ${bp.currentTitle}` : "";
                              return (
                                <>
                                  <span className="v3-progress-strip-label">
                                    Summarizing {bp.completed} / {bp.total}{current}
                                  </span>
                                  <div className="v3-progress-strip-bar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} role="progressbar">
                                    <div className="v3-progress-strip-fill" style={{ width: `${pct}%` }} />
                                  </div>
                                  <button
                                    type="button"
                                    className="v3-chip-btn v3-progress-strip-cancel"
                                    onClick={() => ai.cancel()}
                                    aria-label="Cancel summarization"
                                  >
                                    Cancel
                                  </button>
                                  <span className="v3-progress-strip-cached">
                                    {bp.total - bp.completed} remaining
                                  </span>
                                </>
                              );
                            }
                            // Fallback: use ai.message or briefing count
                            const total = briefing.length;
                            const msg = ai.message || `Summarizing ${total} items…`;
                            return (
                              <>
                                <span className="v3-progress-strip-label">{msg}</span>
                                <div className="v3-progress-strip-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ai.progress * 100)}>
                                  <div className="v3-progress-strip-fill" style={{ width: `${Math.round(ai.progress * 100)}%` }} />
                                </div>
                                <button
                                  type="button"
                                  className="v3-chip-btn v3-progress-strip-cancel"
                                  onClick={() => ai.cancel()}
                                  aria-label="Cancel summarization"
                                >
                                  Cancel
                                </button>
                              </>
                            );
                          })()}
                        </div>
                      )}
                      {/* Section 1: Key Research & Preprints */}
                      {categorizedBriefing.research.length > 0 && (
                        <div className="briefing-section">
                          <div className="briefing-category-header">
                            <span className="briefing-category-title">
                              Key Research & Preprints
                            </span>
                            <span className="briefing-category-count">
                              {categorizedBriefing.research.length}
                            </span>
                          </div>
                          <StoryList
                            stories={categorizedBriefing.research}
                            selected={selected?.groupId || null}
                            onSelect={(s) => setSelection(s.groupId)}
                            onAction={(s, patch) => void feed.act(s, patch)}
                            empty="No preprints in this briefing."
                          />
                        </div>
                      )}

                      {/* Section 2: Releases & Open-Source Tools */}
                      {categorizedBriefing.tools.length > 0 && (
                        <div className="briefing-section">
                          <div className="briefing-category-header">
                            <span className="briefing-category-title">
                              Releases & Open-Source Tools
                            </span>
                            <span className="briefing-category-count">
                              {categorizedBriefing.tools.length}
                            </span>
                          </div>
                          <StoryList
                            stories={categorizedBriefing.tools}
                            selected={selected?.groupId || null}
                            onSelect={(s) => setSelection(s.groupId)}
                            onAction={(s, patch) => void feed.act(s, patch)}
                            empty="No tool releases in this briefing."
                          />
                        </div>
                      )}

                      {/* Section 3: Articles & Community Discussions */}
                      {categorizedBriefing.news.length > 0 && (
                        <div className="briefing-section">
                          <div className="briefing-category-header">
                            <span className="briefing-category-title">
                              Articles & Discussions
                            </span>
                            <span className="briefing-category-count">
                              {categorizedBriefing.news.length}
                            </span>
                          </div>
                          <StoryList
                            stories={categorizedBriefing.news}
                            selected={selected?.groupId || null}
                            onSelect={(s) => setSelection(s.groupId)}
                            onAction={(s, patch) => void feed.act(s, patch)}
                            empty="No articles or discussions in this briefing."
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <StoryList
                        stories={shown}
                        offset={pagination.offset}
                        selected={selected?.groupId || null}
                        onSelect={(s) => setSelection(s.groupId)}
                        onAction={(s, patch) => void feed.act(s, patch)}
                        showSemanticBadge={
                          !!query.trim() && searchType !== "keyword"
                        }
                        empty={
                          feed.data
                            ? "No matching developments."
                            : "Loading sources…"
                        }
                      />
                      <Pagination
                        {...pagination}
                        onPage={(next) => {
                          if (destination.kind === "papers" && !paperOrder)
                            setPaperOrder(candidates.map((s) => s.groupId));
                          setPageNumber(next);
                          setSelection(null);
                        }}
                        onSize={(value) => {
                          setPerPage(pageSize(value));
                          preferences.set("page-size", String(value));
                          setPageNumber(1);
                          setPaperOrder(null);
                          setSelection(null);
                        }}
                      />
                    </>
                  )}
                </>
              )}
            </main>

            {/* Right Reader Pane (Sticky Split-View) */}
            <aside className="workspace-reader-pane v3-reader" aria-label="Story Reader">
              <StoryReader
                key={selected?.groupId ?? "empty"}
                story={selected}
                depth={ai.depth}
                onDepth={ai.setDepth}
                summary={ai.summary}
                articleText={ai.articleText}
                fetchingArticle={ai.fetchingArticle}
                articleError={ai.articleError}
                error={
                  ai.error || (ai.status === "error" ? ai.message : undefined)
                }
                modelStatus={ai.status}
                preferSummary={
                  ai.preferred &&
                  (ai.status === "ready" ||
                    ai.status === "working" ||
                    !!ai.summary)
                }
                onAction={(patch) =>
                  selected ? feed.act(selected, patch) : Promise.resolve(false)
                }
                onSummary={() => selected && void ai.summarize([selected])}
                onRegenerate={() =>
                  selected && void ai.summarize([selected], true)
                }
                onFetchArticle={() => selected && void ai.fetchArticle(selected)}
                onCancel={ai.cancel}
                onBack={() => {
                  const id = selected?.groupId;
                  setSelection(null);
                  requestAnimationFrame(() => {
                    document
                      .querySelector<HTMLButtonElement>(
                        `[data-story-id="${id}"]`,
                      )
                      ?.focus();
                  });
                }}
              />
            </aside>
          </div>
        )}
      </Suspense>

      <footer className="app-footer">
        <span>Stored privately on this computer</span>
        <span>Fieldnotes · Personal Research Workspace</span>
      </footer>
    </div>
  );
}
