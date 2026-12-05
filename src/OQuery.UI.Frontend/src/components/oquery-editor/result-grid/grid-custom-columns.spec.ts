import { describe, expect, it } from "vitest";
import { aggregateOfForm, aliasBaseOf, type AggregateForm } from "./grid-custom-columns";

const form = (overrides: Partial<AggregateForm>): AggregateForm => ({ fn: "Count", column: "", distinct: false, expression: "", condition: "", ...overrides });

describe("aggregateOfForm", () => {
  it("counts rows when no column is picked", () => {
    expect(aggregateOfForm(form({}))).toEqual({ aggregate: { fn: "Count", field: undefined, distinct: undefined, condition: undefined } });
  });

  it("counts distinct values of a column with an optional condition", () => {
    expect(aggregateOfForm(form({ column: "Id", distinct: true, condition: "  Status = <Completed>  " }))).toEqual({
      aggregate: { fn: "Count", field: "Id", distinct: true, condition: "Status = <Completed>" },
    });
  });

  it("refuses Count distinct without a column", () => {
    expect(aggregateOfForm(form({ distinct: true }))).toEqual({ problem: "Distinct needs a column." });
  });

  it("keeps a multi-line expression for Sum and never marks it distinct", () => {
    const expression = "Price *\n  Quantity";
    expect(aggregateOfForm(form({ fn: "Sum", expression, distinct: true, column: "Id" }))).toEqual({
      aggregate: { fn: "Sum", field: expression, condition: undefined },
    });
  });

  it("refuses Sum, Avg, Min, or Max without an expression", () => {
    expect(aggregateOfForm(form({ fn: "Avg", expression: "   " }))).toEqual({ problem: "Enter an expression." });
  });
});

describe("aliasBaseOf", () => {
  it("names an aggregate by its function, so an expression never reaches the name", () => {
    expect(aliasBaseOf({ fn: "Count", distinct: true })).toBe("CountDistinct");
    expect(aliasBaseOf({ fn: "Sum" })).toBe("Sum");
  });
});
