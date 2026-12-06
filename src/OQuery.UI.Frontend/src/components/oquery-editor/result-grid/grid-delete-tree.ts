import type { ResultGridDeleteNode } from "../../../services/result-grid-service";
import { columnTypesOf } from "./grid-statement";
import { el } from "./grid-dom";
import { createRecordsGridState, recordsGrid, type CascadeKey, type CascadeRecordsLoader, type RecordsGridState } from "./grid-delete-records";

// One entity reached through one relation path, as the Relation Tree shows it. `keys` are the primary keys of the records this
// path deletes; occurrences already deleted on another path (repeated, cycle) are not counted again.
export type CascadePathNode = {
  key: string;
  entityName: string;
  relation: string | null;
  // A loop node is a stop node: it is reached again on its own path and has no children of its own.
  loop: boolean;
  loopCount: number;
  keys: CascadeKey[];
  children: CascadePathNode[];
};

export type CascadeDataState = {
  selected: string | null;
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
  return { selected: null, collapsed: new Set(), treeWidth: CASCADE_TREE_DEFAULT_WIDTH, records: new Map() };
}

// Groups the cascade tree by relation path: siblings with the same relation and entity share one node.
export function buildCascadePaths(tree: ResultGridDeleteNode[]): CascadePathNode[] {
  return groupCascadeNodes(tree, "", new Set<string>());
}

function groupCascadeNodes(nodes: ResultGridDeleteNode[], parentKey: string, ancestorEntities: Set<string>): CascadePathNode[] {
  // A loop node is either the server's back-edge or a relation returning to an entity already on this path.
  // Its relations are the parent's relations, so they join the parent's level instead of hanging below the loop.
  const loopNodes = new Set<ResultGridDeleteNode>();
  const loopDepths = new Map<ResultGridDeleteNode, number>();
  const level = nodes.flatMap((node) => {
    const isLoop = node.status === "cycle" || ancestorEntities.has(node.entityName);
    if (!isLoop) return [node];
    const stopNode = { ...node, children: [] };
    loopNodes.add(stopNode);
    loopDepths.set(stopNode, sameEntityDepth(node, node.entityName));
    return [stopNode, ...node.children];
  });
  const groups = new Map<string, ResultGridDeleteNode[]>();
  for (const node of level) {
    const groupKey = `${loopNodes.has(node) || node.status === "cycle" ? "loop" : "path"}\u0000${node.relation ?? ""}\u0001${node.entityName}`;
    const members = groups.get(groupKey);
    if (members) members.push(node);
    else groups.set(groupKey, [node]);
  }
  return [...groups.values()].map((members) => {
    const { entityName, relation, status } = members[0];
    const loop = members.some((member) => loopNodes.has(member) || member.status === "cycle");
    const key = `${parentKey}\u0002${loop ? "loop" : "path"}\u0000${relation ?? ""}\u0001${entityName}`;
    const children: ResultGridDeleteNode[] = [];
    for (const member of members) if (!loopNodes.has(member) && member.status !== "cycle") children.push(...member.children);
    const childAncestors = new Set(ancestorEntities);
    childAncestors.add(entityName);
    return {
      key,
      entityName,
      relation: relation ?? null,
      loop,
      loopCount: loop ? Math.max(...members.map((member) => loopDepths.get(member) ?? sameEntityDepth(member, entityName))) : 0,
      keys: members.filter((member) => member.status === "new").map((member) => member.key),
      children: loop ? [] : groupCascadeNodes(children, key, childAncestors),
    };
  });
}

// Counts successful same-entity expansions, excluding the final empty lookup that ends the walk.
function sameEntityDepth(node: ResultGridDeleteNode, entityName: string): number {
  const childDepth = node.children
    .filter((child) => child.entityName === entityName)
    .map((child) => sameEntityDepth(child, entityName));
  return 1 + (childDepth.length ? Math.max(...childDepth) : 0);
}

// The label is `Relation › Entity`. A relation named like its entity shows the relation alone, and a loop shows `Relation (LOOP)`.
function loopSuffix(count: number): string {
  return ` (LOOP ${count} ${count === 1 ? "time" : "times"})`;
}

export function cascadeNodeLabel(path: Pick<CascadePathNode, "entityName" | "relation" | "loop" | "loopCount">): string {
  if (path.loop) return `${path.relation ?? path.entityName}${loopSuffix(path.loopCount)}`;
  if (!path.relation) return path.entityName;
  return path.relation === path.entityName ? path.relation : `${path.relation} › ${path.entityName}`;
}

