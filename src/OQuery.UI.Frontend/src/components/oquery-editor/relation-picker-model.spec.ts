import { describe, expect, it } from "vitest";
import type { DomainRelation, MetadataEntity } from "../domains/domain-model";
import { columnGroupOf, moveColumn, relationPickerChildren } from "./relation-picker-model";

const entities: MetadataEntity[] = [
  { name: "User", fields: [{ name: "Id" }, { name: "Name" }, { name: "SchoolId" }, { name: "ManagerId" }] },
  { name: "School", fields: [{ name: "Id" }, { name: "Name" }, { name: "DistrictId" }] },
  { name: "District", fields: [{ name: "Id" }, { name: "Name" }] },
];

const relations: DomainRelation[] = [
  { sourceEntity: "User", sourceRelationName: "School", sourceFields: ["SchoolId"], targetEntity: "School", targetRelationName: "Users", targetFields: ["Id"] },
  { sourceEntity: "User", sourceRelationName: "Manager", sourceFields: ["ManagerId"], targetEntity: "User", targetRelationName: "Members", targetFields: ["Id"] },
  { sourceEntity: "School", sourceRelationName: "District", sourceFields: ["DistrictId"], targetEntity: "District", targetRelationName: "Schools", targetFields: ["Id"] },
];

const children = (expression: string | null) => relationPickerChildren({ rootEntity: "User", expression, relations, entities });

describe("relationPickerChildren", () => {
  it("lists the root fields, then only its collection relations with their key mappings", () => {
    const nodes = children(null);

    expect(nodes.map((node) => node.label)).toEqual(["Id", "Name", "SchoolId", "ManagerId", "Members"]);
    expect(nodes.find((node) => node.label === "Members")).toMatchObject({ side: "target", mapping: "Id ← User.ManagerId" });
  });

  it("lists the fields and collection relations of a lookup as full dotted paths", () => {
    const nodes = children("School");

    expect(nodes.filter((node) => node.kind === "field").map((node) => node.expression)).toEqual(["School.Id", "School.Name", "School.DistrictId"]);
    expect(nodes.filter((node) => node.kind === "relation").map((node) => [node.expression, node.side])).toEqual([
      ["School.Users", "target"],
    ]);
  });

  it("marks a foreign-key field with the lookup relation it leads to", () => {
    const nodes = children("School");

    expect(nodes.find((node) => node.expression === "School.DistrictId")).toMatchObject({
      lookupExpression: "School.District",
      lookupName: "District",
      lookupRefEntity: "District",
    });
    expect(nodes.find((node) => node.expression === "School.Name")?.lookupExpression).toBeUndefined();
  });

  it("nests recursively, so a self-relation path extends its parent", () => {
    expect(children("Manager.School").map((node) => node.expression)).toContain("Manager.School.Name");
  });

  it("keeps offering relations at any depth, so a self-relation chain reaches every level", () => {
    const deep = "Manager.Manager.Manager.Manager";
    const nodes = children(deep);

    expect(nodes.map((node) => node.expression)).toEqual(expect.arrayContaining([`${deep}.Name`, `${deep}.Members`]));
    expect(nodes.find((node) => node.expression === `${deep}.ManagerId`)?.lookupExpression).toBe(`${deep}.Manager`);
  });

  it("returns nothing for a path that is not a relation", () => {
    expect(children("Name.Missing")).toEqual([]);
  });
});

describe("columnGroupOf", () => {
  const collections = ["Orders", "Orders.Items"];

  it("keeps a lookup under a nested collection in that collection's group", () => {
    expect(columnGroupOf("Orders.Items.Product.Name", collections)).toBe("Orders.Items");
    expect(columnGroupOf("Orders.Items.Quantity", collections)).toBe("Orders.Items");
  });

  it("puts columns whose collection name differs only in case in one group", () => {
    expect(columnGroupOf("Orders.items.id", collections)).toBe("Orders.Items");
    expect(columnGroupOf("Orders.items.Product.Name", collections)).toBe("Orders.Items");
  });

  it("groups a collection aggregate with its collection and a root lookup with the root", () => {
    expect(columnGroupOf("Orders.Count()", collections)).toBe("Orders");
    expect(columnGroupOf("Manager.Name", collections)).toBe("");
    expect(columnGroupOf("Id", collections)).toBe("");
  });
});

describe("moveColumn", () => {
  const columns = ["Id", "Manager.Name", "Name", "Manager.Department.Name", "Manager.Id"];

  it("moves a column to a position in the full column order", () => {
    expect(moveColumn(columns, "Manager.Id", 1)).toEqual(["Id", "Manager.Id", "Manager.Name", "Name", "Manager.Department.Name"]);
    expect(moveColumn(columns, "Id", 4)).toEqual(["Manager.Name", "Name", "Manager.Department.Name", "Manager.Id", "Id"]);
    expect(moveColumn(["Id", "Name", "Age"], "Age", 0)).toEqual(["Age", "Id", "Name"]);
  });

  it("returns the columns unchanged when the column is not visible", () => {
    expect(moveColumn(columns, "Missing", 0)).toBe(columns);
  });
});
