import { describe, expect, it } from "vitest";
import { fieldSuggestions, identifierBeforeCaret } from "./grid-field-suggest";

describe("identifierBeforeCaret", () => {
  it("returns the identifier that ends at the caret", () => {
    expect(identifierBeforeCaret("Price * Qty", 11)).toEqual({ start: 8, prefix: "Qty" });
  });

  it("returns an empty prefix when the caret follows an operator or space", () => {
    expect(identifierBeforeCaret("Price * ", 8)).toEqual({ start: 8, prefix: "" });
  });
});

describe("fieldSuggestions", () => {
  const names = ["OrderId", "Quantity", "Price", "Qty"];

  it("matches field names that start with the prefix, ignoring case", () => {
    expect(fieldSuggestions(names, "q")).toEqual(["Quantity", "Qty"]);
  });

  it("leaves out a name that already equals the prefix", () => {
    expect(fieldSuggestions(names, "Price")).toEqual([]);
  });
});
