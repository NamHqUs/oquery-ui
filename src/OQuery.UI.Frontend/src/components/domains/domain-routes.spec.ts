import { describe, expect, it } from "vitest";
import { domainCreatePath, domainDiagramPath, domainDiagramRouteOf, domainEditPath } from "./domain-routes";

describe("domain routes", () => {
  it("puts the project, mode and domain in the metadata path", () => {
    expect(domainDiagramPath("proj 1", "sql", "dom/2")).toBe("/domains/proj%201/sql/dom%2F2");
  });

  it("round-trips the view, create and edit routes", () => {
    expect(domainDiagramRouteOf(domainDiagramPath("p1", "oquery", "main"))).toEqual({ kind: "view", projectId: "p1", mode: "oquery", domainId: "main" });
    expect(domainDiagramRouteOf(domainCreatePath("p1", "sql"))).toEqual({ kind: "create", projectId: "p1", mode: "sql" });
    expect(domainDiagramRouteOf(domainEditPath("p1", "sql", "d1"))).toEqual({ kind: "edit", projectId: "p1", mode: "sql", domainId: "d1" });
  });

  it("treats a missing or unknown mode as oquery", () => {
    expect(domainDiagramRouteOf("/domains/p1")).toEqual({ kind: "view", projectId: "p1", mode: "oquery", domainId: "" });
  });
});
