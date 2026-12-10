import { describe, expect, it } from "vitest";
import { domainMatchesMode, normalizeWorkspaceMode } from "./workspace-mode";

describe("workspace mode", () => {
  it("treats a missing or unknown mode as oQuery", () => {
    expect(normalizeWorkspaceMode(undefined)).toBe("oquery");
    expect(normalizeWorkspaceMode("bogus")).toBe("oquery");
    expect(normalizeWorkspaceMode("sql")).toBe("sql");
  });

  it("shows a domain only in the mode it belongs to", () => {
    expect(domainMatchesMode({ mode: "sql" }, "sql")).toBe(true);
    expect(domainMatchesMode({ mode: "sql" }, "oquery")).toBe(false);
    expect(domainMatchesMode({}, "oquery")).toBe(true);
  });
});
