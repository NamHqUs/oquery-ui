import { describe, expect, it } from "vitest";
import type { DomainRelation } from "../domains/domain-model";
import { attachProjectionItem, lookupExpression, lookupFilterColumn, lookupTargetForColumn, removeProjectionColumn, reorderProjectionColumns } from "./lookup-projection";

const relations: DomainRelation[] = [{
  sourceEntity: "User",
  sourceRelationName: "School",
  sourceFields: ["SchoolId"],
  targetEntity: "School",
  targetRelationName: "Users",
  targetFields: ["Id"],
}, {
  sourceEntity: "School",
  sourceRelationName: "District",
  sourceFields: ["DistrictId"],
  targetEntity: "District",
  targetRelationName: "Schools",
  targetFields: ["Id"],
}, {
  sourceEntity: "Employee",
  sourceRelationName: "Manager",
  sourceFields: ["ManagerId"],
  targetEntity: "Employee",
  targetRelationName: "Reports",
  targetFields: ["Id"],
}];

describe("lookupTargetForColumn", () => {
  it("maps a foreign-key column to its lookup relation", () => {
    expect(lookupTargetForColumn("User", "SchoolId", relations)).toEqual({ relationName: "School", refEntity: "School", path: ["School"], refKey: "Id", fkColumn: "SchoolId" });
  });

  it("maps a related projection column to the relation's foreign-key lookup", () => {
    expect(lookupTargetForColumn("User", "School.Name", relations)).toEqual({ relationName: "School", refEntity: "School", path: ["School"], refKey: "Id", fkColumn: "SchoolId" });
  });

  it("maps a lookup column reached through collections to that lookup, reading the key of the holding entity", () => {
    expect(lookupTargetForColumn("Seller", "Orders.Items.Product.Name", nested))
      .toEqual({ relationName: "Product", refEntity: "Product", path: ["Orders", "Items", "Product"], refKey: "Id", fkColumn: "Orders.Items.ProductId" });
    expect(lookupExpression({ relationName: "Product", refEntity: "Product", path: ["Orders", "Items", "Product"] }, "Name")).toBe("Orders.Items.Product.Name");
  });

  it("maps a dotted column through a collection to that collection, unfiltered", () => {
    expect(lookupTargetForColumn("School", "Users.Name", relations)).toEqual({ relationName: "Users", refEntity: "User", path: ["Users"] });
    expect(lookupExpression({ relationName: "Users", refEntity: "User", path: ["Users"] }, "Email")).toBe("Users.Email");
  });

  it("returns null for a column that is not a relation key", () => {
    expect(lookupTargetForColumn("User", "Id", relations)).toBeNull();
    expect(lookupTargetForColumn("School", "Name", relations)).toBeNull();
  });

  it("extends the path of a nested lookup from the parent entity", () => {
    expect(lookupTargetForColumn("School", "DistrictId", relations, ["School"]))
      .toEqual({ relationName: "District", refEntity: "District", path: ["School", "District"], refKey: "Id", fkColumn: "School.DistrictId" });
    expect(lookupExpression({ relationName: "District", refEntity: "District", path: ["School", "District"] }, "Name")).toBe("School.District.Name");
  });

  it("keeps offering a lookup beyond four levels, so a self-relation chain has no fixed depth", () => {
    expect(lookupTargetForColumn("Employee", "ManagerId", relations, ["Manager", "Manager", "Manager", "Manager"]))
      .toEqual({ relationName: "Manager", refEntity: "Employee", path: ["Manager", "Manager", "Manager", "Manager", "Manager"], refKey: "Id", fkColumn: "Manager.Manager.Manager.Manager.ManagerId" });
  });

  it("continues a self-relation chain with the full dotted path", () => {
    expect(lookupTargetForColumn("Employee", "ManagerId", relations, ["Manager"]))
      .toEqual({ relationName: "Manager", refEntity: "Employee", path: ["Manager", "Manager"], refKey: "Id", fkColumn: "Manager.ManagerId" });
    expect(lookupExpression({ relationName: "Manager", refEntity: "Employee", path: ["Manager", "Manager"] }, "Name")).toBe("Manager.Manager.Name");
  });

  it("names a self-lookup by its foreign-key side, whichever way the relation is stored", () => {
    const stored = [{ sourceEntity: "Employee", sourceRelationName: "Members", sourceFields: ["Id"], targetEntity: "Employee", targetRelationName: "Manager", targetFields: ["ManagerId"] }];
    expect(lookupTargetForColumn("Employee", "ManagerId", stored)).toEqual({ relationName: "Manager", refEntity: "Employee", path: ["Manager"], refKey: "Id", fkColumn: "ManagerId" });
    expect(lookupTargetForColumn("Employee", "Id", stored)).toBeNull();
  });

  it("resolves a foreign-key column reached through collections to its lookup", () => {
    expect(lookupTargetForColumn("Seller", "Orders.Items.ProductId", nested))
      .toEqual({ relationName: "Product", refEntity: "Product", path: ["Orders", "Items", "Product"], refKey: "Id", fkColumn: "Orders.Items.ProductId" });
  });
});

