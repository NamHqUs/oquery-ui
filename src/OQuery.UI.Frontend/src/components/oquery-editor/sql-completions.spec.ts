import { describe, expect, it } from "vitest";
import { getSqlCompletions, sqlTablesFromEntities, type SqlSuggestionTable } from "./sql-completions";

const tables: SqlSuggestionTable[] = [
  { name: "Customer", schema: "sales", columns: ["CustomerId", "Name"] },
  { name: "Order", schema: null, columns: ["OrderId", "CustomerId"] },
];

const complete = (text: string) => getSqlCompletions(tables, text, text.length);

describe("getSqlCompletions", () => {
  it("offers only the columns of the alias before a dot", () => {
    const text = "select c.  from sales.Customer c";
    const items = getSqlCompletions(tables, text, "select c.".length);
    expect(items.map((item) => item.label)).toEqual(["CustomerId", "Name"]);
  });

  it("offers columns of the tables the statement reads, plus table names and keywords", () => {
    const labels = complete("select * from sales.Customer c join [Order] o on ").map((item) => item.label);
    expect(labels).toContain("Customer");
    expect(labels).toContain("Order");
    expect(labels).toContain("Name");
    expect(labels).toContain("OrderId");
    expect(labels).toContain("JOIN");
  });

  it("inserts a table with its schema when it has one", () => {
    const table = complete("select ").find((item) => item.kind === "table" && item.label === "Customer");
    expect(table?.insertText).toBe("sales.Customer");
  });
});

describe("sqlTablesFromEntities", () => {
  it("uses the database table and column names", () => {
    const [table] = sqlTablesFromEntities([{
      name: "Customer",
      schema: "sales",
      dbTable: "CUSTOMER_TBL",
      fields: [{ name: "Id", dbColumn: "CUSTOMER_ID" }, { name: "Label" }],
    }]);
    expect(table).toEqual({ name: "CUSTOMER_TBL", schema: "sales", columns: ["CUSTOMER_ID", "Label"] });
  });
});
