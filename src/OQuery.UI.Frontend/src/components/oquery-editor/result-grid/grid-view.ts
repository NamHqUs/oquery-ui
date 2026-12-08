import { el } from "./grid-dom";
import { computeGridLayout, INLINE_COLUMN_HEAD_HEIGHT, INLINE_FOOT_HEIGHT, INLINE_MASTER_HEIGHT, INLINE_ROW_HEIGHT } from "./grid-layout";
import { GridPopover } from "./grid-popover";
import { openRelationPicker } from "./grid-relation-picker";
import { gridState } from "./grid-state";
import { buildActionBar } from "./grid-actions";
import { buildComparePanel, planCompare } from "./grid-compare";
import { clampDetailHeight, DETAIL_DEFAULT_HEIGHT } from "./grid-detail-section";
import { buildAddRecordPanel } from "./grid-add-record-panel";
import { highlightInto } from "./grid-highlight";
import { buildGridBody, showsMasterRow } from "./grid-table";
import { buildToolbar, copyTable } from "./grid-toolbar";
import type { InlineGridOptions, InlineResultView } from "./grid-types";
import { displayedTextOf, TEXT_MODE_LABEL } from "./grid-types";
import "./result-grid.css";

// Cancel appears only if a load outlasts this, so a fast reload never flashes it.
const CANCEL_DELAY_MS = 1000;
const pendingCancel = new WeakMap<HTMLButtonElement, number>();

function setCancelVisible(cancel: HTMLButtonElement, loading: boolean): void {
  const pending = pendingCancel.get(cancel);
  if (!loading) {
    if (pending !== undefined) window.clearTimeout(pending);
    pendingCancel.delete(cancel);
    cancel.classList.remove("is-visible");
    return;
  }
  if (cancel.classList.contains("is-visible") || pending !== undefined) return;
  pendingCancel.set(cancel, window.setTimeout(() => {
    pendingCancel.delete(cancel);
    cancel.classList.add("is-visible");
  }, CANCEL_DELAY_MS));
}

// Only the grid's own controls change with loading; a lookup drawer inside it has its own loading state.
// An open lookup locks the root grid until it closes, so a finished load does not re-enable it. The exception is the
// lookup's own column header: it stays active, and clicking it closes the lookup.
export function setInlineResultLoading(node: HTMLElement, loading: boolean): void {
  node.classList.toggle("is-loading", loading);
  node.setAttribute("aria-busy", String(loading));
  const head = node.querySelector<HTMLElement>(":scope > .query-oquery-inline-head");
  const cancel = node.querySelector<HTMLButtonElement>(":scope > .query-oquery-inline-main > .query-oquery-inline-cancel");
  if (cancel) setCancelVisible(cancel, loading);
  const locked = node.classList.contains("is-lookup-open");
  for (const control of Array.from(head?.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-tools button") ?? [])) control.disabled = loading || locked;
  if (head) head.inert = locked;
  const actions = node.querySelector<HTMLElement>(":scope > .query-oquery-inline-actions");
  if (actions) actions.inert = locked;
  const body = node.querySelector<HTMLElement>(":scope > .query-oquery-inline-main > .query-oquery-inline-body");
  const rows = body?.querySelector<HTMLElement>("tbody") ?? null;
  // The filter row sits in the table head, so only the rows become inert while loading; a filter keeps focus while the grid reloads.
  // The body itself is never inert while locked, because that would also block the lookup's active header.
  if (body) body.inert = !locked && loading && !rows;
  if (rows) rows.inert = locked || loading;
  if (body) {
    for (const cell of Array.from(body.querySelectorAll<HTMLElement>("thead th"))) {
      cell.inert = locked && !cell.classList.contains("is-lookup-active");
    }
    for (const grip of Array.from(body.querySelectorAll<HTMLElement>("thead .query-oquery-inline-col-resize"))) {
      grip.inert = locked;
    }
    for (const filterRow of Array.from(body.querySelectorAll<HTMLElement>("thead .query-oquery-inline-filter-row"))) {
      filterRow.inert = locked;
    }
  }
}

// Keeps grid input inside the grid: Monaco must not see keys, pointer captures, drags, or wheel input it would act on.
function isolateFromEditor(node: HTMLElement, mode: string): void {
  // A click on grid space that is not a control moves focus to the grid, so Monaco does not keep the keyboard.
  node.tabIndex = -1;
  node.addEventListener("mousedown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest("button, input, select, textarea, label, [tabindex]");
    if (!control || control === node) node.focus({ preventScroll: true });
  });
  // Alt+F with no cell focused opens the Filters dropdown.
  node.addEventListener("keydown", (event) => {
    if (event.target !== node || !event.altKey || event.key.toLowerCase() !== "f") return;
    event.preventDefault();
    node.querySelector<HTMLButtonElement>('.query-oquery-inline-tools button[aria-label="Filters"]')?.click();
  });
  node.addEventListener("wheel", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const scroller = target?.closest<HTMLElement>(".query-oquery-inline-body");
    const canScroll = !!scroller && (event.deltaY < 0
      ? scroller.scrollTop > 0
      : scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight);
    const overDrawer = !!target?.closest(".query-oquery-lookup-drawer");
    // Full pages scroll inside the capped grid; at its vertical edges, scrolling returns to the editor.
    if (mode !== "data" || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey || canScroll || overDrawer) event.stopPropagation();
  }, { passive: true });
  for (const type of ["keydown", "keyup", "keypress", "pointerdown", "mousedown", "dragstart", "dragover", "drop"] as const) {
    node.addEventListener(type, (event) => event.stopPropagation());
  }
}

