import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Provider, useSelector } from "react-redux";
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useBlocker, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import Icon from "./components/shared/icon/icon";
import DataSources from "./components/data-sources/data-sources";
import DatabaseConnection from "./components/data-sources/database-connection/database-connection";
import { fetchDbProvider } from "./components/data-sources/database-slice";
import CustomFunctionsPage from "./components/function-definition/custom-functions-page";
import DatabaseExplorerPage from "./components/data-sources/database-explorer-page";
import Home from "./components/home/home";
import Documentation from "./components/documentation/documentation";
import { isDocumentationPath } from "./components/documentation/doc-paths";
import AdminAnalytics from "./components/admin/admin-analytics";
import { MessageBoxProvider } from "./components/shared/message-box/message-box";
import { readAnalyticsConsent } from "./services/api-client";
import ProjectListPage from "./components/project-setup/project-list-page";
import ProjectSetupLayout from "./components/project-setup/project-setup-layout";
import { pathForTopNavView, WORKSPACE_PATH } from "./components/main-layout/main-layout-top-nav";
import { getProject, listProjects, PROJECTS_CHANGED_EVENT, type ProjectSummary } from "./services/project-service";
import { store, type RootState } from "./store/store";
import "./styles.css";
import PlaygroundWorkspace from "./components/playground/playground-workspace";
import { playgroundPath, rememberPlaygroundSelection, rememberedPlaygroundPath, type PlaygroundPanel } from "./components/playground/playground-memory";
import { domainDiagramPath, domainDiagramRouteOf } from "./components/domains/domain-routes";
import DomainPage from "./components/domains/domain-page";
import { databaseExplorerPath, databaseExplorerProjectIdOf, isDatabaseExplorerPath, MainLayoutHeader, type WorkspaceView } from "./components/main-layout/main-layout";
import { domainMatchesMode, getWorkspaceMode, normalizeWorkspaceMode, setWorkspaceMode, useWorkspaceMode, WORKSPACE_MODES, type WorkspaceMode } from "./components/main-layout/workspace-mode";

const PAGE_PATHS = {
  home: "/",
  builder: "/playground/:projectId",
  metadata: "/metadata",
  sources: "/data-sources",
  functions: "/sqlfunctions",
  documentation: "/documentation",
} as const;

const LEGACY_FUNCTIONS_PATH = "/functions";
const LEGACY_FUNCTION_DEFINITIONS_PATH = "/function-definitions";
// Playground URL: /playground/:projectId/:mode/:domainId/:entities|queries (the project alone opens the builder). ?file={queryId} selects a saved query.
const PLAYGROUND_PATH = "/playground";
// The Query Builder moved from /query-builder to /playground/:projectId. The old URLs redirect.
const LEGACY_BUILDER_PATH = "/query-builder";
const PROJECT_CREATE_PATH = "/projects/create";
// The project list used to live at /workspace. The old URL redirects to WORKSPACE_PATH.
const LEGACY_WORKSPACE_PATH = "/workspace";
// Not linked from the navigation. Admins open it by URL; the page asks for the admin token.
const ADMIN_PATH = "/admin";
const PRIVACY_PATH = "/privacy";
const TERMS_PATH = "/terms";
const DOMAINS_PATH = "/metadata/domains";
const DIAGRAMS_PATH = "/metadata/diagrams";
const METADATA_LAST_ROUTE_STORAGE_KEY = "oquery.metadata.last-route";

type Page = keyof typeof PAGE_PATHS;
type NavigationGuard = (continueNavigation: () => void, cancelNavigation?: () => void) => void;
type MetadataSection = "diagram" | "domains" | "explorer";

const PAGE_SUBMENUS: Record<Exclude<Page, "home">, readonly string[]> = {
  builder: [],
  sources: ["Connections", "Tables", "Schema"],
  metadata: ["Explore database"],
  functions: [],
  documentation: [],
};
const QUERY_DOMAIN_TONES = ["revenue", "customer", "product", "finance", "custom"] as const;

function saveAnalyticsConsent(value: "granted" | null) {
  try {
    if (value) window.localStorage.setItem("oquery.analytics.consent", value);
    else window.localStorage.removeItem("oquery.analytics.consent");
  } catch {
    // The preference remains valid for this render when storage is unavailable.
  }
}

