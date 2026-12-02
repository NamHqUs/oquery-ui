import { button, el, icon } from "./grid-dom";
import { moveColumn, pathColumns } from "../relation-picker-model";
import type { GridPopover } from "./grid-popover";
import type { InlineRelationNode, InlineRelationPicker } from "./grid-types";

// A rendered row and the rows under it, when its relation is expanded. The tree drives filtering; the DOM gets the flattened list.
type Entry = { node: InlineRelationNode; element: HTMLElement; children: Entry[] };
type Group = { title: HTMLElement; entries: Entry[] };

const INDENT_PX = 14;
const BASE_PADDING_PX = 10;

// Lookups are reached through their key's link on the field row, so only fields and collection relations are grouped.
const GROUPS: { title: string; pick: (node: InlineRelationNode) => boolean }[] = [
  { title: "Fields", pick: (node) => node.kind === "field" },
  { title: "Collection relations", pick: (node) => node.kind === "relation" },
];

// The Relations popup that is open on each grid popover, with its list and a refresh that re-renders it in place.
const openPickers = new WeakMap<GridPopover, { list: HTMLElement; refresh: () => void }>();

function flatten(entries: Entry[]): HTMLElement[] {
  return entries.flatMap((entry) => [entry.element, ...flatten(entry.children)]);
}

