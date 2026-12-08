import type { CompareMode, InlineCellChange, InlineRowSelection } from "./grid-types";
import type { GroupedBuilder } from "./grouped-builder";
import type { AddRecordValues } from "./grid-add-record";
import type { QueryStatementJson } from "../../../services/dynamic-query-service";

export type ActiveCell = { row: number; column: string };

// Commands the table offers for its active cell. A missing command is disabled. The table sets `cellActions` on each build, and the
// toolbar's overflow menu reads it when it opens.
export type CellActions = { filter?: () => void; lookup?: () => void };

// A rectangle from `anchor` to `focus` (drag or Shift+click; no focus means no rectangle), plus single cells picked with Ctrl+click.
export type CellSelection = { result: object; anchor: ActiveCell; focus: ActiveCell | undefined; picked: ActiveCell[] };

// Everything the user did to one context's grid that must survive a rebuild. One object per context, so forgetting a
// context is a single operation instead of clearing many maps.
export class GridUiState {
  readonly changes = new Map<string, InlineCellChange>();
  readonly selection = new Map<number, InlineRowSelection>();
  changedOnly = false;
  // The compare panel under the root grid is open in this mode. Needs at least two selected rows; the grid closes it otherwise.
  compare: CompareMode | undefined;
  // The Add new... panel is open under the root grid. Only one Detail Section is open at a time, so it closes Compare and Explore Relations.
  adding = false;
  // The Add new... draft: the text of each input by field name. It lives while the panel is open and is cleared on close or after an insert.
  readonly addValues: AddRecordValues = {};
  // The text a lookup field shows for its picked key, `<key> - <cell value>`. The key itself stays in addValues.
  readonly addLabels: Record<string, string> = {};
  // The column whose filter input takes focus, with its text selected, the next time the grid shows its filter row. Cleared once used.
  focusFilter?: string;
  // The filter row is shown by default; the user can hide it. Applied filters still apply while it is hidden.
  filtersVisible = true;
  // Widths the user dragged, which outlive a cleared result.
  readonly resizedWidths = new Map<string, number>();
  // Widths measured from the first page shown, kept so paging does not make columns jump.
  readonly automaticWidths = new Map<string, { value: string }>();
  scroll: { left: number; top: number } | undefined;
  activeCell: ActiveCell | undefined;
  cellActions?: () => CellActions;
  // Cells the user selected in one result. Tied to that result object, so a reload or page drops it.
  cellSelection: CellSelection | undefined;
  // Set when an edit commit moved the active cell, so the rebuilt grid focuses it.
  focusActiveCell = false;
  // Grouping applied from the master headers. groupedBase is the statement grouping starts from; groupedOutput is the JSON of the
  // statement it posted, which is how a fresh run of the context (a different statement) is detected.
  groupedBuilder: GroupedBuilder | null = null;
  groupedBase: QueryStatementJson | null = null;
  groupedOutput: string | null = null;
  // The grid's column order while grouped, in the names the grouped statement shows. It keeps columns a collapse hides, so they come back in place.
  groupedOrder: string[] | null = null;

  // Closes the Add new... panel and discards its draft.
  closeAdd(): void {
    this.adding = false;
    this.clearAddValues();
  }

  clearAddValues(): void {
    for (const key of Object.keys(this.addValues)) delete this.addValues[key];
    for (const key of Object.keys(this.addLabels)) delete this.addLabels[key];
  }
}

// Grouping belongs to the statement it was applied to. When the context's statement is not the one grouping posted, the context ran again and grouping is dropped.
export function syncGroupedState(contextName: string, current: QueryStatementJson | null | undefined): void {
  const state = states.get(contextName);
  if (!state?.groupedOutput || !current || JSON.stringify(current) === state.groupedOutput) return;
  state.groupedBuilder = null;
  state.groupedBase = null;
  state.groupedOutput = null;
  state.groupedOrder = null;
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
  state.filtersVisible = true;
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
