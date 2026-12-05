import type { ResultGridDeleteNode, ResultGridDeletePreviewEntity } from "../../../services/result-grid-service";
import { el } from "./grid-dom";

// One entity reached through one relation path, as the Relation Tree shows it. `rows` are the records this path deletes;
// occurrences already deleted on another path (repeated, cycle) are not counted again.
export type CascadePathNode = {
  key: string;
  entityName: string;
  relation: string | null;
  rows: Record<string, string | null>[];
  children: CascadePathNode[];
};

type SortState = { column: string; direction: "asc" | "desc" };

// The grid state of one path: kept while the panel is rebuilt, so paging, sorting, and filtering survive a splitter drag.
type RecordsState = { page: number; pageSize: number; sort: SortState | null; filters: Record<string, string> };

export type CascadeDataState = {
  selected: string | null;
  // Tree nodes the user collapsed. Every node starts expanded.
  collapsed: Set<string>;
  records: Map<string, RecordsState>;
};

export const CASCADE_PAGE_SIZES = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = 10;

export function createCascadeDataState(): CascadeDataState {
  return { selected: null, collapsed: new Set(), records: new Map() };
}

// Groups the cascade tree by relation path: siblings with the same relation and entity share one node.
export function buildCascadePaths(tree: ResultGridDeleteNode[]): CascadePathNode[] {
  return groupCascadeNodes(tree, "");
}

function groupCascadeNodes(nodes: ResultGridDeleteNode[], parentKey: string): CascadePathNode[] {
  const groups = new Map<string, ResultGridDeleteNode[]>();
  for (const node of nodes) {
    const groupKey = `${node.relation ?? ""}\u0001${node.entityName}`;
    const members = groups.get(groupKey);
    if (members) members.push(node);
    else groups.set(groupKey, [node]);
  }
  return [...groups.values()].map((members) => {
    const { entityName, relation } = members[0];
    const key = `${parentKey}\u0002${relation ?? ""}\u0001${entityName}`;
    const children: ResultGridDeleteNode[] = [];
    for (const member of members) children.push(...member.children);
    return {
      key,
      entityName,
      relation: relation ?? null,
      rows: members.filter((member) => member.status === "new").map((member) => member.values),
      children: groupCascadeNodes(children, key),
    };
  });
}

