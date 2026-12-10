import { Fragment, useState } from "react";
import { useSelector } from "react-redux";
import Icon, { type IconName } from "../../shared/icon/icon";
import builtinFunctionCatalog from "../builtin-function-catalog.json";
import {
  BuiltinFunctionEntry,
  EditableFunctionArgument,
  EditableFunctionDefinition,
  EditableFunctionTemplate,
  emptyFunctionArgument,
  emptyFunctionTemplate,
  functionArgumentDataTypes,
  functionResultDataTypes,
  type FunctionResultDataType,
  functionApplyForValues,
  FunctionArgumentDataType,
  FunctionDatabaseType,
} from "../types";
import type { RootState } from "../../../store/store";
import "./function-detail.css";

type FunctionDetailProps = {
  draft: EditableFunctionDefinition | null;
  selectedName: string;
  canEdit: boolean;
  message: string;
  onDraftChange: (update: (current: EditableFunctionDefinition) => EditableFunctionDefinition) => void;
  onDeleteFunction: () => void;
  onNewFunction: () => void;
  onCancelNew: () => void;
  onApply: () => void;
  deleteDisabled: boolean;
  newFunctionDisabled: boolean;
  applyDisabled: boolean;
  isSaving: boolean;
};

const NAME_PLACEHOLDER = "Function Name";

const dataTypeIcons: Record<FunctionResultDataType, IconName> = {
  String: "type",
  Number: "type-number",
  Datetime: "type-datetime",
  Boolean: "type-boolean",
};

type FunctionArgumentPopoverProps = {
  onAdd: (argument: EditableFunctionArgument) => void;
};

// Hover or keyboard focus reveals the menu; the CSS handles visibility.
function FunctionArgumentPopover({ onAdd }: FunctionArgumentPopoverProps) {
  const [name, setName] = useState("");
  const [dataType, setDataType] = useState<FunctionArgumentDataType>("String");
  const trimmedName = name.trim();

  const addArgument = () => {
    if (!trimmedName) return;
    onAdd({ ...emptyFunctionArgument(), name: trimmedName, dataType });
    setName("");
  };

  return (
    <div className="function-args-popover">
      <button
        className="button secondary compact function-signature-add"
        type="button"
        title="Arguments"
        aria-label="Add argument"
      >
        +
      </button>
      <div className="function-args-menu">
        <span className="eyebrow">Argument</span>
        <div className="function-args-form">
          <label>
            Name
            <input
              aria-label="New argument name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addArgument();
                }
              }}
              placeholder="value"
            />
          </label>
          <label>
            Data type
            <select
              aria-label="New argument data type"
              value={dataType}
              onChange={(event) => setDataType(event.target.value as FunctionArgumentDataType)}
            >
              {functionArgumentDataTypes.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
          <button className="button primary compact" type="button" onClick={addArgument} disabled={!trimmedName}>
            Add
          </button>
        </div>
      </div>
    </div>
  );
}

type FunctionArgumentChipProps = {
  argument: EditableFunctionArgument;
  index: number;
  onChange: (argument: EditableFunctionArgument) => void;
  onRemove: () => void;
};

