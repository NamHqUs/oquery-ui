import { button, el, icon } from "./grid-dom";
import { moveColumn, pathColumns } from "../relation-picker-model";
import type { GridPopover } from "./grid-popover";
import type { InlineRelationNode, InlineRelationPicker } from "./grid-types";

// A rendered row and its node, kept so filtering can hide it.
type Entry = { node: InlineRelationNode; element: HTMLElement };

// The Relations popup that is open on each grid popover, with its list and a refresh that re-renders it in place.
const openPickers = new WeakMap<GridPopover, { list: HTMLElement; refresh: () => void }>();

// The picker has a context: the root entity, or a relation path the user moved into with a key link or a collection relation.
// The context's fields and collection relations are listed. Checkboxes only stage changes; Apply writes them in one query
// change. Reordering a visible column is written as soon as it is dropped.
export function openRelationPicker(popover: GridPopover, picker: InlineRelationPicker, trigger: HTMLElement): void {
  // The same picker is already open on this popover, e.g. after the grid was rebuilt: its rows are re-rendered in place.
  const open = openPickers.get(popover);
  if (open && open.list.isConnected && popover.isOpen) {
    open.refresh();
    return;
  }
  const { state } = picker;
  // Staged checkbox values, keyed by expression. They are diffed against the grid's columns when Apply is pressed.
  const pending = new Map<string, boolean>();
  // The context's fields and collection relations, as rendered. Fields are the Fields section's rows; relations the other's.
  let fieldNodes: InlineRelationNode[] = [];
  let fieldEntries: Entry[] = [];
  let relationEntries: Entry[] = [];
  // The grid's visible columns of the context, in grid order. Their field rows lead the Fields section and can be reordered.
  let shownColumns: string[] = [];
  let dragged: string | null = null;

  const crumbs = el("nav", "query-oquery-inline-relation-crumbs");
  crumbs.setAttribute("aria-label", "Relation path");
  const search = el("input", "query-oquery-inline-relation-search");
  search.type = "search";
  search.placeholder = "Search loaded fields and relations";
  search.setAttribute("aria-label", "Search relation fields");
  const fieldsList = el("div", "query-oquery-inline-relation-fields");
  const relationsList = el("div", "query-oquery-inline-relation-relations");
  const relationsSection = el("div", "query-oquery-inline-relation-section");
  const clearAll = button({
    className: "query-oquery-inline-relation-clear",
    label: "Clear all fields",
    text: "Clear all",
    onClick: () => clearAllFields(),
  });
  const applyButton = button({
    className: "button primary query-oquery-inline-relation-apply",
    label: "Apply relation changes",
    text: "Apply",
    onClick: () => applyChanges(),
  });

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

  const fieldRow = (node: InlineRelationNode): HTMLElement => {
    const row = el("label", "query-oquery-inline-relation-row is-field");
    const box = el("input");
    box.type = "checkbox";
    box.checked = isChecked(node.expression);
    box.dataset.expression = node.expression;
    box.addEventListener("change", () => {
      pending.set(node.expression, box.checked);
      updateControls();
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
        fieldsList.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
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

  // A collection relation is a row that moves the context into it, like a key link, so the breadcrumb shows the path.
  const relationRow = (node: InlineRelationNode): HTMLElement => {
    const row = el("div", "query-oquery-inline-relation-row is-relation");
    const link = button({
      className: "query-oquery-inline-relation-item",
      label: `Open ${node.label} relations`,
      title: node.mapping ?? node.label,
      onClick: () => navigate(node.expression),
    });
    link.append(
      el("span", "query-oquery-inline-relation-name", node.label),
      el("span", "query-oquery-inline-relation-mapping", node.mapping ?? ""),
      icon("next", 12),
    );
    row.append(link);
    return row;
  };

  const buildEntries = (nodes: InlineRelationNode[]): Entry[] => nodes.map((node) => ({
    node,
    element: node.kind === "field" ? fieldRow(node) : relationRow(node),
  }));

  // Fields and collection relations are separate sections. Lookups are reached through their key's link on the field row.
  const buildSections = (nodes: InlineRelationNode[]): void => {
    fieldNodes = nodes.filter((node) => node.kind === "field");
    fieldEntries = buildEntries(fieldNodes);
    relationEntries = buildEntries(nodes.filter((node) => node.kind === "relation"));
  };

  // Hides rows whose label does not match. A section with no visible row is hidden with its title.
  const filterList = () => {
    const query = search.value.trim().toLowerCase();
    const visit = (entries: Entry[]): boolean => entries.reduce((any, entry) => {
      const visible = !query || entry.node.label.toLowerCase().includes(query);
      entry.element.hidden = !visible;
      return any || visible;
    }, false);
    visit(fieldEntries);
    relationsSection.hidden = !visit(relationEntries);
  };

  // The changes staged so far, diffed against the grid's columns: a checked field not in the grid is attached, an unchecked one is removed.
  const stagedChanges = (): { attach: string[]; remove: string[] } => {
    const attach: string[] = [];
    const remove: string[] = [];
    for (const [expression, checked] of pending) {
      const attached = picker.isAttached(expression);
      if (checked && !attached) attach.push(expression);
      else if (!checked && attached) remove.push(expression);
    }
    return { attach, remove };
  };

  function updateControls(): void {
    const changes = stagedChanges();
    // A query needs at least one column, so Apply stays off when the staged removals would leave none.
    const remaining = picker.columns().filter((column) => !changes.remove.some((removed) => removed.toLowerCase() === column.toLowerCase())).length
      + changes.attach.length;
    const hasChanges = changes.attach.length + changes.remove.length > 0;
    applyButton.disabled = !hasChanges || remaining === 0;
    applyButton.title = remaining === 0 ? "A query needs at least one column" : "Apply relation changes";
    clearAll.disabled = !fieldNodes.some((node) => isChecked(node.expression));
  }

  // Unchecks every field of the context. The staged changes are written only by Apply.
  function clearAllFields(): void {
    for (const node of fieldNodes) pending.set(node.expression, false);
    render();
  }

  function applyChanges(): void {
    const changes = stagedChanges();
    if (changes.attach.length + changes.remove.length === 0) return;
    if (picker.onApply(changes) === false) return;
    popover.close();
  }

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
    const scroll = fieldsList.scrollTop;
    crumbs.replaceChildren(...crumbsFor());
    shownColumns = pathColumns(picker.columns(), state.context);
    buildSections(orderFields(picker.children(state.context)));
    fieldsList.replaceChildren(...fieldEntries.map((entry) => entry.element));
    relationsList.replaceChildren(...relationEntries.map((entry) => entry.element));
    fieldsList.scrollTop = scroll;
    filterList();
    updateControls();
  }

  function navigate(expression: string | null): void {
    state.context = expression;
    search.value = "";
    fieldsList.scrollTop = 0;
    render();
  }

  const fieldsSection = el("div", "query-oquery-inline-relation-section");
  const fieldsHead = el("div", "query-oquery-inline-relation-section-head");
  fieldsHead.append(el("span", "query-oquery-inline-relation-group", "Fields"), clearAll, applyButton);
  fieldsSection.append(fieldsHead, search, fieldsList);
  relationsSection.append(el("div", "query-oquery-inline-relation-group", "Collection relations"), relationsList);

  search.addEventListener("input", filterList);
  render();
  popover.open(trigger, `Relations from ${picker.entityName}`, [
    crumbs,
    fieldsSection,
    relationsSection,
  ], trigger, undefined, { header: false });
  popover.node.dataset.picker = "relations";
  openPickers.set(popover, { list: fieldsList, refresh: render });
}