const nested: DomainRelation[] = [
  { sourceEntity: "Seller", sourceRelationName: "Orders", sourceFields: ["Id"], targetEntity: "Order", targetRelationName: "Seller", targetFields: ["SellerId"] },
  { sourceEntity: "Order", sourceRelationName: "Items", sourceFields: ["Id"], targetEntity: "Item", targetRelationName: "Order", targetFields: ["OrderId"] },
  { sourceEntity: "Item", sourceRelationName: "Product", sourceFields: ["ProductId"], targetEntity: "Product", targetRelationName: "Items", targetFields: ["Id"] },
];

describe("lookupFilterColumn", () => {
  const product = { relationName: "Product", refEntity: "Product", path: ["Orders", "Items", "Product"], refKey: "Id", fkColumn: "Orders.Items.ProductId" };

  it("filters the referenced key for a foreign-key cell", () => {
    expect(lookupFilterColumn(product, "Orders.Items.ProductId")).toBe("Id");
  });

  it("filters the lookup field a related cell shows, so a name cell filters Name", () => {
    expect(lookupFilterColumn(product, "Orders.Items.Product.Name")).toBe("Name");
  });

  it("filters the browsed collection's own column for a collection cell", () => {
    expect(lookupFilterColumn({ relationName: "Items", refEntity: "Item", path: ["Orders", "Items"] }, "Orders.Items.Quantity")).toBe("Quantity");
  });
});

describe("attachProjectionItem", () => {
  it("places a multi-hop expression after its parent group, or after the foreign key when there is none", () => {
    expect(attachProjectionItem("User: Id, SchoolId, School.Name, Name", "User", "SchoolId", "School.District.Name"))
      .toBe("User: Id, SchoolId, School.Name, School.District.Name, Name");
    expect(attachProjectionItem("User: SchoolId, School.Name, School.District.Name", "User", "SchoolId", "School.District.Code"))
      .toBe("User: SchoolId, School.Name, School.District.Name, School.District.Code");
    expect(attachProjectionItem("User: Id, SchoolId, Name", "User", "SchoolId", "School.District.Name"))
      .toBe("User: Id, SchoolId, School.District.Name, Name");
  });

  it("inserts the expression right after the foreign-key item in a header projection", () => {
    expect(attachProjectionItem("User: Id, SchoolId, Name", "User", "SchoolId", "School.Name"))
      .toBe("User: Id, SchoolId, School.Name, Name");
  });

  it("keeps an alias on the foreign-key item", () => {
    expect(attachProjectionItem("User: SchoolId SId,\n  Name", "User", "SchoolId", "School.Name"))
      .toBe("User: SchoolId SId, School.Name,\n  Name");
  });

  it("works on the Select line of a query with joins and leaves the Where clause alone", () => {
    const text = "Staff is User:\n  Select Id,\n    SchoolId\n  Where SchoolId = <1>";
    expect(attachProjectionItem(text, "Staff", "SchoolId", "School.Name"))
      .toBe("Staff is User:\n  Select Id,\n    SchoolId, School.Name\n  Where SchoolId = <1>");
  });

  it("expands a wildcard to the entity's fields and inserts the column next to the key", () => {
    const entities = [{ name: "User", fields: [{ name: "Id" }, { name: "ManagerId" }, { name: "SchoolId" }, { name: "Name" }] }];
    expect(attachProjectionItem("User: *", "User", "SchoolId", "School.Name", entities))
      .toBe("User: Id, ManagerId, SchoolId, School.Name, Name");
  });

  it("expands an empty projection to all of the entity's fields", () => {
    const entities = [{ name: "User", fields: [{ name: "Id" }, { name: "SchoolId" }, { name: "Name" }] }];
    expect(attachProjectionItem("User:", "User", "SchoolId", "School.Name", entities))
      .toBe("User: Id, SchoolId, School.Name, Name");
    expect(attachProjectionItem("User:\n  Where Id > <1>", "User", "SchoolId", "School.Name", entities))
      .toBe("User: Id, SchoolId, School.Name, Name\n  Where Id > <1>");
  });

  it("keeps explicit items next to a wildcard without repeating them", () => {
    const entities = [{ name: "User", fields: [{ name: "Id" }, { name: "SchoolId" }, { name: "Name" }] }];
    expect(attachProjectionItem("User: *, Name", "User", "SchoolId", "School.Name", entities))
      .toBe("User: Id, SchoolId, School.Name, Name");
  });

  it("changes only the named context", () => {
    const text = "Users: SchoolId\nStaff is User: SchoolId";
    expect(attachProjectionItem(text, "Staff", "SchoolId", "School.Name")).toBe("Users: SchoolId\nStaff is User: SchoolId, School.Name");
  });

  it("returns the text unchanged when the expression is already projected", () => {
    const text = "User: SchoolId, School.Name";
    expect(attachProjectionItem(text, "User", "SchoolId", "School.Name")).toBe(text);
  });

  it("returns null when the foreign key is not projected and there is no wildcard", () => {
    expect(attachProjectionItem("User: Id\n  Where SchoolId = <1>", "User", "SchoolId", "School.Name")).toBeNull();
  });
});

