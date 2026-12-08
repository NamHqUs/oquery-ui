import { el, type IconName } from "./grid-dom";
import { GridPopover, menuItem } from "./grid-popover";
import type { GridUiState } from "./grid-state";
import type { InlineGridOptions } from "./grid-types";

export type SelectionAction = { label: string; icon?: IconName; danger?: boolean; disabled?: boolean; run: () => void };

const MENU_KEY = "selection";
// Long enough to move from the checkbox column into the menu without the menu closing on the way.
const HOVER_CLOSE_DELAY_MS = 200;

// The actions for the ticked rows. Compare needs two rows and only full grids offer it. Delete and Delete Cascade are full-grid actions too.
// The toolbar overflow menu and the checkbox hover menu both list these, so they stay the same.
export function selectionActionsOf(options: InlineGridOptions, state: GridUiState, locked: boolean): SelectionAction[] {
  if (state.selection.size === 0) return [];
  const full = options.variant !== "compact";
  const rows = () => [...state.selection.values()];
  const actions: SelectionAction[] = [];
  if (full && state.selection.size > 1) {
    const comparing = state.compare !== undefined;
    actions.push({
      label: "Compare",
      icon: "compare",
      run: () => {
        state.compare = comparing ? undefined : "differences";
        // One Detail Section is open at a time: opening Compare closes Explore Relations and Add new.
        if (!comparing) {
          state.closeAdd();
          options.onCloseRelations?.();
        }
        options.onModeChange("data");
      },
    });
  }
  if (options.onDeleteRows) {
    actions.push({
      label: "Explore Relations",
      icon: "explore-data",
      run: () => {
        // One Detail Section is open at a time: Explore Relations replaces the comparison and the add form.
        state.compare = undefined;
        state.closeAdd();
        options.onDeleteRows?.(rows());
      },
    });
  }
  if (full && options.onDeleteSelectedRows) {
    actions.push(
      { label: "Delete", icon: "trash", danger: true, run: () => options.onDeleteSelectedRows?.(rows(), false) },
      { label: "Delete Cascade", icon: "trash", danger: true, run: () => options.onDeleteSelectedRows?.(rows(), true) },
    );
  }
  return actions.map((action) => ({ ...action, run: locked ? () => undefined : action.run }));
}

// The overflow menu always lists these five actions, and disables the ones the current context cannot run.
export function overflowSelectionActions(options: InlineGridOptions, state: GridUiState, locked: boolean): SelectionAction[] {
  const selected = state.selection.size > 0;
  const rows = () => [...state.selection.values()];
  const comparing = state.compare !== undefined;
  return [
    {
      label: "Compare",
      icon: "compare",
      disabled: locked || options.variant === "compact" || state.selection.size < 2,
      run: () => {
        state.compare = comparing ? undefined : "differences";
        // One Detail Section is open at a time: opening Compare closes Explore Relations and Add new.
        if (!comparing) {
          state.closeAdd();
          options.onCloseRelations?.();
        }
        options.onModeChange("data");
      },
    },
    {
      label: "Explore Relations...",
      icon: "explore-data",
      disabled: locked || !selected || !options.onDeleteRows,
      run: () => {
        state.compare = undefined;
        state.closeAdd();
        options.onDeleteRows?.(rows());
      },
    },
    {
      label: "Add new...",
      icon: "plus",
      disabled: locked || !options.addRecord,
      run: () => {
        // Add new... takes the Detail Section, so it closes Compare and Explore Relations.
        state.compare = undefined;
        state.adding = true;
        options.onCloseRelations?.();
        options.onModeChange("data");
      },
    },
    { label: "Delete Cascade", icon: "trash", danger: true, disabled: locked || !selected || !options.onDeleteSelectedRows, run: () => options.onDeleteSelectedRows?.(rows(), true) },
    { label: "Delete Selected Rows", icon: "trash", danger: true, disabled: locked || !selected || !options.onDeleteSelectedRows, run: () => options.onDeleteSelectedRows?.(rows(), false) },
  ];
}

// Each row closes its menu before it runs, the same as the other grid menus.
export function selectionMenuRows(popover: GridPopover, actions: SelectionAction[], locked: boolean): HTMLElement[] {
  return actions.map(({ label, icon, danger, disabled, run }) => menuItem(popover, label, run, { icon, danger, disabled: locked || disabled }));
}

// Opens a checkbox menu while the pointer is over one of the checkbox columns, and closes it once the pointer has left both the column
// and the menu. `actionsOf` supplies the rows; an empty list opens nothing. The menu opens to the left of the column, so it does not
// cover the checkboxes below. It does not take focus, so the pointer stays in control of the grid.
export function bindSelectionHover(columns: HTMLElement[], actionsOf: () => SelectionAction[], popover: GridPopover, locked: boolean): void {
  // The menu opens to the right of the hovered checkbox cell (see GridPopover.open), so it never covers the checkboxes below.
  let closeTimer: number | undefined;
  const keepOpen = () => {
    window.clearTimeout(closeTimer);
    closeTimer = undefined;
  };
  const scheduleClose = () => {
    keepOpen();
    closeTimer = window.setTimeout(() => {
      closeTimer = undefined;
      if (popover.node.dataset.menu === MENU_KEY) popover.close();
    }, HOVER_CLOSE_DELAY_MS);
  };
  for (const column of columns) {
    column.addEventListener("pointerenter", () => {
      keepOpen();
      // A menu that is already open, such as a filter or the overflow menu, keeps its place.
      if (locked || popover.isOpen) return;
      const actions = actionsOf();
      if (actions.length === 0) return;
      const menu = el("div", "query-oquery-inline-overflow-menu query-oquery-inline-selection-menu");
      menu.append(...selectionMenuRows(popover, actions, locked));
      popover.open(column, "Selected rows", [menu], column, undefined, { header: false, focus: false, menu: MENU_KEY, side: "right" });
    });
    column.addEventListener("pointerleave", scheduleClose);
  }
  popover.node.addEventListener("pointerenter", keepOpen);
  popover.node.addEventListener("pointerleave", scheduleClose);
}