// Hovering an argument reveals its editor; the CSS handles visibility.
function FunctionArgumentChip({ argument, index, onChange, onRemove }: FunctionArgumentChipProps) {
  return (
    <div className="function-args-popover">
      <span className="function-signature-arg">{argument.name || `argument ${index + 1}`}</span>
      <div className="function-args-menu">
        <span className="eyebrow">Argument</span>
        <div className="function-args-form">
          <label>
            Name
            <input
              aria-label={`Name of argument ${index + 1}`}
              value={argument.name}
              onChange={(event) => onChange({ ...argument, name: event.target.value })}
              placeholder="value"
            />
          </label>
          <label>
            Data type
            <select
              aria-label={`Data type of argument ${index + 1}`}
              value={argument.dataType}
              onChange={(event) => onChange({ ...argument, dataType: event.target.value as FunctionArgumentDataType })}
            >
              {functionArgumentDataTypes.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
          <button className="button secondary compact" type="button" onClick={onRemove}>
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

export default function FunctionDetail({
  draft,
  selectedName,
  canEdit,
  message,
  onDraftChange,
  onDeleteFunction,
  onNewFunction,
  onCancelNew,
  onApply,
  deleteDisabled,
  newFunctionDisabled,
  applyDisabled,
  isSaving,
}: FunctionDetailProps) {
  const providers = useSelector((state: RootState) => state.database.providers);
  const updateDraft = (
    update: (current: EditableFunctionDefinition) => EditableFunctionDefinition,
  ) => onDraftChange(update);

  const updateTemplate = (
    index: number,
    update: (template: EditableFunctionTemplate) => EditableFunctionTemplate,
  ) => {
    updateDraft((current) => ({
      ...current,
      sqlTemplateRows: current.sqlTemplateRows.map((template, templateIndex) =>
        templateIndex === index ? update(template) : template,
      ),
    }));
  };

  const usedDatabaseTypes = new Set(draft?.sqlTemplateRows.map((template) => template.databaseType) || []);
  const availableDatabaseTypes = providers.filter((databaseType) =>
    !usedDatabaseTypes.has(databaseType),
  );
  const usage = (builtinFunctionCatalog as BuiltinFunctionEntry[]).find((entry) => entry.name === selectedName);
  const origin = !selectedName ? "New" : canEdit ? "Custom" : "Built-in";

  return (
    <div className="metadata-editor function-detail">
      <header className="function-detail-header" aria-label="Function definition details">
        <div className="function-detail-title">
          <span className="function-detail-icon" aria-hidden="true"><Icon name="function" size={18} /></span>
          <div className="function-detail-title-text">
            <div className="function-detail-name-row">
              <h3>{selectedName || (draft ? "New function" : "Select a function")}</h3>
              {draft && <span className={`function-origin-badge ${origin.toLowerCase()}`}>{origin}</span>}
            </div>
          </div>
        </div>
        {draft && !selectedName
          ? <div className="function-detail-actions">
              <button className="button secondary compact" type="button" onClick={onCancelNew} disabled={isSaving}>
                <Icon name="close" size={13} />
                Cancel
              </button>
              <button className="button primary compact" type="button" onClick={onApply} disabled={applyDisabled}>
                <Icon name="check" size={13} />
                Apply
              </button>
            </div>
          : <div className="function-detail-actions">
              {selectedName && canEdit && <button
                className="button danger compact function-detail-delete-button"
                type="button"
                onClick={onDeleteFunction}
                disabled={deleteDisabled}
              >
                <Icon name="trash" size={13} />
                Delete
              </button>}
              <button
                className="button primary compact function-detail-new-button"
                type="button"
                onClick={onNewFunction}
                disabled={newFunctionDisabled}
              >
                <Icon name="plus" size={13} />
                New
              </button>
            </div>}
      </header>
      {!draft
        ? <div className="metadata-empty">
            <Icon name="function" size={32} />
            <p>{message || "Select a function to view its definition."}</p>
          </div>
        : <div className="function-detail-body">
          {message && <p className="metadata-alert" role="alert">{message}</p>}
          <fieldset className="function-form" disabled={!canEdit || isSaving}>
        <section className="function-section function-signature" aria-label="General">
          <div className="function-section-head">
            <h4 className="eyebrow function-eyebrow">Definition</h4>
          </div>
          <div className="function-signature-row">
            <input
              aria-label="Function name"
              className="function-signature-name"
              style={{ minWidth: "6ch" }}
              value={draft.name}
              onChange={(event) => updateDraft((current) => ({ ...current, name: event.target.value }))}
              placeholder={NAME_PLACEHOLDER}
            />
            <span className="function-signature-punct">(</span>
            {draft.arguments.map((argument, index) => (
              <Fragment key={argument.id}>
                {index > 0 && <span className="function-signature-punct">,</span>}
                <FunctionArgumentChip
                  argument={argument}
                  index={index}
                  onChange={(next) => updateDraft((current) => ({
                    ...current,
                    arguments: current.arguments.map((item, itemIndex) => (itemIndex === index ? next : item)),
                  }))}
                  onRemove={() => updateDraft((current) => ({
                    ...current,
                    arguments: current.arguments.filter((_, itemIndex) => itemIndex !== index),
                  }))}
                />
              </Fragment>
            ))}
            {draft.arguments.length > 0 && <span className="function-signature-punct">,</span>}
            <FunctionArgumentPopover
              onAdd={(argument) => updateDraft((current) => ({
                ...current,
                arguments: [...current.arguments, argument],
              }))}
            />
            <span className="function-signature-punct">)</span>
            <span className="function-signature-arrow" aria-hidden="true">-&gt;</span>
            <div className="function-args-popover">
              <span className="function-signature-arg">{draft.resultType}</span>
              <div className="function-args-menu">
                <span className="eyebrow">Return type</span>
                <div className="function-type-list" role="group" aria-label="Result type">
                  {functionResultDataTypes.map((type) => (
                    <button
                      key={type}
                      type="button"
                      className={`function-type-option${type === draft.resultType ? " selected" : ""}`}
                      aria-pressed={type === draft.resultType}
                      onClick={() => updateDraft((current) => ({ ...current, resultType: type }))}
                    >
                      <Icon name={dataTypeIcons[type]} size={12} />
                      {type}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="function-section function-behavior" aria-label="Behavior">
        <div className="metadata-form-grid function-metadata-fields">
          <fieldset className="function-checkbox">
            <legend className="eyebrow">Applies to</legend>
            {functionApplyForValues.map(({ value, label }) => (
              <label key={label}>
                <input
                  type="checkbox"
                  checked={(draft.applyFor & value) === value}

                  onChange={(event) => updateDraft((current) => ({
                    ...current,
                    applyFor: event.target.checked
                      ? current.applyFor | value
                      : current.applyFor & ~value,
                  }))}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="function-description">
            Description
            <textarea
              rows={6}
              value={usage
                ? `${usage.description}\n\nExample:\n${usage.example.oquery}\n\nExplanation:\n${usage.example.explanation}`
                : draft.description}
              onChange={(event) => updateDraft((current) => ({ ...current, description: event.target.value }))}
              placeholder="What this function returns"
            />
          </label>
        </div>
        </section>

        <section className="function-section function-sql-template" aria-labelledby="function-sql-title">
          <div className="function-section-head">
            <div>
              <h4 id="function-sql-title" className="eyebrow function-eyebrow">Raw SQL Template</h4>
              <p className="function-section-hint">Use argument names or positions such as {"{value}"} or {"{1}"} as placeholders.</p>
            </div>
            <button
              className="button secondary compact"
              type="button"
              onClick={() => updateDraft((current) => ({
                ...current,
                sqlTemplateRows: [
                  ...current.sqlTemplateRows,
                  emptyFunctionTemplate(availableDatabaseTypes[0]),
                ],
              }))}
              disabled={!availableDatabaseTypes.length}
            >
              <Icon name="plus" size={13} /> Database type
            </button>
          </div>
          <div className="function-template-table-wrap">
            <table className="function-template-table">
              <thead>
                <tr>
                  <th scope="col">Database Type</th>
                  <th scope="col">Raw SQL Template</th>
                </tr>
              </thead>
              <tbody>
                {draft.sqlTemplateRows.map((template, index) => {
                  const otherDatabaseTypes = new Set(
                    draft.sqlTemplateRows
                      .filter((_, rowIndex) => rowIndex !== index)
                      .map((row) => row.databaseType),
                  );
                  return (
                    <tr key={template.id}>
                      <td>
                        <div className="template-dialect-control">
                          <select
                            aria-label={`Database type for template ${index + 1}`}
                            value={template.databaseType}
                            onChange={(event) => updateTemplate(index, (row) => ({
                              ...row,
                              databaseType: event.target.value as FunctionDatabaseType,
                            }))}
                          >
                            {providers
                              .filter((databaseType) =>
                                databaseType === template.databaseType || !otherDatabaseTypes.has(databaseType),
                              )
                              .map((databaseType) => (
                                <option key={databaseType} value={databaseType}>{databaseType}</option>
                              ))}
                          </select>
                          <button
                            className="icon-button subtle"
                            type="button"
                            title={`Remove ${template.databaseType} template`}
                            aria-label={`Remove ${template.databaseType} template`}
                            onClick={() => updateDraft((current) => ({
                              ...current,
                              sqlTemplateRows: current.sqlTemplateRows.filter((_, rowIndex) => rowIndex !== index),
                            }))}
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label={`Raw SQL template for ${template.databaseType}`}
                          value={template.rawSqlTemplate}
                          onChange={(event) => updateTemplate(index, (row) => ({
                            ...row,
                            rawSqlTemplate: event.target.value,
                          }))}
                          placeholder="LOWER({value})"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
          </fieldset>
        </div>}
    </div>
  );
}
