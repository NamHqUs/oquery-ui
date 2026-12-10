import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Icon from "../shared/icon/icon";
import PageHeaderActions, { type HeaderAction } from "../shared/page-header/page-header-actions";
import { getProject, type ProjectSummary } from "../../services/project-service";
import MainLayoutSelect from "./main-layout-select";
import MainLayoutTopNav from "./main-layout-top-nav";
import "./main-layout.css";
import "./main-layout-compat.css";

// "docs" is not rendered here: selecting it navigates to the documentation page.
export type WorkspaceView = "playground" | "diagram" | "explorer" | "functions" | "workspace" | "docs";
export type WorkspaceDomain = { id: string; name: string; entityCount?: number };
// Chip colors cycle through the diagram tones in the order the legacy domain chips used.
const DOMAIN_CHIP_TONES = ["customer", "product", "finance", "custom", "revenue"] as const;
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
  return <header className="root-header">
    <button type="button" className="main-layout-logo" onClick={onNavigateHome} aria-label="Go to home"><img src="/brand-concepts/23-oquery-orbit-core.svg" alt="" /></button>
    <MainLayoutTopNav view={view} onSelect={onSelectView} />
    <DatabaseConnectionButton connectionStatus={connectionStatus} provider={provider} onOpenConnection={onOpenConnection} />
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
  // Project-only pages (such as the database explorer) hide the Domain selector.
  hideDomainSelect?: boolean;
  // Scope selectors belong to the main content area for pages that work inside a project/domain.
  showWorkspaceContext?: boolean;
  children: (context: { domains: WorkspaceDomain[]; domainId: string }) => ReactNode;
};

const DOMAIN_CHIP_GAP = 6;

// Shows as many domain chips as fit on one line; the rest move into a "More..." menu.
function DomainSwitch({ domains, domainId, projectId, onSelectDomain }: { domains: WorkspaceDomain[]; domainId: string; projectId: string; onSelectDomain: (domainId: string) => void }) {
  const switchRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  // An invisible copy of every chip gives natural widths, so the visible row can be fitted without reflowing.
  const measureRef = useRef<HTMLDivElement>(null);
  // Domains picked from "More..." move to the last visible slot, so the order is kept here and applied before fitting.
  const [order, setOrder] = useState<string[]>([]);
  const orderedDomains = useMemo(() => {
    const byId = new Map(domains.map((domain) => [domain.id, domain]));
    const ids = [...order.filter((id) => byId.has(id)), ...domains.map((domain) => domain.id).filter((id) => !order.includes(id))];
    return ids.map((id) => byId.get(id)!);
  }, [domains, order]);
  const [visibleCount, setVisibleCount] = useState(domains.length);
  const [menuOpen, setMenuOpen] = useState(false);

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;
    const fit = () => {
      const chipWidths = Array.from(measure.querySelectorAll<HTMLElement>(".main-layout-domain-chip"), (chip) => chip.getBoundingClientRect().width);
      const moreWidth = measure.querySelector<HTMLElement>(".main-layout-domain-more")?.getBoundingClientRect().width ?? 0;
      // Width of the first `count` chips, separated by gaps.
      const rowWidth = (count: number) => chipWidths.slice(0, count).reduce((sum, width) => sum + width + DOMAIN_CHIP_GAP, -DOMAIN_CHIP_GAP);
      if (rowWidth(chipWidths.length) <= row.clientWidth) {
        setVisibleCount(chipWidths.length);
        return;
      }
      let count = 0;
      while (count < chipWidths.length && rowWidth(count + 1) + DOMAIN_CHIP_GAP + moreWidth <= row.clientWidth) count++;
      setVisibleCount(count);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    return () => observer.disconnect();
  }, [orderedDomains]);


  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!switchRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, [menuOpen]);

  const select = (id: string) => {
    setMenuOpen(false);
    onSelectDomain(id);
  };
  // The picked domain takes the last visible slot; the chip that held it moves into "More...".
  const selectHidden = (id: string) => {
    setOrder(() => {
      const ids = orderedDomains.map((domain) => domain.id).filter((domainId) => domainId !== id);
      ids.splice(Math.max(visibleCount - 1, 0), 0, id);
      return ids;
    });
    select(id);
  };
  const renderChip = (domain: WorkspaceDomain, onPick: (id: string) => void, extraClass = "") => (
    <button
      type="button"
      key={domain.id}
      className={`main-layout-domain-chip tone-${DOMAIN_CHIP_TONES[domains.indexOf(domain) % DOMAIN_CHIP_TONES.length]}${domain.id === domainId ? " active" : ""}${extraClass}`}
      aria-pressed={domain.id === domainId}
      onClick={() => onPick(domain.id)}
    >
      <span className="main-layout-domain-mark" aria-hidden="true" />
      <strong>{domain.name}</strong>
      <span className="main-layout-domain-count">{domain.entityCount ?? 0}</span>
    </button>
  );
  const hidden = orderedDomains.slice(visibleCount);

  return <div className="main-layout-domain-switch" ref={switchRef} role="group" aria-label="Active domain">
    <div className="main-layout-domain-row" ref={rowRef}>
      {orderedDomains.slice(0, visibleCount).map((domain) => renderChip(domain, select))}
      {domains.length === 0 && <span className="main-layout-domain-empty">{projectId ? "No domains" : "Choose a project first"}</span>}
      {hidden.length > 0 && <button type="button" className="main-layout-domain-more" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>More...</button>}
    </div>
    {menuOpen && hidden.length > 0 && <div className="main-layout-domain-menu" role="menu">
      {hidden.map((domain) => renderChip(domain, selectHidden, " menu-item"))}
    </div>}
    <div className="main-layout-domain-measure" ref={measureRef} aria-hidden="true">
      {orderedDomains.map((domain) => renderChip(domain, select))}
      <button type="button" className="main-layout-domain-more" tabIndex={-1}>More...</button>
    </div>
  </div>;
}


