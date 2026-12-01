// Geometry shared by the renderer, the CSS (through custom properties), and the Monaco view-zone height.
export const INLINE_ROW_HEIGHT = 26;
export const INLINE_HEAD_HEIGHT = 34;
export const INLINE_COMPACT_HEAD_HEIGHT = 30;
export const INLINE_COLUMN_HEAD_HEIGHT = 30;
export const INLINE_FOOT_HEIGHT = 30;
export const INLINE_MAX_ROWS = 20;
export const INLINE_SCROLLBAR_SPACE = 12;

export const LOOKUP_PAGE_SIZE = 10;
export const LOOKUP_HEAD_HEIGHT = 36;
export const LOOKUP_TABS_HEIGHT = 32;
// The drawer is as tall as a compact grid showing one full lookup page.
export const LOOKUP_DRAWER_HEIGHT = LOOKUP_HEAD_HEIGHT + LOOKUP_TABS_HEIGHT + INLINE_COMPACT_HEAD_HEIGHT
  + INLINE_COLUMN_HEAD_HEIGHT + LOOKUP_PAGE_SIZE * INLINE_ROW_HEIGHT + INLINE_SCROLLBAR_SPACE;

export type GridLayoutInput = {
  variant: "full" | "compact";
  mode: "data" | "sql";
  collapsed: boolean;
  showTable: boolean;
  sqlLines: number;
  rowCount: number;
  showFilters: boolean;
  hasActions: boolean;
  drawerHeight?: number;
};

export type GridLayout = { headHeight: number; bodyHeight: number; mainHeight: number; footHeight: number; height: number };

// The zone is as tall as its content, capped at INLINE_MAX_ROWS; longer grids scroll inside the body.
export function computeGridLayout(input: GridLayoutInput): GridLayout {
  const headHeight = input.variant === "compact" ? INLINE_COMPACT_HEAD_HEIGHT : INLINE_HEAD_HEIGHT;
  const bodyRows = input.mode === "sql"
    ? Math.min(Math.max(input.sqlLines, 1), INLINE_MAX_ROWS)
    : input.showTable ? Math.min(Math.max(input.rowCount, 1), INLINE_MAX_ROWS) : 1;
  const bodyHeight = bodyRows * INLINE_ROW_HEIGHT
    + (input.showTable && input.mode === "data"
      ? INLINE_COLUMN_HEAD_HEIGHT + (input.showFilters ? INLINE_ROW_HEIGHT : 0) + INLINE_SCROLLBAR_SPACE
      : 0);
  const drawer = input.drawerHeight ?? 0;
  const mainHeight = input.collapsed ? drawer : Math.max(bodyHeight, drawer);
  const footHeight = !input.collapsed && input.hasActions ? INLINE_FOOT_HEIGHT : 0;
  // A full grid has a 1px border on each side; a compact grid sits borderless inside its drawer.
  const border = input.variant === "full" ? 2 : 0;
  return { headHeight, bodyHeight, mainHeight, footHeight, height: headHeight + mainHeight + footHeight + border };
}
