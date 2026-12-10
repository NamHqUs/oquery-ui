import type { GridSort } from "../../../services/dynamic-query-service";
import type { LookupTarget } from "../lookup-projection";
import { buildMasterRow, columnsByMaster, moveWithinMaster, type OwnerOf } from "./grid-master";
import { openRelationPicker } from "./grid-relation-picker";
import { button, el, sortIndicator } from "./grid-dom";
import { collectionOwnerOf } from "./grouped-builder";
import {
  alignOf,
  copyValueOf,
  describeColumnFilter,
  displayValue,
  editValueOf,
  filterTextForCells,
  isDateTimeLocal,
  normalizedType,
  pasteValueOf,
  withDefaultOperator,
} from "./grid-format";
import { buildDateTimePicker } from "./grid-datetime-picker";
import { openFilterMenu } from "./grid-filter-menu";
import { filterFieldOf } from "./grid-statement";
import type { GridPopover } from "./grid-popover";
import { nextGridSorts } from "./grid-sort";
import { changeKey, type ActiveCell, type CellSelection, type GridUiState } from "./grid-state";
import { bindSelectionHover, selectionActionsOf, type SelectionAction } from "./grid-selection-menu";
import type { InlineAttachOptions, InlineCollectionMasters, InlineGridOptions, InlineRowSelection } from "./grid-types";
import {
  collapsedMasterCssWidth,
  fittedColumnWidth,
  headerCssWidth,
  minColumnWidthFor,
  valueCssWidth,
  SELECT_COLUMN_WIDTH,
} from "./grid-widths";

// One color per relation, in order of first appearance. Red is avoided because it marks errors.
export const RELATION_COLORS = ["#fbbf24", "#34d399", "#f472b6", "#67e8f9", "#b5fdf9"];

export type TableContext = {
  options: InlineGridOptions;
  state: GridUiState;
  popover: GridPopover;
  currentSorts: () => GridSort[];
  appliedFilters: Record<string, string>;
  showFilters: boolean;
  height: number;
  // A lookup is open over this grid: only a header's Alt-click (its lookup) still acts.
  locked: boolean;
  // The lookup drawer built over this grid, when one is open. Its header color follows the root column.
  drawer?: InlineLookupDrawer;
};

type ColumnModel = {
  name: string;
  index: number;
  type: ReturnType<typeof normalizedType>;
  isKey: boolean;
  target: LookupTarget | null;
  relation: { name: string; color: string } | null;
};

const PAGE_JUMP_ROWS = 10;
const RESIZE_STEP_PX = 16;
// Pointer movement below this distance (in px) is a click, not a resize.
const COLUMN_DRAG_START_PX = 6;

const FILTER_PLACEHOLDERS: Record<ColumnModel["type"], string> = {
  String: "Contains…",
  Number: "= 10, > 5…",
  Datetime: "2025, 2025-11, *-12…",
  Boolean: "true / false",
};

function widthKey(column: string): string {
  return column;
}

// The drag in progress, if any. Starting another drag, or fitting a column, ends it first.
let endActiveColumnResize: (() => void) | null = null;

type ResizeMember = { column: string; col: HTMLTableColElement; startWidth: number };

// Dragging a header's right edge sets the width of its columns. A master's grip passes all of its columns, which scale together in proportion.
// The table widens by the change in total width, and the widths are kept for later rebuilds.
function startColumnResize(event: MouseEvent, table: HTMLTableElement, state: GridUiState, members: ResizeMember[], grip: HTMLElement, minWidth: number) {
  event.preventDefault();
  event.stopPropagation();
  endActiveColumnResize?.();
  const startX = event.clientX;
  const originalColWidths = members.map((member) => member.col.style.width);
  const originalTableWidth = table.style.width;
  const startTableWidth = table.getBoundingClientRect().width;
  const startTotal = members.reduce((sum, member) => sum + member.startWidth, 0);
  let widths = members.map((member) => member.startWidth);
  let dragging = false;
  grip.classList.add("is-active");
  const apply = () => {
    members.forEach((member, index) => {
      member.col.style.width = `${widths[index]}px`;
    });
    grip.setAttribute("aria-valuenow", String(widths.reduce((sum, width) => sum + width, 0)));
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
    // The columns never jump to the minimum width on their first step, so a small drag stays near their widths.
    // The change is shared by width, so a group keeps its proportions. A zero-width column takes an equal share.
    const floor = members.reduce((sum, member) => sum + Math.min(minWidth, member.startWidth), 0);
    const target = Math.max(floor, startTotal + delta);
    widths = members.map((member) => {
      const share = startTotal > 0 ? member.startWidth / startTotal : 1 / members.length;
      return Math.max(Math.min(minWidth, member.startWidth), Math.round(member.startWidth + (target - startTotal) * share));
    });
    // Keeping an explicit table width prevents fixed-layout tables from redistributing the space across every column.
    const total = widths.reduce((sum, width) => sum + width, 0);
    table.style.width = `${startTableWidth + total - startTotal}px`;
    apply();
  };
  const end = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", end);
    grip.classList.remove("is-active");
    if (endActiveColumnResize === end) endActiveColumnResize = null;
    if (dragging) {
      apply();
      members.forEach((member, index) => state.resizedWidths.set(widthKey(member.column), widths[index]!));
    } else {
      // A click is not a resize: the columns keep exactly their automatic widths.
      members.forEach((member, index) => {
        member.col.style.width = originalColWidths[index]!;
      });
      table.style.width = originalTableWidth;
    }
  };
  endActiveColumnResize = end;
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", end);
}

function keyValuesOf(columns: string[], keyColumns: string[], row: (string | null)[]): Record<string, string> {
  return Object.fromEntries(keyColumns.map((keyColumn) => [keyColumn, row[columns.indexOf(keyColumn)] ?? ""]));
}

