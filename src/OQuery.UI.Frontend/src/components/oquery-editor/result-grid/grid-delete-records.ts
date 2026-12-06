import type { TableDataJson } from "../../../services/dynamic-query-service";
import type { ResultGridDeleteEntity, ResultGridDeleteNode } from "../../../services/result-grid-service";
import { orientRelation, type DomainRelation, type MetadataEntity } from "../../domains/domain-model";
import { el } from "./grid-dom";
import { normalizedType, parseColumnFilter } from "./grid-format";
import { type GridView } from "./grid-statement";

export type CascadeKey = Record<string, string | null>;

// Returns one page of an entity's records whose primary keys are in `keys`, filtered, sorted, and paged by `view`.
export type CascadeRecordsLoader = ((entityName: string, keys: CascadeKey[], view: GridView) => Promise<TableDataJson>) & {
  filterTree?: (filtersByEntity: ReadonlyMap<string, GridView["filters"]>) => ResultGridDeleteNode[];
  lookupColumnsFor?: (entityName: string) => ReadonlySet<string>;
};

// The records grid's state for one tree path: the view it asks for, the last page it received, and the request in flight.
// `collapsed` holds the record identities whose members are hidden in the tree view.
export type RecordsGridState = {
  view: GridView;
  last: TableDataJson | null;
  loading: boolean;
  error: string;
  request: object | null;
  collapsed: Set<string>;
};

// The records grid shows the top rows of a path. Filter and sort apply to the records the preview already holds.
export const CASCADE_RECORD_LIMIT = 20;

export function createRecordsGridState(): RecordsGridState {
  return { view: { filters: {}, sorts: [], page: 1, pageSize: CASCADE_RECORD_LIMIT }, last: null, loading: false, error: "", request: null, collapsed: new Set() };
}

// An entity's self-reference: a record the cascade reached through a same-entity relation names its parent record.
export type CascadeEntityHierarchy = {
  keyFields: string[];
  // Record identity to the identity of the record it was reached from.
  parentOf: Map<string, string>;
  // Record identity to the number of records that name it as their parent.
  memberCount: Map<string, number>;
};
export type CascadeHierarchy = Map<string, CascadeEntityHierarchy>;

type RecordValues = Record<string, string | null>;

// The key as one string, so a record is found by its key whatever the order of the key fields.
export function keyIdentity(key: CascadeKey): string {
  return Object.keys(key).sort().map((field) => `${field}=${key[field] === null ? "\u0000" : key[field]}`).join("\u001f");
}

// Walks the cascade tree and records, for each same-entity record, the parent it was reached from.
export function cascadeHierarchyOf(tree: ResultGridDeleteNode[]): CascadeHierarchy {
  const hierarchy: CascadeHierarchy = new Map();
  const visit = (node: ResultGridDeleteNode, ancestors: Map<string, ResultGridDeleteNode>) => {
    const parent = ancestors.get(node.entityName);
    if (parent && node.status === "new") {
      const entry = hierarchy.get(node.entityName) ?? { keyFields: Object.keys(node.key), parentOf: new Map(), memberCount: new Map() };
      hierarchy.set(node.entityName, entry);
      const child = keyIdentity(node.key);
      const owner = keyIdentity(parent.key);
      if (child !== owner) {
        entry.parentOf.set(child, owner);
        entry.memberCount.set(owner, (entry.memberCount.get(owner) ?? 0) + 1);
      }
    }
    const next = new Map(ancestors);
    next.set(node.entityName, node);
    node.children.forEach((child) => visit(child, next));
  };
  tree.forEach((root) => visit(root, new Map()));
  return hierarchy;
}

