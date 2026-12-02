import { describe, expect, it } from "vitest";
import type { DomainRelation, MetadataEntity } from "../domains/domain-model";
import { moveColumn, pathColumns, relationPickerChildren } from "./relation-picker-model";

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

    expect(nodes.find((node) => node.expression === "School.DistrictId")?.lookupExpression).toBe("School.District");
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

describe("pathColumns and moveColumn", () => {
  const columns = ["Id", "Manager.Name", "Name", "Manager.Department.Name", "Manager.Id"];

  it("selects the direct fields of a path in grid order", () => {
    expect(pathColumns(columns, null)).toEqual(["Id", "Name"]);
    expect(pathColumns(columns, "Manager")).toEqual(["Manager.Name", "Manager.Id"]);
  });

  it("moves a path field among the path's columns and leaves other columns in place", () => {
    expect(moveColumn(columns, "Manager", "Manager.Id", 0)).toEqual(["Id", "Manager.Id", "Name", "Manager.Department.Name", "Manager.Name"]);
    expect(moveColumn(columns, null, "Name", 0)).toEqual(["Name", "Manager.Name", "Id", "Manager.Department.Name", "Manager.Id"]);
    expect(moveColumn(["Id", "Name", "Age"], null, "Age", 0)).toEqual(["Age", "Id", "Name"]);
  });
});
