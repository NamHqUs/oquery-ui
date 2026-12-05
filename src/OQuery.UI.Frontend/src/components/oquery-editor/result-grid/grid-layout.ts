// Geometry shared by the renderer, the CSS (through custom properties), and the Monaco view-zone height.
import type { InlineResultMode } from "./grid-types";

export const INLINE_ROW_HEIGHT = 26;
export const INLINE_HEAD_HEIGHT = 34;
export const INLINE_COMPACT_HEAD_HEIGHT = 30;
export const INLINE_COLUMN_HEAD_HEIGHT = 30;
export const INLINE_MASTER_HEIGHT = 28;
export const INLINE_FOOT_HEIGHT = 36;
export const INLINE_SCROLLBAR_SPACE = 12;

export const LOOKUP_PAGE_SIZE = 10;

export type GridLayoutInput = {
  variant: "full" | "compact";
  mode: InlineResultMode;
  collapsed: boolean;
  showTable: boolean;
  // Lines of the SQL or OQuery text a text view shows.
  textLines: number;
  rowCount: number;
  showFilters: boolean;
  hasActions: boolean;
  // Height of the master header row above the column header. Zero when the grid has no masters.
  masterHeight?: number;
  drawerHeight?: number;
  // Height of the delete preview panel, placed below the root grid's rows and action bar. Zero when none is shown.
  previewHeight?: number;
  // The user's cap on the body height. Rows beyond it scroll inside the body. Undefined fits all rows.
  maxBodyHeight?: number;
};

export type GridLayout = { headHeight: number; bodyHeight: number; mainHeight: number; fullMainHeight: number; footHeight: number; height: number; drawerTop: number; previewTop: number };

// The zone is as tall as its content so Data, SQL, and OQuery results do not create an internal vertical scroll.
export function computeGridLayout(input: GridLayoutInput): GridLayout {
  const headHeight = input.variant === "compact" ? INLINE_COMPACT_HEAD_HEIGHT : INLINE_HEAD_HEIGHT;
  // Rows the body shows: the displayed rows, at least one. The body is as tall as its rows.
  const bodyRows = input.mode !== "data"
    ? Math.max(input.textLines, 1)
    : input.showTable ? Math.max(input.rowCount, 1) : 1;
  // The text and grid bodies can scroll horizontally; the reserved space keeps that scrollbar from creating a vertical one.
  const bodyHeight = bodyRows * INLINE_ROW_HEIGHT
    + (input.showTable && input.mode === "data"
      ? (input.masterHeight ?? 0) + INLINE_COLUMN_HEAD_HEIGHT + (input.showFilters ? INLINE_ROW_HEIGHT : 0) + INLINE_SCROLLBAR_SPACE
      : input.mode !== "data" ? INLINE_SCROLLBAR_SPACE : 0);
  const drawer = input.drawerHeight ?? 0;
  // A lookup starts under the root column header, below the master row when the grid has one. A collapsed grid has no header.
  const drawerTop = input.collapsed ? 0 : (input.masterHeight ?? 0) + INLINE_COLUMN_HEAD_HEIGHT;
  // A lookup overlays the rows from under the column header and covers the action bar below them. It never changes the main area or the bar's position.
  const overlayBottom = drawer > 0 ? drawerTop + drawer : 0;
  const fullMainHeight = input.collapsed ? drawer : bodyHeight;
  // A cap never hides the lookup overlay, because the zone grows to the overlay's bottom below.
  const mainHeight = input.collapsed || input.maxBodyHeight === undefined
    ? fullMainHeight
    : Math.min(fullMainHeight, input.maxBodyHeight);
  const footHeight = !input.collapsed && input.hasActions ? INLINE_FOOT_HEIGHT : 0;
  // A full grid has a 1px border on each side; a compact grid sits borderless inside its drawer.
  const border = input.variant === "full" ? 2 : 0;
  // The zone grows only when the overlay reaches below the rows and the action bar.
  const contentHeight = Math.max(mainHeight + footHeight, overlayBottom);
  const previewHeight = input.previewHeight ?? 0;
  // The preview panel sits under the content, measured from the top of the zone (below the toolbar).
  const previewTop = headHeight + contentHeight;
  return { headHeight, bodyHeight, mainHeight, fullMainHeight, footHeight, height: previewTop + previewHeight + border, drawerTop, previewTop };
}
