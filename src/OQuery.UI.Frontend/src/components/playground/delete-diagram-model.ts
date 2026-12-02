import type { ResultGridDeleteNode } from "../../services/result-grid-service";

export type DeleteDiagramNode = {
  id: string;
  entityName: string;
  values: Record<string, string | null>;
  isRoot: boolean;
};

// kind is the status of the link's child occurrence: "new" for the first path, "repeated" or "cycle" otherwise.
export type DeleteDiagramEdge = {
  id: string;
  from: string;
  to: string;
  relation: string;
  kind: ResultGridDeleteNode["status"];
};

export type DeleteDiagramModel = {
  nodes: DeleteDiagramNode[];
  edges: DeleteDiagramEdge[];
};

// Each record is one node, however many paths reach it. The first occurrence in the tree is the one that is expanded,
// so it supplies the node's data. Every parent-to-child link becomes an edge, so a repeated record keeps all of its incoming links.
export function buildDeleteDiagram(tree: ResultGridDeleteNode[]): DeleteDiagramModel {
  const nodes = new Map<string, DeleteDiagramNode>();
  const edges = new Map<string, DeleteDiagramEdge>();

  const visit = (node: ResultGridDeleteNode, parentId: string | null) => {
    if (!nodes.has(node.id)) {
      nodes.set(node.id, { id: node.id, entityName: node.entityName, values: node.values, isRoot: parentId === null });
    }
    if (parentId !== null) {
      const id = `${parentId}>${node.relation ?? ""}>${node.id}`;
      if (!edges.has(id)) {
        edges.set(id, { id, from: parentId, to: node.id, relation: node.relation ?? "", kind: node.status });
      }
    }
    for (const child of node.children) visit(child, node.id);
  };

  for (const root of tree) visit(root, null);
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