function AnalyticsConsentNotice({
  onChoose,
  onOpenPrivacy,
}: {
  onChoose: (value: "granted" | "declined") => void;
  onOpenPrivacy: () => void;
}) {
  return (
    <aside className="analytics-consent" role="dialog" aria-labelledby="analytics-consent-title">
      <div>
        <strong id="analytics-consent-title">Help us improve Open Query</strong>
        <p>
          We use optional, aggregated analytics to understand API usage. Your saved data stays separate using a necessary section cookie.
          <button type="button" className="inline-policy-link" onClick={onOpenPrivacy}>Privacy Notice</button>
        </p>
      </div>
      <div className="analytics-consent-actions">
        <button type="button" className="consent-secondary" onClick={() => onChoose("declined")}>Decline</button>
        <button type="button" className="consent-primary" onClick={() => onChoose("granted")}>Accept</button>
      </div>
    </aside>
  );
}

function ConnectionDialog({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div className="database-connection-dialog-backdrop" onClick={onClose}>
      <section
        className="database-connection-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button className="database-connection-dialog-close" type="button" aria-label="Close database connection" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
        <DatabaseConnection onConnected={onClose} />
      </section>
    </div>,
    document.body,
  );
}

function PolicyPage({ kind }: { kind: "privacy" | "terms" }) {
  const isPrivacy = kind === "privacy";
  return (
    <article className="policy-page">
      <span className="eyebrow">{isPrivacy ? "PRIVACY" : "SERVICE TERMS"}</span>
      <h1>{isPrivacy ? "Privacy Notice" : "Terms of Service"}</h1>
      <p className="policy-lead">
        {isPrivacy
          ? "This notice explains how Open Query handles the information needed to provide custom data separation and optional usage analytics."
          : "These terms describe the expected use of the Open Query preview service."}
      </p>
      {isPrivacy ? (
        <>
          <h2>Section cookie</h2>
          <p>Open Query creates a random, pseudonymous section identifier so saved queries and other custom data remain separated between browsers. It is not an account ID and is not linked to your name or email address.</p>
          <h2>Optional analytics</h2>
          <p>Only after you choose “Accept analytics” do we count aggregated API activity by section and day. We record route templates and the frontend page path, not request bodies, query text, query results, IP addresses, or account details.</p>
          <h2>Your choices</h2>
          <p>You can decline analytics when prompted or change your choice with the Analytics settings link in the footer. Declining analytics does not prevent the core service from working.</p>
          <h2>Storage and retention</h2>
          <p>Custom data is stored by the configured application provider. Optional analytics is stored in the configured analytics database and daily analytics rows are retained for 365 days.</p>
        </>
      ) : (
        <>
          <h2>Use of the preview</h2>
          <p>Use the service lawfully and do not submit secrets, personal data, or content you are not authorized to process.</p>
          <h2>Availability</h2>
          <p>This is a preview service. Features, availability, and stored data may change without notice.</p>
          <h2>Questions</h2>
          <p>Publish a support contact here before making the service generally available.</p>
        </>
      )}
    </article>
  );
}

type PlaygroundRoute = { projectId: string; mode: WorkspaceMode; domainId: string; panel: PlaygroundPanel };

function playgroundRouteOf(pathname: string): PlaygroundRoute | null {
  const diagramRoute = domainDiagramRouteOf(pathname);
  if (diagramRoute) return diagramRoute.kind === "view" ? { projectId: diagramRoute.projectId, mode: getWorkspaceMode(), domainId: diagramRoute.domainId, panel: "entities" } : null;
  if (!pathname.startsWith(`${PLAYGROUND_PATH}/`)) return null;
  const [projectId = "", mode = "", domainId = "", panel = ""] = pathname
    .slice(PLAYGROUND_PATH.length + 1)
    .split("/")
    .map((segment) => decodeURIComponent(segment));
  return {
    projectId,
    mode: domainId ? normalizeWorkspaceMode(mode) : getWorkspaceMode(),
    domainId,
    panel: panel === "queries" ? "queries" : "entities",
  };
}

function builderProjectIdOf(pathname: string) {
  return playgroundRouteOf(pathname)?.projectId ?? "";
}

function builderDomainIdOf(pathname: string) {
  return playgroundRouteOf(pathname)?.domainId ?? "";
}

// Old /projects/:projectId?domain=... links are redirected to the playground URL.
function legacyProjectIdOf(pathname: string) {
  if (!pathname.startsWith("/projects/") || pathname === PROJECT_CREATE_PATH) return "";
  return decodeURIComponent(pathname.slice("/projects/".length).split("/")[0]);
}

