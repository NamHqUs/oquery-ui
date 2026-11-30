import type { GridSort, QueryResult } from "../../services/dynamic-query-service";
import type { LookupTarget } from "./lookup-projection";
import "./oquery-inline-result.css";

// The OQuery text a run executed. Its SQL is generated only when the user opens the SQL view.
export type InlineSqlSource = { text: string; context?: string; columnFilters?: Record<string, string>; sorts?: GridSort[] };

// Inline results are keyed by OQuery context name and stay until cleared or replaced by another run of that context.
export type InlineQueryResult = {
  status: "loading" | "succeeded" | "failed";
  result: QueryResult | null;
  sql: string | null;
  sqlSource?: InlineSqlSource;
  sqlLoading?: boolean;
  error: string;
  selectedQueryText?: string;
};

export const INLINE_ROW_HEIGHT = 26;
export const INLINE_HEAD_HEIGHT = 34;
export const INLINE_MAX_ROWS = 20;
const INLINE_COLUMN_HEAD_HEIGHT = 30;
const INLINE_FOOT_HEIGHT = 28;
const INLINE_SCROLLBAR_SPACE = 20;
const INLINE_MAX_COLUMN_CHARS = 48;
// Padding and icon room each cell needs around its content. Header cells pad 6px per side; value cells also hold
// an input with 4px side padding and a 1px border on each side.
const HEADER_CHROME_PX = 12;
const VALUE_CHROME_PX = 22;
const ATTACH_ICON_CHROME_PX = 24;
// Header labels use a proportional UI font: 11px for the name and 10px for the sort indicator, with 4px before it.
const HEADER_FONT = "11px Manrope, sans-serif";
const SORT_INDICATOR_FONT = "10px Manrope, sans-serif";
const SORT_INDICATOR_GAP_PX = 4;
// Used only when no canvas is available to measure text.
const HEADER_FALLBACK_CH_PER_CHAR = 0.8;

let measureContext: CanvasRenderingContext2D | null | undefined;

function measureTextPx(text: string, font: string): number | null {
  if (measureContext === undefined) measureContext = document.createElement("canvas").getContext("2d");
  if (!measureContext) return null;
  measureContext.font = font;
  return measureContext.measureText(text).width;
}

// The header's width as a CSS length: its measured text, plus the sort indicator when the column is sorted.
const SVG_NS = "http://www.w3.org/2000/svg";

// Always rendered in the header; unsorted shows both arrows dimmed, sorted shows the active direction.
function buildSortIcon(direction: "asc" | "desc" | null, rank: number | null): HTMLSpanElement {
  const icon = document.createElement("span");
  icon.className = "query-oquery-inline-sort";
  icon.dataset.sort = direction ?? "none";
  icon.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 10 12");
  svg.setAttribute("width", "8");
  svg.setAttribute("height", "10");
  const path = document.createElementNS(SVG_NS, "path");
  const up = "M5 0 L9.5 5 H0.5 Z";
  const down = "M5 12 L0.5 7 H9.5 Z";
  path.setAttribute("d", direction === "asc" ? up : direction === "desc" ? down : `${up} ${down}`);
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  icon.append(svg);
  if (rank !== null) {
    const badge = document.createElement("sup");
    badge.className = "query-oquery-inline-sort-rank";
    badge.textContent = String(rank);
    icon.append(badge);
  }
  return icon;
}

function headerCssWidth(label: string, sortIndicator: string | null): string {
  const textPx = measureTextPx(label, HEADER_FONT);
  const indicatorPx = sortIndicator === null ? 0 : (measureTextPx(sortIndicator, SORT_INDICATOR_FONT) ?? 0) + SORT_INDICATOR_GAP_PX;
  if (textPx === null) return `min(${(label.length + (sortIndicator?.length ?? 0)) * HEADER_FALLBACK_CH_PER_CHAR}ch, ${INLINE_MAX_COLUMN_CHARS}ch)`;
  return `min(${textPx + indicatorPx}px, ${INLINE_MAX_COLUMN_CHARS}ch)`;
}

// The column is as wide as the wider of its header (text, padding, and optional attach icon) and its widest value.
export function fittedColumnWidth(header: string, valueChars: number, headerIconChrome = 0): string {
  return `max(${header} + ${HEADER_CHROME_PX + headerIconChrome}px, ${valueChars}ch + ${VALUE_CHROME_PX}px)`;
}

// One color per relation, in order of first appearance. Red is avoided because it marks errors.
export const RELATION_COLORS = ["#fbbf24", "#34d399", "#f472b6", "#67e8f9", "#c4b5fd"];

export type InlineResultMode = "data" | "sql";
export type InlineResultView = { node: HTMLElement; height: number; header?: HTMLElement };
// A null value is a database NULL; it is what a Boolean editor's NULL state and a cleared datetime produce.
export type InlineCellChange = {
  rowIndex: number;
  column: string;
  value: string | null;
  originalValue: string | null;
  keyValues: Record<string, string>;
  rowValues: Record<string, string>;
};
export type InlineRowSelection = { rowIndex: number; keyValues: Record<string, string> };
export type InlineLookupOptions = {
  targetFor: (column: string) => LookupTarget | null;
  onOpen: (column: string, target: LookupTarget) => void;
};
// The lookup panel is part of the result zone, below the grid header. It stays visible when the rows are collapsed.
export type InlineLookupPanel = { node: HTMLElement; height: number; rootColumn: string };
// An embedded grid browses a lookup entity inside a lookup panel. It is read-only, has no Data/SQL toggle or row selection,
// and each header offers an attach icon. `expressionFor` gives the projection expression of a column, such as School.Name.
export type InlineEmbeddedOptions = {
  title: string;
  attachedColumns: string[];
  expressionFor: (column: string) => string;
  onToggleAttach: (expression: string, attached: boolean) => void;
};

// Header click cycles one column: unsorted -> ascending -> descending -> unsorted. Shift adds the column
// to the sort keys instead, and an additive click on a sorted column keeps its place in the priority order.
export function nextGridSorts(current: GridSort[], column: string, additive: boolean): GridSort[] {
  const existing = current.find((sort) => sort.column === column);
  const next: GridSort | null = !existing
    ? { column, descending: false }
    : existing.descending
      ? null
      : { column, descending: true };
  if (!additive) return next ? [next] : [];
  if (!existing) return [...current, { column, descending: false }];
  if (next) return current.map((sort) => (sort.column === column ? next : sort));
  return current.filter((sort) => sort.column !== column);
}

