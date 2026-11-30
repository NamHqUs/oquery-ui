import { describe, expect, it } from "vitest";
import type { DomainRelation } from "../domains/domain-model";
import { attachProjectionItem, lookupTargetForColumn, removeProjectionColumn, reorderProjectionColumns } from "./lookup-projection";

const relations: DomainRelation[] = [{
  sourceEntity: "User",
  sourceRelationName: "School",
  sourceFields: ["SchoolId"],
  targetEntity: "School",
  targetRelationName: "Users",
  targetFields: ["Id"],
}];

describe("lookupTargetForColumn", () => {
  it("maps a foreign-key column to its lookup relation", () => {
    expect(lookupTargetForColumn("User", "SchoolId", relations)).toEqual({ relationName: "School", refEntity: "School" });
  });

  it("returns null for a column that is not a relation key", () => {
    expect(lookupTargetForColumn("User", "Id", relations)).toBeNull();
    expect(lookupTargetForColumn("School", "Name", relations)).toBeNull();
  });
});

describe("attachProjectionItem", () => {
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
