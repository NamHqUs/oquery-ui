import { describe, expect, it, vi } from "vitest";
import { highlightInto } from "./grid-highlight";

// Stands in for Monaco's tokenizer: "where" is a keyword and every other word is an identifier.
vi.mock("../oquery-monaco-setup", () => ({
  monaco: {
    editor: {
      tokenize: (text: string) => text.split("\n").map((line) => {
        const tokens: { offset: number; type: string }[] = [];
        for (const match of line.matchAll(/\S+|\s+/g)) {
          const type = match[0] === "where" ? "keyword.oquery" : "identifier.oquery";
          tokens.push({ offset: match.index!, type });
        }
        return tokens;
      }),
    },
  },
}));

describe("OQuery text view highlighting", () => {
  it("keeps the text unchanged and colors keywords with the editor's token color", () => {
    const pre = document.createElement("pre");
    const text = "Customers: Id\nwhere Id";
    highlightInto(pre, text, "oquery");
    expect(pre.textContent).toBe(text);
    const keyword = [...pre.querySelectorAll("span")].find((span) => span.textContent === "where");
    expect(keyword?.style.color).toBe("rgb(181, 253, 202)");
  });

  it("marks an entity header name as a table key, as the editor does", () => {
    const pre = document.createElement("pre");
    highlightInto(pre, "Customers: Id", "oquery");
    const key = [...pre.querySelectorAll("span")].find((span) => span.textContent === "Customers");
    expect(key?.className).toBe("query-oquery-table-key");
  });
});
