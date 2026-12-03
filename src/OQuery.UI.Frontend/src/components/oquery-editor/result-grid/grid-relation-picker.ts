import { button, el, icon } from "./grid-dom";
import { moveColumn } from "../relation-picker-model";
import { createCustomColumnsEditor, type CustomScope } from "./grid-custom-columns";
import type { GridPopover } from "./grid-popover";
import type { InlineRelationNode, InlineRelationPicker } from "./grid-types";

// A rendered row and its label, kept so filtering can hide it.
type Entry = { label: string; element: HTMLElement };

// The Relations popup that is open on each grid popover, with its list and a refresh that re-renders it in place.
const openPickers = new WeakMap<GridPopover, { list: HTMLElement; refresh: () => void }>();

// The popup has three sections: the displayed fields (every visible column, on any path), the fields of the picker's context
// (the root entity, or a relation path the user moved into), and the context's collection relations. Checkboxes and reorders
// only stage changes; Apply writes them in one query change.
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
  let contextFieldNodes: InlineRelationNode[] = [];
  let fieldNodes: InlineRelationNode[] = [];
  let fieldEntries: Entry[] = [];
  let relationEntries: Entry[] = [];
  // The grid's visible columns, as rendered in the Displayed fields section.
  let displayedEntries: Entry[] = [];
  let dragged: string | null = null;
  // The displayed fields in the order the user staged by reordering, or null while the grid's order is unchanged.
  let stagedOrder: string[] | null = null;

  const crumbs = el("nav", "query-oquery-inline-relation-crumbs");
  crumbs.setAttribute("aria-label", "Relation path");
  const search = el("input", "query-oquery-inline-relation-search");
  search.type = "search";
  search.placeholder = "Search loaded fields and relations";
  search.setAttribute("aria-label", "Search relation fields");
  const displayedList = el("div", "query-oquery-inline-relation-fields");
  const displayedSection = el("div", "query-oquery-inline-relation-section");
  const fieldsList = el("div", "query-oquery-inline-relation-fields");
  const relationsList = el("div", "query-oquery-inline-relation-relations");
  const relationsSection = el("div", "query-oquery-inline-relation-section");
  // Custom columns are edited on the popup's current scope: the root, or the collection relation it is opened into.
  const customEditor = picker.masters
    ? createCustomColumnsEditor({
      masters: picker.masters,
      onApply: (builder) => {
        popover.close();
        picker.masters?.onBuilderChange(builder);
      },
    })
    : null;
  const customSection = el("div", "query-oquery-inline-relation-section");
  if (customEditor) customSection.append(el("div", "query-oquery-inline-relation-group", "Custom columns"), customEditor.element);
  const scopeOf = (context: string | null): CustomScope | null => {
    const masters = picker.masters;
    if (!masters) return null;
    if (context === null) return { path: null, title: "Root", fields: masters.root };
    const collection = masters.collections.find((candidate) => candidate.path === context);
    return collection ? { path: collection.path, title: collection.path, fields: collection.fields } : null;
  };
  const clearAll = button({
    className: "button ghost query-oquery-inline-relation-clear",
    label: "Clear all fields",
    text: "Clear all",
    iconName: "close",
    iconSize: 12,
    onClick: () => clearAllFields(),
  });
  const applyButton = button({
    className: "button primary query-oquery-inline-relation-apply",
    label: "Apply relation changes",
    text: "Apply",
    iconName: "check",
    iconSize: 12,
    onClick: () => applyChanges(),
  });

  const isChecked = (expression: string) => pending.get(expression) ?? picker.isAttached(expression);

  const sameColumn = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

  // The index of a visible column in the grid's column order, or -1 when it is not visible.
  const columnIndex = (column: string) => picker.columns().findIndex((name) => sameColumn(name, column));

  // The displayed fields: the grid's columns that are checked, then checked fields the grid does not show yet, in check order.
  // A staged order sorts them first; checked fields it does not name keep their place after the named ones.
  const displayedColumns = (): string[] => {
    const columns = picker.columns();
    const added = [...pending]
      .filter(([expression, checked]) => checked && !columns.some((column) => sameColumn(column, expression)))
      .map(([expression]) => expression);
    const current = [...columns.filter((column) => isChecked(column)), ...added];
    if (!stagedOrder) return current;
    const staged = stagedOrder;
    const rank = (column: string) => {
      const index = staged.findIndex((name) => sameColumn(name, column));
      return index < 0 ? staged.length : index;
    };
    return current.sort((left, right) => rank(left) - rank(right));
  };

  // True when the staged order differs from the grid's order of its checked columns.
  const orderChanged = (): boolean => {
    if (!stagedOrder) return false;
    const shown = displayedColumns().filter((column) => columnIndex(column) >= 0);
    const current = picker.columns().filter((column) => isChecked(column));
    return shown.some((column, index) => !sameColumn(column, current[index] ?? ""));
  };

  // Moves a displayed field to the position of `target`. The order is staged; Apply writes it to the grid.
  const reorderColumn = (column: string, target: string) => {
    const list = displayedColumns();
    const from = list.findIndex((name) => sameColumn(name, column));
    const to = list.findIndex((name) => sameColumn(name, target));
    if (from < 0 || to < 0 || from === to) return;
    stagedOrder = moveColumn(list, column, to);
    render();
    focusCheckbox(column);
  };

  // A row with a checkbox that stages its expression. A change re-renders both sections, so the field moves to its new section.
  const checkRow = (expression: string, label: string, className: string): HTMLElement => {
    const row = el("label", className);
    const box = el("input");
    box.type = "checkbox";
    box.checked = isChecked(expression);
    box.dataset.expression = expression;
    box.addEventListener("change", () => {
      pending.set(expression, box.checked);
      render();
      focusCheckbox(expression);
    });
    row.append(box, nameOf(label));
    return row;
  };

  // A name with its path shown muted before the last segment, so Orders.Status reads as Status under Orders.
  const nameOf = (label: string): HTMLElement => {
    const name = el("span", "query-oquery-inline-relation-name");
    const cut = label.lastIndexOf(".");
    if (cut > 0) name.append(el("span", "query-oquery-inline-relation-path", label.slice(0, cut + 1)));
    name.append(label.slice(cut + 1));
    return name;
  };

  // A re-render replaces the checkbox that was changed; focus moves to its replacement so keyboard users keep their place.
  const focusCheckbox = (expression: string) => {
    const box = [...popover.node.querySelectorAll<HTMLInputElement>("input[data-expression]")]
      .find((input) => input.dataset.expression === expression);
    box?.focus();
  };

  const fieldRow = (node: InlineRelationNode): HTMLElement => {
    const row = checkRow(node.expression, node.label, "query-oquery-inline-relation-row is-field");
    if (node.lookupExpression) {
      const target = node.lookupExpression;
      row.append(
        el("span", "query-oquery-inline-relation-lookup", node.lookupName ?? ""),
        el("span", "query-oquery-inline-relation-mapping", `→ ${node.lookupRefEntity ?? ""}`),
        button({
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
        }),
      );
    }
    return row;
  };

  // A displayed field is a checked row that stages its removal when unchecked. Its grip reorders it, by drag or with Alt + Up/Down.
  const displayedRow = (column: string): HTMLElement => {
    const row = checkRow(column, column, "query-oquery-inline-relation-row is-field is-shown");
    row.draggable = true;
    const grip = el("span", "query-oquery-inline-relation-grip", "⠿");
    grip.setAttribute("aria-hidden", "true");
    row.prepend(grip);
    row.addEventListener("dragstart", (event) => {
      dragged = column;
      event.dataTransfer?.setData("text/plain", column);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    });
    row.addEventListener("dragend", () => {
      dragged = null;
      displayedList.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
    });
    row.addEventListener("dragover", (event) => {
      if (!dragged || dragged === column) return;
      event.preventDefault();
      row.classList.add("is-drop-target");
    });
    row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      row.classList.remove("is-drop-target");
      const source = dragged;
      dragged = null;
      if (source) reorderColumn(source, column);
    });
    // Alt+Up and Alt+Down move the column past its neighbour in the displayed list, for keyboard users.
    row.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      const list = displayedColumns();
      const neighbour = list[list.findIndex((name) => sameColumn(name, column)) + (event.key === "ArrowUp" ? -1 : 1)];
      if (neighbour !== undefined) reorderColumn(column, neighbour);
    });
    return row;
  };

  // A collection relation is a row that moves the context into it, like a key link, so the breadcrumb shows the path.
  // It reads `Name ← RefEntity`; the key mapping is kept as the tooltip.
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
      el("span", "query-oquery-inline-relation-mapping", `← ${node.refEntity ?? ""}`),
      icon("next", 12),
    );
    row.append(link);
    return row;
  };

  const buildEntries = (nodes: InlineRelationNode[]): Entry[] => nodes.map((node) => ({
    label: node.label,
    element: node.kind === "field" ? fieldRow(node) : relationRow(node),
  }));

  // Checked fields of the context are in the Displayed fields section, so the Fields section lists only the unchecked ones.
  // Fields and collection relations are separate sections. Lookups are reached through their key's link on the field row.
  const buildSections = (nodes: InlineRelationNode[]): void => {
    contextFieldNodes = nodes.filter((node) => node.kind === "field");
    fieldNodes = contextFieldNodes.filter((node) => !isChecked(node.expression));
    fieldEntries = buildEntries(fieldNodes);
    relationEntries = buildEntries(nodes.filter((node) => node.kind === "relation"));
  };

  // Hides rows whose label does not match. A section with no visible row is hidden with its title.
  const filterList = () => {
    const query = search.value.trim().toLowerCase();
    const visit = (entries: Entry[]): boolean => entries.reduce((any, entry) => {
      const visible = !query || entry.label.toLowerCase().includes(query);
      entry.element.hidden = !visible;
      return any || visible;
    }, false);
    visit(displayedEntries);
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
    const hasChanges = hasStagedChanges();
    applyButton.disabled = !hasChanges || remaining === 0;
    applyButton.title = remaining === 0 ? "A query needs at least one column" : "Apply relation changes";
    clearAll.disabled = displayedColumns().length === 0;
  }

  function hasStagedChanges(): boolean {
    const changes = stagedChanges();
    return changes.attach.length + changes.remove.length > 0 || orderChanged();
  }

  // Unchecks every displayed field, on any path. The staged changes are written only by Apply.
  function clearAllFields(): void {
    for (const expression of displayedColumns()) pending.set(expression, false);
    render();
  }

  // Apply writes the staged checks and the displayed order in one change.
  function applyChanges(): void {
    if (!hasStagedChanges()) return;
    if (picker.onApply({ ...stagedChanges(), order: displayedColumns() }) === false) return;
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
    const displayedScroll = displayedList.scrollTop;
    crumbs.replaceChildren(...crumbsFor());
    displayedEntries = displayedColumns().map((column) => ({ label: column, element: displayedRow(column) }));
    displayedCount.textContent = String(displayedEntries.length);
    displayedEmpty.hidden = displayedEntries.length > 0;
    displayedList.replaceChildren(...displayedEntries.map((entry) => entry.element));
    buildSections(picker.children(state.context));
    fieldsList.replaceChildren(...fieldEntries.map((entry) => entry.element));
    relationsList.replaceChildren(...relationEntries.map((entry) => entry.element));
    fieldsList.scrollTop = scroll;
    displayedList.scrollTop = displayedScroll;
    customEditor?.setScope(scopeOf(state.context));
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
  fieldsSection.append(crumbs, search, fieldsList);
  const displayedCount = el("span", "query-oquery-inline-relation-count");
  const displayedEmpty = el("div", "query-oquery-inline-relation-empty", "No displayed fields. Check a field below to show it.");
  const displayedHead = el("div", "query-oquery-inline-relation-section-head");
  displayedHead.append(el("span", "query-oquery-inline-relation-group", "Displayed fields"), displayedCount, clearAll, applyButton);
  displayedSection.append(displayedHead, displayedEmpty, displayedList);
  relationsSection.append(el("div", "query-oquery-inline-relation-group", "Collection relations"), relationsList);

  search.addEventListener("input", filterList);
  render();
  popover.open(trigger, "Fields visibility", [
    displayedSection,
    ...(customEditor ? [customSection] : []),
    fieldsSection,
    relationsSection,
  ], trigger, picker.entityName);
  popover.node.dataset.picker = "relations";
  openPickers.set(popover, { list: fieldsList, refresh: render });
}
