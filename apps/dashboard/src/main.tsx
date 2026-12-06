import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  Camera,
  CircleAlert,
  ClipboardList,
  Database,
  FileCheck2,
  FileText,
  GitCommitHorizontal,
  History,
  House,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import type { StoredRun } from "@shipwitness/core";
import { Button } from "./button";
import { filteredEmptyState } from "./filtered-empty-state";
import "@fontsource-variable/geist/wght.css";
import "./style.css";

const groups = [
  {
    title: "Verification",
    links: [
      { id: "overview", title: "Overview", icon: House },
      { id: "runs", title: "Verification runs", icon: ClipboardList },
      { id: "failed", title: "Failed checks", icon: CircleAlert },
      { id: "history", title: "History", icon: History },
    ],
  },
  {
    title: "Evidence",
    links: [
      { id: "evidence", title: "Check evidence", icon: FileText },
      { id: "screenshots", title: "Screenshots", icon: Camera },
      { id: "security", title: "Security findings", icon: ShieldCheck },
    ],
  },
  {
    title: "Workspace",
    links: [
      { id: "configuration", title: "Configuration", icon: FileCheck2 },
      { id: "settings", title: "Settings", icon: Settings },
    ],
  },
] as const;
const navigation = [...groups[0].links, ...groups[1].links, ...groups[2].links];
type Page = (typeof navigation)[number]["id"];
type Result = StoredRun["results"][number];
type Plan = {
  manager: string;
  frameworks: string[];
  mandatory: string[];
  configHash: string;
};
type FilteredEmptyStateProps = {
  filter: string;
  runId: string;
  startedAt: string;
};
const pageFromHash = () => {
  const page = location.hash.split("/")[0]?.slice(1);
  return navigation.find(({ id }) => id === page)?.id ?? "overview";
};
const time = (ms: number) =>
  ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
const date = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const unsuccessful = ({ status }: Result) =>
  ["failed", "error", "timeout"].includes(status);

function FilteredEmptyState(props: FilteredEmptyStateProps) {
  const empty = filteredEmptyState(props);
  return (
    <section className="filtered-empty" role="status" aria-live="polite">
      <h3>{empty.title}</h3>
      <p>{empty.message}</p>
      <dl>
        <dt>Selected run</dt>
        <dd>
          <code>{empty.selectedRun}</code>
        </dd>
        <dt>Filter</dt>
        <dd>{empty.filter}</dd>
      </dl>
    </section>
  );
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("Request failed");
  return response.json();
}

function Checks({ results, empty }: { results: Result[]; empty: ReactNode }) {
  if (!results.length) return empty;
  return (
    <div className="checks">
      <div className="check-labels" aria-hidden="true">
        <span>Check</span>
        <span>Result</span>
        <span>Elapsed</span>
      </div>
      {results.map((result) => (
        <details key={result.id}>
          <summary>
            <strong>{result.id}</strong>
            <span className={`badge ${result.status}`}>{result.status}</span>
            <small>{time(result.durationMs)}</small>
          </summary>
          <div className="check-body">
            <p>{result.message}</p>
            {result.toolVersion && <p>Tool version {result.toolVersion}</p>}
            {result.exitCode !== undefined && (
              <p>Exit code {result.exitCode}</p>
            )}
            {result.log && <pre>{result.log}</pre>}
          </div>
        </details>
      ))}
    </div>
  );
}