const pendingChanges = new Map<string, Map<string, InlineCellChange>>();
const viewsWithChangedOnly = new Map<string, boolean>();
const viewsWithFilters = new Map<string, boolean>();
const selectedRows = new Map<string, Map<number, InlineRowSelection>>();
// Column widths the user dragged, keyed by context and column, so a rebuilt grid keeps them.
const resizedColumnWidths = new Map<string, number>();
const automaticColumnWidths = new Map<string, { header: string; value: number }>();
const MIN_COLUMN_WIDTH = 80;
const DATETIME_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function widthKey(contextName: string, column: string): string {
  return `${contextName}\u0000${column}`;
}

// The value a cell edits, in the form its editor produces: "true", "false", or null for Boolean; a datetime-local value for Datetime; text otherwise.
function editValueOf(type: string, raw: string | null): string | null {
  if (type === "Boolean") return raw === null ? null : raw.toLowerCase() === "true" ? "true" : "false";
  if (type === "Datetime") return raw === null ? null : toDateTimeLocal(raw);
  return raw ?? "";
}

// Turns a server datetime such as "1/1/1993 12:00:00 AM" into the value a datetime-local input takes. Seconds are omitted when zero, as the input itself reports them. Unparsed text is returned as is.
function toDateTimeLocal(text: string): string {
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  const pad = (value: number) => String(value).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const seconds = date.getSeconds() === 0 ? "" : `:${pad(date.getSeconds())}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${time}${seconds}`;
}

// Boolean cells show a checkbox with three states: NULL (indeterminate) -> true -> false -> NULL.
function buildCellEditor(type: string, label: string, edit: string | null, commit: (next: string | null) => void): HTMLElement {
  if (type === "Boolean") {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "query-oquery-inline-cell-check";
    box.checked = edit === "true";
    box.indeterminate = edit === null;
    box.title = edit === null ? "NULL" : edit === "true" ? "True" : "False";
    box.setAttribute("aria-label", label);
    // The click is cancelled because the commit redraws the grid with the cycled state.
    box.addEventListener("click", (event) => {
      event.preventDefault();
      commit(edit === null ? "true" : edit === "true" ? "false" : null);
    });
    return box;
  }
  const input = document.createElement("input");
  const dateTime = type === "Datetime" && (edit === null || DATETIME_LOCAL.test(edit));
  input.type = dateTime ? "datetime-local" : "text";
  input.className = "query-oquery-inline-cell-input";
  input.value = edit ?? "";
  input.title = edit ?? "NULL";
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () => commit(type === "Datetime" && input.value === "" ? null : input.value));
  return input;
}

// The drag in progress, if any. Starting another drag, or fitting a column, ends it first.
let endActiveColumnResize: (() => void) | null = null;
// Pointer movement below this distance (in px) is a click, not a resize.
const COLUMN_DRAG_START_PX = 8;

// Dragging a header's right edge sets that column's width. The table widens to fit, and the width is kept for later rebuilds.
function startColumnResize(event: MouseEvent, table: HTMLTableElement, contextName: string, column: string, col: HTMLTableColElement, startWidth: number, grip: HTMLElement) {
  event.preventDefault();
  event.stopPropagation();
  endActiveColumnResize?.();
  const startX = event.clientX;
  const originalColWidth = col.style.width;
  const originalTableWidth = table.style.width;
  const startTableWidth = table.getBoundingClientRect().width;
  let width = startWidth;
  let dragging = false;
  const apply = () => {
    col.style.width = `${width}px`;
    grip.setAttribute("aria-valuenow", String(width));
  };
  const move = (moveEvent: MouseEvent) => {
    // A release outside the window can be missed, so a move with no button pressed ends the drag.
    if (moveEvent.buttons === 0) {
      end();
      return;
    }
    const delta = moveEvent.clientX - startX;
    if (!dragging && Math.abs(delta) < COLUMN_DRAG_START_PX) return;
    dragging = true;
    // The column never jumps to the minimum width on its first step, so a small drag stays near its width.
    width = Math.max(Math.min(MIN_COLUMN_WIDTH, startWidth), Math.round(startWidth + delta));
    // Grow the table by the same amount as the column. Keeping an explicit width prevents
    // fixed-layout tables from redistributing the extra space across every column.
    table.style.width = `${startTableWidth + width - startWidth}px`;
    // Apply each pointer position immediately so the grip stays under the cursor.
    apply();
  };
  const end = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", end);
    if (endActiveColumnResize === end) endActiveColumnResize = null;
    if (dragging) {
      apply();
      resizedColumnWidths.set(widthKey(contextName, column), width);
    } else {
      // A click is not a resize: the column keeps exactly its automatic width.
      col.style.width = originalColWidth;
      table.style.width = originalTableWidth;
    }
  };
  endActiveColumnResize = end;
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", end);
}
// Last scroll position of each result grid, so a rebuild (for example after an edit) keeps the user's place. Cleared with the result.
const gridScrolls = new Map<string, { left: number; top: number }>();

export function restoreInlineScroll(contextName: string, node: HTMLElement): void {
  const saved = gridScrolls.get(contextName);
  const body = node.querySelector<HTMLElement>(".query-oquery-inline-body");
  if (!saved || !body) return;
  const apply = () => {
    body.scrollLeft = saved.left;
    body.scrollTop = saved.top;
  };
  apply();
  if (body.isConnected && body.clientWidth > 0) return;
  // Monaco inserts the zone later, and inserting a node resets its scroll. The position is applied again
  // once the grid has a real size, which happens only after it is attached.
  const observer = new ResizeObserver(() => {
    if (!body.isConnected || body.clientWidth === 0) return;
    apply();
    observer.disconnect();
  });
  observer.observe(body);
}


export function forgetInlineScroll(contextName: string): void {
  gridScrolls.delete(contextName);
  viewsWithFilters.delete(contextName);
  for (const key of automaticColumnWidths.keys()) {
    if (key.startsWith(`${contextName}\u0000`)) automaticColumnWidths.delete(key);
  }
}