// The Data view: a Relation Tree on the left, a splitter, and the records of the selected path on the right. The records are loaded page by page.
export function buildCascadeData(paths: CascadePathNode[], state: CascadeDataState, loadRecords: CascadeRecordsLoader): HTMLElement {
  const view = el("div", "query-oquery-inline-delete-data");
  const tree = el("div", "query-oquery-inline-delete-tree");
  tree.setAttribute("role", "tree");
  tree.setAttribute("aria-label", "Relation tree");
  tree.style.width = `${state.treeWidth}px`;
  const records = el("div", "query-oquery-inline-delete-records");
  const entityCounts = new Map<string, number>();
  const collectEntityCounts = (nodes: CascadePathNode[]) => {
    for (const path of nodes) {
      entityCounts.set(path.entityName, (entityCounts.get(path.entityName) ?? 0) + path.keys.length);
      collectEntityCounts(path.children);
    }
  };
  collectEntityCounts(paths);

  const renderTree = () => {
    const rows: HTMLElement[] = [];
    // `trail` says, for each ancestor level, whether that ancestor has a later sibling; it decides the connector lines.
    const visit = (nodes: CascadePathNode[], depth: number, trail: boolean[]) => {
      nodes.forEach((path, index) => {
        const hasNext = index < nodes.length - 1;
        rows.push(treeRow(path, depth, trail, hasNext));
        if (!state.collapsed.has(path.key)) visit(path.children, depth + 1, [...trail, hasNext]);
      });
    };
    visit(paths, 0, []);
    tree.replaceChildren(...rows);
  };

  const treeRow = (path: CascadePathNode, depth: number, trail: boolean[], hasNext: boolean): HTMLElement => {
    const row = el("div", "query-oquery-inline-delete-node-row");
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-level", String(depth + 1));
    row.setAttribute("aria-selected", String(path.key === state.selected));
    const expanded = !state.collapsed.has(path.key);
    for (let level = 0; level < depth; level += 1) {
      const isElbow = level === depth - 1;
      const guide = el("span", `query-oquery-inline-delete-guide${isElbow ? " is-elbow" : trail[level] ? " is-line" : ""}${isElbow && hasNext ? " has-next" : ""}`);
      guide.setAttribute("aria-hidden", "true");
      row.append(guide);
    }
    const twisty = el("button", "query-oquery-inline-delete-twisty", path.children.length > 0 ? (expanded ? "▾" : "▸") : "");
    twisty.type = "button";
    twisty.disabled = path.children.length === 0;
    twisty.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} ${path.entityName}`);
    twisty.addEventListener("click", (event) => {
      event.stopPropagation();
      if (state.collapsed.has(path.key)) state.collapsed.delete(path.key);
      else state.collapsed.add(path.key);
      renderTree();
    });
    const labelText = cascadeNodeLabel(path);
    const label = el("button", path.loop ? "query-oquery-inline-delete-node is-loop" : "query-oquery-inline-delete-node");
    label.type = "button";
    label.title = labelText;
    if (path.loop) {
      const suffix = loopSuffix(path.loopCount);
      const base = labelText.slice(0, -suffix.length);
      label.append(document.createTextNode(base), el("span", "query-oquery-inline-delete-loop-mark", suffix));
    } else {
      label.textContent = labelText;
    }
    row.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".query-oquery-inline-delete-twisty")) return;
      select(path.key);
    });
    const entityCount = entityCounts.get(path.entityName) ?? 0;
    const count = el("span", entityCount > 0 ? "query-oquery-inline-delete-node-count" : "query-oquery-inline-delete-node-count is-zero", String(entityCount));
    row.append(twisty, label, count);
    return row;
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
    records.replaceChildren(recordsGrid(target.entityName, grid, renderRecords, target.key));
    if (focusKey) restoreFocus(records, focusKey, caret);
  };

  const renderRecords = () => {
    const target = findPath(paths, state.selected) ?? paths[0];
    if (!target) {
      records.replaceChildren(el("p", "query-oquery-inline-delete-empty", "No records."));
      return;
    }
    const grid = recordsStateOf(state, target.key);
    // A path with no new records has nothing to load; the other paths load the view the user asked for.
    const request = {};
    grid.request = request;
    grid.error = "";
    if (target.keys.length === 0) {
      grid.last = null;
      grid.loading = false;
      drawRecords(target, grid);
      return;
    }
    grid.loading = true;
    drawRecords(target, grid);
    loadRecords(target.entityName, target.keys, grid.view).then(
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
