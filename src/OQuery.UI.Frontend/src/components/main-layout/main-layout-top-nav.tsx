import Icon, { type IconName } from "../shared/icon/icon";
import { CUSTOM_FUNCTIONS_PATH, DOCUMENTATION_PATH, databaseExplorerPath, type WorkspaceView } from "./main-layout";
import { domainDiagramPath } from "../domains/domain-routes";
import { rememberedPlaygroundPath, rememberedPlaygroundSelection } from "../playground/playground-memory";

export const WORKSPACE_PATH = "/projects";

// Maps a top-menu view to the route it opens. Shared by every page that renders the top menu.
export function pathForTopNavView(view: WorkspaceView): string {
  if (view === "workspace") return WORKSPACE_PATH;
  if (view === "docs") return DOCUMENTATION_PATH;
  if (view === "functions") return CUSTOM_FUNCTIONS_PATH;
  if (view === "explorer") return databaseExplorerPath(rememberedPlaygroundSelection()?.projectId ?? "");
  if (view === "diagram") {
    const selection = rememberedPlaygroundSelection();
    return selection ? domainDiagramPath(selection.projectId, selection.domainId) : WORKSPACE_PATH;
  }
  return rememberedPlaygroundPath() ?? WORKSPACE_PATH;
}

// A null view means the item has no destination yet; it is rendered but disabled.
type TopNavItem = { label: string; icon: IconName; view: WorkspaceView | null };

export const TOP_NAV_ITEMS: TopNavItem[] = [
  { label: "Files", icon: "folder", view: "workspace" },
  { label: "Playground", icon: "play", view: "playground" },
  { label: "SQL", icon: "database", view: null },
  { label: "Metadata", icon: "schema", view: "diagram" },
  { label: "Function definitions", icon: "function", view: "functions" },
  { label: "Docs", icon: "file-text", view: "docs" },
];

type MainLayoutTopNavProps = {
  // Null on pages that are not one of the menu views (for example the home page), so no item is highlighted.
  view: WorkspaceView | null;
  onSelect: (view: WorkspaceView) => void;
};

export default function MainLayoutTopNav({ view, onSelect }: MainLayoutTopNavProps) {
  return <nav className="main-layout-top-nav" aria-label="Main menu">
    {TOP_NAV_ITEMS.map((item) => {
      const active = item.view !== null && item.view === view;
      return <button
        key={item.label}
        type="button"
        className={active ? "active" : ""}
        aria-current={active ? "page" : undefined}
        disabled={item.view === null}
        onClick={() => item.view && onSelect(item.view)}
      >
        <Icon name={item.icon} size={16} />
        <span>{item.label}</span>
      </button>;
    })}
  </nav>;
}
