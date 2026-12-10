import { Fragment, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import Icon, { type IconName } from "../../../shared/icon/icon";
import { fieldConstraints, orientRelation, type DomainRelation, type MetadataEntity } from "../../domain-model";
import { buildFieldRelationRows, columnKey, fieldColumn, type FieldRelationRow, type RelationPairCell } from "../field-relation-rows";
import { EditableEntity, EditableField, emptyField, pluralize, singularize, toAbstractDataType, updateRelationSide } from "../types";
import { getFieldSchemaMismatch, isRelationColumnMismatch, isRelationMissingFromDatabase, type ForeignKeySide } from "../schema-mismatch";
import type { DatabaseRelationship } from "../../domain-wizard/wizard-draft";
import "./fields-definition.css";

const dataTypes = ["String", "Number", "Boolean", "Datetime"];
const dataTypeIcons: Record<string, IconName> = {
  String: "type",
  Number: "type-number",
  Boolean: "type-boolean",
  Datetime: "type-datetime",
};

function getDataTypeIcon(dataType: string) {
  const normalized = dataType.trim().toLowerCase();
  if (normalized === "number" || normalized === "numeric") return dataTypeIcons.Number;
  if (normalized === "boolean" || normalized === "bool" || normalized === "bit") return dataTypeIcons.Boolean;
  if (normalized === "datetime" || normalized === "datetime2" || normalized === "date" || normalized === "time" || normalized === "timestamp") {
    return dataTypeIcons.Datetime;
  }
  return dataTypeIcons[normalized === "string" ? "String" : dataType] || dataTypeIcons.String;
}

type Side = "source" | "target";
type DatabaseTable = {
  schema: string;
  name: string;
  columns: { name: string; dataType?: string; isPrimaryKey?: boolean }[];
};
type PickerPlacement = { left: number; width: number; anchorY: number; flipUp: boolean };
type EntityPicker = PickerPlacement & { key: string; pair: RelationPairCell; anchor: HTMLElement };
type ColumnPicker = PickerPlacement & {
  key: string;
  pair: RelationPairCell;
  field: "local" | "ref";
  options: string[];
  value: string;
  anchor: HTMLElement;
  multiple?: boolean;
};

const pickerMenuMaxHeight = 240;
const lookupExcludedDataTypes = new Set(["boolean", "datetime"]);

function measurePicker(trigger: HTMLElement, minWidth: number): PickerPlacement {
  const rect = trigger.getBoundingClientRect();
  const flipUp = rect.bottom + pickerMenuMaxHeight + 4 > window.innerHeight;
  return { left: rect.left, width: Math.max(rect.width, minWidth), anchorY: flipUp ? rect.top : rect.bottom, flipUp };
}

function placementStyle(picker: PickerPlacement): CSSProperties {
  return {
    left: picker.left,
    width: picker.width,
    ...(picker.flipUp
      ? { bottom: window.innerHeight - picker.anchorY + 4 }
      : { top: picker.anchorY + 4 }),
  };
}

function oppositeSide(side: Side): Side {
  return side === "source" ? "target" : "source";
}

// Returns the key columns as seen from `side`; "from" is this side's column list.
function sideKeys(relation: DomainRelation, side: Side) {
  return side === "source"
    ? { from: relation.sourceFields, to: relation.targetFields }
    : { from: relation.targetFields, to: relation.sourceFields };
}

function nameOnSide(relation: DomainRelation, side: Side) {
  return side === "source" ? relation.sourceRelationName : relation.targetRelationName;
}

// rawSql is also filled from dbTable for table-backed entities (see toEditable), so the isRawSql flag is the only reliable signal.
function isRawSqlEntity(entity: { isRawSql?: boolean }) {
  return entity.isRawSql === true;
}

// Closes an open picker on outside pointer, scroll, or resize. The close callback is read through a ref so the listeners are only re-bound when the anchor changes.
function useDismissOnOutside(anchor: HTMLElement | null, menuRef: RefObject<HTMLDivElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!anchor) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || anchor?.contains(target)) return;
      closeRef.current();
    }
    function closeOnScroll(event: Event) {
      if (menuRef.current?.contains(event.target as Node)) return;
      closeRef.current();
    }
    function closeOnResize() {
      closeRef.current();
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("scroll", closeOnScroll, true);
    window.addEventListener("resize", closeOnResize);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("scroll", closeOnScroll, true);
      window.removeEventListener("resize", closeOnResize);
    };
  }, [anchor, menuRef]);
}

type FieldsDefinitionProps = {
  entity: EditableEntity;
  selectedTable?: DatabaseTable;
  allowDataTypeEdit?: boolean;
  allEntities: MetadataEntity[];
  databaseTables: DatabaseTable[];
  databaseRelationships: DatabaseRelationship[] | null;
  domainRelations: DomainRelation[];
  onChange: (updater: (fields: EditableEntity["fields"]) => EditableEntity["fields"]) => void;
  onRelationsChange: (updater: (relations: DomainRelation[]) => DomainRelation[]) => void;
  // SQL mode hides the Relation and To.Relation name columns; relations are identified by their key columns there.
  hideRelationNameColumns?: boolean;
};