// Builds one result grid. A "full" grid is an editor result; a "compact" grid is the read-only Records view of a lookup drawer.
export function buildInlineResultView(options: InlineGridOptions): InlineResultView {
  const mode = options.mode ?? "data";
  const collapsed = options.collapsed ?? false;
  const variant = options.variant ?? "full";
  const { entry, contextName } = options;
  const state = gridState(contextName);
  // The comparison needs two selected rows; with fewer, it closes.
  if (state.selection.size < 2) state.compare = undefined;
  const loading = entry.status === "loading";
  const showTable = mode === "data" && entry.status !== "failed" && entry.result !== null;
  const appliedFilters = entry.sqlSource?.columnFilters ?? {};
  const filterCount = Object.values(appliedFilters).filter((value) => value.trim() !== "").length;
  const showFilters = !!options.onFilterChange && showTable && state.filtersVisible;
  const currentSorts = options.currentSorts ?? (() => entry.sqlSource?.sorts ?? []);
  const rows = entry.result?.rows ?? [];
  const visibleRows = state.changedOnly && state.changes.size > 0
    ? new Set([...state.changes.values()].map((change) => change.rowIndex)).size
    : rows.length;
  const hasActions = mode === "data" && showTable && !!options.attachSelection;
  const hasMasterRow = showTable && mode === "data" && showsMasterRow(entry.result?.columns ?? [], options.collections);
  const drawer = showTable ? options.drawer : undefined;
  // A collapsed grid has no rows to review a delete against, so its preview waits until the grid opens again.
  const relations = collapsed ? undefined : options.deletePreview;
  // The comparison is offered on the full root grid only. It reads the rows the grid already holds. One Detail Section is open at a time,
  // so Compare waits while Explore Relations is open.
  const compare = !relations && state.compare && showTable && !collapsed && variant === "full" && entry.result
    ? planCompare(entry.result, [...state.selection.keys()], state.compare)
    : undefined;
  const compareHeight = compare ? clampDetailHeight(options.detailHeight ?? compare.height) : undefined;
  // Add new... shares the Detail Section slot with Explore Relations and Compare, and only the full root grid of a table offers it.
  const addRecord = options.addRecord;
  const adding = !relations && !compare && state.adding && !!addRecord && variant === "full" && showTable && !collapsed && mode === "data";
  const addHeight = adding ? clampDetailHeight(options.detailHeight ?? DETAIL_DEFAULT_HEIGHT) : undefined;
  const detailHeight = relations?.height ?? compareHeight ?? addHeight;
  // An open lookup locks the whole root grid; its inert state and dimming are applied by setInlineResultLoading and the CSS.
  const locked = !!drawer;
  const layout = computeGridLayout({
    variant,
    mode,
    collapsed,
    showTable,
    // Generated text may end with a newline; it does not create another visible line.
    textLines: (displayedTextOf(entry, mode) ?? "").trimEnd().split("\n").length,
    rowCount: visibleRows,
    showFilters,
    hasActions,
    masterHeight: hasMasterRow ? INLINE_MASTER_HEIGHT : 0,
    drawerHeight: drawer?.height,
    detailHeight,
    maxBodyHeight: options.maxBodyHeight,
  });

  const node = el("div", "query-oquery-inline-result");
  node.classList.toggle("is-compact", variant === "compact");
  node.classList.toggle("has-drawer", !!drawer);
  node.classList.toggle("is-lookup-open", locked);
  node.style.setProperty("--inline-row-height", `${INLINE_ROW_HEIGHT}px`);
  node.style.setProperty("--inline-head-height", `${layout.headHeight}px`);
  node.style.setProperty("--inline-column-head-height", `${INLINE_COLUMN_HEAD_HEIGHT}px`);
  node.style.setProperty("--inline-master-height", `${hasMasterRow ? INLINE_MASTER_HEIGHT : 0}px`);
  node.style.setProperty("--inline-foot-height", `${INLINE_FOOT_HEIGHT}px`);
  node.style.height = `${layout.height}px`;
  if (variant === "full") isolateFromEditor(node, mode);
  if (variant === "full") node.addEventListener("keydown", (event) => {
    if (!event.altKey || node.classList.contains("is-lookup-open")) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable) return;
    const key = event.key.toLowerCase();
    if (key === "e" && options.onFilterChange && Object.keys(options.entry.sqlSource?.columnFilters ?? {}).length > 0) {
      event.preventDefault();
      options.onFilterChange({});
    } else if (key === "c" && options.entry.result) {
      event.preventDefault();
      copyTable(options.entry).catch(() => undefined);
    }
  });

  const popover = new GridPopover();
  const toolbar = buildToolbar({
    options,
    mode,
    showTable,
    filterCount,
    sorts: currentSorts(),
    state,
    popover,
    locked,
  });
  node.append(toolbar);
  const relationButton = toolbar.querySelector<HTMLElement>(".query-oquery-inline-relations-button");
  const relationPicker = options.relationPicker;
  const openRelations = relationButton && relationPicker
    ? () => openRelationPicker(popover, relationPicker, relationButton)
    : undefined;

  if (layout.mainHeight > 0 || drawer) {
    const main = el("div", "query-oquery-inline-main");
    main.style.height = `${layout.mainHeight}px`;
    if (!collapsed) {
      if (mode !== "data") {
        const body = el("div", "query-oquery-inline-body");
        body.style.height = `${layout.mainHeight}px`;
        const text = displayedTextOf(entry, mode);
        const label = TEXT_MODE_LABEL[mode];
        const loading = mode === "sql" ? entry.sqlLoading : entry.oqueryLoading;
        const pre = el("pre", text ? "query-oquery-inline-sql" : "query-oquery-inline-sql query-oquery-inline-message",
          text ?? (loading ? `Loading ${label}…` : `${label} is not available for this context yet.`));
        if (text) highlightInto(pre, text, mode);
        body.append(pre);
        main.append(body);
      } else if (!showTable) {
        const body = el("div", "query-oquery-inline-body");
        body.style.height = `${layout.mainHeight}px`;
        const message = el("p", entry.status === "failed" ? "query-oquery-inline-message error" : "query-oquery-inline-message",
          entry.status === "failed" ? entry.error : "Running query…");
        if (entry.status === "failed") message.setAttribute("role", "alert");
        body.append(message);
        main.append(body);
      } else {
        main.append(buildGridBody({ options, state, popover, currentSorts, appliedFilters, showFilters, height: layout.mainHeight, locked }));
        if (options.onCancel) {
          // Centered over the rows, so the reload is shown where the data changes and the toolbar keeps its layout.
          const cancel = el("button", "query-oquery-inline-cancel", "Cancel");
          cancel.type = "button";
          cancel.addEventListener("click", options.onCancel);
          main.append(cancel);
        }
      }
    }
    if (drawer) {
      // The lookup starts under the root column header and covers the filter row and rows; a collapsed grid has no header to keep.
      const top = layout.drawerTop;
      drawer.node.style.top = `${top}px`;
      // The drawer is at least as tall as the root's rows and action bar below its top, so it covers the whole root grid.
      drawer.node.style.minHeight = `${Math.max(0, layout.mainHeight + layout.footHeight - top)}px`;
      main.append(drawer.node);
    }
    node.append(main);
  }
  if (hasActions && !collapsed) {
    const bar = buildActionBar(options);
    if (bar) node.append(bar);
  }
  if (compare && entry.result && compareHeight !== undefined) {
    const detail = buildComparePanel(entry.result, compare, {
      onModeChange: (mode) => {
        state.compare = mode;
        options.onModeChange("data");
      },
      onClose: () => {
        state.compare = undefined;
        options.onModeChange("data");
      },
      onResizeStart: options.onDetailResize ?? (() => undefined),
    }, compareHeight);
    detail.node.style.top = `${layout.detailTop}px`;
    node.append(detail.node);
  }
  if (relations) {
    // Positioned under the content so a lookup overlay or the action bar never covers it.
    relations.node.style.top = `${layout.detailTop}px`;
    node.append(relations.node);
  }
  if (adding && addRecord && addHeight !== undefined) {
    const detail = buildAddRecordPanel({
      entity: addRecord.entity,
      fields: addRecord.fields,
      values: state.addValues,
      height: addHeight,
      requestLookupRows: addRecord.requestLookupRows,
      onSubmit: addRecord.onSubmit,
      onResizeStart: options.onDetailResize ?? (() => undefined),
      onClose: () => {
        state.closeAdd();
        options.onModeChange("data");
      },
    });
    detail.node.style.top = `${layout.detailTop}px`;
    node.append(detail.node);
  }
  node.append(popover.node);
  setInlineResultLoading(node, loading);
  return { node, height: layout.height, mainHeight: layout.mainHeight, fullMainHeight: layout.fullMainHeight, detailHeight, openRelations };
}