// Ticking or unticking a lookup column stages it; the root query changes only when the lookup's Attach button runs. The zone rebuilds after each change, so the box and the button count show the staged state.
function buildAttachCheckbox(attach: InlineAttachOptions, column: string): HTMLInputElement {
  const expression = attach.expressionFor(column);
  const attached = attach.isAttached(expression);
  const box = el("input", "query-oquery-inline-attach");
  box.type = "checkbox";
  box.checked = attached;
  box.dataset.focusKey = `attach:${expression}`;
  box.title = attached ? `Uncheck to remove ${expression} from the query` : `Check to add ${expression} to the query`;
  box.setAttribute("aria-label", box.title);
  // The header's sort click must not run for a checkbox press.
  box.addEventListener("click", (event) => event.stopPropagation());
  box.addEventListener("change", () => attach.onToggle(expression, attached));
  return box;
}

const ALT_HELD_CLASS = "query-oquery-alt-held";
let altKeyTracking = false;

// Holding Alt marks the page, so a lookup cell shows a pointer before the click. The capture listener runs before the grid stops key events.
function trackAltKey(): void {
  if (altKeyTracking) return;
  altKeyTracking = true;
  const setHeld = (held: boolean) => document.documentElement.classList.toggle(ALT_HELD_CLASS, held);
  window.addEventListener("keydown", (event) => setHeld(event.altKey), true);
  window.addEventListener("keyup", (event) => setHeld(event.altKey), true);
  window.addEventListener("blur", () => setHeld(false));
}

// The collection a result column belongs to, or undefined for a root column. The grouped builder and the column name decide first;
// otherwise the collection the statement projects the column from (an alias such as AverageRating has no path in its name).
export function masterOwnerOf(collections: InlineCollectionMasters | undefined, column: string): string | undefined {
  if (!collections) return undefined;
  const paths = collections.collections.map((collection) => collection.path);
  return collectionOwnerOf(column, paths, collections.builder ?? null) ?? collections.columnOwners?.get(column);
}

// The master row is shown only when a column belongs to a collection. Root-only grids (lookup columns included) have just the root master, so it is hidden.
export function showsMasterRow(columns: string[], collections: InlineCollectionMasters | undefined): boolean {
  return columns.some((column) => masterOwnerOf(collections, column) !== undefined);
}

