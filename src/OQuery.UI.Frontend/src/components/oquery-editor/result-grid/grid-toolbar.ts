import type { GridSort } from "../../../services/dynamic-query-service";
import { buildEditButtons } from "./grid-actions";
import { button, el, type IconName } from "./grid-dom";
import { openFilterMenu } from "./grid-filter-menu";
import type { GridPopover } from "./grid-popover";
import { openSortMenu, type GridField } from "./grid-sort-menu";
import { menuItem, menuSubmenu } from "./grid-popover";
import { openRelationPicker } from "./grid-relation-picker";
import { overflowSelectionActions } from "./grid-selection-menu";
import type { GridUiState } from "./grid-state";
import type { InlineGridOptions, InlineQueryResult, InlineRelationPicker, InlineResultMode } from "./grid-types";
import { displayedTextOf, TEXT_MODE_LABEL } from "./grid-types";

export type ToolbarContext = {
  options: InlineGridOptions;
  mode: InlineResultMode;
  showTable: boolean;
  filterCount: number;
  sorts: GridSort[];
  state: GridUiState;
  popover: GridPopover;
  // A lookup is open over this grid: its filter, sort, and paging controls are unavailable until it closes.
  locked: boolean;
};

function recordCount(entry: InlineQueryResult): string {
  if (entry.status === "loading" && !entry.result) return "Running…";
  if (entry.status === "failed") return "Failed";
  const total = entry.result?.totalRecords ?? 0;
  const text = total < 0 ? "1000+" : total.toLocaleString("en-US");
  return `${text} ${total === 1 ? "record" : "records"}`;
}

export function pageSizeOf(entry: InlineQueryResult): number {
  const result = entry.result;
  return result?.pageSize && result.pageSize > 0 ? result.pageSize : result?.rows.length ?? 0;
}

export function pageCountOf(entry: InlineQueryResult): number {
  const size = pageSizeOf(entry);
  if (size <= 0 || !entry.result) return 1;
  // An unknown total (-1) still allows moving forward while the page is full.
  if (entry.result.totalRecords < 0) return (entry.result.page ?? 1) + (entry.result.rows.length >= size ? 1 : 0);
  return Math.max(1, Math.ceil(entry.result.totalRecords / size));
}

// A page input with previous/next buttons. The input accepts any positive page; the server clamps past the end.
export function buildPager(name: string, page: number, pages: number, onPageChange: ((page: number) => void) | undefined): HTMLElement {
  const pager = el("div", "query-oquery-inline-pager");
  pager.setAttribute("role", "group");
  pager.setAttribute("aria-label", `${name} pages`);
  const go = (target: number) => {
    if (target !== page && target >= 1) onPageChange?.(target);
  };
  const previous = button({ className: "query-oquery-inline-page-step", label: "Previous page", iconName: "prev", iconSize: 14, disabled: page <= 1 || !onPageChange, onClick: () => go(page - 1) });
  const next = button({ className: "query-oquery-inline-page-step", label: "Next page", iconName: "next", iconSize: 14, disabled: page >= pages || !onPageChange, onClick: () => go(page + 1) });
  const input = el("input", "query-oquery-inline-page-input");
  input.type = "text";
  input.inputMode = "numeric";
  input.value = String(page);
  input.title = "Go to page";
  input.setAttribute("aria-label", `${name} page`);
  input.disabled = !onPageChange;
  const commit = () => {
    const target = Number(input.value);
    if (!Number.isInteger(target) || target < 1) {
      input.value = String(page);
      return;
    }
    go(target);
  };
  input.addEventListener("change", commit);
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    commit();
  });
  input.addEventListener("focus", () => input.select());
  pager.append(input, el("span", "query-oquery-inline-pager-separator", "/"), el("span", "query-oquery-inline-pager-label", String(pages)), previous, next);
  return pager;
}

function buildModeToggle(contextName: string, mode: InlineResultMode, onModeChange: (mode: InlineResultMode) => void): HTMLElement {
  const group = el("div", "query-oquery-inline-modes");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", `${contextName} result view`);
  for (const option of ["data", "sql", "oquery"] as const) {
    const toggle = el("button", "query-oquery-inline-mode", option === "data" ? "Data" : TEXT_MODE_LABEL[option]);
    toggle.type = "button";
    toggle.setAttribute("aria-pressed", String(mode === option));
    toggle.addEventListener("click", () => onModeChange(option));
    group.append(toggle);
  }
  return group;
}