// The sub-nav (project and domain switches) also hosts the page actions, so pages render their actions here.
function WorkspaceContext({ projects, projectId, domains, domainId, onSelectProject, onSelectDomain, hideDomainSelect, setSlot }: Pick<MainLayoutProps, "projects" | "projectId" | "onSelectProject" | "onSelectDomain"> & { domains: WorkspaceDomain[]; domainId: string; hideDomainSelect?: boolean; setSlot: (element: HTMLDivElement | null) => void }) {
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
      {!hideDomainSelect && <DomainSwitch domains={domains} domainId={domainId} projectId={projectId} onSelectDomain={onSelectDomain} />}
    </div>
    <div className="root-header-slot" ref={setSlot} />
  </div>;
}

export default function MainLayout({ view, projects, projectId, domainId, onSelectProject, onSelectDomain, hideDomainSelect, showWorkspaceContext = true, children }: MainLayoutProps) {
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
        const next = orderWorkspaceDomains(projectId, details.domains.map((domain) => ({ id: domain.id, name: domain.name, entityCount: domain.entities.length })));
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
  const selectedDomainId = domains.length === 0
    ? domainId
    : (domains.some((domain) => domain.id === domainId) ? domainId : (domains[0]?.id ?? ""));
  return <div className="root-workspace"><div className={`root-body${view === "playground" ? " playground-body" : ""}`}><main className={view === "playground" || view === "functions" || view === "explorer" ? "root-main-playground" : undefined}>{showWorkspaceContext
    ? <WorkspaceContext projects={projects} projectId={projectId} domains={domains} domainId={selectedDomainId} onSelectProject={onSelectProject} onSelectDomain={onSelectDomain} hideDomainSelect={hideDomainSelect} setSlot={setHeaderSlot} />
    : <div className="root-header-slot root-header-slot-standalone" ref={setHeaderSlot} />}<PageHeaderSlotContext.Provider value={headerSlot}>{children({ domains, domainId: selectedDomainId })}</PageHeaderSlotContext.Provider></main></div><footer className="root-footer"><Icon name="schema" size={13} /> oQuery engine</footer></div>;
}
