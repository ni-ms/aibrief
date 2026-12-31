import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Code2,
  GitFork,
  Github,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
} from "lucide-react";
import type { Source } from "../../shared/types.ts";
import {
  githubProjectUrl,
  type GithubCollection,
  type GithubProject,
  type StarredProjects,
} from "../../shared/open-source.ts";
import { paginate } from "../../shared/pagination.ts";
import { api } from "../lib/api";
import { ago, date } from "../lib/format";
import "./open-source.css";

const number = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const timeAgo = (value: string) =>
  ago(value).replace("Just synced", "just now");

export function OpenSource({
  sources,
  onSave,
  embedded = false,
}: {
  sources: Source[];
  onSave: (source: Source) => Promise<void>;
  embedded?: boolean;
}) {
  const [collections, setCollections] = useState<GithubCollection[] | null>(
    null,
  );
  const [username, setUsername] = useState("");
  const [input, setInput] = useState("");
  const [projects, setProjects] = useState<GithubProject[]>([]);
  const [result, setResult] = useState<StarredProjects | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [following, setFollowing] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("");
  const [topic, setTopic] = useState("");
  const [sort, setSort] = useState("starred");
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  const [page, setPage] = useState(1);
  const request = useRef(0);
  const alive = useRef(true);

  async function loadCollections() {
    const next = await api<GithubCollection[]>("/open-source/collections");
    if (alive.current) setCollections(next);
    return next;
  }
  useEffect(() => {
    alive.current = true;
    void loadCollections()
      .then((next) => {
        if (alive.current) setUsername(next[0]?.username || "");
      })
      .catch((e) => {
        if (alive.current) setError(e.message);
      });
    return () => {
      alive.current = false;
      request.current++;
    };
  }, []);

  async function loadProjects(nextPage = 1, refresh = false) {
    const current = ++request.current;
    setLoading(true);
    setError("");
    try {
      const next = await api<StarredProjects>(
        `/open-source/stars/${encodeURIComponent(username)}?page=${nextPage}&refresh=${refresh}`,
      );
      if (!alive.current || current !== request.current) return;
      setProjects((previous) =>
        nextPage === 1
          ? next.projects
          : [
              ...new Map(
                [...previous, ...next.projects].map((p) => [
                  p.fullName.toLowerCase(),
                  p,
                ]),
              ).values(),
            ],
      );
      setResult(next);
    } catch (e) {
      if (alive.current && current === request.current)
        setError((e as Error).message);
    } finally {
      if (alive.current && current === request.current) setLoading(false);
    }
  }
  useEffect(() => {
    setProjects([]);
    setResult(null);
    setQuery("");
    setLanguage("");
    setTopic("");
    setPage(1);
    setError("");
    if (username) void loadProjects();
    else setLoading(false);
    return () => {
      request.current++;
    };
  }, [username]);

  async function addCollection(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    setEditing(true);
    setError("");
    try {
      const added = await api<{ username: string }>(
        "/open-source/collections",
        "POST",
        { username: input },
      );
      await loadCollections();
      if (alive.current) {
        setUsername(added.username);
        setInput("");
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setEditing(false);
    }
  }
  async function removeCollection(name: string) {
    setEditing(true);
    setError("");
    try {
      await api(`/open-source/collections/${name}`, "DELETE");
      const next = await loadCollections();
      if (alive.current && username === name)
        setUsername(next[0]?.username || "");
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setEditing(false);
    }
  }
  async function follow(project: GithubProject) {
    const previous = sources.find(
      (s) =>
        s.kind === "github" &&
        s.config.repo?.toLowerCase() === project.fullName.toLowerCase(),
    );
    setFollowing(project.fullName);
    setError("");
    try {
      await onSave({
        id: previous?.id || `github-${crypto.randomUUID().slice(0, 8)}`,
        kind: "github",
        resourceId: "github",
        name: `GitHub \u00B7 ${project.fullName}`.slice(0, 100),
        lastAttempt: null,
        lastSuccess: null,
        error: null,
        ...previous,
        config: { repo: project.fullName },
        enabled: !previous?.enabled,
      });
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setFollowing("");
    }
  }

  const followed = new Set(
    sources
      .filter((s) => s.kind === "github" && s.enabled)
      .map((s) => s.config.repo?.toLowerCase()),
  );
  const languages = [
    ...new Set(projects.map((p) => p.language).filter((l): l is string => !!l)),
  ].sort();
  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const project of projects)
      for (const tag of project.topics)
        counts.set(tag, (counts.get(tag) || 0) + 1);
    return [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 7)
      .map(([tag]) => tag);
  }, [projects]);
  const filtered = projects.filter(
    (p) =>
      (!query ||
        `${p.fullName} ${p.description} ${p.topics.join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase().trim())) &&
      (!language || p.language === language) &&
      (!topic || p.topics.includes(topic)) &&
      (!onlyFollowed || followed.has(p.fullName.toLowerCase())),
  );
  if (sort === "stars")
    filtered.sort(
      (a, b) => b.stars - a.stars || a.fullName.localeCompare(b.fullName),
    );
  if (sort === "updated")
    filtered.sort(
      (a, b) =>
        (b.pushedAt || "").localeCompare(a.pushedAt || "") ||
        a.fullName.localeCompare(b.fullName),
    );
  const pagination = paginate(filtered, page, 20);
  const collectionUrl = `https://github.com/${username}?tab=stars`;

  const Container = embedded ? "section" : "main";

  function renderCollections() {
    if (!collections) return null;
    return collections.map((collection) => (
      <button
        key={collection.username}
        className={`v3-collection-btn ${username === collection.username ? "active" : ""}`}
        type="button"
        data-collection={collection.username}
        onClick={() => setUsername(collection.username)}
      >
        {collection.username}
        <span className="url">github.com/{collection.username}?tab=stars</span>
      </button>
    ));
  }

  function renderRepoList() {
    return pagination.items.map((project, index) => (
      <ProjectCard
        key={project.id}
        project={project}
        index={pagination.offset + index}
        followed={followed.has(project.fullName.toLowerCase())}
        busy={!!following}
        onFollow={() => void follow(project)}
        onTopic={(t) => {
          setTopic(t);
          setPage(1);
        }}
      />
    ));
  }

  function renderEmptyState() {
    if (!projects.length && loading) {
      return (
        <div className="oss-empty">
          <Github size={26} />
          <h3>Opening the collection\u2026</h3>
          <p>Gathering projects and their details from GitHub.</p>
        </div>
      );
    }
    if (!loading && !filtered.length && !error) {
      return (
        <div className="oss-empty">
          <Search size={25} />
          <h3>
            {projects.length
              ? "No projects match yet."
              : "No public stars here yet."}
          </h3>
          <p>
            {projects.length
              ? "Try another search or clear your filters."
              : "Try another GitHub collection to find more projects."}
          </p>
          {projects.length > 0 && (
            <button
              className="v3-chip-btn"
              onClick={() => {
                setQuery("");
                setLanguage("");
                setTopic("");
                setOnlyFollowed(false);
                setPage(1);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      );
    }
    return null;
  }

  function renderPagination() {
    return (
      <div className="oss-pagination">
        <span>
          {pagination.total
            ? `${pagination.start}\u2013${pagination.end} of ${pagination.total}`
            : ""}
        </span>
        <div>
          <button
            className="v3-chip-btn"
            aria-label="Previous projects page"
            disabled={pagination.page <= 1}
            onClick={() => setPage(pagination.page - 1)}
          >
            Previous
          </button>
          <span>
            {pagination.page} / {pagination.pages}
          </span>
          <button
            className="v3-chip-btn"
            aria-label="Next projects page"
            disabled={pagination.page >= pagination.pages}
            onClick={() => setPage(pagination.page + 1)}
          >
            Next
          </button>
        </div>
      </div>
    );
  }

  function renderLoadMore() {
    if (!result?.nextPage) return null;
    return (
      <div className="oss-load-more">
        <button
          className="v3-chip-btn"
          disabled={loading}
          onClick={() => void loadProjects(result.nextPage!)}
        >
          <Plus size={14} />
          {loading ? "Loading projects\u2026" : "Explore more of this collection"}
        </button>
        <p>
          Search and filters cover the {projects.length} projects
          loaded so far.
        </p>
      </div>
    );
  }

  function renderAddUser() {
    return (
      <div className="v3-add-user">
        <input
          type="text"
          id="gh-user"
          placeholder="@username or profile URL"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button
          className="v3-chip-btn"
          type="button"
          id="load-collection"
          disabled={editing || !input.trim()}
          onClick={addCollection}
        >
          Load collection
        </button>
        <span style={{fontSize:"11px",color:"var(--muted)",whiteSpace:"nowrap"}}>
          Public stars only. No GitHub login. Nothing starred on your account.
        </span>
      </div>
    );
  }

  return (
    <Container
      id="github-stars-explorer"
      className={embedded ? "oss-embedded" : "page oss-page"}
    >
      <div className="v3-gh-header">
        <div className="v3-gh-collections">
          {renderCollections()}
        </div>
        <div className="v3-gh-tools">
          <label htmlFor="lang-filter">Language</label>
          <select
            id="lang-filter"
            className="v3-select-sm"
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All languages</option>
            {languages.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
          <label htmlFor="gh-search">Search</label>
          <input
            type="text"
            id="gh-search"
            className="v3-search-sm"
            placeholder="Search descriptions \u0026 topics\u2026"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
      {error && (
        <div className="oss-error" role="alert">
          <span>{error}</span>
          {username && (
            <button
              className="v3-chip-btn"
              disabled={loading}
              onClick={() =>
                void loadProjects(
                  result?.nextPage && projects.length ? result.nextPage : 1,
                )
              }
            >
              Retry
            </button>
          )}
          {!collections && (
            <button
              className="v3-chip-btn"
              onClick={() =>
                void loadCollections()
                  .then((next) => setUsername(next[0]?.username || ""))
                  .catch((e) => setError(e.message))
              }
            >
              Retry
            </button>
          )}
        </div>
      )}
      {result?.stale && (
        <p className="oss-error" role="status">
          Showing cached projects from {date(result.checkedAt)}.{" "}
          {result.error}
        </p>
      )}
      {username && (
        <div>
          <div className="v3-repo-list" id="repo-list">
            {renderRepoList()}
            {renderEmptyState()}
          </div>
          {renderPagination()}
          {renderLoadMore()}
          {renderAddUser()}
        </div>
      )}
    </Container>
  );
}

function ProjectCard({
  project: p,
  index,
  followed,
  busy,
  onFollow,
  onTopic,
}: {
  project: GithubProject;
  index: number;
  followed: boolean;
  busy: boolean;
  onFollow: () => void;
  onTopic: (topic: string) => void;
}) {
  const [owner, name] = p.fullName.split("/");
  return (
    <article className="v3-repo-row">
      <div className="v3-repo-info">
        <div className="v3-repo-name">
          <a href={githubProjectUrl(p)} target="_blank" rel="noreferrer">
            <span>{owner} / </span>
            {name}
            <ArrowUpRight size={14} />
          </a>
        </div>
        <div className="v3-repo-desc">{p.description || "No description provided by the project."}</div>
      </div>
      <span className="v3-repo-stars" title={`${p.stars.toLocaleString()} stars`}>
        <Star size={12} /> {number.format(p.stars)}
      </span>
      <span className="v3-repo-lang">{p.language || "\u2014"}</span>
      <button
        className={`v3-follow-btn ${followed ? "following" : ""}`}
        disabled={busy}
        onClick={onFollow}
        aria-pressed={followed}
        aria-label={`${followed ? "Stop following" : "Follow"} releases for ${p.fullName}`}
      >
        {followed ? "Following releases \u2713" : "+ Follow releases"}
      </button>
    </article>
  );
}