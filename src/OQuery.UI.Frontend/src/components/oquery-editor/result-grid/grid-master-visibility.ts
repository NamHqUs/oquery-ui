import { button, el } from "./grid-dom";
import { menuSection, type GridPopover } from "./grid-popover";
import type { OwnerOf } from "./grid-master";
import type { GroupableField } from "./grid-types";

export type MasterVisibilityChanges = { attach: string[]; remove: string[]; order: string[] };

export type MasterVisibilityOptions = {
  title: string;
  // The master's path; undefined for the root entity, whose fields are plain names.
  path: string | undefined;
  fields: GroupableField[];
  columns: string[];
  onApply: (changes: MasterVisibilityChanges) => boolean | void;
};

const sameName = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

/** Opens the checklist of one master's fields. Apply adds the checked fields, removes the unchecked ones, and keeps the other columns in order. */
export function openMasterVisibility(popover: GridPopover, options: MasterVisibilityOptions, trigger: HTMLElement): void {
  const expressionOf = (field: string) => (options.path ? `${options.path}.${field}` : field);
  const shown = (expression: string) => options.columns.find((column) => sameName(column, expression));
  const desired = new Map<string, boolean>();
  const list = el("div", "query-oquery-inline-master-visibility-list");
  for (const field of options.fields) {
    const expression = expressionOf(field.name);
    desired.set(expression, shown(expression) !== undefined);
    const row = el("label", "query-oquery-inline-master-visibility-row");
    const box = el("input");
    box.type = "checkbox";
    box.checked = desired.get(expression)!;
    box.addEventListener("change", () => desired.set(expression, box.checked));
    row.append(box, el("span", undefined, field.name));
    list.append(row);
  }

  const apply = button({
    className: "button primary query-oquery-inline-master-visibility-apply",
    label: "Apply column visibility",
    text: "Apply",
    iconName: "check",
    iconSize: 12,
    onClick: () => {
      const attach: string[] = [];
      const remove: string[] = [];
      for (const [expression, want] of desired) {
        const present = shown(expression);
        if (want && present === undefined) attach.push(expression);
        if (!want && present !== undefined) remove.push(present);
      }
      const kept = options.columns.filter((column) => !remove.some((name) => sameName(name, column)));
      if (attach.length === 0 && remove.length === 0) {
        popover.close();
        return;
      }
      if (options.onApply({ attach, remove, order: [...kept, ...attach] }) !== false) popover.close();
    },
  });
  const actions = el("div", "query-oquery-inline-master-visibility-actions");
  actions.append(apply);
  popover.open(trigger, options.title, [menuSection("Fields", list, actions)], trigger, "Column visibility");
}
