import { button, el, icon, type IconName } from "./grid-dom";
import { normalizedType } from "./grid-format";
import { columnGroupOf, moveColumn } from "../relation-picker-model";
import { ALIAS_PATTERN, createCustomColumnsEditor, type CustomScope } from "./grid-custom-columns";
import type { GridPopover } from "./grid-popover";
import type { InlineRelationNode, InlineRelationPicker } from "./grid-types";
import { aliasesOfBuilder, computedAliasesOf, computedExpressionOf, dropGroupedAliases, groupedBuilderOrNull, isGroupedHidden, setGroupedHidden, type GroupedBuilder } from "./grouped-builder";

// A rendered row and its label, kept so filtering can hide it.
type Entry = { label: string; element: HTMLElement };

// The Relations popup that is open on each grid popover, with its list and a refresh that re-renders it in place.
const openPickers = new WeakMap<GridPopover, { list: HTMLElement; refresh: (expandOnly?: string) => void }>();

// The Visible fields panel's width in px. It is kept across popup opens; the left panel has a fixed width, so the splitter only changes this.
const RIGHT_PANEL_MIN = 200;
const RIGHT_PANEL_MAX = 520;
const RIGHT_PANEL_DEFAULT = 260;
let rightPanelWidth = RIGHT_PANEL_DEFAULT;

