import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Icon from "../shared/icon/icon";
import PageHeaderActions, { type HeaderAction } from "../shared/page-header/page-header-actions";
import { getProject, type ProjectSummary } from "../../services/project-service";
import MainLayoutSelect from "./main-layout-select";
import MainLayoutTopNav from "./main-layout-top-nav";
import { DesktopTitlebarControls, useDesktopTitlebar } from "./desktop-titlebar";
import { domainMatchesMode, setWorkspaceMode, useWorkspaceMode, WORKSPACE_MODES, type WorkspaceMode } from "./workspace-mode";
import "./main-layout.css";
import "./main-layout-compat.css";

// "docs" is not rendered here: selecting it navigates to the documentation page.
export type WorkspaceView = "playground" | "diagram" | "explorer" | "functions" | "workspace" | "docs";
export type WorkspaceDomain = { id: string; name: string; entityCount?: number; mode?: string };
// Custom functions is project-scoped data, but its URL carries no project or domain; the project is passed as ?project=.
export const CUSTOM_FUNCTIONS_PATH = "/sqlfunctions";
export const DOCUMENTATION_PATH = "/documentation";
export const DATABASE_EXPLORER_PATH = "/database-explorer";
// The explorer is bound to a project through its path: /database-explorer/<projectId>.
export const databaseExplorerPath = (projectId: string) => (projectId ? `${DATABASE_EXPLORER_PATH}/${encodeURIComponent(projectId)}` : DATABASE_EXPLORER_PATH);
export const isDatabaseExplorerPath = (pathname: string) => pathname === DATABASE_EXPLORER_PATH || pathname.startsWith(`${DATABASE_EXPLORER_PATH}/`);
export const databaseExplorerProjectIdOf = (pathname: string) => {
  const match = pathname.match(/^\/database-explorer\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : "";
};

// Domain lists per project, kept across MainLayout mounts so page changes don't flash an empty selector.
const projectDomainsCache = new Map<string, WorkspaceDomain[]>();
const domainListListeners = new Set<(projectId: string) => void>();
// A domain created in this session is listed first, ahead of the backend order, for the rest of the session.
const promotedDomainIds = new Map<string, string>();

// Tells a mounted layout to refetch its domain selector after a domain is created or deleted.
export function notifyWorkspaceDomainsChanged(projectId: string, promoteDomainId?: string) {
  if (promoteDomainId) promotedDomainIds.set(projectId, promoteDomainId);
  domainListListeners.forEach((listener) => listener(projectId));
}

function orderWorkspaceDomains(projectId: string, domains: WorkspaceDomain[]): WorkspaceDomain[] {
  const promotedId = promotedDomainIds.get(projectId);
  if (!promotedId) return domains;
  return [...domains.filter((domain) => domain.id === promotedId), ...domains.filter((domain) => domain.id !== promotedId)];
}

function DatabaseConnectionButton({ connectionStatus, provider, onOpenConnection }: Pick<MainLayoutHeaderProps, "connectionStatus" | "provider" | "onOpenConnection">) {
  const connectionState = connectionStatus === "loading" ? "connecting"
    : connectionStatus === "failed" ? "failed"
      : connectionStatus === "succeeded" ? "connected" : "";
  const connectionLabel = connectionStatus === "loading" ? "Connecting…"
    : connectionStatus === "failed" ? "Connection failed · Retry"
      : connectionStatus === "succeeded" ? (provider || "Connecting") : "Not connected";
  return <button type="button" className={`database-status button${connectionState ? ` ${connectionState}` : ""}`} onClick={onOpenConnection} aria-live="polite">
    <span className="database-status-dot" />
    <Icon name={connectionState === "connected" ? "check" : "database"} size={15} />
    <span>{connectionLabel}</span>
  </button>;
}

export type MainLayoutHeaderProps = {
  view: WorkspaceView | null;
  onSelectView: (view: WorkspaceView) => void;
  onNavigateHome: () => void;
  connectionStatus: string;
  provider: string;
  onOpenConnection: () => void;
};

// The one top menu. The app frame renders it above every route, so it is never remounted when the page changes.
export function MainLayoutHeader({ view, onSelectView, onNavigateHome, connectionStatus, provider, onOpenConnection }: MainLayoutHeaderProps) {
  const titlebar = useDesktopTitlebar();
  return <header className={`root-header${titlebar.maximized ? " desktop-titlebar" : ""}`}>
    <button type="button" className="main-layout-logo" onClick={onNavigateHome} aria-label="Go to home"><img src="/brand-concepts/23-oquery-orbit-core.svg" alt="" /></button>
    <MainLayoutTopNav view={view} onSelect={onSelectView} connected={connectionStatus === "succeeded"} />
    {titlebar.maximized && <div className="desktop-titlebar-drag" data-tauri-drag-region />}
    <DatabaseConnectionButton connectionStatus={connectionStatus} provider={provider} onOpenConnection={onOpenConnection} />
    {titlebar.maximized && <DesktopTitlebarControls run={titlebar.run} />}
    {titlebar.error && <div className="desktop-titlebar-error" role="alert">{titlebar.error}</div>}
  </header>;
}

// The root header owns one stable slot. Pages render their header through PageHeader, which portals into it,
// so a page's header updates only re-render that page instead of looping through the layout.
const PageHeaderSlotContext = createContext<HTMLDivElement | null>(null);

export function PageHeader({ children }: { children: ReactNode }) {
  const slot = useContext(PageHeaderSlotContext);
  return slot ? createPortal(children, slot) : null;
}

// Page actions live in the sub-nav row under the top menu; the page itself has no title block.
export function PageActions({ actions, actionItems, status }: { actions?: React.ReactNode; actionItems?: HeaderAction[]; status?: React.ReactNode }) {
  return <div className="main-layout-heading"><div className="main-layout-heading-actions">{actions}</div>{actionItems && <div className="main-layout-heading-actions is-fluid"><PageHeaderActions actions={actionItems} status={status} /></div>}</div>;
}

type MainLayoutProps = {
  view: WorkspaceView;
  projects: ProjectSummary[];
  projectId: string;
  domainId: string;
  onSelectProject: (projectId: string) => void;
  onSelectDomain: (domainId: string) => void;
  // Called after the mode changes, with the domain of that mode to select (empty when the mode has no domain).
  onSelectMode?: (mode: WorkspaceMode, domainId: string) => void;
  // Project-only pages (such as the database explorer) hide the Domain selector.
  hideDomainSelect?: boolean;
  // Scope selectors belong to the main content area for pages that work inside a project/domain.
  showWorkspaceContext?: boolean;
  children: (context: { domains: WorkspaceDomain[]; domainId: string; mode: WorkspaceMode }) => ReactNode;
};

// The sub-nav (project and domain switches) also hosts the page actions, so pages render their actions here.
function WorkspaceContext({ projects, projectId, domains, domainId, onSelectProject, onSelectDomain, onSelectMode, mode, hideDomainSelect, setSlot }: Pick<MainLayoutProps, "projects" | "projectId" | "onSelectProject" | "onSelectDomain"> & { domains: WorkspaceDomain[]; domainId: string; mode: WorkspaceMode; onSelectMode: (mode: WorkspaceMode) => void; hideDomainSelect?: boolean; setSlot: (element: HTMLDivElement | null) => void }) {
  return <div className="main-layout-context root-main-context">
    <div className="root-main-context-selectors">
      <MainLayoutSelect
        label="Current project"
        prefix="Project"
        icon="folder"
        value={projectId}
        placeholder={projects.length ? "Choose a project" : "No projects yet"}
        options={projects.map((project) => ({ value: project.id, label: project.name }))}
        onChange={onSelectProject}
      />
      <MainLayoutSelect
        label="Workspace mode"
        prefix="Mode"
        icon="database"
        placeholder="Choose a mode"
        value={mode}
        options={WORKSPACE_MODES.map((option) => ({ value: option.value, label: option.label }))}
        onChange={(value) => onSelectMode(value as WorkspaceMode)}
      />
      {!hideDomainSelect && <MainLayoutSelect
        label="Active domain"
        prefix="Domain"
        icon="schema"
        value={domainId}
        placeholder={domains.length ? "Choose a domain" : projectId ? "No domains" : "Choose a project first"}
        options={domains.map((domain) => ({ value: domain.id, label: domain.name }))}
        disabled={domains.length === 0}
        onChange={onSelectDomain}
      />}
    </div>
    <div className="root-header-slot" ref={setSlot} />
  </div>;
}

export default function MainLayout({ view, projects, projectId, domainId, onSelectProject, onSelectDomain, onSelectMode, hideDomainSelect, showWorkspaceContext = true, children }: MainLayoutProps) {
  // Remounts (e.g. moving from another page) would otherwise render an empty Active Domain list until the fetch returns.
  const [domains, setDomains] = useState<WorkspaceDomain[]>(() => projectDomainsCache.get(projectId) ?? []);
  const [domainsVersion, setDomainsVersion] = useState(0);
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const listener = (changedProjectId: string) => {
      if (changedProjectId !== projectId) return;
      projectDomainsCache.delete(changedProjectId);
      setDomainsVersion((version) => version + 1);
    };
    domainListListeners.add(listener);
    return () => {
      domainListListeners.delete(listener);
    };
  }, [projectId]);
  useEffect(() => {
    let active = true;
    if (!projectId) {
      setDomains([]);
      return;
    }
    setDomains(projectDomainsCache.get(projectId) ?? []);
    getProject(projectId)
      .then((details) => {
        if (!active) return;
        const next = orderWorkspaceDomains(projectId, details.domains.map((domain) => ({ id: domain.id, name: domain.name, entityCount: domain.entities.length, mode: domain.mode })));
        projectDomainsCache.set(projectId, next);
        setDomains(next);
      })
      .catch(() => {
        if (!active) return;
        setDomains([]);
      });
    return () => {
      active = false;
    };
  }, [projectId, domainsVersion]);
  const mode = useWorkspaceMode();
  // Only domains of the active mode are offered; the other mode's domains stay in the project.
  const modeDomains = domains.filter((domain) => domainMatchesMode(domain, mode));
  const selectedDomainId = modeDomains.length === 0
    ? ""
    : (modeDomains.some((domain) => domain.id === domainId) ? domainId : modeDomains[0].id);
  // Changing mode only refreshes the domain list. The selected domain falls back to the first domain of the new mode (selectedDomainId), and project changes never touch the mode.
  const selectMode = (nextMode: WorkspaceMode) => {
    setWorkspaceMode(nextMode);
    const nextDomains = domains.filter((domain) => domainMatchesMode(domain, nextMode));
    const nextDomainId = nextDomains.some((domain) => domain.id === selectedDomainId) ? selectedDomainId : (nextDomains[0]?.id ?? "");
    onSelectMode?.(nextMode, nextDomainId);
  };
  return <div className="root-workspace"><div className={`root-body${view === "playground" ? " playground-body" : ""}`}><main className={view === "playground" || view === "functions" || view === "explorer" ? "root-main-playground" : undefined}>{showWorkspaceContext
    ? <WorkspaceContext projects={projects} projectId={projectId} domains={modeDomains} domainId={selectedDomainId} mode={mode} onSelectMode={selectMode} onSelectProject={onSelectProject} onSelectDomain={onSelectDomain} hideDomainSelect={hideDomainSelect} setSlot={setHeaderSlot} />
    : null}<PageHeaderSlotContext.Provider value={headerSlot}>{children({ domains: modeDomains, domainId: selectedDomainId, mode })}</PageHeaderSlotContext.Provider></main></div><footer className="root-footer"><Icon name="schema" size={13} /> oQuery engine</footer></div>;
}
