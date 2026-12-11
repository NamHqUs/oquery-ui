import { describe, expect, it } from "vitest";
import { parseDomainFile } from "./open-project-items";

describe("parseDomainFile", () => {
  it("reads the stored Id, Name and Mode keys regardless of case", () => {
    const domain = parseDomainFile(JSON.stringify({ Id: "sales", Name: "Sales", Mode: "sql" }), "sales.json");

    expect(domain).toMatchObject({ id: "sales", name: "Sales", mode: "sql" });
  });

  it("defaults the mode to oquery when the file has none", () => {
    expect(parseDomainFile(JSON.stringify({ id: "main", name: "Main" }), "main.json").mode).toBe("oquery");
  });

  it("rejects the legacy fullDomain format", () => {
    const text = JSON.stringify({ Id: "main", Name: "Main", FullDomain: {} });

    expect(() => parseDomainFile(text, "main.json")).toThrow("legacy format");
  });

  it("rejects a file without an Id", () => {
    expect(() => parseDomainFile(JSON.stringify({ Name: "Main" }), "main.json")).toThrow("no Id");
  });
});