function builderPath(projectId: string, domainId = "", from = "") {
  const query = from ? `?${new URLSearchParams({ from }).toString()}` : "";
  return `${playgroundPath(projectId, getWorkspaceMode(), domainId)}${query}`;
}

function LegacyQueryBuilderRedirect() {
  const [params] = useSearchParams();
  const projectId = params.get("project")?.trim() ?? "";
  if (!projectId) return <Navigate to={WORKSPACE_PATH} replace />;
  return <Navigate to={builderPath(projectId, params.get("domain")?.trim() ?? "")} replace />;
}

// The schema diagram is the global domain diagram route. Old /metadata/diagrams links resolve the project and
// sub-domain from their query string, or fall back to the first project and its first sub-domain.
function LegacyMetadataDiagramRedirect() {
  const [params] = useSearchParams();
  const project = params.get("project")?.trim() ?? "";
  const domain = params.get("domain")?.trim() ?? "";
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const resolveTarget = async () => {
      const projectId = project || (await listProjects())[0]?.id || "";
      if (!projectId) return WORKSPACE_PATH;
      if (domain) return domainDiagramPath(projectId, domain);
      const details = await getProject(projectId);
      return domainDiagramPath(projectId, details.domains[0]?.id ?? "");
    };
    resolveTarget()
      .catch(() => WORKSPACE_PATH)
      .then((path) => {
        if (active) setTarget(path);
      });
    return () => {
      active = false;
    };
  }, [project, domain]);
  if (!target) return null;
  return <Navigate to={target} replace />;
}

function pageForPath(path: string): Page | null {
  if (builderProjectIdOf(path)) return "builder";
  if (path === DOMAINS_PATH || path === DIAGRAMS_PATH || isDatabaseExplorerPath(path)) return "metadata";
  if (isDocumentationPath(path)) return "documentation";
  return (Object.keys(PAGE_PATHS) as Page[]).find((page) => PAGE_PATHS[page] === path) ?? null;
}

function PageSubnav({
  page,
  onNavigateToPage,
  onBuilderDomainSelect,
  onMetadataSectionSelect,
}: {
  page: Page | null;
  onNavigateToPage: (nextPage: Page) => void;
  onBuilderDomainSelect: (projectId: string, domainId: string, requestName?: string) => void;
  onMetadataSectionSelect: (section: MetadataSection) => void;
}) {
  const location = useLocation();
  const [queryProjects, setQueryProjects] = useState<ProjectSummary[]>([]);
  const [queryDomains, setQueryDomains] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (page !== "builder") return;
    let active = true;
    const params = new URLSearchParams(location.search);
    const requestedProject = builderProjectIdOf(location.pathname);
    const requestedDomain = builderDomainIdOf(location.pathname);
    listProjects()
      .then(async (projects) => {
        const projectId = projects.find((project) => project.id === requestedProject)?.id ?? projects[0]?.id;
        if (!active) return;
        setQueryProjects(projects);
        if (!projectId) {
          setQueryDomains([]);
          return;
        }
        const details = await getProject(projectId);
        if (!active) return;
        const domains = details.domains.map((domain) => ({ id: domain.id, name: domain.name }));
        setQueryDomains(domains);
        const domainId = domains.find((domain) => domain.id === requestedDomain)?.id ?? domains[0]?.id;
        if (domainId && (requestedProject !== projectId || requestedDomain !== domainId)) {
          onBuilderDomainSelect(projectId, domainId);
        }
      })
      .catch((error: unknown) => {
        if (active) console.error(error instanceof Error ? error.message : "Unable to load query domains.");
      });
    return () => {
      active = false;
    };
  }, [location.pathname, location.search, onBuilderDomainSelect, page]);
  const metadataSection = location.pathname === DOMAINS_PATH
    ? "domains"
    : isDatabaseExplorerPath(location.pathname)
      ? "explorer"
      : location.pathname === DIAGRAMS_PATH
        ? "diagram"
        : new URLSearchParams(location.search).get("section") ?? "diagram";
  const currentProjectId = builderProjectIdOf(location.pathname) || new URLSearchParams(location.search).get("project") || queryProjects[0]?.id || "";
  if (!page) return null;

  if (page === "home") return null;

  return (
    <>
      <div className="app-subnav-stack">
      <nav className="hp-subnav app-subnav" aria-label={`${page} sections`}>

        <span className="hp-subnav-brand">{page === "builder" ? "QUERY BUILDER" : page.replace("-", " ").toUpperCase()}</span>
        <div className={`hp-subnav-links${page === "builder" ? " query-builder-subnav-links" : ""}`}>
          {page === "builder" ? <>
            <button type="button" className="active" aria-current="page">Plan text</button>
            <span className="query-builder-subnav-item" aria-disabled="true">Query Builder <small>Hide</small></span>
            <span className="query-builder-subnav-item" aria-disabled="true">AI Assistant <small>Roadmap</small></span>
          </> : <>
            {PAGE_SUBMENUS[page].map((item) => {
            const metadataItemSection = item === "Explore database" ? "explorer" : undefined;
            const isActive = page === "metadata" && metadataItemSection === metadataSection;
            return <button
              key={item}
              type="button"
              className={isActive ? "active" : undefined}
              aria-current={isActive ? "page" : undefined}
              onClick={page === "metadata" && metadataItemSection
                ? () => onMetadataSectionSelect(metadataItemSection)
                : undefined}
            >{item}</button>;
            })}
          </>}
        </div>
        <div className={`app-subnav-actions${page === "metadata" || page === "builder" ? "" : " app-subnav-actions-hidden"}`} id="metadata-toolbar-actions">
        </div>
      </nav>
      </div>
      {page === "builder" && <div className="query-builder-domain-bar diagram-toolbar">
        <div>
          <span className="section-kicker">QUERY DOMAINS</span>
          <p>Choose a project and sub-domain to plan a query against its metadata.</p>
        </div>
        <div className="query-builder-domain-picker">
          <select
            aria-label="Project"
            value={currentProjectId}
            onChange={(event) => onBuilderDomainSelect(event.target.value, "")}
          >
            {queryProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <nav className="diagram-group-switch query-builder-domain-list" aria-label="Query domains">
            {queryDomains.map((domain, index) => {
              const isActive = new URLSearchParams(location.search).get("domain") === domain.id;
              return <button
                key={domain.id}
                type="button"
                className={`diagram-group-button tone-${QUERY_DOMAIN_TONES[index % QUERY_DOMAIN_TONES.length]}${isActive ? " active" : ""}`}
                aria-pressed={isActive}
                aria-current={isActive ? "page" : undefined}
                onClick={() => onBuilderDomainSelect(currentProjectId, domain.id)}
              >
                <span className="diagram-group-mark" aria-hidden="true" />
                <strong>{domain.name}</strong>
              </button>;
            })}
          </nav>
        </div>
      </div>}
    </>
  );
}