export default function FieldsDefinition({
  entity,
  selectedTable,
  allowDataTypeEdit = false,
  allEntities,
  databaseTables,
  databaseRelationships,
  domainRelations,
  onChange,
  onRelationsChange,
  hideRelationNameColumns = false,
}: FieldsDefinitionProps) {
  const fields = entity.fields;
  const selectedTableColumns = selectedTable?.columns ?? [];
  const schemaChecked = Boolean(selectedTable) && !isRawSqlEntity(entity);
  const [draggedFieldIndex, setDraggedFieldIndex] = useState<number | null>(null);
  const [dropTargetFieldIndex, setDropTargetFieldIndex] = useState<number | null>(null);
  const [openDataTypeIndex, setOpenDataTypeIndex] = useState<number | null>(null);
  const [columnPickerOpen, setColumnPickerOpen] = useState(false);
  const [collectionsCollapsed, setCollectionsCollapsed] = useState(false);
  const [selectedColumnNames, setSelectedColumnNames] = useState<string[]>([]);
  const [columnMenuPosition, setColumnMenuPosition] = useState({ top: 0, left: 0 });
  const [entityPicker, setEntityPicker] = useState<EntityPicker | null>(null);
  const [columnPicker, setColumnPicker] = useState<ColumnPicker | null>(null);
  const schemaButtonRef = useRef<HTMLButtonElement>(null);
  const schemaMenuRef = useRef<HTMLDivElement>(null);
  const entityMenuRef = useRef<HTMLDivElement>(null);
  const columnMenuRef = useRef<HTMLDivElement>(null);
  const pickerTriggerRefs = useRef<Record<string, HTMLElement | null>>({});

  const columnsByName = new Map(selectedTableColumns.map((column) => [column.name.trim().toLowerCase(), column]));
  const existingFieldColumns = new Set(fields.map((field) => columnKey(fieldColumn(field))).filter(Boolean));
  const availableSchemaColumns = selectedTableColumns.filter((column) =>
    !existingFieldColumns.has(column.name.trim().toLowerCase()),
  );
  // Primary keys are listed first (stable order). Row field indexes are mapped back to the draft order so edits still target the right field.
  const displayOrder = fields
    .map((_, index) => index)
    .sort((a, b) => Number(isPrimaryKeyField(fields[b]!)) - Number(isPrimaryKeyField(fields[a]!)) || a - b);
  const rows = buildFieldRelationRows(
    displayOrder.map((index) => ({ ...fields[index]!, isPrimaryKey: isPrimaryKeyField(fields[index]!) })),
    entity.name,
    domainRelations,
  ).map((row) => (row.kind === "field" ? { ...row, fieldIndex: displayOrder[row.fieldIndex]! } : row));
  const firstCollectionRowKey = rows.find((row) => row.kind === "collection")?.key;
  const lastPrimaryKeyRow = rows.filter((row) => row.kind === "field" && row.primaryKey).at(-1);
  // The Collections bar lives in the last primary-key row's trailing cell when that row has no relation;
  // otherwise it falls back to its own row (before the first collection, or at the end without a key).
  const collectionBarHostKey = lastPrimaryKeyRow && !lastPrimaryKeyRow.pair ? lastPrimaryKeyRow.key : undefined;
  const collectionHeaderAnchorKey = firstCollectionRowKey ?? rows[rows.length - 1]?.key;
  const collectionCount = new Set(rows.flatMap((row) => row.kind === "collection" ? [row.pair.relationKey] : [])).size;
  const lookupCount = new Set(rows.flatMap((row) => row.pair?.side === "source" ? [row.pair.relationKey] : [])).size;

  useDismissOnOutside(entityPicker?.anchor ?? null, entityMenuRef, () => setEntityPicker(null));
  useDismissOnOutside(columnPicker?.anchor ?? null, columnMenuRef, () => setColumnPicker(null));

  useEffect(() => {
    function handleOutsidePointerDown(event: PointerEvent) {
      const target = event.target as Element;
      if (!target.closest(".field-data-type-picker")) {
        setOpenDataTypeIndex(null);
      }
      if (
        !schemaMenuRef.current?.contains(target)
        && !schemaButtonRef.current?.contains(target)
      ) {
        setColumnPickerOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, []);

  function isRawSqlField(field: EditableField) {
    if (!selectedTableColumns.length) {
      return field.isRawSql ?? false;
    }
    const column = columnKey(fieldColumn(field));
    return column ? !columnsByName.has(column) : field.isRawSql ?? false;
  }

  function getDatabaseColumn(field: EditableField) {
    return columnsByName.get(columnKey(fieldColumn(field)));
  }

  // The saved draft may not keep key flags, so the live table column is also consulted.
  function isPrimaryKeyField(field: EditableField) {
    return field.isPrimaryKey === true || getDatabaseColumn(field)?.isPrimaryKey === true;
  }

  // Primary keys and boolean/datetime fields cannot be the local side of a lookup.
  function canAddLookup(field: EditableField) {
    if (isPrimaryKeyField(field)) return false;
    const dataType = toAbstractDataType(getDatabaseColumn(field)?.dataType || field.dataType, field.name);
    return !lookupExcludedDataTypes.has(dataType.trim().toLowerCase());
  }

  // Lists the physical or raw-SQL columns of an entity, used by the relation column pickers.
  function columnsForEntity(entityName: string): string[] {
    if (entityName === entity.name) {
      if (isRawSqlEntity(entity)) {
        return fields.map(fieldColumn).filter(Boolean);
      }
      if (selectedTable) {
        return selectedTable.columns.map((column) => column.name);
      }
    }

    const other = allEntities.find((candidate) => candidate.name === entityName);
    if (!other) return [];
    if (isRawSqlEntity(other)) {
      return other.fields.map(fieldColumn).filter(Boolean);
    }
    return databaseTableFor(other)?.columns.map((column) => column.name) || [];
  }

  // A collection selects at most one column per primary key of its TO.ENTITY; an unknown key count means no cap.
  function collectionKeyLimit(entityName: string): number {
    if (entityName === entity.name) {
      const count = fields.filter(isPrimaryKeyField).length;
      return count > 0 ? count : Infinity;
    }
    const other = allEntities.find((candidate) => candidate.name === entityName);
    if (!other) return Infinity;
    const dbPrimaryKeys = databaseTableFor(other)?.columns.filter((column) => column.isPrimaryKey === true).length ?? 0;
    const count = dbPrimaryKeys || other.fields.filter((field) => field.isPrimaryKey === true).length;
    return count > 0 ? count : Infinity;
  }

  function databaseTableFor(other: MetadataEntity) {
    return databaseTables.find((candidate) =>
      candidate.name.trim().toLowerCase() === other.name.trim().toLowerCase()
      && (!other.schema || other.schema === "dbo"
        || candidate.schema.trim().toLowerCase() === other.schema.trim().toLowerCase()),
    );
  }

  function dbTableTooltipFor(entityName: string): string | undefined {
    const table = allEntities.find((candidate) => candidate.name === entityName)?.dbTable?.trim();
    return table && table !== entityName ? `Database table is ${table}` : undefined;
  }

  // A related entity is missing from the database when its table is not in the loaded schema.
  function isRelatedEntityMissingFromDatabase(entityName: string): boolean {
    if (!entityName || entityName === entity.name || databaseTables.length === 0) return false;
    const other = allEntities.find((candidate) => candidate.name === entityName);
    if (!other || isRawSqlEntity(other)) return false;
    return !databaseTableFor(other);
  }

  // The database table a relation side reads from; an empty table name means it cannot be resolved and is not checked.
  function foreignKeySide(entityName: string, columns: string[]): ForeignKeySide {
    const unresolved: ForeignKeySide = { table: "", columns };
    if (entityName === entity.name) {
      if (isRawSqlEntity(entity) || !selectedTable) return unresolved;
      return { schema: selectedTable.schema, table: selectedTable.name, columns };
    }
    const other = allEntities.find((candidate) => candidate.name === entityName);
    if (!other || isRawSqlEntity(other)) return unresolved;
    const table = databaseTableFor(other);
    return table ? { schema: table.schema, table: table.name, columns } : unresolved;
  }

  // A relation is missing when the database has no foreign key for its columns; the lookup side holds the key.
  function isRelationMissing(relationIndex: number): boolean {
    const relation = orientRelation(domainRelations[relationIndex]!);
    return isRelationMissingFromDatabase(
      foreignKeySide(relation.sourceEntity, relation.sourceFields),
      foreignKeySide(relation.targetEntity, relation.targetFields),
      databaseRelationships,
    );
  }

  function moveField(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= fields.length || toIndex >= fields.length) {
      return;
    }
    onChange((prevFields) => {
      const nextFields = [...prevFields];
      const [moved] = nextFields.splice(fromIndex, 1);
      nextFields.splice(toIndex, 0, moved);
      return nextFields;
    });
  }

  // Reordering stays inside one primary-key group so primary keys remain at the top.
  function canReorder(fromIndex: number, toIndex: number) {
    return fromIndex !== toIndex
      && fromIndex >= 0 && toIndex >= 0
      && fromIndex < fields.length && toIndex < fields.length
      && isPrimaryKeyField(fields[fromIndex]!) === isPrimaryKeyField(fields[toIndex]!);
  }

  // Renaming a field's column also rewrites this entity's key columns in relations, so lookups keep pointing at the field.
  function renameKeyInRelations(oldKey: string, newKey: string) {
    const oldNormalized = columnKey(oldKey);
    if (!oldNormalized || oldNormalized === columnKey(newKey)) return;
    const swap = (items: string[]) => items.map((item) => columnKey(item) === oldNormalized ? newKey : item);
    onRelationsChange((prev) => prev.map((relation) => {
      let next = relation;
      if (relation.sourceEntity === entity.name) next = { ...next, sourceFields: swap(next.sourceFields) };
      if (relation.targetEntity === entity.name) next = { ...next, targetFields: swap(next.targetFields) };
      return next;
    }));
  }

  function updateField(index: number, update: (field: EditableField) => EditableField) {
    const before = fields[index];
    if (!before) return;
    const after = update(before);
    onChange((prevFields) =>
      prevFields.map((field, fieldIndex) =>
        fieldIndex === index ? update(field) : field,
      ),
    );
    renameKeyInRelations(fieldColumn(before), fieldColumn(after));
  }

  function updateRelation(relationIndex: number, update: (relation: DomainRelation) => DomainRelation) {
    onRelationsChange((prev) => prev.map((relation, index) =>
      index === relationIndex ? update(orientRelation(relation)) : relation,
    ));
  }

  function addLookupForField(field: EditableField) {
    onRelationsChange((prev) => [
      ...prev,
      {
        sourceEntity: entity.name,
        sourceRelationName: "",
        sourceFields: [fieldColumn(field)],
        targetEntity: "",
        targetRelationName: "",
        targetFields: [""],
      },
    ]);
  }

  // This entity is the referenced (target) side, so the picked entity fills sourceEntity and the key column stays here.
  function addCollectionRelation() {
    const primaryKey = fields.find(isPrimaryKeyField);
    setCollectionsCollapsed(false);
    onRelationsChange((prev) => [
      ...prev,
      {
        sourceEntity: "",
        sourceRelationName: "",
        sourceFields: [""],
        targetEntity: entity.name,
        targetRelationName: "",
        targetFields: [primaryKey ? fieldColumn(primaryKey) : ""],
      },
    ]);
  }

  function removeRelation(relationIndex: number) {
    setEntityPicker(null);
    onRelationsChange((prev) => prev.filter((_, index) => index !== relationIndex));
  }

  // Picking the other entity also fills empty names on both sides, so a relation is complete after one edit.
  function selectReferenceEntity(pair: RelationPairCell, entityName: string) {
    setEntityPicker(null);
    if (pair.refEntity === entityName) return;
    updateRelation(pair.relationIndex, (relation) => {
      const otherSide = oppositeSide(pair.side);
      const thisName = pair.name.trim() ? pair.name : singularize(entityName);
      const otherName = nameOnSide(relation, otherSide).trim()
        ? nameOnSide(relation, otherSide)
        : entity.name.trim() ? pluralize(entity.name.trim()) : "";
      const withEntity = updateRelationSide(relation, pair.side, {
        name: thisName,
        refEntity: entityName,
        toFields: sideKeys(relation, pair.side).from.map(() => ""),
      });
      return updateRelationSide(withEntity, otherSide, { name: otherName });
    });
  }

  function renameThisSide(pair: RelationPairCell, name: string) {
    updateRelation(pair.relationIndex, (relation) => updateRelationSide(relation, pair.side, { name }));
  }

  function renameOtherSide(pair: RelationPairCell, name: string) {
    updateRelation(pair.relationIndex, (relation) => updateRelationSide(relation, oppositeSide(pair.side), { name }));
  }

  function setPairColumn(pair: RelationPairCell, field: "local" | "ref", column: string) {
    updateRelation(pair.relationIndex, (relation) => {
      const keys = sideKeys(relation, pair.side);
      const replaceAt = (items: string[]) => items.map((item, index) => index === pair.pairIndex ? column : item);
      return updateRelationSide(relation, pair.side, {
        fromFields: field === "local" ? replaceAt(keys.from) : keys.from,
        toFields: field === "ref" ? replaceAt(keys.to) : keys.to,
      });
    });
  }

  // A collection's To.Column list is multi-select. Each selected column is one key pair, so the local side grows in step.
  function selectedCollectionColumns(pair: RelationPairCell): string[] {
    const relation = domainRelations[pair.relationIndex];
    return relation ? sideKeys(orientRelation(relation), "target").to : [];
  }

  function toggleCollectionColumn(pair: RelationPairCell, column: string) {
    updateRelation(pair.relationIndex, (relation) => {
      const keys = sideKeys(relation, "target");
      const index = keys.to.indexOf(column);
      const limit = collectionKeyLimit(pair.refEntity);
      if (index < 0 && keys.to.filter(Boolean).length >= limit) {
        // A single-key entity swaps its one column; a multi-key entity ignores columns beyond its key count.
        if (limit !== 1) return relation;
        return updateRelationSide(relation, "target", { fromFields: keys.from.slice(0, 1), toFields: [column] });
      }
      if (index < 0) {
        // A new collection starts with one empty key slot; fill it so the local key pair keeps its primary key.
        const emptyIndex = keys.to.indexOf("");
        if (emptyIndex >= 0) {
          return updateRelationSide(relation, "target", {
            fromFields: keys.from,
            toFields: keys.to.map((item, itemIndex) => itemIndex === emptyIndex ? column : item),
          });
        }
        // Each added column gets its own key pair; with a single primary key, that key is the default local side.
        const primaryKeys = fields.filter(isPrimaryKeyField);
        const defaultKey = primaryKeys.length === 1 ? fieldColumn(primaryKeys[0]!) : "";
        return updateRelationSide(relation, "target", {
          fromFields: [...keys.from, defaultKey],
          toFields: [...keys.to, column],
        });
      }
      if (keys.to.length === 1) return relation;
      return updateRelationSide(relation, "target", {
        fromFields: keys.from.filter((_, itemIndex) => itemIndex !== index),
        toFields: keys.to.filter((_, itemIndex) => itemIndex !== index),
      });
    });
  }

  function removeKeyPair(pair: RelationPairCell) {
    updateRelation(pair.relationIndex, (relation) => {
      const keys = sideKeys(relation, pair.side);
      return updateRelationSide(relation, pair.side, {
        fromFields: keys.from.filter((_, index) => index !== pair.pairIndex),
        toFields: keys.to.filter((_, index) => index !== pair.pairIndex),
      });
    });
  }

  function toggleEntityPicker(pair: RelationPairCell, trigger: HTMLElement) {
    const key = `entity:${pair.relationKey}`;
    const placement = measurePicker(trigger, 200);
    setEntityPicker((current) => current?.key === key ? null : { ...placement, key, pair, anchor: trigger });
  }

  function toggleColumnPicker(pair: RelationPairCell, field: "local" | "ref", options: string[], trigger: HTMLElement) {
    const key = `column:${pair.relationKey}-${pair.pairIndex}-${field}`;
    const placement = measurePicker(trigger, 0);
    const value = field === "local" ? pair.localColumn : pair.refColumn;
    setColumnPicker((current) => current?.key === key ? null : { ...placement, key, pair, field, options, value, anchor: trigger });
  }

  function toggleCollectionPicker(pair: RelationPairCell, options: string[], trigger: HTMLElement) {
    const key = `collection:${pair.relationKey}`;
    const placement = measurePicker(trigger, 0);
    setColumnPicker((current) => current?.key === key ? null : {
      ...placement,
      key,
      pair,
      field: "ref",
      options,
      value: "",
      anchor: trigger,
      multiple: true,
    });
  }

  function closeColumnPicker() {
    setColumnPickerOpen(false);
    setSelectedColumnNames([]);
  }

  function addSchemaFields() {
    const selectedColumns = availableSchemaColumns.filter((column) =>
      selectedColumnNames.includes(column.name),
    );
    onChange((prevFields) => [
      ...prevFields,
      ...selectedColumns
        .map((column) => ({
          ...emptyField(),
          name: column.name,
          dbColumn: column.name,
          dataType: toAbstractDataType(column.dataType, column.name),
          isRawSql: false,
        })),
    ]);
    setColumnPickerOpen(false);
    setSelectedColumnNames([]);
  }

  function removeField(index: number) {
    onChange((prevFields) => prevFields.filter((_, fieldIndex) => fieldIndex !== index));
  }

  function renderFieldCells(field: EditableField, index: number, span: number) {
    const primaryKey = isPrimaryKeyField(field);
    const column = getDatabaseColumn(field);
    const schemaMismatch = getFieldSchemaMismatch(field, column, schemaChecked);
    const required = field.isRequired === true;
    const dataTypeText = toAbstractDataType(getDatabaseColumn(field)?.dataType || field.dataType, field.name);
    return (
      <>
        <td rowSpan={span} className="field-drag-cell">
          {primaryKey
            ? <span className="field-pk-icon" title="Primary key" aria-label="Primary key"><Icon name="key" size={14} /></span>
            : <span
            className="field-row-drag-handle"
            draggable
            title="Drag to reorder"
            aria-label="Drag to reorder"
            onDragStart={(event) => {
              setDraggedFieldIndex(index);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(index));
              event.dataTransfer.setData("application/x-field-index", String(index));
            }}
            onDragEnd={() => {
              setDraggedFieldIndex(null);
              setDropTargetFieldIndex(null);
            }}
          >
            <svg
              className="icon"
              width={14}
              height={14}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="9" cy="5" r="1" fill="currentColor" />
              <circle cx="9" cy="12" r="1" fill="currentColor" />
              <circle cx="9" cy="19" r="1" fill="currentColor" />
              <circle cx="15" cy="5" r="1" fill="currentColor" />
              <circle cx="15" cy="12" r="1" fill="currentColor" />
              <circle cx="15" cy="19" r="1" fill="currentColor" />
            </svg>
          </span>}
        </td>
        <td rowSpan={span} className={schemaMismatch.name ? "schema-mismatch" : undefined} title={schemaMismatch.name ? column?.name : undefined}>
          <input
            className={`field-name-input${primaryKey ? " primary-key" : ""}`}
            spellCheck={false}
            value={field.name}
            onChange={(event) => updateField(index, (current) => ({ ...current, name: event.target.value }))}
            placeholder="Field name"
          />
        </td>
        <td rowSpan={span} className="field-fit">
          {!isRawSqlField(field)
            ? <span className="field-column-label">{fieldColumn(field)}</span>
            : <div className="field-source-cell">
            <input
              className="field-raw-input"
              spellCheck={false}
              value={field.dbColumn ?? ""}
              onChange={(event) => {
                const dbColumn = event.target.value;
                updateField(index, (current) => ({
                  ...current,
                  dbColumn,
                  isRawSql: Boolean(dbColumn.trim() || current.name.trim())
                    && !columnsByName.has((dbColumn.trim() || current.name.trim()).toLowerCase()),
                  dataType: columnsByName.has((dbColumn.trim() || current.name.trim()).toLowerCase())
                    ? toAbstractDataType(
                        columnsByName.get((dbColumn.trim() || current.name.trim()).toLowerCase())?.dataType,
                        current.name,
                      )
                    : current.dataType,
                }));
              }}
              placeholder="SQL expression"
            />
          </div>}
        </td>
        <td rowSpan={span} className={`field-fit${schemaMismatch.dataType ? " schema-mismatch" : ""}`} title={schemaMismatch.dataType ? dataTypeText : undefined}>
          {allowDataTypeEdit || isRawSqlField(field)
            ? <div className="field-data-type-picker">
                <button
                  className="field-data-type-trigger"
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openDataTypeIndex === index}
                  aria-label={`Data type: ${field.dataType || "String"}`}
                  onClick={() => setOpenDataTypeIndex((current) => current === index ? null : index)}
                >
                  <Icon name={getDataTypeIcon(field.dataType || "String")} size={12} />
                  <span>{field.dataType || "String"}</span>
                  <Icon name="chevron-down" size={12} />
                </button>
                {openDataTypeIndex === index && (
                  <div className="metadata-dropdown-menu field-data-type-menu" role="listbox" aria-label="Data type">
                    {dataTypes.map((dataType) => (
                      <button
                        className="metadata-dropdown-item field-data-type-option"
                        type="button"
                        role="option"
                        aria-selected={field.dataType === dataType}
                        key={dataType}
                        onClick={() => {
                          updateField(index, (current) => ({ ...current, dataType }));
                          setOpenDataTypeIndex(null);
                        }}
                      >
                        <Icon name={getDataTypeIcon(dataType)} size={12} />
                        <span>{dataType}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            : <span className="field-data-type" aria-label={dataTypeText}>
                <Icon name={getDataTypeIcon(dataTypeText)} size={14} />
                <span>{dataTypeText}</span>
              </span>}
        </td>
        <td
          rowSpan={span}
          className="field-nullable-cell field-fit"
        >
          <span className={`field-nullable-value${required ? " yes" : ""}`}>{required ? "Yes" : "No"}</span>
        </td>
        <td rowSpan={span} className="field-remove-cell">
          <button
            className="icon-button subtle"
            type="button"
            title="Remove field"
            disabled={fields.length === 1}
            onClick={() => removeField(index)}
          >
            <Icon name="trash" size={14} />
          </button>
        </td>
      </>
    );
  }

  // Relation cells: the relation name, entity and opposite name only appear on the relation's first row.
  function renderPairCells(pair: RelationPairCell | null, showRelation: boolean) {
    if (!pair) {
      return null;
    }
    const thisLabel = entity.name.trim() || "this entity";
    const relatedColumns = columnsForEntity(pair.refEntity);
    const collectionColumns = selectedCollectionColumns(pair);
    const collectionMismatch = collectionColumns.some((column) => isRelationColumnMismatch(column, relatedColumns));
    const refColumnMismatch = isRelationColumnMismatch(pair.refColumn, relatedColumns);
    const relatedColumnsTitle = relatedColumns.length ? `Columns in database: ${relatedColumns.join(", ")}` : undefined;
    const refEntityMissing = isRelatedEntityMissingFromDatabase(pair.refEntity);
    // Both the lookup and the collection row of a relation are highlighted when the database has no matching foreign key.
    const relationMissing = isRelationMissing(pair.relationIndex);
    const relationMissingTitle = "No foreign key in the database matches this relation";
    return (
      <>
        {!hideRelationNameColumns && <td className={relationMissing ? "relation-block-start schema-mismatch" : "relation-block-start"} title={relationMissing ? relationMissingTitle : undefined}>
          {showRelation && <input
            className="relation-field"
            spellCheck={false}
            value={pair.name}
            onChange={(event) => renameThisSide(pair, event.target.value)}
            placeholder="e.g. Customer"
            aria-label={`Relation name in ${thisLabel}`}
          />}
        </td>}
        <td className={refEntityMissing || relationMissing ? "schema-mismatch" : undefined} title={refEntityMissing ? `Table "${pair.refEntity}" does not exist in the database` : relationMissing ? relationMissingTitle : undefined}>
          {showRelation && <button
            ref={(element) => { pickerTriggerRefs.current[`entity:${pair.relationKey}`] = element; }}
            className={`relation-entity-picker-trigger${entityPicker?.key === `entity:${pair.relationKey}` ? " open" : ""}`}
            type="button"
            onClick={(event) => toggleEntityPicker(pair, event.currentTarget)}
            aria-expanded={entityPicker?.key === `entity:${pair.relationKey}`}
            aria-label="Related entity"
            title={dbTableTooltipFor(pair.refEntity)}
          >
            <span>{pair.refEntity || "Select entity"}</span>
          </button>}
        </td>
        {!hideRelationNameColumns && <td className={relationMissing ? "schema-mismatch" : undefined} title={relationMissing ? relationMissingTitle : undefined}>
          {showRelation && <input
            className="relation-field"
            spellCheck={false}
            value={pair.otherName}
            onChange={(event) => renameOtherSide(pair, event.target.value)}
            placeholder="e.g. Orders"
            aria-label="Relation name in related entity"
          />}
        </td>}
        {pair.side === "target"
          ? pair.pairIndex === 0 && <td
              rowSpan={pair.pairCount}
              className={`collection-column-cell${collectionMismatch || relationMissing ? " schema-mismatch" : ""}`}
              title={collectionMismatch ? relatedColumnsTitle : undefined}
            >
              <div className="relation-select-wrapper">
                <button
                  className="relation-field relation-column-picker"
                  type="button"
                  disabled={!pair.refEntity}
                  aria-label="Related columns in collection"
                  aria-haspopup="listbox"
                  onClick={(event) => toggleCollectionPicker(pair, columnsForEntity(pair.refEntity), event.currentTarget)}
                >
                  {selectedCollectionColumns(pair).join(", ") || "Select columns"}
                </button>
              </div>
            </td>
          : <td className={refColumnMismatch || relationMissing ? "schema-mismatch" : undefined} title={refColumnMismatch ? relatedColumnsTitle : relationMissing ? relationMissingTitle : undefined}>
              <div className="relation-select-wrapper">
                <button
                  ref={(element) => { pickerTriggerRefs.current[`column:${pair.relationKey}-${pair.pairIndex}-ref`] = element; }}
                  className="relation-field relation-column-picker"
                  type="button"
                  disabled={!pair.refEntity}
                  aria-label={`Related column, key ${pair.pairIndex + 1}`}
                  onClick={(event) => toggleColumnPicker(pair, "ref", columnsForEntity(pair.refEntity), event.currentTarget)}
                >
                  {pair.refColumn || "Select column"}
                </button>
              </div>
            </td>}
        <td>
          <div className="relation-key-actions">
            {pair.side === "source" && pair.pairCount > 1 && <button
              className="icon-button subtle"
              type="button"
              title="Remove key"
              aria-label="Remove key"
              onClick={() => removeKeyPair(pair)}
            >
              <Icon name="trash" size={12} />
            </button>}
          </div>
        </td>
        <td className="relation-remove-cell">
          {showRelation && <button
            className="icon-button subtle relation-remove"
            type="button"
            title="Remove relation"
            aria-label="Remove relation"
            onClick={() => removeRelation(pair.relationIndex)}
          >
            <Icon name="unlink" size={12} />
          </button>}
        </td>
      </>
    );
  }

  function renderCollectionGroupBar() {
    return (
      <div className="collection-group-bar">
        <button
          className="relation-add-button"
          type="button"
          aria-label="Add collection relation"
          title="Add collection relation"
          onClick={addCollectionRelation}
        >
          <Icon name="plus" size={12} /> Collection
        </button>
        <button
          className="collection-group-toggle"
          type="button"
          aria-expanded={!collectionsCollapsed}
          onClick={() => setCollectionsCollapsed((collapsed) => !collapsed)}
        >
          <span>Collections</span>
          <span className="collection-group-count">{collectionCount}</span>
          <Icon name="chevron-down" size={12} />
        </button>
      </div>
    );
  }

  function renderCollectionGroupHeader() {
    return (
      <tr key="collection-group" className="collection-group-row">
        <td colSpan={hideRelationNameColumns ? 10 : 12}>{renderCollectionGroupBar()}</td>
      </tr>
    );
  }

  function renderLocalColumnButton(pair: RelationPairCell) {
    const localOptions = fields.map(fieldColumn).filter(Boolean);
    return (
      <button
        ref={(element) => { pickerTriggerRefs.current[`column:${pair.relationKey}-${pair.pairIndex}-local`] = element; }}
        className="relation-field relation-column-picker"
        type="button"
        aria-label={`Field column for key ${pair.pairIndex + 1}`}
        onClick={(event) => toggleColumnPicker(pair, "local", localOptions, event.currentTarget)}
      >
        {pair.localColumn || "Select field column"}
      </button>
    );
  }

  function renderRow(row: FieldRelationRow) {
    if (row.kind === "field") {
      const field = fields[row.fieldIndex];
      if (!field) return null;
      const rowClass = [
        "field-relation-row",
        row.isLead ? "lead" : "",
        draggedFieldIndex === row.fieldIndex ? "dragging" : "",
        dropTargetFieldIndex === row.fieldIndex ? "drop-target" : "",
        openDataTypeIndex === row.fieldIndex ? "data-type-open" : "",
        row.primaryKey ? "primary-key" : "",
      ].filter(Boolean).join(" ");
      return (
        <tr
          key={row.key}
          className={rowClass}
          onDragOver={(event) => {
            if (draggedFieldIndex !== null && canReorder(draggedFieldIndex, row.fieldIndex)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDropTargetFieldIndex(row.fieldIndex);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            const rawIndex =
              event.dataTransfer.getData("application/x-field-index") ||
              event.dataTransfer.getData("text/plain");
            const sourceIndex = rawIndex !== "" ? Number(rawIndex) : draggedFieldIndex;
            if (sourceIndex !== null && !Number.isNaN(sourceIndex) && canReorder(sourceIndex, row.fieldIndex)) {
              moveField(sourceIndex, row.fieldIndex);
            }
            setDraggedFieldIndex(null);
            setDropTargetFieldIndex(null);
          }}
        >
          {row.isLead && renderFieldCells(field, row.fieldIndex, row.span)}
          {row.pair
            ? renderPairCells(row.pair, row.showRelation)
            : <>
                <td colSpan={6} className="relation-add-cell">
                  {row.key === collectionBarHostKey && renderCollectionGroupBar()}
                  {canAddLookup(field) && <button
                    className="relation-add-button"
                    type="button"
                    aria-label={`Add lookup for ${field.name || "field"}`}
                    title="Add lookup relation"
                    onClick={() => addLookupForField(field)}
                  >
                    <Icon name="plus" size={12} /> Lookup
                  </button>}
                </td>
              </>}
        </tr>
      );
    }

    if (row.kind === "collection") {
      const pair = row.pair;
      return (
        <tr key={row.key} className="field-relation-row collection-row">
          <td colSpan={6} className="collection-cell" />
          {renderPairCells(pair, row.showRelation)}
        </tr>
      );
    }

    const pair = row.pair;
    return (
      <tr key={row.key} className="field-relation-row unmatched-row">
        <td colSpan={6} className="unmatched-cell">
          {renderLocalColumnButton(pair)}
        </td>
        {renderPairCells(pair, row.showRelation)}
      </tr>
    );
  }

  const entityMenu = entityPicker && createPortal(
    <div ref={entityMenuRef} className="metadata-dropdown-menu relation-entity-picker-menu" style={placementStyle(entityPicker)}>
      {allEntities.map((candidate) => (
        <button
          className="metadata-dropdown-item"
          type="button"
          key={candidate.name}
          onClick={() => selectReferenceEntity(entityPicker.pair, candidate.name)}
        >
          {candidate.name}
        </button>
      ))}
      {!allEntities.length && <span className="metadata-dropdown-empty relation-entity-picker-empty">No entities available.</span>}
    </div>,
    document.body,
  );

  const columnMenu = columnPicker && createPortal(
    <div
      ref={columnMenuRef}
      className="metadata-dropdown-menu relation-column-picker-menu"
      style={placementStyle(columnPicker)}
      role="listbox"
      aria-label="Select column"
    >
      {columnPicker.options.map((column) => {
        if (columnPicker.multiple) {
          const picked = selectedCollectionColumns(columnPicker.pair);
          const selected = picked.includes(column);
          const atLimit = !selected && picked.length >= collectionKeyLimit(columnPicker.pair.refEntity) && collectionKeyLimit(columnPicker.pair.refEntity) > 1;
          return (
            <button
              className="metadata-dropdown-item"
              type="button"
              role="option"
              aria-selected={selected}
              disabled={atLimit}
              key={column}
              onClick={() => toggleCollectionColumn(columnPicker.pair, column)}
            >
              <span className="column-picker-check">{selected && <Icon name="check" size={12} />}</span>
              {column}
            </button>
          );
        }
        return (
          <button
            className="metadata-dropdown-item"
            type="button"
            role="option"
            aria-selected={column === columnPicker.value}
            key={column}
            onClick={() => {
              setPairColumn(columnPicker.pair, columnPicker.field, column);
              setColumnPicker(null);
            }}
          >
            {column}
          </button>
        );
      })}
    </div>,
    document.body,
  );

  return (
    <div className="editor-section">
      <div className="editor-section-head">
        <div className="field-actions">
          {availableSchemaColumns.length > 0 && (
            <div className="schema-column-picker">
              <button
                ref={schemaButtonRef}
                className="button secondary compact add-field-button"
                type="button"
                aria-label="Add fields from schema"
                title="Add fields from schema"
                aria-haspopup="dialog"
                aria-expanded={columnPickerOpen}
                onClick={() => {
                  setSelectedColumnNames([]);
                  if (!columnPickerOpen && schemaButtonRef.current) {
                    const bounds = schemaButtonRef.current.getBoundingClientRect();
                    setColumnMenuPosition({ top: bounds.bottom + 6, left: bounds.left });
                  }
                  setColumnPickerOpen((open) => !open);
                }}
              >
                <Icon name="database" size={15} />
              </button>
              {columnPickerOpen && createPortal(
                <div
                  ref={schemaMenuRef}
                  className="metadata-dropdown-menu schema-column-menu"
                  role="dialog"
                  aria-label="Select database columns"
                  style={{ top: columnMenuPosition.top, left: columnMenuPosition.left }}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                <div className="schema-column-menu-head">
                  <strong>Database columns</strong>
                  <button
                    type="button"
                    onClick={() => setSelectedColumnNames(
                      selectedColumnNames.length === availableSchemaColumns.length
                        ? []
                        : availableSchemaColumns.map((column) => column.name),
                    )}
                  >
                    {selectedColumnNames.length === availableSchemaColumns.length ? "Clear all" : "Select all"}
                  </button>
                </div>
                <div className="schema-column-list">
                  {availableSchemaColumns.map((column) => (
                    <label key={column.name}>
                      <input
                        type="checkbox"
                        checked={selectedColumnNames.includes(column.name)}
                        onChange={() => setSelectedColumnNames((current) =>
                          current.includes(column.name)
                            ? current.filter((name) => name !== column.name)
                            : [...current, column.name],
                        )}
                      />
                      <span>{column.name}</span>
                      <small>{toAbstractDataType(column.dataType, column.name)}</small>
                    </label>
                  ))}
                </div>
                <div className="schema-column-actions">
                  <button
                    className="schema-column-cancel"
                    type="button"
                    onClick={closeColumnPicker}
                  >
                    Cancel
                  </button>
                  <button
                    className="schema-column-apply"
                    type="button"
                    disabled={!selectedColumnNames.length}
                    onClick={addSchemaFields}
                  >
                    Add selected
                  </button>
                </div>
                </div>,
                document.body,
              )}
            </div>
          )}
        </div>
      </div>
      <div className="field-section-summary">
        <h3>Fields</h3>
        <span>{fields.length} fields</span>
        <span>{collectionCount} collections</span>
        <span>{lookupCount} lookups</span>
      </div>
      <div className="field-relation-scroll">
        <table className="field-relation-table">
          <thead>
            <tr>
              <th className="field-drag-col" aria-label="Reorder" />
              <th>Name</th>
              <th>Column</th>
              <th>DataType</th>
              <th className="field-nullable-col">Required</th>
              <th aria-label="Remove field" />
              {!hideRelationNameColumns && <th className="relation-block-start">Relation</th>}
              <th>To.Entity</th>
              {!hideRelationNameColumns && <th>To.Relation</th>}
              <th>To.Column</th>
              <th aria-label="Key actions" />
              <th aria-label="Remove relation" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              if (row.kind !== "collection") {
                return <Fragment key={row.key}>
                  {renderRow(row)}
                  {!collectionBarHostKey && row.key === collectionHeaderAnchorKey && renderCollectionGroupHeader()}
                </Fragment>;
              }
              return <Fragment key={row.key}>
                {!collectionBarHostKey && row.key === firstCollectionRowKey && renderCollectionGroupHeader()}
                {!collectionsCollapsed && renderRow(row)}
              </Fragment>;
            })}
          </tbody>
        </table>
      </div>
      {entityMenu}
      {columnMenu}
    </div>
  );
}
