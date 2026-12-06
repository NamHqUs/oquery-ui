import type { TableDataJson } from "../../../services/dynamic-query-service";
import type { ResultGridDeleteEntity, ResultGridDeleteNode } from "../../../services/result-grid-service";
import { el } from "./grid-dom";
import { type GridView } from "./grid-statement";

export type CascadeKey = Record<string, string | null>;

// Returns one page of an entity's records whose primary keys are in `keys`, filtered, sorted, and paged by `view`.
export type CascadeRecordsLoader = (entityName: string, keys: CascadeKey[], view: GridView) => Promise<TableDataJson>;

// The records grid's state for one tree path: the view it asks for, the last page it received, and the request in flight.
export type RecordsGridState = {
  view: GridView;
  last: TableDataJson | null;
  loading: boolean;
  error: string;
  request: object | null;
};

export const CASCADE_PAGE_SIZES = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = 10;

export function createRecordsGridState(): RecordsGridState {
  return { view: { filters: {}, sorts: [], page: 1, pageSize: DEFAULT_PAGE_SIZE }, last: null, loading: false, error: "", request: null };
}

type RecordValues = Record<string, string | null>;

// The key as one string, so a record is found by its key whatever the order of the key fields.
function keyIdentity(key: CascadeKey): string {
  return Object.keys(key).sort().map((field) => `${field}=${key[field] === null ? "\u0000" : key[field]}`).join("\u001f");
}

function matchesFilters(values: RecordValues, filters: GridView["filters"]): boolean {
  return Object.entries(filters).every(([column, text]) => {
    const needle = text.trim().toLowerCase();
    return needle === "" || displayed(values[column]).toLowerCase().includes(needle);
  });
}

function compareValues(a: string | null, b: string | null): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const numberA = Number(a);
  const numberB = Number(b);
  if (a.trim() !== "" && b.trim() !== "" && Number.isFinite(numberA) && Number.isFinite(numberB)) return numberA - numberB;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function sortRecords(records: RecordValues[], sorts: GridView["sorts"]): RecordValues[] {
  if (sorts.length === 0) return records;
  return [...records].sort((a, b) => {
    for (const sort of sorts) {
      const result = compareValues(a[sort.column] ?? null, b[sort.column] ?? null);
      if (result !== 0) return sort.descending ? -result : result;
    }
    return 0;
  });
}

// Loads the records from the preview, which already holds every record the cascade reached. Filter, sort, and paging run
// in the browser, so a tree path needs no request.
export function offlineRecordsLoader(entities: ResultGridDeleteEntity[], tree: ResultGridDeleteNode[]): CascadeRecordsLoader {
  const columnsByEntity = new Map(entities.map((entity) => [entity.entityName, entity.columns]));
  const recordsByEntity = new Map<string, Map<string, RecordValues>>();
  const collect = (node: ResultGridDeleteNode) => {
    const records = recordsByEntity.get(node.entityName) ?? new Map<string, RecordValues>();
    records.set(keyIdentity(node.key), node.values);
    recordsByEntity.set(node.entityName, records);
    node.children.forEach(collect);
  };
  tree.forEach(collect);

  return async (entityName, keys, view) => {
    const columns = columnsByEntity.get(entityName) ?? [];
    const records = recordsByEntity.get(entityName);
    const selected = keys.flatMap((key) => records?.get(keyIdentity(key)) ?? []);
    const matching = sortRecords(selected.filter((values) => matchesFilters(values, view.filters)), view.sorts);
    const start = (view.page - 1) * view.pageSize;
    return {
      name: entityName,
      columns,
      rows: matching.slice(start, start + view.pageSize).map((values) => columns.map((column) => values[column] ?? null)),
      totalRecords: matching.length,
      page: view.page,
      pageSize: view.pageSize,
    };
  };
}

function displayed(value: string | null | undefined): string {
  return value ?? "NULL";
}

function nextSort(sort: GridView["sorts"][number] | undefined, column: string): GridView["sorts"] {
  if (!sort || sort.column !== column) return [{ column, descending: false }];
  if (!sort.descending) return [{ column, descending: true }];
  return [];
}

