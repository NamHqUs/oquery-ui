import type { InlineCellChange, InlineRowSelection } from "./grid-types";

export type ActiveCell = { row: number; column: string };

// Everything the user did to one context's grid that must survive a rebuild. One object per context, so forgetting a
// context is a single operation instead of clearing many maps.
export class GridUiState {
  readonly changes = new Map<string, InlineCellChange>();
  readonly selection = new Map<number, InlineRowSelection>();
  changedOnly = false;
  // Undefined until the user toggles the filter row; until then it is shown only when filters are applied.
  filtersVisible: boolean | undefined;
  // Widths the user dragged, which outlive a cleared result.
  readonly resizedWidths = new Map<string, number>();
  // Widths measured from the first page shown, kept so paging does not make columns jump.
  readonly automaticWidths = new Map<string, { header: string; value: string }>();
  scroll: { left: number; top: number } | undefined;
  activeCell: ActiveCell | undefined;
  // Cells a drag selected: a rectangle between two cells of one result. Tied to that result object, so a reload or page drops it.
  cellSelection: { result: object; anchor: ActiveCell; focus: ActiveCell } | undefined;
  // Set when an edit commit moved the active cell, so the rebuilt grid focuses it.
  focusActiveCell = false;
}

const states = new Map<string, GridUiState>();

export function gridState(contextName: string): GridUiState {
  let state = states.get(contextName);
  if (!state) {
    state = new GridUiState();
    states.set(contextName, state);
  }
  return state;
}

export function changeKey(rowIndex: number, column: string): string {
  return `${rowIndex}\u0000${column}`;
}

export function clearInlineChanges(contextName: string): void {
  const state = states.get(contextName);
  if (!state) return;
  state.changes.clear();
  state.selection.clear();
  state.changedOnly = false;
}

export function hasInlineChanges(contextName: string): boolean {
  return (states.get(contextName)?.changes.size ?? 0) > 0;
}

// Called when a context's result is cleared: view state that belongs to the result goes, dragged widths stay.
export function forgetInlineScroll(contextName: string): void {
  const state = states.get(contextName);
  if (!state) return;
  state.scroll = undefined;
  state.filtersVisible = undefined;
  state.automaticWidths.clear();
  state.activeCell = undefined;
  state.focusActiveCell = false;
}

export function restoreInlineScroll(contextName: string, node: HTMLElement): void {
  const saved = states.get(contextName)?.scroll;
  const body = node.querySelector<HTMLElement>(".query-oquery-inline-body");
  if (!saved || !body) return;
  const apply = () => {
    body.scrollLeft = saved.left;
    body.scrollTop = saved.top;
  };
  apply();
  if (body.isConnected && body.clientWidth > 0) return;
  // Monaco inserts the zone later, and inserting a node resets its scroll. The position is applied again
  // once the grid has a real size, which happens only after it is attached.
  const observer = new ResizeObserver(() => {
    if (!body.isConnected || body.clientWidth === 0) return;
    apply();
    observer.disconnect();
  });
  observer.observe(body);
}