describe("removeProjectionColumn", () => {
  it("removes a middle, last, or only item with its separator", () => {
    expect(removeProjectionColumn("User: Id, School.Name, Name", "User", "School.Name")).toBe("User: Id, Name");
    expect(removeProjectionColumn("User: Id, School.Name", "User", "School.Name")).toBe("User: Id");
    expect(removeProjectionColumn("User: School.Name", "User", "School.Name")).toBe("User:");
  });

  it("returns null when no item produces the column", () => {
    expect(removeProjectionColumn("User: Id, Name", "User", "School.Name")).toBeNull();
  });

  it("removes a root column such as Id, not only attached columns", () => {
    expect(removeProjectionColumn("User: Id, Name", "User", "Id")).toBe("User: Name");
  });

  it("expands a wildcard or empty projection before removing the column", () => {
    const entities = [{ name: "User", fields: [{ name: "Id" }, { name: "SchoolId" }, { name: "Name" }] }];
    expect(removeProjectionColumn("User: *", "User", "Id", entities)).toBe("User: SchoolId, Name");
    expect(removeProjectionColumn("User:", "User", "Name", entities)).toBe("User: Id, SchoolId");
    expect(removeProjectionColumn("User:", "User", "Name")).toBeNull();
  });
});

describe("reorderProjectionColumns", () => {
  it("moves projection items into the given column order", () => {
    expect(reorderProjectionColumns("User: Id, Name, SchoolId", "User", ["SchoolId", "Id", "Name"]))
      .toBe("User: SchoolId, Id, Name");
  });

  it("matches an aliased item by its alias and keeps line breaks between items", () => {
    const text = "User: SchoolId SId,\n  Name as Label";
    expect(reorderProjectionColumns(text, "User", ["Label", "SId"])).toBe("User: Name as Label,\n  SchoolId SId");
  });

  it("expands a wildcard before reordering", () => {
    const entities = [{ name: "User", fields: [{ name: "Id" }, { name: "SchoolId" }, { name: "Name" }] }];
    expect(reorderProjectionColumns("User: *", "User", ["Name", "Id", "SchoolId"], entities)).toBe("User: Name, Id, SchoolId");
  });

  it("returns null when a column does not match a projection item", () => {
    expect(reorderProjectionColumns("User: Id, Name", "User", ["Id", "Unknown"])).toBeNull();
  });
});

describe("wildcard paths", () => {
  const orderRelations: DomainRelation[] = [{
    sourceEntity: "Order",
    sourceRelationName: "Customer",
    sourceFields: ["CustomerId"],
    targetEntity: "Customer",
    targetRelationName: "Orders",
    targetFields: ["Id"],
  }, {
    sourceEntity: "Item",
    sourceRelationName: "Order",
    sourceFields: ["OrderId"],
    targetEntity: "Order",
    targetRelationName: "Items",
    targetFields: ["Id"],
  }];
  const orderEntities = [
    { name: "Customer", fields: [{ name: "Id" }, { name: "Name" }] },
    { name: "Order", fields: [{ name: "Id" }, { name: "CustomerId" }, { name: "Status" }] },
    { name: "Item", fields: [{ name: "Id" }, { name: "OrderId" }, { name: "Price" }] },
  ];

  it("expands Path.* to the related entity's fields with the full path", () => {
    expect(removeProjectionColumn("Customer: Orders.*", "Customer", "Orders.Status", orderEntities, orderRelations))
      .toBe("Customer: Orders.Id, Orders.CustomerId");
  });

  it("expands a multi-hop Path.* such as Orders.Items.*", () => {
    expect(removeProjectionColumn("Customer: Orders.Items.*", "Customer", "Orders.Items.Price", orderEntities, orderRelations))
      .toBe("Customer: Orders.Items.Id, Orders.Items.OrderId");
  });

  it("expands every wildcard in one projection and keeps explicit items once", () => {
    const text = "Customer: *, Orders.*, Orders.Items.*";
    expect(removeProjectionColumn(text, "Customer", "Name", orderEntities, orderRelations))
      .toBe("Customer: Id, Orders.Id, Orders.CustomerId, Orders.Status, Orders.Items.Id, Orders.Items.OrderId, Orders.Items.Price");
    expect(removeProjectionColumn("Customer: Orders.Id, Orders.*", "Customer", "Orders.Status", orderEntities, orderRelations))
      .toBe("Customer: Orders.Id, Orders.CustomerId");
  });

  it("returns null when a path is not a relation", () => {
    expect(removeProjectionColumn("Customer: Unknown.*", "Customer", "Unknown.Id", orderEntities, orderRelations)).toBeNull();
  });
});
