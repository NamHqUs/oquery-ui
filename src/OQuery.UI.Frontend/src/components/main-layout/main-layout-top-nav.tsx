import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon, { type IconName } from "../shared/icon/icon";
import { useMessageBox } from "../shared/message-box/message-box";
import ToastNotice from "../shared/toast-notice/toast-notice";
import { CUSTOM_FUNCTIONS_PATH, DOCUMENTATION_PATH, databaseExplorerPath, notifyWorkspaceDomainsChanged, type WorkspaceView } from "./main-layout";
import { domainDiagramPath } from "../domains/domain-routes";
import { playgroundPath, rememberedPlaygroundPath, rememberedPlaygroundSelection } from "../playground/playground-memory";
import { reloadPages, saveDirtyPages, useUnsavedAreaCount } from "./page-save-registry";
import { getConnectionProfiles, type ConnectionProfile } from "../../services/database-connection-service";
import CreateProjectDialog from "../project-setup/create-project-dialog";
import CopyProjectDialog from "../project-setup/copy-project-dialog";
import { openProjectFromDisk, projectPlaygroundPath } from "../project-setup/project-open";
import { isFolderPickerSupported } from "../project-setup/project-folder-reader";
import { describeOutcomes, importDomainFiles, importQueryFiles, pickFiles, saveDomainAs as saveDomainCopy, saveQueryAs as saveQueryCopy, type ConflictChoice, type ImportOutcome } from "../project-setup/open-project-items";
import { activePlaygroundText } from "../playground/playground-active-text";
import NamePrompt from "../shared/name-prompt/name-prompt";
import { getWorkspaceMode, useWorkspaceMode, type WorkspaceMode } from "./workspace-mode";

export const WORKSPACE_PATH = "/projects";

// Playground URL that selects a saved query: /playground/{project}/{mode}/{domain}/queries?file={queryId}.
export function queryUrl(projectId: string, domainId: string, queryId: string, mode: WorkspaceMode = getWorkspaceMode()) {
  return `${playgroundPath(projectId, mode, domainId, "queries")}?file=${encodeURIComponent(queryId)}`;
}

// Maps a top-menu view to the route it opens. Shared by every page that renders the top menu.
export function pathForTopNavView(view: WorkspaceView): string {
  if (view === "workspace") return WORKSPACE_PATH;
  if (view === "docs") return DOCUMENTATION_PATH;
  if (view === "functions") return CUSTOM_FUNCTIONS_PATH;
  if (view === "explorer") return databaseExplorerPath(rememberedPlaygroundSelection()?.projectId ?? "");
  if (view === "diagram") {
    const selection = rememberedPlaygroundSelection();
    return selection ? domainDiagramPath(selection.projectId, getWorkspaceMode(), selection.domainId) : WORKSPACE_PATH;
  }
  return rememberedPlaygroundPath() ?? WORKSPACE_PATH;
}

// A null view means the item has no destination yet; it is rendered but disabled.
type FileCommand = "new" | "open" | "openDomains" | "openQueries" | "save" | "saveAs" | "saveDomainAs" | "saveQueryAs" | "reload";
type TopNavMenuEntry = "separator" | { label: string; icon: IconName; shortcut?: string; command: FileCommand };
// `showsUnsavedBadge` marks the item whose menu holds Save, so it flags open pages with unsaved edits.
// `requiresConnection` items are disabled until a database connection succeeds.
type TopNavItem = { label: string; icon: IconName; view: WorkspaceView | null; menu?: TopNavMenuEntry[]; showsUnsavedBadge?: boolean; requiresConnection?: boolean };
type SaveNotice = { id: number; message: string; isError: boolean };

// Menu entries are always enabled. New and Open reuse the Project page flows; Save As asks for a name first.
const FILES_MENU: TopNavMenuEntry[] = [
  { label: "New...", icon: "plus", command: "new" },
  "separator",
  { label: "Open...", icon: "folder", command: "open" },
  { label: "Import Domain...", icon: "schema", command: "openDomains" },
  { label: "Import oQueries...", icon: "code", command: "openQueries" },
  "separator",
  { label: "Save All", icon: "save", shortcut: "Ctrl+S", command: "save" },
  { label: "Save As...", icon: "save", command: "saveAs" },
  { label: "Save Domain As...", icon: "schema", command: "saveDomainAs" },
  { label: "Save Query As...", icon: "code", command: "saveQueryAs" },
  "separator",
  { label: "Reload", icon: "refresh", command: "reload" },
];