export function buildGridBody(context: TableContext): HTMLElement {
  trackAltKey();
  const { options, state, popover, appliedFilters, showFilters, locked } = context;
  const result = options.entry.result!;
  const { columns, rows } = result;
  const compact = options.variant === "compact";
  // A compact grid (a lookup's Records grid) edits and selects rows only when it has the handlers to save and delete them.
  // A pick-mode grid (a lookup opened from the Add new... form) does neither: a row click picks it.
  const picking = !!options.onPickRow;
  const pending = options.entry.structurePending === true;
  const editable = (!compact || !!options.onSaveChanges) && !pending && !picking;
  const selectable = (!compact || !!options.onDeleteRows) && !picking;
  const keyColumns = result.keyColumns ?? [];
  const lookup = options.lookup;
  const attach = options.attach;
  // Only an attachable grid (a lookup's Records grid) draws a checkbox in each header, so its widths reserve room for it.
  const minWidth = minColumnWidthFor(!!attach);
  const sorts = context.currentSorts();
  const rebuild = () => options.onModeChange("data");

  const body = el("div", "query-oquery-inline-body is-grid");
  body.style.height = `${context.height}px`;
  // A grid that was replaced is detached; its scroll must not overwrite the position of the grid that replaced it.
  body.addEventListener("scroll", () => {
    if (body.isConnected) state.scroll = { left: body.scrollLeft, top: body.scrollTop };
  }, { passive: true });

  // With masters, every column of one master shares that master's color, root included, and its master header uses the same color.
  // Without masters (lookup Records grids), a column keeps the color of the path before its last dot, and a ref key the path it browses.
  const relationColors = new Map<string, string>();
  const colorFor = (key: string): string => {
    if (!relationColors.has(key)) relationColors.set(key, RELATION_COLORS[relationColors.size % RELATION_COLORS.length]!);
    return relationColors.get(key)!;
  };
  const masterPaths = options.collections?.collections.map((collection) => collection.path) ?? [];
  const ownerOf: OwnerOf = (column) => masterOwnerOf(options.collections, column);
  const typeOf = (index: number): ReturnType<typeof normalizedType> => {
    const declared = normalizedType(result.columnTypes?.[index]);
    if (declared !== "String") return declared;
    const values = rows
      .map((row) => row[index])
      .filter((value): value is string => typeof value === "string" && value.trim() !== "");
    return values.length > 0 && values.every((value) => Number.isFinite(Number(value))) ? "Number" : declared;
  };
  // Columns are shown master by master, so each master has one header. Result indexes are kept for reading row values.
  const shown = columnsByMaster(columns, ownerOf);
  const models: ColumnModel[] = shown.map((name) => {
    const index = columns.indexOf(name);
    const isKey = keyColumns.includes(name);
    // Only a foreign-key column is a lookup column: Alt+Click, the lookup menu, and the lookup styling apply to it alone.
    const found = lookup && !isKey ? lookup.targetFor(name) : null;
    const target = found?.fkColumn ? found : null;
    let relation: ColumnModel["relation"] = null;
    if (options.collections) {
      const owner = ownerOf(name);
      relation = { name: owner ?? options.collections.entityName, color: colorFor(owner ?? "") };
    } else {
      // Read the dotted form, so a count shown as Count(Orders) keeps the color of Orders.Count().
      const expression = filterFieldOf(name);
      const dot = expression.lastIndexOf(".");
      const relationPath = dot > 0 ? expression.slice(0, dot) : target?.path.join(".") ?? null;
      if (relationPath) relation = { name: relationPath, color: colorFor(relationPath) };
    }
    return { name, index, type: typeOf(index), isKey, target, relation };
  });
  const drawerColor = models.find((model) => model.name === context.drawer?.rootColumn)?.relation?.color;
  if (drawerColor) context.drawer!.node.style.setProperty("--lookup-color", drawerColor);

  const table = el("table", "query-oquery-inline-table");
  table.setAttribute("role", "grid");
  table.setAttribute("aria-label", compact ? `${result.name ?? "Lookup"} records` : `${options.contextName} result`);
  if (!editable) table.setAttribute("aria-readonly", "true");

  // Widths are measured once per column, so a refreshed page keeps them until the column is fitted again. The header width follows the label the column shows.
  // The master header already names the owner, so a column's label drops that prefix. Its name stays the key everywhere else.
  const labelOf = (model: ColumnModel): string => {
    const owner = options.collections && model.relation ? model.relation.name : null;
    return owner && model.name.toLowerCase().startsWith(`${owner.toLowerCase()}.`) ? model.name.slice(owner.length + 1) : model.name;
  };
  const collapsedMasters = new Set(options.collections?.builder?.collections.filter((node) => node.collapsed).map((node) => node.path) ?? []);
  // How many columns each master shows, so a collapsed master's title width is shared by its columns instead of repeated in each.
  const masterSizes = new Map<string, number>();
  for (const name of shown) {
    const owner = ownerOf(name);
    if (owner !== undefined) masterSizes.set(owner, (masterSizes.get(owner) ?? 0) + 1);
  }
  const widthParts = models.map((model) => {
    const dragged = state.resizedWidths.get(widthKey(model.name));
    if (dragged !== undefined) return `${dragged}px`;
    // A collapsed master keeps its columns, and its title and icons must still fit across them. Each column takes an equal share of that width,
    // so a master whose fitted columns already span the title keeps their widths, the same as when it is expanded.
    const owner = ownerOf(model.name);
    const masterFloor = owner !== undefined && collapsedMasters.has(owner)
      ? `calc((${collapsedMasterCssWidth(owner)}) / ${masterSizes.get(owner) ?? 1})`
      : null;
    let cached = state.automaticWidths.get(widthKey(model.name));
    if (!cached) {
      const values = rows.map((row, rowIndex) => {
        const change = state.changes.get(changeKey(rowIndex, model.name));
        return displayValue(model.type, change ? change.value : row[model.index] ?? null);
      });
      cached = { value: valueCssWidth(values) };
      // Blank placeholder rows give no widths, so they are not kept for the rows that follow.
      if (!options.entry.structurePending) state.automaticWidths.set(widthKey(model.name), cached);
    }
    const fitted = fittedColumnWidth(headerCssWidth(labelOf(model)), cached.value, !!attach);
    return masterFloor ? `max(${fitted}, ${masterFloor})` : fitted;
  });
  const headCells = new Map<string, HTMLElement>();
  const colgroup = el("colgroup");
  if (selectable) {
    const selectCol = el("col");
    selectCol.style.width = `${SELECT_COLUMN_WIDTH}px`;
    colgroup.append(selectCol);
  }
  const cols = widthParts.map((part) => {
    const col = el("col");
    col.style.width = `calc(${part})`;
    colgroup.append(col);
    return col;
  });
  table.style.width = `calc(${[selectable ? `${SELECT_COLUMN_WIDTH}px` : "", ...widthParts].filter(Boolean).join(" + ")})`;
  if (rows.length === 0) table.style.minWidth = "calc(36ch + 20px)";

  const fitColumns = (columnNames: string[]) => {
    endActiveColumnResize?.();
    for (const column of columnNames) {
      state.resizedWidths.delete(widthKey(column));
      state.automaticWidths.delete(widthKey(column));
    }
    rebuild();
  };
  const fitColumn = (column: string) => fitColumns([column]);

  // Every column of one master, in display order. The root master has owner undefined.
  const columnsOfMaster = (owner: string | undefined): string[] => shown.filter((name) => ownerOf(name) === owner);
  const startMasterResize = (owner: string | undefined, event: MouseEvent, grip: HTMLElement) => {
    const members = columnsOfMaster(owner).map((column) => ({
      column,
      col: cols[shown.indexOf(column)]!,
      startWidth: headCells.get(column)?.getBoundingClientRect().width ?? 0,
    }));
    startColumnResize(event, table, state, members, grip, minWidth);
  };

  const thead = el("thead");
  if (options.collections) {
    const masters = options.collections;
    const reorder = options.onColumnReorder && !locked ? options.onColumnReorder : undefined;
    const picker = options.relationPicker;
    // A path takes the color of the master it lives under: itself when it is a master, else the longest master it starts with.
    const masterOfPath = (expression: string | null): string => {
      if (expression === null) return "";
      return masterPaths.includes(expression) ? expression : collectionOwnerOf(expression, masterPaths, null) ?? "";
    };
    if (picker) picker.colorOf = (expression) => relationColors.get(masterOfPath(expression));
    // A master's visibility button is a shortcut into the one Fields visibility popup, scoped to that master's path.
    const onVisibility = picker && !locked
      ? (owner: string | undefined, trigger: HTMLElement) => {
        picker.state.context = owner ?? null;
        openRelationPicker(popover, picker, trigger, { expandOnly: owner ?? "" });
      }
      : undefined;
    if (showsMasterRow(columns, masters)) thead.append(buildMasterRow({
      columns: shown,
      ownerOf,
      masters,
      selectable,
      onReorder: reorder,
      onVisibility,
      colorOf: (owner) => relationColors.get(owner ?? ""),
      onResize: locked ? undefined : startMasterResize,
      onFit: (owner) => fitColumns(columnsOfMaster(owner)),
    }));
  }

  const headRow = el("tr", "query-oquery-inline-head-row");
  // The checkbox column's body cells, which open the selection menu on hover.
  const selectColumnCells: HTMLElement[] = [];
  if (selectable) {
    const selectHeader = el("th", "is-select");
    selectHeader.scope = "col";
    const visibleRows = rows.length;
    const all = el("input");
    all.type = "checkbox";
    all.className = "query-oquery-inline-select-all";
    all.setAttribute("aria-label", "Select all rows on this page");
    all.checked = visibleRows > 0 && state.selection.size === visibleRows;
    all.indeterminate = state.selection.size > 0 && state.selection.size < visibleRows;
    all.disabled = visibleRows === 0 || !options.onDeleteRows || locked;
    const selectRows = (on: boolean) => {
      if (on) rows.forEach((row, rowIndex) => state.selection.set(rowIndex, { rowIndex, keyValues: keyValuesOf(columns, keyColumns, row) }));
      else state.selection.clear();
      rebuild();
    };
    all.addEventListener("change", () => selectRows(all.checked));
    // The master checkbox's menu offers the same gating as the checkbox itself: nothing to select, or no row actions, disables it.
    const masterActions = (): SelectionAction[] => {
      const unavailable = locked || !options.onDeleteRows || visibleRows === 0;
      return [
        { label: "Select all rows", icon: "check", disabled: unavailable || state.selection.size === visibleRows, run: () => selectRows(true) },
        { label: "Clear selection", icon: "close", disabled: unavailable || state.selection.size === 0, run: () => selectRows(false) },
      ];
    };
    selectHeader.append(all);
    headRow.append(selectHeader);
    bindSelectionHover([selectHeader], masterActions, popover, locked);
  }
  for (const model of models) {
    const { name: column, target } = model;
    const th = el("th", "query-oquery-inline-th");
    th.scope = "col";
    th.dataset.column = column;
    headCells.set(column, th);
    const details = [model.type, model.isKey ? "key" : null, model.relation ? `from ${model.relation.name}` : null].filter(Boolean).join(" · ");
    th.title = details ? `${column}\n${details}` : column;
    const position = sorts.findIndex((sort) => sort.column === column);
    const direction = position < 0 ? null : sorts[position]!.descending ? "desc" : "asc";
    th.setAttribute("aria-sort", direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none");
    if (model.relation) {
      th.classList.add("is-relation");
      th.style.setProperty("--relation-color", model.relation.color);
    }
    // Same condition as the lookup cells, so a lookup header takes the font color those cells use.
    if (target?.fkColumn) th.classList.add("is-lookup");
    if (alignOf(model.type) === "end") th.classList.add("is-num");
    if (lookup?.activeColumn === column) th.classList.add("is-lookup-active");
    if (appliedFilters[column]) th.classList.add("is-filtered");

    const content = el("div", "query-oquery-inline-th-content");
    if (attach) content.append(buildAttachCheckbox(attach, column));
    const label = el("button", "query-oquery-inline-column-label");
    label.type = "button";
    label.append(el("span", "query-oquery-inline-column-name", labelOf(model)));
    label.disabled = !options.onSortChange && !target;
    label.title = target
      ? "Click to sort · Shift-click to add to sort · Alt-click to browse related records"
      : "Click to sort · Shift-click to add to sort";
    label.setAttribute("aria-label", target ? `Sort ${column}; Alt-click to browse ${target.refEntity}` : `Sort ${column}`);
    content.append(label);
    if (appliedFilters[column]) {
      const dot = el("span", "query-oquery-inline-filter-dot");
      dot.title = `Filtered: ${describeColumnFilter(appliedFilters[column]!)}`;
      dot.setAttribute("aria-label", dot.title);
      dot.setAttribute("role", "img");
      content.append(dot);
    }
    th.append(content, sortIndicator(direction, position >= 0 && sorts.length > 1 ? position + 1 : null));

    th.addEventListener("click", (event) => {
      if ((event.target as Element).closest(".query-oquery-inline-col-resize")) return;
      event.stopPropagation();
      // While a lookup is open, the root grid takes no clicks: the lookup drawer covers its headers.
      if (locked) return;
      if (event.altKey && target && lookup) {
        event.preventDefault();
        lookup.onOpen(column, target, undefined, model.relation?.color);
        return;
      }
      if (!options.onSortChange) return;
      options.onSortChange(nextGridSorts(context.currentSorts(), column, event.shiftKey));
    });
    if (options.onSortChange && !locked) th.classList.add("is-sortable");

    const grip = el("span", "query-oquery-inline-col-resize");
    grip.title = "Drag to resize · double-click to fit";
    grip.tabIndex = 0;
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-orientation", "vertical");
    grip.setAttribute("aria-label", `Resize ${column}`);
    grip.setAttribute("aria-valuemin", String(minWidth));
    grip.setAttribute("aria-valuenow", String(state.resizedWidths.get(widthKey(column)) ?? minWidth));
    grip.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const previousWidth = th.getBoundingClientRect().width;
      const width = Math.max(minWidth, Math.round(previousWidth) + (event.key === "ArrowLeft" ? -RESIZE_STEP_PX : RESIZE_STEP_PX));
      cols[model.index]!.style.width = `${width}px`;
      table.style.width = `${table.getBoundingClientRect().width + width - previousWidth}px`;
      state.resizedWidths.set(widthKey(column), width);
      grip.setAttribute("aria-valuenow", String(width));
    });
    grip.addEventListener("dblclick", (event) => {
      event.stopPropagation();
      fitColumn(column);
    });
    grip.addEventListener("mousedown", (event) => startColumnResize(event, table, state, [{ column, col: cols[model.index]!, startWidth: th.getBoundingClientRect().width }], grip, minWidth));
    grip.addEventListener("click", (event) => event.stopPropagation());
    th.append(grip);

    if (options.onColumnReorder && !locked) {
      const onColumnReorder = options.onColumnReorder;
      // Dragging a header onto another header moves the dragged column to the target's position.
      th.draggable = true;
      th.classList.add("is-draggable");
      th.addEventListener("dragstart", (event) => {
        event.dataTransfer?.setData("text/plain", column);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        th.classList.add("is-dragging");
      });
      th.addEventListener("dragend", () => th.classList.remove("is-dragging"));
      th.addEventListener("dragover", (event) => {
        event.preventDefault();
        th.classList.add("is-drop-target");
      });
      th.addEventListener("dragleave", () => th.classList.remove("is-drop-target"));
      th.addEventListener("drop", (event) => {
        event.preventDefault();
        th.classList.remove("is-drop-target");
        const dragged = event.dataTransfer?.getData("text/plain") ?? "";
        if (!dragged || dragged === column) return;
        // A field reorders only inside its master; moving it to another master is refused.
        const next = moveWithinMaster(shown, ownerOf, dragged, column);
        if (next) onColumnReorder(next);
      });
    }
    headRow.append(th);
  }
  thead.append(headRow);

  if (options.onFilterChange && showFilters) {
    const onFilterChange = options.onFilterChange;
    // Filters are applied by the server, so a change commits on Enter or blur and reruns the context.
    const filterRow = el("tr", "query-oquery-inline-filter-row");
    if (selectable) filterRow.append(el("th", "is-select"));
    const inputs = models.map((model) => {
      const th = el("th");
      const input = el("input", "query-oquery-inline-filter-input");
      input.type = "search";
      input.value = appliedFilters[model.name] ?? "";
      input.placeholder = FILTER_PLACEHOLDERS[model.type];
      input.title = input.value ? `${describeColumnFilter(input.value)} · operators: = <> != > >= < <= BETWEEN IN LIKE STARTS WITH ENDS WITH IS NULL` : "Type a value (contains) or start with an operator: = <> != > >= < <= BETWEEN IN LIKE STARTS WITH ENDS WITH IS NULL";
      input.setAttribute("aria-label", `Filter ${model.name}`);
      input.dataset.focusKey = `${options.contextName}\u0000filter\u0000${model.name}`;
      th.append(input);
      filterRow.append(th);
      return { column: model.name, type: model.type, input };
    });
    let lastFilters = appliedFilters;
    const commitFilters = () => {
      const filters = Object.fromEntries(inputs.map(({ column, type, input }) => [column, withDefaultOperator(input.value, type)] as const).filter(([, value]) => value !== ""));
      const same = Object.keys(filters).length === Object.keys(lastFilters).length
        && Object.entries(filters).every(([column, value]) => lastFilters[column] === value);
      if (same) return;
      lastFilters = filters;
      onFilterChange(filters);
    };
    for (const { input } of inputs) {
      input.addEventListener("change", commitFilters);
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        commitFilters();
      });
    }
    // A lookup opened from a cell asks for its filter to be ready to change: the text is selected once, on the first build that shows it.
    const focusColumn = state.focusFilter;
    const focused = focusColumn === undefined ? undefined : inputs.find(({ column }) => column === focusColumn)?.input;
    if (focused) {
      state.focusFilter = undefined;
      queueMicrotask(() => {
        if (!focused.isConnected) return;
        focused.focus({ preventScroll: true });
        focused.select();
      });
    }
    thead.append(filterRow);
  }

  const tbody = el("tbody");
  const columnOffset = selectable ? 1 : 0;
  if (rows.length === 0 && !pending) {
    const tr = el("tr");
    const td = el("td", "is-empty", "No records matched this query.");
    td.colSpan = Math.max(columns.length, 1) + columnOffset;
    // Focusable so the click keeps focus in the grid; otherwise Monaco keeps the keyboard and Alt+R opens nothing in the grid.
    td.tabIndex = 0;
    td.addEventListener("mousedown", () => td.focus());
    tr.append(td);
    tbody.append(tr);
  }
  const changes = state.changes;
  const showChangedOnly = changes.size > 0 && state.changedOnly;
  const changedRowIndexes = showChangedOnly ? new Set([...changes.values()].map((change) => change.rowIndex)) : null;
  const firstVisibleRow = rows.findIndex((_, rowIndex) => !changedRowIndexes || changedRowIndexes.has(rowIndex));
  const active = state.activeCell && columns.includes(state.activeCell.column) && state.activeCell.row < rows.length
    ? state.activeCell
    : firstVisibleRow >= 0 && columns.length ? { row: firstVisibleRow, column: columns[0]! } : undefined;
  let focusTarget: HTMLElement | null = null;

  const currentEditValue = (rowIndex: number, model: ColumnModel): string | null => {
    const change = changes.get(changeKey(rowIndex, model.name));
    return change ? change.value : editValueOf(model.type, rows[rowIndex]![model.index] ?? null);
  };

  // Records an edit. Returning to the original value drops the change. `next` is where the active cell goes afterwards;
  // `focus` is false when the edit ended because focus moved elsewhere, so the rebuilt grid does not take it back.
  const commitCell = (rowIndex: number, model: ColumnModel, value: string | null, next?: { row: number; column: string }, focus = true) => {
    const raw = rows[rowIndex]![model.index] ?? null;
    const key = changeKey(rowIndex, model.name);
    if (value === editValueOf(model.type, raw)) changes.delete(key);
    else {
      const row = rows[rowIndex]!;
      changes.set(key, {
        rowIndex,
        column: model.name,
        value,
        originalValue: raw,
        keyValues: keyValuesOf(columns, keyColumns, row),
        rowValues: Object.fromEntries(columns.map((name, index) => [name, row[index] ?? ""])),
      });
    }
    if (changes.size === 0) state.changedOnly = false;
    state.activeCell = next ?? { row: rowIndex, column: model.name };
    state.focusActiveCell = focus;
    rebuild();
  };

  const cycleBoolean = (rowIndex: number, model: ColumnModel) => {
    const edit = currentEditValue(rowIndex, model);
    commitCell(rowIndex, model, edit === null ? "true" : edit === "true" ? "false" : null);
  };

  for (const [rowIndex, row] of rows.entries()) {
    if (changedRowIndexes && !changedRowIndexes.has(rowIndex)) continue;
    const tr = el("tr");
    tr.dataset.row = String(rowIndex);
    if (picking) tr.classList.add("is-pickable");
    if (selectable) {
      const selected = state.selection.has(rowIndex);
      tr.classList.toggle("is-selected", selected);
      const selectCell = el("td", "is-select");
      const selector = el("input", "query-oquery-inline-row-select");
      selector.type = "checkbox";
      selector.checked = selected;
      selector.setAttribute("aria-label", `Select row ${rowIndex + 1}`);
      selectCell.append(selector);
      tr.append(selectCell);
      selectColumnCells.push(selectCell);
    }
    for (const model of models) {
      const td = el("td", "query-oquery-inline-cell");
      td.dataset.column = model.name;
      // Every lookup cell reads the same, and its tooltip says how to open the referenced record.
      if (model.target?.fkColumn) {
        td.classList.add("is-lookup-cell");
        td.title = "Alt+Click to view detail";
      }
      const raw = row[model.index] ?? null;
      const change = changes.get(changeKey(rowIndex, model.name));
      const edit = change ? change.value : editValueOf(model.type, raw);
      const align = alignOf(model.type);
      if (align !== "start") td.classList.add(align === "end" ? "is-num" : "is-bool");
      if (change) td.classList.add("is-changed");
      const isActive = active?.row === rowIndex && active.column === model.name;
      td.tabIndex = isActive ? 0 : -1;
      if (isActive && state.focusActiveCell) focusTarget = td;
      if (model.type === "Boolean" && editable) {
        const box = el("input", "query-oquery-inline-cell-check");
        box.type = "checkbox";
        box.tabIndex = -1;
        box.checked = edit === "true";
        box.indeterminate = edit === null;
        box.setAttribute("aria-label", `${model.name} row ${rowIndex + 1}`);
        // The click is cancelled because the commit redraws the grid with the cycled state.
        box.addEventListener("click", (event) => {
          event.preventDefault();
          cycleBoolean(rowIndex, model);
        });
        td.append(box);
      } else {
        const text = pending ? "" : displayValue(model.type, change ? change.value : raw);
        const isNull = !pending && (change ? change.value : raw) === null;
        const value = el("span", isNull ? "query-oquery-inline-value is-null" : "query-oquery-inline-value", text);
        td.append(value);
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  if (state.focusActiveCell) {
    state.focusActiveCell = false;
    const target = focusTarget as HTMLElement | null;
    // The zone moves the new cells into the live grid synchronously; focus once that has happened.
    if (target) queueMicrotask(() => {
      if (target.isConnected) target.focus({ preventScroll: false });
    });
  }

  // Cell interaction is delegated: one set of listeners serves every cell of the page.
  const cellOf = (target: EventTarget | null): HTMLTableCellElement | null =>
    target instanceof Element ? target.closest<HTMLTableCellElement>("td.query-oquery-inline-cell") : null;
  const modelOf = (td: HTMLTableCellElement) => models.find((model) => model.name === td.dataset.column)!;
  const rowOf = (td: HTMLTableCellElement) => Number((td.parentElement as HTMLTableRowElement).dataset.row);
  const activate = (td: HTMLTableCellElement, focus = true) => {
    for (const cell of Array.from(tbody.querySelectorAll<HTMLElement>('td.query-oquery-inline-cell[tabindex="0"]'))) {
      if (cell !== td) cell.tabIndex = -1;
    }
    td.tabIndex = 0;
    state.activeCell = { row: rowOf(td), column: td.dataset.column! };
    if (focus) td.focus({ preventScroll: false });
  };

  const cellAt = (rowElement: Element | null | undefined, columnIndex: number): HTMLTableCellElement | null => {
    if (!(rowElement instanceof HTMLTableRowElement)) return null;
    return (rowElement.cells[columnIndex + columnOffset] as HTMLTableCellElement | undefined) ?? null;
  };

  const neighbour = (td: HTMLTableCellElement, rowDelta: number, columnDelta: number): HTMLTableCellElement | null => {
    const bodyRows = Array.from(tbody.rows).filter((candidate) => candidate.dataset.row !== undefined);
    const rowPosition = bodyRows.indexOf(td.parentElement as HTMLTableRowElement);
    const columnIndex = modelOf(td).index;
    const nextRow = Math.max(0, Math.min(bodyRows.length - 1, rowPosition + rowDelta));
    const nextColumn = Math.max(0, Math.min(models.length - 1, columnIndex + columnDelta));
    return cellAt(bodyRows[nextRow], nextColumn);
  };

  // Double-clicking a datetime cell opens the calendar popup. Its draft changes with each pick and Apply commits it.
  // Escape and an outside click discard the draft.
  const openDateTimePicker = (td: HTMLTableCellElement, model: ColumnModel, rowIndex: number) => {
    const edit = currentEditValue(rowIndex, model);
    const content = buildDateTimePicker(edit, {
      onApply: (value) => {
        popover.close();
        if (value === edit) activate(td);
        else commitCell(rowIndex, model, value);
      },
      onClear: () => {
        popover.close();
        commitCell(rowIndex, model, null);
      },
    });
    popover.open(td, model.name, content, td, undefined, { picker: "datetime", header: false });
  };

  // Enter, F2 and a typed character edit the cell's value directly.
  const beginEdit = (td: HTMLTableCellElement, initialText?: string) => {
    if (!editable || td.classList.contains("is-editing")) return;
    const model = modelOf(td);
    const rowIndex = rowOf(td);
    if (model.type === "Boolean") {
      cycleBoolean(rowIndex, model);
      return;
    }
    const edit = currentEditValue(rowIndex, model);
    const label = `${model.name} row ${rowIndex + 1}`;
    const saved = Array.from(td.childNodes);
    // A typed character starts a text edit. A datetime ignores it, since the value must be a complete date.
    const typed = model.type === "Datetime" ? undefined : initialText;
    const focusTarget = el("input", "query-oquery-inline-cell-input");
    focusTarget.type = model.type === "Datetime" && (edit === null || isDateTimeLocal(edit)) ? "datetime-local" : "text";
    focusTarget.value = typed ?? edit ?? "";
    focusTarget.setAttribute("aria-label", label);
    const readValue = () => (model.type === "Datetime" && focusTarget.value === "" ? null : focusTarget.value);
    td.classList.add("is-editing");
    td.replaceChildren(focusTarget);
    let finished = false;
    const finish = (commit: boolean, move?: HTMLTableCellElement | null, refocus = true) => {
      if (finished) return;
      finished = true;
      const value = readValue();
      if (commit && value !== edit) {
        commitCell(rowIndex, model, value, move ? { row: rowOf(move), column: move.dataset.column! } : undefined, refocus);
        return;
      }
      td.classList.remove("is-editing");
      td.replaceChildren(...saved);
      activate(move ?? td, refocus);
    };
    focusTarget.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      } else if (event.key === "Enter") {
        event.preventDefault();
        finish(true, neighbour(td, event.shiftKey ? -1 : 1, 0));
      } else if (event.key === "Tab") {
        event.preventDefault();
        finish(true, neighbour(td, 0, event.shiftKey ? -1 : 1));
      }
    });
    focusTarget.addEventListener("blur", () => finish(true, undefined, false));
    focusTarget.focus({ preventScroll: true });
    if (typed === undefined) focusTarget.select();
    else focusTarget.setSelectionRange(focusTarget.value.length, focusTarget.value.length);
  };

  const copyCell = (td: HTMLTableCellElement) => {
    const model = modelOf(td);
    const value = currentEditValue(rowOf(td), model);
    void navigator.clipboard?.writeText(copyValueOf(model.type, value)).catch(() => undefined);
    td.classList.add("is-copied");
    window.setTimeout(() => td.classList.remove("is-copied"), 600);
  };

  const copySelection = (td: HTMLTableCellElement) => {
    const selection = state.cellSelection?.result === result ? state.cellSelection : undefined;
    const cells = selection ? selectedCellsOf(selection) : [td];
    if (cells.length <= 1) {
      copyCell(td);
      return;
    }
    const byRow = new Map<number, Map<number, string>>();
    for (const cell of cells) {
      const model = modelOf(cell);
      const rowIndex = rowOf(cell);
      const values = byRow.get(rowIndex) ?? new Map<number, string>();
      const value = currentEditValue(rowIndex, model);
      values.set(model.index, copyValueOf(model.type, value));
      byRow.set(rowIndex, values);
    }
    const text = [...byRow.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, values]) => [...values.entries()].sort(([left], [right]) => left - right).map(([, value]) => value).join("\t"))
      .join("\n");
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    for (const cell of cells) cell.classList.add("is-copied");
    window.setTimeout(() => cells.forEach((cell) => cell.classList.remove("is-copied")), 600);
  };

  // The cells between two cells, as the rendered rows and columns show them. Hidden (changed-only) rows are skipped.
  const rectangleOf = (anchor: ActiveCell, focus: ActiveCell): HTMLTableCellElement[] => {
    const bodyRows = Array.from(tbody.rows).filter((candidate) => candidate.dataset.row !== undefined);
    const rowPosition = (rowIndex: number) => bodyRows.findIndex((candidate) => Number(candidate.dataset.row) === rowIndex);
    const columnPosition = (name: string) => models.findIndex((model) => model.name === name);
    const [r1, r2] = [rowPosition(anchor.row), rowPosition(focus.row)];
    const [c1, c2] = [columnPosition(anchor.column), columnPosition(focus.column)];
    if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return [];
    const cells: HTMLTableCellElement[] = [];
    for (let row = Math.min(r1, r2); row <= Math.max(r1, r2); row += 1) {
      for (let column = Math.min(c1, c2); column <= Math.max(c1, c2); column += 1) {
        const td = cellAt(bodyRows[row], column);
        if (td) cells.push(td);
      }
    }
    return cells;
  };

  const paintSelection = () => {
    for (const td of tbody.querySelectorAll<HTMLElement>("td.query-oquery-inline-cell.is-in-selection")) td.classList.remove("is-in-selection");
    const selection = state.cellSelection;
    if (!selection || selection.result !== result) return;
    for (const td of selectedCellsOf(selection)) td.classList.add("is-in-selection");
  };

  // Alt+F: the selected cells become filters and are sent straight to the API. With nothing to filter by, the Filters dropdown opens instead.
  const openFiltersForSelection = (td: HTMLTableCellElement) => {
    if (!options.onFilterChange) return;
    const selection = state.cellSelection?.result === result ? state.cellSelection : undefined;
    const cells = rows.length === 0 ? [] : selection ? selectedCellsOf(selection) : [td];
    const valuesByColumn = new Map<string, (string | null)[]>();
    for (const cell of cells) {
      const model = modelOf(cell);
      const rowIndex = rowOf(cell);
      const change = changes.get(changeKey(rowIndex, model.name));
      const values = valuesByColumn.get(model.name) ?? [];
      values.push(change ? change.value : rows[rowIndex]![model.index] ?? null);
      valuesByColumn.set(model.name, values);
    }
    const prefill: Record<string, string> = {};
    for (const [column, values] of valuesByColumn) {
      const text = filterTextForCells(values);
      if (text) prefill[column] = text;
    }
    // Same result as Apply in the dropdown: the prefilled columns replace their applied filters, the rest stay as they are.
    if (Object.keys(prefill).length > 0) {
      options.onFilterChange(Object.fromEntries(Object.entries({ ...appliedFilters, ...prefill }).filter(([, text]) => text !== "")));
      return;
    }
    openFilterMenu(popover, td, {
      fields: models.map((model) => ({ name: model.name, type: model.type })),
      applied: appliedFilters,
      onApply: options.onFilterChange,
    });
  };

  // Every selected cell, each once: the anchor-focus rectangle, then the cells picked with Ctrl+click.
  const selectedCellsOf = (selection: CellSelection): HTMLTableCellElement[] => {
    const cells = new Set(selection.focus ? rectangleOf(selection.anchor, selection.focus) : []);
    for (const picked of selection.picked) for (const td of rectangleOf(picked, picked)) cells.add(td);
    return [...cells];
  };

  const activeCellOf = (td: HTMLTableCellElement): ActiveCell => ({ row: rowOf(td), column: td.dataset.column! });
  const sameCell = (a: ActiveCell, b: ActiveCell) => a.row === b.row && a.column === b.column;

  // A drag selects the rectangle from the cell pressed to the cell under the pointer. The selection is painted in place, not rebuilt.
  // Ctrl+click toggles one cell in or out of the selection, Shift+click extends the rectangle from its anchor.
  let dragAnchor: ActiveCell | null = null;
  tbody.addEventListener("mousedown", (event) => {
    const td = cellOf(event.target);
    // Alt+click only opens a lookup, so it leaves the selection alone.
    if (!td || event.button !== 0 || event.altKey || td.classList.contains("is-editing")) return;
    // Stops the browser from selecting text while the pointer drags across cells.
    event.preventDefault();
    const cell = activeCellOf(td);
    const current = state.cellSelection?.result === result ? state.cellSelection : undefined;
    let next: CellSelection;
    if (event.ctrlKey || event.metaKey) {
      // The current rectangle is frozen into picked cells first, so this cell can be removed from it as well.
      const frozen = current ? selectedCellsOf(current).map(activeCellOf) : [];
      const picked = frozen.some((item) => sameCell(item, cell))
        ? frozen.filter((item) => !sameCell(item, cell))
        : [...frozen, cell];
      next = { result, anchor: cell, focus: undefined, picked };
    } else if (event.shiftKey && current) {
      next = { ...current, focus: cell };
    } else {
      next = { result, anchor: cell, focus: cell, picked: [] };
    }
    state.cellSelection = next;
    dragAnchor = next.anchor;
    activate(td);
    paintSelection();
  });
  tbody.addEventListener("mouseover", (event) => {
    if (!dragAnchor) return;
    // A pointer that comes back without its button pressed ended the drag outside the grid.
    if (!(event.buttons & 1)) {
      dragAnchor = null;
      return;
    }
    const td = cellOf(event.target);
    if (!td) return;
    state.cellSelection = { result, anchor: dragAnchor, focus: activeCellOf(td), picked: state.cellSelection?.picked ?? [] };
    paintSelection();
  });
  tbody.addEventListener("mouseup", () => {
    dragAnchor = null;
  });

  tbody.addEventListener("change", (event) => {
    const selector = event.target;
    if (!(selector instanceof HTMLInputElement) || !selector.classList.contains("query-oquery-inline-row-select")) return;
    const tr = selector.closest("tr")!;
    const rowIndex = Number(tr.dataset.row);
    if (selector.checked) state.selection.set(rowIndex, { rowIndex, keyValues: keyValuesOf(columns, keyColumns, rows[rowIndex]!) });
    else state.selection.delete(rowIndex);
    rebuild();
  });
  // Opens the lookup of a foreign-key cell, filtered to the cell's key. Alt+click and Alt+R both use it. Returns false when the cell has no lookup.
  const openLookupOf = (td: HTMLTableCellElement): boolean => {
    const model = modelOf(td);
    if (!model.target || !lookup || locked) return false;
    lookup.onOpen(model.name, model.target, currentEditValue(rowOf(td), model), model.relation?.color);
    return true;
  };

  tbody.addEventListener("click", (event) => {
    const td = cellOf(event.target);
    if (!td || td.classList.contains("is-editing")) return;
    if (options.onPickRow && !event.altKey) {
      const rowIndex = rowOf(td);
      const column = td.dataset.column!;
      const value = rows[rowIndex]![columns.indexOf(column)] ?? null;
      options.onPickRow(Object.fromEntries(columns.map((name, index) => [name, rows[rowIndex]![index] ?? null])), { column, value });
      return;
    }
    activate(td);
    // Alt-click on a foreign-key cell opens its lookup filtered to the cell's key. A related column (School.Name) holds no key, so it opens unfiltered, as its header does.
    if (event.altKey && openLookupOf(td)) event.preventDefault();
  });

  tbody.addEventListener("dblclick", (event) => {
    const td = cellOf(event.target);
    if (!td) return;
    const model = modelOf(td);
    if (model.type === "Datetime" && editable && !td.classList.contains("is-editing")) openDateTimePicker(td, model, rowOf(td));
    else beginEdit(td);
  });
  // Ctrl+V on the active cell writes the clipboard's first line into it as an edit. Text not valid for the column type is ignored.
  tbody.addEventListener("paste", (event) => {
    const td = cellOf(event.target);
    if (!td || event.target !== td || !editable || td.classList.contains("is-editing")) return;
    event.preventDefault();
    const model = modelOf(td);
    const value = pasteValueOf(model.type, event.clipboardData?.getData("text/plain") ?? "");
    if (value !== undefined) commitCell(rowOf(td), model, value);
  });
  tbody.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLTableCellElement && event.target.classList.contains("is-empty")) {
      if (event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        openFiltersForSelection(event.target);
      }
      return;
    }
    const td = cellOf(event.target);
    if (!td || event.target !== td) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
      PageUp: [-PAGE_JUMP_ROWS, 0], PageDown: [PAGE_JUMP_ROWS, 0],
    };
    let target: HTMLTableCellElement | null = null;
    if (moves[event.key]) {
      const [rowDelta, columnDelta] = moves[event.key]!;
      target = neighbour(td, rowDelta, columnDelta);
    } else if (event.key === "Home") {
      target = neighbour(td, ctrl ? -rows.length : 0, -models.length);
    } else if (event.key === "End") {
      target = neighbour(td, ctrl ? rows.length : 0, models.length);
    } else if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      beginEdit(td);
      return;
    } else if (event.key === " " && modelOf(td).type === "Boolean" && editable) {
      event.preventDefault();
      cycleBoolean(rowOf(td), modelOf(td));
      return;
    } else if (event.altKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      openFiltersForSelection(td);
      return;
    } else if (event.altKey && event.key.toLowerCase() === "r") {
      event.preventDefault();
      openLookupOf(td);
      return;
    } else if (ctrl && event.key.toLowerCase() === "c") {
      event.preventDefault();
      copySelection(td);
      return;
    } else if (editable && event.key.length === 1 && !ctrl && !event.altKey && modelOf(td).type !== "Boolean") {
      event.preventDefault();
      beginEdit(td, event.key);
      return;
    }
    if (target) {
      event.preventDefault();
      activate(target);
    }
  });

  paintSelection();
  // The overflow menu reads these when it opens, so they always follow the cell that is active at that moment.
  state.cellActions = () => {
    const cell = state.activeCell;
    const td = cell && columns.includes(cell.column) && cell.row < rows.length
      ? [...tbody.querySelectorAll<HTMLTableCellElement>(`tr[data-row="${cell.row}"] > td`)].find((item) => item.dataset.column === cell.column) ?? null
      : null;
    if (!td) return {};
    return {
      filter: options.onFilterChange && !locked ? () => openFiltersForSelection(td) : undefined,
      lookup: modelOf(td).target && lookup && !locked ? () => openLookupOf(td) : undefined,
    };
  };
  if (selectable) bindSelectionHover(selectColumnCells, () => selectionActionsOf(options, state, locked), popover, locked);
  table.append(colgroup, thead, tbody);
  body.append(table);
  return body;
}

export function selectedRowsOf(state: GridUiState): InlineRowSelection[] {
  return [...state.selection.values()];
}
