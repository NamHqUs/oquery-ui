import { describe, expect, it } from "vitest";
import { sqlStatementAtLine, splitSqlStatements } from "./sql-statements";

describe("splitSqlStatements", () => {
  it("splits on semicolons but not inside literals, identifiers, or comments", () => {
    const text = "SELECT 'a;b' FROM [x;y]; -- note; here\nSELECT \"c;d\" /* ; */ FROM t;";
    expect(splitSqlStatements(text).map((span) => span.text.trim())).toEqual([
      "SELECT 'a;b' FROM [x;y];",
      "-- note; here\nSELECT \"c;d\" /* ; */ FROM t;",
    ]);
  });

  it("keeps doubled quotes inside a literal", () => {
    expect(splitSqlStatements("SELECT 'it''s; ok'; SELECT 2")).toHaveLength(2);
  });
});

describe("sqlStatementAtLine", () => {
  const text = "SELECT 1;\nSELECT 2\nFROM t;\n\nSELECT 3;";

  it("returns the statement that spans the caret line", () => {
    expect(sqlStatementAtLine(text, 2)).toBe("SELECT 2\nFROM t;");
    expect(sqlStatementAtLine(text, 3)).toBe("SELECT 2\nFROM t;");
    expect(sqlStatementAtLine(text, 5)).toBe("SELECT 3;");
  });

  it("falls back to the first statement when the text has only one", () => {
    expect(sqlStatementAtLine("  SELECT 1  ", 9)).toBe("SELECT 1");
  });
});
