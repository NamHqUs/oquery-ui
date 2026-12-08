// The Add new... panel under the root grid. Its head shows the entity name and Insert. The body has one note, then the Required and Optional groups, one control per datatype.
// Typing only changes the draft; errors are checked on Insert and then as the user edits. The zone decides what to insert.
import { addRecordErrors, partitionAddRecordFields, validateAddRecordValue, type AddRecordField, type AddRecordValues } from "./grid-add-record";
import { buildDetailSection, type DetailSection } from "./grid-detail-section";
import { button, el } from "./grid-dom";

const NOTE = "Blank saves NULL for an optional field without a default. A blank field with a database default uses that default.";

let groupCount = 0;

export type AddRecordPanelOptions = {
  entity: string;
  fields: AddRecordField[];
  // The draft, kept by the grid state. The panel writes typed text here; the zone clears it after an insert.
  values: AddRecordValues;
  // The text shown in a lookup field once a key is picked. Read-only lookup inputs display it; the key in `values` is what gets inserted.
  labels: Record<string, string>;
  height: number;
  // Opens the lookup drawer in pick mode for a foreign-key field. The zone writes the picked key into the draft.
  openLookup: (fieldName: string) => void;
  // Runs after the form passes validation. Resolves to an error message to show, or null once the row is inserted.
  onSubmit: (values: AddRecordValues) => Promise<string | null>;
  onResizeStart: (event: PointerEvent) => void;
  onClose: () => void;
};

function defaultPlaceholderOf(field: AddRecordField): string | undefined {
  if (!field.hasDefault) return undefined;
  return field.defaultText !== null ? `Default: ${field.defaultText}` : "Set by the database";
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

  const submit = button({
    className: "button primary query-oquery-add-submit",
    label: `Insert ${options.entity} record`,
    text: "Insert",
    onClick: () => void save(),
  });
  const section = buildDetailSection({
    kind: "add",
    title: options.entity,
    summary: "Add new record",
    ariaLabel: `Add new ${options.entity} record`,
    height: options.height,
    actions: [submit],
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

  // The lookup icon opens the master grid's lookup drawer in pick mode. The form itself has no search.
  const lookupButton = (field: AddRecordField): HTMLButtonElement => button({
    className: "query-oquery-add-lookup-open",
    label: `Find ${field.lookup!.refEntity}`,
    iconName: "lookup",
    iconSize: 13,
    onClick: () => options.openLookup(field.name),
  });

  const fieldRow = (field: AddRecordField): HTMLElement => {
    const row = el("div", field.required ? "query-oquery-add-field is-required" : "query-oquery-add-field");
    row.dataset.field = field.name;
    const label = el("span", "query-oquery-add-label", field.name);
    let control: HTMLElement;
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
      input.placeholder = defaultPlaceholderOf(field) ?? "";
      inputs.set(field.name, input);
      if (field.lookup) {
        // A lookup value only comes from picking a row, so the input is read-only and shows `<key> - <cell value>`.
        input.readOnly = true;
        input.value = options.labels[field.name] ?? "";
        control = el("div", "query-oquery-add-lookup");
        control.append(input, lookupButton(field));
      } else {
        input.value = options.values[field.name] ?? "";
        input.addEventListener("input", () => setValue(field, input.value));
        control = input;
      }
    }
    const message = el("span", "query-oquery-add-message");
    message.setAttribute("aria-live", "polite");
    messages.set(field.name, message);
    rows.set(field.name, row);
    row.append(label, control, message);
    return row;
  };

  // A group heading toggles its fields. Both groups start expanded.
  const group = (title: string, fields: AddRecordField[]): HTMLElement | undefined => {
    if (fields.length === 0) return undefined;
    groupCount += 1;
    const node = el("section", "query-oquery-add-group");
    const gridId = `query-oquery-add-group-${groupCount}`;
    const heading = el("button", "query-oquery-add-heading");
    heading.type = "button";
    heading.setAttribute("aria-expanded", "true");
    heading.setAttribute("aria-controls", gridId);
    heading.append(el("span", "query-oquery-add-heading-text", `${title} (${fields.length})`));
    const grid = el("div", "query-oquery-add-grid");
    grid.id = gridId;
    grid.append(...fields.map(fieldRow));
    heading.addEventListener("click", () => {
      const expanded = heading.getAttribute("aria-expanded") !== "true";
      heading.setAttribute("aria-expanded", String(expanded));
      grid.hidden = !expanded;
    });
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

  const form = document.createElement("form");
  form.className = "query-oquery-add-form";
  form.noValidate = true;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void save();
  });
  const note = el("p", "query-oquery-add-note", NOTE);
  form.append(note, group("Required", required) ?? el("div"), group("Optional", optional) ?? el("div"), status);
  section.body.append(form);
  return section;
}
