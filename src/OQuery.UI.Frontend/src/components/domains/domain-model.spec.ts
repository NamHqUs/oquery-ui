import { describe, expect, it } from "vitest";
import { fieldConstraints, navigableRelationsForEntity, relationsForEntity, type DomainRelation } from "./domain-model";

describe("fieldConstraints", () => {
  it("reports the primary key, identity and NOT NULL state from database metadata", () => {
    expect(fieldConstraints({ name: "Id", isPrimaryKey: true, isIdentity: true, hasDefault: true, isNullable: false })).toEqual({
      primaryKey: true,
      identity: true,
      nullable: false,
      defaultText: null,
    });
  });

  it("quotes a string default and marks a non-literal default as DEFAULT", () => {
    expect(fieldConstraints({ name: "Status", hasDefault: true, defaultValue: "new", isNullable: true }).defaultText).toBe("'new'");
    expect(fieldConstraints({ name: "CreatedAt", hasDefault: true, defaultValue: null }).defaultText).toBe("DEFAULT");
  });

  it("leaves nullable unknown for raw SQL fields", () => {
    expect(fieldConstraints({ name: "Total", isRawSql: true, isNullable: true }).nullable).toBeNull();
  });
});

describe("navigableRelationsForEntity", () => {
  it("returns both sides of a self-referencing relation", () => {
    const relations: DomainRelation[] = [{
      sourceEntity: "User",
      sourceRelationName: "Members",
      sourceFields: ["Id"],
      targetEntity: "User",
      targetRelationName: "Manager",
      targetFields: ["ManagerId"],
    }];

    const views = navigableRelationsForEntity("User", relations);

    expect(views.map(view => [view.side, view.name])).toEqual([["source", "Manager"], ["target", "Members"]]);
    expect(relationsForEntity("User", relations)).toHaveLength(1);
  });
});

describe("relationsForEntity", () => {
  it("returns one row for a self-referencing relation", () => {
    const relations: DomainRelation[] = [{
      sourceEntity: "User",
      sourceRelationName: "Manager",
      sourceFields: ["ManagerId"],
      targetEntity: "User",
      targetRelationName: "Reports",
      targetFields: ["Id"],
    }];

    const views = relationsForEntity("User", relations);

    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ relationIndex: 0, side: "source", name: "Manager", refEntity: "User" });
  });

  it("returns the target-side view for a relation pointing at the entity", () => {
    const relations: DomainRelation[] = [{
      sourceEntity: "Order",
      sourceRelationName: "Customer",
      sourceFields: ["CustomerId"],
      targetEntity: "User",
      targetRelationName: "Orders",
      targetFields: ["Id"],
    }];

    const views = relationsForEntity("User", relations);

    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ side: "target", name: "Orders", refEntity: "Order" });
  });
});
