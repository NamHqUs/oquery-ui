// The Add new... panel under the root grid. It shows the Required fields, then the Optional fields, one control per datatype.
// Typing only changes the draft; errors are checked on Insert and then as the user edits. The zone decides what to insert.
import type { QueryResult } from "../../../services/dynamic-query-service";
import type { LookupRowsQuery } from "../lookup-drawer";
import { addRecordErrors, partitionAddRecordFields, validateAddRecordValue, type AddRecordField, type AddRecordValues } from "./grid-add-record";
import { buildDetailSection, type DetailSection } from "./grid-detail-section";
import { button, el } from "./grid-dom";

const LOOKUP_PICK_SIZE = 20;
const LOOKUP_SEARCH_DELAY_MS = 250;

export type AddRecordPanelOptions = {
  entity: string;
  fields: AddRecordField[];
  // The draft, kept by the grid state. The panel writes typed text here; the zone clears it after an insert.
  values: AddRecordValues;
  height: number;
  requestLookupRows?: (entity: string, query: LookupRowsQuery, signal: AbortSignal) => Promise<QueryResult>;
  // Runs after the form passes validation. Resolves to an error message to show, or null once the row is inserted.
  onSubmit: (values: AddRecordValues) => Promise<string | null>;
  onResizeStart: (event: PointerEvent) => void;
  onClose: () => void;
};

function hintOf(field: AddRecordField): string {
  if (field.hasDefault) return field.defaultText !== null ? `Default: ${field.defaultText}` : "Set by the database";
  return field.required ? "Required" : "Blank saves NULL";
}

function optionOf(value: string, text: string): HTMLOptionElement {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = text;
  return option;
}

