import type { ResultGridDeleteEntity, ResultGridDeleteNode } from "../../../services/result-grid-service";
import { button, el } from "./grid-dom";
import { deletedOnly, mountCascadeDiagram, type CascadeDiagram } from "./grid-delete-diagram";
import { buildCascadeData, buildCascadePaths, createCascadeDataState, type CascadeDataState } from "./grid-delete-tree";
import { type CascadeRecordsLoader, cascadeHierarchyOf } from "./grid-delete-records";
import { INLINE_COLUMN_HEAD_HEIGHT, INLINE_ROW_HEIGHT } from "./grid-layout";

// The delete preview's state as the page holds it. The editor shows it under the root grid of `contextName`.
export type InlineDeletePreviewState = {
  contextName: string;
  selectedCount: number;
  // The deleted-record count per entity.
  entities: ResultGridDeleteEntity[];
  // The cascade as the server walked it: one root per selected row, with children along each relation.
  tree: ResultGridDeleteNode[];
  totalRows: number;
  // Set while the confirmed delete runs. The buttons are disabled and the text replaces the summary.
  progress: string;
  // Reads one page of a path's records from the server, bound to the project and domain.
  loadRecords: CascadeRecordsLoader;
};

export type InlineDeletePreview = { node: HTMLElement; height: number };

