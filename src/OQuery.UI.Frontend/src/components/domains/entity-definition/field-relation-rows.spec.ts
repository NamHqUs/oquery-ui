import { describe, expect, it } from "vitest";
import type { DomainRelation } from "../domain-model";
import { buildFieldRelationRows } from "./field-relation-rows";

const fields = [
  { name: "Id", isPrimaryKey: true },
  { name: "Code", isPrimaryKey: true },
  { name: "SellerId" },
  { name: "Note" },
];

describe("buildFieldRelationRows", () => {
  it("attaches a lookup to its field and puts collections under the last primary key", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Order", sourceRelationName: "Seller", sourceFields: ["SellerId"], targetEntity: "Seller", targetRelationName: "Orders", targetFields: ["Id"] },
      { sourceEntity: "Line", sourceRelationName: "Order", sourceFields: ["OrderCode"], targetEntity: "Order", targetRelationName: "Lines", targetFields: ["Code"] },
    ];
    const rows = buildFieldRelationRows(fields, "Order", relations);
    const keys = rows.map((row) => (row.kind === "field" ? `field:${row.fieldIndex}` : row.kind));
    expect(keys).toEqual(["field:0", "field:1", "collection", "field:2", "field:3"]);
    const seller = rows[3];
    expect(seller.kind === "field" && seller.pair?.name).toBe("Seller");
    expect(seller.kind === "field" && seller.showRelation).toBe(true);
  });

  it("shows the relation name only on the first row of a composite lookup", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Order", sourceRelationName: "Seller", sourceFields: ["Id", "Code"], targetEntity: "Seller", targetRelationName: "Orders", targetFields: ["A", "B"] },
    ];
    const rows = buildFieldRelationRows(fields, "Order", relations).filter((row) => row.kind === "field" && row.pair);
    expect(rows.map((row) => row.kind === "field" && row.showRelation)).toEqual([true, false]);
  });

  it("puts unmatched lookups at the bottom", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Order", sourceRelationName: "Ghost", sourceFields: ["Missing"], targetEntity: "Seller", targetRelationName: "Orders", targetFields: ["Id"] },
    ];
    const rows = buildFieldRelationRows(fields, "Order", relations);
    expect(rows[rows.length - 1]!.kind).toBe("unmatched");
  });

  it("keeps a self-relation's unpicked lookup out of the bottom rows", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Order", sourceRelationName: "Parent", sourceFields: [""], targetEntity: "Order", targetRelationName: "Children", targetFields: ["Id"] },
    ];
    const rows = buildFieldRelationRows(fields, "Order", relations);
    expect(rows.some((row) => row.kind === "unmatched")).toBe(false);
    expect(rows.filter((row) => row.kind === "collection")).toHaveLength(1);
  });

  it("attaches a self-relation's picked lookup to its field row", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Order", sourceRelationName: "Parent", sourceFields: ["SellerId"], targetEntity: "Order", targetRelationName: "Children", targetFields: ["Id"] },
    ];
    const rows = buildFieldRelationRows(fields, "Order", relations);
    expect(rows.find((row) => row.kind === "field" && row.fieldIndex === 2 && row.pair)).toMatchObject({ pair: { name: "Parent" } });
    expect(rows.some((row) => row.kind === "unmatched")).toBe(false);
  });

  it("places collections after the last field when there is no primary key", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Line", sourceRelationName: "Order", sourceFields: ["OrderId"], targetEntity: "Order", targetRelationName: "Lines", targetFields: ["Id"] },
    ];
    const rows = buildFieldRelationRows([{ name: "Id" }, { name: "Note" }], "Order", relations);
    expect(rows.map((row) => row.kind)).toEqual(["field", "field", "collection"]);
  });

  it("matches a lookup to a field by its database column", () => {
    const relations: DomainRelation[] = [
      { sourceEntity: "Order", sourceRelationName: "Seller", sourceFields: ["seller_id"], targetEntity: "Seller", targetRelationName: "Orders", targetFields: ["Id"] },
    ];
    const rows = buildFieldRelationRows([{ name: "SellerId", dbColumn: "Seller_Id" }], "Order", relations);
    expect(rows[0]).toMatchObject({ kind: "field", fieldIndex: 0, pair: { name: "Seller" } });
  });
});
