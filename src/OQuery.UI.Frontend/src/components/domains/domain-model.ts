export type MetadataField = {
  name: string;
  dbColumn?: string | null;
  dataType?: string;
  isRawSql?: boolean;
  // NOT NULL with no default and not an identity: the Add new... form requires a value.
  isRequired?: boolean;
  isIdentity?: boolean;
  // Set for database CLR types (hierarchyid, geography, geometry); queries read them as text.
  isUserDefinedType?: boolean;
  // Primary-key flag comes from the database column; it is display-only metadata.
  isPrimaryKey?: boolean;
  // Refines a Number field: "integer", "decimal", "float", or "none". The serializer may send the enum's number instead.
  numericKind?: string | number;
};

export type FieldConstraints = {
  primaryKey: boolean;
  identity: boolean;
};

// Shared by the diagram and the field editor so both show the same database constraints.
export function fieldConstraints(field: MetadataField): FieldConstraints {
  return {
    primaryKey: field.isPrimaryKey === true,
    identity: field.isIdentity === true,
  };
}

export type MetadataEntity = {
  name: string;
  schema?: string | null;
  dbTable?: string | null;
  fields: MetadataField[];
  rawSql?: string;
  isRawSql?: boolean;
};

export type DomainRelation = {
  sourceEntity: string;
  sourceRelationName: string;
  sourceFields: string[];
  targetEntity: string;
  targetRelationName: string;
  targetFields: string[];
};

export type DomainEntityDto = {
  name: string;
  dbSchema?: string | null;
  dbTable?: string | null;
  rawSql?: string;
  isRawSql?: boolean;
  fields: MetadataField[];
};

export function metadataEntityFromDto(entity: DomainEntityDto): MetadataEntity {
  return {
    name: entity.name,
    schema: entity.dbSchema ?? null,
    dbTable: entity.dbTable,
    rawSql: entity.rawSql,
    isRawSql: entity.isRawSql ?? false,
    fields: entity.fields,
  };
}

// Schema names from saved domains can differ in case from the database's (e.g. "main" vs "Main"), so they match case-insensitively.
export function isSameSchema(left: string | null | undefined, right: string | null | undefined): boolean {
  return (left || "dbo").toLowerCase() === (right || "dbo").toLowerCase();
}

export type EntityRelationView = {
  relationIndex: number;
  side: "source" | "target";
  name: string;
  refEntity: string;
  fromFields: string[];
  toFields: string[];
};

function isIdKey(fields: string[]): boolean {
  return fields.length === 1 && fields[0]!.toLowerCase() === "id";
}

// Mirrors ProjectMetadataResolver on the server: the entity that holds the foreign key gets the lookup, and the referenced
// key gets the collection. A relation whose source side is the Id key and whose target side is not is stored the other
// way round, so it is read flipped. After this, the source side is always the lookup holder, for self-relations too.
export function orientRelation(relation: DomainRelation): DomainRelation {
  if (!(isIdKey(relation.sourceFields) && !isIdKey(relation.targetFields))) return relation;
  return {
    sourceEntity: relation.targetEntity,
    sourceRelationName: relation.targetRelationName,
    sourceFields: relation.targetFields,
    targetEntity: relation.sourceEntity,
    targetRelationName: relation.sourceRelationName,
    targetFields: relation.sourceFields,
  };
}

// Navigation views: a self-relation yields both of its names (e.g. Manager lookup and Members collection).
export function navigableRelationsForEntity(entityName: string, relations: DomainRelation[] | undefined): EntityRelationView[] {
  return (relations ?? []).map(orientRelation).flatMap((relation, relationIndex): EntityRelationView[] => {
    const views: EntityRelationView[] = [];
    if (relation.sourceEntity === entityName) {
      views.push({
        relationIndex,
        side: "source",
        name: relation.sourceRelationName,
        refEntity: relation.targetEntity,
        fromFields: [...relation.sourceFields],
        toFields: [...relation.targetFields],
      });
    }
    if (relation.targetEntity === entityName) {
      views.push({
        relationIndex,
        side: "target",
        name: relation.targetRelationName,
        refEntity: relation.sourceEntity,
        fromFields: [...relation.targetFields],
        toFields: [...relation.sourceFields],
      });
    }
    return views;
  });
}

export function relationsForEntity(entityName: string, relations: DomainRelation[] | undefined): EntityRelationView[] {
  return (relations ?? []).map(orientRelation).flatMap((relation, relationIndex): EntityRelationView[] => {
    const views: EntityRelationView[] = [];
    if (relation.sourceEntity === entityName) {
      views.push({
        relationIndex,
        side: "source",
        name: relation.sourceRelationName,
        refEntity: relation.targetEntity,
        fromFields: [...relation.sourceFields],
        toFields: [...relation.targetFields],
      });
    }
    // A self-relation has both sides on this entity; one row covers both, and the source-side view exposes the other side's name.
    if (relation.targetEntity === entityName && relation.sourceEntity !== entityName) {
      views.push({
        relationIndex,
        side: "target",
        name: relation.targetRelationName,
        refEntity: relation.sourceEntity,
        fromFields: [...relation.targetFields],
        toFields: [...relation.sourceFields],
      });
    }
    return views;
  });
}
