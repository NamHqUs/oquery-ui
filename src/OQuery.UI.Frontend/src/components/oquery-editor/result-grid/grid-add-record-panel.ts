// The Add new... panel under the root grid. Its title bar shows the entity name, the Required and Optional counts, and Insert.
// The body is one grid with the required fields first. Lookups (foreign keys) are picked from the master grid's lookup drawer.
// Typing only changes the draft; errors are checked on Insert and then as the user edits. The zone decides what to insert.
import { addRecordErrors, partitionAddRecordFields, validateAddRecordValue, type AddRecordDataType, type AddRecordField, type AddRecordValues } from "./grid-add-record";
import { buildDetailSection, type DetailSection } from "./grid-detail-section";
import { button, el, icon, type IconName } from "./grid-dom";

// The datatype icon, type name and placeholder shown for each field. A lookup has its own icon, name and placeholder.
const TYPE_BADGE: Record<AddRecordDataType, { icon: IconName; chip: string; placeholder: string }> = {
  text: { icon: "type", chip: "Text", placeholder: "Enter text" },
  number: { icon: "type-number", chip: "Number", placeholder: "Enter a number" },
  datetime: { icon: "type-datetime", chip: "Date", placeholder: "yyyy-mm-dd hh:mm" },
  boolean: { icon: "type-boolean", chip: "Yes / No", placeholder: "Choose True or False" },
};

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
    summary: `Add new record · Required ${required.length} · Optional ${optional.length}`,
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

  // A lookup value only comes from picking a row in the master grid's lookup drawer. The whole control opens it on click or Enter.
  const lookupPlaceholder = (field: AddRecordField): string => `Click to select ${field.lookup!.refEntity}`;

  const fieldRow = (field: AddRecordField): HTMLElement => {
    const badge = field.lookup ? { icon: "lookup" as IconName, chip: "Lookup", placeholder: lookupPlaceholder(field) } : TYPE_BADGE[field.dataType];
    const row = el("div", field.required ? "query-oquery-add-field is-required" : "query-oquery-add-field");
    row.dataset.field = field.name;
    row.dataset.control = field.lookup ? "lookup" : field.dataType;

    const head = el("div", "query-oquery-add-field-head");
    head.append(el("span", "query-oquery-add-label", field.name));

    const frame = el("div", field.lookup ? "query-oquery-add-control is-lookup" : "query-oquery-add-control");
    const prefix = el("span", "query-oquery-add-type");
    prefix.append(icon(badge.icon, 14));
    prefix.setAttribute("aria-hidden", "true");
    frame.append(prefix);

    if (field.dataType === "boolean" && !field.lookup) {
      const select = document.createElement("select");
      const blank = field.required ? badge.placeholder : "Not set (NULL)";
      select.append(optionOf("", blank), optionOf("true", "True"), optionOf("false", "False"));
      select.value = options.values[field.name] ?? "";
      select.addEventListener("change", () => setValue(field, select.value));
      inputs.set(field.name, select);
      frame.append(select);
    } else {
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = field.dataType === "number" ? "decimal" : "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.placeholder = badge.placeholder;
      input.setAttribute("aria-label", `${field.name} (${badge.chip})`);
      inputs.set(field.name, input);
      frame.append(input);
      if (field.lookup) {
        // A lookup value only comes from picking a row, so the input is read-only and shows `<key> - <cell value>`.
        input.readOnly = true;
        input.value = options.labels[field.name] ?? "";
        input.addEventListener("click", () => options.openLookup(field.name));
        input.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " " && event.key !== "ArrowDown") return;
          event.preventDefault();
          options.openLookup(field.name);
        });
        // A click on the frame's padding opens the drawer too, so the whole control is the target.
        frame.addEventListener("click", (event) => {
          if (event.target !== input) options.openLookup(field.name);
        });
        const chevron = el("span", "query-oquery-add-suffix");
        chevron.append(icon("chevron-down", 13));
        chevron.setAttribute("aria-hidden", "true");
        frame.append(chevron);
      } else {
        input.value = options.values[field.name] ?? "";
        input.addEventListener("input", () => setValue(field, input.value));
      }
    }
    const message = el("span", "query-oquery-add-message");
    message.setAttribute("aria-live", "polite");
    messages.set(field.name, message);
    rows.set(field.name, row);
    row.append(head, frame, message);
    return row;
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
  const grid = el("div", "query-oquery-add-grid");
  grid.append(...options.fields.map(fieldRow));
  form.append(grid, status);
  section.body.append(form);
  return section;
}