// The picker has a context: the root entity, or a relation path the user moved into with a key link. The context's fields and
// collection relations are listed, and each relation expands in place. A field checkbox mirrors its grid column and writes
// the query as soon as it changes.
export function openRelationPicker(popover: GridPopover, picker: InlineRelationPicker, trigger: HTMLElement): void {
  // The same picker is already open on this popover, e.g. after the grid was rebuilt: its rows are re-rendered in place.
  const open = openPickers.get(popover);
  if (open && open.list.isConnected && popover.isOpen) {
    open.refresh();
    return;
  }
  const { state } = picker;
  // Checkbox values awaiting the query reload that follows a change. The reload shows the column, so the entry is kept.
  const pending = new Map<string, boolean>();
  let groups: Group[] = [];
  // The grid's visible columns of the context, in grid order. Their field rows lead the Fields section and can be reordered.
  let shownColumns: string[] = [];
  let dragged: string | null = null;

  const crumbs = el("nav", "query-oquery-inline-relation-crumbs");
  crumbs.setAttribute("aria-label", "Relation path");
  const search = el("input", "query-oquery-inline-relation-search");
  search.type = "search";
  search.placeholder = "Search loaded fields and relations";
  search.setAttribute("aria-label", "Search relation fields");
  const list = el("div", "query-oquery-inline-relation-list");

  const isChecked = (expression: string) => pending.get(expression) ?? picker.isAttached(expression);

  const columnIndex = (column: string) => shownColumns.findIndex((name) => name.toLowerCase() === column.toLowerCase());

  // Visible fields lead the section in grid order; the other fields keep the entity's order after them.
  const orderFields = (nodes: InlineRelationNode[]): InlineRelationNode[] => {
    const position = (node: InlineRelationNode) => (node.kind === "field"
      ? (columnIndex(node.expression) < 0 ? shownColumns.length : columnIndex(node.expression))
      : 0);
    return nodes
      .map((node, index) => ({ node, index }))
      .sort((left, right) => position(left.node) - position(right.node) || left.index - right.index)
      .map(({ node }) => node);
  };

  // Moves a visible column to `position` among the context's columns. The grid reloads with the new order.
  const reorderField = (column: string, position: number) => {
    const from = columnIndex(column);
    if (from < 0 || position < 0 || position >= shownColumns.length || position === from) return;
    picker.onReorder(moveColumn(picker.columns(), state.context, column, position));
  };

  const fieldRow = (node: InlineRelationNode, depth: number): HTMLElement => {
    const row = el("label", "query-oquery-inline-relation-row is-field");
    row.style.paddingLeft = `${BASE_PADDING_PX + depth * INDENT_PX}px`;
    const box = el("input");
    box.type = "checkbox";
    box.checked = isChecked(node.expression);
    box.dataset.expression = node.expression;
    box.addEventListener("change", () => {
      const checked = box.checked;
      const changes = checked ? { attach: [node.expression], remove: [] } : { attach: [], remove: [node.expression] };
      if (picker.onApply(changes) === false) {
        box.checked = !checked;
        return;
      }
      pending.set(node.expression, checked);
    });
    row.append(box, el("span", "query-oquery-inline-relation-name", node.label));
    if (node.lookupExpression) {
      const target = node.lookupExpression;
      row.append(button({
        className: "query-oquery-inline-relation-key-link",
        label: `Open ${target} relations`,
        title: `Open ${target} (${node.label} lookup)`,
        iconName: "lookup",
        iconSize: 12,
        onClick: (event) => {
          // The link moves the context into the key's relation; it does not toggle the checkbox.
          event.preventDefault();
          event.stopPropagation();
          navigate(target);
        },
      }));
    }
    if (columnIndex(node.expression) >= 0) {
      row.classList.add("is-shown");
      row.draggable = true;
      const grip = el("span", "query-oquery-inline-relation-grip", "⠿");
      grip.setAttribute("aria-hidden", "true");
      row.prepend(grip);
      row.addEventListener("dragstart", (event) => {
        dragged = node.expression;
        event.dataTransfer?.setData("text/plain", node.expression);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragend", () => {
        dragged = null;
        list.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
      });
      row.addEventListener("dragover", (event) => {
        if (!dragged || dragged === node.expression) return;
        event.preventDefault();
        row.classList.add("is-drop-target");
      });
      row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
      row.addEventListener("drop", (event) => {
        event.preventDefault();
        row.classList.remove("is-drop-target");
        const source = dragged;
        dragged = null;
        if (source) reorderField(source, columnIndex(node.expression));
      });
      // Alt+Up and Alt+Down move the field one column earlier or later, for keyboard users.
      row.addEventListener("keydown", (event) => {
        if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
        event.preventDefault();
        reorderField(node.expression, columnIndex(node.expression) + (event.key === "ArrowUp" ? -1 : 1));
      });
    }
    return row;
  };

  const relationRow = (node: InlineRelationNode, depth: number, isOpen: boolean): HTMLElement => {
    const row = el("div", "query-oquery-inline-relation-row is-relation");
    row.style.paddingLeft = `${BASE_PADDING_PX + depth * INDENT_PX}px`;
    const toggle = el("button", "query-oquery-inline-relation-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute("aria-label", `${isOpen ? "Collapse" : "Expand"} ${node.label}`);
    toggle.title = node.mapping ?? node.label;
    toggle.append(
      icon(isOpen ? "chevron-down" : "next", 12),
      el("span", "query-oquery-inline-relation-name", node.label),
      el("span", "query-oquery-inline-relation-mapping", node.mapping ?? ""),
    );
    toggle.addEventListener("click", () => {
      if (isOpen) state.expanded.delete(node.expression);
      else state.expanded.add(node.expression);
      render();
    });
    row.append(toggle);
    return row;
  };

  const buildEntries = (nodes: InlineRelationNode[], depth: number): Entry[] => nodes.map((node) => {
    const isOpen = node.kind === "relation" && state.expanded.has(node.expression);
    const element = node.kind === "field" ? fieldRow(node, depth) : relationRow(node, depth, isOpen);
    const children = isOpen ? buildEntries(picker.children(node.expression), depth + 1) : [];
    return { node, element, children };
  });

  // Each section lists the context's fields and collection relations, when it has any.
  const buildGroups = (nodes: InlineRelationNode[]): Group[] => GROUPS
    .map(({ title, pick }) => ({ title, nodes: nodes.filter(pick) }))
    .filter(({ nodes: items }) => items.length > 0)
    .map(({ title, nodes: items }) => ({
      title: el("div", "query-oquery-inline-relation-group", title),
      entries: buildEntries(items, 0),
    }));

  // Hides rows whose label does not match, keeping a relation when one of its loaded rows matches.
  const filterList = () => {
    const query = search.value.trim().toLowerCase();
    const visit = (entries: Entry[]): boolean => entries.reduce((any, entry) => {
      const childVisible = visit(entry.children);
      const visible = !query || entry.node.label.toLowerCase().includes(query) || childVisible;
      entry.element.hidden = !visible;
      return any || visible;
    }, false);
    for (const group of groups) group.title.hidden = !visit(group.entries);
  };

  // The path crumbs: the root entity, then each relation of the context. A crumb moves the context back to its level.
  const crumbsFor = (): HTMLElement[] => {
    const segments = state.context ? state.context.split(".") : [];
    const parts = [
      { label: picker.entityName, expression: null as string | null },
      ...segments.map((segment, index) => ({ label: segment, expression: segments.slice(0, index + 1).join(".") })),
    ];
    return parts.flatMap((part, index) => {
      const last = index === parts.length - 1;
      const item = last
        ? el("span", "query-oquery-inline-relation-crumb is-current", part.label)
        : button({
          className: "query-oquery-inline-relation-crumb",
          label: `Go to ${part.label}`,
          text: part.label,
          onClick: () => navigate(part.expression),
        });
      if (last) item.setAttribute("aria-current", "location");
      return index === 0 ? [item] : [el("span", "query-oquery-inline-relation-separator", "›"), item];
    });
  };

  function render(): void {
    const scroll = list.scrollTop;
    crumbs.replaceChildren(...crumbsFor());
    shownColumns = pathColumns(picker.columns(), state.context);
    groups = buildGroups(orderFields(picker.children(state.context)));
    list.replaceChildren(...groups.flatMap((group) => [group.title, ...flatten(group.entries)]));
    list.scrollTop = scroll;
    filterList();
  }

  function navigate(expression: string | null): void {
    state.context = expression;
    search.value = "";
    list.scrollTop = 0;
    render();
  }

  search.addEventListener("input", filterList);
  render();
  popover.open(trigger, `Relations from ${picker.entityName}`, [
    crumbs,
    search,
    list,
  ], trigger, undefined, { header: false });
  popover.node.dataset.picker = "relations";
  openPickers.set(popover, { list, refresh: render });
}
