import { attachFieldSuggestions } from "./grid-field-suggest";
import { button, el, icon } from "./grid-dom";
import type { GroupableField } from "./grid-types";
import type { AggregateFunction, GridAggregate, GroupedBuilder } from "./grouped-builder";
import { aliasesOfBuilder, dropGroupedAliases, groupedBuilderOrNull, isGroupedHidden } from "./grouped-builder";

const FUNCTIONS: AggregateFunction[] = ["Count", "Sum", "Avg", "Min", "Max"];
export const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The scope the popup is on: the root entity (path null) or one collection relation.
export type CustomScope = { path: string | null; title: string; fields: GroupableField[] };

export type CustomColumnsEditor = {
  element: HTMLElement;
  aggregateElement: HTMLElement;
  computedElement: HTMLElement;
  // Apply and its problem message. The popup places it at the foot of the Custom fields tab, so it stays with the custom columns.
  applyElement: HTMLElement;
  setScope: (scope: CustomScope | null) => void;
  openAdd: () => void;
  openEdit: (alias: string) => void;
};

// What the aggregate form holds. Count reads `column` (empty counts rows); the other functions read `expression`.
export type AggregateForm = { fn: AggregateFunction; column: string; distinct: boolean; expression: string; condition: string };

type AddState = AggregateForm;

// The aggregate a form describes, without its alias, or the problem that stops Apply. Distinct applies to Count only.
export function aggregateOfForm(form: AggregateForm): { aggregate: Omit<GridAggregate, "alias"> } | { problem: string } {
  const condition = form.condition.trim() || undefined;
  if (form.fn === "Count") {
    if (form.distinct && !form.column) return { problem: "Distinct needs a column." };
    return { aggregate: { fn: "Count", field: form.column || undefined, distinct: form.distinct || undefined, condition } };
  }
  const expression = form.expression.trim();
  if (!expression) return { problem: "Enter an expression." };
  return { aggregate: { fn: form.fn, field: expression, condition } };
}

// The base of a generated name: the function, with Distinct for a distinct Count. Expressions never appear in names.
export function aliasBaseOf(aggregate: Pick<GridAggregate, "fn" | "distinct">): string {
  return `${aggregate.fn}${aggregate.distinct ? "Distinct" : ""}`;
}

