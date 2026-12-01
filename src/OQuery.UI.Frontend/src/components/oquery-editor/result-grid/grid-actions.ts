import { button, el } from "./grid-dom";
import type { GridUiState } from "./grid-state";
import type { InlineGridOptions } from "./grid-types";

// One bar for everything pending on the page: unsaved edits on the left, the row selection on the right.
export function buildActionBar(options: InlineGridOptions, state: GridUiState): HTMLElement | null {
  const changes = state.changes;
  const selection = state.selection;
  const hasEdits = changes.size > 0;
  const hasSelection = selection.size > 0 && !!options.onDeleteRows;
  if (!hasEdits && !hasSelection) return null;
  const rebuild = () => options.onModeChange("data");
  const bar = el("div", "query-oquery-inline-actions");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", `${options.contextName} pending actions`);

  if (hasEdits) {
    const group = el("div", "query-oquery-inline-actions-group is-edits");
    group.append(el("span", "query-oquery-inline-actions-dot"));
    group.append(el("span", "query-oquery-inline-actions-summary", `${changes.size} unsaved change${changes.size === 1 ? "" : "s"}`));
    const changedOnly = button({
      className: "query-oquery-inline-action is-toggle",
      label: "Changed",
      text: "Changed only",
      title: "Show only changed rows",
      pressed: state.changedOnly,
      onClick: () => {
        state.changedOnly = !state.changedOnly;
        rebuild();
      },
    });
    const discard = button({
      className: "query-oquery-inline-action",
      label: "Discard",
      text: "Discard",
      onClick: () => {
        changes.clear();
        state.changedOnly = false;
        options.onDiscardChanges?.();
        rebuild();
      },
    });
    const save = el("button", "query-oquery-inline-action is-primary", "Save changes");
    save.type = "button";
    save.disabled = !options.onSaveChanges;
    save.title = options.onSaveChanges ? "Save changed cells" : "Saving is not available";
    save.addEventListener("click", async () => {
      if (!options.onSaveChanges) return;
      save.disabled = true;
      save.textContent = "Saving…";
      try {
        await options.onSaveChanges([...changes.values()]);
      } finally {
        save.disabled = false;
        save.textContent = "Save changes";
      }
    });
    group.append(changedOnly, el("span", "query-oquery-inline-spacer"), discard, save);
    bar.append(group);
  }

  if (hasSelection) {
    const group = el("div", "query-oquery-inline-actions-group is-selection");
    group.append(el("span", "query-oquery-inline-actions-summary", `${selection.size} row${selection.size === 1 ? "" : "s"} selected`));
    const clear = button({
      className: "query-oquery-inline-action",
      label: "Clear selection",
      text: "Clear",
      onClick: () => {
        selection.clear();
        rebuild();
      },
    });
    const remove = el("button", "query-oquery-inline-action is-danger", "Delete selected");
    remove.type = "button";
    remove.addEventListener("click", () => options.onDeleteRows?.([...selection.values()]));
    group.append(el("span", "query-oquery-inline-spacer"), clear, remove);
    bar.append(group);
  }
  return bar;
}
