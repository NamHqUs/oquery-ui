import { describe, expect, it } from "vitest";
import type { DomainRelation, MetadataEntity } from "../domain-model";
import type { DatabaseTableOption } from "../entity-definition/entity-definition";
import { applyWizardToGraph, computeWizardDiff, defaultEntityNames, defaultFieldName, defaultRelationNames, missingEntityKeyOf, seedWizardSelection, wizardChangeCounts, type DatabaseRelationship, type WizardApplyInput } from "./wizard-draft";

describe("defaultEntityNames", () => {
  it("prefixes the schema on tables that share a name so the entities stay unique", () => {
    const tables = [
      { schema: "dbo", name: "Orders", columns: [] },
      { schema: "sa", name: "Orders", columns: [] },
      { schema: "dbo", name: "Products", columns: [] },
    ] as DatabaseTableOption[];

    const names = defaultEntityNames(tables);

    expect([...names.values()]).toEqual(["dbo_Orders", "sa_Orders", "Products"]);
  });
});

describe("defaultFieldName", () => {
  it("replaces dots so view columns such as Name.First do not read as relation paths", () => {
    expect(defaultFieldName("Name.First")).toBe("Name_First");
    expect(defaultFieldName("ModifiedDate")).toBe("ModifiedDate");
  });
});

describe("defaultRelationNames", () => {
  it("appends the foreign-key columns only to names that would repeat on the same entity", () => {
    const fk = (sourceColumn: string): DatabaseRelationship => ({
      name: `FK_${sourceColumn}`,
      sourceSchema: "Sales",
      sourceTable: "SalesOrderHeader",
      sourceColumns: [sourceColumn],
      targetSchema: "Person",
      targetTable: "Address",
      targetColumns: ["AddressID"],
    });
    const relationships = [fk("BillToAddressID"), fk("ShipToAddressID")];

    const names = defaultRelationNames(relationships, relation => relation.name);

    expect(names.get("FK_BillToAddressID")).toEqual({ lookup: "Address_BillToAddressID", collection: "SalesOrderHeaders_BillToAddressID" });
    expect(names.get("FK_ShipToAddressID")).toEqual({ lookup: "Address_ShipToAddressID", collection: "SalesOrderHeaders_ShipToAddressID" });
  });
});

describe("wizardChangeCounts", () => {
  it("counts added, removed and kept entities against the selection", () => {
    expect(wizardChangeCounts(["dbo.Customers", "dbo.Orders"], new Set(["dbo.Orders", "dbo.Products"]))).toEqual({ added: 1, removed: 1, kept: 1 });
  });

  it("reports every existing entity as removed when nothing is selected", () => {
    expect(wizardChangeCounts(["dbo.Customers"], new Set())).toEqual({ added: 0, removed: 1, kept: 0 });
  });
});

const customers: DatabaseTableOption = {
  schema: "dbo",
  name: "Customers",
  columns: [{ name: "Id", dataType: "int", isPrimaryKey: true }, { name: "Name", dataType: "nvarchar", isPrimaryKey: false }],
};
const orders: DatabaseTableOption = {
  schema: "dbo",
  name: "Orders",
  columns: [{ name: "Id", dataType: "int", isPrimaryKey: true }, { name: "CustomerId", dataType: "int", isPrimaryKey: false }],
};
const tables = [customers, orders];

const foreignKey: DatabaseRelationship = {
  name: "FK_Orders_Customers",
  sourceSchema: "dbo",
  sourceTable: "Orders",
  sourceColumns: ["CustomerId"],
  targetSchema: "dbo",
  targetTable: "Customers",
  targetColumns: ["Id"],
};

const customerEntity: MetadataEntity = {
  name: "Customer",
  schema: "dbo",
  dbTable: "Customers",
  rawSql: "Customers",
  fields: [{ name: "Id", dbColumn: "Id" }, { name: "Name", dbColumn: "Name" }],
};
const orderEntity: MetadataEntity = {
  name: "Order",
  schema: "dbo",
  dbTable: "Orders",
  rawSql: "Orders",
  fields: [{ name: "Id", dbColumn: "Id" }, { name: "CustomerId", dbColumn: "CustomerId" }],
};

