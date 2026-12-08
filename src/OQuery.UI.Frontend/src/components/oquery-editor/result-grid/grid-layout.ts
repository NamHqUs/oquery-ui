// Geometry shared by the renderer, the CSS (through custom properties), and the Monaco view-zone height.
import type { InlineResultMode } from "./grid-types";

export const INLINE_ROW_HEIGHT = 26;
export const INLINE_HEAD_HEIGHT = 34;
export const INLINE_COMPACT_HEAD_HEIGHT = 30;
export const INLINE_COLUMN_HEAD_HEIGHT = 30;
export const INLINE_MASTER_HEIGHT = 28;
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
  // Height of the master header row above the column header. Zero when the grid has no masters.
  masterHeight?: number;
  // Height of the open Detail Section, placed below the root grid's rows and action bar. Zero when none is open.
  detailHeight?: number;
  // The user's cap on the body height. Rows beyond it scroll inside the body. Undefined fits all rows.
  maxBodyHeight?: number;
};

export type GridLayout = { headHeight: number; bodyHeight: number; mainHeight: number; fullMainHeight: number; height: number; drawerTop: number; detailTop: number };

// The smallest body a lookup keeps: its column header and three rows. A lookup overlays the Detail Section rather than shrink below it.
export const LOOKUP_MIN_BODY_HEIGHT = INLINE_COLUMN_HEAD_HEIGHT + 3 * INLINE_ROW_HEIGHT + INLINE_SCROLLBAR_SPACE;

// The body cap of a lookup drawer: the room from its top to the root grid's bottom, less the drawer's own title bar.
// The result never falls below the smallest body, so a short root grid still shows a few lookup rows.
export function lookupBodyCap(room: number): number {
  return Math.max(LOOKUP_MIN_BODY_HEIGHT, room - INLINE_COMPACT_HEAD_HEIGHT);
}

// The zone is as tall as its content so Data, SQL, and OQuery results do not create an internal vertical scroll.
// A lookup does not take part: it overlays the rows and never changes the zone's height.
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
  // A lookup starts under the root column header, below the master row when the grid has one. A collapsed grid has no header.
  const drawerTop = input.collapsed ? 0 : (input.masterHeight ?? 0) + INLINE_COLUMN_HEAD_HEIGHT;
  const fullMainHeight = input.collapsed ? 0 : bodyHeight;
  const mainHeight = input.collapsed || input.maxBodyHeight === undefined
    ? fullMainHeight
    : Math.min(fullMainHeight, input.maxBodyHeight);
  // A full grid has a 1px border on each side; a compact grid sits borderless inside its drawer.
  const border = input.variant === "full" ? 2 : 0;
  const detailHeight = input.detailHeight ?? 0;
  // The Detail Section sits under the content, measured from the top of the zone (below the toolbar).
  const detailTop = headHeight + mainHeight;
  return { headHeight, bodyHeight, mainHeight, fullMainHeight, height: detailTop + detailHeight + border, drawerTop, detailTop };
}