// The records of one tree path: a title, a filter row, the page of rows, and a pager. `keyCount` is the number the delete removes.
export function recordsGrid(title: string, keyCount: number, grid: RecordsGridState, onChange: () => void, focusKey: string): HTMLElement {
  const result = grid.last;
  const columns = result?.columns ?? [];
  const total = result ? Math.max(0, result.totalRecords) : 0;
  const { view } = grid;
  const filterCount = Object.values(view.filters).filter((text) => text.trim() !== "").length;
  const pages = Math.max(1, Math.ceil(total / view.pageSize));
  const first = (view.page - 1) * view.pageSize;
  const to = Math.min(first + view.pageSize, total);
  const recordWord = (count: number) => `record${count === 1 ? "" : "s"}`;
  const sort = view.sorts[0];

  const wrap = el("div", "query-oquery-inline-delete-grid");
  const bar = el("div", "query-oquery-inline-delete-grid-bar");
  bar.append(
    el("strong", "query-oquery-inline-delete-grid-title", title),
    el("span", "query-oquery-inline-delete-grid-meta", filterCount > 0
      ? `${total} of ${keyCount} ${recordWord(keyCount)} to delete`
      : `${keyCount} ${recordWord(keyCount)} to delete`),
  );

  const scroller = el("div", "query-oquery-inline-delete-grid-scroll");
  const table = el("table", "query-oquery-inline-delete-table");
  const thead = el("thead");
  const headRow = el("tr");
  const filterRow = el("tr", "query-oquery-inline-delete-filter-row");
  for (const column of columns) {
    const direction = sort?.column === column ? (sort.descending ? "desc" : "asc") : null;
    const th = el("th");
    th.setAttribute("aria-sort", direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none");
    const sortButton = el("button", "query-oquery-inline-delete-sort");
    sortButton.type = "button";
    sortButton.title = `Sort by ${column}`;
    sortButton.append(el("span", "", column), el("span", "query-oquery-inline-delete-sort-indicator", direction === "asc" ? "▲" : direction === "desc" ? "▼" : ""));
    sortButton.addEventListener("click", () => {
      view.sorts = nextSort(sort, column);
      view.page = 1;
      onChange();
    });
    th.append(sortButton);
    headRow.append(th);

    const filterCell = el("th", "query-oquery-inline-delete-filter-cell");
    const input = el("input", "query-oquery-inline-delete-filter");
    input.type = "text";
    input.value = view.filters[column] ?? "";
    input.placeholder = "Filter";
    input.setAttribute("aria-label", `Filter ${column}`);
    input.dataset.focusKey = `${focusKey}:filter:${column}`;
    input.addEventListener("input", () => {
      if (input.value.trim() === "") delete view.filters[column];
      else view.filters[column] = input.value;
      view.page = 1;
      onChange();
    });
    filterCell.append(input);
    filterRow.append(filterCell);
  }
  thead.append(headRow, filterRow);

  const tbody = el("tbody");
  const message = grid.error
    ? grid.error
    : grid.loading && !result ? "Loading…"
      : !result || total === 0 ? (filterCount > 0 ? "No records match the filters." : "No records.")
        : "";
  if (message) {
    const empty = el("tr");
    const cell = el("td", "query-oquery-inline-delete-empty", message);
    cell.colSpan = Math.max(1, columns.length);
    empty.append(cell);
    tbody.append(empty);
  } else if (result) {
    for (const row of result.rows) {
      const tr = el("tr");
      columns.forEach((_, index) => tr.append(el("td", "", displayed(row[index]))));
      tbody.append(tr);
    }
  }
  table.append(thead, tbody);
  scroller.append(table);

  const footer = el("div", "query-oquery-inline-delete-pager");
  const range = grid.loading && result ? "Loading…" : `${total === 0 ? 0 : first + 1}–${to} of ${total}`;
  footer.append(el("span", "query-oquery-inline-delete-pager-range", range));
  const controls = el("div", "query-oquery-inline-delete-pager-controls");
  const go = (page: number) => {
    view.page = page;
    onChange();
  };
  const previous = el("button", "query-oquery-inline-delete-pager-step", "‹");
  previous.type = "button";
  previous.setAttribute("aria-label", "Previous page");
  previous.disabled = view.page <= 1;
  previous.addEventListener("click", () => go(view.page - 1));
  const next = el("button", "query-oquery-inline-delete-pager-step", "›");
  next.type = "button";
  next.setAttribute("aria-label", "Next page");
  next.disabled = view.page >= pages;
  next.addEventListener("click", () => go(view.page + 1));
  const pageInput = el("input", "query-oquery-inline-delete-pager-input");
  pageInput.type = "text";
  pageInput.inputMode = "numeric";
  pageInput.value = String(view.page);
  pageInput.setAttribute("aria-label", "Page");
  pageInput.dataset.focusKey = `${focusKey}:page`;
  pageInput.addEventListener("change", () => {
    const target = Number(pageInput.value);
    if (Number.isInteger(target) && target >= 1 && target <= pages) go(target);
    else pageInput.value = String(view.page);
  });
  const sizeSelect = el("select", "query-oquery-inline-delete-pager-size");
  sizeSelect.setAttribute("aria-label", "Rows per page");
  for (const size of CASCADE_PAGE_SIZES) {
    const option = el("option", "", String(size));
    option.value = String(size);
    option.selected = size === view.pageSize;
    sizeSelect.append(option);
  }
  sizeSelect.addEventListener("change", () => {
    view.pageSize = Number(sizeSelect.value);
    view.page = 1;
    onChange();
  });
  controls.append(previous, el("span", "", "Page"), pageInput, el("span", "", `of ${pages}`), next, sizeSelect);
  footer.append(controls);

  wrap.append(bar, scroller, footer);
  return wrap;
}