function matchesFilters(values: RecordValues, filters: GridView["filters"], columnTypes: Record<string, string>): boolean {
  return Object.entries(filters).every(([column, text]) => {
    const type = normalizedType(columnTypes[column]);
    if (type !== "Number") {
      const needle = text.trim().toLowerCase();
      return needle === "" || displayed(values[column]).toLowerCase().includes(needle);
    }

    const { operator, operand } = parseColumnFilter(text);
    const left = Number(values[column]);
    const right = Number(operand);
    if (values[column] === null || operand.trim() === "" || !Number.isFinite(left) || !Number.isFinite(right)) return false;
    switch (operator === "LIKE" ? "=" : operator) {
      case "=": return left === right;
      case "<>": return left !== right;
      case ">": return left > right;
      case "<": return left < right;
      default: return false;
    }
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

function orderedRecordColumns(columns: string[], keys: CascadeKey[], lookupColumns: ReadonlySet<string>): string[] {
  const firstKey = keys[0];
  if (!firstKey) return columns;
  const keyNames = new Set(Object.keys(firstKey).map((column) => column.toLowerCase()));
  const primaryKeys = columns.filter((column) => keyNames.has(column.toLowerCase()));
  const references = columns.filter((column) =>
    lookupColumns.has(column.toLowerCase()) && !keyNames.has(column.toLowerCase()));
  const remainder = columns.filter((column) =>
    !keyNames.has(column.toLowerCase()) && !lookupColumns.has(column.toLowerCase()));
  return [...primaryKeys, ...references, ...remainder];
}

// Loads the records from the preview, which already holds every record the cascade reached. Filter and sort run
// in the browser, so a tree path needs no request; the rows are the top of the filtered, sorted records.
export function offlineRecordsLoader(
  entities: ResultGridDeleteEntity[],
  tree: ResultGridDeleteNode[],
  metadata: MetadataEntity[] = [],
  relations: DomainRelation[] = [],
): CascadeRecordsLoader {
  const columnsByEntity = new Map(entities.map((entity) => [entity.entityName, entity.columns]));
  const metadataByEntity = new Map(metadata.map((entity) => [
    entity.name.toLowerCase(),
    new Map(entity.fields.map((field) => [field.name.toLowerCase(), normalizedType(field.dataType)])),
  ]));
  const columnTypesByEntity = new Map(entities.map((entity) => {
    const fields = metadataByEntity.get(entity.entityName.toLowerCase());
    return [entity.entityName, entity.columns.map((column) => fields?.get(column.toLowerCase()) ?? "String")];
  }));
  const columnTypeMaps = new Map([...columnTypesByEntity].map(([entityName, types]) => [
    entityName,
    Object.fromEntries((columnsByEntity.get(entityName) ?? []).map((column, index) => [column, types[index]!])),
  ]));
  const lookupColumnsByEntity = new Map<string, Set<string>>();
  for (const relation of relations.map(orientRelation)) {
    const lookupColumns = lookupColumnsByEntity.get(relation.sourceEntity.toLowerCase()) ?? new Set<string>();
    relation.sourceFields.forEach((field) => lookupColumns.add(field.toLowerCase()));
    lookupColumnsByEntity.set(relation.sourceEntity.toLowerCase(), lookupColumns);
  }
  const recordsByEntity = new Map<string, Map<string, RecordValues>>();
  const collect = (node: ResultGridDeleteNode) => {
    const records = recordsByEntity.get(node.entityName) ?? new Map<string, RecordValues>();
    records.set(keyIdentity(node.key), node.values);
    recordsByEntity.set(node.entityName, records);
    node.children.forEach(collect);
  };
  tree.forEach(collect);

  const load: CascadeRecordsLoader = async (entityName, keys, view) => {
    const sourceColumns = columnsByEntity.get(entityName) ?? [];
    const lookupColumns = lookupColumnsByEntity.get(entityName.toLowerCase()) ?? new Set<string>();
    const columns = orderedRecordColumns(sourceColumns, keys, lookupColumns);
    const sourceColumnTypes = columnTypesByEntity.get(entityName) ?? sourceColumns.map(() => "String");
    const columnTypes = columns.map((column) => sourceColumnTypes[sourceColumns.indexOf(column)] ?? "String");
    const records = recordsByEntity.get(entityName);
    const selected = keys.flatMap((key): RecordValues[] => {
      const record = records?.get(keyIdentity(key));
      return record ? [record] : [];
    });
    const matching = sortRecords(selected.filter((values) => matchesFilters(values, view.filters, columnTypeMaps.get(entityName) ?? {})), view.sorts);
    const start = (view.page - 1) * view.pageSize;
    return {
      name: entityName,
      columns,
      rows: matching.slice(start, start + view.pageSize).map((values) => columns.map((column) => values[column] ?? null)),
      totalRecords: matching.length,
      page: view.page,
      pageSize: view.pageSize,
      columnTypes,
    };
  };
  load.lookupColumnsFor = (entityName) => lookupColumnsByEntity.get(entityName.toLowerCase()) ?? new Set();
  load.filterTree = (filtersByEntity) => {
    const activeFilters = new Map(
      [...filtersByEntity]
        .filter(([, filters]) => Object.values(filters).some((text) => text.trim() !== ""))
        .map(([entityName, filters]) => [entityName.toLowerCase(), filters]),
    );
    if (activeFilters.size === 0) return tree;

    const filterNodes = (nodes: ResultGridDeleteNode[], inheritedMatch: boolean): { nodes: ResultGridDeleteNode[]; containsMatch: boolean } => {
      let containsMatch = false;
      const filtered = nodes.map((node) => {
        const filters = activeFilters.get(node.entityName.toLowerCase());
        const hasEntityFilter = Boolean(filters);
        const matches = hasEntityFilter
          ? matchesFilters(node.values, filters!, columnTypeMaps.get(node.entityName) ?? {})
          : inheritedMatch;
        const children = filterNodes(node.children, matches);
        const retained = matches || children.containsMatch;
        containsMatch ||= matches || children.containsMatch;
        return {
          ...node,
          status: !retained && node.status === "new" ? "repeated" : node.status,
          children: children.nodes,
        };
      });
      return { nodes: filtered, containsMatch };
    };
    return filterNodes(tree, false).nodes;
  };
  return load;
}

function displayed(value: string | null | undefined): string {
  return value ?? "NULL";
}

function nextSort(sort: GridView["sorts"][number] | undefined, column: string): GridView["sorts"] {
  if (!sort || sort.column !== column) return [{ column, descending: false }];
  if (!sort.descending) return [{ column, descending: true }];
  return [];
}

export type RecordsGridActions = {
  // Re-requests the page after a sort, filter, or page change.
  onChange: () => void;
  // Redraws the page already held, for a tree expand or collapse.
  onToggle: () => void;
  hierarchy?: CascadeEntityHierarchy;
  lookupColumns?: ReadonlySet<string>;
};

// The records of one tree path: a title, a filter row, the page of rows, and a pager.
export function recordsGrid(title: string, grid: RecordsGridState, actions: RecordsGridActions, focusKey: string): HTMLElement {
  const { onChange } = actions;
  const result = grid.last;
  const columns = result?.columns ?? [];
  const total = result ? Math.max(0, result.totalRecords) : 0;
  const { view } = grid;
  const filterCount = Object.values(view.filters).filter((text) => text.trim() !== "").length;
  const pages = Math.max(1, Math.ceil(total / view.pageSize));
  const first = (view.page - 1) * view.pageSize;
  const to = Math.min(first + view.pageSize, total);
  const sort = view.sorts[0];

  const wrap = el("div", "query-oquery-inline-delete-grid");
  const bar = el("div", "query-oquery-inline-delete-grid-bar");
  const shown = result ? result.rows.length : 0;
  const range = grid.loading && result ? "Loading…" : total > shown ? `Showing top ${shown} of ${total}` : `Showing ${shown} of ${total}`;
  bar.append(
    el("strong", "query-oquery-inline-delete-grid-title", title),
    el("span", "query-oquery-inline-delete-pager-range", range),
  );

  const scroller = el("div", "query-oquery-inline-delete-grid-scroll");
  const table = el("table", "query-oquery-inline-delete-table");
  const thead = el("thead");
  const headRow = el("tr");
  const filterRow = el("tr", "query-oquery-inline-delete-filter-row");
  for (const [columnIndex, column] of columns.entries()) {
    const type = normalizedType(result?.columnTypes?.[columnIndex]);
    const numeric = type === "Number";
    const lookup = actions.lookupColumns?.has(column.toLowerCase()) ?? false;
    const existing = view.filters[column] ?? "";
    const direction = sort?.column === column ? (sort.descending ? "desc" : "asc") : null;
    const th = el("th");
    if (lookup) th.classList.add("is-lookup");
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
    if (lookup) filterCell.classList.add("is-lookup");
    const input = el("input", "query-oquery-inline-delete-filter");
    input.type = "text";
    input.value = existing;
    input.placeholder = numeric ? "e.g. = 3" : "Contains";
    input.setAttribute("aria-label", `Filter ${column}`);
    input.title = numeric
      ? "Use >, <, !=, or = before a number. A value without an operator uses =."
      : "Contains matching text.";
    input.dataset.focusKey = `${focusKey}:filter:${column}`;
    input.addEventListener("change", applyFilter);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      applyFilter();
    });
    filterCell.append(input);
    filterRow.append(filterCell);

    function applyFilter(): void {
      const text = input.value.trim();
      if (text === (view.filters[column] ?? "")) return;
      if (text === "") delete view.filters[column];
      else view.filters[column] = text;
      view.page = 1;
      onChange();
    }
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
    const tree = actions.hierarchy && treeApplies(columns, actions.hierarchy) ? actions.hierarchy : null;
    if (tree) {
      tbody.append(...treeRowsOf(result, tree, grid, actions.onToggle, actions.lookupColumns));
    } else {
      for (const row of result.rows) {
        const tr = el("tr");
        columns.forEach((column, index) => {
          const lookup = actions.lookupColumns?.has(column.toLowerCase()) ?? false;
          tr.append(el("td", lookup ? "is-lookup-cell" : "", displayed(row[index])));
        });
        tbody.append(tr);
      }
    }
  }
  table.append(thead, tbody);
  scroller.append(table);


  wrap.append(bar, scroller);
  return wrap;
}

// The tree applies when the entity has a self-reference and the key fields are among the columns.
function treeApplies(columns: string[], hierarchy: CascadeEntityHierarchy): boolean {
  return hierarchy.parentOf.size > 0 && hierarchy.keyFields.every((field) => columns.includes(field));
}

// Nests the page's rows under their parent records. A row whose parent is not on this page is a root of the tree.
function treeRowsOf(
  result: TableDataJson,
  hierarchy: CascadeEntityHierarchy,
  grid: RecordsGridState,
  onToggle: () => void,
  lookupColumns?: ReadonlySet<string>,
): HTMLElement[] {
  const positions = hierarchy.keyFields.map((field) => result.columns.indexOf(field));
  const ids = result.rows.map((row) => {
    const key: CascadeKey = {};
    hierarchy.keyFields.forEach((field, index) => {
      key[field] = row[positions[index]] ?? null;
    });
    return keyIdentity(key);
  });
  const shown = new Set(ids);
  const childrenOf = new Map<string, number[]>();
  const roots: number[] = [];
  ids.forEach((id, index) => {
    const parent = hierarchy.parentOf.get(id);
    if (parent === undefined || !shown.has(parent)) {
      roots.push(index);
      return;
    }
    const siblings = childrenOf.get(parent) ?? [];
    siblings.push(index);
    childrenOf.set(parent, siblings);
  });

  const rows: HTMLElement[] = [];
  const visit = (index: number, depth: number) => {
    const id = ids[index];
    const children = childrenOf.get(id) ?? [];
    const expanded = !grid.collapsed.has(id);
    rows.push(treeRowOf(result.rows[index], result.columns, { depth, id, expanded, hasChildren: children.length > 0, members: hierarchy.memberCount.get(id) ?? 0 }, grid, onToggle, lookupColumns));
    if (expanded) children.forEach((child) => visit(child, depth + 1));
  };
  roots.forEach((index) => visit(index, 0));
  return rows;
}

type TreeRowPosition = { depth: number; id: string; expanded: boolean; hasChildren: boolean; members: number };

// The first column carries the expand toggle, indented by depth, and the count of the record's members in the cascade.
function treeRowOf(
  row: (string | null)[],
  columns: string[],
  position: TreeRowPosition,
  grid: RecordsGridState,
  onToggle: () => void,
  lookupColumns?: ReadonlySet<string>,
): HTMLElement {
  const tr = el("tr", "query-oquery-inline-delete-tree-row");
  columns.forEach((_, index) => {
    const cell = el("td", lookupColumns?.has(columns[index]!.toLowerCase()) ? "is-lookup-cell" : "");
    const value = displayed(row[index]);
    if (index === 0) {
      cell.style.paddingLeft = `${position.depth * 14 + 2}px`;
      const twisty = el("button", "query-oquery-inline-delete-tree-twisty", position.hasChildren ? (position.expanded ? "▾" : "▸") : "");
      twisty.type = "button";
      twisty.disabled = !position.hasChildren;
      twisty.setAttribute("aria-label", `${position.expanded ? "Collapse" : "Expand"} ${value}`);
      twisty.addEventListener("click", () => {
        if (grid.collapsed.has(position.id)) grid.collapsed.delete(position.id);
        else grid.collapsed.add(position.id);
        onToggle();
      });
      cell.append(twisty, document.createTextNode(value));
      if (position.members > 0) {
        cell.append(el("span", "query-oquery-inline-delete-tree-members", ` (${position.members} ${position.members === 1 ? "member" : "members"})`));
      }
    } else {
      cell.textContent = value;
    }
    tr.append(cell);
  });
  return tr;
}
