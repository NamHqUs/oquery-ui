import { button, el } from "./grid-dom";
import type { GroupableField, InlineCollectionMasters } from "./grid-types";
import type { AggregateFunction, GridAggregate, GroupedBuilder } from "./grouped-builder";
import { groupedBuilderOrNull } from "./grouped-builder";

const FUNCTIONS: AggregateFunction[] = ["Count", "Sum", "Avg", "Min", "Max"];
const NUMERIC_FUNCTIONS = new Set<AggregateFunction>(["Sum", "Avg", "Min", "Max"]);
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

type AddState = { fn: AggregateFunction; field: string; distinct: boolean; condition: string; touched: boolean };

// The custom columns of the Fields visibility popup: aggregates of the scope the popup is on, and the root's computed columns.
// Edits are staged in a draft that survives scope changes; Apply sends the whole builder, so the query runs once.
export function createCustomColumnsEditor(options: {
  masters: InlineCollectionMasters;
  onApply: (builder: GroupedBuilder | null) => void;
}): CustomColumnsEditor {
  const draft: GroupedBuilder = structuredClone(options.masters.builder ?? { groupKeys: [], rootAggregates: [], collections: [] });
  const add: AddState = { fn: "Count", field: "", distinct: false, condition: "", touched: false };
  const computeState = { expression: "" };
  let scope: CustomScope | null = null;
  const aggregateElement = el("div", "query-oquery-inline-custom");
  const computedElement = el("div", "query-oquery-inline-custom");
  const emptyNote = (text: string): HTMLElement => el("div", "query-oquery-inline-relation-empty", text);

  const aggregatesOf = (path: string | null): GridAggregate[] => {
    if (path === null) return draft.rootAggregates;
    let node = draft.collections.find((candidate) => candidate.path === path);
    if (!node) {
      node = { path, aggregates: [], details: [] };
      draft.collections.push(node);
    }
    return node.aggregates;
  };

  const usedAliases = () => new Set([
    ...draft.rootAggregates.map((item) => item.alias),
    ...draft.collections.flatMap((node) => node.aggregates.map((item) => item.alias)),
    ...(draft.computed ?? []).map((item) => item.alias),
  ]);

  const problemOfAdd = (): string | null => {
    if (add.fn !== "Count" && !add.field) return "Choose a field.";
    if (add.distinct && !add.field) return "Distinct needs a field.";
    return null;
  };

  // Names are not typed here: a new aggregate takes a name from its function and field, unique in the builder. Its name is set with the Visible fields alias.
  const generatedName = (base: string): string => {
    const used = usedAliases();
    let name = base;
    for (let index = 2; used.has(name); index += 1) name = `${base}${index}`;
    return name;
  };

  const removeButton = (alias: string, onRemove: () => void): HTMLElement => button({
    className: "button ghost query-oquery-inline-group-remove",
    label: `Remove ${alias}`,
    iconName: "close",
    iconSize: 12,
    onClick: onRemove,
  });

  const aggregateRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("A lookup (ONE) relation has one row per parent, so aggregates count a collection. Open a collection (MANY) relation to add them.")];
    const aggregates = aggregatesOf(scope.path);
    const rows = aggregates.map((item, index) => {
      const row = el("div", "query-oquery-inline-custom-item");
      const text = el("div", "query-oquery-inline-custom-item-text");
      const signature = `${item.fn}(${item.distinct ? "distinct " : ""}${item.field ?? ""})`;
      text.append(el("code", "query-oquery-inline-custom-expr", signature), el("span", "query-oquery-inline-custom-alias", item.alias));
      if (item.condition) text.append(el("span", "query-oquery-inline-custom-where", `where ${item.condition}`));
      row.append(text, removeButton(item.alias, () => {
        aggregates.splice(index, 1);
        render();
      }));
      return row;
    });
    return [...rows, addRow(scope)];
  };

  const addRow = (current: CustomScope): HTMLElement => {
    const row = el("div", "query-oquery-inline-custom-form");
    const fnSelect = el("select");
    for (const fn of FUNCTIONS) fnSelect.append(new Option(fn, fn, false, fn === add.fn));
    fnSelect.setAttribute("aria-label", "Aggregate function");
    fnSelect.addEventListener("change", () => {
      add.fn = fnSelect.value as AggregateFunction;
      if (add.fn !== "Count") add.distinct = false;
      render();
    });

    const fieldSelect = el("select");
    fieldSelect.setAttribute("aria-label", "Aggregate field");
    if (add.fn === "Count") fieldSelect.append(new Option("(rows)", "", false, add.field === ""));
    const numeric = NUMERIC_FUNCTIONS.has(add.fn);
    const pickable = current.fields.filter((field) => !numeric || field.numeric);
    if (!pickable.some((field) => field.name === add.field)) add.field = add.fn === "Count" ? "" : pickable[0]?.name ?? "";
    for (const field of pickable) fieldSelect.append(new Option(field.name, field.name, false, field.name === add.field));
    fieldSelect.addEventListener("change", () => {
      add.field = fieldSelect.value;
      render();
    });

    const distinct = el("label", "query-oquery-inline-group-check");
    const distinctInput = el("input");
    distinctInput.type = "checkbox";
    distinctInput.checked = add.distinct;
    distinctInput.disabled = add.fn !== "Count" || !add.field;
    distinctInput.addEventListener("change", () => {
      add.distinct = distinctInput.checked;
    });
    distinct.append(distinctInput, el("span", undefined, "Distinct"));

    const conditionInput = el("input", "query-oquery-inline-group-condition");
    conditionInput.placeholder = "Where (optional), e.g. IsAbnormal = <True>";
    conditionInput.value = add.condition;
    conditionInput.setAttribute("aria-label", "Aggregate condition");
    conditionInput.addEventListener("input", () => {
      add.condition = conditionInput.value;
    });

    const line = el("div", "query-oquery-inline-custom-line");
    line.append(fnSelect, fieldSelect, distinct);
    row.append(line, conditionInput);
    // Any edit makes the form a pending aggregate, which Apply adds.
    row.addEventListener("change", () => {
      add.touched = true;
    });
    row.addEventListener("input", () => {
      add.touched = true;
    });
    return row;
  };

  // Computed root columns: an OQuery expression over the aggregates, such as a ratio. Only the root scope has them.
  const computedRows = (): HTMLElement[] => {
    if (!scope) return [emptyNote("Open the root entity to add computed fields.")];
    if (scope.path !== null) return [emptyNote("Computed fields belong to the root entity. Open the root to add one.")];
    const columns = draft.computed ?? [];
    const rows = columns.map((item, index) => {
      const row = el("div", "query-oquery-inline-custom-item");
      const text = el("div", "query-oquery-inline-custom-item-text");
      text.append(el("code", "query-oquery-inline-custom-expr", item.expression), el("span", "query-oquery-inline-custom-alias", item.alias));
      row.append(text, removeButton(item.alias, () => {
        columns.splice(index, 1);
        render();
      }));
      return row;
    });
    const expressionInput = el("input", "query-oquery-inline-group-condition");
    expressionInput.placeholder = "Expression, e.g. (100.0 * Abnormal) / NullIf(VisitCount, 0)";
    expressionInput.value = computeState.expression;
    expressionInput.setAttribute("aria-label", "Computed expression");
    expressionInput.addEventListener("input", () => {
      computeState.expression = expressionInput.value;
    });
    return [...rows, expressionInput];
  };

  // Apply first adds what the forms hold: an aggregate the user has filled in, and a computed expression. An incomplete aggregate stops Apply.
  const footerProblem = el("div", "query-oquery-inline-group-problem");
  const commitStaged = (): boolean => {
    footerProblem.textContent = "";
    if (scope && add.touched) {
      const problem = problemOfAdd();
      if (problem) {
        footerProblem.textContent = problem;
        return false;
      }
      const base = `${add.fn}${add.distinct && add.fn === "Count" ? "Distinct" : ""}${add.field ? `_${add.field}` : ""}`;
      aggregatesOf(scope.path).push({
        fn: add.fn,
        field: add.field || undefined,
        distinct: add.distinct && add.fn === "Count" ? true : undefined,
        condition: add.condition.trim() || undefined,
        alias: generatedName(base),
      });
    }
    if (scope?.path === null && computeState.expression.trim()) {
      draft.computed = [...(draft.computed ?? []), { expression: computeState.expression.trim(), alias: generatedName("Computed") }];
    }
    return true;
  };

  const applyElement = el("div", "query-oquery-inline-custom-apply");
  const apply = button({
    className: "button",
    label: "Apply custom columns",
    text: "Apply custom",
    onClick: () => {
      if (!commitStaged()) return;
      options.onApply(groupedBuilderOrNull(draft));
    },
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
        Object.assign(add, { fn: "Count", field: "", distinct: false, condition: "", touched: false });
        computeState.expression = "";
        footerProblem.textContent = "";
      }
      scope = next;
      render();
    },
  };
}