export type InlineDeletePreviewOptions = InlineDeletePreviewState & {
  // The height the splitter under the panel set. Undefined uses DELETE_PREVIEW_DEFAULT_HEIGHT.
  height?: number;
  diagram: CascadeDiagram;
  // Starts a drag of the top edge; the zone moves the boundary between the grid body and this panel.
  onResizeStart: (event: PointerEvent) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export type CascadeView = "diagram" | "data";
// "deleted" shows only the entities with deleted records (the default); "all" shows every domain entity.
export type CascadeDiagramMode = "all" | "deleted";

export const DELETE_PREVIEW_DEFAULT_HEIGHT = 300;
export const DELETE_PREVIEW_MIN_HEIGHT = 160;
// The grid body keeps its column header and one row while the panel's top edge is dragged up.
export const DELETE_PREVIEW_MIN_BODY_HEIGHT = INLINE_COLUMN_HEAD_HEIGHT + INLINE_ROW_HEIGHT;

// The panel has no upper limit; the grid body's minimum height is what stops a drag of the top edge.
export function clampDeletePreviewHeight(height: number): number {
  return Math.round(Math.max(DELETE_PREVIEW_MIN_HEIGHT, height));
}

// Shows the cascade under the root grid: a Diagram of the entities with their deleted-record counts, and a Data view
// with the Relation Tree on the left and the records of the selected path on the right. The top edge moves the panel with
// the grid body; the splitter under the panel sets its height.
// The diagram, its mode, and the view choice belong to one cascade (its tree), so a splitter drag keeps them while the zone rebuilds.
export function buildDeletePreview(options: InlineDeletePreviewOptions): InlineDeletePreview {
  const { entities, progress } = options;
  const height = clampDeletePreviewHeight(options.height ?? DELETE_PREVIEW_DEFAULT_HEIGHT);
  const session = sessionOf(options.tree);
  const paths = buildCascadePaths(options.tree);
  const hierarchy = cascadeHierarchyOf(options.tree);

  const node = el("div", "query-oquery-inline-delete-preview");
  node.setAttribute("role", "region");
  node.setAttribute("aria-label", "Cascade delete preview");
  node.style.height = `${height}px`;
  node.append(splitterFor(options.onResizeStart));

  // The cascade reaches entities with no records to delete too; only tables with records count, as in the "Deleted only" diagram.
  const tableCount = entities.filter((entity) => entity.count > 0).length;
  const totalText = `${options.totalRows} record${options.totalRows === 1 ? "" : "s"} · ${tableCount} table${tableCount === 1 ? "" : "s"}`;
  const head = el("div", "query-oquery-inline-delete-head");
  head.append(el("strong", "", "Explore Relations"), el("span", "query-oquery-inline-delete-summary", progress || totalText));
  head.append(el("span", "query-oquery-inline-spacer"));

  const body = el("div", "query-oquery-inline-delete-body");
  const showView = (view: CascadeView) => {
    session.view = view;
    for (const toggle of toggles) {
      const active = toggle.dataset.view === view;
      toggle.setAttribute("aria-pressed", String(active));
    }
    body.replaceChildren(view === "diagram" ? diagramViewOf(session, options.diagram) : buildCascadeData(paths, session.data, options.loadRecords, hierarchy));
  };
  const toggles = (["diagram", "data"] as const).map((view) => {
    const toggle = button({
      className: "query-oquery-inline-mode",
      label: view === "diagram" ? "Diagram view" : "Data view",
      text: view === "diagram" ? "Diagram" : "Data",
      onClick: () => showView(view),
    });
    toggle.dataset.view = view;
    return toggle;
  });
  const viewTabs = el("div", "query-oquery-inline-delete-views query-oquery-inline-modes");
  viewTabs.setAttribute("role", "group");
  viewTabs.setAttribute("aria-label", "Cascade view");
  viewTabs.append(...toggles);
  head.prepend(viewTabs);
  showView(session.view);

  const actions = el("div", "query-oquery-inline-delete-actions");
  if (!progress) actions.append(button({ className: "button secondary", label: "Cancel", text: "Cancel", iconName: "close", iconSize: 13, onClick: options.onCancel }));
  actions.append(button({ className: "button danger", label: "Delete all", text: progress || "Delete all", iconName: "trash", iconSize: 13, disabled: Boolean(progress), onClick: options.onConfirm }));
  head.append(actions);

  node.append(head, body);
  return { node, height };
}

type CascadeSession = { view: CascadeView; mode: CascadeDiagramMode; diagramHosts: Partial<Record<CascadeDiagramMode, HTMLElement>>; data: CascadeDataState };
const sessions = new WeakMap<object, CascadeSession>();

function sessionOf(tree: ResultGridDeleteNode[]): CascadeSession {
  let session = sessions.get(tree);
  if (!session) {
    session = { view: "diagram", mode: "deleted", diagramHosts: {}, data: createCascadeDataState() };
    sessions.set(tree, session);
  }
  return session;
}

// Each mode mounts its diagram once, so switching modes keeps the diagram's own layout state.
function diagramViewOf(session: CascadeSession, diagram: CascadeDiagram): HTMLElement {
  const view = el("div", "query-oquery-inline-delete-canvas");
  view.append(diagramHostOf(session, diagram));
  return view;
}

// The toggle swaps the host inside its own canvas, so it does not depend on which panel build is attached.
function diagramHostOf(session: CascadeSession, diagram: CascadeDiagram): HTMLElement {
  if (!session.diagramHosts[session.mode]) {
    const deletedOnlyMode = session.mode === "deleted";
    session.diagramHosts[session.mode] = mountCascadeDiagram(deletedOnlyMode ? deletedOnly(diagram) : diagram, {
      deletedOnly: deletedOnlyMode,
      onToggle: (anchor) => {
        session.mode = deletedOnlyMode ? "all" : "deleted";
        anchor.closest(".query-oquery-inline-delete-canvas")?.replaceChildren(diagramHostOf(session, diagram));
      },
    });
  }
  return session.diagramHosts[session.mode]!;
}

function splitterFor(onResizeStart: (event: PointerEvent) => void): HTMLElement {
  const splitter = el("div", "query-oquery-inline-delete-splitter");
  splitter.setAttribute("role", "separator");
  splitter.setAttribute("aria-orientation", "horizontal");
  splitter.setAttribute("aria-label", "Resize cascade delete preview");
  splitter.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    onResizeStart(event);
  });
  return splitter;
}