function WorkspaceContextBar({
  page,
  projects,
  onNavigate,
}: {
  page: Page | null;
  projects: ProjectSummary[] | null;
  onNavigate: (path: string) => void;
}) {
  const location = useLocation();
  const [project, setProject] = useState<Awaited<ReturnType<typeof getProject>> | null>(null);
  const params = new URLSearchParams(location.search);
  const requestedProjectId = builderProjectIdOf(location.pathname) || params.get("project") || "";
  const domainId = builderDomainIdOf(location.pathname) || params.get("domain") || "";
  // The project must be chosen explicitly; an unknown or missing ID is never replaced by a default.
  const projectId = projects?.some((item) => item.id === requestedProjectId) ? requestedProjectId : "";

  useEffect(() => {
    if (!projectId) {
      setProject(null);
      return;
    }
    let active = true;
    getProject(projectId)
      .then((details) => {
        if (active) setProject(details);
      })
      .catch(() => {
        if (active) setProject(null);
      });
    return () => {
      active = false;
    };
  }, [projectId, location.search]);

  const mode = useWorkspaceMode();
  if (!page || page === "home" || page === "documentation") return null;

  const modeDomains = project?.domains.filter((domain) => domainMatchesMode(domain, mode)) ?? [];

  const selectProject = (nextProjectId: string) => {
    if (!nextProjectId) return;
    if (page === "builder") {
      onNavigate(builderPath(nextProjectId));
      return;
    }
    onNavigate(`${location.pathname}?${new URLSearchParams({ project: nextProjectId }).toString()}`);
  };
  const selectDomain = (nextDomainId: string) => {
    if (!projectId || !nextDomainId) return;
    onNavigate(builderPath(projectId, nextDomainId));
  };

  return (
    <section className="workspace-context" aria-label="Workspace context">
      <label className="workspace-context-pill">
        <Icon name="folder" size={14} />
        <span className="workspace-context-pill-prefix">Project:</span>
        <select aria-label="Current project" value={projectId} onChange={(event) => selectProject(event.target.value)}>
          {projects && projects.length === 0 && <option value="">No projects yet</option>}
          {projects && projects.length > 0 && !projectId && <option value="">Choose a project</option>}
          {projects?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <Icon name="chevron-down" size={12} />
      </label>
      <label className="workspace-context-pill">
        <Icon name="database" size={14} />
        <span className="workspace-context-pill-prefix">Mode:</span>
        <select aria-label="Workspace mode" value={mode} onChange={(event) => setWorkspaceMode(event.target.value as WorkspaceMode)}>
          {WORKSPACE_MODES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <Icon name="chevron-down" size={12} />
      </label>
      <label className="workspace-context-pill">
        <Icon name="table" size={14} />
        <span className="workspace-context-pill-prefix">Domain:</span>
        <select aria-label="Active sub-domain" value={domainId} onChange={(event) => selectDomain(event.target.value)} disabled={!modeDomains.length}>
          {!modeDomains.length && <option value="">{projectId ? "Create a sub-domain to query" : "Choose a project first"}</option>}
          {modeDomains.map((domain) => <option key={domain.id} value={domain.id}>{domain.name}</option>)}
        </select>
        <Icon name="chevron-down" size={12} />
      </label>
      <div className="workspace-context-actions">
        <span className="workspace-context-status"><span className="workspace-context-status-dot" /> Project workspace</span>
        <button type="button" className="workspace-context-create" onClick={() => onNavigate(`${DOMAINS_PATH}${projectId ? `?project=${encodeURIComponent(projectId)}` : ""}`)}>
          <Icon name="plus" size={13} /> Manage domains
        </button>
      </div>
    </section>
  );
}

// Refreshes on every route change and after a project is edited or deleted. It keeps the last loaded list while refreshing so the shell does not unmount.
// loadedKey is the refreshKey the current list was fetched for, so a route can tell a stale list from a fresh one.
function useWorkspaceProjects(refreshKey: string) {
  const [state, setState] = useState<{ projects: ProjectSummary[] | null; failed: boolean; loadedKey: string | null }>({ projects: null, failed: false, loadedKey: null });
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const onProjectsChanged = () => setChanges((count) => count + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, onProjectsChanged);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, onProjectsChanged);
  }, []);
  useEffect(() => {
    let active = true;
    listProjects()
      .then((projects) => {
        if (active) setState({ projects, failed: false, loadedKey: refreshKey });
      })
      .catch(() => {
        if (active) setState({ projects: null, failed: true, loadedKey: refreshKey });
      });
    return () => {
      active = false;
    };
  }, [refreshKey, changes]);
  return state;
}