// Defaults: every table chosen, FK becomes Order.Customer <-> Customer.Orders, and names come from the table names.
function apply(overrides: Partial<WizardApplyInput>) {
  return applyWizardToGraph({
    graph: { entities: [customerEntity, orderEntity], relations: [] },
    tables,
    chosen: tables,
    relationships: [foreignKey],
    excludedColumns: {},
    entityName: (table) => table.name.replace(/s$/, ""),
    fieldName: (_table, column) => column,
    relationNames: () => ({ lookup: "Customer", collection: "Orders" }),
    ...overrides,
  });
}

describe("computeWizardDiff", () => {
  const products: DatabaseTableOption = {
    schema: "dbo",
    name: "Products",
    columns: [{ name: "Id", dataType: "int", isPrimaryKey: true }],
  };
  const emptyDiff = { newTables: [], missingEntities: [], missingFields: [], fieldChanges: [], newColumns: [], missingRelations: [], newRelations: [] };
  const typedEntity = (entity: MetadataEntity): MetadataEntity => ({
    ...entity,
    fields: entity.fields.map((field) => ({
      ...field,
      dataType: field.dataType ?? (field.dbColumn === "Id" || field.dbColumn === "CustomerId" ? "Number" : "String"),
      isRequired: field.isRequired ?? true,
    })),
  });
  const typedTables = (list: DatabaseTableOption[]) => list.map((table) => ({ ...table, columns: table.columns.map((column) => ({ ...column, isNullable: column.isNullable ?? false })) }));
  const diffOf = (graph: { entities: MetadataEntity[]; relations: DomainRelation[] }, relationships: DatabaseRelationship[] = [foreignKey], extraTables: DatabaseTableOption[] = []) =>
    computeWizardDiff({ graph: { ...graph, entities: graph.entities.map(typedEntity) }, tables: typedTables([...tables, ...extraTables]), relationships });
  const domainRelation = {
    sourceEntity: "Order", sourceRelationName: "Customer", sourceFields: ["CustomerId"],
    targetEntity: "Customer", targetRelationName: "Orders", targetFields: ["Id"],
  };

  it("reports nothing when the domain matches the database", () => {
    expect(diffOf({ entities: [customerEntity, orderEntity], relations: [domainRelation] })).toEqual(emptyDiff);
  });

  it("matches an entity to its table when the schema differs only by case", () => {
    const diff = computeWizardDiff({
      graph: { entities: [typedEntity({ ...customerEntity, schema: "main", dbTable: "Users" })], relations: [] },
      tables: typedTables([{ ...customers, schema: "Main", name: "Users" }]),
      relationships: [],
    });
    expect(diff.missingEntities).toEqual([]);
    expect(diff.newTables).toEqual([]);
  });

  it("reports a new self-referencing foreign key on a mapped table", () => {
    const employees: DatabaseTableOption = {
      schema: "Main",
      name: "Employees",
      columns: [{ name: "Id", dataType: "int", isPrimaryKey: true }, { name: "ManagerId", dataType: "int", isPrimaryKey: false, isNullable: true }],
    };
    const sellers: MetadataEntity = { name: "Sellers", schema: "main", dbTable: "Employees", rawSql: "Employees", fields: [{ name: "Id", dbColumn: "Id" }, { name: "ManagerId", dbColumn: "ManagerId" }] };
    const selfKey: DatabaseRelationship = {
      name: "FK__Employees__ManagerId",
      sourceSchema: "Main", sourceTable: "Employees", sourceColumns: ["ManagerId"],
      targetSchema: "Main", targetTable: "Employees", targetColumns: ["Id"],
    };
    const diff = computeWizardDiff({ graph: { entities: [sellers], relations: [] }, tables: typedTables([employees]), relationships: [selfKey] });
    expect(diff.newRelations).toEqual([selfKey]);
  });

  it("reports database tables without an entity as new, without adding them", () => {
    const diff = diffOf({ entities: [customerEntity, orderEntity], relations: [domainRelation] }, [foreignKey], [products]);
    expect(diff.newTables.map((table) => table.name)).toEqual(["Products"]);
  });

  it("keeps entities and fields that no longer exist in the database and reports them as missing", () => {
    const ghost: MetadataEntity = { name: "Ghost", schema: "dbo", dbTable: "Ghosts", rawSql: "Ghosts", fields: [] };
    const broken: MetadataEntity = { ...customerEntity, fields: [...customerEntity.fields, { name: "Legacy", dbColumn: "LegacyCode" }] };
    const diff = diffOf({ entities: [broken, orderEntity, ghost], relations: [] });
    expect(diff.missingEntities.map((entity) => entity.name)).toEqual(["Ghost"]);
    expect(diff.missingFields).toEqual([{ entity: "Customer", field: "Legacy", dbColumn: "LegacyCode" }]);
  });

  it("removes a missing entity only when its removal is applied", () => {
    const ghost: MetadataEntity = { name: "Ghost", schema: "dbo", dbTable: "Ghosts", rawSql: "Ghosts", fields: [] };
    const graph = { entities: [customerEntity, orderEntity, ghost], relations: [] };
    const base = { graph, tables, chosen: tables, relationships: [], excludedColumns: {}, entityName: (table: DatabaseTableOption) => table.name, fieldName: (_table: DatabaseTableOption, column: string) => column, relationNames: () => ({ lookup: "", collection: "" }) };
    const decisions = (removedEntities: string[]) => ({ syncedFields: new Set<string>(), removedRelations: new Set<string>(), acceptedRelations: new Set<string>(), removedEntities: new Set(removedEntities) });

    const kept = applyWizardToGraph({ ...base, decisions: decisions([]) });
    expect("graph" in kept && kept.graph.entities.map((entity) => entity.name)).toContain("Ghost");

    const removed = applyWizardToGraph({ ...base, decisions: decisions([missingEntityKeyOf(ghost)]) });
    expect("graph" in removed && removed.graph.entities.map((entity) => entity.name)).not.toContain("Ghost");
  });

  it("reports DataType differences between the domain field and the database column", () => {
    const nullableName: DatabaseTableOption = {
      schema: "dbo",
      name: "Customers",
      columns: [{ name: "Id", dataType: "int", isPrimaryKey: true, isNullable: false }, { name: "Name", dataType: "nvarchar", isPrimaryKey: false, isNullable: true }],
    };
    const domainCustomer: MetadataEntity = {
      ...customerEntity,
      fields: [{ name: "Id", dbColumn: "Id", dataType: "Number", isRequired: true }, { name: "Name", dbColumn: "Name", dataType: "Number", isRequired: false }],
    };
    const diff = computeWizardDiff({ graph: { entities: [domainCustomer, typedEntity(orderEntity)], relations: [domainRelation] }, tables: typedTables([nullableName, orders]), relationships: [foreignKey] });
    expect(diff.fieldChanges).toEqual([
      { key: "dbo.Customers|Name", entity: "Customer", field: "Name", dbColumn: "Name", dataType: { from: "Number", to: "String" } },
    ]);
  });

  it("reports Required differences between the domain field and the database column", () => {
    const nullableName: DatabaseTableOption = {
      schema: "dbo",
      name: "Customers",
      columns: [{ name: "Id", dataType: "int", isPrimaryKey: true, isNullable: false }, { name: "Name", dataType: "nvarchar", isPrimaryKey: false, isNullable: true }],
    };
    const domainCustomer: MetadataEntity = {
      ...customerEntity,
      fields: [{ name: "Id", dbColumn: "Id", dataType: "Number", isRequired: true }, { name: "Name", dbColumn: "Name", dataType: "String", isRequired: true }],
    };
    const diff = computeWizardDiff({ graph: { entities: [domainCustomer, typedEntity(orderEntity)], relations: [domainRelation] }, tables: typedTables([nullableName, orders]), relationships: [foreignKey] });
    expect(diff.fieldChanges).toEqual([
      { key: "dbo.Customers|Name", entity: "Customer", field: "Name", dbColumn: "Name", required: { from: true, to: false } },
    ]);
  });

  it("takes the database Required flag only when the Required change is applied", () => {
    const nullableName: DatabaseTableOption = {
      schema: "dbo",
      name: "Customers",
      columns: [{ name: "Id", dataType: "int", isPrimaryKey: true, isNullable: false }, { name: "Name", dataType: "nvarchar", isPrimaryKey: false, isNullable: true }],
    };
    const domainCustomer: MetadataEntity = {
      ...customerEntity,
      fields: [{ name: "Id", dbColumn: "Id", dataType: "Number", isRequired: true }, { name: "Name", dbColumn: "Name", dataType: "String", isRequired: true }],
    };
    const input = {
      graph: { entities: [domainCustomer, typedEntity(orderEntity)], relations: [domainRelation] },
      tables: typedTables([nullableName, orders]),
      chosen: typedTables([nullableName, orders]),
      relationships: [foreignKey],
      excludedColumns: {},
      entityName: (table: DatabaseTableOption) => table.name,
      fieldName: (_table: DatabaseTableOption, column: string) => column,
      relationNames: () => ({ lookup: "Customer", collection: "Orders" }),
    };
    const nameFieldOf = (result: ReturnType<typeof applyWizardToGraph>) => {
      if (!("graph" in result)) throw new Error(result.error);
      return result.graph.entities.find((entity) => entity.fields.some((field) => field.dbColumn === "Name"))?.fields.find((field) => field.dbColumn === "Name");
    };

    const pending = nameFieldOf(applyWizardToGraph({ ...input, decisions: { syncedFields: new Set(), removedRelations: new Set(), acceptedRelations: new Set(), removedEntities: new Set() } }));
    expect(pending).toMatchObject({ isRequired: true });

    const applied = nameFieldOf(applyWizardToGraph({ ...input, decisions: { syncedFields: new Set(["dbo.Customers|Name"]), removedRelations: new Set(), acceptedRelations: new Set(), removedEntities: new Set() } }));
    expect(applied).toMatchObject({ isRequired: false });
  });

  it("keeps the domain DataType of a field until its change is applied", () => {
    const nullableName: DatabaseTableOption = {
      schema: "dbo",
      name: "Customers",
      columns: [{ name: "Id", dataType: "int", isPrimaryKey: true, isNullable: false }, { name: "Name", dataType: "nvarchar", isPrimaryKey: false, isNullable: true }],
    };
    const domainCustomer: MetadataEntity = {
      ...customerEntity,
      fields: [{ name: "Id", dbColumn: "Id", dataType: "Number" }, { name: "Name", dbColumn: "Name", dataType: "Number" }],
    };
    const input = {
      graph: { entities: [domainCustomer, typedEntity(orderEntity)], relations: [domainRelation] },
      tables: typedTables([nullableName, orders]),
      chosen: typedTables([nullableName, orders]),
      relationships: [foreignKey],
      excludedColumns: {},
      entityName: (table: DatabaseTableOption) => table.name,
      fieldName: (_table: DatabaseTableOption, column: string) => column,
      relationNames: () => ({ lookup: "Customer", collection: "Orders" }),
    };
    const nameFieldOf = (result: ReturnType<typeof applyWizardToGraph>) => {
      if (!("graph" in result)) throw new Error(result.error);
      return result.graph.entities.find((entity) => entity.fields.some((field) => field.dbColumn === "Name"))?.fields.find((field) => field.dbColumn === "Name");
    };

    const pending = nameFieldOf(applyWizardToGraph({ ...input, decisions: { syncedFields: new Set(), removedRelations: new Set(), acceptedRelations: new Set(), removedEntities: new Set() } }));
    expect(pending).toMatchObject({ dataType: "Number" });

    const applied = nameFieldOf(applyWizardToGraph({ ...input, decisions: { syncedFields: new Set(["dbo.Customers|Name"]), removedRelations: new Set(), acceptedRelations: new Set(), removedEntities: new Set() } }));
    expect(applied).toMatchObject({ dataType: "String" });
  });

  it("reports database columns the entity does not map yet as new, without adding them", () => {
    const sparseOrder: MetadataEntity = { ...orderEntity, fields: [{ name: "Id", dbColumn: "Id" }] };
    const diff = diffOf({ entities: [customerEntity, sparseOrder], relations: [] });
    expect(diff.newColumns).toEqual([{ entity: "Order", dbColumn: "CustomerId" }]);
  });

  it("matches relations by table and key columns regardless of direction", () => {
    const reversed = { ...domainRelation, sourceEntity: "Customer", sourceFields: ["Id"], sourceRelationName: "Orders", targetEntity: "Order", targetFields: ["CustomerId"], targetRelationName: "Customer" };
    const diff = diffOf({ entities: [customerEntity, orderEntity], relations: [reversed] });
    expect(diff.missingRelations).toEqual([]);
    expect(diff.newRelations).toEqual([]);
  });

  it("reports domain relations missing in the database and database foreign keys missing in the domain", () => {
    const noForeignKey = diffOf({ entities: [customerEntity, orderEntity], relations: [domainRelation] }, []);
    expect(noForeignKey.missingRelations).toEqual([domainRelation]);

    const unmodeled = diffOf({ entities: [customerEntity, orderEntity], relations: [] });
    expect(unmodeled.newRelations).toEqual([foreignKey]);
  });

  it("lists a missing relation once even when the graph stores it twice", () => {
    const diff = diffOf({ entities: [customerEntity, orderEntity], relations: [domainRelation, { ...domainRelation }] }, []);
    expect(diff.missingRelations).toEqual([domainRelation]);
  });
});

