import { button, el, icon } from "./grid-dom";
import { defaultOperatorFor, formatColumnFilter, operatorsFor, parseColumnFilter, typeIconName } from "./grid-format";
import type { GridPopover } from "./grid-popover";

export type FilterField = { name: string; type: string };

export type FilterMenuRequest = {
  fields: FilterField[];
  applied: Record<string, string>;
  // Text filled in for some fields (from Ctrl+F). It replaces their applied filter in the draft; nothing applies until Apply.
  prefill?: Record<string, string>;
  showSearchBar: boolean;
  onToggleSearchBar: () => void;
  onApply: (filters: Record<string, string>) => void;
  // Ctrl+F: the first filled row's value is focused with its text selected, so the user can type over it.
  focusFirstPrefill?: boolean;
};

type FilterRow = {
  name: string;
  type: string;
  row: HTMLElement;
  operator: HTMLSelectElement;
  value: HTMLInputElement;
  remove: HTMLButtonElement;
  available: ReturnType<typeof operatorsFor>;
  readRow: () => void;
};

const LIST_OPERATORS = new Set(["IN", "NOT IN", "BETWEEN", "NOT BETWEEN"]);

// The Filters dropdown. It edits a draft: rows write the draft as the user types, and Apply (or Enter) commits it.
// Fields with a filter sort to the top; the rest keep grid order. A row whose list value cannot be read blocks Apply.
export function openFilterMenu(popover: GridPopover, trigger: HTMLElement, request: FilterMenuRequest): void {
  const draft: Record<string, string> = { ...request.applied, ...(request.prefill ?? {}) };
  const invalid = new Set<string>();

  const form = el("form", "query-oquery-inline-sort-menu query-oquery-inline-filters-menu");
  const search = el("input", "query-oquery-inline-sort-search");
  search.type = "search";
  search.placeholder = "Search fields";
  search.setAttribute("aria-label", "Search fields");
  const list = el("ul", "query-oquery-inline-filter-fields");
  const empty = el("li", "query-oquery-inline-menu-hint", "No matching fields");
  empty.hidden = true;
  const hint = el("p", "query-oquery-inline-filter-hint", "A quoted value is not closed. Close it with \" or >.");
  hint.hidden = true;
  hint.setAttribute("role", "alert");

  const rows: FilterRow[] = request.fields.map(({ name, type }) => {
    const available = operatorsFor(type);
    const row = el("li", "query-oquery-inline-filter-field");
    row.dataset.column = name;
    const typeBadge = el("span", "query-oquery-inline-field-type");
    typeBadge.append(icon(typeIconName(type), 13));
    typeBadge.title = type;
    typeBadge.setAttribute("aria-hidden", "true");
    const label = el("span", "query-oquery-inline-filter-field-name", name);
    const operator = el("select", "query-oquery-inline-filter-operator");
    operator.setAttribute("aria-label", `Filter operator for ${name}`);
    for (const option of available) {
      const item = el("option", undefined, option.short);
      item.value = option.symbol;
      item.title = option.label;
      operator.append(item);
    }
    const value = el("input", "query-oquery-inline-filter-value");
    value.type = "text";
    value.setAttribute("aria-label", `Filter value for ${name}`);
    const remove = button({
      className: "query-oquery-inline-filter-remove",
      label: `Remove ${name} filter`,
      iconName: "close",
      iconSize: 12,
      onClick: () => {
        delete draft[name];
        invalid.delete(name);
        sync();
      },
    });
    row.append(typeBadge, label, operator, value, remove);
    const current: FilterRow = { name, type, row, operator, value, remove, available, readRow: () => undefined };

    // Shows the draft's filter in the row's controls. A row with an unreadable value keeps what the user typed.
    const readRow = () => {
      if (invalid.has(name)) return;
      const existing = draft[name];
      const parsed = existing ? parseColumnFilter(existing) : { operator: defaultOperatorFor(type), operand: "" };
      operator.value = available.some((option) => option.symbol === parsed.operator) ? parsed.operator : available[0]!.symbol;
      value.value = existing ? parsed.operand : "";
      syncControls();
    };
    // Enables the value box only for operators that take one, and reads the row's controls into the draft.
    const syncControls = () => {
      const needsValue = available.find((option) => option.symbol === operator.value)?.needsValue ?? true;
      value.disabled = !needsValue;
      value.placeholder = !needsValue
        ? "No value needed"
        : LIST_OPERATORS.has(operator.value) ? "a, b or \"a, b\"" : type === "Boolean" ? "true or false" : "Value";
    };
    const writeRow = () => {
      syncControls();
      try {
        const text = formatColumnFilter(operator.value, value.value);
        invalid.delete(name);
        if (text) draft[name] = text;
        else delete draft[name];
      } catch {
        invalid.add(name);
      }
      row.classList.toggle("is-invalid", invalid.has(name));
      hint.hidden = invalid.size === 0;
      refreshActions();
    };
    operator.addEventListener("change", writeRow);
    value.addEventListener("input", writeRow);
    current.readRow = readRow;
    return current;
  });

  // Rebuilds the list order and each row from the draft. Used when the draft changes outside a row (remove, clear all).
  const sync = () => {
    const filtered = rows.filter((item) => draft[item.name] !== undefined);
    const unfiltered = rows.filter((item) => draft[item.name] === undefined);
    for (const item of rows) {
      item.readRow();
      item.row.classList.toggle("is-filtered", draft[item.name] !== undefined);
      item.remove.disabled = draft[item.name] === undefined && !invalid.has(item.name);
    }
    for (const item of [...filtered, ...unfiltered]) list.insertBefore(item.row, empty);
    refreshActions();
  };

  // Keeps the search box's filter over the list and the Clear all / Apply buttons in step with the draft.
  const refreshActions = () => {
    clearAll.disabled = Object.keys(draft).length === 0 && invalid.size === 0;
  };

  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  search.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    for (const item of rows) {
      item.row.hidden = query !== "" && !item.name.toLowerCase().includes(query);
      if (!item.row.hidden) matches += 1;
    }
    empty.hidden = matches > 0;
  });

  // The bottom bar: a switch for the header search bar on the left; Clear all (text action) and Apply (primary, Enter) on the right.
  const showBar = el("button", "query-oquery-inline-filters-toggle");
  showBar.type = "button";
  showBar.setAttribute("aria-label", "Show search bar");
  showBar.setAttribute("aria-pressed", String(request.showSearchBar));
  showBar.append(el("span", "query-oquery-inline-filters-toggle-label", "Show search bar"), el("span", "query-oquery-inline-filters-switch"));
  showBar.addEventListener("click", () => {
    popover.close();
    request.onToggleSearchBar();
  });
  const clearAll = el("button", "query-oquery-inline-filters-clear", "Clear all");
  clearAll.type = "button";
  clearAll.setAttribute("aria-label", "Clear all filters");
  clearAll.addEventListener("click", () => {
    for (const name of Object.keys(draft)) delete draft[name];
    invalid.clear();
    sync();
  });
  const apply = el("button", "query-oquery-inline-filters-apply");
  apply.type = "submit";
  apply.setAttribute("aria-label", "Apply filters");
  apply.append(el("span", undefined, "Apply"), el("kbd", "query-oquery-inline-filters-kbd", "Enter"));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (invalid.size > 0) {
      hint.hidden = false;
      return;
    }
    popover.close();
    request.onApply(Object.fromEntries(Object.entries(draft).filter(([, text]) => text !== "")));
  });

  const endActions = el("div", "query-oquery-inline-filters-footer-end");
  endActions.append(clearAll, apply);
  const footer = el("div", "query-oquery-inline-filters-footer");
  footer.append(showBar, endActions);
  form.append(search, list, hint, footer);
  list.append(empty);
  sync();
  popover.open(trigger, "Filters", [form], trigger, undefined, { header: false });
  const prefilled = request.focusFirstPrefill ? rows.find((item) => request.prefill?.[item.name] !== undefined) : undefined;
  if (prefilled && !prefilled.value.disabled) {
    prefilled.value.focus({ preventScroll: true });
    prefilled.value.select();
  } else {
    search.focus({ preventScroll: true });
  }
}
