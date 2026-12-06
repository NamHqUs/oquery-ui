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
  keys: CascadeKey[];
  children: CascadePathNode[];
};

export type CascadeDataState = {
  selected: string | null;
  // Tree nodes the user collapsed. Every node starts expanded.
  collapsed: Set<string>;
  records: Map<string, RecordsGridState>;
};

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
      keys: members.filter((member) => member.status === "new").map((member) => member.key),
      children: groupCascadeNodes(children, key),
    };
  });
}

// The Data view: a Relation Tree on the left, the records of the selected path on the right. The records are loaded page by page.
export function buildCascadeData(paths: CascadePathNode[], state: CascadeDataState, loadRecords: CascadeRecordsLoader): HTMLElement {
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
    const count = el("span", path.keys.length > 0 ? "query-oquery-inline-delete-node-count" : "query-oquery-inline-delete-node-count is-zero", String(path.keys.length));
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
    const title = target.relation ? `${target.relation} › ${target.entityName}` : target.entityName;
    records.replaceChildren(recordsGrid(title, target.keys.length, grid, renderRecords, target.key));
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