function Dashboard() {
  const [route, setRoute] = useState(location.hash);
  const [runs, setRuns] = useState<StoredRun[]>([]);
  const [details, setDetails] = useState<StoredRun>();
  const [plan, setPlan] = useState<Plan>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(() =>
    localStorage.getItem("shipwitness-theme") === "dark" ? "dark" : "light",
  );
  const page: Page = pageFromHash();
  const summary = runs.find(({ id }) => id === route.split("/")[1]) ?? runs[0];
  const selectedId = summary?.id;
  const active = details?.id === selectedId ? (details ?? summary) : summary;
  const results = active?.results ?? [];
  const passed = results.filter(({ status }) => status === "passed").length;
  const failed = results.filter(unsuccessful).length;
  const skipped = results.length - passed - failed;
  const header = navigation.find(({ id }) => id === page)?.title;
  const refresh = useCallback(async () => {
    setLoading(true);
    const [history, configuration] = await Promise.allSettled([
      get<StoredRun[]>("/api/runs"),
      get<Plan>("/api/configuration"),
    ]);
    if (history.status === "fulfilled") setRuns(history.value);
    if (configuration.status === "fulfilled") setPlan(configuration.value);
    setError(
      history.status === "rejected" ? "Could not read verification runs." : "",
    );
    setLoading(false);
  }, []);
  useEffect(() => {
    const hash = () => {
      setRoute(location.hash);
      setMenuOpen(false);
    };
    window.addEventListener("hashchange", hash);
    void refresh();
    return () => window.removeEventListener("hashchange", hash);
  }, [refresh]);
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    fetch(`/api/runs/${selectedId}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Run details unavailable");
        return response.json() as Promise<StoredRun>;
      })
      .then(setDetails)
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Could not load the selected run details.");
      });
    return () => controller.abort();
  }, [selectedId]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("shipwitness-theme", theme);
  }, [theme]);

  function runList(limit = runs.length) {
    return (
      <div className="run-list">
        {runs.slice(0, limit).map((run) => (
          <a key={run.id} href={`#runs/${run.id}`} className="run-link">
            <div>
              <strong>{date(run.startedAt)}</strong>
              <small>
                {run.commit?.slice(0, 8) ?? run.id.slice(0, 8)} ·{" "}
                {run.results.length} checks
              </small>
            </div>
            <span
              className={`badge ${run.policy.passed ? "passed" : "failed"}`}
            >
              Policy {run.policy.passed ? "passed" : "failed"}
            </span>
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        ))}
      </div>
    );
  }
  function content() {
    if (page === "configuration")
      return (
        <section className="panel">
          <h2>Project configuration</h2>
          {plan ? (
            <dl>
              <dt>Package manager</dt>
              <dd>{plan.manager}</dd>
              <dt>Frameworks</dt>
              <dd>{plan.frameworks.join(", ") || "None detected"}</dd>
              <dt>Mandatory checks</dt>
              <dd>{plan.mandatory.join(", ") || "None configured"}</dd>
              <dt>Configuration hash</dt>
              <dd>
                <code>{plan.configHash}</code>
              </dd>
            </dl>
          ) : (
            <p className="empty">The verification plan is unavailable.</p>
          )}
        </section>
      );
    if (page === "settings")
      return (
        <section className="panel">
          <h2>Appearance</h2>
          <p>Theme applies to this dashboard in this browser.</p>
          <Button
            variant="outline"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          >
            Switch to {theme === "light" ? "dark" : "light"}
          </Button>
          <h2 className="settings-heading">Local storage</h2>
          <p>
            Verification runs and evidence are stored in{" "}
            <code>.shipwitness</code> inside the project.
          </p>
        </section>
      );
    if (loading && !active)
      return (
        <p className="empty" role="status">
          Loading verification runs…
        </p>
      );
    if (!active)
      return (
        <section className="panel empty-state">
          <Activity size={28} aria-hidden="true" />
          <h2>Run your first verification</h2>
          <p>
            Run ShipWitness in your project. Saved runs and evidence will appear
            here.
          </p>
          <pre>shipwitness verify --plan</pre>
          <pre>shipwitness verify --approve</pre>
        </section>
      );
    if (page === "overview")
      return (
        <>
          <section className="run-summary" aria-label="Latest run summary">
            <div className="metrics">
              <div className="metric">
                <span className="label">Release policy</span>
                <strong
                  className={active.policy.passed ? "positive" : "negative"}
                >
                  {active.policy.passed ? "Passed" : "Failed"}
                </strong>
                <small>
                  {active.policy.unmet.length
                    ? `${active.policy.unmet.length} unmet mandatory checks`
                    : "No unmet mandatory checks"}
                </small>
              </div>
              <div className="metric">
                <span className="label">Checks passed</span>
                <strong>
                  {passed}
                  <span> / {results.length}</span>
                </strong>
                <small>
                  {failed} unsuccessful · {skipped} skipped
                </small>
              </div>
              <div className="metric">
                <span className="label">Duration</span>
                <strong>{time(active.durationMs)}</strong>
                <small>{date(active.startedAt)}</small>
              </div>
            </div>
            {results.length > 0 && (
              <div className="outcome-strip" aria-hidden="true">
                {results.map(({ id, status }) => (
                  <span
                    key={id}
                    data-status={status}
                    title={`${id}: ${status}`}
                  />
                ))}
              </div>
            )}
          </section>
          <div className="overview-columns">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Latest verification</h2>
                  <small>
                    <GitCommitHorizontal size={14} />
                    <code>
                      {active.commit?.slice(0, 8) ?? active.id.slice(0, 8)}
                    </code>{" "}
                    · {active.manager}
                  </small>
                </div>
                <Button asChild variant="outline">
                  <a href={`#runs/${active.id}`}>
                    Open run <ArrowRight size={14} />
                  </a>
                </Button>
              </div>
              <Checks
                results={results}
                empty={<p className="empty">No checks recorded.</p>}
              />
            </section>
            <section className="panel requirements-panel">
              <h2>Requirements</h2>
              {active.requirements.length ? (
                <ul className="requirements">
                  {active.requirements.map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>{item.id}</strong>
                        <small>{item.checks.join(", ")}</small>
                      </div>
                      <span
                        className={`badge ${item.passed ? "passed" : "failed"}`}
                      >
                        {item.passed ? "verified" : "unmet"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty">No requirements mapped.</p>
              )}
            </section>
          </div>
          <section className="panel">
            <h2>Recent runs</h2>
            {runList(3)}
          </section>
        </>
      );
    if (page === "history") {
      const previous = runs[1];
      return (
        <>
          <section className="panel">
            <h2>Latest comparison</h2>
            {previous ? (
              <div className="comparison">
                <p>
                  {date(previous.startedAt)} → {date(active.startedAt)}
                </p>
                {previous.configHash !== active.configHash && (
                  <p>Configuration changed between runs.</p>
                )}
                {results.map((result) => (
                  <div className="comparison-row" key={result.id}>
                    <strong>{result.id}</strong>
                    <span>
                      {previous.results.find(({ id }) => id === result.id)
                        ?.status ?? "absent"}{" "}
                      → {result.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty">A second run is needed for comparison.</p>
            )}
          </section>
          <section className="panel">
            <h2>Recorded runs</h2>
            {runList()}
          </section>
        </>
      );
    }
    if (page === "screenshots") {
      const images = results.flatMap(({ evidence }) => evidence ?? []);
      return (
        <section className="panel">
          <h2>Latest screenshot evidence</h2>
          {images.length ? (
            images.map((name) => (
              <figure key={name}>
                <img
                  src={`/api/evidence/${active.id}/${name}`}
                  alt={`Recorded browser screenshot ${name}`}
                />
                <figcaption>{name}</figcaption>
              </figure>
            ))
          ) : (
            <p className="empty">No screenshots recorded for this run.</p>
          )}
        </section>
      );
    }
    const selection =
      page === "failed"
        ? results.filter(unsuccessful)
        : page === "security"
          ? results.filter(({ id }) =>
              ["secrets", "dependencies", "migrations"].includes(id),
            )
          : results;
    return (
      <>
        {page === "runs" && (
          <section className="panel">
            <h2>Recorded runs</h2>
            {runList()}
          </section>
        )}
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{page === "runs" ? "Check details" : header}</h2>
              <small>
                {date(active.startedAt)} · <code>{active.id.slice(0, 8)}</code>
              </small>
            </div>
            {page === "evidence" && (
              <Button variant="outline" asChild>
                <a href="#screenshots">
                  Screenshots <ArrowRight size={14} />
                </a>
              </Button>
            )}
          </div>
          <Checks
            results={selection}
            empty={
              page === "failed" || page === "security" ? (
                <FilteredEmptyState
                  filter={header ?? page}
                  runId={active.id}
                  startedAt={date(active.startedAt)}
                />
              ) : (
                <p className="empty">No matching checks in this run.</p>
              )
            }
          />
        </section>
      </>
    );
  }

  return (
    <div className="layout">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="sidebar-top">
          <a className="brand" href="#overview">
            <img src="/mark.svg" alt="" />
            <span>ShipWitness</span>
          </a>
          <Button
            className="menu-toggle"
            variant="outline"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls="dashboard-nav"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </Button>
        </div>
        <nav aria-label="Dashboard" id="dashboard-nav" data-open={menuOpen}>
          {groups.map(({ title: group, links }) => (
            <div className="nav-group" key={group}>
              <p className="label">{group}</p>
              {links.map(({ id, title, icon: Icon }) => (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={page === id ? "page" : undefined}
                >
                  <Icon size={17} aria-hidden="true" />
                  {title}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="local">
          <Database size={15} aria-hidden="true" /> Local workspace
        </div>
      </aside>
      <main id="main" tabIndex={-1}>
        <header>
          <div>
            <h1>{header}</h1>
          </div>
          <div className="actions">
            <Button
              variant="outline"
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              aria-label="Toggle color theme"
              title="Toggle color theme"
            >
              {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
            </Button>
            <Button
              variant="outline"
              disabled={loading}
              onClick={() => void refresh()}
            >
              <RefreshCw size={15} /> Refresh
            </Button>
          </div>
        </header>
        {error && (
          <p role="alert" className="negative">
            {error}
          </p>
        )}
        {content()}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Dashboard />);