function WorkspaceGate({
  projects,
  failed,
  onSelectProject,
}: {
  projects: ProjectSummary[] | null;
  failed: boolean;
  onSelectProject: (projectId: string) => void;
}) {
  if (failed) {
    return <section className="workspace-gate"><p className="metadata-alert" role="alert">Unable to load projects. Check the API connection and reload the page.</p></section>;
  }
  if (!projects) {
    return <section className="workspace-gate"><p className="metadata-message">Loading projects…</p></section>;
  }
  if (projects.length === 0) {
    return <section className="workspace-gate"><p className="metadata-message">No projects found.</p></section>;
  }
  return (
    <section className="workspace-gate">
      <div className="workspace-gate-head">
        <div>
          <span className="section-kicker">CHOOSE A PROJECT</span>
          <h2>Open a project workspace</h2>
          <p>Playground and domains run inside one project. Custom functions are shared across all projects.</p>
        </div>
      </div>
      <div className="workspace-gate-grid">
        {projects.map((item) => (
          <button key={item.id} type="button" className="workspace-gate-card" onClick={() => onSelectProject(item.id)}>
            <Icon name="folder" size={18} />
            <strong>{item.name}</strong>
            <small>{item.dbConnectionProfile || "No connection profile"}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

// Highlights the top-menu item for the current route. Null means no item is active (for example the home page).
function topNavViewOf(pathname: string, page: Page | null): WorkspaceView | null {
  if (page === "documentation") return "docs";
  if (pathname === WORKSPACE_PATH) return "workspace";
  if (isDatabaseExplorerPath(pathname)) return "explorer";
  if (page === "functions") return "functions";
  if (domainDiagramRouteOf(pathname)) return "diagram";
  if (playgroundRouteOf(pathname)?.projectId || page === "builder") return "playground";
  if (page === "metadata") return "diagram";
  return null;
}

function App() {
  const location = useLocation();
  const routerNavigate = useNavigate();
  const database = useSelector((state: RootState) => state.database);
  const page = pageForPath(location.pathname);
  const workspaceProjects = useWorkspaceProjects(`${location.pathname}${location.search}`);
  const workspaceProjectId = builderProjectIdOf(location.pathname) || new URLSearchParams(location.search).get("project") || "";
  const workspaceNeedsProject = page === "builder" || page === "metadata";
  const showWorkspaceGate = workspaceNeedsProject
    && (!workspaceProjects.projects || !workspaceProjects.projects.some((item) => item.id === workspaceProjectId));
  const [connectionDialogOpen, setConnectionDialogOpen] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState<"granted" | "declined" | null>(readAnalyticsConsent);
  const connectionPromptShown = useRef(false);
  const functionNavigationGuard = useRef<NavigationGuard | null>(null);
  const approvedNavigation = useRef<string | null>(null);
  const handledBlockedLocation = useRef<string | null>(null);
  const updateFunctionNavigationGuard = useCallback((guard: NavigationGuard | null) => {
    functionNavigationGuard.current = guard;
  }, []);
  // Custom functions has its own route; its unsaved-changes guard blocks leaving that page.
  const guardForPage = (targetPage: Page | null) => {
    if (targetPage === "functions") return functionNavigationGuard.current;
    return null;
  };

  // The provider check runs once on load, including the homepage, so the top menu knows whether a default connection exists.
  const dbProviderRequested = useRef(false);
  useEffect(() => {
    if (dbProviderRequested.current) return;
    dbProviderRequested.current = true;
    void store.dispatch(fetchDbProvider());
  }, []);

  useEffect(() => {
    if (connectionPromptShown.current
      || page === "home"
      || database.providerCheckStatus === "loading"
      || database.providerCheckStatus === "idle"
      || database.connectionStatus === "loading"
      || database.connectionStatus === "succeeded"
      || database.connectedProvider) return;
    connectionPromptShown.current = true;
    setConnectionDialogOpen(true);
  }, [
    page,
    database.connectionStatus,
    database.connectedProvider,
    database.providerCheckStatus,
  ]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const currentPage = pageForPath(currentLocation.pathname);
    const nextPage = pageForPath(nextLocation.pathname);
    const target = `${nextLocation.pathname}${nextLocation.search}${nextLocation.hash}`;
    if (approvedNavigation.current === target) {
      approvedNavigation.current = null;
      return false;
    }
    // Routes outside PAGE_PATHS (for example the Files menu's /projects) map to null but still leave the current page.
    return currentPage !== null
      && currentPage !== nextPage
      && guardForPage(currentPage) !== null;
  });

  useEffect(() => {
    if (page !== "metadata"
      || location.pathname === PAGE_PATHS.metadata) return;
    window.sessionStorage.setItem(
      METADATA_LAST_ROUTE_STORAGE_KEY,
      `${location.pathname}${location.search}${location.hash}`,
    );
  }, [location.hash, location.pathname, location.search, page]);

  const requestDatabaseConnection = useCallback(() => setConnectionDialogOpen(true), []);
  const navigateToBuilderDomain = useCallback(
    (projectId: string, domainId: string, requestName?: string) => {
      const params = new URLSearchParams();
      if (domainId) params.set("domain", domainId);
      if (requestName) params.set("request", requestName);
      const query = params.toString();
      routerNavigate(`${builderPath(projectId)}${query ? `?${query}` : ""}`);
    },
    [routerNavigate],
  );

  useEffect(() => {
    const route = playgroundRouteOf(location.pathname);
    if (route?.projectId) rememberPlaygroundSelection(route.projectId, route.domainId);
  }, [location.pathname]);

  useEffect(() => {
    if (!connectionDialogOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConnectionDialogOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [connectionDialogOpen]);

  const navigateToPage = (nextPage: Page, fromHome = false, metadataPath?: string) => {
    if (nextPage === page && !(nextPage === "builder" && fromHome) && !(nextPage === "metadata" && metadataPath)) return;
    const rememberedMetadataRoute = window.sessionStorage.getItem(METADATA_LAST_ROUTE_STORAGE_KEY);
    const destination = nextPage === "builder"
      ? (fromHome ? WORKSPACE_PATH : (rememberedPlaygroundPath() ?? WORKSPACE_PATH))
      : nextPage === "metadata"
        ? metadataPath ?? (rememberedMetadataRoute?.startsWith(`${PAGE_PATHS.metadata}/`)
          ? rememberedMetadataRoute
          : DOMAINS_PATH)
      : PAGE_PATHS[nextPage];
    const continueNavigation = () => {
      if (nextPage === "builder" || (nextPage === "metadata" && metadataPath)) window.scrollTo({ top: 0 });
      approvedNavigation.current = destination;
      routerNavigate(destination);
    };
    const guard = guardForPage(page);
    if (guard) {
      guard(continueNavigation);
      return;
    }
    continueNavigation();
  };

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    const blockedLocation = `${blocker.location.key}:${blocker.location.pathname}${blocker.location.search}${blocker.location.hash}`;
    if (handledBlockedLocation.current === blockedLocation) return;
    handledBlockedLocation.current = blockedLocation;

    const guard = guardForPage(page);
    const continueNavigation = () => {
      handledBlockedLocation.current = null;
      blocker.proceed();
    };
    const cancelNavigation = () => {
      handledBlockedLocation.current = null;
      blocker.reset();
    };
    if (guard) guard(continueNavigation, cancelNavigation);
    else continueNavigation();
  }, [blocker, page]);

  const navigateWorkspace = useCallback((path: string) => routerNavigate(path), [routerNavigate]);

  // One main menu frame wraps every route, so the header is mounted once for the app lifetime and never remounts on navigation.
  const renderBody = () => {
  if (legacyProjectIdOf(location.pathname)) {
    return <Navigate to={builderPath(legacyProjectIdOf(location.pathname), new URLSearchParams(location.search).get("domain")?.trim() ?? "")} replace />;
  }

  const domainRoute = domainDiagramRouteOf(location.pathname);
  const domainPageProps = {
    projects: workspaceProjects.projects ?? [],
    onNavigate: navigateWorkspace,
  };
  if (domainRoute?.kind === "create" || domainRoute?.kind === "edit") {
    return <DomainPage route={domainRoute} {...domainPageProps} />;
  }

  if (isDatabaseExplorerPath(location.pathname)) {
    return (
      <DatabaseExplorerPage
        projects={workspaceProjects.projects ?? []}
        projectId={databaseExplorerProjectIdOf(location.pathname)}
        onNavigate={navigateWorkspace}
        onOpenConnection={requestDatabaseConnection}
      />
    );
  }

  if (location.pathname === LEGACY_WORKSPACE_PATH) return <Navigate to={WORKSPACE_PATH} replace />;

  if (location.pathname === PROJECT_CREATE_PATH) return <Navigate to={WORKSPACE_PATH} replace />;

  if (location.pathname === WORKSPACE_PATH) {
    return (
      <ProjectSetupLayout
        projects={workspaceProjects.projects ?? []}
        onNavigate={navigateWorkspace}
      >
        <ProjectListPage />
      </ProjectSetupLayout>
    );
  }

  if (page === "functions") {
    return (
      <CustomFunctionsPage
        onNavigationGuardChange={updateFunctionNavigationGuard}
      />
    );
  }

  const playgroundRoute = playgroundRouteOf(location.pathname);
  if (playgroundRoute?.projectId) {
    if (!workspaceProjects.projects) return <main className="app-shell"><p className="metadata-message">Loading projects…</p></main>;
    if (!workspaceProjects.projects.some((project) => project.id === playgroundRoute.projectId)) {
      // A project created just before this route can be missing from the list kept from the previous route. Wait for the list fetched for this route.
      const routeKey = `${location.pathname}${location.search}`;
      if (workspaceProjects.loadedKey !== routeKey) return <main className="app-shell"><p className="metadata-message">Loading projects…</p></main>;
      return <Navigate to={WORKSPACE_PATH} replace />;
    }
    return (
      domainRoute
        ? <DomainPage route={domainRoute} {...domainPageProps} />
        : <PlaygroundWorkspace
          projectId={playgroundRoute.projectId}
          mode={playgroundRoute.mode}
          domainId={playgroundRoute.domainId}
          panel={playgroundRoute.panel}
          projects={workspaceProjects.projects ?? []}
          onNavigate={navigateWorkspace}
        />
    );
  }

  return (
    <main className={`app-shell${page === "home" ? " home-shell" : " workspace-shell"}`}>
      {page !== "home" && page !== "documentation" && (
        <div className="topbar">
          <div className="topbar-workspace-context">
            <WorkspaceContextBar page={page} projects={workspaceProjects.projects} onNavigate={navigateWorkspace} />
          </div>
          <PageSubnav
            page={page}
            onNavigateToPage={navigateToPage}
            onBuilderDomainSelect={navigateToBuilderDomain}
            onMetadataSectionSelect={(section) => {
              routerNavigate(section === "explorer" ? databaseExplorerPath(workspaceProjectId) : section === "domains" ? DOMAINS_PATH : DIAGRAMS_PATH);
            }}
          />
        </div>
      )}

      <div className="page-content">
        {showWorkspaceGate && (
          <WorkspaceGate
            projects={workspaceProjects.projects}
            failed={workspaceProjects.failed}
            onSelectProject={(projectId) => navigateWorkspace(page === "builder"
              ? builderPath(projectId)
              : `${location.pathname}?${new URLSearchParams({ project: projectId }).toString()}`)}
          />
        )}
        <Routes>
          <Route path={PAGE_PATHS.home} element={<div className="page-transition page-transition-no-slide"><Home onNavigateToPage={navigateToPage} /></div>} />
          <Route path={PAGE_PATHS.documentation} element={<div className="page-transition page-transition-no-slide"><Documentation /></div>} />
          <Route path={`${PAGE_PATHS.documentation}/:pageId`} element={<div className="page-transition page-transition-no-slide"><Documentation /></div>} />
          <Route path={PAGE_PATHS.builder} element={null} />
          <Route path={LEGACY_BUILDER_PATH} element={<LegacyQueryBuilderRedirect />} />
          <Route path={PAGE_PATHS.metadata} element={null} />
          <Route path={DOMAINS_PATH} element={null} />
          <Route path={DIAGRAMS_PATH} element={<LegacyMetadataDiagramRedirect />} />
          <Route path={LEGACY_FUNCTIONS_PATH} element={<Navigate to={PAGE_PATHS.functions} replace />} />
          <Route path={LEGACY_FUNCTION_DEFINITIONS_PATH} element={<Navigate to={PAGE_PATHS.functions} replace />} />
          <Route path={PAGE_PATHS.sources} element={<div className="page-transition page-transition-no-slide"><DataSources onRequestConnection={requestDatabaseConnection} /></div>} />
          <Route path={ADMIN_PATH} element={<div className="page-transition page-transition-no-slide"><AdminAnalytics /></div>} />
          <Route path={PRIVACY_PATH} element={<PolicyPage kind="privacy" />} />
          <Route path={TERMS_PATH} element={<PolicyPage kind="terms" />} />
          <Route path="*" element={<Navigate to={PAGE_PATHS.home} replace />} />
        </Routes>
      {analyticsConsent === null && (
        <AnalyticsConsentNotice
          onChoose={(value) => {
            if (value === "granted") saveAnalyticsConsent(value);
            setAnalyticsConsent(value);
          }}
          onOpenPrivacy={() => routerNavigate(PRIVACY_PATH)}
        />
      )}
      </div>
      <footer>
        <span><span className="footer-mark">✦</span> oQuery engine</span>
        <span>Metadata-driven queries · Client preview</span>
        <nav className="footer-links" aria-label="Legal">
          <button type="button" onClick={() => routerNavigate(PRIVACY_PATH)}>Privacy Notice</button>
          <button type="button" onClick={() => routerNavigate(TERMS_PATH)}>Terms</button>
          <button type="button" onClick={() => {
            saveAnalyticsConsent(null);
            setAnalyticsConsent(null);
          }}>Analytics settings</button>
        </nav>
        <span>© 2026 Your App</span>
      </footer>
    </main>
  );
  };

  return (
    <div className="app-frame">
      <div className="root-workspace">
        <MainLayoutHeader
          view={topNavViewOf(location.pathname, page)}
          onSelectView={(view) => navigateWorkspace(pathForTopNavView(view))}
          onNavigateHome={() => navigateToPage("home")}
          connectionStatus={database.connectionStatus}
          provider={database.connectedProvider}
          onOpenConnection={requestDatabaseConnection}
        />
      </div>
      {renderBody()}
      {connectionDialogOpen && <ConnectionDialog onClose={() => setConnectionDialogOpen(false)} />}
    </div>
  );
}

// Without a host-provided <base href>, document.baseURI is the current deep link, which would hide the route.
const routerBasename = document.querySelector("base") ? new URL(document.baseURI).pathname.replace(/\/$/, "") : "";
const router = createBrowserRouter([{ path: "*", element: <App /> }], { basename: routerBasename });

createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MessageBoxProvider><RouterProvider router={router} /></MessageBoxProvider>
  </Provider>,
);
