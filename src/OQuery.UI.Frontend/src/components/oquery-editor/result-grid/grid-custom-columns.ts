import { attachFieldSuggestions } from "./grid-field-suggest";
import { button, el } from "./grid-dom";
import type { GroupableField } from "./grid-types";
import type { AggregateFunction, GridAggregate, GroupedBuilder } from "./grouped-builder";
import { aliasesOfBuilder, groupedBuilderOrNull } from "./grouped-builder";

const FUNCTIONS: AggregateFunction[] = ["Count", "Sum", "Avg", "Min", "Max"];
export const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The scope the popup is on: the root entity (path null) or one collection relation.
export type CustomScope = { path: string | null; title: string; fields: GroupableField[] };

export type CustomColumnsEditor = {
  aggregateElement: HTMLElement;
  computedElement: HTMLElement;
  // Apply and its problem message. The popup places it at the foot of the Custom fields tab, so it stays with the custom columns.
  applyElement: HTMLElement;
  setScope: (scope: CustomScope | null) => void;
};

// What the aggregate form holds. Count reads `column` (empty counts rows); the other functions read `expression`.
export type AggregateForm = { fn: AggregateFunction; column: string; distinct: boolean; expression: string; condition: string };

type AddState = AggregateForm & { touched: boolean };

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
}): CustomColumnsEditor {
  // A copy of the staged builder, so an edit changes the copy before onStage takes it back.
  const draftNow = (): GroupedBuilder => structuredClone(options.builder() ?? { groupKeys: [], rootAggregates: [], collections: [] });
  const add: AddState = { fn: "Count", column: "", distinct: false, expression: "", condition: "", touched: false };
  const computeState = { expression: "" };
  let scope: CustomScope | null = null;
  const aggregateElement = el("div", "query-oquery-inline-custom");
  const computedElement = el("div", "query-oquery-inline-custom");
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

  // Names are not typed here: a new aggregate takes a name from its function, unique in the builder. Its name is set with the Visible fields alias.
  const generatedName = (base: string, builder: GroupedBuilder): string => {
    const used = new Set(aliasesOfBuilder(builder));
    let name = base;
    for (let index = 2; used.has(name); index += 1) name = `${base}${index}`;
    return name;
  };

  // A multi-line value is shown on one line; its full text is in the tooltip.
  const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ");

  const removeButton = (alias: string, onRemove: () => void): HTMLElement => button({
    className: "button ghost query-oquery-inline-group-remove",
    label: `Remove ${alias}`,
    iconName: "close",
    iconSize: 12,
    onClick: onRemove,
  });

  const aggregateRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("A lookup (ONE) relation has one row per parent, so aggregates count a collection. Open a collection (MANY) relation to add them.")];
    const next = draftNow();
    const aggregates = aggregatesIn(next, scope.path);
    const rows = aggregates.map((item, index) => {
      const row = el("div", "query-oquery-inline-custom-item");
      const text = el("div", "query-oquery-inline-custom-item-text");
      const signature = `${item.fn}(${item.distinct ? "distinct " : ""}${item.field ?? ""})`;
      const code = el("code", "query-oquery-inline-custom-expr", oneLine(signature));
      code.title = signature;
      text.append(code, el("span", "query-oquery-inline-custom-alias", item.alias));
      if (item.condition) {
        const where = el("span", "query-oquery-inline-custom-where", oneLine(`where ${item.condition}`));
        where.title = `where ${item.condition}`;
        text.append(where);
      }
      row.append(text, removeButton(item.alias, () => {
        aggregates.splice(index, 1);
        options.onStage(groupedBuilderOrNull(next));
      }));
      return row;
    });
    return [...rows, addRow(scope)];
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
      add.touched = true;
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
        add.touched = true;
        render();
      });

      const distinct = el("label", "query-oquery-inline-group-check");
      const distinctInput = el("input");
      distinctInput.type = "checkbox";
      distinctInput.checked = add.distinct;
      distinctInput.disabled = !add.column;
      distinctInput.addEventListener("change", () => {
        add.distinct = distinctInput.checked;
        add.touched = true;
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
        add.touched = true;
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
      add.touched = true;
    });
    row.append(conditionInput);
    attachFieldSuggestions(conditionInput, fieldNames);
    return row;
  };


  // Computed root columns: an OQuery expression over the aggregates, such as a ratio. Only the root scope has them.
  const computedRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("Open the root entity to add computed fields.")];
    if (scope.path !== null) return [emptyNote("Computed fields belong to the root entity. Open the root to add one.")];
    const next = draftNow();
    const columns = next.computed ?? [];
    const rows = columns.map((item, index) => {
      const row = el("div", "query-oquery-inline-custom-item");
      const text = el("div", "query-oquery-inline-custom-item-text");
      text.append(el("code", "query-oquery-inline-custom-expr", item.expression), el("span", "query-oquery-inline-custom-alias", item.alias));
      row.append(text, removeButton(item.alias, () => {
        columns.splice(index, 1);
        options.onStage(groupedBuilderOrNull(next));
      }));
      return row;
    });
    const expressionInput = el("textarea", "query-oquery-inline-group-condition");
    expressionInput.rows = 2;
    expressionInput.placeholder = "Expression, e.g. (100.0 * Abnormal) / NullIf(VisitCount, 0)";
    expressionInput.value = computeState.expression;
    expressionInput.setAttribute("aria-label", "Computed expression");
    expressionInput.addEventListener("input", () => {
      computeState.expression = expressionInput.value;
    });
    return [...rows, expressionInput];
  };

  // Apply custom stages what the forms hold: an aggregate the user has filled in, and a computed expression. An incomplete aggregate stops it.
  // Staged columns join the Visible fields section; the popup's Apply writes them to the query.
  const footerProblem = el("div", "query-oquery-inline-group-problem");
  const commitStaged = (): boolean => {
    footerProblem.textContent = "";
    const next = draftNow();
    let added = false;
    if (scope && add.touched) {
      const result = aggregateOfForm(add);
      if ("problem" in result) {
        footerProblem.textContent = result.problem;
        return false;
      }
      aggregatesIn(next, scope.path).push({ ...result.aggregate, alias: generatedName(aliasBaseOf(result.aggregate), next) });
      added = true;
    }
    if (scope?.path === null && computeState.expression.trim()) {
      next.computed = [...(next.computed ?? []), { expression: computeState.expression.trim(), alias: generatedName("Computed", next) }];
      added = true;
    }
    if (!added) return true;
    Object.assign(add, { fn: "Count", column: "", distinct: false, expression: "", condition: "", touched: false });
    computeState.expression = "";
    options.onStage(groupedBuilderOrNull(next));
    return true;
  };

  const applyElement = el("div", "query-oquery-inline-custom-apply");
  const apply = button({
    className: "button",
    label: "Apply custom columns",
    text: "Apply custom",
    onClick: () => commitStaged(),
  });
  applyElement.append(footerProblem, apply);

  function render(): void {
    aggregateElement.replaceChildren(...aggregateRows());
    computedElement.replaceChildren(...computedRows());
  }

  return {
    aggregateElement,
    computedElement,
    applyElement,
    setScope: (next) => {
      // A staged aggregate belongs to the scope it was typed in, so a change of scope clears it. Re-renders of the same scope keep it.
      if (next?.path !== scope?.path) {
        Object.assign(add, { fn: "Count", column: "", distinct: false, expression: "", condition: "", touched: false });
        computeState.expression = "";
        footerProblem.textContent = "";
      }
      scope = next;
      render();
    },
  };
}
