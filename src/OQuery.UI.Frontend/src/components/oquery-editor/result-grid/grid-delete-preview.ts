import type { ResultGridDeleteNode, ResultGridDeletePreviewEntity } from "../../../services/result-grid-service";
import { button, el } from "./grid-dom";
import { mountCascadeDiagram, type CascadeDiagram } from "./grid-delete-diagram";
import { buildCascadeData, buildCascadePaths, createCascadeDataState, type CascadeDataState } from "./grid-delete-data";
import { INLINE_COLUMN_HEAD_HEIGHT, INLINE_ROW_HEIGHT } from "./grid-layout";

// The delete preview's state as the page holds it. The editor shows it under the root grid of `contextName`.
export type InlineDeletePreviewState = {
  contextName: string;
  selectedCount: number;
  entities: ResultGridDeletePreviewEntity[];
  // The cascade as the server walked it: one root per selected row, with children along each relation.
  tree: ResultGridDeleteNode[];
  totalRows: number;
  // Set while the confirmed delete runs. The buttons are disabled and the text replaces the summary.
  progress: string;
};

export type InlineDeletePreview = { node: HTMLElement; height: number };

export type InlineDeletePreviewOptions = InlineDeletePreviewState & {
  // The height the user dragged the panel to. Undefined uses DELETE_PREVIEW_DEFAULT_HEIGHT.
  height?: number;
  diagram: CascadeDiagram;
  // Starts a drag of the top edge; the zone moves the boundary between the grid body and this panel.
  onResizeStart: (event: PointerEvent) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export type CascadeView = "diagram" | "data";

export const DELETE_PREVIEW_DEFAULT_HEIGHT = 300;
export const DELETE_PREVIEW_MIN_HEIGHT = 160;
export const DELETE_PREVIEW_MAX_HEIGHT = 640;
// The grid body keeps its column header and one row while the panel is dragged up.
export const DELETE_PREVIEW_MIN_BODY_HEIGHT = INLINE_COLUMN_HEAD_HEIGHT + INLINE_ROW_HEIGHT;

export function clampDeletePreviewHeight(height: number): number {
  return Math.round(Math.min(DELETE_PREVIEW_MAX_HEIGHT, Math.max(DELETE_PREVIEW_MIN_HEIGHT, height)));
}

// The top edge is the boundary between the grid body and the panel. Dragging it up by `dragUp` grows the panel and shrinks the
// body by the same amount, so the edge follows the pointer. The body stays between its minimum and its full height, and the
// panel between its limits; the drag stops where either reaches its limit.
export function splitCascadeHeights(start: { preview: number; body: number; fullBody: number }, dragUp: number): { preview: number; body: number } {
  const lower = Math.max(DELETE_PREVIEW_MIN_HEIGHT - start.preview, start.body - start.fullBody);
  const upper = Math.min(DELETE_PREVIEW_MAX_HEIGHT - start.preview, start.body - DELETE_PREVIEW_MIN_BODY_HEIGHT);
  const delta = Math.min(Math.max(dragUp, lower), Math.max(lower, upper));
  return { preview: start.preview + delta, body: start.body - delta };
}

// Shows the cascade under the root grid: a Diagram of the entities with their deleted-record counts, and a Data view
// with the Relation Tree on the left and the records of the selected path on the right. A drag on the top edge resizes it.
// The diagram and the view choice belong to one cascade (its tree), so a splitter drag keeps them while the zone rebuilds.
export function buildDeletePreview(options: InlineDeletePreviewOptions): InlineDeletePreview {
  const { entities, progress } = options;
  const height = clampDeletePreviewHeight(options.height ?? DELETE_PREVIEW_DEFAULT_HEIGHT);
  const session = sessionOf(options.tree, options.diagram);
  const paths = buildCascadePaths(options.tree);

  const node = el("div", "query-oquery-inline-delete-preview");
  node.setAttribute("role", "region");
  node.setAttribute("aria-label", "Cascade delete preview");
  node.style.height = `${height}px`;
  node.append(splitterFor(options.onResizeStart));

  const totalText = `${options.totalRows} record${options.totalRows === 1 ? "" : "s"} across ${entities.length} table${entities.length === 1 ? "" : "s"}`;
  const selectedText = `${options.selectedCount} selected row${options.selectedCount === 1 ? "" : "s"}`;
  const head = el("div", "query-oquery-inline-delete-head");
  head.append(el("strong", "", "Review cascade delete"), el("span", "query-oquery-inline-delete-summary", progress || `This will delete ${totalText}, starting from ${selectedText}.`));
  head.append(el("span", "query-oquery-inline-spacer"));

  const body = el("div", "query-oquery-inline-delete-body");
  const showView = (view: CascadeView) => {
    session.view = view;
    for (const toggle of toggles) {
      const active = toggle.dataset.view === view;
      toggle.classList.toggle("is-active", active);
      toggle.setAttribute("aria-selected", String(active));
    }
    body.replaceChildren(view === "diagram" ? diagramViewOf(session) : buildCascadeData(paths, entities, session.data));
  };
  const toggles = (["diagram", "data"] as const).map((view) => {
    const toggle = button({
      className: "query-oquery-inline-delete-view",
      label: view === "diagram" ? "Diagram view" : "Data view",
      text: view === "diagram" ? "Diagram" : "Data",
      onClick: () => showView(view),
    });
    toggle.dataset.view = view;
    toggle.setAttribute("role", "tab");
    return toggle;
  });
  const viewTabs = el("div", "query-oquery-inline-delete-views");
  viewTabs.setAttribute("role", "tablist");
  viewTabs.setAttribute("aria-label", "Cascade view");
  viewTabs.append(...toggles);
  head.append(viewTabs);
  showView(session.view);

  const foot = el("div", "query-oquery-inline-delete-foot");
  if (!progress) foot.append(button({ className: "button secondary", label: "Cancel", text: "Cancel", onClick: options.onCancel }));
  foot.append(button({ className: "button danger", label: "Delete all", text: progress || "Delete all", disabled: Boolean(progress), onClick: options.onConfirm }));

  node.append(head, body, foot);
  return { node, height };
}

type CascadeSession = { view: CascadeView; diagramHost?: HTMLElement; data: CascadeDataState };
const sessions = new WeakMap<object, CascadeSession>();

function sessionOf(tree: ResultGridDeleteNode[], diagram: CascadeDiagram): CascadeSession {
  let session = sessions.get(tree);
  if (!session) {
    session = { view: "diagram", data: createCascadeDataState() };
    sessions.set(tree, session);
  }
  if (!session.diagramHost) session.diagramHost = mountCascadeDiagram(diagram);
  return session;
}

function diagramViewOf(session: CascadeSession): HTMLElement {
  const view = el("div", "query-oquery-inline-delete-canvas");
  view.append(session.diagramHost!);
  return view;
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