// Copies the generated text of a text view (SQL or OQuery).
function buildCopyButton(contextName: string, text: string, label: string): HTMLButtonElement {
  const copy = button({ className: "query-oquery-inline-copy", label: `Copy ${contextName} ${label}`, text: "Copy", title: `Copy ${label}`, iconName: "copy", iconSize: 14 });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      copy.classList.add("copied");
      copy.title = "Copied";
      window.setTimeout(() => {
        copy.classList.remove("copied");
        copy.title = `Copy ${label}`;
      }, 1500);
    } catch {
      copy.title = "Copy failed";
    }
  });
  return copy;
}

function buildCsvButton(options: InlineGridOptions, locked: boolean): HTMLButtonElement {
  const download = button({
    className: "query-oquery-inline-tool",
    label: "Download CSV",
    text: "CSV",
    title: "Download the entire table as CSV",
    iconName: "download",
    iconSize: 13,
    disabled: locked || !options.onDownloadCsv,
  });
  download.addEventListener("click", async () => {
    if (!options.onDownloadCsv) return;
    download.disabled = true;
    download.title = "Preparing CSV…";
    try {
      await options.onDownloadCsv();
      download.title = "CSV downloaded";
    } catch {
      download.title = "CSV download failed";
    } finally {
      download.disabled = false;
    }
  });
  return download;
}

export function copyTable(entry: InlineQueryResult): Promise<void> {
  const result = entry.result;
  if (!result) return Promise.resolve();
  const csv = [result.columns, ...result.rows].map((row) => row.map((value) => value ?? "").join("\t")).join("\n");
  return navigator.clipboard?.writeText(csv) ?? Promise.reject(new Error("Clipboard is unavailable."));
}