// The Data view: a Relation Tree on the left, the records of the selected path on the right.
export function buildCascadeData(paths: CascadePathNode[], entities: ResultGridDeletePreviewEntity[], state: CascadeDataState): HTMLElement {
  const view = el("div", "query-oquery-inline-delete-data");
  const tree = el("div", "query-oquery-inline-delete-tree");
  tree.setAttribute("role", "tree");
  tree.setAttribute("aria-label", "Relation tree");
  const records = el("div", "query-oquery-inline-delete-records");

  const renderTree = () => {
    const rows: HTMLElement[] = [];
    const visit = (nodes: CascadePathNode[], depth: number) => {
      for (const path of nodes) {
        rows.push(treeRow(path, depth));
        if (!state.collapsed.has(path.key)) visit(path.children, depth + 1);
      }
    };
    visit(paths, 0);
    tree.replaceChildren(...rows);
  };

  const treeRow = (path: CascadePathNode, depth: number): HTMLElement => {
    const row = el("div", "query-oquery-inline-delete-node-row");
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-level", String(depth + 1));
    row.setAttribute("aria-selected", String(path.key === state.selected));
    row.style.paddingLeft = `${4 + depth * 16}px`;
    const expanded = !state.collapsed.has(path.key);
    const twisty = el("button", "query-oquery-inline-delete-twisty", path.children.length > 0 ? (expanded ? "▾" : "▸") : "");
    twisty.type = "button";
    twisty.disabled = path.children.length === 0;
    twisty.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} ${path.entityName}`);
    twisty.addEventListener("click", () => {
      if (state.collapsed.has(path.key)) state.collapsed.delete(path.key);
      else state.collapsed.add(path.key);
      renderTree();
    });
    const labelText = path.relation ? `${path.relation} › ${path.entityName}` : path.entityName;
    const label = el("button", "query-oquery-inline-delete-node", labelText);
    label.type = "button";
    label.title = labelText;
    label.addEventListener("click", () => select(path.key));
    const count = el("span", path.rows.length > 0 ? "query-oquery-inline-delete-node-count" : "query-oquery-inline-delete-node-count is-zero", String(path.rows.length));
    row.append(twisty, label, count);
    return row;
  };

  const select = (key: string) => {
    state.selected = key;
    renderTree();
    renderRecords();
  };

  const renderRecords = () => {
    const target = findPath(paths, state.selected) ?? paths[0];
    const focused = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    const focusKey = focused?.dataset.focusKey;
    const caret = focused?.selectionStart ?? null;
    if (!target) {
      records.replaceChildren(el("p", "query-oquery-inline-delete-empty", "No records."));
      return;
    }
    const entity = entities.find((item) => item.entityName === target.entityName);
    const columns = entity?.columns ?? Object.keys(target.rows[0] ?? {});
    records.replaceChildren(recordsGrid(target, columns, recordsStateOf(state, target.key), renderRecords));
    if (focusKey) restoreFocus(records, focusKey, caret);
  };

  renderTree();
  renderRecords();
  view.append(tree, records);
  return view;
}

function findPath(nodes: CascadePathNode[], key: string | null): CascadePathNode | undefined {
  for (const node of nodes) {
    if (node.key === key) return node;
    const found = findPath(node.children, key);
    if (found) return found;
  }
  return undefined;
}

function recordsStateOf(state: CascadeDataState, key: string): RecordsState {
  let grid = state.records.get(key);
  if (!grid) {
    grid = { page: 1, pageSize: DEFAULT_PAGE_SIZE, sort: null, filters: {} };
    state.records.set(key, grid);
  }
  return grid;
}

// Rebuilding the grid replaces the filter input the user is typing in; the same input gets the focus and caret back.
function restoreFocus(container: HTMLElement, focusKey: string, caret: number | null): void {
  const input = [...container.querySelectorAll<HTMLInputElement>("input[data-focus-key]")].find((candidate) => candidate.dataset.focusKey === focusKey);
  if (!input) return;
  input.focus({ preventScroll: true });
  if (caret !== null) input.setSelectionRange(caret, caret);
}

function displayed(value: string | null | undefined): string {
  return value ?? "NULL";
}

// NULL sorts last in both directions. Numbers compare as numbers; other values compare as text.
function compareValues(left: string | null, right: string | null): number {
  if (left === null || right === null) {
    if (left === right) return 0;
    return left === null ? 1 : -1;
  }
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (left.trim() !== "" && right.trim() !== "" && Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

// The rows the grid shows: filtered by every column filter (contains, case-insensitive), then sorted.
export function visibleRecords(rows: Record<string, string | null>[], grid: Pick<RecordsState, "filters" | "sort">): Record<string, string | null>[] {
  const needles = Object.entries(grid.filters)
    .map(([column, text]) => [column, text.trim().toLowerCase()] as const)
    .filter(([, text]) => text !== "");
  const filtered = needles.length === 0
    ? rows
    : rows.filter((row) => needles.every(([column, text]) => displayed(row[column]).toLowerCase().includes(text)));
  if (!grid.sort) return filtered;
  const { column, direction } = grid.sort;
  const sign = direction === "asc" ? 1 : -1;
  return [...filtered].sort((left, right) => {
    const l = left[column] ?? null;
    const r = right[column] ?? null;
    if (l === null || r === null) return compareValues(l, r);
    return sign * compareValues(l, r);
  });
}

function nextSort(sort: SortState | null, column: string): SortState | null {
  if (!sort || sort.column !== column) return { column, direction: "asc" };
  if (sort.direction === "asc") return { column, direction: "desc" };
  return null;
}

function recordsGrid(path: CascadePathNode, columns: string[], grid: RecordsState, onChange: () => void): HTMLElement {
  const matched = visibleRecords(path.rows, grid);
  const pages = Math.max(1, Math.ceil(matched.length / grid.pageSize));
  grid.page = Math.min(Math.max(1, grid.page), pages);
  const first = (grid.page - 1) * grid.pageSize;
  const pageRows = matched.slice(first, first + grid.pageSize);
  const filterCount = Object.values(grid.filters).filter((text) => text.trim() !== "").length;
  const recordWord = (count: number) => `record${count === 1 ? "" : "s"}`;

  const wrap = el("div", "query-oquery-inline-delete-grid");
  const bar = el("div", "query-oquery-inline-delete-grid-bar");
  bar.append(
    el("strong", "query-oquery-inline-delete-grid-title", path.relation ? `${path.relation} › ${path.entityName}` : path.entityName),
    el("span", "query-oquery-inline-delete-grid-meta", filterCount > 0
      ? `${matched.length} of ${path.rows.length} ${recordWord(path.rows.length)} to delete`
      : `${path.rows.length} ${recordWord(path.rows.length)} to delete`),
  );

  const scroller = el("div", "query-oquery-inline-delete-grid-scroll");
  const table = el("table", "query-oquery-inline-delete-table");
  const thead = el("thead");
  const headRow = el("tr");
  const filterRow = el("tr", "query-oquery-inline-delete-filter-row");
  for (const column of columns) {
    const sort = grid.sort?.column === column ? grid.sort.direction : null;
    const th = el("th");
    th.setAttribute("aria-sort", sort === "asc" ? "ascending" : sort === "desc" ? "descending" : "none");
    const sortButton = el("button", "query-oquery-inline-delete-sort");
    sortButton.type = "button";
    sortButton.title = `Sort by ${column}`;
    sortButton.append(el("span", "", column), el("span", "query-oquery-inline-delete-sort-indicator", sort === "asc" ? "▲" : sort === "desc" ? "▼" : ""));
    sortButton.addEventListener("click", () => {
      grid.sort = nextSort(grid.sort, column);
      grid.page = 1;
      onChange();
    });
    th.append(sortButton);
    headRow.append(th);

    const filterCell = el("th", "query-oquery-inline-delete-filter-cell");
    const input = el("input", "query-oquery-inline-delete-filter");
    input.type = "text";
    input.value = grid.filters[column] ?? "";
    input.placeholder = "Filter";
    input.setAttribute("aria-label", `Filter ${column}`);
    input.dataset.focusKey = `delete-filter:${path.key}:${column}`;
    input.addEventListener("input", () => {
      if (input.value.trim() === "") delete grid.filters[column];
      else grid.filters[column] = input.value;
      grid.page = 1;
      onChange();
    });
    filterCell.append(input);
    filterRow.append(filterCell);
  }
  thead.append(headRow, filterRow);

  const tbody = el("tbody");
  if (pageRows.length === 0) {
    const empty = el("tr");
    const cell = el("td", "query-oquery-inline-delete-empty", path.rows.length === 0 ? "No records." : "No records match the filters.");
    cell.colSpan = Math.max(1, columns.length);
    empty.append(cell);
    tbody.append(empty);
  }
  for (const row of pageRows) {
    const tr = el("tr");
    for (const column of columns) tr.append(el("td", "", displayed(row[column])));
    tbody.append(tr);
  }
  table.append(thead, tbody);
  scroller.append(table);

  const footer = el("div", "query-oquery-inline-delete-pager");
  const from = matched.length === 0 ? 0 : first + 1;
  const to = Math.min(first + grid.pageSize, matched.length);
  footer.append(el("span", "query-oquery-inline-delete-pager-range", `${from}–${to} of ${matched.length}`));
  const controls = el("div", "query-oquery-inline-delete-pager-controls");
  const go = (page: number) => {
    grid.page = page;
    onChange();
  };
  const previous = el("button", "query-oquery-inline-delete-pager-step", "‹");
  previous.type = "button";
  previous.setAttribute("aria-label", "Previous page");
  previous.disabled = grid.page <= 1;
  previous.addEventListener("click", () => go(grid.page - 1));
  const next = el("button", "query-oquery-inline-delete-pager-step", "›");
  next.type = "button";
  next.setAttribute("aria-label", "Next page");
  next.disabled = grid.page >= pages;
  next.addEventListener("click", () => go(grid.page + 1));
  const pageInput = el("input", "query-oquery-inline-delete-pager-input");
  pageInput.type = "text";
  pageInput.inputMode = "numeric";
  pageInput.value = String(grid.page);
  pageInput.setAttribute("aria-label", "Page");
  pageInput.dataset.focusKey = `delete-page:${path.key}`;
  pageInput.addEventListener("change", () => {
    const target = Number(pageInput.value);
    if (Number.isInteger(target) && target >= 1 && target <= pages) go(target);
    else pageInput.value = String(grid.page);
  });
  const sizeSelect = el("select", "query-oquery-inline-delete-pager-size");
  sizeSelect.setAttribute("aria-label", "Rows per page");
  for (const size of CASCADE_PAGE_SIZES) {
    const option = el("option", "", String(size));
    option.value = String(size);
    option.selected = size === grid.pageSize;
    sizeSelect.append(option);
  }
  sizeSelect.addEventListener("change", () => {
    grid.pageSize = Number(sizeSelect.value);
    grid.page = 1;
    onChange();
  });
  controls.append(previous, el("span", "", "Page"), pageInput, el("span", "", `of ${pages}`), next, sizeSelect);
  footer.append(controls);

  wrap.append(bar, scroller, footer);
  return wrap;
}
