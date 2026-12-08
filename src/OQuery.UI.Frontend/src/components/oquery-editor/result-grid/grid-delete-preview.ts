import type { ResultGridDeleteEntity, ResultGridDeleteNode } from "../../../services/result-grid-service";
import { button, el } from "./grid-dom";
import { deletedOnly, mountCascadeDiagram, type CascadeDiagram } from "./grid-delete-diagram";
import { buildCascadeData, buildCascadePaths, createCascadeDataState, type CascadeDataState } from "./grid-delete-tree";
import { type CascadeRecordsLoader, cascadeHierarchyOf } from "./grid-delete-records";
import { buildDetailSection, DETAIL_DEFAULT_HEIGHT, type DetailSection } from "./grid-detail-section";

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
  // Explore Relations: the related rows are shown read-only, so the panel has no Delete all action.
  exploreOnly?: boolean;
  // Reads one page of a path's records from the server, bound to the project and domain.
  loadRecords: CascadeRecordsLoader;
};

export type InlineDeletePreview = { node: HTMLElement; height: number };

export type InlineDeletePreviewOptions = InlineDeletePreviewState & {
  // The height the Detail Section's bottom splitter set. Undefined uses DETAIL_DEFAULT_HEIGHT.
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

// Shows the cascade under the root grid: a Diagram of the entities with their deleted-record counts, and a Data view
// with the Relation Tree on the left and the records of the selected path on the right. The shared Detail Section
// supplies the frame: its top edge moves the panel with the grid body and its bottom splitter sets the height.
// The diagram, its mode, and the view choice belong to one cascade (its tree), so a splitter drag keeps them while the zone rebuilds.
export function buildDeletePreview(options: InlineDeletePreviewOptions): InlineDeletePreview {
  const { entities, progress } = options;
  const session = sessionOf(options.tree);
  const paths = buildCascadePaths(options.tree);
  const hierarchy = cascadeHierarchyOf(options.tree);

  // The cascade reaches entities with no records to delete too; only tables with records count, as in the "Deleted only" diagram.
  const tableCount = entities.filter((entity) => entity.count > 0).length;
  const totalText = `${options.totalRows} record${options.totalRows === 1 ? "" : "s"} · ${tableCount} table${tableCount === 1 ? "" : "s"}`;

  // The close icon is hidden while the delete runs, as the Cancel button was. Explore Relations has no delete action.
  const actions = options.exploreOnly ? [] : [button({ className: "button danger", label: "Delete all", text: progress || "Delete all", iconName: "trash", iconSize: 13, disabled: Boolean(progress), onClick: options.onConfirm })];

  let section: DetailSection;
  const showView = (view: CascadeView) => {
    session.view = view;
    section.body.replaceChildren(view === "diagram" ? diagramViewOf(session, options.diagram) : buildCascadeData(paths, session.data, options.loadRecords, hierarchy));
  };
  section = buildDetailSection({
    kind: "relations",
    title: "Explore Relations",
    summary: progress || totalText,
    ariaLabel: "Cascade delete preview",
    height: options.height ?? DETAIL_DEFAULT_HEIGHT,
    switcher: {
      label: "Cascade view",
      active: session.view,
      options: [
        { value: "diagram", text: "Diagram", title: "Diagram view" },
        { value: "data", text: "Data", title: "Data view" },
      ],
      onChange: showView,
    },
    actions,
    onClose: progress ? undefined : options.onCancel,
    onResizeStart: options.onResizeStart,
  });
  showView(session.view);
  return { node: section.node, height: section.height };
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

