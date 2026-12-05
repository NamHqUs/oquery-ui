import { attachFieldSuggestions } from "./grid-field-suggest";
import { button, el, icon } from "./grid-dom";
import type { GroupableField } from "./grid-types";
import type { GroupedBuilder } from "./grouped-builder";
import { aliasesOfBuilder, dropGroupedAliases, groupedBuilderOrNull, isGroupedHidden } from "./grouped-builder";

export const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The scope the popup is on: the root entity (path null) or one collection relation.
export type CustomScope = { path: string | null; title: string; fields: GroupableField[] };

export type CustomColumnsEditor = {
  element: HTMLElement;
  computedElement: HTMLElement;
  // Apply and its problem message. The popup places it at the foot of the Custom fields tab, so it stays with the custom columns.
  applyElement: HTMLElement;
  setScope: (scope: CustomScope | null) => void;
  openAdd: () => void;
  openEdit: (alias: string) => void;
};

// The custom fields of the Fields visibility popup: computed columns of the scope the popup is on, the root or one collection.
// Edits are staged in a draft that survives scope changes; Apply sends the whole builder, so the query runs once.
export function createCustomColumnsEditor(options: {
  // The staged grouping: the committed one plus custom columns the popup has not applied yet. Null when nothing is grouped.
  builder: () => GroupedBuilder | null;
  // Receives the builder after a custom column is added, removed, or renamed. Nothing is posted until the popup's Apply.
  onStage: (builder: GroupedBuilder | null) => void;
  // Leaves the form for the field list. Discard clears the form first.
  onDiscard: () => void;
}): CustomColumnsEditor {
  // A copy of the staged builder, so an edit changes the copy before onStage takes it back.
  const draftNow = (): GroupedBuilder => structuredClone(options.builder() ?? { groupKeys: [], rootAggregates: [], collections: [] });
  const computeState = { expression: "" };
  // The field name sits above the expression.
  const nameInput = el("input", "query-oquery-inline-custom-name");
  nameInput.type = "text";
  nameInput.placeholder = "Field name";
  nameInput.setAttribute("aria-label", "Custom field name");
  let scope: CustomScope | null = null;
  const computedElement = el("div", "query-oquery-inline-custom");
  const element = el("div", "query-oquery-inline-custom-editor");
  // The field being edited, and the scope it belongs to (null for the root). Null alias means a new field.
  let editingAlias: string | null = null;
  let editingPath: string | null = null;
  const emptyNote = (text: string): HTMLElement => el("div", "query-oquery-inline-relation-empty", text);

  // Adds a computed field to a scope in a builder. A collection the builder lacks gets a node.
  const addComputed = (builder: GroupedBuilder, path: string | null, item: { expression: string; alias: string; hidden?: boolean }): void => {
    if (path === null) {
      builder.computed = [...(builder.computed ?? []), item];
      return;
    }
    let node = builder.collections.find((candidate) => candidate.path === path);
    if (!node) {
      node = { path, aggregates: [], details: [] };
      builder.collections.push(node);
    }
    node.computed = [...(node.computed ?? []), item];
  };

  // Computed fields are an OQuery expression. On a collection the expression reads the collection's fields without its path.
  const computedRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("A lookup (ONE) relation has one row per parent. Open an entity or a collection (MANY) relation to add a custom field.")];
    const expressionInput = el("textarea", "query-oquery-inline-group-condition");
    expressionInput.rows = 2;
    expressionInput.placeholder = scope.path === null
      ? "Expression, e.g. (100.0 * Abnormal) / NullIf(VisitCount, 0)"
      : "Expression, e.g. Avg(Salary).Round(2)";
    expressionInput.value = computeState.expression;
    expressionInput.setAttribute("aria-label", "Computed expression");
    expressionInput.addEventListener("input", () => {
      computeState.expression = expressionInput.value;
    });
    attachFieldSuggestions(expressionInput, () => scope?.fields.map((field) => field.name) ?? []);
    return [expressionInput];
  };

  // Apply custom stages the computed field the form holds. Staged columns join the Visible fields section; the popup's Apply writes them to the query.
  const footerProblem = el("div", "query-oquery-inline-group-problem");
  // Add or Update stages the form. The picker returns to the field list once the field is staged.
  const commitStaged = (): boolean => {
    footerProblem.textContent = "";
    const name = nameInput.value.trim();
    if (!name) {
      footerProblem.textContent = "Enter a field name.";
      return false;
    }
    if (!ALIAS_PATTERN.test(name)) {
      footerProblem.textContent = "Use letters, digits, and underscores.";
      return false;
    }
    let next = draftNow();
    // A new field waits in Fields until it is added to Visible fields. An update keeps its hidden state.
    const hidden = editingAlias === null || isGroupedHidden(next, editingAlias);
    if (editingAlias !== null) next = dropGroupedAliases(next, [editingAlias]);
    if (aliasesOfBuilder(next).some((alias) => alias.toLowerCase() === name.toLowerCase())) {
      footerProblem.textContent = "That name is already used.";
      return false;
    }
    if (!scope) {
      footerProblem.textContent = "Open an entity or a collection (MANY) relation to add a custom field.";
      return false;
    }
    const expression = computeState.expression.trim();
    if (!expression) {
      footerProblem.textContent = "Enter an expression.";
      return false;
    }
    // An update stays in the scope it was created in. A new field joins the scope the popup is on.
    addComputed(next, editingAlias !== null ? editingPath : scope.path, { expression, alias: name, ...(hidden ? { hidden } : {}) });
    Object.assign(computeState, { expression: "" });
    nameInput.value = "";
    editingAlias = null;
    editingPath = null;
    options.onStage(groupedBuilderOrNull(next));
    return true;
  };

  const applyElement = el("div", "query-oquery-inline-custom-apply");
  const apply = button({
    className: "button primary",
    label: "Create or update custom field",
    text: "Create",
    onClick: () => commitStaged(),
  });
  const discard = button({
    className: "button ghost query-oquery-inline-custom-discard",
    label: "Discard custom field changes",
    text: "Discard",
    onClick: () => {
      startAdd();
      options.onDiscard();
    },
  });
  applyElement.append(footerProblem, discard, apply);
  element.append(nameInput, computedElement, applyElement);

  function render(): void {
    computedElement.replaceChildren(...computedRows());
    apply.replaceChildren(icon("check", 12), editingAlias !== null ? "Update" : "Create");
  }

  // Opens the form on a new field.
  function startAdd(): void {
    editingAlias = null;
    editingPath = null;
    footerProblem.textContent = "";
    Object.assign(computeState, { expression: "" });
    nameInput.value = "";
    render();
  }

  // Opens the form on an existing custom field. Its owner is the scope it belongs to, the root or a collection.
  function startEdit(alias: string): void {
    const current = options.builder();
    const root = current?.computed?.find((item) => item.alias === alias);
    const owner = current?.collections.find((node) => node.computed?.some((item) => item.alias === alias));
    const item = root ?? owner?.computed?.find((candidate) => candidate.alias === alias);
    editingAlias = alias;
    editingPath = root || !owner ? null : owner.path;
    nameInput.value = alias;
    footerProblem.textContent = "";
    Object.assign(computeState, { expression: item?.expression ?? "" });
    render();
  }

  return {
    element,
    computedElement,
    applyElement,
    setScope: (next) => {
      // A staged expression belongs to the scope it was typed in, so a change of scope clears it. Re-renders of the same scope keep it.
      if (next?.path !== scope?.path) {
        computeState.expression = "";
        footerProblem.textContent = "";
      }
      scope = next;
      render();
    },
    openAdd: startAdd,
    openEdit: startEdit,
  };
}
