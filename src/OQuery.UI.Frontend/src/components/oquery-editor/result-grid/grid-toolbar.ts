import type { GridSort } from "../../../services/dynamic-query-service";
import { button, el } from "./grid-dom";
import { menuItem, type GridPopover } from "./grid-popover";
import type { GridUiState } from "./grid-state";
import type { InlineGridOptions, InlineQueryResult, InlineResultMode } from "./grid-types";

export type ToolbarContext = {
  options: InlineGridOptions;
  mode: InlineResultMode;
  loading: boolean;
  showTable: boolean;
  filterCount: number;
  showFilters: boolean;
  sorts: GridSort[];
  state: GridUiState;
  popover: GridPopover;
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

// Page [n] of N with previous/next buttons. The page input accepts any positive page; the server clamps past the end.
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
  pager.append(previous, el("span", "query-oquery-inline-pager-label", "Page"), input, el("span", "query-oquery-inline-pager-label", `of ${pages}`), next);
  return pager;
}

function buildModeToggle(contextName: string, mode: InlineResultMode, onModeChange: (mode: InlineResultMode) => void): HTMLElement {
  const group = el("div", "query-oquery-inline-modes");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", `${contextName} result view`);
  for (const option of ["data", "sql"] as const) {
    const toggle = el("button", "query-oquery-inline-mode", option === "data" ? "Data" : "SQL");
    toggle.type = "button";
    toggle.setAttribute("aria-pressed", String(mode === option));
    toggle.addEventListener("click", () => onModeChange(option));
    group.append(toggle);
  }
  return group;
}

function buildCopyButton(contextName: string, sql: string): HTMLButtonElement {
  const copy = button({ className: "query-oquery-inline-copy", label: `Copy ${contextName} SQL`, title: "Copy SQL", iconName: "copy", iconSize: 14 });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(sql);
      copy.classList.add("copied");
      copy.title = "Copied";
      window.setTimeout(() => {
        copy.classList.remove("copied");
        copy.title = "Copy SQL";
      }, 1500);
    } catch {
      copy.title = "Copy failed";
    }
  });
  return copy;
}

function buildTools(context: ToolbarContext): HTMLElement {
  const { options, state, popover, sorts, filterCount, showFilters } = context;
  const tools = el("div", "query-oquery-inline-tools");
  if (!context.showTable || context.mode !== "data") return tools;
  if (options.onFilterChange) {
    const filters = button({
      className: "query-oquery-inline-tool",
      label: "Show or hide column filters",
      title: showFilters ? "Hide filter row" : "Show filter row",
      iconName: "filter",
      iconSize: 13,
      pressed: showFilters,
      onClick: () => {
        state.filtersVisible = !showFilters;
        options.onModeChange("data");
      },
    });
    if (filterCount) filters.append(el("span", "query-oquery-inline-tool-badge", String(filterCount)));
    tools.append(filters);
    if (filterCount) {
      tools.append(button({ className: "query-oquery-inline-tool", label: "Clear all column filters", title: "Clear all filters", iconName: "reset", iconSize: 13, onClick: () => options.onFilterChange?.({}) }));
    }
  }
  const onSortChange = options.onSortChange;
  if (onSortChange && sorts.length) {
    const chip = button({ className: "query-oquery-inline-tool query-oquery-inline-sort-chip", label: "Review active sort keys", title: "Sort order", iconName: "sort", iconSize: 13, text: String(sorts.length) });
    chip.setAttribute("aria-haspopup", "dialog");
    chip.addEventListener("click", () => {
      const list = el("ol", "query-oquery-inline-sort-list");
      sorts.forEach((sort, index) => {
        const item = el("li", "query-oquery-inline-sort-item");
        item.append(
          el("span", "query-oquery-inline-sort-name", sort.column),
          button({
            className: "query-oquery-inline-sort-direction",
            label: `${sort.column} ${sort.descending ? "descending" : "ascending"}; click to reverse`,
            text: sort.descending ? "Desc" : "Asc",
            onClick: () => {
              popover.close();
              onSortChange(sorts.map((candidate, position) => (position === index ? { ...candidate, descending: !candidate.descending } : candidate)));
            },
          }),
          button({
            className: "query-oquery-inline-sort-remove",
            label: `Remove ${sort.column} from sorting`,
            iconName: "close",
            iconSize: 11,
            onClick: () => {
              popover.close();
              onSortChange(sorts.filter((_, position) => position !== index));
            },
          }),
        );
        list.append(item);
      });
      popover.open(chip, "Sort order", [list, menuItem(popover, "Clear all sorting", () => onSortChange([]), { danger: true })]);
    });
    tools.append(chip);
  }
  return tools;
}

export function buildToolbar(context: ToolbarContext): HTMLElement {
  const { options, mode, loading } = context;
  const entry = options.entry;
  const compact = options.variant === "compact";
  const head = el("div", compact ? "query-oquery-inline-head is-compact" : "query-oquery-inline-head");
  if (!compact) {
    head.append(buildModeToggle(options.contextName, mode, options.onModeChange));
    head.append(el("span", "query-oquery-inline-title", options.contextName));
  }
  const meta = el("span", entry.status === "failed" ? "query-oquery-inline-meta is-error" : "query-oquery-inline-meta", recordCount(entry));
  meta.setAttribute("aria-live", "polite");
  head.append(meta, el("span", "query-oquery-inline-spacer"));
  head.append(buildTools(context));
  const pages = pageCountOf(entry);
  const page = entry.result?.page ?? 1;
  if (context.showTable && mode === "data" && (pages > 1 || page > 1)) {
    head.append(buildPager(compact ? `${entry.result?.name ?? "Lookup"}` : options.contextName, page, pages, options.onPageChange));
  }
  if (options.onCancel) {
    const cancel = el("button", "query-oquery-inline-cancel", "Cancel");
    cancel.type = "button";
    cancel.hidden = !loading;
    cancel.addEventListener("click", options.onCancel);
    head.append(cancel);
  }
  if (mode === "sql" && entry.sql) head.append(buildCopyButton(options.contextName, entry.sql));
  if (!compact) {
    const clear = button({ className: "query-oquery-inline-clear", label: `Clear ${options.contextName} result`, title: "Clear result", iconName: "close", iconSize: 16, onClick: () => options.onClear?.() });
    head.append(clear);
  }
  return head;
}