export function setInlineResultLoading(node: HTMLElement, loading: boolean): void {
  node.classList.toggle("is-loading", loading);
  node.setAttribute("aria-busy", String(loading));
  const cancel = node.querySelector<HTMLButtonElement>(".query-oquery-inline-cancel");
  if (cancel) cancel.hidden = !loading;
  // The filter row sits in the table head, so only the rows become inert; the filter keeps focus while the grid reloads.
  const body = node.querySelector<HTMLElement>(".query-oquery-inline-body");
  const rows = body?.querySelector<HTMLElement>("tbody") ?? null;
  if (body) body.inert = loading && !rows;
  if (rows) rows.inert = loading;
  for (const button of Array.from(node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-tools button"))) button.disabled = loading;
}

export function clearInlineChanges(contextName: string): void {
  pendingChanges.delete(contextName);
  viewsWithChangedOnly.delete(contextName);
  selectedRows.delete(contextName);
}

export function hasInlineChanges(contextName: string): boolean {
  return (pendingChanges.get(contextName)?.size ?? 0) > 0;
}

function changeKey(rowIndex: number, column: string): string {
  return `${rowIndex}\u0000${column}`;
}

function changesFor(contextName: string): Map<string, InlineCellChange> {
  let changes = pendingChanges.get(contextName);
  if (!changes) {
    changes = new Map();
    pendingChanges.set(contextName, changes);
  }
  return changes;
}

function changedRows(changes: Map<string, InlineCellChange>): Set<number> {
  return new Set([...changes.values()].map((change) => change.rowIndex));
}

function resultPageSize(entry: InlineQueryResult): number {
  const result = entry.result;
  return result?.pageSize && result.pageSize > 0 ? result.pageSize : result?.rows.length ?? 0;
}

function pageCount(entry: InlineQueryResult): number {
  const pageSize = resultPageSize(entry);
  return pageSize > 0 && entry.result ? Math.max(1, Math.ceil(entry.result.totalRecords / pageSize)) : 1;
}

function statusText(entry: InlineQueryResult): string {
  if (entry.status === "loading") return "running…";
  if (entry.status === "failed") return "failed";
  const total = entry.result?.totalRecords ?? 0;
  return `${total < 0 ? "1000+" : total} records`;
}

function buildModeToggle(
  contextName: string,
  mode: InlineResultMode,
  onModeChange: (mode: InlineResultMode) => void,
): HTMLElement {
  const group = document.createElement("div");
  group.className = "query-oquery-inline-modes";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", `${contextName} result view`);
  for (const option of ["data", "sql"] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "query-oquery-inline-mode";
    button.textContent = option === "data" ? "Data" : "SQL";
    button.setAttribute("aria-pressed", String(mode === option));
    button.addEventListener("click", () => onModeChange(option));
    group.append(button);
  }
  return group;
}

type IconShape = { tag: string; attrs: Record<string, string> };

// Stroke icons on a 24-unit grid. Icon-only buttons carry their accessible name in aria-label.
function svgIcon(size: number, shapes: IconShape[]): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const { tag, attrs } of shapes) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    svg.append(element);
  }
  return svg;
}

const FILTER_ICON: IconShape[] = [{ tag: "path", attrs: { d: "M22 3H2l8 9.46V19l4 2v-8.54L22 3z" } }];
const RESET_ICON: IconShape[] = [
  { tag: "path", attrs: { d: "M3 12a9 9 0 1 0 3-6.7L3 8" } },
  { tag: "polyline", attrs: { points: "3 3 3 8 8 8" } },
];
const CLOSE_ICON: IconShape[] = [
  { tag: "line", attrs: { x1: "6", y1: "6", x2: "18", y2: "18" } },
  { tag: "line", attrs: { x1: "18", y1: "6", x2: "6", y2: "18" } },
];
const ATTACH_ICON: IconShape[] = [
  { tag: "circle", attrs: { cx: "12", cy: "12", r: "9" } },
  { tag: "line", attrs: { x1: "12", y1: "8", x2: "12", y2: "16" } },
  { tag: "line", attrs: { x1: "8", y1: "12", x2: "16", y2: "12" } },
];
const CHECK_ICON: IconShape[] = [{ tag: "polyline", attrs: { points: "5 12 10 17 19 7" } }];
const GRID_FILTER_OPERATORS = [
  { symbol: "=", label: "Equals", value: true },
  { symbol: "<>", label: "Not equals", value: true },
  { symbol: "LIKE", label: "Contains", value: true },
  { symbol: "NOT LIKE", label: "Does not contain", value: true },
  { symbol: ">", label: "Greater than", value: true },
  { symbol: "<", label: "Less than", value: true },
  { symbol: ">=", label: "Greater than or equal", value: true },
  { symbol: "<=", label: "Less than or equal", value: true },
  { symbol: "IS NULL", label: "Is null", value: false },
  { symbol: "IS NOT NULL", label: "Is not null", value: false },
];

// Attach icon for an embedded lookup grid. It has the same size and look as the lookup icon; an attached column shows a check.
function buildAttachButton(expression: string, attached: boolean, onToggleAttach: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "query-oquery-inline-lookup query-oquery-inline-attach";
  button.title = attached ? `Remove ${expression} from the query` : `Attach ${expression} to the query`;
  button.setAttribute("aria-label", button.title);
  button.append(svgIcon(11, attached ? CHECK_ICON : ATTACH_ICON));
  // Same header rule as the lookup icon: the click must not also sort the column.
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onToggleAttach();
  });
  return button;
}

function buildCopyButton(contextName: string, sql: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "query-oquery-inline-copy";
  button.title = "Copy SQL";
  button.setAttribute("aria-label", `Copy ${contextName} SQL`);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  for (const attributes of [
    { tag: "rect", x: "8", y: "8", width: "12", height: "12", rx: "2" },
    { tag: "path", d: "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" },
  ]) {
    const { tag, ...attrs } = attributes;
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    svg.append(element);
  }
  button.append(svg);

  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(sql);
      button.classList.add("copied");
      button.title = "Copied";
      window.setTimeout(() => {
        button.classList.remove("copied");
        button.title = "Copy SQL";
      }, 1500);
    } catch {
      button.title = "Copy failed";
    }
  });
  return button;
}