function buildTools(context: ToolbarContext): HTMLElement {
  const { options, state, popover, sorts, filterCount, locked } = context;
  const tools = el("div", "query-oquery-inline-tools");
  let overflowAnchor: HTMLElement | null = null;
  if (!context.showTable || context.mode !== "data") return tools;
  if (options.onReload) {
    tools.append(button({ className: "query-oquery-inline-tool", label: "Reload data", text: "Reload", title: "Reload data and reset filters, sorts, and selection", iconName: "refresh", iconSize: 13, disabled: locked, onClick: () => options.onReload?.() }));
  }
  const result = options.entry.result;
  if (!result) return tools;
  const copy = button({
    className: "query-oquery-inline-tool",
    label: "Copy table",
    text: "Copy",
    title: "Copy current page, including headers",
    iconName: "copy",
    iconSize: 13,
    disabled: locked,
  });
  copy.addEventListener("click", async () => {
    try {
      await copyTable(options.entry);
      copy.classList.add("copied");
      copy.title = "Table copied";
      window.setTimeout(() => {
        copy.classList.remove("copied");
        copy.title = "Copy current page, including headers";
      }, 1500);
    } catch {
      copy.title = "Copy failed";
    }
  });
  // Copy and CSV live only in the overflow menu, so they are built here without being added to the toolbar.
  const csv = buildCsvButton(options, locked);
  if (options.relationPicker) {
    const relationButton = button({
      className: "query-oquery-inline-tool query-oquery-inline-relations-button",
      label: "Fields visibility",
      text: "Fields",
      title: "Fields visibility",
      iconName: "eye",
      iconSize: 13,
      disabled: locked,
      // Opening from the toolbar always starts at the root entity. A grid rebuild reopens the popup through its own path, which keeps the path.
      onClick: () => {
        options.relationPicker!.state.context = null;
        openRelationPicker(popover, options.relationPicker!, relationButton);
      },
    });
    tools.append(relationButton);
  }
  const fields: GridField[] = (result?.columns ?? []).map((name, index) => ({ name, type: result?.columnTypes?.[index] ?? "String" }));
  const onFilterChange = options.onFilterChange;
  if (onFilterChange) {
    const filters = button({
      className: "query-oquery-inline-tool",
      label: "Filters",
      text: "Filters",
      title: filterCount ? `Filters (${filterCount} active)` : "Filters",
      iconName: "filter",
      iconSize: 13,
      pressed: filterCount > 0,
      disabled: locked,
      onClick: () => openFilterMenu(popover, filters, {
        fields,
        applied: options.entry.sqlSource?.columnFilters ?? {},
        onApply: onFilterChange,
      }, overflowAnchor ? { alignRight: true, anchor: overflowAnchor } : undefined),
    });
    if (filterCount) filters.append(el("span", "query-oquery-inline-tool-badge", String(filterCount)));
    tools.append(filters);
  }
  const onSortChange = options.onSortChange;
  if (onSortChange) {
    const sortButton = button({
      className: "query-oquery-inline-tool",
      label: "Sort columns",
      text: "Sort",
      title: sorts.length ? `Sort columns (${sorts.length} active)` : "Sort columns",
      iconName: "sort",
      iconSize: 13,
      pressed: sorts.length > 0,
      disabled: locked,
      onClick: () => openSortMenu(popover, sortButton, fields, sorts, onSortChange, overflowAnchor ? { alignRight: true, anchor: overflowAnchor } : undefined),
    });
    sortButton.classList.add("query-oquery-inline-overflow-sort");
    if (sorts.length) sortButton.append(el("span", "query-oquery-inline-tool-badge", String(sorts.length)));
    tools.append(sortButton);
  }
  const filtersButton = tools.querySelector<HTMLButtonElement>(".query-oquery-inline-tool[aria-label='Filters']");
  filtersButton?.classList.add("query-oquery-inline-overflow-filter");
  // Every item is always listed. Context decides only which items are disabled.
  const overflowButton = button({
    className: "query-oquery-inline-toolbar-overflow",
    label: "More toolbar actions",
    title: "More toolbar actions",
    iconName: "more",
    iconSize: 14,
    onClick: () => {
      if (popover.isOpen) {
        popover.close();
        return;
      }
      // Filters and Sort are clicked through their toolbar buttons, which may be collapsed but still exist in the DOM.
      const sourceRow = (label: string, iconName: IconName, source: HTMLButtonElement | null | undefined) => menuItem(popover, label, () => {
        overflowAnchor = overflowButton;
        source?.click();
        overflowAnchor = null;
      }, { icon: iconName, disabled: !source || source.disabled });
      // The cell commands are read as the menu opens, so the enabled items follow the cell that is active now.
      const cell = state.cellActions?.() ?? {};
      const selectionItems = new Map(overflowSelectionActions(options, state, locked).map((action) => [action.label, action]));
      const selectionItem = (label: string): HTMLButtonElement => {
        const action = selectionItems.get(label)!;
        return menuItem(popover, action.label, action.run, { icon: action.icon, danger: action.danger, disabled: locked || action.disabled });
      };
      const groups: HTMLElement[][] = [
        [
          menuItem(popover, "Show/hide filter bar", () => {
            state.filtersVisible = !state.filtersVisible;
            options.onModeChange("data");
          }, { icon: "eye" }),
          menuSubmenu("Filters", "filter", [
            menuItem(popover, "Clear All Filters", () => onFilterChange?.({}), { icon: "close", hint: "Alt+E", disabled: locked || !onFilterChange || filterCount === 0 }),
            menuItem(popover, "Filter Current Cell", () => cell.filter?.(), { icon: "filter", hint: "Alt+F", disabled: !cell.filter }),
            sourceRow("Filter Columns...", "filter", tools.querySelector<HTMLButtonElement>(".query-oquery-inline-overflow-filter")),
          ]),
          sourceRow("Sort Columns...", "sort", tools.querySelector<HTMLButtonElement>(".query-oquery-inline-overflow-sort")),
        ],
        [
          selectionItem("Add new..."),
          menuSubmenu("Explore", "explore-data", [
            selectionItem("Compare"),
            menuItem(popover, "Explore Lookup...", () => cell.lookup?.(), { icon: "explore-data", hint: "Alt+R", disabled: !cell.lookup }),
            selectionItem("Explore Relations..."),
          ]),
          menuSubmenu("Delete", "trash", [
            selectionItem("Delete Selected Rows"),
            selectionItem("Delete Cascade"),
          ]),
        ],
        [
          menuSubmenu("Utilities", "download", [
            menuItem(popover, "Copy table", () => copy.click(), { icon: "copy", hint: "Alt+C", disabled: locked }),
            sourceRow("Download CSV", "download", csv),
          ]),
        ],
      ];
      const menu = el("div", "query-oquery-inline-overflow-menu");
      groups.forEach((group, index) => {
        if (index > 0) menu.append(el("div", "query-oquery-inline-menu-separator"));
        menu.append(...group);
      });
      popover.open(overflowButton, "More toolbar actions", [menu], overflowButton, undefined, { header: false });
    },
  });
  overflowButton.setAttribute("aria-haspopup", "menu");
  tools.append(overflowButton);
  return tools;
}

