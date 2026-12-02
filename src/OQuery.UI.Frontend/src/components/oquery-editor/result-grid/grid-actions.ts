import { button, el } from "./grid-dom";
import type { GridUiState } from "./grid-state";
import type { InlineGridOptions } from "./grid-types";

// One bar for everything pending on the page: unsaved edits, the row selection, then attach, all aligned right.
export function buildActionBar(options: InlineGridOptions, state: GridUiState): HTMLElement | null {
  const changes = state.changes;
  const selection = state.selection;
  const hasEdits = changes.size > 0;
  const hasSelection = selection.size > 0 && !!options.onDeleteRows;
  const attach = options.attachSelection;
  const hasAttach = !!attach;
  if (!hasEdits && !hasSelection && !hasAttach) return null;
  const rebuild = () => options.onModeChange("data");
  const bar = el("div", "query-oquery-inline-actions");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", `${options.contextName} pending actions`);

  if (hasEdits) {
    const group = el("div", "query-oquery-inline-actions-group is-edits");
    group.append(el("span", "query-oquery-inline-actions-dot"));
    const changedOnly = button({
      className: "button",
      label: "Changed",
      text: "Changed only",
      title: "Show only changed rows",
      pressed: state.changedOnly,
      onClick: () => {
        state.changedOnly = !state.changedOnly;
        rebuild();
      },
    });
    const save = button({
      className: "button secondary",
      label: `Save (${changes.size})`,
      text: `Save (${changes.size})`,
      iconName: "save",
      title: options.onSaveChanges ? "Save changed cells" : "Saving is not available",
      disabled: !options.onSaveChanges,
    });
    save.addEventListener("click", async () => {
      if (!options.onSaveChanges) return;
      save.disabled = true;
      save.querySelector(".query-oquery-inline-button-text")!.textContent = "Saving…";
      try {
        await options.onSaveChanges([...changes.values()]);
      } finally {
        save.disabled = false;
        save.querySelector(".query-oquery-inline-button-text")!.textContent = `Save (${changes.size})`;
      }
    });
    group.append(changedOnly, save);
    bar.append(group);
  }

  if (hasSelection) {
    const group = el("div", "query-oquery-inline-actions-group is-selection");
    const remove = button({
      className: "button danger",
      label: `Delete (${selection.size})`,
      text: `Delete (${selection.size})`,
      iconName: "trash",
      onClick: () => options.onDeleteRows?.([...selection.values()]),
    });
    group.append(remove);
    bar.append(group);
  }

  if (hasAttach) {
    const group = el("div", "query-oquery-inline-actions-group is-attach");
    const apply = button({
      className: "button secondary",
      label: `Attach (${attach.count})`,
      text: `Attach (${attach.count})`,
      iconName: "attach",
      title: "Attach the checked columns to the root query and close the lookup",
      onClick: attach.onApply,
    });
    group.append(apply);
    bar.append(group);
  }
  return bar;
}
