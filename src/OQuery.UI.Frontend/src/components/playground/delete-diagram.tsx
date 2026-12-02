import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";
import { useEffect, useMemo, useState } from "react";
import type { ResultGridDeleteNode } from "../../services/result-grid-service";
import { buildDeleteDiagram, type DeleteDiagramEdge, type DeleteDiagramModel, type DeleteDiagramNode } from "./delete-diagram-model";

const NODE_WIDTH = 230;
const NODE_HEIGHT = 56;
const elk = new ELK();

type PlacedNode = DeleteDiagramNode & { x: number; y: number };
type PlacedEdge = DeleteDiagramEdge & { path: string; labelX: number; labelY: number };
type DeleteDiagramLayout = { width: number; height: number; nodes: PlacedNode[]; edges: PlacedEdge[] };

// Lays the records out left to right: selected rows on the left, the records they cascade to on the right.
async function layoutDeleteDiagram(model: DeleteDiagramModel): Promise<DeleteDiagramLayout> {
  const graph: ElkNode = {
    id: "delete-diagram",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "16",
      "elk.layered.spacing.nodeNodeBetweenLayers": "64",
    },
    children: model.nodes.map((node) => ({ id: node.id, width: NODE_WIDTH, height: NODE_HEIGHT })),
    edges: model.edges.map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] })),
  };
  const result = await elk.layout(graph);
  const positions = new Map((result.children ?? []).map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0 }]));
  const nodes = model.nodes.map((node) => ({ ...node, ...(positions.get(node.id) ?? { x: 0, y: 0 }) }));

  const routes = new Map((result.edges ?? []).map((edge) => [edge.id, edge.sections?.[0]]));
  const edges = model.edges.map((edge): PlacedEdge => {
    const section = routes.get(edge.id);
    const points = section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : [];
    const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
    const middle = points[Math.floor(points.length / 2)] ?? { x: 0, y: 0 };
    return { ...edge, path, labelX: middle.x, labelY: middle.y - 4 };
  });

  return {
    width: (result.width ?? 0) + 16,
    height: (result.height ?? 0) + 16,
    nodes,
    edges,
  };
}

function summarize(values: Record<string, string | null>): string {
  const text = Object.entries(values).slice(0, 3).map(([column, value]) => `${column} ${value ?? "NULL"}`).join(" · ");
  return text.length > 34 ? `${text.slice(0, 33)}…` : text;
}

export default function DeleteDiagram({ tree }: { tree: ResultGridDeleteNode[] }) {
  const model = useMemo(() => buildDeleteDiagram(tree), [tree]);
  const [layout, setLayout] = useState<DeleteDiagramLayout | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    setFailed(false);
    layoutDeleteDiagram(model)
      .then((next) => { if (!cancelled) setLayout(next); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [model]);

  if (failed) return <p className="playground-delete-diagram-note">Unable to draw the diagram.</p>;
  if (!layout) return <p className="playground-delete-diagram-note">Drawing diagram…</p>;

  return <svg className="playground-delete-diagram" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Delete diagram">
    <defs>
      <marker id="delete-diagram-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" />
      </marker>
    </defs>
    {layout.edges.map((edge) => <path key={edge.id} d={edge.path} className={`playground-delete-diagram-edge ${edge.kind}`} markerEnd="url(#delete-diagram-arrow)" />)}
    {layout.edges.map((edge) => <text key={`${edge.id}-label`} x={edge.labelX} y={edge.labelY} className="playground-delete-diagram-label">{edge.relation}</text>)}
    {layout.nodes.map((node) => <g key={node.id} transform={`translate(${node.x + 8} ${node.y + 8})`} className={`playground-delete-diagram-node${node.isRoot ? " root" : ""}`}>
      <rect width={NODE_WIDTH - 16} height={NODE_HEIGHT - 16} rx={4} />
      <text className="playground-delete-diagram-title" x={8} y={16}>{node.entityName}</text>
      <text className="playground-delete-diagram-values" x={8} y={32}>{summarize(node.values)}</text>
    </g>)}
  </svg>;
}
