import { button, el, icon, type IconName } from "./grid-dom";
import { columnGroupOf, moveColumn } from "../relation-picker-model";
import { ALIAS_PATTERN, createCustomColumnsEditor, type CustomScope } from "./grid-custom-columns";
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
  search.placeholder = "Search fields and relations";
  search.setAttribute("aria-label", "Search relation fields");
  const displayedList = el("div", "query-oquery-inline-relation-fields");
  const displayedSection = el("div", "query-oquery-inline-relation-section");
  const fieldsList = el("div", "query-oquery-inline-relation-fields");
  const relationsList = el("div", "query-oquery-inline-relation-relations");
  const relationsSection = el("details", "query-oquery-inline-relation-collapse");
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

  // The field or count a grid column shows, so an aliased column keeps the group of its source.
  const sourceOf = (column: string): string => picker.sourceOf?.(column) ?? column;
  // Alias names typed per grid column: "" drops the alias so the column shows its source. Apply writes them with the rest.
  const aliasEdits = new Map<string, string>();
  // The name a column has once Apply writes its alias edit.
  const nameAfter = (column: string): string => {
    const edit = aliasEdits.get(column);
    return edit === undefined ? column : edit || sourceOf(column);
  };
  const aliasError = (column: string): string | null => {
    const edit = aliasEdits.get(column);
    if (!edit) return null;
    if (!ALIAS_PATTERN.test(edit)) return "Use letters, digits, and underscores.";
    return displayedColumns().map(nameAfter).filter((name) => sameColumn(name, edit)).length > 1 ? "That name is already used." : null;
  };
  // The renames Apply writes: each displayed column whose name changes, keyed by its current name.
  const aliasChanges = (): Record<string, string> => Object.fromEntries(displayedColumns()
    .filter((column) => nameAfter(column) !== column)
    .map((column) => [column, nameAfter(column)]));

  // The index of a visible column in the grid's column order, or -1 when it is not visible.
  const columnIndex = (column: string) => picker.columns().findIndex((name) => sameColumn(name, column));

  // The group a displayed field belongs to: the nearest collection it is under, or "" for the root entity.
  const groupOf = (column: string): string => columnGroupOf(sourceOf(column), (picker.masters?.collections ?? []).map((collection) => collection.path));
  // Keeps each group's fields together, in the order the groups first appear. Fields only reorder inside their group.
  const groupedColumns = (columns: string[]): string[] => {
    const groups = [...new Set(columns.map(groupOf))];
    return groups.flatMap((group) => columns.filter((column) => groupOf(column) === group));
  };

  // The displayed fields: the grid's columns that are checked, then checked fields the grid does not show yet, in check order.
  // A staged order sorts them first; checked fields it does not name keep their place after the named ones.
  const displayedColumns = (): string[] => {
    const columns = picker.columns();
    const added = [...pending]
      .filter(([expression, checked]) => checked && !columns.some((column) => sameColumn(column, expression)))
      .map(([expression]) => expression);
    const current = [...columns.filter((column) => isChecked(column)), ...added];
    if (!stagedOrder) return groupedColumns(current);
    const staged = stagedOrder;
    const rank = (column: string) => {
      const index = staged.findIndex((name) => sameColumn(name, column));
      return index < 0 ? staged.length : index;
    };
    return groupedColumns(current.sort((left, right) => rank(left) - rank(right)));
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
    if (from < 0 || to < 0 || from === to || groupOf(column) !== groupOf(target)) return;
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
    // The path and last segment share one text span, so the name's flex gap does not split them.
    const text = el("span");
    if (cut > 0) text.append(el("span", "query-oquery-inline-relation-path", label.slice(0, cut + 1)));
    text.append(label.slice(cut + 1));
    name.append(text);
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
    const type = (node.dataType ?? "").toLowerCase();
    const typeIcon = type.includes("number") || type.includes("decimal") || type.includes("integer")
      ? "type-number"
      : type.includes("bool")
        ? "type-boolean"
        : type.includes("date") || type.includes("time")
          ? "type-datetime"
          : "type";
    row.querySelector(".query-oquery-inline-relation-name")?.prepend(icon(typeIcon, 13));
    return row;
  };

  // A displayed field is a checked row that stages its removal when unchecked. Its grip reorders it, by drag or with Alt + Up/Down.
  // Its name drops the group it sits under (Orders.Id reads as Id under Orders), and an alias input names the column.
  const displayedRow = (column: string): HTMLElement => {
    const source = sourceOf(column);
    const group = groupOf(column);
    const shortName = group !== "" && source.toLowerCase().startsWith(`${group.toLowerCase()}.`) ? source.slice(group.length + 1) : source;
    const row = el("div", "query-oquery-inline-relation-row is-field is-shown");
    row.append(checkRow(column, shortName, "query-oquery-inline-relation-check"));
    const alias = el("input", "query-oquery-inline-relation-alias");
    alias.type = "text";
    alias.placeholder = "Alias";
    alias.setAttribute("aria-label", `Alias for ${source}`);
    const edit = aliasEdits.get(column);
    alias.value = edit ?? (sameColumn(column, source) ? "" : column);
    alias.addEventListener("input", () => {
      aliasEdits.set(column, alias.value.trim());
      if (nameAfter(column) === column) aliasEdits.delete(column);
      const error = aliasError(column);
      alias.classList.toggle("is-invalid", error !== null);
      alias.title = error ?? "";
      alias.setAttribute("aria-invalid", String(error !== null));
      updateControls();
    });
    // Alt + arrow keys in the alias edit the text, not the row order.
    alias.addEventListener("keydown", (event) => event.stopPropagation());
    row.append(alias);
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
      if (!dragged || dragged === column || groupOf(dragged) !== groupOf(column)) return;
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

  // A collection or lookup relation is a row that moves the context into it, so the breadcrumb shows the path.
  // A lookup reads `Name → RefEntity` and a collection `Name ← RefEntity`; the key mapping is kept as the tooltip.
  const relationRow = (node: InlineRelationNode): HTMLElement => {
    const row = el("div", "query-oquery-inline-relation-row is-relation");
    const link = button({
      className: "query-oquery-inline-relation-item",
      label: `Open ${node.label} relations`,
      title: node.mapping ?? node.label,
      onClick: () => navigate(node.expression),
    });
    link.append(
      icon(node.side === "source" ? "lookup" : "collection", 12),
      el("span", "query-oquery-inline-relation-name", node.label),
      el("span", "query-oquery-inline-relation-mapping", `${node.side === "source" ? "→" : "←"} ${node.refEntity ?? ""}`),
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
    // A foreign key's lookup is listed as a relation, before the collections. The key itself stays in Fields.
    const lookupNodes = contextFieldNodes
      .filter((node) => node.lookupExpression)
      .map((node): InlineRelationNode => ({
        expression: node.lookupExpression!,
        label: node.lookupName ?? node.label,
        kind: "relation",
        side: "source",
        refEntity: node.lookupRefEntity,
        mapping: `${node.label} → ${node.lookupRefEntity ?? ""}`,
      }));
    relationEntries = buildEntries([...lookupNodes, ...nodes.filter((node) => node.kind === "relation")]);
  };

  // Hides rows whose label does not match. A section with no visible row is hidden with its title.
  const filterList = () => {
    const query = search.value.trim().toLowerCase();
    const visit = (entries: Entry[]): boolean => entries.reduce((any, entry) => {
      const visible = !query || entry.label.toLowerCase().includes(query);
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
    const invalidAlias = displayedColumns().some((column) => aliasError(column) !== null);
    const hasChanges = hasStagedChanges();
    applyButton.disabled = !hasChanges || remaining === 0 || invalidAlias;
    applyButton.title = remaining === 0 ? "A query needs at least one column" : invalidAlias ? "Fix the alias names first" : "Apply relation changes";
    clearAll.disabled = displayedColumns().length === 0;
  }

  function hasStagedChanges(): boolean {
    const changes = stagedChanges();
    return changes.attach.length + changes.remove.length > 0 || orderChanged() || Object.keys(aliasChanges()).length > 0;
  }

  // Unchecks every displayed field, on any path. The staged changes are written only by Apply.
  function clearAllFields(): void {
    for (const expression of displayedColumns()) pending.set(expression, false);
    render();
  }

  // Apply writes the staged checks, the displayed order, and the alias names in one change. The order uses the names after the renames.
  function applyChanges(): void {
    if (!hasStagedChanges()) return;
    if (picker.onApply({ ...stagedChanges(), aliases: aliasChanges(), order: displayedColumns().map(nameAfter) }) === false) return;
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

  // A group heading names the root entity or the relation path its fields come from, with a count. Its rows follow it.
  const groupHeading = (group: string, count: number): HTMLElement => {
    const heading = el("div", "query-oquery-inline-relation-group-heading");
    const name = el("span", "query-oquery-inline-relation-group-name");
    if (group !== "") {
      const isCollection = picker.masters?.collections.some((collection) => collection.path.toLowerCase() === group.toLowerCase()) ?? false;
      name.append(icon(isCollection ? "collection" : "lookup", 12));
    }
    name.append(el("span", undefined, group === "" ? picker.entityName : group));
    heading.append(name, el("span", "query-oquery-inline-relation-count", String(count)));
    return heading;
  };
  const groupNodes = (): HTMLElement[] => {
    const nodes: HTMLElement[] = [];
    let current: string | null = null;
    for (const entry of displayedEntries) {
      const group = groupOf(entry.label);
      if (group !== current) {
        current = group;
        nodes.push(groupHeading(group, displayedEntries.filter((item) => groupOf(item.label) === group).length));
      }
      nodes.push(entry.element);
    }
    return nodes;
  };

  function render(): void {
    const scroll = fieldsList.scrollTop;
    const displayedScroll = displayedList.scrollTop;
    crumbs.replaceChildren(...crumbsFor());
    displayedEntries = displayedColumns().map((column) => ({ label: column, element: displayedRow(column) }));
    displayedCount.textContent = String(displayedEntries.length);
    displayedEmpty.hidden = displayedEntries.length > 0;
    displayedList.replaceChildren(...groupNodes());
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

  // A left-panel section is a native details element: it toggles from the keyboard and exposes its open state to assistive tech.
  // Opening and closing animate the body's height and opacity. A closing section stays open until its animation ends, so the body can shrink before it is hidden.
  const sectionBodies = new Map<HTMLDetailsElement, HTMLElement>();
  const sectionAnimations = new Map<HTMLDetailsElement, Animation>();
  const animateSection = (section: HTMLDetailsElement, open: boolean): void => {
    const body = sectionBodies.get(section);
    if (!body) return;
    sectionAnimations.get(section)?.cancel();
    sectionAnimations.delete(section);
    const from = body.getBoundingClientRect().height;
    if (open) {
      section.classList.remove("is-collapsing");
      section.open = true;
    } else {
      section.classList.add("is-collapsing");
    }
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduceMotion || typeof body.animate !== "function") {
      section.open = open;
      section.classList.remove("is-collapsing");
      return;
    }
    section.classList.add("is-animating");
    const to = open ? body.scrollHeight : 0;
    const animation = body.animate(
      [{ height: `${from}px`, opacity: open ? 0 : 1 }, { height: `${to}px`, opacity: open ? 1 : 0 }],
      { duration: 180, easing: "ease" },
    );
    sectionAnimations.set(section, animation);
    animation.onfinish = () => {
      sectionAnimations.delete(section);
      section.classList.remove("is-animating");
      if (!open) {
        section.open = false;
        section.classList.remove("is-collapsing");
      }
    };
  };
  const collapsible = (section: HTMLDetailsElement, title: string, iconName: IconName, body: HTMLElement, open = false): HTMLDetailsElement => {
    const summary = el("summary", "query-oquery-inline-relation-collapse-title");
    summary.append(icon(iconName, 13), el("span", undefined, title));
    summary.addEventListener("click", (event) => {
      event.preventDefault();
      const opening = !section.open || section.classList.contains("is-collapsing");
      animateSection(section, opening);
    });
    section.replaceChildren(summary, body);
    section.open = open;
    sectionBodies.set(section, body);
    return section;
  };
  const fieldsSection = collapsible(el("details", "query-oquery-inline-relation-collapse"), "Fields", "type", fieldsList, true);
  collapsible(relationsSection, "Relations", "lookup", relationsList);
  const aggregateSection = customEditor
    ? collapsible(el("details", "query-oquery-inline-relation-collapse"), "Aggregate", "plus", customEditor.aggregateElement)
    : null;
  const computedSection = customEditor
    ? collapsible(el("details", "query-oquery-inline-relation-collapse"), "Computed fields", "plus", customEditor.computedElement)
    : null;

  const searchRow = el("div", "query-oquery-inline-relation-search-row");
  searchRow.append(icon("search", 13), search);
  const leftPanel = el("div", "query-oquery-inline-relation-panel is-available-panel");
  leftPanel.append(crumbs, searchRow, fieldsSection, relationsSection, ...(aggregateSection && computedSection ? [aggregateSection, computedSection] : []));

  const displayedCount = el("span", "query-oquery-inline-relation-count");
  const displayedEmpty = el("div", "query-oquery-inline-relation-empty", "No visible fields. Add fields from the left panel.");
  const displayedTitle = el("span", "query-oquery-inline-relation-section-title");
  displayedTitle.append(icon("eye", 13), el("span", "query-oquery-inline-relation-group", "Visible fields"));
  const displayedHead = el("div", "query-oquery-inline-relation-section-head");
  displayedHead.append(displayedTitle, displayedCount, clearAll);
  displayedSection.append(displayedHead, displayedEmpty, displayedList);
  const rightPanel = el("div", "query-oquery-inline-relation-panel is-visible-panel");
  rightPanel.append(displayedSection);

  const splitPanel = el("div", "query-oquery-inline-relation-split");
  splitPanel.append(leftPanel, rightPanel);
  const actions = el("div", "query-oquery-inline-relation-actions");
  actions.append(...(customEditor ? [customEditor.applyElement] : []), applyButton);

  search.addEventListener("input", filterList);
  render();
  popover.open(trigger, "Fields visibility", [splitPanel, actions], trigger, picker.entityName, { alignRight: true, header: false, picker: "relations" });
  openPickers.set(popover, { list: fieldsList, refresh: render });
}
