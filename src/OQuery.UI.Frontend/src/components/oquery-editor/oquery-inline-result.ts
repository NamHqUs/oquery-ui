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
// One color per relation, in order of first appearance. Red is avoided because it marks errors.
const RELATION_COLORS = ["#fbbf24", "#34d399", "#f472b6", "#67e8f9", "#c4b5fd"];

export type InlineResultMode = "data" | "sql";
export type InlineResultView = { node: HTMLElement; height: number };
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

// Header click cycles one column: unsorted -> ascending -> descending -> unsorted. Shift or Ctrl adds the column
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
const automaticColumnChars = new Map<string, number>();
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

// Dragging a header's right edge sets that column's width. The table widens to fit, and the width is kept for later rebuilds.
function startColumnResize(event: MouseEvent, table: HTMLTableElement, contextName: string, column: string, col: HTMLTableColElement, startWidth: number, grip: HTMLElement) {
  event.preventDefault();
  event.stopPropagation();
  const startX = event.clientX;
  let width = startWidth;
  const move = (moveEvent: MouseEvent) => {
    width = Math.max(MIN_COLUMN_WIDTH, Math.round(startWidth + moveEvent.clientX - startX));
    col.style.width = `${width}px`;
    grip.setAttribute("aria-valuenow", String(width));
    table.style.width = "max-content";
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    resizedColumnWidths.set(widthKey(contextName, column), width);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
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
  for (const key of automaticColumnChars.keys()) {
    if (key.startsWith(`${contextName}\u0000`)) automaticColumnChars.delete(key);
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

function buildLookupButton(column: string, target: LookupTarget, onOpen: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "query-oquery-inline-lookup";
  button.title = `Browse ${target.refEntity} for ${column}`;
  button.setAttribute("aria-label", `Browse ${target.refEntity} for ${column}`);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "11");
  svg.setAttribute("height", "11");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.5");
  svg.setAttribute("aria-hidden", "true");
  for (const attributes of [
    { tag: "circle", cx: "11", cy: "11", r: "7" },
    { tag: "path", d: "m21 21-4.3-4.3" },
  ]) {
    const { tag, ...attrs } = attributes;
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    svg.append(element);
  }
  button.append(svg);
  // The button sits in a sortable header, so its click must not also sort the column.
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onOpen();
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

// The result is built with textContent so query values are never parsed as HTML. Headers can be dragged to reorder, and any column can be removed.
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
): InlineResultView {
  const showTable = mode === "data" && entry.status !== "failed" && entry.result !== null;
  const changes = changesFor(contextName);
  const pages = pageCount(entry);
  // The zone is as tall as its content, capped at INLINE_MAX_ROWS; longer grids scroll inside the body.
  const sqlLines = (entry.sql ?? "").split("\n").length;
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
  const height = collapsed ? INLINE_HEAD_HEIGHT : 2 + INLINE_HEAD_HEIGHT + bodyHeight + (pages > 1 ? INLINE_FOOT_HEIGHT : 0) + (hasEditActions ? INLINE_FOOT_HEIGHT : 0) + (hasDeleteActions ? INLINE_FOOT_HEIGHT : 0);

  const loading = entry.status === "loading";
  const node = document.createElement("div");
  node.className = loading ? "query-oquery-inline-result is-loading" : "query-oquery-inline-result";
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
    if (mode === "sql" || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey || canScroll) event.stopPropagation();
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
  const title = document.createElement("span");
  title.className = "query-oquery-inline-title";
  title.textContent = `${contextName} result · ${statusText(entry)}`;
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "query-oquery-inline-clear";
  clear.textContent = "×";
  clear.title = "Clear result";
  clear.setAttribute("aria-label", `Clear ${contextName} result`);
  clear.addEventListener("click", onClear);
  head.append(buildModeToggle(contextName, mode, onModeChange), title);
  const tools = document.createElement("div");
  tools.className = "query-oquery-inline-tools";
  const toolButton = (text: string, label: string, action: () => void) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "query-oquery-inline-tool";
    button.textContent = text;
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
  const openPanel = (trigger: HTMLButtonElement, label: string, content: HTMLElement[]) => {
    panel.replaceChildren();
    panel.setAttribute("aria-label", label);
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
    const rect = trigger.getBoundingClientRect();
    const panelHeight = panel.getBoundingClientRect().height;
    panel.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - panelHeight - 8))}px`;
    panel.querySelector<HTMLElement>("input, button:not(.query-oquery-inline-tool)")?.focus();
  };
  panel.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "closed") panelTrigger?.setAttribute("aria-expanded", "false");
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
  const fitColumn = (column: string) => {
    resizedColumnWidths.delete(widthKey(contextName, column));
    automaticColumnChars.delete(widthKey(contextName, column));
    onModeChange("data");
  };
  const showColumnOptions = (trigger: HTMLButtonElement, column: string) => {
    const columns = entry.result?.columns ?? [];
    const index = columns.indexOf(column);
    const content: HTMLElement[] = [];
    if (onSortChange) {
      const sorts = entry.sqlSource?.sorts ?? [];
      content.push(
        panelAction("Sort ascending", () => onSortChange([{ column, descending: false }])),
        panelAction("Sort descending", () => onSortChange([{ column, descending: true }])),
        panelAction("Add to multi-sort", () => onSortChange(nextGridSorts(sorts, column, true)), sorts.some((sort) => sort.column === column)),
        panelAction("Clear column sort", () => onSortChange(sorts.filter((sort) => sort.column !== column)), !sorts.some((sort) => sort.column === column)),
      );
    }
    if (lookup && !entry.result?.keyColumns?.includes(column)) {
      const target = lookup.targetFor(column);
      if (target) content.push(panelAction(`Browse ${target.refEntity} / add columns`, () => lookup.onOpen(column, target)));
    }
    if (onColumnReorder) {
      const move = (offset: number) => {
        const next = [...columns];
        next.splice(index, 1);
        next.splice(index + offset, 0, column);
        onColumnReorder(next);
      };
      content.push(panelAction("Move left", () => move(-1), index <= 0), panelAction("Move right", () => move(1), index >= columns.length - 1));
    }
    content.push(panelAction("Fit column width", () => fitColumn(column)));
    if (onRemoveColumn) {
      const remove = panelAction("Remove from query", () => onRemoveColumn(column));
      remove.classList.add("is-danger");
      content.push(remove);
    }
    const hint = document.createElement("p");
    hint.className = "query-oquery-inline-panel-hint";
    hint.textContent = "Drag headers to reorder. Drag an edge to resize; double-click to fit. Shift/Ctrl + click adds a sort key.";
    content.push(hint);
    openPanel(trigger, column, content);
  };
  if (showTable && mode === "data") {
    const columnsButton = toolButton("Columns", "Manage result columns", () => {
      const search = document.createElement("input");
      search.type = "search";
      search.placeholder = "Find a column…";
      search.className = "query-oquery-inline-panel-search";
      search.setAttribute("aria-label", "Find a result column");
      const list = document.createElement("div");
      list.className = "query-oquery-inline-column-list";
      const entries = (entry.result?.columns ?? []).map((column) => {
        const button = toolButton(column, `Options for ${column}`, () => showColumnOptions(columnsButton, column));
        button.className = "query-oquery-inline-panel-action";
        list.append(button);
        return { column, button };
      });
      const empty = document.createElement("p");
      empty.className = "query-oquery-inline-panel-hint";
      empty.textContent = "No matching columns.";
      empty.hidden = true;
      list.append(empty);
      search.addEventListener("input", () => {
        for (const { column, button } of entries) button.hidden = !column.toLocaleLowerCase().includes(search.value.toLocaleLowerCase());
        empty.hidden = entries.some(({ button }) => !button.hidden);
      });
      openPanel(columnsButton, `${contextName} columns`, [search, list]);
    });
    columnsButton.setAttribute("aria-haspopup", "dialog");
    columnsButton.setAttribute("aria-expanded", "false");
    tools.append(columnsButton);
    if (onFilterChange) {
      const filters = toolButton(`Filters${filterCount ? ` ${filterCount}` : ""}`, "Show or hide column filters", () => {
        viewsWithFilters.set(contextName, !showFilters);
        onModeChange("data");
      });
      filters.setAttribute("aria-pressed", String(showFilters));
      tools.append(filters);
      if (filterCount) tools.append(toolButton("Reset", "Clear all column filters", () => onFilterChange({})));
    }
    const sorts = entry.sqlSource?.sorts ?? [];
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
  head.append(clear);

  const body = document.createElement("div");
  body.className = showTable ? "query-oquery-inline-body is-grid" : "query-oquery-inline-body";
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
      if (dot > 0) return column.slice(0, dot);
      if (!lookup || keyColumns.includes(column)) return null;
      return lookup.targetFor(column)?.relationName ?? null;
    };
    const colorByColumn = new Map(columns.map((column) => {
      const relation = relationOf(column);
      if (!relation) return [column, null] as const;
      if (!relationColors.has(relation)) relationColors.set(relation, RELATION_COLORS[relationColors.size % RELATION_COLORS.length]!);
      return [column, { relation, color: relationColors.get(relation)! }] as const;
    }));
    const table = document.createElement("table");
    const sortedColumns = new Set((entry.sqlSource?.sorts ?? []).map((sort) => sort.column));
    const columnWidths = columns.map((column, columnIndex) => {
      // The header carries a sort indicator (for example "▲2") when the column is sorted, so reserve room for it.
      let width = column.length + (sortedColumns.has(column) ? 3 : 0) + (column.includes(".") ? 3 : 0);
      for (const [rowIndex, row] of rows.entries()) {
        const change = changes.get(changeKey(rowIndex, column));
        const value = change ? change.value ?? "" : row[columnIndex] ?? "";
        width = Math.max(width, value.length);
      }
      const key = widthKey(contextName, column);
      const chars = automaticColumnChars.get(key) ?? Math.max(4, Math.min(width, INLINE_MAX_COLUMN_CHARS));
      automaticColumnChars.set(key, chars);
      return chars;
    });
    const colgroup = document.createElement("colgroup");
    const selectColumn = document.createElement("col");
    selectColumn.style.width = "28px";
    colgroup.append(selectColumn);
    const widthParts = columns.map((column, columnIndex) => {
      const dragged = resizedColumnWidths.get(widthKey(contextName, column));
      const hasLookup = lookup && !keyColumns.includes(column) && lookup.targetFor(column);
      return dragged !== undefined ? `${dragged}px` : `${columnWidths[columnIndex]}ch + ${hasLookup ? 66 : 44}px`;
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
      const label = document.createElement("button");
      label.type = "button";
      label.className = "query-oquery-inline-column-label";
      label.textContent = column;
      label.disabled = !onSortChange;
      label.title = "Click to sort; Shift/Ctrl + click for multi-sort";
      label.setAttribute("aria-label", `Sort ${column}`);
      label.addEventListener("click", (event) => {
        event.stopPropagation();
        onSortChange?.(nextGridSorts(entry.sqlSource?.sorts ?? [], column, event.shiftKey || event.ctrlKey));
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
      if (lookup && !(entry.result?.keyColumns ?? []).includes(column)) {
        // Key columns are skipped: a one-to-many relation is seen from its primary key and is not a lookup.
        const target = lookup.targetFor(column);
        if (target) th.append(buildLookupButton(column, target, () => lookup.onOpen(column, target)));
      }
      const sorts = entry.sqlSource?.sorts ?? [];
      const position = sorts.findIndex((sort) => sort.column === column);
      if (position >= 0) {
        th.classList.add("is-sorted");
        const indicator = document.createElement("span");
        indicator.className = "query-oquery-inline-sort";
        indicator.textContent = `${sorts[position]!.descending ? "▼" : "▲"}${sorts.length > 1 ? position + 1 : ""}`;
        label.append(indicator);
      }
      th.setAttribute("aria-sort", position < 0 ? "none" : sorts[position]!.descending ? "descending" : "ascending");
      const options = toolButton("⋯", `Options for ${column}`, () => showColumnOptions(options, column));
      options.className = "query-oquery-inline-column-options";
      options.setAttribute("aria-haspopup", "dialog");
      options.setAttribute("aria-expanded", "false");
      options.addEventListener("click", (event) => event.stopPropagation());
      th.append(options);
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
        const width = Math.max(MIN_COLUMN_WIDTH, Math.round(th.getBoundingClientRect().width) + (event.key === "ArrowLeft" ? -16 : 16));
        cols[columnIndex]!.style.width = `${width}px`;
        table.style.width = "max-content";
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
        td.append(buildCellEditor(type, `${column} row ${rowIndex + 1}`, edit, commit));
        tr.append(td);
      });
      tbody.append(tr);
    }
    table.append(colgroup, thead, tbody);
    body.append(table);
  }

  node.append(head);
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
  if (!collapsed && pages > 1 && entry.result) {
    const pager = document.createElement("div");
    pager.className = "query-oquery-inline-pager";
    const currentPage = entry.result.page ?? 1;
    const pageSize = resultPageSize(entry);
    const total = entry.result.totalRecords;
    const previous = document.createElement("button");
    previous.type = "button";
    previous.textContent = "‹ Previous";
    previous.disabled = currentPage <= 1;
    previous.addEventListener("click", () => onPageChange?.(currentPage - 1));
    const next = document.createElement("button");
    next.type = "button";
    next.textContent = "Next ›";
    next.disabled = currentPage >= pages;
    next.addEventListener("click", () => onPageChange?.(currentPage + 1));
    const label = document.createElement("span");
    label.className = "query-oquery-inline-pager-label";
    const first = (currentPage - 1) * pageSize + 1;
    const last = Math.min(currentPage * pageSize, total);
    label.textContent = `${first}–${last} of ${total} · Page ${currentPage} of ${pages}`;
    pager.append(previous, label, next);
    node.append(pager);
  }
  setInlineResultLoading(node, loading);
  return { node, height };
}