describe("applyWizardToGraph DataType sync", () => {
  it("replaces a stale domain DataType with the database column's type", () => {
    const stale: MetadataEntity = { ...customerEntity, fields: [{ name: "Id", dbColumn: "Id", dataType: "Number" }, { name: "Name", dbColumn: "Name", dataType: "Number" }] };
    const result = apply({ graph: { entities: [stale, orderEntity], relations: [] } });
    expect("graph" in result && result.graph.entities[0].fields.find((field) => field.name === "Name")?.dataType).toBe("String");
  });
});

describe("domain wizard create mode", () => {
  it("marks CLR user-defined columns so queries read them as text", () => {
    const withUdt: DatabaseTableOption = {
      schema: "HumanResources",
      name: "Employee",
      columns: [
        { name: "BusinessEntityID", dataType: "int", isPrimaryKey: true, isNullable: false },
        { name: "OrganizationNode", dataType: "hierarchyid", isPrimaryKey: false, isNullable: true },
      ],
    };

    const result = applyWizardToGraph({
      graph: { entities: [], relations: [] },
      tables: [withUdt],
      chosen: [withUdt],
      relationships: [],
      excludedColumns: {},
      entityName: () => "Employee",
      fieldName: (_table, column) => column,
      relationNames: () => ({ lookup: "", collection: "" }),
    });

    expect("graph" in result && result.graph.entities[0].fields).toEqual([
      expect.objectContaining({ name: "BusinessEntityID", isUserDefinedType: false }),
      expect.objectContaining({ name: "OrganizationNode", isUserDefinedType: true }),
    ]);
  });

  it("carries primary key, identity and required flags from the database columns into new fields", () => {
    const withFlags: DatabaseTableOption = {
      schema: "dbo",
      name: "Employees",
      columns: [
        { name: "Id", dataType: "int", isPrimaryKey: true, isNullable: false, isIdentity: true },
        { name: "ManagerId", dataType: "int", isPrimaryKey: false, isNullable: true, isIdentity: false },
      ],
    };

    const result = applyWizardToGraph({
      graph: { entities: [], relations: [] },
      tables: [withFlags],
      chosen: [withFlags],
      relationships: [],
      excludedColumns: {},
      entityName: () => "Employee",
      fieldName: (_table, column) => column,
      relationNames: () => ({ lookup: "Manager", collection: "Reports" }),
    });

    expect("graph" in result && result.graph.entities[0].fields).toEqual([
      expect.objectContaining({ name: "Id", isPrimaryKey: true, isIdentity: true }),
      expect.objectContaining({ name: "ManagerId", isPrimaryKey: false, isIdentity: false }),
    ]);
  });

  it("marks a field required only when it is NOT NULL and has no default or identity", () => {
    const sellers: DatabaseTableOption = {
      schema: "dbo",
      name: "Sellers",
      columns: [
        { name: "Id", dataType: "int", isPrimaryKey: true, isNullable: false, isIdentity: true },
        { name: "Name", dataType: "nvarchar", isPrimaryKey: false, isNullable: false },
        { name: "Status", dataType: "nvarchar", isPrimaryKey: false, isNullable: false, defaultExpression: "('new')" },
        { name: "ManagerId", dataType: "int", isPrimaryKey: false, isNullable: true },
      ],
    };

    const result = applyWizardToGraph({
      graph: { entities: [], relations: [] },
      tables: [sellers],
      chosen: [sellers],
      relationships: [],
      excludedColumns: {},
      entityName: () => "Seller",
      fieldName: (_table, column) => column,
      relationNames: () => ({ lookup: "", collection: "" }),
    });

    expect("graph" in result && result.graph.entities[0].fields.map(({ name, isRequired }) => ({ name, isRequired }))).toEqual([
      { name: "Id", isRequired: false },
      { name: "Name", isRequired: true },
      { name: "Status", isRequired: false },
      { name: "ManagerId", isRequired: false },
    ]);
  });
});