// Reload reloads every open page from the API.
export const TOP_NAV_ITEMS: TopNavItem[] = [
  { label: "Files", icon: "folder", view: "workspace", menu: FILES_MENU, showsUnsavedBadge: true },
  { label: "Playground", icon: "code", view: "playground", requiresConnection: true },
  { label: "Metadata", icon: "schema", view: "diagram", requiresConnection: true },
  { label: "Function definitions", icon: "function", view: "functions" },
  { label: "Docs", icon: "file-text", view: "docs" },
];

type MainLayoutTopNavProps = {
  // Null on pages that are not one of the menu views (for example the home page), so no item is highlighted.
  view: WorkspaceView | null;
  onSelect: (view: WorkspaceView) => void;
  // False while no database connection has succeeded; items with `requiresConnection` are disabled.
  connected: boolean;
};

type TopNavDropdownProps = {
  item: TopNavItem;
  menu: TopNavMenuEntry[];
  active: boolean;
  // Number of areas with unsaved edits; the badge and the Save entry show it when above zero.
  unsavedAreas: number;
  onSelect: MainLayoutTopNavProps["onSelect"];
  onCommand: (command: FileCommand) => void;
};

// A top-menu item with a dropdown. Hovering opens the menu, leaving closes it; clicking navigates to its view and opens the menu.
function TopNavDropdown({ item, menu, active, unsavedAreas, onSelect, onCommand }: TopNavDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return <div className="main-layout-top-nav-dropdown" ref={rootRef} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button
      type="button"
      className={active ? "active" : ""}
      aria-current={active ? "page" : undefined}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => {
        setOpen(true);
        if (item.view) onSelect(item.view);
      }}
    >
      <Icon name={item.icon} size={16} />
      <span>{item.label}</span>
      {unsavedAreas > 0 && <span className="main-layout-unsaved-badge" role="status" aria-label={`${unsavedAreas} unsaved ${unsavedAreas === 1 ? "area" : "areas"}`} title="Unsaved changes: choose Files > Save">{unsavedAreas}</span>}
    </button>
    {open && <div className="main-layout-top-nav-menu" role="menu">
      {menu.map((entry, index) => entry === "separator"
        ? <hr key={`separator-${index}`} className="main-layout-top-nav-separator" />
        : <button key={entry.label} type="button" role="menuitem" className="main-layout-top-nav-menu-item" onClick={() => {
          setOpen(false);
          onCommand(entry.command);
        }}>
          <Icon name={entry.icon} size={15} />
          <span>{entry.label}</span>
          {entry.command === "save" && unsavedAreas > 0 && <span className="main-layout-unsaved-badge" aria-label={`${unsavedAreas} unsaved areas`}>{unsavedAreas}</span>}
          {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
        </button>)}
    </div>}
  </div>;
}