// The custom columns of the Fields visibility popup: aggregates of the scope the popup is on, and the root's computed columns.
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
  const add: AddState = { fn: "Count", column: "", distinct: false, expression: "", condition: "" };
  const computeState = { expression: "" };
  // The form's kind: an aggregate of the popup's scope, or a computed root column.
  let formMode: "aggregate" | "computation" = "aggregate";
  // The field name is shared by both forms, so one input sits above the mode switch.
  const nameInput = el("input", "query-oquery-inline-custom-name");
  nameInput.type = "text";
  nameInput.placeholder = "Field name";
  nameInput.setAttribute("aria-label", "Custom field name");
  let scope: CustomScope | null = null;
  const aggregateElement = el("div", "query-oquery-inline-custom");
  const computedElement = el("div", "query-oquery-inline-custom");
  const element = el("div", "query-oquery-inline-custom-editor");
  // The field being edited, and the scope it belongs to (null for the root). Null alias means a new field.
  let editingAlias: string | null = null;
  let editingPath: string | null = null;
  const emptyNote = (text: string): HTMLElement => el("div", "query-oquery-inline-relation-empty", text);

  // The aggregates of a scope in a builder. A collection the builder lacks gets a node, so the caller can add to it.
  const aggregatesIn = (builder: GroupedBuilder, path: string | null): GridAggregate[] => {
    if (path === null) return builder.rootAggregates;
    let node = builder.collections.find((candidate) => candidate.path === path);
    if (!node) {
      node = { path, aggregates: [], details: [] };
      builder.collections.push(node);
    }
    return node.aggregates;
  };

  const aggregateRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("A lookup (ONE) relation has one row per parent, so aggregates count a collection. Open a collection (MANY) relation to add them.")];
    return [addRow(scope)];
  };

  const addRow = (current: CustomScope): HTMLElement => {
    const fieldNames = () => current.fields.map((field) => field.name);
    const row = el("div", "query-oquery-inline-custom-form");
    const fnSelect = el("select");
    for (const fn of FUNCTIONS) fnSelect.append(new Option(fn, fn, false, fn === add.fn));
    fnSelect.setAttribute("aria-label", "Aggregate function");
    fnSelect.addEventListener("change", () => {
      add.fn = fnSelect.value as AggregateFunction;
      if (add.fn !== "Count") add.distinct = false;
      render();
    });
    const line = el("div", "query-oquery-inline-custom-line");
    line.append(fnSelect);

    if (add.fn === "Count") {
      // Count reads a column, or rows when no column is picked.
      const columnSelect = el("select");
      columnSelect.setAttribute("aria-label", "Count column");
      columnSelect.append(new Option("(rows)", "", false, add.column === ""));
      if (add.column && !current.fields.some((field) => field.name === add.column)) add.column = "";
      for (const field of current.fields) columnSelect.append(new Option(field.name, field.name, false, field.name === add.column));
      columnSelect.addEventListener("change", () => {
        add.column = columnSelect.value;
        if (!add.column) add.distinct = false;
        render();
      });

      const distinct = el("label", "query-oquery-inline-group-check");
      const distinctInput = el("input");
      distinctInput.type = "checkbox";
      distinctInput.checked = add.distinct;
      distinctInput.disabled = !add.column;
      distinctInput.addEventListener("change", () => {
        add.distinct = distinctInput.checked;
      });
      distinct.append(distinctInput, el("span", undefined, "Distinct"));
      line.append(distinct);
      row.append(line, columnSelect);
    } else {
      // Sum, Avg, Min, and Max read an expression, such as Price * Quantity.
      const expressionInput = el("textarea", "query-oquery-inline-group-condition");
      expressionInput.rows = 2;
      expressionInput.placeholder = "Expression, e.g. Price * Quantity";
      expressionInput.value = add.expression;
      expressionInput.setAttribute("aria-label", "Aggregate expression");
      expressionInput.addEventListener("input", () => {
        add.expression = expressionInput.value;
      });
      row.append(line, expressionInput);
      attachFieldSuggestions(expressionInput, fieldNames);
    }

    const conditionInput = el("textarea", "query-oquery-inline-group-condition");
    conditionInput.rows = 2;
    conditionInput.placeholder = "Where (optional), e.g. IsAbnormal = <True>";
    conditionInput.value = add.condition;
    conditionInput.setAttribute("aria-label", "Aggregate condition");
    conditionInput.addEventListener("input", () => {
      add.condition = conditionInput.value;
    });
    row.append(conditionInput);
    attachFieldSuggestions(conditionInput, fieldNames);
    return row;
  };


  // Computed root columns: an OQuery expression over the aggregates, such as a ratio. Only the root scope has them.
  const computedRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("Open the root entity to add computed fields.")];
    if (scope.path !== null) return [emptyNote("Computed fields belong to the root entity. Open the root to add one.")];
    const expressionInput = el("textarea", "query-oquery-inline-group-condition");
    expressionInput.rows = 2;
    expressionInput.placeholder = "Expression, e.g. (100.0 * Abnormal) / NullIf(VisitCount, 0)";
    expressionInput.value = computeState.expression;
    expressionInput.setAttribute("aria-label", "Computed expression");
    expressionInput.addEventListener("input", () => {
      computeState.expression = expressionInput.value;
    });
    return [expressionInput];
  };

  // Apply custom stages what the forms hold: an aggregate the user has filled in, and a computed expression. An incomplete aggregate stops it.
  // Staged columns join the Visible fields section; the popup's Apply writes them to the query.
  const footerProblem = el("div", "query-oquery-inline-group-problem");
  // Add or Update stages the form of the active mode. The picker returns to the field list once the field is staged.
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
    if (formMode === "aggregate") {
      if (editingAlias === null && !scope) {
        footerProblem.textContent = "Open a collection (MANY) relation to add an aggregate.";
        return false;
      }
      const result = aggregateOfForm(add);
      if ("problem" in result) {
        footerProblem.textContent = result.problem;
        return false;
      }
      const path = editingAlias !== null ? editingPath : (scope?.path ?? null);
      aggregatesIn(next, path).push({ ...result.aggregate, alias: name, ...(hidden ? { hidden } : {}) });
    } else {
      if (editingAlias === null && scope?.path !== null) {
        footerProblem.textContent = "Computed fields belong to the root entity. Open the root to add one.";
        return false;
      }
      const expression = computeState.expression.trim();
      if (!expression) {
        footerProblem.textContent = "Enter an expression.";
        return false;
      }
      next.computed = [...(next.computed ?? []), { expression, alias: name, ...(hidden ? { hidden } : {}) }];
    }
    Object.assign(add, { fn: "Count", column: "", distinct: false, expression: "", condition: "" });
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
  const mode = el("div", "query-oquery-inline-custom-modes");
  const aggregateMode = button({ className: "button", text: "Aggregate", label: "Aggregate custom field", onClick: () => setMode("aggregate") });
  const computedMode = button({ className: "button", text: "Computation", label: "Computation custom field", onClick: () => setMode("computation") });
  mode.append(aggregateMode, computedMode);
  element.append(nameInput, mode, aggregateElement, computedElement, applyElement);

  function setMode(next: "aggregate" | "computation"): void {
    formMode = next;
    render();
  }

  function render(): void {
    aggregateElement.hidden = formMode !== "aggregate";
    computedElement.hidden = formMode !== "computation";
    aggregateMode.classList.toggle("is-selected", formMode === "aggregate");
    computedMode.classList.toggle("is-selected", formMode === "computation");
    aggregateElement.replaceChildren(...aggregateRows());
    computedElement.replaceChildren(...computedRows());
    apply.replaceChildren(icon("check", 12), editingAlias !== null ? "Update" : "Create");
  }

  // Opens the form on a new field, in Aggregate mode.
  function startAdd(): void {
    editingAlias = null;
    editingPath = null;
    formMode = "aggregate";
    footerProblem.textContent = "";
    Object.assign(add, { fn: "Count", column: "", distinct: false, expression: "", condition: "" });
    Object.assign(computeState, { expression: "" });
    nameInput.value = "";
    render();
  }

  // Opens the form on an existing custom field, in the mode that created it. Its owner is the scope it belongs to.
  function startEdit(alias: string): void {
    const current = options.builder();
    const computed = current?.computed?.find((item) => item.alias === alias);
    const owner = current?.collections.find((node) => node.aggregates.some((item) => item.alias === alias));
    const aggregate = current?.rootAggregates.find((item) => item.alias === alias) ?? owner?.aggregates.find((item) => item.alias === alias);
    editingAlias = alias;
    editingPath = owner ? owner.path : null;
    nameInput.value = alias;
    footerProblem.textContent = "";
    if (computed) {
      formMode = "computation";
      Object.assign(computeState, { expression: computed.expression });
    } else if (aggregate) {
      formMode = "aggregate";
      const isCount = aggregate.fn === "Count";
      Object.assign(add, {
        fn: aggregate.fn,
        column: isCount ? aggregate.field ?? "" : "",
        distinct: Boolean(aggregate.distinct),
        expression: isCount ? "" : aggregate.field ?? "",
        condition: aggregate.condition ?? "",
      });
    }
    render();
  }

  return {
    element,
    aggregateElement,
    computedElement,
    applyElement,
    setScope: (next) => {
      // A staged aggregate belongs to the scope it was typed in, so a change of scope clears it. Re-renders of the same scope keep it.
      if (next?.path !== scope?.path) {
        Object.assign(add, { fn: "Count", column: "", distinct: false, expression: "", condition: "", name: "" });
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