export function buildAddRecordPanel(options: AddRecordPanelOptions): DetailSection {
  const { required, optional } = partitionAddRecordFields(options.fields);
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
  const messages = new Map<string, HTMLElement>();
  const rows = new Map<string, HTMLElement>();
  const status = el("p", "query-oquery-add-status");
  status.setAttribute("role", "status");
  let showErrors = false;

  const section = buildDetailSection({
    kind: "add",
    title: "Add new record",
    summary: `${options.entity} · ${required.length} required, ${optional.length} optional`,
    ariaLabel: `Add new ${options.entity} record`,
    height: options.height,
    onResizeStart: options.onResizeStart,
    onClose: options.onClose,
  });

  // Shows the message for one field, and marks its input invalid so the state is visible without relying on colour alone.
  const renderMessage = (field: AddRecordField, message: string | null) => {
    messages.get(field.name)!.textContent = message ?? "";
    rows.get(field.name)!.classList.toggle("has-error", message !== null);
    inputs.get(field.name)!.setAttribute("aria-invalid", String(message !== null));
  };

  const setValue = (field: AddRecordField, raw: string) => {
    options.values[field.name] = raw;
    if (showErrors) renderMessage(field, validateAddRecordValue(field, raw));
  };

  const lookupControl = (field: AddRecordField, input: HTMLInputElement): { node: HTMLElement; picker: HTMLElement } => {
    const lookup = field.lookup!;
    const label = el("span", "query-oquery-add-lookup-label");
    const picker = el("div", "query-oquery-add-picker");
    picker.hidden = true;
    const filter = document.createElement("input");
    filter.type = "search";
    filter.placeholder = `Search ${lookup.refEntity}`;
    filter.setAttribute("aria-label", `Search ${lookup.refEntity}`);
    const list = el("div", "query-oquery-add-picker-list");
    list.setAttribute("role", "listbox");
    let controller: AbortController | undefined;
    let columns: string[] = [];
    let keyColumn: string | undefined;
    let searchTimer: number | undefined;

    // The first text column that is not the key is the one the search filters, so the user types what they can read.
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const display = columns.find((column) => column !== keyColumn);
      const search = filter.value.trim();
      const query: LookupRowsQuery = {
        page: 1,
        pageSize: LOOKUP_PICK_SIZE,
        columnFilters: search && display ? { [display]: search } : {},
        sorts: [],
      };
      list.textContent = "Loading…";
      const request = options.requestLookupRows;
      if (!request) {
        list.textContent = "Lookup is not available for this view.";
        return;
      }
      request(lookup.refEntity, query, controller.signal)
        .then((result) => {
          columns = result.columns;
          keyColumn = lookup.refKey ?? result.keyColumns?.[0] ?? result.columns[0];
          const keyIndex = result.columns.indexOf(keyColumn ?? "");
          list.replaceChildren(...result.rows.map((row) => {
            const key = keyIndex >= 0 ? row[keyIndex] ?? "" : "";
            const text = row.filter((_, index) => index !== keyIndex).map((cell) => cell ?? "NULL").join(" · ");
            const item = el("button", "query-oquery-add-picker-item", text || key);
            item.type = "button";
            item.setAttribute("role", "option");
            item.addEventListener("click", () => {
              input.value = key;
              setValue(field, key);
              label.textContent = text;
              picker.hidden = true;
            });
            return item;
          }));
          if (result.rows.length === 0) list.textContent = "No matching rows.";
        })
        .catch((error: unknown) => {
          if (controller?.signal.aborted) return;
          list.textContent = error instanceof Error ? error.message : "Unable to load the lookup entity.";
        });
    };

    filter.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(load, LOOKUP_SEARCH_DELAY_MS);
    });
    const toggle = button({
      className: "query-oquery-add-lookup-open",
      label: `Find ${lookup.refEntity}`,
      title: `Find ${lookup.refEntity}`,
      iconName: "search",
      iconSize: 13,
      onClick: () => {
        picker.hidden = !picker.hidden;
        if (picker.hidden) {
          controller?.abort();
          return;
        }
        filter.focus();
        load();
      },
    });
    picker.append(filter, list);
    const node = el("div", "query-oquery-add-lookup");
    node.append(input, toggle, label);
    return { node, picker };
  };

  const fieldRow = (field: AddRecordField): HTMLElement => {
    const row = el("div", field.required ? "query-oquery-add-field is-required" : "query-oquery-add-field");
    row.dataset.field = field.name;
    const label = el("span", "query-oquery-add-label", field.name);
    let control: HTMLElement;
    let picker: HTMLElement | undefined;
    if (field.dataType === "boolean" && !field.lookup) {
      const select = document.createElement("select");
      const blank = field.required ? "Choose…" : field.hasDefault ? "Default" : "Not set";
      select.append(optionOf("", blank), optionOf("true", "True"), optionOf("false", "False"));
      select.value = options.values[field.name] ?? "";
      select.addEventListener("change", () => setValue(field, select.value));
      inputs.set(field.name, select);
      control = select;
    } else {
      const input = document.createElement("input");
      input.type = field.dataType === "datetime" ? "datetime-local" : "text";
      input.inputMode = field.dataType === "number" ? "decimal" : "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.value = options.values[field.name] ?? "";
      input.addEventListener("input", () => setValue(field, input.value));
      inputs.set(field.name, input);
      if (field.lookup) {
        const lookup = lookupControl(field, input);
        control = lookup.node;
        picker = lookup.picker;
      } else {
        control = input;
      }
    }
    const message = el("span", "query-oquery-add-message");
    message.setAttribute("aria-live", "polite");
    messages.set(field.name, message);
    rows.set(field.name, row);
    row.append(label, control, el("span", "query-oquery-add-hint", hintOf(field)), message);
    if (picker) row.append(picker);
    return row;
  };

  const group = (title: string, fields: AddRecordField[]): HTMLElement | undefined => {
    if (fields.length === 0) return undefined;
    const node = el("section", "query-oquery-add-group");
    node.setAttribute("aria-label", title);
    const heading = el("h4", "query-oquery-add-heading", `${title} (${fields.length})`);
    const grid = el("div", "query-oquery-add-grid");
    grid.append(...fields.map(fieldRow));
    node.append(heading, grid);
    return node;
  };

  const save = async () => {
    showErrors = true;
    const errors = addRecordErrors(options.fields, options.values);
    for (const field of options.fields) renderMessage(field, errors[field.name] ?? null);
    const first = options.fields.find((field) => errors[field.name]);
    if (first) {
      inputs.get(first.name)?.focus();
      status.textContent = "Fix the highlighted fields.";
      return;
    }
    submit.disabled = true;
    status.textContent = "Inserting…";
    const error = await options.onSubmit(options.values);
    submit.disabled = false;
    if (error) {
      status.textContent = error;
      return;
    }
    // The row is in. The draft is cleared so the next row starts empty.
    showErrors = false;
    for (const field of options.fields) {
      inputs.get(field.name)!.value = "";
      renderMessage(field, null);
    }
    status.textContent = "Row inserted.";
  };

  const submit = el("button", "query-oquery-add-submit", "Insert");
  submit.type = "submit";
  const form = document.createElement("form");
  form.className = "query-oquery-add-form";
  form.noValidate = true;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void save();
  });
  const footer = el("div", "query-oquery-add-footer");
  footer.append(status, submit);
  form.append(group("Required", required) ?? el("div"), group("Optional", optional) ?? el("div"), footer);
  section.body.append(form);
  return section;
}
