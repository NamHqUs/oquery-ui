import type { ResultGridDeleteNode } from "../../../services/result-grid-service";
import { columnTypesOf } from "./grid-statement";
import { el } from "./grid-dom";
import { cascadeHierarchyOf, createRecordsGridState, keyIdentity, recordsGrid, type CascadeHierarchy, type CascadeKey, type CascadeRecordsLoader, type CascadeRelation, type RecordsGridState } from "./grid-delete-records";
import type { GridView } from "./grid-statement";

// One entity reached through one relation path, as the Relation Tree shows it. `keys` are the primary keys of the records this
// path deletes; occurrences already deleted on another path (repeated, cycle) are not counted again.
export type CascadePathNode = {
  key: string;
  entityName: string;
  // The collection on `parentEntity` that the cascade followed to reach `entityName`.
  relation: string | null;
  parentEntity: string | null;
  // The path from the root to this node, e.g. `Sellers › Visits › Claims`.
  breadcrumb: string;
  keys: CascadeKey[];
  children: CascadePathNode[];
};

export type CascadeDataState = {
  selected: string | null;
  // Committed filters apply to every occurrence of the entity throughout the cascade.
  filtersByEntity: Map<string, GridView["filters"]>;
  // Tree nodes the user collapsed. Every node starts expanded.
  collapsed: Set<string>;
  // The Relation Tree's width in px, set by the splitter between the tree and the records.
  treeWidth: number;
  records: Map<string, RecordsGridState>;
};

export const CASCADE_TREE_DEFAULT_WIDTH = 300;
export const CASCADE_TREE_MIN_WIDTH = 160;
export const CASCADE_TREE_MAX_WIDTH = 480;

export function clampCascadeTreeWidth(width: number): number {
  return Math.round(Math.min(CASCADE_TREE_MAX_WIDTH, Math.max(CASCADE_TREE_MIN_WIDTH, width)));
}

export function createCascadeDataState(): CascadeDataState {
  return { selected: null, filtersByEntity: new Map(), collapsed: new Set(), treeWidth: CASCADE_TREE_DEFAULT_WIDTH, records: new Map() };
}

// The collection the cascade followed to reach a path, as the records loader names it.
function cascadeRelationOf(path: Pick<CascadePathNode, "parentEntity" | "relation">): CascadeRelation {
  return { parentEntity: path.parentEntity, relation: path.relation };
}

// Groups the cascade tree by relation path: siblings with the same relation and entity share one node.
// A record of an entity already on the path is a same-entity relation (e.g. Sellers → Members → Sellers). It is not a row of
// its own: its new keys join the nearest path of that entity, and the Records grid shows it as a tree by its self-reference.
export function buildCascadePaths(tree: ResultGridDeleteNode[]): CascadePathNode[] {
  return groupCascadeNodes(tree, "", new Map<string, CascadePathNode>(), null, "");
}

function groupCascadeNodes(
  nodes: ResultGridDeleteNode[],
  parentKey: string,
  ancestors: Map<string, CascadePathNode>,
  parentEntity: string | null,
  parentBreadcrumb: string,
): CascadePathNode[] {
  const level: ResultGridDeleteNode[] = [];
  // A same-entity node contributes its new key to its owner; its children move up to this level.
  const takeLevel = (node: ResultGridDeleteNode) => {
    const owner = ancestors.get(node.entityName);
    if (!owner) {
      level.push(node);
      return;
    }
    if (node.status === "new") owner.keys.push(node.key);
    node.children.forEach(takeLevel);
  };
  nodes.forEach(takeLevel);

  const groups = new Map<string, ResultGridDeleteNode[]>();
  for (const node of level) {
    const groupKey = `${node.relation ?? ""}\u0001${node.entityName}`;
    const members = groups.get(groupKey);
    if (members) members.push(node);
    else groups.set(groupKey, [node]);
  }
  return [...groups.values()].map((members) => {
    const { entityName, relation } = members[0];
    const key = `${parentKey}\u0002${relation ?? ""}\u0001${entityName}`;
    const label = cascadeNodeLabel({ entityName, relation: relation ?? null });
    const breadcrumb = parentBreadcrumb ? `${parentBreadcrumb} › ${label}` : label;
    const path: CascadePathNode = {
      key,
      entityName,
      relation: relation ?? null,
      parentEntity,
      breadcrumb,
      keys: members.filter((member) => member.status === "new").map((member) => member.key),
      children: [],
    };
    const childAncestors = new Map(ancestors);
    childAncestors.set(entityName, path);
    path.children = groupCascadeNodes(members.flatMap((member) => member.children), key, childAncestors, entityName, breadcrumb);
    return path;
  });
}