export default function MainLayoutTopNav({ view, onSelect, connected }: MainLayoutTopNavProps) {
  const navigate = useNavigate();
  const workspaceMode = useWorkspaceMode();
  const showMessageBox = useMessageBox();
  // Which popup is open. Save As needs the project to copy, which comes from the Playground selection.
  const [popup, setPopup] = useState<{ kind: "new"; profiles: ConnectionProfile[] | null } | { kind: "saveAs"; sourceProjectId: string } | { kind: "saveDomainAs"; projectId: string; domainId: string; mode: WorkspaceMode } | { kind: "saveQueryAs"; projectId: string; domainId: string; text: string } | null>(null);
  const [saveNotice, setSaveNotice] = useState<SaveNotice | null>(null);
  const saveNoticeCount = useRef(0);
  const unsavedAreas = useUnsavedAreaCount();

  const showError = (title: string, error: unknown) => showMessageBox({
    eyebrow: "Files",
    title,
    message: error instanceof Error ? error.message : "Something went wrong.",
    actions: [{ value: "ok", label: "OK" }],
  });

  const openProject = async () => {
    if (!isFolderPickerSupported()) {
      await showMessageBox({
        eyebrow: "Files",
        title: "Open is not available",
        message: "Opening a project folder needs a Chromium-based browser.",
        actions: [{ value: "ok", label: "OK" }],
      });
      return;
    }
    try {
      const imported = await openProjectFromDisk();
      if (imported) navigate(projectPlaygroundPath(imported));
    } catch (error) {
      await showError("Open failed", error);
    }
  };

  // Domain and query files are added to the project open in the Playground. The file picker opens synchronously, before any await.
  const requireOpenProject = async (needsDomain: boolean) => {
    const selection = rememberedPlaygroundSelection();
    if (selection && (!needsDomain || selection.domainId)) return selection;
    await showMessageBox({
      eyebrow: "Files",
      title: "Open a project first",
      message: needsDomain ? "Open a domain in the Playground first." : "Open a project in the Playground first.",
      actions: [{ value: "ok", label: "OK" }],
    });
    return null;
  };

  const confirmConflict = async (kind: "domain" | "query", name: string): Promise<ConflictChoice> => {
    const choice = await showMessageBox({
      eyebrow: "Files",
      title: kind === "domain" ? "Domain already exists" : "Query already exists",
      message: `"${name}" already exists in this project. Overwrite it with the file, or skip the file?`,
      actions: [
        { value: "skip", label: "Skip" },
        { value: "overwrite", label: "Overwrite", variant: "danger" },
      ],
    });
    return choice === "overwrite" ? "overwrite" : "skip";
  };

  const showOutcomes = (title: string, outcomes: ImportOutcome[]) => {
    if (outcomes.length === 0) return Promise.resolve("ok");
    return showMessageBox({ eyebrow: "Files", title, message: describeOutcomes(outcomes), actions: [{ value: "ok", label: "OK" }] });
  };

  const openDomains = async () => {
    const selection = await requireOpenProject(false);
    if (!selection) return;
    const files = await pickFiles(".json,application/json");
    if (files.length === 0) return;
    try {
      const outcomes = await importDomainFiles(selection.projectId, files, confirmConflict);
      // Select the first domain that was written, so the URL shows it.
      const written = outcomes.find((outcome) => outcome.domainId);
      if (written?.domainId) {
        notifyWorkspaceDomainsChanged(selection.projectId, written.domainId);
        navigate(playgroundPath(selection.projectId, written.mode ?? workspaceMode, written.domainId));
      }
      // The new domain is already selected; the summary only appears when a file was skipped or failed.
      if (outcomes.some((outcome) => outcome.status === "failed" || outcome.status === "skipped")) await showOutcomes("Import domains", outcomes);
    } catch (error) {
      await showError("Import domains failed", error);
    } finally {
      notifyWorkspaceDomainsChanged(selection.projectId);
    }
  };

  const openQueries = async () => {
    const selection = await requireOpenProject(true);
    if (!selection) return;
    const files = await pickFiles(".oquery,text/plain");
    if (files.length === 0) return;
    try {
      const outcomes = await importQueryFiles(selection.projectId, selection.domainId, files, confirmConflict);
      const written = outcomes.find((outcome) => outcome.queryId);
      if (written?.queryId) navigate(queryUrl(selection.projectId, selection.domainId, written.queryId));
      // The new query is already opened; the summary only appears when a file was skipped or failed.
      if (outcomes.some((outcome) => outcome.status === "failed" || outcome.status === "skipped")) await showOutcomes("Import oQueries", outcomes);
    } catch (error) {
      await showError("Import oQueries failed", error);
    }
  };

  const saveAs = async () => {
    const sourceProjectId = rememberedPlaygroundSelection()?.projectId;
    if (!sourceProjectId) {
      await showMessageBox({
        eyebrow: "Files",
        title: "Nothing to save as",
        message: "Open a project in the Playground first, then use Save As.",
        actions: [{ value: "ok", label: "OK" }],
      });
      return;
    }
    setPopup({ kind: "saveAs", sourceProjectId });
  };

  // Files > Save and Ctrl+S report the outcome in a toast. A new id remounts the toast so a repeated message shows again.
  const saveAndNotify = useCallback(async () => {
    let saved = false;
    try {
      saved = await saveDirtyPages();
    } catch {
      saved = false;
    }
    saveNoticeCount.current += 1;
    setSaveNotice({
      id: saveNoticeCount.current,
      message: saved ? "Saved successfully" : "Save failed",
      isError: !saved,
    });
  }, []);

  const newProject = () => {
    setPopup({ kind: "new", profiles: null });
    getConnectionProfiles()
      .then((profiles) => setPopup((current) => current?.kind === "new" ? { kind: "new", profiles } : current))
      .catch(() => setPopup((current) => current?.kind === "new" ? { kind: "new", profiles: [] } : current));
  };

  const finishSaveAs = async (task: () => Promise<void>, message: string) => {
    setPopup(null);
    try {
      await task();
      saveNoticeCount.current += 1;
      setSaveNotice({ id: saveNoticeCount.current, message, isError: false });
    } catch (error) {
      await showError("Save as failed", error);
    }
  };

  const saveDomainAs = async () => {
    const selection = await requireOpenProject(true);
    if (!selection) return;
    setPopup({ kind: "saveDomainAs", projectId: selection.projectId, domainId: selection.domainId, mode: workspaceMode });
  };

  // Save Query As copies the text of the active OQuery tab in the Playground. SQL tabs publish no text.
  const saveQueryAs = async () => {
    const active = activePlaygroundText();
    if (!active) {
      await showMessageBox({
        eyebrow: "Files",
        title: "Nothing to save as",
        message: "Open an OQuery tab in the Playground first, then choose Save Query As.",
        actions: [{ value: "ok", label: "OK" }],
      });
      return;
    }
    setPopup({ kind: "saveQueryAs", projectId: active.projectId, domainId: active.domainId, text: active.text });
  };

  const runCommand = (command: FileCommand) => {
    if (command === "saveDomainAs") void saveDomainAs();
    else if (command === "saveQueryAs") void saveQueryAs();
    else if (command === "new") newProject();
    else if (command === "open") void openProject();
    else if (command === "openDomains") void openDomains();
    else if (command === "openQueries") void openQueries();
    else if (command === "saveAs") void saveAs();
    else if (command === "save") void saveAndNotify();
    else void reloadPages();
  };

  // Ctrl+S saves from anywhere in the app, not only while the Files menu is open.
  useEffect(() => {
    const saveOnShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      void saveAndNotify();
    };
    document.addEventListener("keydown", saveOnShortcut);
    return () => document.removeEventListener("keydown", saveOnShortcut);
  }, [saveAndNotify]);

  return <>
    <nav className="main-layout-top-nav" aria-label="Main menu">
      {TOP_NAV_ITEMS.map((item) => {
        const active = item.view !== null && item.view === view;
        if (item.menu) return <TopNavDropdown key={item.label} item={item} menu={item.menu} active={active} unsavedAreas={item.showsUnsavedBadge ? unsavedAreas : 0} onSelect={onSelect} onCommand={runCommand} />;
        return <button
          key={item.label}
          type="button"
          className={active ? "active" : ""}
          aria-current={active ? "page" : undefined}
          disabled={item.view === null || (item.requiresConnection === true && !connected)}
          onClick={() => item.view && onSelect(item.view)}
        >
          <Icon name={item.icon} size={16} />
          <span>{item.label}</span>
        </button>;
      })}
    </nav>
    {popup?.kind === "new" && <CreateProjectDialog profiles={popup.profiles} initialProfile={null} onClose={() => setPopup(null)} />}
    {popup?.kind === "saveAs" && <CopyProjectDialog sourceProjectId={popup.sourceProjectId} onClose={() => setPopup(null)} />}
    {popup?.kind === "saveDomainAs" && <NamePrompt
      title="Save domain as"
      label="Domain name"
      initial=""
      confirmLabel="Save"
      onCancel={() => setPopup(null)}
      onConfirm={(name) => void finishSaveAs(async () => {
        const created = await saveDomainCopy(popup.projectId, popup.domainId, popup.mode, name);
        notifyWorkspaceDomainsChanged(popup.projectId, created.id);
        navigate(playgroundPath(popup.projectId, popup.mode, created.id));
      }, `Saved domain "${name}"`)}
    />}
    {popup?.kind === "saveQueryAs" && <NamePrompt
      title="Save query as"
      label="Query name"
      initial=""
      confirmLabel="Save"
      onCancel={() => setPopup(null)}
      onConfirm={(name) => void finishSaveAs(async () => {
        const queryId = await saveQueryCopy(popup.projectId, popup.domainId, name, popup.text);
        if (queryId) navigate(queryUrl(popup.projectId, popup.domainId, queryId));
      }, `Saved query "${name}"`)}
    />}
    {saveNotice && <ToastNotice key={saveNotice.id} message={saveNotice.message} isError={saveNotice.isError} onDismiss={() => setSaveNotice(null)} />}
  </>;
}
