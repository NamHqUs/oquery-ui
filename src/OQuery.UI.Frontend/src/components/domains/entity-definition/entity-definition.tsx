import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../../shared/icon/icon";
import { MetadataEntity, type DomainRelation } from "../../domain-model";
import { EditableEntity } from "./types";
import FieldsDefinition from "./fields-definition/fields-definition";
import { isEntityNameMismatch } from "./schema-mismatch";
import type { DatabaseRelationship } from "../domain-wizard/wizard-draft";
import "./entity-definition.css";

type EntityDefinitionProps = {
  draft: EditableEntity | null;
  canEdit: boolean;
  message: string;
  messageKind?: "error" | "success";
  allEntities: MetadataEntity[];
  domainRelations: DomainRelation[];
  onDraftChange: (updater: (draft: EditableEntity) => EditableEntity) => void;
  onRelationsChange: (updater: (relations: DomainRelation[]) => DomainRelation[]) => void;
  databaseOptions?: string[];
  databaseTables?: DatabaseTableOption[];
  databaseRelationships?: DatabaseRelationship[] | null;
  selectedTable?: DatabaseTableOption;
  onSelectTable?: (table: DatabaseTableOption) => void;
  onSelectRawSql?: () => void;
  compact?: boolean;
  hideRelationNameColumns?: boolean;
};

export type DatabaseTableOption = {
  schema: string;
  name: string;
  isView?: boolean;
  columns: { name: string; dataType?: string; isPrimaryKey?: boolean; isNullable?: boolean; isIdentity?: boolean; defaultExpression?: string | null }[];
};

export default function EntityDefinition({
  draft,
  canEdit,
  message,
  messageKind = "error",
  allEntities,
  domainRelations,
  onDraftChange,
  onRelationsChange,
  databaseOptions = [],
  databaseTables = [],
  databaseRelationships = null,
  selectedTable,
  onSelectTable,
  onSelectRawSql,
  compact = false,
  hideRelationNameColumns = false,
}: EntityDefinitionProps) {
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [tableSearch, setTableSearch] = useState("");
  const tablePickerRef = useRef<HTMLDivElement>(null);
  const showRawSql = Boolean(draft?.isRawSql);
  const entityNameMismatch = !showRawSql && isEntityNameMismatch(draft?.name ?? "", selectedTable);

  const filteredTables = useMemo(() => {
    const query = tableSearch.trim().toLowerCase();
    return databaseTables.filter((table) =>
      `${table.schema} ${table.name}`.toLowerCase().includes(query),
    );
  }, [databaseTables, tableSearch]);

  useEffect(() => {
    function handleOutsidePointerDown(event: PointerEvent) {
      if (!tablePickerRef.current?.contains(event.target as Node)) {
        setTablePickerOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, []);

  return (
    <div className={`metadata-editor-content${compact ? " metadata-editor-compact" : ""}`}>
      {!draft
        ? <div className="metadata-empty">
            <Icon name="table" size={32} />
          </div>
        : <>
          {message && (
            <p className={`metadata-alert${messageKind === "success" ? " success" : ""}`} role="alert">
              {message}
            </p>
          )}
          <div className="metadata-form">
            <fieldset className="metadata-form-fieldset" disabled={!canEdit}>
        <div className="metadata-form-grid">
        <label>
          Entity name
          <input
            className={entityNameMismatch ? "schema-mismatch" : undefined}
            title={entityNameMismatch ? `Database table is "${selectedTable?.name}"` : undefined}
            spellCheck={false}
            value={draft.name}
            onChange={(event) =>
              onDraftChange((entity) => ({ ...entity, name: event.target.value }))
            }
            placeholder="e.g. Customers"
          />
        </label>
        {showRawSql ? (
          <label className="metadata-raw-sql-field">
            <span className="metadata-raw-sql-label">
              <span>SQL Statement</span>
              <button
                type="button"
                className="metadata-raw-sql-mode-button"
                onClick={() => {
                  // dbTable must be cleared too: toEditable falls back to dbTable, which would restore the raw SQL.
                  onDraftChange((entity) => ({ ...entity, isRawSql: false, dbTable: null, rawSql: "" }));
                }}
                aria-label="Switch to table selection"
                title="Switch to table selection"
              >
                <Icon name="table" size={14} />
              </button>
            </span>
            <textarea
              autoFocus
              rows={4}
              value={draft.rawSql}
              spellCheck={false}
              disabled={!canEdit}
              onChange={(event) =>
                onDraftChange((entity) => ({ ...entity, rawSql: event.target.value }))
              }
              placeholder="SELECT column1, column2 FROM table_name"
            />
          </label>
        ) : onSelectTable && (
          <div
            ref={tablePickerRef}
            className={`metadata-table-picker${tablePickerOpen ? " open" : ""}`}
          >
            <label>
              Table
              <button
                type="button"
                className="metadata-table-picker-trigger"
                onClick={() => setTablePickerOpen((open) => !open)}
                aria-expanded={tablePickerOpen}
              >
                <span>
                  {selectedTable
                    ? `${selectedTable.schema || "dbo"}.${selectedTable.name}`
                    : "Select a table"}
                </span>
              </button>
            </label>
            {tablePickerOpen && (
              <div
                className="metadata-dropdown-menu metadata-table-picker-menu"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setTablePickerOpen(false);
                  }
                }}
              >
                {!selectedTable && (
                  <button
                    type="button"
                    className="metadata-dropdown-item metadata-raw-sql-menu-item"
                    onClick={() => {
                      onDraftChange((entity) => ({ ...entity, isRawSql: true, dbTable: null }));
                      onSelectRawSql?.();
                      setTablePickerOpen(false);
                    }}
                  >
                    Raw SQL Statement
                  </button>
                )}
                <input
                  autoFocus
                  spellCheck={false}
                  value={tableSearch}
                  onChange={(event) => setTableSearch(event.target.value)}
                  placeholder="Select a table"
                  aria-label="Search database tables"
                />
                {filteredTables.map((table) => (
                  <button
                    type="button"
                    className="metadata-dropdown-item"
                    key={`${table.schema}.${table.name}`}
                    onClick={() => {
                      onSelectTable(table);
                      setTablePickerOpen(false);
                      setTableSearch("");
                    }}
                  >
                    <span>{table.name}</span>
                    <small>{table.schema || "Default schema"}</small>
                  </button>
                ))}
                {!filteredTables.length && <span className="metadata-table-picker-empty">No tables match your search.</span>}
              </div>
            )}
          </div>
        )}
        {!showRawSql && onSelectTable && (
          <label>
            Schema
            <input
              spellCheck={false}
              value={draft.schema}
              onChange={(event) =>
                onDraftChange((entity) => ({ ...entity, schema: event.target.value }))
              }
              placeholder="dbo"
            />
          </label>
        )}
        </div>

        <FieldsDefinition
          entity={draft}
          selectedTable={selectedTable}
          allowDataTypeEdit
          allEntities={allEntities}
          databaseTables={databaseTables}
          databaseRelationships={databaseRelationships}
          domainRelations={domainRelations}
          onChange={(fieldsUpdater) =>
            onDraftChange((entity) => ({
              ...entity,
              fields: fieldsUpdater(entity.fields),
            }))
          }
          onRelationsChange={onRelationsChange}
          hideRelationNameColumns={hideRelationNameColumns}
        />
            </fieldset>
          </div>
        </>}
    </div>
  );
}
