import { describe, expect, it } from "vitest";
import type { ResultGridDeleteNode } from "../../services/result-grid-service";
import { buildDeleteDiagram } from "./delete-diagram-model";

function node(id: string, entityName: string, status: ResultGridDeleteNode["status"], relation: string | null, children: ResultGridDeleteNode[] = []): ResultGridDeleteNode {
  return { id, entityName, relation, values: { Id: id }, status, children };
}

describe("buildDeleteDiagram", () => {
  it("draws a record reached by two paths once, with an edge from each parent", () => {
    const tree = [node("school", "School", "new", null, [
      node("alice", "User", "new", "Students", [node("bob", "User", "new", "Members")]),
      node("bob", "User", "repeated", "Students"),
    ])];

    const model = buildDeleteDiagram(tree);

    expect(model.nodes.map((item) => item.id)).toEqual(["school", "alice", "bob"]);
    const incoming = model.edges.filter((edge) => edge.to === "bob");
    expect(incoming.map((edge) => [edge.from, edge.relation, edge.kind])).toEqual([
      ["alice", "Members", "new"],
      ["school", "Students", "repeated"],
    ]);
  });

  it("links a cycle back to the existing ancestor without adding a node", () => {
    const tree = [node("users1", "Users", "new", null, [
      node("child1", "Child", "new", "Children", [node("users1", "Users", "cycle", "Users")]),
    ])];

    const model = buildDeleteDiagram(tree);

    expect(model.nodes.map((item) => item.id)).toEqual(["users1", "child1"]);
    expect(model.edges.find((edge) => edge.from === "child1")).toMatchObject({ to: "users1", kind: "cycle" });
  });

  it("marks selected rows as roots", () => {
    const model = buildDeleteDiagram([node("a", "User", "new", null), node("b", "User", "new", null)]);

    expect(model.nodes.every((item) => item.isRoot)).toBe(true);
    expect(model.edges).toHaveLength(0);
  });
});