// The result is built with textContent so query values are never parsed as HTML. Headers can be dragged to reorder.
export function buildInlineResultView(
  contextName: string,
  entry: InlineQueryResult,
  mode: InlineResultMode,
  collapsed: boolean,
  onClear: () => void,
  onModeChange: (mode: InlineResultMode) => void,
  onCancel?: () => void,
  onPageChange?: (page: number) => void,
  onSaveChanges?: (changes: InlineCellChange[]) => void | Promise<void>,
  onDiscardChanges?: () => void,
  onDeleteRows?: (rows: InlineRowSelection[]) => void,
  onFilterChange?: (filters: Record<string, string>) => void,
  onSortChange?: (sorts: GridSort[]) => void,
  lookup?: InlineLookupOptions,
  onColumnReorder?: (columns: string[]) => void,
  onRemoveColumn?: (column: string) => void,
  lookupPanel?: InlineLookupPanel,
  embedded?: InlineEmbeddedOptions,
  // The sorts the user has asked for, read when a header is clicked. A reload may not have replaced entry yet.
  currentSorts?: () => GridSort[],
): InlineResultView {
  const showTable = mode === "data" && entry.status !== "failed" && entry.result !== null;
  const changes = changesFor(contextName);
  const pages = pageCount(entry);
  // The zone is as tall as its content, capped at INLINE_MAX_ROWS; longer grids scroll inside the body.
  // Generated SQL may end with a newline; it does not create another visible line.
  const sqlLines = Math.max(1, (entry.sql ?? "").trimEnd().split("\n").length);
  const dataRows = Math.min(Math.max(entry.result?.rows.length ?? 0, 1), INLINE_MAX_ROWS);
  const appliedFilters = entry.sqlSource?.columnFilters ?? {};
  const filterCount = Object.values(appliedFilters).filter((value) => value.trim() !== "").length;
  const showFilters = !!onFilterChange && (viewsWithFilters.get(contextName) ?? filterCount > 0);
  const bodyRows = mode === "sql"
    ? Math.min(Math.max(sqlLines, 1), INLINE_MAX_ROWS)
    : showTable ? dataRows : 1;
  const bodyHeight = bodyRows * INLINE_ROW_HEIGHT + (showTable ? INLINE_COLUMN_HEAD_HEIGHT + (showFilters ? INLINE_ROW_HEIGHT : 0) + INLINE_SCROLLBAR_SPACE : 0);
  const selection = selectedRows.get(contextName);
  const hasEditActions = changes.size > 0 && mode === "data";
  const hasDeleteActions = mode === "data" && !!selection?.size && !!onDeleteRows;
  const headerHeight = embedded ? 0 : INLINE_HEAD_HEIGHT;
  const gridHeight = collapsed ? headerHeight : 2 + headerHeight + bodyHeight + (hasEditActions ? INLINE_FOOT_HEIGHT : 0) + (hasDeleteActions ? INLINE_FOOT_HEIGHT : 0);
  // The lookup panel hangs directly below the column header and covers the filter row and rows below it; the zone grows only when the panel is taller than the rows.
  const overlay = showTable ? lookupPanel : undefined;
  const lookupOpen = Boolean(overlay) && !embedded;
  const overlayTop = INLINE_HEAD_HEIGHT + (collapsed || !showTable ? 0 : INLINE_COLUMN_HEAD_HEIGHT);
  const height = overlay ? Math.max(gridHeight, overlayTop + overlay.height + 2) : gridHeight;

  const loading = entry.status === "loading";
  const node = document.createElement("div");
  node.className = `${loading ? "query-oquery-inline-result is-loading" : "query-oquery-inline-result"}${lookupOpen ? " is-lookup-open" : ""}`;
  node.setAttribute("aria-busy", String(loading));
  node.style.setProperty("--inline-row-height", `${INLINE_ROW_HEIGHT}px`);
  node.style.setProperty("--inline-head-height", `${INLINE_HEAD_HEIGHT}px`);
  node.style.setProperty("--inline-column-head-height", `${INLINE_COLUMN_HEAD_HEIGHT}px`);
  node.style.setProperty("--inline-foot-height", `${INLINE_FOOT_HEIGHT}px`);
  node.style.height = `${height}px`;
  // Full pages scroll inside the capped grid; at its vertical edges, scrolling returns to the editor.
  node.addEventListener("wheel", (event) => {
    const gridBody = node.querySelector<HTMLElement>(".query-oquery-inline-body");
    const canScroll = gridBody && event.target instanceof Node && gridBody.contains(event.target) && (
      event.deltaY < 0 ? gridBody.scrollTop > 0 : gridBody.scrollTop + gridBody.clientHeight < gridBody.scrollHeight
    );
    const overLookup = event.target instanceof Element && !!event.target.closest(".query-oquery-lookup-panel");
    if (mode === "sql" || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey || canScroll || overLookup) event.stopPropagation();
  }, { passive: true });
  // Keys typed in the grid (Enter, Delete, arrows, ...) stay in the grid and never reach the editor or page shortcuts.
  for (const type of ["keydown", "keyup", "keypress"] as const) {
    node.addEventListener(type, (event) => event.stopPropagation());
  }
  // Monaco captures the pointer on mousedown, which would redirect the click away from the buttons.
  for (const type of ["pointerdown", "mousedown"] as const) {
    node.addEventListener(type, (event) => event.stopPropagation());
  }
  // Column drags stay in the grid; otherwise Monaco would insert the dragged header text into the editor.
  for (const type of ["dragstart", "dragover", "drop"] as const) {
    node.addEventListener(type, (event) => event.stopPropagation());
  }

  const head = document.createElement("div");
  head.className = "query-oquery-inline-head";
  if (lookupOpen) {
    head.classList.add("is-lookup-locked");
    head.setAttribute("aria-disabled", "true");
  }
  const title = document.createElement("span");
  title.className = "query-oquery-inline-title";
  title.textContent = embedded?.title ?? (entry.status === "succeeded" ? contextName : `${contextName} · ${statusText(entry)}`);
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "query-oquery-inline-clear";
  clear.append(svgIcon(16, CLOSE_ICON));
  clear.title = "Clear result";
  clear.setAttribute("aria-label", `Clear ${contextName} result`);
  clear.addEventListener("click", onClear);
  // An embedded grid is closed from its lookup panel, and it has no Data/SQL view.
  if (!embedded) head.append(buildModeToggle(contextName, mode, onModeChange));
  head.append(title);
  const tools = document.createElement("div");
  tools.className = "query-oquery-inline-tools";
  const toolButton = (content: string | Node, label: string, action: () => void) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "query-oquery-inline-tool";
    if (typeof content === "string") button.textContent = content;
    else button.append(content);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.disabled = loading;
    button.addEventListener("click", action);
    return button;
  };
  // Native popovers escape Monaco's clipped view zone and provide outside-click/Escape dismissal.
  const panel = document.createElement("div");
  panel.className = "query-oquery-inline-popover";
  panel.setAttribute("popover", "auto");
  panel.setAttribute("role", "dialog");
  let panelTrigger: HTMLButtonElement | null = null;
  let contextCleanup: (() => void) | null = null;
  const openPanel = (
    trigger: HTMLButtonElement,
    label: string,
    content: HTMLElement[],
    anchor?: HTMLElement,
    manual = false,
  ) => {
    contextCleanup?.();
    contextCleanup = null;
    panel.replaceChildren();
    panel.setAttribute("aria-label", label);
    panel.setAttribute("popover", manual ? "manual" : "auto");
    const heading = document.createElement("div");
    heading.className = "query-oquery-inline-popover-head";
    const name = document.createElement("strong");
    name.textContent = label;
    const close = toolButton("×", "Close column options", () => panel.hidePopover());
    heading.append(name, close);
    panel.append(heading, ...content);
    panelTrigger?.setAttribute("aria-expanded", "false");
    panelTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    panel.showPopover();
    const positionPanel = () => {
      const rect = (anchor ?? trigger).getBoundingClientRect();
      const panelHeight = panel.getBoundingClientRect().height;
      panel.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8))}px`;
      panel.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - panelHeight - 8))}px`;
    };
    positionPanel();
    if (manual) {
      const dismiss = (event: Event) => {
        if (event instanceof KeyboardEvent && event.key === "Escape") {
          panel.hidePopover();
          return;
        }
        if (event instanceof PointerEvent && !panel.contains(event.target as Node) && !trigger.contains(event.target as Node))
          panel.hidePopover();
      };
      const reposition = () => {
        if (panel.matches(":popover-open")) positionPanel();
      };
      document.addEventListener("pointerdown", dismiss, true);
      document.addEventListener("keydown", dismiss, true);
      window.addEventListener("scroll", reposition, true);
      window.addEventListener("resize", reposition);
      contextCleanup = () => {
        document.removeEventListener("pointerdown", dismiss, true);
        document.removeEventListener("keydown", dismiss, true);
        window.removeEventListener("scroll", reposition, true);
        window.removeEventListener("resize", reposition);
      };
    }
    panel.querySelector<HTMLElement>("input, button:not(.query-oquery-inline-tool)")?.focus();
  };
  panel.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "closed") {
      panelTrigger?.setAttribute("aria-expanded", "false");
      contextCleanup?.();
      contextCleanup = null;
    }
  });
  panel.addEventListener("beforetoggle", (event) => {
    if ((event as ToggleEvent).newState === "closed") {
      contextCleanup?.();
      contextCleanup = null;
    }
  });
  const panelAction = (text: string, action: () => void, disabled = false) => {
    const button = toolButton(text, text, () => {
      panel.hidePopover();
      action();
    });
    button.className = "query-oquery-inline-panel-action";
    button.disabled = disabled || loading;
    return button;
  };
  const currentGridSorts = () => currentSorts ? currentSorts() : (entry.sqlSource?.sorts ?? []);
  const setColumnSort = (column: string, descending: boolean, append: boolean) => {
    const sorts = currentGridSorts();
    const next = append
      ? [...sorts.filter((sort) => sort.column !== column), { column, descending }]
      : [{ column, descending }];
    onSortChange?.(next);
  };
  const buildColumnFilter = (column: string, columnIndex: number) => {
    const content = document.createElement("div");
    content.className = "query-oquery-inline-filter-menu";
    const operator = document.createElement("select");
    operator.className = "query-oquery-inline-filter-operator";
    operator.setAttribute("aria-label", `Filter operator for ${column}`);
    for (const option of GRID_FILTER_OPERATORS) {
      const item = document.createElement("option");
      item.value = option.symbol;
      item.textContent = `${option.symbol} · ${option.label}`;
      operator.append(item);
    }
    const existing = entry.sqlSource?.columnFilters?.[column] ?? "";
    const existingOperator = GRID_FILTER_OPERATORS.find((option) => existing.toUpperCase().startsWith(option.symbol));
    if (existingOperator) operator.value = existingOperator.symbol;
    const value = document.createElement("input");
    value.type = "text";
    value.className = "query-oquery-inline-filter-value";
    value.value = existingOperator ? existing.slice(existingOperator.symbol.length).trim() : existing;
    value.placeholder = "Value";
    value.setAttribute("aria-label", `Filter value for ${column}`);
    const type = entry.result?.columnTypes?.[columnIndex]?.toLowerCase();
    const updateValueState = () => {
      const requiresValue = GRID_FILTER_OPERATORS.find((option) => option.symbol === operator.value)?.value ?? true;
      value.disabled = !requiresValue;
      value.placeholder = requiresValue ? "Value" : "No value required";
    };
    operator.addEventListener("change", updateValueState);
    const apply = panelAction("Apply filter", () => {
      const selected = GRID_FILTER_OPERATORS.find((option) => option.symbol === operator.value)!;
      const next = { ...(entry.sqlSource?.columnFilters ?? {}) };
      const rawValue = value.value.trim();
      if (!selected.value || rawValue) next[column] = selected.value ? `${selected.symbol} ${rawValue}` : selected.symbol;
      else delete next[column];
      onFilterChange?.(next);
    });
    if (type === "boolean") {
      value.placeholder = "true or false";
    }
    content.append(operator, value, apply);
    updateValueState();
    return content;
  };
  const fitColumn = (column: string) => {
    endActiveColumnResize?.();
    resizedColumnWidths.delete(widthKey(contextName, column));
    automaticColumnWidths.delete(widthKey(contextName, column));
    onModeChange("data");
  };
  if (showTable && mode === "data") {
    if (onFilterChange) {
      const filters = toolButton(svgIcon(13, FILTER_ICON), "Show or hide column filters", () => {
        viewsWithFilters.set(contextName, !showFilters);
        onModeChange("data");
      });
      filters.setAttribute("aria-pressed", String(showFilters));
      if (filterCount) {
        const badge = document.createElement("span");
        badge.className = "query-oquery-inline-tool-badge";
        badge.textContent = String(filterCount);
        filters.append(badge);
      }
      tools.append(filters);
      if (filterCount) tools.append(toolButton(svgIcon(13, RESET_ICON), "Clear all column filters", () => onFilterChange({})));
    }
    const sorts = currentGridSorts();
    if (onSortChange && sorts.length) {
      const sortButton = toolButton(`Sort ${sorts.length}`, "Review active sort keys", () => {
        const summary = document.createElement("p");
        summary.className = "query-oquery-inline-panel-hint";
        summary.textContent = sorts.map((sort, index) => `${index + 1}. ${sort.column} ${sort.descending ? "descending" : "ascending"}`).join(" · ");
        openPanel(sortButton, "Sort priority", [summary, panelAction("Clear all sorting", () => onSortChange([]))]);
      });
      sortButton.setAttribute("aria-haspopup", "dialog");
      tools.append(sortButton);
    }
  }
  head.append(tools);
  if (showTable && entry.result) {
    const pager = document.createElement("div");
    pager.className = "query-oquery-inline-pager";
    const currentPage = entry.result.page ?? 1;
    const records = document.createElement("span");
    records.className = "query-oquery-inline-pager-records";
    records.textContent = `${entry.result.totalRecords < 0 ? "1000+" : entry.result.totalRecords} records,`;
    const pageLabel = document.createElement("span");
    pageLabel.textContent = "Page";
    const pageInput = document.createElement("input");
    pageInput.type = "text";
    pageInput.inputMode = "numeric";
    pageInput.className = "query-oquery-inline-page-input";
    pageInput.value = String(currentPage);
    pageInput.setAttribute("aria-label", `${embedded?.title ?? contextName} page`);
    pageInput.title = "Go to page";
    const totalLabel = document.createElement("span");
    totalLabel.textContent = `/${pages}`;
    const commitPage = () => {
      const page = Number(pageInput.value);
      if (!Number.isInteger(page) || page < 1) {
        pageInput.value = String(currentPage);
        return;
      }
      if (page !== currentPage) onPageChange?.(page);
    };
    pageInput.addEventListener("change", commitPage);
    pageInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      commitPage();
    });
    pager.append(records, pageLabel, pageInput, totalLabel);
    head.append(pager);
  }
  if (changes.size > 0 && mode === "data") {
    const changedOnly = document.createElement("button");
    changedOnly.type = "button";
    changedOnly.className = "query-oquery-inline-mode";
    changedOnly.textContent = "Changed";
    changedOnly.title = "Show only changed rows";
    changedOnly.classList.toggle("active", viewsWithChangedOnly.get(contextName) === true);
    changedOnly.setAttribute("aria-pressed", String(viewsWithChangedOnly.get(contextName) === true));
    changedOnly.addEventListener("click", () => {
      changedOnly.classList.toggle("active");
      viewsWithChangedOnly.set(contextName, changedOnly.classList.contains("active"));
      onModeChange("data");
    });
    head.append(changedOnly);
  }
  if (onCancel) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "query-oquery-inline-cancel";
    cancel.textContent = "Cancel";
    cancel.hidden = !loading;
    cancel.addEventListener("click", onCancel);
    head.append(cancel);
  }
  if (mode === "sql" && entry.sql) head.append(buildCopyButton(contextName, entry.sql));
  if (!embedded) head.append(clear);
  if (lookupOpen) {
    for (const control of Array.from(head.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input"))) control.disabled = true;
  }
  const body = document.createElement("div");
  body.className = showTable ? "query-oquery-inline-body is-grid" : "query-oquery-inline-body";
  if (lookupOpen) {
    body.classList.add("is-lookup-locked");
    body.setAttribute("aria-disabled", "true");
  }
  body.style.height = `${bodyHeight}px`;
  // A grid that was replaced is detached; its scroll must not overwrite the position of the grid that replaced it.
  body.addEventListener("scroll", () => {
    if (body.isConnected) gridScrolls.set(contextName, { left: body.scrollLeft, top: body.scrollTop });
  }, { passive: true });

  if (mode === "sql") {
    const sql = document.createElement("pre");
    sql.className = entry.sql ? "query-oquery-inline-sql" : "query-oquery-inline-sql query-oquery-inline-message";
    sql.textContent = entry.sql ?? (entry.sqlLoading ? "Loading SQL…" : "SQL is not available for this context yet.");
    body.append(sql);
  } else if (!showTable) {
    const message = document.createElement("p");
    message.className = entry.status === "failed" ? "query-oquery-inline-message error" : "query-oquery-inline-message";
    if (entry.status === "failed") message.setAttribute("role", "alert");
    message.textContent = entry.status === "failed" ? entry.error : "Running query…";
    body.append(message);
  } else {
    const { columns, rows } = entry.result!;
    const columnTypes = entry.result?.columnTypes ?? [];
    // Columns from one relation share a color, so a relation's columns and its ref key read as one group.
    // Root-entity columns get no color.
    const keyColumns = entry.result?.keyColumns ?? [];
    const relationColors = new Map<string, string>();
    const relationOf = (column: string): string | null => {
      const dot = column.lastIndexOf(".");
      if (dot > 0) return column.slice(0, column.indexOf("."));
      if (!lookup || keyColumns.includes(column)) return null;
      return lookup.targetFor(column)?.relationName ?? null;
    };
    const colorByColumn = new Map(columns.map((column) => {
      const relation = relationOf(column);
      if (!relation) return [column, null] as const;
      if (!relationColors.has(relation)) relationColors.set(relation, RELATION_COLORS[relationColors.size % RELATION_COLORS.length]!);
      return [column, { relation, color: relationColors.get(relation)! }] as const;
    }));
    if (lookupPanel) {
      const relationColor = colorByColumn.get(lookupPanel.rootColumn)?.color;
      if (relationColor) lookupPanel.node.style.setProperty("--lookup-color", relationColor);
    }
    const table = document.createElement("table");
    const columnWidths = columns.map((column, columnIndex) => {
      const key = widthKey(contextName, column);
      // Widths are measured once per column, so a refreshed page keeps them until the column is fitted again.
      const cached = automaticColumnWidths.get(key);
      if (cached) return cached;
      let valueChars = 0;
      for (const [rowIndex, row] of rows.entries()) {
        const change = changes.get(changeKey(rowIndex, column));
        const value = change ? change.value ?? "" : row[columnIndex] ?? "";
        valueChars = Math.max(valueChars, value.length);
      }
      const sorts = entry.sqlSource?.sorts ?? [];
      const position = sorts.findIndex((sort) => sort.column === column);
      const sortIndicator = position < 0 ? "↕" : `${sorts[position]!.descending ? "▼" : "▲"}${sorts.length > 1 ? position + 1 : ""}`;
      const widths = { header: headerCssWidth(column, sortIndicator), value: Math.min(valueChars, INLINE_MAX_COLUMN_CHARS) };
      automaticColumnWidths.set(key, widths);
      return widths;
    });
    const colgroup = document.createElement("colgroup");
    const selectColumn = document.createElement("col");
    selectColumn.style.width = "28px";
    colgroup.append(selectColumn);
    const widthParts = columns.map((column, columnIndex) => {
      const dragged = resizedColumnWidths.get(widthKey(contextName, column));
      if (dragged !== undefined) return `${dragged}px`;
      const { header, value } = columnWidths[columnIndex]!;
      return fittedColumnWidth(header, value, embedded ? ATTACH_ICON_CHROME_PX : 0);
    });
    const cols = widthParts.map((part) => {
      const col = document.createElement("col");
      col.style.width = `calc(${part})`;
      colgroup.append(col);
      return col;
    });
    table.style.width = `calc(28px + ${widthParts.join(" + ")})`;
    if (rows.length === 0) table.style.minWidth = "calc(36ch + 20px)";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const selectHeader = document.createElement("th");
    selectHeader.className = "is-select";
    selectHeader.textContent = "";
    headRow.append(selectHeader);
    for (const [columnIndex, column] of columns.entries()) {
      const th = document.createElement("th");
      const target = lookup && !keyColumns.includes(column) ? lookup.targetFor(column) : null;
      const isLookupTrigger = lookupOpen && lookupPanel?.rootColumn === column;
      if (lookupOpen && !isLookupTrigger) th.classList.add("is-lookup-disabled");
      if (isLookupTrigger) th.classList.add("is-lookup-trigger");
      const label = document.createElement("button");
      label.type = "button";
      label.className = "query-oquery-inline-column-label";
      label.textContent = column;
      label.disabled = !onSortChange && !target;
      label.title = target
        ? "Click to sort; Ctrl-click to browse related records; Shift-click for multi-sort"
        : "Click to sort; Shift-click for multi-sort";
      label.setAttribute("aria-label", target ? `Sort ${column}; Ctrl-click to browse ${target.refEntity}` : `Sort ${column}`);
      th.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!event.ctrlKey && isLookupTrigger && target) {
          event.preventDefault();
          lookup!.onOpen(column, target);
          return;
        }
        if (event.ctrlKey && target) {
          event.preventDefault();
          lookup!.onOpen(column, target);
          return;
        }
        onSortChange?.(nextGridSorts(currentSorts ? currentSorts() : (entry.sqlSource?.sorts ?? []), column, event.shiftKey));
      });
      th.append(label);
      th.scope = "col";
      th.title = column;
      const relationColor = colorByColumn.get(column);
      if (relationColor) {
        th.title = `${column} · from ${relationColor.relation}`;
        th.classList.add("is-relation");
        th.style.setProperty("--relation-color", relationColor.color);
      }
      if (embedded) {
        const expression = embedded.expressionFor(column);
        const attached = embedded.attachedColumns.includes(expression);
        th.append(buildAttachButton(expression, attached, () => embedded.onToggleAttach(expression, attached)));
      }
      const sorts = currentGridSorts();
      const position = sorts.findIndex((sort) => sort.column === column);
      {
        th.classList.add("is-sorted");
        const direction = position < 0 ? null : sorts[position]!.descending ? "desc" : "asc";
        label.append(buildSortIcon(direction, position >= 0 && sorts.length > 1 ? position + 1 : null));
      }
      th.setAttribute("aria-sort", position < 0 ? "none" : sorts[position]!.descending ? "descending" : "ascending");
      th.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const menu = document.createElement("div");
        menu.className = "query-oquery-inline-column-menu";
        if (target) menu.append(panelAction("Show lookup", () => lookup?.onOpen(column, target)));
        if (onSortChange) {
          menu.append(
            panelAction("Sort ascending", () => setColumnSort(column, false, false)),
            panelAction("Sort descending", () => setColumnSort(column, true, false)),
          );
          if (sorts.length > 0) {
            const inGroup = position >= 0;
            menu.append(panelAction(inGroup ? "Remove from sort group" : "Append to sort group", () => {
              if (inGroup) onSortChange(sorts.filter((sort) => sort.column !== column));
              else setColumnSort(column, false, true);
            }));
          }
        }
        if (onRemoveColumn && !embedded) menu.append(panelAction("Remove column from datagrid", () => onRemoveColumn(column), false));
        if (onFilterChange) {
          const filterTitle = document.createElement("strong");
          filterTitle.className = "query-oquery-inline-column-menu-section";
          filterTitle.textContent = `Filter ${column}`;
          menu.append(filterTitle, buildColumnFilter(column, columnIndex));
        }
        openPanel(label, `Column ${column}`, [menu], th, true);
      });
      const grip = document.createElement("span");
      grip.className = "query-oquery-inline-col-resize";
      grip.title = "Drag to resize column";
      grip.tabIndex = 0;
      grip.setAttribute("role", "separator");
      grip.setAttribute("aria-orientation", "vertical");
      grip.setAttribute("aria-label", `Resize ${column}`);
      grip.setAttribute("aria-valuemin", String(MIN_COLUMN_WIDTH));
      grip.setAttribute("aria-valuenow", String(resizedColumnWidths.get(widthKey(contextName, column)) ?? MIN_COLUMN_WIDTH));
      grip.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const previousWidth = th.getBoundingClientRect().width;
        const width = Math.max(MIN_COLUMN_WIDTH, Math.round(previousWidth) + (event.key === "ArrowLeft" ? -16 : 16));
        cols[columnIndex]!.style.width = `${width}px`;
        table.style.width = `${table.getBoundingClientRect().width + width - previousWidth}px`;
        resizedColumnWidths.set(widthKey(contextName, column), width);
        grip.setAttribute("aria-valuenow", String(width));
      });
      grip.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        fitColumn(column);
      });
      grip.addEventListener("mousedown", (event) => {
        const col = cols[columnIndex]!;
        startColumnResize(event, table, contextName, column, col, th.getBoundingClientRect().width, grip);
      });
      // A click on the grip resizes the column; it must not also sort it.
      grip.addEventListener("click", (event) => event.stopPropagation());
      th.append(grip);
      if (onSortChange) {
        th.classList.add("is-sortable");
      }
      if (onColumnReorder) {
        // Dragging a header onto another header moves the dragged column to the target's position.
        th.draggable = true;
        th.classList.add("is-draggable");
        th.addEventListener("dragstart", (event) => {
          event.dataTransfer?.setData("text/plain", column);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        });
        th.addEventListener("dragover", (event) => {
          event.preventDefault();
          th.classList.add("is-drop-target");
        });
        th.addEventListener("dragleave", () => th.classList.remove("is-drop-target"));
        th.addEventListener("drop", (event) => {
          event.preventDefault();
          th.classList.remove("is-drop-target");
          const dragged = event.dataTransfer?.getData("text/plain") ?? "";
          if (!dragged || dragged === column || !columns.includes(dragged)) return;
          const next = columns.filter((name) => name !== dragged);
          next.splice(columns.indexOf(column), 0, dragged);
          onColumnReorder(next);
        });
      }
      headRow.append(th);
    }
    thead.append(headRow);
    if (onFilterChange && showFilters) {
      // Filters are applied by the server, so a change commits on Enter or blur and reruns the context.
      const filterRow = document.createElement("tr");
      filterRow.className = "query-oquery-inline-filter-row";
      const filterBlank = document.createElement("th");
      filterBlank.className = "is-select";
      filterRow.append(filterBlank);
      const applied = entry.sqlSource?.columnFilters ?? {};
      const filterInputs = columns.map((column) => {
        const th = document.createElement("th");
        const input = document.createElement("input");
        input.type = "search";
        input.className = "query-oquery-inline-filter-input";
        input.value = applied[column] ?? "";
        input.placeholder = "Filter";
        input.setAttribute("aria-label", `Filter ${column}`);
        if (lookupOpen) {
          input.disabled = true;
          th.classList.add("is-lookup-disabled");
        }
        th.append(input);
        filterRow.append(th);
        return { column, input };
      });
      let lastFilters = applied;
      const commitFilters = () => {
        const filters = Object.fromEntries(
          filterInputs.map(({ column, input: columnInput }) => [column, columnInput.value.trim()] as const)
            .filter(([, value]) => value !== ""),
        );
        if (Object.keys(filters).length === Object.keys(lastFilters).length && Object.entries(filters).every(([column, value]) => lastFilters[column] === value)) return;
        lastFilters = filters;
        onFilterChange(filters);
      };
      for (const { input } of filterInputs) {
        input.addEventListener("change", commitFilters);
        input.addEventListener("keydown", (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          commitFilters();
        });
      }
      thead.append(filterRow);
    }
    const tbody = document.createElement("tbody");
    if (rows.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = Math.max(columns.length, 1) + 1;
      td.className = "is-empty";
      td.textContent = "No records matched this query.";
      td.title = td.textContent;
      tr.append(td);
      tbody.append(tr);
    }
    const showChangedOnly = changes.size > 0 && viewsWithChangedOnly.get(contextName) === true;
    const changedRowIndexes = showChangedOnly ? changedRows(changes) : null;
    const rowSelection = selection ?? new Map<number, InlineRowSelection>();
    selectedRows.set(contextName, rowSelection);
    for (const [rowIndex, row] of rows.entries()) {
      if (changedRowIndexes && !changedRowIndexes.has(rowIndex)) continue;
      const tr = document.createElement("tr");
      const selectCell = document.createElement("td");
      selectCell.className = "is-select";
      tr.classList.toggle("is-selected", !embedded && rowSelection.has(rowIndex));
      if (!embedded) {
        const selector = document.createElement("input");
        selector.type = "checkbox";
        selector.checked = rowSelection.has(rowIndex);
        tr.classList.toggle("is-selected", selector.checked);
        selector.setAttribute("aria-label", `Select row ${rowIndex + 1}`);
        selector.addEventListener("change", () => {
          if (selector.checked) {
            rowSelection.set(rowIndex, {
              rowIndex,
              keyValues: Object.fromEntries((entry.result?.keyColumns ?? []).map((keyColumn) => {
                const keyIndex = columns.indexOf(keyColumn);
                return [keyColumn, row[keyIndex] ?? ""];
              })),
            });
          } else rowSelection.delete(rowIndex);
          onModeChange("data");
        });
        selectCell.append(selector);
      }
      tr.append(selectCell);
      columns.forEach((_, columnIndex) => {
        const td = document.createElement("td");
        const column = columns[columnIndex]!;
        const raw = row[columnIndex] ?? null;
        const type = columnTypes[columnIndex] ?? "String";
        const change = changes.get(changeKey(rowIndex, column));
        if (change) td.classList.add("is-changed");
        const relationColor = colorByColumn.get(column);
        if (relationColor) {
          td.classList.add("is-relation");
          td.style.setProperty("--relation-color", relationColor.color);
        }
        const commit = (nextValue: string | null) => {
          const key = changeKey(rowIndex, column);
          if (nextValue === editValueOf(type, raw)) changes.delete(key);
          else {
            const keyValues = Object.fromEntries((entry.result?.keyColumns ?? []).map((keyColumn) => {
              const keyIndex = columns.indexOf(keyColumn);
              return [keyColumn, row[keyIndex] ?? ""];
            }));
            const rowValues = Object.fromEntries(columns.map((name, index) => [name, row[index] ?? ""]));
            changes.set(key, { rowIndex, column, value: nextValue, originalValue: raw, keyValues, rowValues });
          }
          if (changes.size === 0) viewsWithChangedOnly.delete(contextName);
          onModeChange("data");
        };
        const edit = change ? change.value : editValueOf(type, raw);
        if (embedded) {
          // Lookup values are shown as stored; they are not editable from a lookup panel.
          const value = document.createElement("span");
          value.className = raw === null ? "query-oquery-inline-readonly is-null" : "query-oquery-inline-readonly";
          value.textContent = raw ?? "NULL";
          td.append(value);
        } else td.append(buildCellEditor(type, `${column} row ${rowIndex + 1}`, edit, commit));
        tr.append(td);
      });
      tbody.append(tr);
    }
    table.append(colgroup, thead, tbody);
    body.append(table);
  }

  if (!embedded) node.append(head);
  node.append(panel);
  if (!collapsed) node.append(body);
  if (!collapsed && changes.size > 0 && mode === "data") {
    const actions = document.createElement("div");
    actions.className = "query-oquery-inline-edit-actions";
    const summary = document.createElement("span");
    summary.textContent = `${changes.size} changed cell${changes.size === 1 ? "" : "s"}`;
    const discard = document.createElement("button");
    discard.type = "button";
    discard.textContent = "Discard";
    discard.addEventListener("click", () => {
      changes.clear();
      viewsWithChangedOnly.delete(contextName);
      onDiscardChanges?.();
      onModeChange("data");
    });
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "Save changes";
    save.disabled = !onSaveChanges;
    save.title = onSaveChanges ? "Save changed cells" : "Saving is not available";
    save.addEventListener("click", async () => {
      if (!onSaveChanges) return;
      save.disabled = true;
      save.textContent = "Saving…";
      try {
        await onSaveChanges([...changes.values()]);
      } finally {
        save.disabled = false;
        save.textContent = "Save changes";
      }
    });
    actions.append(summary, discard, save);
    node.append(actions);
  }
  if (!collapsed && selection && selection.size > 0 && mode === "data" && onDeleteRows) {
    const deleteActions = document.createElement("div");
    deleteActions.className = "query-oquery-inline-edit-actions query-oquery-inline-delete-actions";
    const summary = document.createElement("span");
    summary.textContent = `${selection.size} row${selection.size === 1 ? "" : "s"} selected`;
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Delete selected";
    deleteButton.addEventListener("click", () => onDeleteRows([...selection.values()]));
    deleteActions.append(summary, deleteButton);
    node.append(deleteActions);
  }
  // Appended last, so the root's own body and controls stay first in document order for the queries above.
  if (overlay) {
    // Let the popup's colored top border occupy the root header's relation underline.
    overlay.node.style.top = `${overlayTop - 2}px`;
    node.append(overlay.node);
  }
  setInlineResultLoading(node, loading);
  return { node, height, header: embedded ? head : undefined };
}