// The label is `Relation › Entity`. A relation named like its entity shows the relation alone.
export function cascadeNodeLabel(path: Pick<CascadePathNode, "entityName" | "relation">): string {
  if (!path.relation) return path.entityName;
  return path.relation === path.entityName ? path.relation : `${path.relation} › ${path.entityName}`;
}

// Each record is new on exactly one path, so the paths of one entity together hold all of its records and share one total.
function pathsByEntity(paths: CascadePathNode[]): Map<string, CascadePathNode[]> {
  const groups = new Map<string, CascadePathNode[]>();
  const visit = (nodes: CascadePathNode[]) => nodes.forEach((path) => {
    const group = groups.get(path.entityName) ?? [];
    group.push(path);
    groups.set(path.entityName, group);
    visit(path.children);
  });
  visit(paths);
  return groups;
}

// The records of an entity, across every path that reaches it. Each record appears once, so the count is the entity total.
function recordKeysOf(group: CascadePathNode[]): CascadeKey[] {
  const seen = new Map<string, CascadeKey>();
  for (const path of group) for (const key of path.keys) seen.set(keyIdentity(key), key);
  return [...seen.values()];
}

// Names the other paths that show the same entity's records, so the user can find the rest of the group.
function groupTooltip(path: CascadePathNode, group: CascadePathNode[]): string {
  const others = group.filter((other) => other !== path).map((other) => other.breadcrumb);
  return others.length > 0 ? `Same records also under: ${others.join(", ")}` : "";
}