describe("domain wizard edit mode", () => {
  it("seeds the selection from the domain in memory, keeping field names and excluding unmapped columns", () => {
    const seeded = seedWizardSelection([{ ...orderEntity, fields: [{ name: "OrderCustomer", dbColumn: "CustomerId" }] }], tables);

    expect([...seeded.selectedKeys]).toEqual(["dbo.Orders"]);
    expect(seeded.excludedColumns["dbo.Orders"]).toEqual(["Id"]);
    expect(seeded.fieldNames["dbo.Orders"]).toEqual({ CustomerId: "OrderCustomer" });
  });

  it("removes a deselected table's entity and relations, keeps unmanaged entities, and rejects duplicate names", () => {
    const manual: MetadataEntity = { name: "Notes", schema: null, dbTable: null, rawSql: "", fields: [] };
    const relation = {
      sourceEntity: "Order", sourceRelationName: "Customer", sourceFields: ["CustomerId"],
      targetEntity: "Customer", targetRelationName: "Orders", targetFields: ["Id"],
    };

    const removed = apply({
      graph: { entities: [customerEntity, orderEntity, manual], relations: [relation] },
      chosen: [customers],
      relationships: [],
    });
    expect("graph" in removed && removed.graph.entities.map((entity) => entity.name)).toEqual(["Customer", "Notes"]);
    expect("graph" in removed && removed.graph.relations).toEqual([]);

    expect(apply({ entityName: () => "Same" })).toEqual({ error: 'An entity named "Same" already exists in this domain.' });
  });

  it("generates a relation for a chosen foreign key once, and drops it when its column is excluded", () => {
    const generated = apply({ graph: { entities: [], relations: [] } });
    const expectedRelation = {
      sourceEntity: "Order", sourceRelationName: "Customer", sourceFields: ["CustomerId"],
      targetEntity: "Customer", targetRelationName: "Orders", targetFields: ["Id"],
    };
    expect("graph" in generated && generated.graph.relations).toEqual([expectedRelation]);

    const reapplied = apply({ graph: "graph" in generated ? generated.graph : { entities: [], relations: [] } });
    expect("graph" in reapplied && reapplied.graph.relations).toHaveLength(1);

    const excluded = apply({ excludedColumns: { "dbo.Orders": ["CustomerId"] } });
    expect("graph" in excluded && excluded.graph.relations).toEqual([]);
  });
});