function installToolbarOverflow(head: HTMLElement): void {
  const candidates = [...head.querySelectorAll<HTMLButtonElement>("[class*='query-oquery-inline-overflow-']")];
  const main = head.querySelector<HTMLElement>(":scope > .query-oquery-inline-head-main") ?? head;
  if (candidates.length === 0) return;
  const priority = ["query-oquery-inline-overflow-sort", "query-oquery-inline-overflow-filter"];
  const sync = () => {
    candidates.forEach((button) => button.classList.remove("is-collapsed"));
    if (main.scrollWidth <= main.clientWidth) return;
    for (const className of priority) {
      head.querySelector<HTMLButtonElement>(`.${className}`)?.classList.add("is-collapsed");
      if (main.scrollWidth <= main.clientWidth) break;
    }
  };
  new ResizeObserver(sync).observe(main);
  sync();
}


export function buildToolbar(context: ToolbarContext): HTMLElement {
  const { options, mode, state } = context;
  const entry = options.entry;
  const compact = options.variant === "compact";
  // Pending cell edits take over the toolbar: only the save/edit controls remain until the edits are saved or discarded.
  const editing = context.showTable && mode === "data" && state.changes.size > 0;
  const head = el("div", compact ? "query-oquery-inline-head is-compact" : "query-oquery-inline-head");
  if (!compact) {
    if (!editing) head.append(buildModeToggle(options.contextName, mode, options.onModeChange));
    head.append(el("span", "query-oquery-inline-title", options.contextName));
  } else if (options.titleBar) {
    head.append(options.titleBar.lead);
  }
  const meta = el("span", entry.status === "failed" ? "query-oquery-inline-meta is-error" : "query-oquery-inline-meta", recordCount(entry));
  meta.setAttribute("aria-live", "polite");
  head.append(meta, el("span", "query-oquery-inline-spacer"));
  if (editing) {
    const tools = el("div", "query-oquery-inline-tools");
    tools.append(...buildEditButtons(options, state, context.locked));
    head.append(tools);
  } else {
    // A pick-mode lookup has no tools: rows are chosen with a click, so only the pager and the close control remain.
    if (!options.onPickRow) head.append(buildTools(context));
    const pages = pageCountOf(entry);
    const page = entry.result?.page ?? 1;
    if (context.showTable && mode === "data" && (pages > 1 || page > 1)) {
      const onPageChange = context.locked ? undefined : options.onPageChange;
      head.append(buildPager(compact ? `${entry.result?.name ?? "Lookup"}` : options.contextName, page, pages, onPageChange));
    }
    const text = displayedTextOf(entry, mode);
    if (mode !== "data" && text) head.append(buildCopyButton(options.contextName, text, TEXT_MODE_LABEL[mode]));
  }
  // The toolbar content goes into a shrinkable group so the trailing clear/close button always keeps its slot at the right edge.
  const main = el("div", "query-oquery-inline-head-main");
  main.append(...head.childNodes);
  head.append(main);
  if (!compact) {
    head.append(button({ className: "query-oquery-inline-clear", label: `Clear ${options.contextName} result`, title: "Clear result", iconName: "close", iconSize: 16, onClick: () => options.onClear?.() }));
  } else if (options.titleBar) {
    head.append(button({ className: "query-oquery-inline-close", label: "Close lookup", title: options.titleBar.closeTitle ?? "Close lookup", iconName: "close", iconSize: 14, onClick: options.titleBar.onClose }));
  }
  installToolbarOverflow(head);
  return head;
}