// The Data view: a Relation Tree on the left, a splitter, and the records of the selected path on the right. The records are loaded page by page.
export function buildCascadeData(paths: CascadePathNode[], state: CascadeDataState, loadRecords: CascadeRecordsLoader, hierarchy: CascadeHierarchy = new Map()): HTMLElement {
  let visiblePaths = paths;
  let visibleHierarchy = hierarchy;
  const view = el("div", "query-oquery-inline-delete-data");
  const tree = el("div", "query-oquery-inline-delete-tree");
  tree.setAttribute("role", "tree");
  tree.setAttribute("aria-label", "Relation tree");
  tree.style.width = `${state.treeWidth}px`;
  const records = el("div", "query-oquery-inline-delete-records");
  // Rebuilt with every render, so the groups follow the filtered tree.
  let groups = pathsByEntity(visiblePaths);
  const renderTree = () => {
    groups = pathsByEntity(visiblePaths);
    const rows: HTMLElement[] = [];
    const leafCache = new Map<CascadePathNode, boolean>();
    const hasVisibleLeaf = (path: CascadePathNode): boolean => {
      const cached = leafCache.get(path);
      if (cached !== undefined) return cached;
      const visible = path.children.length === 0
        || (!state.collapsed.has(path.key) && path.children.some(hasVisibleLeaf));
      leafCache.set(path, visible);
      return visible;
    };
    // `trail` says, for each ancestor level, whether its vertical connector continues through this subtree.
    const visit = (nodes: CascadePathNode[], depth: number, trail: boolean[]) => {
      const leafAfter = new Array<boolean>(nodes.length);
      let hasLeafAfter = false;
      for (let index = nodes.length - 1; index >= 0; index -= 1) {
        leafAfter[index] = hasLeafAfter;
        if (hasVisibleLeaf(nodes[index]!)) hasLeafAfter = true;
      }
      nodes.forEach((path, index) => {
        const expanded = !state.collapsed.has(path.key);
        const continues = leafAfter[index]!;
        const hasLeafInBranch = hasVisibleLeaf(path) || leafAfter[index]!;
        rows.push(treeRow(path, depth, trail, continues, hasLeafInBranch));
        if (expanded) {
          const nextTrail = [...trail];
          if (depth > 0) nextTrail[depth - 1] = continues;
          visit(path.children, depth + 1, nextTrail);
        }
      });
    };
    visit(visiblePaths, 0, []);
    tree.replaceChildren(...rows);
  };

  const treeRow = (path: CascadePathNode, depth: number, trail: boolean[], continues: boolean, hasLeafInBranch: boolean): HTMLElement => {
    const row = el("div", "query-oquery-inline-delete-node-row");
    const hasChildren = path.children.length > 0;
    row.classList.toggle("has-children", hasChildren);
    row.classList.toggle("has-visible-leaf", hasLeafInBranch);
    row.dataset.entityName = path.entityName;
    // Hovering a path highlights every path that shows the same entity's records.
    row.addEventListener("mouseenter", () => setGroupHighlight(path, true));
    row.addEventListener("mouseleave", () => setGroupHighlight(path, false));
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-level", String(depth + 1));
    row.setAttribute("aria-selected", String(path.key === state.selected));
    const expanded = !state.collapsed.has(path.key);
    for (let level = 0; level < depth; level += 1) {
      const isElbow = level === depth - 1;
      const guide = el("span", `query-oquery-inline-delete-guide${isElbow ? " is-elbow" : trail[level] ? " is-line" : ""}${isElbow && continues ? " continues" : ""}`);
      guide.setAttribute("aria-hidden", "true");
      row.append(guide);
    }
    const twisty = el("button", "query-oquery-inline-delete-twisty", hasChildren ? (expanded ? "▾" : "▸") : "");
    twisty.type = "button";
    twisty.disabled = !hasChildren;
    twisty.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} ${path.entityName}`);
    twisty.addEventListener("click", (event) => {
      event.stopPropagation();
      if (state.collapsed.has(path.key)) state.collapsed.delete(path.key);
      else state.collapsed.add(path.key);
      renderTree();
    });
    const labelText = cascadeNodeLabel(path);
    const label = el("button", "query-oquery-inline-delete-node");
    label.type = "button";
    label.title = labelText;
    label.textContent = labelText;
    row.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".query-oquery-inline-delete-twisty")) return;
      select(path.key);
    });
    const activeFilterCount = Object.values(state.filtersByEntity.get(path.entityName) ?? {})
      .filter((text) => text.trim() !== "").length;
    const filterIndicator = activeFilterCount > 0
      ? el("span", "query-oquery-inline-delete-filter-indicator", `${activeFilterCount} ${activeFilterCount === 1 ? "filter" : "filters"}`)
      : null;
    if (filterIndicator) {
      filterIndicator.setAttribute("role", "img");
      filterIndicator.setAttribute("aria-label", `${activeFilterCount} active ${activeFilterCount === 1 ? "filter" : "filters"}`);
      filterIndicator.title = `${activeFilterCount} active ${activeFilterCount === 1 ? "filter" : "filters"}`;
    }
    const group = groups.get(path.entityName) ?? [path];
    const count = el("span", "query-oquery-inline-delete-node-count", String(recordKeysOf(group).length));
    const tooltip = groupTooltip(path, group);
    if (tooltip) {
      row.title = tooltip;
      count.title = tooltip;
    }
    row.append(twisty, label);
    if (filterIndicator) row.append(filterIndicator);
    row.append(count);
    return row;
  };

  // Highlights every row of the same entity, so the user sees the whole group that shares these records.
  const setGroupHighlight = (path: CascadePathNode, on: boolean) => {
    for (const row of tree.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row")) {
      if (row.dataset.entityName === path.entityName) row.classList.toggle("is-linked", on);
    }
  };

  const select = (key: string) => {
    state.selected = key;
    renderTree();
    renderRecords();
  };

  // Redraws the records of the selected path, keeping the focused filter input. Each draw is one page of the grid's view.
  const drawRecords = (target: CascadePathNode, grid: RecordsGridState) => {
    const focused = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    const focusKey = focused?.dataset.focusKey;
    const caret = focused?.selectionStart ?? null;
    const actions = {
      onChange: () => changeView(target, grid),
      onToggle: () => drawRecords(target, grid),
      hierarchy: visibleHierarchy.get(target.entityName),
      lookupColumns: loadRecords.lookupColumnsFor?.(target.entityName, cascadeRelationOf(target)),
    };
    records.replaceChildren(recordsGrid(target.entityName, grid, actions, target.key));
    if (focusKey) restoreFocus(records, focusKey, caret);
  };

  const changeView = (target: CascadePathNode, grid: RecordsGridState) => {
    const filters = { ...grid.view.filters };
    const previous = state.filtersByEntity.get(target.entityName) ?? {};
    const filtersChanged = JSON.stringify(previous) !== JSON.stringify(filters);
    state.filtersByEntity.set(target.entityName, filters);
    if (filtersChanged && loadRecords.filterTree) {
      const filteredTree = loadRecords.filterTree(state.filtersByEntity);
      visiblePaths = buildCascadePaths(filteredTree);
      visibleHierarchy = cascadeHierarchyOf(filteredTree);
      renderTree();
    }
    renderRecords();
  };

  const renderRecords = () => {
    const target = findPath(visiblePaths, state.selected) ?? visiblePaths[0];
    if (!target) {
      records.replaceChildren(el("p", "query-oquery-inline-delete-empty", "No records."));
      return;
    }
    const grid = recordsStateOf(state, target.key);
    const filters = state.filtersByEntity.get(target.entityName);
    if (filters) grid.view.filters = { ...filters };
    else state.filtersByEntity.set(target.entityName, { ...grid.view.filters });
    // Every path that shows this entity loads the same full record set, so a repeated path never shows 0 when clicked.
    const keys = recordKeysOf(groups.get(target.entityName) ?? [target]);
    const request = {};
    grid.request = request;
    grid.error = "";
    if (keys.length === 0 && !loadRecords.filterTree) {
      grid.last = null;
      grid.loading = false;
      drawRecords(target, grid);
      return;
    }
    grid.loading = true;
    drawRecords(target, grid);
    loadRecords(target.entityName, keys, grid.view, cascadeRelationOf(target)).then(
      (result) => {
        if (grid.request !== request) return;
        grid.last = result;
        grid.view.columnTypes = columnTypesOf(result);
        grid.loading = false;
        drawRecords(target, grid);
      },
      (error: unknown) => {
        if (grid.request !== request) return;
        grid.loading = false;
        grid.error = error instanceof Error ? error.message : "Unable to load the records.";
        drawRecords(target, grid);
      },
    );
  };

  renderTree();
  renderRecords();
  view.append(tree, treeSplitter(tree, state), records);
  return view;
}

// Drags the tree's right edge. The width is kept in the state, so a rebuild of the zone keeps it.
function treeSplitter(tree: HTMLElement, state: CascadeDataState): HTMLElement {
  const splitter = el("div", "query-oquery-inline-delete-tree-splitter");
  splitter.setAttribute("role", "separator");
  splitter.setAttribute("aria-orientation", "vertical");
  splitter.setAttribute("aria-label", "Resize relation tree");
  splitter.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = state.treeWidth;
    splitter.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent) => {
      state.treeWidth = clampCascadeTreeWidth(startWidth + moved.clientX - startX);
      tree.style.width = `${state.treeWidth}px`;
    };
    const stop = () => {
      splitter.removeEventListener("pointermove", move);
      splitter.removeEventListener("pointerup", stop);
      splitter.removeEventListener("pointercancel", stop);
    };
    splitter.addEventListener("pointermove", move);
    splitter.addEventListener("pointerup", stop);
    splitter.addEventListener("pointercancel", stop);
  });
  return splitter;
}

function findPath(nodes: CascadePathNode[], key: string | null): CascadePathNode | undefined {
  for (const node of nodes) {
    if (node.key === key) return node;
    const found = findPath(node.children, key);
    if (found) return found;
  }
  return undefined;
}

function recordsStateOf(state: CascadeDataState, key: string): RecordsGridState {
  let grid = state.records.get(key);
  if (!grid) {
    grid = createRecordsGridState();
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
