import { button, el } from "./grid-dom";
import type { GridUiState } from "./grid-state";
import type { InlineGridOptions } from "./grid-types";

// Toolbar buttons for pending cell edits: show only changed rows, discard them, or save them.
export function buildEditButtons(options: InlineGridOptions, state: GridUiState, locked: boolean): HTMLButtonElement[] {
  const changes = state.changes;
  const rebuild = () => options.onModeChange("data");
  const changedOnly = button({
    className: "query-oquery-inline-tool",
    label: "Show changes only",
    text: "Show changes only",
    title: "Show only changed rows",
    pressed: state.changedOnly,
    disabled: locked,
    onClick: () => {
      state.changedOnly = !state.changedOnly;
      rebuild();
    },
  });
  const discard = button({
    className: "query-oquery-inline-tool",
    label: "Discard",
    text: "Discard",
    title: "Discard unsaved changes",
    iconName: "refresh",
    iconSize: 13,
    disabled: locked,
    onClick: () => {
      changes.clear();
      state.changedOnly = false;
      options.onDiscardChanges?.();
      rebuild();
    },
  });
  const save = button({
    className: "query-oquery-inline-tool is-save",
    label: `Save (${changes.size})`,
    text: `Save (${changes.size})`,
    iconName: "save",
    iconSize: 13,
    title: options.onSaveChanges ? "Save changed cells" : "Saving is not available",
    disabled: !options.onSaveChanges || locked,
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
  return [changedOnly, discard, save];
}

// One bar for attaching the checked lookup columns, aligned right. Row delete lives in the grid toolbar; pending cell edits too.
export function buildActionBar(options: InlineGridOptions): HTMLElement | null {
  const attach = options.attachSelection;
  if (!attach) return null;
  const bar = el("div", "query-oquery-inline-actions");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", `${options.contextName} pending actions`);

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
  return bar;
}