// The popup has two tabs. Fields holds the context's fields (under a relation path breadcrumb whose crumbs are dropdowns) and its
// collection relations. Custom fields holds the aggregates and computed columns, with their own Apply. The Visible fields section
// lists the grid's columns, grouped by master, with Clear all and Apply at its foot. Checkboxes and reorders only stage changes; Apply writes them in one query change.
// `expandOnly` is the group (a master's path, "" for the root) a master's visibility button opens: every other group is collapsed.
export function openRelationPicker(popover: GridPopover, picker: InlineRelationPicker, trigger: HTMLElement, options: { expandOnly?: string } = {}): void {
  // The same picker is already open on this popover, e.g. after the grid was rebuilt: its rows are re-rendered in place.
  const open = openPickers.get(popover);
  if (open && open.list.isConnected && popover.isOpen) {
    open.refresh(options.expandOnly);
    return;
  }
  const { state } = picker;
  // Staged checkbox values, keyed by expression. They are diffed against the grid's columns when Apply is pressed.
  const pending = new Map<string, boolean>();
  // The Visible fields groups the user collapsed, keyed by group. Groups are expanded unless listed here.
  const collapsedGroups = new Set<string>();
  // The context's fields and collection relations, as rendered. Fields are the Fields section's rows; relations the other's.
  let contextFieldNodes: InlineRelationNode[] = [];
  let fieldNodes: InlineRelationNode[] = [];
  let fieldEntries: Entry[] = [];
  // The grid's visible columns, as rendered in the Displayed fields section.
  let displayedEntries: Entry[] = [];
  let dragged: string | null = null;
  // The displayed fields in the order the user staged by reordering, or null while the grid's order is unchanged.
  let stagedOrder: string[] | null = null;

  const crumbs = el("nav", "query-oquery-inline-relation-crumbs");
  crumbs.setAttribute("aria-label", "Relation path");
  const search = el("input", "query-oquery-inline-relation-search");
  search.type = "search";
  search.placeholder = "Search fields";
  search.setAttribute("aria-label", "Search relation fields");
  const displayedList = el("div", "query-oquery-inline-relation-fields");
  const displayedSection = el("div", "query-oquery-inline-relation-section");
  const fieldsList = el("div", "query-oquery-inline-relation-fields");
  // The grouping the popup edits: the committed one, plus custom columns staged here. Only Apply writes it. `builderStaged` says it changed.
  // The builder the grid shows. It moves with each create, update, or delete, which write to the grid at once.
  let committedBuilder: GroupedBuilder | null = picker.masters?.builder ?? null;
  // The grouping the popup edits: the committed one, plus visibility changes staged for Apply. `builderStaged` says it changed.
  let stagedBuilder: GroupedBuilder | null = committedBuilder;
  let builderStaged = false;
  // Custom columns are edited on the popup's current scope: the root, or the collection relation it is opened into.
  // Create, update, and delete write the grouping at once, so the grid shows them without Apply; the popup stays open.
  const customEditor = picker.masters
    ? createCustomColumnsEditor({
      builder: () => stagedBuilder,
      onStage: (next) => {
        commitCustom(next);
        showFields();
      },
      onDiscard: () => showFields(),
    })
    : null;
  function commitCustom(next: GroupedBuilder | null): void {
    stagedBuilder = next;
    committedBuilder = next;
    builderStaged = false;
    picker.masters?.onBuilderChange(next);
    render();
    updateControls();
  }
  // A collection the popup navigated into is its own aggregate scope, even when the grid shows none of its columns.
  const scopeOf = (context: string | null): CustomScope | null => {
    const masters = picker.masters;
    if (!masters) return null;
    if (context === null) return { path: null, title: "Root", fields: masters.root };
    const collection = masters.collections.find((candidate) => candidate.path === context);
    if (collection) return { path: collection.path, title: collection.path, fields: collection.fields };
    const dot = context.lastIndexOf(".");
    const parent = dot > 0 ? context.slice(0, dot) : null;
    const relation = picker.children(parent).find((node) => node.kind === "relation" && node.side === "target" && node.expression === context);
    if (!relation) return null;
    const fields = picker.children(context)
      .filter((node) => node.kind === "field")
      .map((node) => ({ name: node.expression.slice(context.length + 1), numeric: normalizedType(node.dataType) === "Number" }));
    return { path: context, title: context, fields };
  };
  const clearAll = button({
    className: "button query-oquery-inline-relation-clear",
    label: "Clear all fields",
    text: "Clear all",
    iconName: "close",
    iconSize: 12,
    onClick: () => clearAllFields(),
  });
  // Cancel closes the popup and drops the staged changes; nothing is written to the grid.
  const cancelButton = button({
    className: "button ghost query-oquery-inline-relation-cancel",
    label: "Cancel fields changes",
    text: "Cancel",
    onClick: () => popover.close(),
  });
  const applyButton = button({
    className: "button primary query-oquery-inline-relation-apply",
    label: "Apply relation changes",
    text: "Apply",
    iconName: "check",
    iconSize: 12,
    onClick: () => applyChanges(),
  });

  // A custom field is checked unless its hidden flag is set; hiding keeps its definition in the grouping. A deleted custom field stays unchecked
  // until Apply removes it. Other fields are checked by the staged pending value, or by the grid.
  const isCustom = (expression: string): boolean => aliasesOfBuilder(stagedBuilder).includes(expression);
  const isDeletedCustom = (expression: string): boolean => !isCustom(expression) && aliasesOfBuilder(committedBuilder).includes(expression);
  const isChecked = (expression: string): boolean => {
    if (isCustom(expression)) return !isGroupedHidden(stagedBuilder, expression);
    if (isDeletedCustom(expression)) return false;
    return pending.get(expression) ?? picker.isAttached(expression);
  };
  // Checks or unchecks a column. A custom field's hidden flag is staged in the grouping; other columns are staged in pending.
  const setChecked = (expression: string, checked: boolean): void => {
    if (stagedBuilder && isCustom(expression)) {
      stagedBuilder = setGroupedHidden(stagedBuilder, expression, !checked);
      builderStaged = true;
      return;
    }
    pending.set(expression, checked);
  };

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

  // The master a custom column belongs to: the collection its computed field is on, or the root for a root computed column.
  const customOwnerOf = (column: string): string | undefined => {
    const collection = stagedBuilder?.collections.find((node) => node.computed?.some((item) => sameColumn(item.alias, column)));
    if (collection) return collection.path;
    const onRoot = (stagedBuilder?.rootAggregates.some((item) => sameColumn(item.alias, column)) ?? false)
      || (stagedBuilder?.computed?.some((item) => sameColumn(item.alias, column)) ?? false);
    return onRoot ? "" : undefined;
  };
  // The group a displayed field belongs to: the nearest collection it is under, or "" for the root entity.
  const groupOf = (column: string): string => customOwnerOf(column) ?? columnGroupOf(sourceOf(column), (picker.masters?.collections ?? []).map((collection) => collection.path));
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
    // Custom columns the grid does not show yet are listed as checked, until the popup hides them.
    const stagedCustom = computedAliasesOf(stagedBuilder).filter((name) => !columns.some((column) => sameColumn(column, name)) && isChecked(name));
    added.push(...stagedCustom.filter((name) => !added.includes(name)));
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

  // A row that stages its expression through a checkbox. The box is visually hidden; the row shows an action icon instead:
  // plus moves a field to Visible fields, close removes it. A change re-renders both sections, so the field moves to its new section.
  const checkRow = (expression: string, label: string, className: string, action: IconName): HTMLElement => {
    const row = el("label", className);
    const box = el("input");
    box.type = "checkbox";
    box.checked = isChecked(expression);
    box.dataset.expression = expression;
    const actionIcon = icon(action, 12);
    actionIcon.classList.add("query-oquery-inline-relation-action");
    box.addEventListener("change", () => {
      setChecked(expression, box.checked);
      render();
      focusCheckbox(expression);
    });
    row.append(box, actionIcon, nameOf(label));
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
    const custom = aliasesOfBuilder(stagedBuilder).some((alias) => sameColumn(alias, node.expression));
    // A custom field is a field like any other: the plus adds it to Visible fields. Edit and delete sit after its name.
    const row = checkRow(node.expression, node.label, custom ? "query-oquery-inline-relation-row is-field is-custom" : "query-oquery-inline-relation-row is-field", "plus");
    if (custom) {
      row.querySelector(".query-oquery-inline-relation-name")?.prepend(icon("function", 13));
      row.append(button({
        className: "button ghost query-oquery-inline-relation-custom-edit",
        label: `Edit ${node.label}`,
        iconName: "edit",
        iconSize: 12,
        onClick: () => showCustomEditor(node.expression),
      }), button({
        className: "button ghost query-oquery-inline-relation-custom-delete",
        label: `Delete ${node.label}`,
        iconName: "trash",
        iconSize: 12,
        onClick: () => removeCustom(node.expression),
      }));
      return row;
    }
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
    // Only the x removes the field. The name is plain text, so it can be selected and copied.
    const remove = button({
      className: "query-oquery-inline-relation-action query-oquery-inline-relation-remove",
      label: `Remove ${source}`,
      iconName: "close",
      iconSize: 12,
      onClick: () => {
        setChecked(column, false);
        render();
      },
    });
    const label = el("div", "query-oquery-inline-relation-label");
    label.append(remove, nameOf(computedExpressionOf(stagedBuilder, column) ?? shortName));
    // A custom field is edited here as well, without removing it from Visible fields.
    if (isCustom(column)) {
      label.append(button({
        className: "button ghost query-oquery-inline-relation-custom-edit",
        label: `Edit ${source}`,
        iconName: "edit",
        iconSize: 12,
        onClick: () => showCustomEditor(column),
      }));
    }
    row.append(label);
    const alias = el("input", "query-oquery-inline-relation-alias");
    alias.type = "text";
    alias.placeholder = "Alias";
    alias.setAttribute("aria-label", `Alias for ${source}`);
    const edit = aliasEdits.get(column);
    alias.value = edit ?? (sameColumn(column, source) && !isCustom(column) ? "" : column);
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
    // Only the grip starts a drag, so dragging across the name selects text instead of moving the field.
    const grip = el("span", "query-oquery-inline-relation-grip", "⠿");
    grip.setAttribute("aria-hidden", "true");
    grip.draggable = true;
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

  // The relations of a context: each foreign key's lookup, then the collections. A lookup is reached through its key's link, and the key stays a field.
  // They are listed in the breadcrumb menu of the current context.
  const relationNodesOf = (nodes: InlineRelationNode[]): InlineRelationNode[] => {
    const lookupNodes = nodes
      .filter((node) => node.kind === "field" && node.lookupExpression)
      .map((node): InlineRelationNode => ({
        expression: node.lookupExpression!,
        label: node.lookupName ?? node.label,
        kind: "relation",
        side: "source",
        refEntity: node.lookupRefEntity,
        mapping: `${node.label} → ${node.lookupRefEntity ?? ""}`,
      }));
    return [...lookupNodes, ...nodes.filter((node) => node.kind === "relation")];
  };

  const customNode = (alias: string): InlineRelationNode => ({
    expression: alias,
    label: alias,
    kind: "field",
    dataType: "custom",
  });

  const buildSections = (nodes: InlineRelationNode[]): void => {
    contextFieldNodes = nodes.filter((node) => node.kind === "field");
    // A custom field belongs to the context it was created in: its collection, or the root for root aggregates and computed columns.
    const context = (state.context ?? "").toLowerCase();
    const contextCustoms = computedAliasesOf(stagedBuilder).filter((alias) => (customOwnerOf(alias) ?? "").toLowerCase() === context);
    fieldNodes = [...contextFieldNodes, ...contextCustoms.map(customNode)].filter((node) => !isChecked(node.expression));
    fieldEntries = fieldNodes.map((node) => ({ label: node.label, element: fieldRow(node) }));
  };

  // Hides field rows whose label does not match, and hides the Fields section when none is left.
  const filterList = () => {
    const query = search.value.trim().toLowerCase();
    let any = false;
    for (const entry of fieldEntries) {
      const visible = !query || entry.label.toLowerCase().includes(query);
      entry.element.hidden = !visible;
      any = any || visible;
    }
    fieldsSection.hidden = !any;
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
    // A query needs at least one column, so Apply stays off when the checked fields would leave none.
    const remaining = displayedColumns().length;
    const invalidAlias = displayedColumns().some((column) => aliasError(column) !== null);
    const hasChanges = hasStagedChanges();
    applyButton.disabled = !hasChanges || remaining === 0 || invalidAlias;
    applyButton.title = remaining === 0 ? "A query needs at least one column" : invalidAlias ? "Fix the alias names first" : "Apply relation changes";
    clearAll.disabled = displayedColumns().length === 0;
  }

  function hasStagedChanges(): boolean {
    const changes = stagedChanges();
    return changes.attach.length + changes.remove.length > 0 || orderChanged() || Object.keys(aliasChanges()).length > 0 || customChanged();
  }

  // True when the custom columns changed: a column was added, deleted, or shown or hidden. Apply then writes the whole grouping.
  const customChanged = (): boolean => builderStaged;

  // Unchecks every displayed field, on any path. The staged changes are written only by Apply.
  function clearAllFields(): void {
    for (const expression of displayedColumns()) setChecked(expression, false);
    render();
  }

  // Apply writes the staged checks, the displayed order, and the alias names in one change. The order uses the names after the renames.
  // Custom columns travel as the whole staged grouping; hidden ones stay in it, so their definitions are kept.
  function applyChanges(): void {
    if (!hasStagedChanges()) return;
    const changes = { ...stagedChanges(), aliases: aliasChanges(), order: displayedColumns().map(nameAfter) };
    const builder = customChanged() ? stagedBuilder : undefined;
    if (picker.onApply(builder === undefined ? changes : { ...changes, builder }) === false) return;
    popover.close();
  }

  // The path: earlier crumbs move the context straight back to their level. The current crumb is a dropdown of the relations under it,
  // so the next relation is picked from where the user is.
  const crumbsFor = (): HTMLElement[] => {
    const segments = state.context ? state.context.split(".") : [];
    const parts = [
      { label: picker.entityName, expression: null as string | null },
      ...segments.map((segment, index) => ({ label: segment, expression: segments.slice(0, index + 1).join(".") })),
    ];
    return parts.flatMap((part, index) => {
      const last = index === parts.length - 1;
      const item = last
        ? crumbMenu(part.label, part.expression)
        : button({
          className: "query-oquery-inline-relation-crumb",
          label: `Go to ${part.label}`,
          text: part.label,
          onClick: () => navigate(part.expression),
        });
      const color = picker.colorOf?.(part.expression);
      if (color) item.style.setProperty("--crumb-color", color);
      return index === 0 ? [item] : [el("span", "query-oquery-inline-relation-separator", "›"), item];
    });
  };

  // A relation's cardinality: a lookup (one parent row to one related row) or a collection (one row to many). Icons with a tooltip replace the ONE and MANY text.
  const cardinalityBadge = (cardinality: "ONE" | "MANY"): HTMLElement => {
    const isOne = cardinality === "ONE";
    const badge = el("span", "query-oquery-inline-relation-cardinality");
    badge.append(icon(isOne ? "lookup" : "collection", 12));
    badge.title = isOne ? "One related row (lookup)" : "Many related rows (collection)";
    badge.setAttribute("aria-label", badge.title);
    return badge;
  };

  const closeCrumbMenus = (except?: Element): void => {
    crumbs.querySelectorAll("details[open]").forEach((menu) => {
      if (menu !== except) menu.removeAttribute("open");
    });
  };

  // The relation rows under a context. A relation with relations under it opens a submenu beside its row, so a deeper path is one hover away.
  const relationRowsOf = (level: string | null): HTMLElement[] => {
    const relations = relationNodesOf(picker.children(level)).map(relationRow);
    return relations.length > 0 ? relations : [el("div", "query-oquery-inline-relation-crumb-empty", "No relations")];
  };

  const relationRow = (node: InlineRelationNode): HTMLElement => {
    const row = el("div", "query-oquery-inline-relation-crumb-row");
    const item = button({
      className: "query-oquery-inline-relation-crumb-item",
      label: `Open ${node.label}`,
      title: node.mapping ?? node.label,
      onClick: () => navigate(node.expression),
    });
    item.append(
      cardinalityBadge(node.side === "source" ? "ONE" : "MANY"),
      el("span", "query-oquery-inline-relation-name", node.label),
      el("span", "query-oquery-inline-relation-mapping", node.refEntity ?? ""),
    );
    row.append(item);
    if (relationNodesOf(picker.children(node.expression)).length === 0) return row;

    item.classList.add("has-submenu");
    item.setAttribute("aria-haspopup", "menu");
    const submenu = el("div", "query-oquery-inline-relation-submenu");
    submenu.setAttribute("role", "menu");
    // The submenu's rows are built on first open, so a deep tree costs only the levels the user reaches.
    let filled = false;
    const open = (): void => {
      if (!filled) {
        filled = true;
        submenu.replaceChildren(...relationRowsOf(node.expression));
      }
      row.classList.add("is-open");
      placeSubmenu(item, submenu);
    };
    row.append(submenu);
    row.addEventListener("pointerenter", open);
    row.addEventListener("pointerleave", () => row.classList.remove("is-open"));
    row.addEventListener("focusin", open);
    row.addEventListener("focusout", (event) => {
      if (!row.contains(event.relatedTarget as Node | null)) row.classList.remove("is-open");
    });
    return row;
  };

  // The submenu is fixed to the viewport, so the list's scroll does not clip it. It opens to the right of its row, or to the left when the right is
  // off screen. It stays inside the viewport on both edges, and its height is capped to the room below its top so it scrolls instead of overflowing.
  const placeSubmenu = (anchor: HTMLElement, submenu: HTMLElement): void => {
    const margin = 8;
    const rect = anchor.getBoundingClientRect();
    submenu.style.maxHeight = "";
    const width = submenu.offsetWidth;
    const height = submenu.offsetHeight;
    const flipped = rect.right + width > window.innerWidth - margin;
    const left = Math.max(margin, Math.min(flipped ? rect.left - width : rect.right, window.innerWidth - width - margin));
    const cap = parseFloat(getComputedStyle(submenu).maxHeight);
    const top = Math.max(margin, Math.min(rect.top, window.innerHeight - margin - Math.min(height, cap)));
    submenu.classList.toggle("is-left", flipped);
    submenu.style.left = `${left}px`;
    submenu.style.top = `${top}px`;
    submenu.style.maxHeight = `${Math.min(cap, window.innerHeight - margin - top)}px`;
  };

  const placeCrumbList = (anchor: HTMLElement, list: HTMLElement): void => {
    const margin = 8;
    const gap = 4;
    const rect = anchor.getBoundingClientRect();
    const width = list.offsetWidth;
    const height = list.offsetHeight;
    const below = rect.bottom + gap;
    const top = below + height <= window.innerHeight - margin ? below : rect.top - gap - height;
    list.style.left = `${Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))}px`;
    list.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - height - margin))}px`;
  };

  // The items are built when the menu opens, so they follow the grid's current context.
  const crumbMenu = (label: string, level: string | null): HTMLElement => {
    const menu = el("details", "query-oquery-inline-relation-crumb-menu");
    const summary = el("summary", "query-oquery-inline-relation-crumb is-current", label);
    summary.setAttribute("aria-current", "location");
    const list = el("div", "query-oquery-inline-relation-crumb-list");
    list.setAttribute("role", "menu");
    menu.append(summary, list);
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      closeCrumbMenus(menu);
      list.replaceChildren(...relationRowsOf(level));
      placeCrumbList(summary, list);
    });
    return menu;
  };

  // A group heading names the root entity or the relation path its fields come from. Its buttons collapse or remove the group.
  const groupHeading = (group: string, entries: Entry[]): HTMLElement => {
    const heading = el("div", "query-oquery-inline-relation-group-heading");
    const isRootGroup = group === "" || sameColumn(group, picker.entityName);
    const collapse = button({
      className: "button ghost query-oquery-inline-relation-group-collapse",
      label: `${collapsedGroups.has(group) ? "Expand" : "Collapse"} ${isRootGroup ? picker.entityName : group}`,
      iconName: "chevron-down",
      iconSize: 12,
    });
    const chevron = icon("chevron-down", 12);
    chevron.classList.add("query-oquery-inline-relation-group-chevron");
    const name = el("span", "query-oquery-inline-relation-group-name");
    if (!isRootGroup) {
      const isCollection = picker.masters?.collections.some((collection) => collection.path.toLowerCase() === group.toLowerCase()) ?? false;
      name.append(cardinalityBadge(isCollection ? "MANY" : "ONE"));
    }
    name.append(el("span", undefined, isRootGroup ? picker.entityName : group));
    collapse.replaceChildren(chevron);
    heading.append(collapse, name);
    if (!isRootGroup) {
      heading.append(button({
        className: "button ghost query-oquery-inline-relation-group-remove",
        label: `Remove all fields from ${group}`,
        iconName: "close",
        iconSize: 12,
        onClick: (event) => {
          event.stopPropagation();
          for (const entry of entries) setChecked(entry.label, false);
          render();
        },
      }));
    }
    return heading;
  };
  // Shows or hides a group's rows and its heading's state from the collapsed set.
  const applyGroupState = (heading: HTMLElement, entries: Entry[], group: string): void => {
    const collapsed = collapsedGroups.has(group);
    heading.classList.toggle("is-collapsed", collapsed);
    heading.setAttribute("aria-expanded", String(!collapsed));
    const collapse = heading.querySelector<HTMLButtonElement>(".query-oquery-inline-relation-group-collapse");
    if (collapse) {
      collapse.setAttribute("aria-label", `${collapsed ? "Expand" : "Collapse"} ${group === "" ? picker.entityName : group}`);
      collapse.title = collapse.getAttribute("aria-label")!;
    }
    for (const entry of entries) entry.element.hidden = collapsed;
  };
  // Collapses every group but `group`, so the popup shows only the master it was opened from.
  const expandOnly = (group: string): void => {
    collapsedGroups.clear();
    for (const column of displayedColumns()) collapsedGroups.add(groupOf(column));
    collapsedGroups.delete(group);
  };
  const groupNodes = (): HTMLElement[] => {
    const groups = new Map<string, Entry[]>();
    for (const entry of displayedEntries) {
      const group = groupOf(entry.label);
      groups.set(group, [...(groups.get(group) ?? []), entry]);
    }
    return [...groups].flatMap(([group, entries]) => {
      const heading = groupHeading(group, entries);
      heading.querySelector<HTMLButtonElement>(".query-oquery-inline-relation-group-collapse")!.addEventListener("click", () => {
        if (collapsedGroups.has(group)) collapsedGroups.delete(group);
        else collapsedGroups.add(group);
        applyGroupState(heading, entries, group);
      });
      applyGroupState(heading, entries, group);
      return [heading, ...entries.map((entry) => entry.element)];
    });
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

  // The field list is always open: it has no title or toggle, so the search and the list read as one block.
  const fieldsSection = el("div", "query-oquery-inline-relation-section");
  fieldsSection.append(fieldsList);
  let customPane: HTMLElement | null = null;
  const addCustom = button({
    className: "button query-oquery-inline-relation-add-custom",
    label: `Add custom field to ${picker.entityName}`,
    text: "Add custom field",
    iconName: "plus",
    iconSize: 12,
    onClick: () => showCustomEditor(),
  });
  function showCustomEditor(alias?: string): void {
    if (!customPane || !customEditor) return;
    customPane.hidden = false;
    fieldsPane.hidden = true;
    if (alias) customEditor.openEdit(alias);
    else customEditor.openAdd();
  }
  function showFields(): void {
    fieldsPane.hidden = false;
    if (customPane) customPane.hidden = true;
  }
  // Deletes a custom field at once: the grouping drops it and the grid requeries without it.
  function removeCustom(alias: string): void {
    if (!stagedBuilder) return;
    commitCustom(groupedBuilderOrNull(dropGroupedAliases(stagedBuilder, [alias])));
  }

  const searchRow = el("div", "query-oquery-inline-relation-search-row");
  searchRow.append(icon("search", 13), search);
  const fieldsPane = el("div", "query-oquery-inline-relation-pane");
  fieldsPane.append(searchRow, fieldsSection, addCustom);
  const leftPanel = el("div", "query-oquery-inline-relation-panel is-available-panel");
  leftPanel.append(crumbs);
  if (customEditor) {
    customPane = el("div", "query-oquery-inline-relation-pane");
    const customTitle = el("div", "query-oquery-inline-relation-custom-title", "Custom Field");
    customPane.append(customTitle, customEditor.element);
    customPane.hidden = true;
    leftPanel.append(fieldsPane, customPane);
  } else {
    leftPanel.append(fieldsPane);
  }

  const displayedCount = el("span", "query-oquery-inline-relation-count");
  const displayedEmpty = el("div", "query-oquery-inline-relation-empty", "No visible fields. Add fields from the left panel.");
  const displayedTitle = el("span", "query-oquery-inline-relation-section-title");
  displayedTitle.append(icon("eye", 13), el("span", "query-oquery-inline-relation-group", "Visible fields"));
  const displayedHead = el("div", "query-oquery-inline-relation-section-head");
  displayedHead.append(displayedTitle, displayedCount);
  const displayedFoot = el("div", "query-oquery-inline-relation-section-foot");
  displayedFoot.append(clearAll, cancelButton, applyButton);
  displayedSection.append(displayedHead, displayedEmpty, displayedList, displayedFoot);
  const rightPanel = el("div", "query-oquery-inline-relation-panel is-visible-panel");
  rightPanel.append(displayedSection);

  const splitPanel = el("div", "query-oquery-inline-relation-split");
  splitPanel.style.setProperty("--relation-right-width", `${rightPanelWidth}px`);
  // Dragging left widens the Visible fields panel. The popup is right-aligned, so it grows leftwards and the left panel keeps its width.
  const splitter = el("div", "query-oquery-inline-relation-splitter");
  splitter.setAttribute("role", "separator");
  splitter.setAttribute("aria-orientation", "vertical");
  splitter.setAttribute("aria-label", "Resize visible fields panel");
  splitter.tabIndex = 0;
  const setRightWidth = (width: number) => {
    rightPanelWidth = Math.min(RIGHT_PANEL_MAX, Math.max(RIGHT_PANEL_MIN, Math.round(width)));
    splitPanel.style.setProperty("--relation-right-width", `${rightPanelWidth}px`);
    popover.refresh();
  };
  splitter.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = rightPanelWidth;
    splitter.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent) => setRightWidth(startWidth - (moveEvent.clientX - startX));
    const stop = () => {
      splitter.removeEventListener("pointermove", move);
      splitter.removeEventListener("pointerup", stop);
      splitter.removeEventListener("pointercancel", stop);
    };
    splitter.addEventListener("pointermove", move);
    splitter.addEventListener("pointerup", stop);
    splitter.addEventListener("pointercancel", stop);
  });
  splitter.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setRightWidth(rightPanelWidth + (event.key === "ArrowLeft" ? 16 : -16));
  });
  splitPanel.append(leftPanel, splitter, rightPanel);
  // A press outside a crumb's dropdown, or Escape in the path, closes the open dropdown.
  splitPanel.addEventListener("pointerdown", (event) => {
    crumbs.querySelectorAll("details[open]").forEach((menu) => {
      if (!menu.contains(event.target as Node)) menu.removeAttribute("open");
    });
  });
  crumbs.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeCrumbMenus();
  });

  search.addEventListener("input", filterList);
  if (options.expandOnly !== undefined) expandOnly(options.expandOnly);
  render();
  popover.open(trigger, "Fields visibility", [splitPanel], trigger, picker.entityName, { alignRight: true, header: false, picker: "relations" });
  openPickers.set(popover, {
    list: fieldsList,
    refresh: (group?: string) => {
      if (group !== undefined) expandOnly(group);
      render();
    },
  });
}
