import { button, el } from "./grid-dom";
import { menuSection } from "./grid-popover";
import type { GroupableField, InlineCollectionMasters } from "./grid-types";
import type { AggregateFunction, GridAggregate, GroupedBuilder } from "./grouped-builder";
import { groupedBuilderOrNull } from "./grouped-builder";

const FUNCTIONS: AggregateFunction[] = ["Count", "Sum", "Avg", "Min", "Max"];
const NUMERIC_FUNCTIONS = new Set<AggregateFunction>(["Sum", "Avg", "Min", "Max"]);
const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The scope the popup is on: the root entity (path null) or one collection relation.
export type CustomScope = { path: string | null; title: string; fields: GroupableField[] };

export type CustomColumnsEditor = {
  element: HTMLElement;
  setScope: (scope: CustomScope | null) => void;
};

type AddState = { fn: AggregateFunction; field: string; alias: string; distinct: boolean; condition: string };

// The custom columns of the Fields visibility popup: aggregates of the scope the popup is on, and the root's computed columns.
// Edits are staged in a draft that survives scope changes; Apply sends the whole builder, so the query runs once.
export function createCustomColumnsEditor(options: {
  masters: InlineCollectionMasters;
  onApply: (builder: GroupedBuilder | null) => void;
}): CustomColumnsEditor {
  const draft: GroupedBuilder = structuredClone(options.masters.builder ?? { groupKeys: [], rootAggregates: [], collections: [] });
  const add: AddState = { fn: "Count", field: "", alias: "", distinct: false, condition: "" };
  const computeState = { expression: "", alias: "" };
  let scope: CustomScope | null = null;
  const element = el("div", "query-oquery-inline-group-menu");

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
    if (!add.alias.trim()) return "Name the aggregate.";
    if (!ALIAS_PATTERN.test(add.alias)) return "Use letters, digits, and underscores.";
    if (usedAliases().has(add.alias)) return "That name is already used.";
    if (add.fn !== "Count" && !add.field) return "Choose a field.";
    if (add.distinct && !add.field) return "Distinct needs a field.";
    return null;
  };

  const removeButton = (alias: string, onRemove: () => void): HTMLElement => button({
    className: "button ghost query-oquery-inline-group-remove",
    label: `Remove ${alias}`,
    iconName: "close",
    iconSize: 12,
    onClick: onRemove,
  });

  const aggregateRows = (): HTMLElement[] => {
    if (!scope) return [];
    const aggregates = aggregatesOf(scope.path);
    const rows = aggregates.map((item, index) => {
      const row = el("div", "query-oquery-inline-group-row");
      const arguments_ = `${item.distinct ? "distinct " : ""}${item.field ?? ""}`;
      row.append(el("code", undefined, `${item.fn}(${arguments_})${item.condition ? ` where ${item.condition}` : ""} ${item.alias}`));
      row.append(removeButton(item.alias, () => {
        aggregates.splice(index, 1);
        render();
      }));
      return row;
    });
    return [menuSection(`Aggregates · ${scope.title}`, ...rows, addRow(scope))];
  };

  const addRow = (current: CustomScope): HTMLElement => {
    const row = el("div", "query-oquery-inline-group-add");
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

    const aliasInput = el("input", "query-oquery-inline-group-alias");
    aliasInput.placeholder = "Name";
    aliasInput.value = add.alias;
    aliasInput.setAttribute("aria-label", "Aggregate name");

    const problem = el("div", "query-oquery-inline-group-problem");
    const addButton = button({
      className: "button query-oquery-inline-group-add-button",
      label: "Add aggregate",
      text: "Add",
      disabled: problemOfAdd() !== null,
      onClick: () => {
        if (problemOfAdd() !== null) return;
        aggregatesOf(current.path).push({
          fn: add.fn,
          field: add.field || undefined,
          distinct: add.distinct && add.fn === "Count" ? true : undefined,
          condition: add.condition.trim() || undefined,
          alias: add.alias,
        });
        add.alias = "";
        add.distinct = false;
        add.condition = "";
        render();
      },
    });
    // The name is checked as the user types, so Add stays disabled until the aggregate is valid.
    aliasInput.addEventListener("input", () => {
      add.alias = aliasInput.value.trim();
      addButton.disabled = problemOfAdd() !== null;
      problem.textContent = problemOfAdd() ?? "";
    });

    row.append(fnSelect, fieldSelect, distinct, conditionInput, aliasInput, addButton, problem);
    return row;
  };

  // Computed root columns: an OQuery expression over the aggregates, such as a ratio. Only the root scope has them.
  const computedRows = (): HTMLElement[] => {
    if (!scope || scope.path !== null) return [];
    const columns = draft.computed ?? [];
    const rows = columns.map((item, index) => {
      const row = el("div", "query-oquery-inline-group-row");
      row.append(el("code", undefined, `${item.expression} ${item.alias}`));
      row.append(removeButton(item.alias, () => {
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
    const computedAlias = el("input", "query-oquery-inline-group-alias");
    computedAlias.placeholder = "Name";
    computedAlias.value = computeState.alias;
    computedAlias.setAttribute("aria-label", "Computed column name");
    computedAlias.addEventListener("input", () => {
      computeState.alias = computedAlias.value.trim();
    });
    const computeProblem = el("div", "query-oquery-inline-group-problem");
    const addComputed = button({
      className: "button query-oquery-inline-group-add-button",
      label: "Add computed column",
      text: "Add",
      onClick: () => {
        const problem = computeState.expression.trim() === ""
          ? "Write an expression."
          : !ALIAS_PATTERN.test(computeState.alias)
            ? "Name the column with letters, digits, and underscores."
            : usedAliases().has(computeState.alias)
              ? "That name is already used."
              : null;
        if (problem) {
          computeProblem.textContent = problem;
          return;
        }
        draft.computed = [...columns, { expression: computeState.expression.trim(), alias: computeState.alias }];
        computeState.expression = "";
        computeState.alias = "";
        render();
      },
    });
    const addRowElement = el("div", "query-oquery-inline-group-add");
    addRowElement.append(expressionInput, computedAlias, addComputed, computeProblem);
    return [menuSection("Computed columns · Root", ...rows, addRowElement)];
  };

  const footer = el("div", "query-oquery-inline-group-footer");
  const clear = button({
    className: "button ghost",
    label: "Clear custom columns of this scope",
    text: "Clear",
    onClick: () => {
      if (!scope) return;
      if (scope.path === null) {
        draft.rootAggregates = [];
        draft.computed = [];
      } else {
        const node = draft.collections.find((candidate) => candidate.path === scope?.path);
        if (node) node.aggregates = [];
      }
      render();
    },
  });
  const apply = button({
    className: "button",
    label: "Apply custom columns",
    text: "Apply",
    onClick: () => options.onApply(groupedBuilderOrNull(draft)),
  });
  footer.append(clear, apply);

  function render(): void {
    if (!scope) {
      element.replaceChildren(el("div", "query-oquery-inline-relation-empty", "Open the root entity or a collection relation to add custom columns."));
      return;
    }
    element.replaceChildren(...aggregateRows(), ...computedRows(), footer);
  }

  return {
    element,
    setScope: (next) => {
      scope = next;
      render();
    },
  };
}
