import { isSameSchema, type DomainRelation, type MetadataEntity } from "../domain-model";
import type { DomainGraph } from "../domain-draft-slice";
import type { DatabaseTableOption } from "../entity-definition/entity-definition";
import { findEntityNameProblem, findRelationProblem, isUserDefinedDatabaseType, pluralize, singularize, toAbstractDataType } from "../entity-definition/types";

export type DatabaseRelationship = {
  name: string;
  sourceSchema: string;
  sourceTable: string;
  sourceColumns: string[];
  targetSchema: string;
  targetTable: string;
  targetColumns: string[];
};
export type RelationNames = { lookup: string; collection: string };

export const tableKey = (schema: string | null | undefined, table: string) => `${schema ?? ""}.${table}`;
export const tableKeyOf = (table: DatabaseTableOption) => tableKey(table.schema, table.name);

// A table keeps its name unless another table has the same name (case-insensitive). Those tables all get a schema
// prefix, so dbo.Orders and sa.Orders become dbo_Orders and sa_Orders instead of clashing.
export function defaultEntityNames(tables: DatabaseTableOption[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const table of tables) {
    const name = table.name.toLowerCase();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return new Map(tables.map(table => [
    tableKeyOf(table),
    (counts.get(table.name.toLowerCase()) ?? 0) > 1 && table.schema ? `${table.schema}_${table.name}` : table.name,
  ]));
}

// A dot means relation navigation in queries, so a view column such as "Name.First" becomes the field "Name_First".
export const defaultFieldName = (columnName: string) => columnName.replace(/\./g, "_");

// Mirrors the server's naming: the lookup lives on the foreign-key table and the collection on the referenced table.
// A name already used on its entity gets the foreign-key columns appended, so SalesOrderHeader.BillToAddressID and
// ShipToAddressID do not both become "Address".
export function defaultRelationNames(
  relationships: DatabaseRelationship[],
  keyOf: (relation: DatabaseRelationship) => string,
): Map<string, RelationNames> {
  const lookupOf = (relation: DatabaseRelationship) => singularize(relation.targetTable);
  const collectionOf = (relation: DatabaseRelationship) => pluralize(relation.sourceTable);
  const lookupOwner = (relation: DatabaseRelationship) => tableKey(relation.sourceSchema, relation.sourceTable);
  const collectionOwner = (relation: DatabaseRelationship) => tableKey(relation.targetSchema, relation.targetTable);
  const usage = (owner: string, name: string) => `${owner}|${name.toLowerCase()}`;

  const uses = new Map<string, number>();
  for (const relation of relationships) {
    for (const key of [usage(lookupOwner(relation), lookupOf(relation)), usage(collectionOwner(relation), collectionOf(relation))]) {
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }

  const names = new Map<string, RelationNames>();
  for (const relation of relationships) {
    const suffix = relation.sourceColumns.join("_");
    const lookup = lookupOf(relation);
    const collection = collectionOf(relation);
    names.set(keyOf(relation), {
      lookup: (uses.get(usage(lookupOwner(relation), lookup)) ?? 0) > 1 ? `${lookup}_${suffix}` : lookup,
      collection: (uses.get(usage(collectionOwner(relation), collection)) ?? 0) > 1 ? `${collection}_${suffix}` : collection,
    });
  }
  return names;
}
// Identifies a domain entity whose database table is missing, so its decision survives re-renders.
export const missingEntityKeyOf = (entity: MetadataEntity) => tableKey(entity.schema, entity.dbTable ?? entity.name);

// Maps each database table to the domain entity built from it. An entity without a schema matches by table name.
// Schemas compare case-insensitively, since saved domains and the database can differ in case (e.g. "main" vs "Main").
export function tableEntityMap(entities: MetadataEntity[], tables: DatabaseTableOption[]): Map<string, MetadataEntity> {
  const map = new Map<string, MetadataEntity>();
  for (const table of tables) {
    const entity = entities.find((item) => item.dbTable === table.name && (!item.schema || isSameSchema(item.schema, table.schema)));
    if (entity) map.set(tableKeyOf(table), entity);
  }
  return map;
}

export type WizardSelection = {
  selectedKeys: Set<string>;
  excludedColumns: Record<string, string[]>;
  fieldNames: Record<string, Record<string, string>>;
};

// Edit mode starts from the domain in memory: mapped tables are selected, columns without a field are excluded,
// and existing field names are kept.
export function seedWizardSelection(entities: MetadataEntity[], tables: DatabaseTableOption[]): WizardSelection {
  const selectedKeys = new Set<string>();
  const excludedColumns: Record<string, string[]> = {};
  const fieldNames: Record<string, Record<string, string>> = {};
  for (const [key, entity] of tableEntityMap(entities, tables)) {
    const table = tables.find((item) => tableKeyOf(item) === key);
    if (!table) continue;
    const fieldByColumn = new Map(entity.fields.filter((field) => field.dbColumn).map((field) => [field.dbColumn ?? "", field]));
    selectedKeys.add(key);
    excludedColumns[key] = table.columns.filter((column) => !fieldByColumn.has(column.name)).map((column) => column.name);
    fieldNames[key] = Object.fromEntries(
      table.columns.filter((column) => fieldByColumn.has(column.name)).map((column) => [column.name, fieldByColumn.get(column.name)?.name ?? column.name]),
    );
  }
  return { selectedKeys, excludedColumns, fieldNames };
}

// Counts the entity changes the wizard will apply, given the table keys that already have entities and the selected table keys.
export function wizardChangeCounts(existingKeys: string[], selectedKeys: Set<string>) {
  const existing = new Set(existingKeys);
  let kept = 0;
  for (const key of existing) if (selectedKeys.has(key)) kept++;
  let added = 0;
  for (const key of selectedKeys) if (!existing.has(key)) added++;
  return { added, removed: existing.size - kept, kept };
}

export type FieldChange = {
  key: string;
  entity: string;
  field: string;
  dbColumn: string;
  dataType?: { from?: string; to: string };
  required?: { from: boolean; to: boolean };
};

type DatabaseColumnOption = DatabaseTableOption["columns"][number];

// Same rule as the server's ToField: NOT NULL without a default (or identity) is required by the Add new... form.
const requiredOf = (column: DatabaseColumnOption) =>
  column.isNullable !== true && !(column.isIdentity === true || !!column.defaultExpression);

// Per-item decisions from step 2. Anything not listed stays pending, which means it is not applied.
export type WizardDecisions = {
  // Field keys whose DataType follows the database.
  syncedFields: Set<string>;
  // Domain relation keys to remove because they are missing in the database.
  removedRelations: Set<string>;
  // Database relation keys to add as new relations.
  acceptedRelations: Set<string>;
  // Missing entity keys (see missingEntityKeyOf) to remove from the domain.
  removedEntities: Set<string>;
};

export type WizardDiff = {
  newTables: DatabaseTableOption[];
  missingEntities: MetadataEntity[];
  missingFields: { entity: string; field: string; dbColumn: string }[];
  fieldChanges: FieldChange[];
  newColumns: { entity: string; dbColumn: string }[];
  missingRelations: DomainRelation[];
  newRelations: DatabaseRelationship[];
};

// Relation identity ignores direction and uses database table keys plus key columns, so a domain relation matches a
// foreign key whichever side the domain stored as source.
const endpointOf = (tableKeyValue: string, columns: string[]) => `${tableKeyValue}(${columns.join(",")})`;
const identityOf = (left: string, right: string) => [left, right].sort().join("=>");
export const fieldDecisionKey = (tableKeyValue: string, dbColumn: string) => `${tableKeyValue}|${dbColumn}`;
export const domainRelationKey = (relation: DomainRelation) =>
  JSON.stringify([relation.sourceEntity, relation.targetEntity, relation.sourceFields, relation.targetFields]);
export const databaseIdentityOf = (relationship: DatabaseRelationship) => identityOf(
  endpointOf(tableKey(relationship.sourceSchema, relationship.sourceTable), relationship.sourceColumns),
  endpointOf(tableKey(relationship.targetSchema, relationship.targetTable), relationship.targetColumns),
);

// Compares the whole domain with the whole database. Nothing is added or removed here; Apply decides what to write.
export function computeWizardDiff(input: { graph: DomainGraph; tables: DatabaseTableOption[]; relationships: DatabaseRelationship[] }): WizardDiff {
  const { graph, tables, relationships } = input;
  const mapped = tableEntityMap(graph.entities, tables);
  const tableByKey = new Map(tables.map((table) => [tableKeyOf(table), table]));
  const keyByEntity = new Map([...mapped].map(([key, entity]) => [entity, key]));
  const entityByName = new Map(graph.entities.map((entity) => [entity.name, entity]));

  const newTables = tables.filter((table) => !mapped.has(tableKeyOf(table)));
  const missingEntities = graph.entities.filter((entity) => entity.dbTable && !keyByEntity.has(entity));
  const missingFields: WizardDiff["missingFields"] = [];
  const fieldChanges: FieldChange[] = [];
  const newColumns: WizardDiff["newColumns"] = [];
  for (const [key, entity] of mapped) {
    const table = tableByKey.get(key);
    if (!table) continue;
    const columns = new Map(table.columns.map((column) => [column.name, column]));
    const mappedColumns = new Set<string>();
    for (const field of entity.fields) {
      if (!field.dbColumn) continue;
      const column = columns.get(field.dbColumn);
      if (!column) {
        missingFields.push({ entity: entity.name, field: field.name, dbColumn: field.dbColumn });
        continue;
      }
      mappedColumns.add(field.dbColumn);
      const dataType = toAbstractDataType(column.dataType, column.name);
      const dataTypeChanged = (field.dataType ?? "").toLowerCase() !== dataType.toLowerCase();
      const required = requiredOf(column);
      const requiredChanged = !!field.isRequired !== required;
      if (!dataTypeChanged && !requiredChanged) continue;
      fieldChanges.push({
        key: fieldDecisionKey(key, field.dbColumn),
        entity: entity.name,
        field: field.name,
        dbColumn: field.dbColumn,
        dataType: dataTypeChanged ? { from: field.dataType, to: dataType } : undefined,
        required: requiredChanged ? { from: !!field.isRequired, to: required } : undefined,
      });
    }
    for (const column of table.columns) {
      if (!mappedColumns.has(column.name)) newColumns.push({ entity: entity.name, dbColumn: column.name });
    }
  }

  // A domain relation is checked only when both endpoints are database-backed; manual relations are never reported missing.
  const domainEndpoint = (entityName: string, fieldNames: string[]): string | null => {
    const entity = entityByName.get(entityName);
    const key = entity && keyByEntity.get(entity);
    if (!entity || !key) return null;
    const columns: string[] = [];
    for (const fieldName of fieldNames) {
      const dbColumn = entity.fields.find((field) => field.name === fieldName)?.dbColumn;
      if (!dbColumn) return null;
      columns.push(dbColumn);
    }
    return endpointOf(key, columns);
  };
  const isDatabaseBacked = (entityName: string) => entityByName.get(entityName)?.dbTable != null;
  const databaseIdentities = new Set(relationships.map(databaseIdentityOf));
  const domainIdentities = new Set<string>();
  const missingRelations: DomainRelation[] = [];
  // The same relation can be stored twice in the graph; list it once so its row key and decision stay unique.
  const missingRelationKeys = new Set<string>();
  const addMissing = (relation: DomainRelation) => {
    const key = domainRelationKey(relation);
    if (missingRelationKeys.has(key)) return;
    missingRelationKeys.add(key);
    missingRelations.push(relation);
  };
  for (const relation of graph.relations) {
    if (!isDatabaseBacked(relation.sourceEntity) || !isDatabaseBacked(relation.targetEntity)) continue;
    const source = domainEndpoint(relation.sourceEntity, relation.sourceFields);
    const target = domainEndpoint(relation.targetEntity, relation.targetFields);
    if (!source || !target) {
      addMissing(relation);
      continue;
    }
    const identity = identityOf(source, target);
    domainIdentities.add(identity);
    if (!databaseIdentities.has(identity)) addMissing(relation);
  }
  const newRelations = relationships.filter((relationship) =>
    mapped.has(tableKey(relationship.sourceSchema, relationship.sourceTable))
    && mapped.has(tableKey(relationship.targetSchema, relationship.targetTable))
    && !domainIdentities.has(databaseIdentityOf(relationship)));

  return { newTables, missingEntities, missingFields, fieldChanges, newColumns, missingRelations, newRelations };
}

export type WizardApplyInput = {
  graph: DomainGraph;
  tables: DatabaseTableOption[];
  chosen: DatabaseTableOption[];
  relationships: DatabaseRelationship[];
  excludedColumns: Record<string, string[]>;
  entityName: (table: DatabaseTableOption) => string;
  fieldName: (table: DatabaseTableOption, column: string) => string;
  relationNames: (relation: DatabaseRelationship) => RelationNames;
  // Undefined is create mode: everything from the database is taken. Edit mode passes the step 2 decisions.
  decisions?: WizardDecisions;
};

// Produces the domain graph after the wizard is applied. Only the in-memory graph changes; nothing is saved.
// - A table that was deselected removes its entity and every relation that touches it.
// - Entities the wizard does not manage (no database table, or a table that is not listed) are kept unless removed by a decision.
// - Relations already in the domain are kept when both entities and their fields still exist, unless removed by a decision.
// - Foreign keys between the chosen tables become relations unless an equivalent relation already exists or it is not accepted.
// - An existing field keeps its domain DataType unless its change is synced by a decision.
export function applyWizardToGraph(input: WizardApplyInput): { graph: DomainGraph } | { error: string } {
  const { graph, tables, chosen, relationships, excludedColumns, entityName, fieldName, relationNames, decisions } = input;
  const mapped = tableEntityMap(graph.entities, tables);
  const tableKeyByEntity = new Map([...mapped].map(([key, entity]) => [entity, key]));
  const chosenByKey = new Map(chosen.map((table) => [tableKeyOf(table), table]));

  const buildEntity = (table: DatabaseTableOption): MetadataEntity => {
    const current = mapped.get(tableKeyOf(table));
    const excluded = excludedColumns[tableKeyOf(table)] ?? [];
    const columnNames = new Set(table.columns.map((column) => column.name));
    const currentFields = new Map((current?.fields ?? []).filter((field) => field.dbColumn).map((field) => [field.dbColumn ?? "", field]));
    const columnFields: MetadataEntity["fields"] = table.columns
      .filter((column) => !excluded.includes(column.name))
      .map((column) => {
        const existing = currentFields.get(column.name);
        // Only a kept domain field skips the database values; new fields always take them.
        const kept = existing && decisions && !decisions.syncedFields.has(fieldDecisionKey(tableKeyOf(table), column.name)) ? existing : null;
        return {
          name: fieldName(table, column.name),
          dbColumn: column.name,
          dataType: kept ? kept.dataType : toAbstractDataType(column.dataType, column.name),
          isRawSql: false,
          // PK and identity are display metadata from the database.
          isPrimaryKey: column.isPrimaryKey === true,
          isIdentity: column.isIdentity === true,
          isUserDefinedType: isUserDefinedDatabaseType(column.dataType),
          isRequired: kept ? !!kept.isRequired : requiredOf(column),
        };
      });
    // Fields the wizard does not model (raw SQL expressions) are preserved.
    const unmodeled = (current?.fields ?? []).filter((field) => !field.dbColumn || !columnNames.has(field.dbColumn));
    return {
      name: entityName(table),
      schema: table.schema,
      dbTable: table.name,
      rawSql: current?.rawSql || table.name,
      fields: [...columnFields, ...unmodeled],
    };
  };

  const built = new Map(chosen.map((table) => [tableKeyOf(table), buildEntity(table)]));
  const placed = new Set<string>();
  const entities: MetadataEntity[] = [];
  for (const entity of graph.entities) {
    const key = tableKeyByEntity.get(entity);
    if (key === undefined) {
      if (!decisions?.removedEntities.has(missingEntityKeyOf(entity))) entities.push(entity);
      continue;
    }
    const next = built.get(key);
    if (next && !placed.has(key)) {
      entities.push(next);
      placed.add(key);
    }
  }
  for (const [key, entity] of built) if (!placed.has(key)) entities.push(entity);

  const fieldsByEntity = new Map(entities.map((entity) => [entity.name, new Set(entity.fields.map((field) => field.name))]));
  const hasFields = (entityName: string, fields: string[]) => {
    const names = fieldsByEntity.get(entityName);
    return names !== undefined && fields.every((field) => names.has(field));
  };
  const kept = graph.relations.filter((relation) => hasFields(relation.sourceEntity, relation.sourceFields)
    && hasFields(relation.targetEntity, relation.targetFields)
    && !decisions?.removedRelations.has(domainRelationKey(relation)));
  const seen = new Set(kept.map(domainRelationKey));
  const generated: DomainRelation[] = [];
  for (const relationship of relationships) {
    const source = chosenByKey.get(tableKey(relationship.sourceSchema, relationship.sourceTable));
    const target = chosenByKey.get(tableKey(relationship.targetSchema, relationship.targetTable));
    if (!source || !target) continue;
    if (decisions && !decisions.acceptedRelations.has(databaseIdentityOf(relationship))) continue;
    const names = relationNames(relationship);
    const relation: DomainRelation = {
      sourceEntity: entityName(source),
      sourceRelationName: names.lookup,
      sourceFields: relationship.sourceColumns.map((column) => fieldName(source, column)),
      targetEntity: entityName(target),
      targetRelationName: names.collection,
      targetFields: relationship.targetColumns.map((column) => fieldName(target, column)),
    };
    if (!hasFields(relation.sourceEntity, relation.sourceFields) || !hasFields(relation.targetEntity, relation.targetFields)) continue;
    const key = domainRelationKey(relation);
    if (seen.has(key)) continue;
    seen.add(key);
    generated.push(relation);
  }

  const relations = [...kept, ...generated];
  const entityProblem = findEntityNameProblem(entities);
  if (entityProblem) return { error: entityProblem };
  const relationProblem = findRelationProblem(entities, relations);
  if (relationProblem) return { error: relationProblem };
  return { graph: { entities, relations } };
}
