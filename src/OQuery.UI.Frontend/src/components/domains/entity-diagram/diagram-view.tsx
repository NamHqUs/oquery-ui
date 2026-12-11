import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkEdgeSection, ElkNode } from "elkjs/lib/elk-api";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import Icon from "../../shared/icon/icon";
import { fetchDbTableData, selectDbTable, setPreviewDbTable } from "../../data-sources/database-slice";
import "./diagram-view.css";
import { findDiagramSearchMatch } from "./diagram-model";

export type DiagramTable = {
  id?: string;
  schema: string;
  name: string;
  dbTable?: string | null;
  isRawSql?: boolean;
  isView?: boolean;
  columns: { name: string; dataType: string; isPrimaryKey: boolean; isIdentity?: boolean }[];
};
export type DiagramGroupTone = "revenue" | "customer" | "product" | "finance" | "custom";
export type DiagramRelationship = {
  name: string;
  sourceSchema: string;
  sourceTable: string;
  sourceColumns: string[];
  targetSchema: string;
  targetTable: string;
  targetColumns: string[];
  isUnique: boolean;
  targetRelationName?: string;
};
export const DIAGRAM_GROUP_TONES: DiagramGroupTone[] = ["revenue", "customer", "product", "finance", "custom"];

type DiagramViewProps = {
  tables?: DiagramTable[];
  groups?: { id?: string; name: string; tables: DiagramTable[]; tone?: DiagramGroupTone }[];
  initialGroup?: string;
  selectedTableName?: string;
  changedTableNames?: ReadonlySet<string>;
  schemaChangedTableNames?: ReadonlySet<string>;
  loading?: boolean;
  relationships?: DiagramRelationship[];
  onOpenTable?: (table: DiagramTable) => void;
  navigationActions?: ReactNode;
  compactCards?: boolean;
  // A count shown on each card by table name, such as the records a delete will remove.
  badges?: Record<string, number>;
  // Cards do not select, preview, or open tables; only their layout responds.
  readOnly?: boolean;
  // Shows an entity search box; Enter pans the best match into the center of the diagram.
  searchable?: boolean;
  ctrlWheelZoom?: boolean;
  focusable?: boolean;
  visibilityResetVersion?: number;
};

const CARD_WIDTH = 170;
const MIN_DIAGRAM_ZOOM = 0.35;
const MAX_DIAGRAM_ZOOM = 2.5;
// Stable across renders, so memoized cards in read-only mode do not re-render on each parent update.
const noopSelect = (): void => undefined;
const CARD_HEIGHT = 77;
const COLLAPSED_CARD_HEIGHT = 34;
const COMPACT_CARD_HEIGHT = 30;
const BOARD_MARGIN = 20;
const COMPACT_TOP_INSET = 6;
const ARROW_CLEARANCE = 8;
const TABLE_DOMAINS = {
  Locations: ["HR", "Healthcare"],
  Users: ["Insurance", "Sales", "Healthcare"],
  Departments: ["HR"],
  Employees: ["HR", "Insurance", "Sales", "Healthcare"],
  PerformanceReviews: ["HR"],
  LeaveRequests: ["HR"],
  Products: ["Sales"],
  Orders: ["Sales"],
  OrderItems: ["Sales"],
  Diagnoses: ["Healthcare"],
  Visits: ["Healthcare"],
  LabResults: ["Healthcare"],
  InsurancePlans: ["Insurance"],
  Policies: ["Insurance"],
  PremiumPayments: ["Insurance"],
  Claims: ["Insurance"],
};
const DOMAIN_ORDER = ["Sales", "HR", "Insurance", "Healthcare", "Others", "All"];
const DOMAIN_TONES = {
  HR: "finance",
  Insurance: "customer",
  Sales: "revenue",
  Healthcare: "product",
  Others: "custom",
};

function tableKey(schema, name) {
  return `${schema}.${name}`;
}

// The stable id keeps a card's layout node, position and relations when its name changes.
function cardKey(table) {
  return table.id ?? tableKey(table.schema, table.name);
}

const CARD_NAME_FONT_SIZE = 11;
const CARD_BADGE_FONT_SIZE = 11;
// Header padding (9px left, 9px right). The card has no border.
const COMPACT_CARD_CHROME = 9 + 9;
const COMPACT_BADGE_GAP = 6;
const COMPACT_BADGE_CHROME = 14;
const COMPACT_BADGE_MIN_WIDTH = 18;
let cardTextContext: CanvasRenderingContext2D | null | undefined;

// Measures text in the card's font, so a card is sized from its real text before the layout is calculated.
function measureCardText(text, fontSize) {
  cardTextContext ??= document.createElement("canvas").getContext("2d");
  if (!cardTextContext) return text.length * fontSize * 0.6;
  cardTextContext.font = `${fontSize}px ${getComputedStyle(document.body).fontFamily}`;
  return cardTextContext.measureText(text).width;
}

// A compact card holds its name and its count badge on one line, so both are reserved in its width.
function compactCardWidth(name, badge) {
  let width = COMPACT_CARD_CHROME + measureCardText(name, CARD_NAME_FONT_SIZE);
  if (badge !== undefined) {
    const badgeWidth = Math.max(COMPACT_BADGE_MIN_WIDTH, measureCardText(String(badge), CARD_BADGE_FONT_SIZE) + COMPACT_BADGE_CHROME);
    width += COMPACT_BADGE_GAP + badgeWidth;
  }
  return Math.max(60, Math.ceil(width));
}

function translateEdgePath(path, offset) {
  return path.replace(/([ML])\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, command, x, y) =>
    `${command} ${Number(x) + offset.x} ${Number(y) + offset.y}`);
}

export function diagramGroupTone(index: number): DiagramGroupTone {
  return DIAGRAM_GROUP_TONES[index % DIAGRAM_GROUP_TONES.length];
}

function orientation(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsCross(a, b, c, d) {
  return orientation(a, b, c) * orientation(a, b, d) < 0
    && orientation(c, d, a) * orientation(c, d, b) < 0;
}

function rectangleFor(position, width, height, padding = 0) {
  return {
    left: position.x - padding,
    right: position.x + width + padding,
    top: position.y - padding,
    bottom: position.y + height + padding,
  };
}

function rectanglesOverlap(left, right) {
  return left.left < right.right && left.right > right.left
    && left.top < right.bottom && left.bottom > right.top;
}

function placeExpandedCards(
  anchor: { x: number; y: number },
  keys: string[],
  occupiedPositions: { x: number; y: number }[],
  cardSize: { width: number; height: number },
  viewport: { width: number; height: number },
  pan: { x: number; y: number },
  zoom: number,
): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {};
  const occupied = occupiedPositions.map((position) => rectangleFor(position, cardSize.width, cardSize.height, 8));
  const stepX = cardSize.width + 24;
  const stepY = cardSize.height + 24;
  const maxVisibleRing = Math.ceil(Math.max(viewport.width / zoom / stepX, viewport.height / zoom / stepY)) + 1;
  for (const key of keys) {
    let outside: { x: number; y: number } | undefined;
    let chosen: { x: number; y: number } | undefined;
    for (let ring = 1; !chosen; ring++) {
      for (let dy = -ring; dy <= ring && !chosen; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const candidate = { x: anchor.x + dx * stepX, y: anchor.y + dy * stepY };
          if (candidate.x + pan.x < 0 || candidate.y + pan.y < 0) continue;
          if (occupied.some((rectangle) => rectanglesOverlap(rectangle, rectangleFor(candidate, cardSize.width, cardSize.height, 8)))) continue;
          const inView = candidate.x + pan.x + cardSize.width <= viewport.width / zoom
            && candidate.y + pan.y + cardSize.height <= viewport.height / zoom;
          if (inView) {
            chosen = candidate;
            break;
          }
          outside ??= candidate;
        }
      }
      if (!chosen && outside && ring >= maxVisibleRing) chosen = outside;
    }
    positions[key] = chosen;
    occupied.push(rectangleFor(chosen, cardSize.width, cardSize.height, 8));
  }
  return positions;
}

function pointInRectangle(point, rectangle) {
  return point.x >= rectangle.left && point.x <= rectangle.right
    && point.y >= rectangle.top && point.y <= rectangle.bottom;
}

function segmentIntersectsRectangle(start, end, rectangle) {
  if (pointInRectangle(start, rectangle) || pointInRectangle(end, rectangle)) return true;
  const topLeft = { x: rectangle.left, y: rectangle.top };
  const topRight = { x: rectangle.right, y: rectangle.top };
  const bottomLeft = { x: rectangle.left, y: rectangle.bottom };
  const bottomRight = { x: rectangle.right, y: rectangle.bottom };
  return segmentsCross(start, end, topLeft, topRight)
    || segmentsCross(start, end, topRight, bottomRight)
    || segmentsCross(start, end, bottomRight, bottomLeft)
    || segmentsCross(start, end, bottomLeft, topLeft);
}

function relationGeometry(from, to, fromWidth, fromHeight, toWidth = fromWidth, toHeight = fromHeight) {
  const start = { x: from.x + fromWidth / 2, y: from.y + fromHeight / 2 };
  const end = { x: to.x + toWidth / 2, y: to.y + toHeight / 2 };
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  if (distance === 0) return null;
  const unitX = (end.x - start.x) / distance;
  const unitY = (end.y - start.y) / distance;
  const cardExtent = ((fromWidth + toWidth) / 2) * Math.abs(unitX) + ((fromHeight + toHeight) / 2) * Math.abs(unitY);
  const requiredDistance = cardExtent + 20 + ARROW_CLEARANCE;
  const fromOffset = (fromWidth / 2) * Math.abs(unitX) + (fromHeight / 2) * Math.abs(unitY);
  const toOffset = (toWidth / 2) * Math.abs(unitX) + (toHeight / 2) * Math.abs(unitY);
  return {
    start: { x: start.x + unitX * fromOffset, y: start.y + unitY * fromOffset },
    end: { x: end.x - unitX * toOffset, y: end.y - unitY * toOffset },
    midpoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    distance,
    requiredDistance,
  };
}

type RouteEndpoint = { key: string; x: number; y: number; width: number; height: number };
type RouteRequest = { index: number; from: RouteEndpoint; to: RouteEndpoint };
type RouteSide = "left" | "right" | "top" | "bottom";
type RouteSlot = { position: number; count: number };

const ROUTE_LANE_SPACING = 6;

function sideAnchor(endpoint: RouteEndpoint, side: RouteSide, slot: RouteSlot) {
  const ratio = (slot.position + 1) / (slot.count + 1);
  if (side === "left") return { x: endpoint.x, y: endpoint.y + endpoint.height * ratio };
  if (side === "right") return { x: endpoint.x + endpoint.width, y: endpoint.y + endpoint.height * ratio };
  if (side === "top") return { x: endpoint.x + endpoint.width * ratio, y: endpoint.y };
  return { x: endpoint.x + endpoint.width * ratio, y: endpoint.y + endpoint.height };
}

// Edges that share a card side get distinct anchor points (ordered by the other card's position to avoid crossings)
// and distinct midline lanes, so routed edges fan out instead of stacking on one line.
function routeRelationPaths(requests: RouteRequest[]): Map<number, string> {
  const plans = requests.map(({ index, from, to }) => {
    const dx = to.x + to.width / 2 - (from.x + from.width / 2);
    const dy = to.y + to.height / 2 - (from.y + from.height / 2);
    const horizontal = Math.abs(dx) / (from.width + to.width) >= Math.abs(dy) / (from.height + to.height);
    const forward = horizontal ? dx >= 0 : dy >= 0;
    const fromSide: RouteSide = horizontal ? (forward ? "right" : "left") : (forward ? "bottom" : "top");
    const toSide: RouteSide = horizontal ? (forward ? "left" : "right") : (forward ? "top" : "bottom");
    return { index, from, to, horizontal, fromSide, toSide };
  });

  const bySlot = new Map<string, { plan: (typeof plans)[number]; end: "from" | "to"; otherCenter: number }[]>();
  const slotFor = new Map<string, RouteSlot>();
  const addToSlot = (endpoint: RouteEndpoint, side: RouteSide, plan: (typeof plans)[number], end: "from" | "to", other: RouteEndpoint) => {
    const slotKey = `${endpoint.key}|${side}`;
    const otherCenter = plan.horizontal
      ? other.y + other.height / 2
      : other.x + other.width / 2;
    const entries = bySlot.get(slotKey) || [];
    entries.push({ plan, end, otherCenter });
    bySlot.set(slotKey, entries);
  };
  for (const plan of plans) {
    addToSlot(plan.from, plan.fromSide, plan, "from", plan.to);
    addToSlot(plan.to, plan.toSide, plan, "to", plan.from);
  }
  for (const entries of bySlot.values()) {
    entries.sort((left, right) => left.otherCenter - right.otherCenter || left.plan.index - right.plan.index);
    entries.forEach((entry, position) => {
      slotFor.set(`${entry.plan.index}-${entry.end}`, { position, count: entries.length });
    });
  }

  const paths = new Map<number, string>();
  for (const plan of plans) {
    const fromSlot = slotFor.get(`${plan.index}-from`);
    const toSlot = slotFor.get(`${plan.index}-to`);
    const start = sideAnchor(plan.from, plan.fromSide, fromSlot);
    const end = sideAnchor(plan.to, plan.toSide, toSlot);
    const lane = (fromSlot.position - (fromSlot.count - 1) / 2) * ROUTE_LANE_SPACING;
    if (plan.horizontal) {
      const midX = (start.x + end.x) / 2 + lane;
      paths.set(plan.index, `M ${start.x} ${start.y} L ${midX} ${start.y} L ${midX} ${end.y} L ${end.x} ${end.y}`);
    } else {
      const midY = (start.y + end.y) / 2 + lane;
      paths.set(plan.index, `M ${start.x} ${start.y} L ${start.x} ${midY} L ${end.x} ${midY} L ${end.x} ${end.y}`);
    }
  }
  return paths;
}

type CompactLayout = {
  positions: Record<string, { x: number; y: number }>;
  edgePaths: Record<string, string>;
  width: number;
  height: number;
};

const elk = new ELK();

async function createCompactLayout(tables, relationships, direction: "RIGHT" | "DOWN", nodeSize): Promise<CompactLayout> {
  const graph: ElkNode = {
    id: "diagram",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": direction,
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.spacing.nodeNodeBetweenLayers": "24",
      "elk.spacing.nodeNode": "16",
      "elk.spacing.edgeEdge": "10",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
    },
    children: tables.map((table) => ({
      id: cardKey(table),
      ...nodeSize(table),
    })),
    edges: relationships.map((relation, index) => ({
      id: `edge-${index}`,
      sources: [relation.from],
      targets: [relation.to],
    })),
  };
  const result = await elk.layout(graph);
  const children = result.children || [];
  const minX = Math.min(...children.map((child) => child.x || 0), 0);
  const minY = Math.min(...children.map((child) => child.y || 0), 0);
  const maxX = Math.max(...children.map((child) => (child.x || 0) + (child.width || 0)), 0);
  const maxY = Math.max(...children.map((child) => (child.y || 0) + (child.height || 0)), 0);
  const offsetX = BOARD_MARGIN - minX;
  const offsetY = BOARD_MARGIN - minY;
  const positions = Object.fromEntries(children.map((child) => [
    child.id,
    { x: (child.x || 0) + offsetX, y: (child.y || 0) + offsetY },
  ]));
  const edgePaths = Object.fromEntries((result.edges || []).flatMap((edge) =>
    (edge.sections || []).map((section: ElkEdgeSection) => {
      const points = [
        section.startPoint,
        ...(section.bendPoints || []),
        section.endPoint,
      ];
      const path = points.map((point, index) =>
        `${index === 0 ? "M" : "L"} ${point.x + offsetX} ${point.y + offsetY}`).join(" ");
      return [edge.id, path];
    }),
  ));
  return {
    positions,
    edgePaths,
    width: maxX - minX + BOARD_MARGIN * 2,
    height: maxY - minY + BOARD_MARGIN * 2,
  };
}

function createLayout(tables, relationships, boardWidth, boardHeight, compact = false) {
  const degree = new Map(tables.map((table) => [cardKey(table), 0]));
  relationships.forEach((relation) => {
    degree.set(relation.from, (degree.get(relation.from) || 0) + 1);
    degree.set(relation.to, (degree.get(relation.to) || 0) + 1);
  });
  const byName = (left, right) => left.name.localeCompare(right.name);
  const orderedTables = [...tables].sort((left, right) =>
    degree.get(cardKey(right)) - degree.get(cardKey(left))
    || byName(left, right));
  const cardWidth = compact
    ? Math.min(128, Math.max(100, boardWidth - 2 * BOARD_MARGIN))
    : Math.min(CARD_WIDTH, Math.max(126, boardWidth - 2 * BOARD_MARGIN));
  const expandedCardHeight = Math.min(CARD_HEIGHT, Math.max(65, boardHeight - 2 * BOARD_MARGIN));
  const cardHeight = compact ? COMPACT_CARD_HEIGHT : COLLAPSED_CARD_HEIGHT;
  const horizontalGap = compact ? 8 : 24;
  const center = { x: boardWidth / 2, y: boardHeight / 2 };
  const maxRadiusX = Math.max(0, (boardWidth - cardWidth) / 2 - BOARD_MARGIN);
  const maxRadiusY = Math.max(0, (boardHeight - cardHeight) / 2 - BOARD_MARGIN);
  const positions = new Map();
  const laidOutEdges = [];

  if (orderedTables.length === 0) {
    return { cardWidth, cardHeight: expandedCardHeight, positions };
  }

  function candidateScore(key, candidate) {
    const candidateRect = rectangleFor(candidate, cardWidth, cardHeight, 12);
    let score = 0;
    for (const [otherKey, otherPosition] of positions) {
      const otherRect = rectangleFor(otherPosition, cardWidth, cardHeight, 12);
      if (rectanglesOverlap(candidateRect, otherRect)) score += 1e9;
    }
    for (const existing of laidOutEdges) {
      if (existing.relation.from === key || existing.relation.to === key) continue;
      if (segmentIntersectsRectangle(existing.geometry.start, existing.geometry.end, candidateRect)) {
        score += 1e8;
      }
    }

    const relationEdges = relationships.filter((relation) =>
      (relation.from === key && positions.has(relation.to))
      || (relation.to === key && positions.has(relation.from)));
    const candidatePositions = new Map(positions);
    candidatePositions.set(key, candidate);
    const newGeometries = [];
    for (const relation of relationEdges) {
      const geometry = relationGeometry(
        candidatePositions.get(relation.from),
        candidatePositions.get(relation.to),
        cardWidth,
        cardHeight,
      );
      if (!geometry) continue;
      const shortfall = Math.max(0, geometry.requiredDistance - geometry.distance);
      score += shortfall * shortfall * 100;
      for (const [tableKeyValue, position] of positions) {
        if (tableKeyValue === relation.from || tableKeyValue === relation.to) continue;
        const tableRect = rectangleFor(position, cardWidth, cardHeight, 4);
        if (segmentIntersectsRectangle(geometry.start, geometry.end, tableRect)) score += 1e8;
      }
      for (const existing of laidOutEdges) {
        if (relation.from === existing.relation.from || relation.from === existing.relation.to
          || relation.to === existing.relation.from || relation.to === existing.relation.to) continue;
        if (segmentsCross(geometry.start, geometry.end, existing.geometry.start, existing.geometry.end)) score += 1e8;
      }
      newGeometries.push({ relation, geometry });
    }

    const tableDegree = degree.get(key) || 0;
    score += Math.hypot(candidate.x + cardWidth / 2 - center.x, candidate.y + cardHeight / 2 - center.y)
      * (tableDegree + 1) * 0.1;
    newGeometries.forEach(({ geometry }) => {
      score += Math.max(0, geometry.distance - geometry.requiredDistance - 220) * 0.15;
    });
    return score;
  }

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  orderedTables.forEach((table, index) => {
    const key = cardKey(table);
    if (compact && index === 0) {
      positions.set(key, { x: center.x - cardWidth / 2, y: center.y - cardHeight / 2 });
      return;
    }
    if (!compact && index === 0 && (degree.get(key) || 0) > 0) {
      positions.set(key, { x: center.x - cardWidth / 2, y: center.y - cardHeight / 2 });
      return;
    }

    if ((degree.get(key) || 0) === 0) {
      let isolatedPosition = null;
      const columnCount = Math.max(1, Math.floor((boardWidth - BOARD_MARGIN * 2) / (cardWidth + horizontalGap)));
      const rowCount = Math.max(1, Math.ceil(orderedTables.length / columnCount));
      for (let row = 0; row < rowCount && !isolatedPosition; row += 1) {
        for (let column = 0; column < columnCount; column += 1) {
          const candidate = {
            x: BOARD_MARGIN + column * (cardWidth + horizontalGap),
            y: BOARD_MARGIN + row * (cardHeight + 24),
          };
          const candidateRect = rectangleFor(candidate, cardWidth, cardHeight, 12);
          if (![...positions.values()].every((position) =>
            !rectanglesOverlap(candidateRect, rectangleFor(position, cardWidth, cardHeight, 12)))) {
            continue;
          }
          isolatedPosition = candidate;
          break;
        }
      }
      positions.set(key, isolatedPosition || { x: BOARD_MARGIN, y: BOARD_MARGIN });
      return;
    }

    let bestPosition = null;
    let bestScore = Number.POSITIVE_INFINITY;
    const ringCount = compact ? 6 : 8;
    const angleCount = Math.max(24, orderedTables.length * 8);
    for (let ring = 1; ring <= ringCount; ring += 1) {
      const radius = ring / ringCount;
      for (let angleIndex = 0; angleIndex < angleCount; angleIndex += 1) {
        const angle = angleIndex * goldenAngle + index * 0.37;
        const candidate = {
          x: center.x + Math.cos(angle) * maxRadiusX * radius - cardWidth / 2,
          y: center.y + Math.sin(angle) * maxRadiusY * radius - cardHeight / 2,
        };
        const candidateRect = rectangleFor(candidate, cardWidth, cardHeight, compact ? 4 : 12);
        if ([...positions.values()].some((position) =>
          rectanglesOverlap(candidateRect, rectangleFor(position, cardWidth, cardHeight, compact ? 4 : 12)))) continue;
        const score = candidateScore(key, candidate);
        if (score < bestScore) {
          bestScore = score;
          bestPosition = candidate;
        }
      }
    }
    positions.set(key, bestPosition || { x: center.x - cardWidth / 2, y: center.y - cardHeight / 2 });

    relationships.forEach((relation) => {
      if (relation.from !== key && relation.to !== key) return;
      const from = positions.get(relation.from);
      const to = positions.get(relation.to);
      if (!from || !to) return;
      const geometry = relationGeometry(from, to, cardWidth, cardHeight);
      if (geometry) laidOutEdges.push({ relation, geometry });
    });
  });

  const isolatedKeys = new Set(
    orderedTables
      .filter((table) => (degree.get(cardKey(table)) || 0) === 0)
      .map((table) => cardKey(table)),
  );
  const graphPositions = [...positions.entries()].filter(([key]) => !isolatedKeys.has(key));
  if (graphPositions.length === 0) return {
    cardWidth,
    cardHeight: expandedCardHeight,
    positions,
  };
  const bounds = graphPositions.reduce((current, [, position]) => ({
    left: Math.min(current.left, position.x),
    right: Math.max(current.right, position.x + cardWidth),
    top: Math.min(current.top, position.y),
    bottom: Math.max(current.bottom, position.y + cardHeight),
  }), {
    left: Number.POSITIVE_INFINITY,
    right: Number.NEGATIVE_INFINITY,
    top: Number.POSITIVE_INFINITY,
    bottom: Number.NEGATIVE_INFINITY,
  });
  const graphCenterX = (bounds.left + bounds.right) / 2;
  const graphCenterY = (bounds.top + bounds.bottom) / 2;
  const graphLeft = BOARD_MARGIN + (isolatedKeys.size > 0 ? cardWidth + horizontalGap : 0);
  const offsetX = Math.max(
    graphLeft - bounds.left,
    Math.min(boardWidth - BOARD_MARGIN - bounds.right, center.x - graphCenterX),
  );
  const offsetY = Math.max(
    BOARD_MARGIN - bounds.top,
    Math.min(boardHeight - BOARD_MARGIN - bounds.bottom, center.y - graphCenterY),
  );
  positions.forEach((position, key) => {
    if (isolatedKeys.has(key)) return;
    positions.set(key, { x: position.x + offsetX, y: position.y + offsetY });
  });

  return {
    cardWidth,
    cardHeight: expandedCardHeight,
    positions,
  };
}

function getDiagramRelationships(activeGroup, schemaRelationships, showJunctionRelations = false) {
  const tables = activeGroup?.tables || [];
  const tableByName = new Map(tables.map((table) => [tableKey(table.schema, table.name), table]));
  const keyOf = (schema, name) => {
    const table = tableByName.get(tableKey(schema, name));
    return table ? cardKey(table) : null;
  };
  const tableByKey = new Map(tables.map((table) => [cardKey(table), table]));
  const sourceRelations = schemaRelationships
    .map((relation) => ({
      relation,
      from: keyOf(relation.sourceSchema, relation.sourceTable),
      to: keyOf(relation.targetSchema, relation.targetTable),
    }))
    .filter((item) => item.from && item.to)
    .map((item) => ({ ...item.relation, from: item.from, to: item.to }));
  if (showJunctionRelations) return sourceRelations.map((relation) => ({ ...relation, isManyToMany: false }));
  const junctionKeys = new Set(sourceRelations
    .reduce((byTable, relation) => {
      byTable.set(relation.from, [...(byTable.get(relation.from) || []), relation]);
      return byTable;
    }, new Map())
    .entries()
    .filter(([key, relations]) => {
      const table = tableByKey.get(key);
      const primaryKeys = table.columns.filter((column) => column.isPrimaryKey).map((column) => column.name);
      const foreignKeyColumns = new Set(relations.flatMap((relation) => relation.sourceColumns));
      return relations.length >= 2 && primaryKeys.length > 0 && primaryKeys.every((column) => foreignKeyColumns.has(column));
    })
    .map(([key]) => key));

  const edges = sourceRelations
    .filter((relation) => !junctionKeys.has(relation.from))
    .map((relation) => ({
      ...relation,
      isManyToMany: false,
    }));

  for (const junctionKey of junctionKeys) {
    const joinedRelations = sourceRelations.filter((relation) => relation.from === junctionKey);
    for (let index = 1; index < joinedRelations.length; index += 1) {
      const first = joinedRelations[0];
      const second = joinedRelations[index];
      edges.push({
        ...first,
        name: tableByKey.get(junctionKey).name,
        from: first.to,
        to: second.to,
        isUnique: false,
        isManyToMany: true,
      });
    }
  }
  return edges;
}

// Memoized so a drag re-commits only the moved card and the edges whose path string changed.
const DiagramEdge = memo(function DiagramEdge({ path, manyToMany }: { path: string; manyToMany: boolean }) {
  return (
    <g className={`diagram-edge${manyToMany ? " many-to-many" : ""}`}>
      <path d={path} markerEnd="url(#diagram-relation-arrow)" />
    </g>
  );
});

const DiagramRelations = memo(function DiagramRelations({ width, height, edges }: { width: number; height: number; edges: { key: string; path: string; manyToMany: boolean }[] }) {
  return (
    <svg className="diagram-relations" width={width} height={height} aria-label="Table relationships">
      <defs>
        <marker id="diagram-relation-arrow" markerWidth="5" markerHeight="5" refX="5" refY="2.5" orient="auto">
          <path d="M0,0 L5,2.5 L0,5 Z" />
        </marker>
      </defs>
      {edges.map((edge) => <DiagramEdge key={edge.key} path={edge.path} manyToMany={edge.manyToMany} />)}
    </svg>
  );
});

// editing: unsaved draft change. schema-changed: saved definition differs from the physical DB schema.
type DiagramCardStatus = "editing" | "schema-changed" | "normal";
type DiagramVisibility = { hidden: Set<string>; collapsed: Set<string>; expansions: Map<string, Set<string>> };

function emptyDiagramVisibility(): DiagramVisibility {
  return { hidden: new Set(), collapsed: new Set(), expansions: new Map() };
}

const cardStatusLabels: Record<DiagramCardStatus, string> = {
  editing: "pending changes",
  "schema-changed": "differs from database schema",
  normal: "",
};

type DiagramCardProps = {
  table: DiagramTable;
  cardKey: string;
  x: number;
  y: number;
  width: number;
  height: number;
  compact: boolean;
  selected: boolean;
  status: DiagramCardStatus;
  badge?: number;
  focusable: boolean;
  relationsExpanded: boolean;
  hasActiveExpansion: boolean;
  highlightedByExpansion: boolean;
  hasRelations: boolean;
  onHoverCard: (key: string | null) => void;
  onSelect: (table: DiagramTable) => void;
  onPreview: (table: DiagramTable) => void;
  onFocus: (table: DiagramTable) => void;
  onToggleRelations: (table: DiagramTable) => void;
  onHide: (table: DiagramTable) => void;
  onHeaderPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, cardKey: string) => void;
  onHeaderPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onHeaderPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void;
};

const DiagramCard = memo(function DiagramCard({
  table,
  cardKey,
  x,
  y,
  width,
  height,
  compact,
  selected,
  status,
  badge,
  focusable,
  relationsExpanded,
  hasActiveExpansion,
  highlightedByExpansion,
  hasRelations,
  onHoverCard,
  onSelect,
  onPreview,
  onFocus,
  onToggleRelations,
  onHide,
  onHeaderPointerDown,
  onHeaderPointerMove,
  onHeaderPointerUp,
}: DiagramCardProps) {
  const statusLabel = cardStatusLabels[status];
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuPosition) return undefined;
    menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setMenuPosition(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuPosition(null);
        triggerRef.current?.focus();
      }
    };
    const close = () => setMenuPosition(null);
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("wheel", close, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("wheel", close, true);
    };
  }, [menuPosition]);
  const openMenu = () => {
    if (menuPosition) {
      setMenuPosition(null);
      return;
    }
    const bounds = triggerRef.current!.getBoundingClientRect();
    setMenuPosition({
      left: Math.max(0, Math.min(bounds.right - 190, window.innerWidth - 190)),
      top: bounds.bottom + 108 <= window.innerHeight ? bounds.bottom : Math.max(0, bounds.top - 108),
    });
  };
  return (
    <article
      className={`diagram-table-card${compact ? " compact" : ""}${selected ? " selected" : ""}${status === "editing" ? " changed" : ""}${highlightedByExpansion ? " expansion-highlight" : ""}`}
      data-card-key={cardKey}
      style={{ left: x, top: y, width, height }}
      aria-label={`${table.name} (${table.isView ? "view" : table.isRawSql ? "raw SQL" : "table"})${selected ? " (selected)" : ""}${statusLabel ? ` (${statusLabel})` : ""}`}
      onMouseEnter={focusable ? () => onHoverCard(cardKey) : undefined}
      onMouseLeave={focusable ? () => onHoverCard(null) : undefined}
    >
      <button
        type="button"
        className="diagram-table-header"
        onClick={() => onSelect(table)}
        onDoubleClick={() => onPreview(table)}
        onPointerDown={(event) => onHeaderPointerDown(event, cardKey)}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
        onPointerCancel={onHeaderPointerUp}
      >
        {status === "editing" && <span className="diagram-table-changed" role="img" aria-label="Pending changes" />}
        {status === "schema-changed" && <span className="diagram-table-schema-changed" role="img" aria-label="Differs from database schema" />}
        <Icon name={table.isRawSql ? "code" : table.isView ? "eye" : "table"} size={compact ? 12 : 15} />
        <span>{table.name}</span>
        {badge !== undefined && <span className={badge > 0 ? "diagram-table-badge" : "diagram-table-badge is-zero"}>{badge}</span>}
        {!compact && table.dbTable && table.dbTable !== table.name && (
          <span className="diagram-table-schema">{table.dbTable}</span>
        )}
      </button>
      {focusable && (
        <>
          <button
            ref={triggerRef}
            type="button"
            className={`diagram-card-menu-trigger${hasActiveExpansion ? " has-active-expansion" : ""}`}
            aria-label={`Actions for ${table.name}`}
            aria-haspopup="menu"
            aria-expanded={Boolean(menuPosition)}
            title="Entity actions"
            onClick={openMenu}
          >
            <span aria-hidden="true">⋯</span>
          </button>
          {menuPosition && createPortal(
            <div
              ref={menuRef}
              className="diagram-card-menu"
              role="menu"
              aria-label={`Actions for ${table.name}`}
              style={menuPosition}
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
                const index = items.findIndex((item) => item === document.activeElement);
                const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
                  : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                items[next]?.focus();
              }}
            >
              <button type="button" role="menuitem" aria-label={`Focus on ${table.name} and related entities`} onClick={() => { setMenuPosition(null); onFocus(table); }}>
                <Icon name="focus" size={14} />Focus
              </button>
              <button type="button" role="menuitem" aria-label={`${relationsExpanded ? "Collapse" : "Expand"} relations for ${table.name}`} disabled={!hasRelations} onClick={() => { setMenuPosition(null); onToggleRelations(table); }}>
                <Icon name={relationsExpanded ? "relation-collapse" : "relation-expand"} size={16} />{relationsExpanded ? "Collapse relations" : "Expand relations"}
              </button>
              <button type="button" role="menuitem" aria-label={`Hide ${table.name}`} onClick={() => { setMenuPosition(null); onHide(table); }}>
                <Icon name="eye-off" size={14} />Hide
              </button>
            </div>,
            document.body,
          )}
        </>
      )}
    </article>
  );
});

export default function DiagramView({
  tables: suppliedTables,
  groups: suppliedGroups,
  initialGroup,
  selectedTableName,
  changedTableNames,
  schemaChangedTableNames,
  loading = false,
  relationships: suppliedRelationships,
  onOpenTable,
  navigationActions,
  compactCards = false,
  badges,
  readOnly = false,
  searchable = false,
  ctrlWheelZoom = false,
  focusable = false,
  visibilityResetVersion = 0,
}: DiagramViewProps) {
  const dispatch = useDispatch();
  const { schema, schemaStatus, schemaError } = useSelector((state) => state.database);
  const cardStatus = (tableName: string): DiagramCardStatus =>
    changedTableNames?.has(tableName) ? "editing"
      : schemaChangedTableNames?.has(tableName) ? "schema-changed"
        : "normal";
  const diagramTables = useMemo(() => suppliedTables || [
    ...schema.tables.map((table) => ({ ...table, isView: false })),
    ...schema.views.map((view) => ({ ...view, isView: true })),
  ], [suppliedTables, schema.tables, schema.views]);
  const [positions, setPositions] = useState({});
  const [graphPan, setGraphPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const [boardSize, setBoardSize] = useState({ width: 720, height: 360 });
  const [layoutSize, setLayoutSize] = useState({ width: 720, height: 360 });
  const [compactLayout, setCompactLayout] = useState<CompactLayout | null>(null);
  // The layout key the current compactLayout was calculated for; until they match, cards would jump when ELK finishes.
  const [compactLayoutKey, setCompactLayoutKey] = useState<string | null>(null);
  const drag = useRef(null);
  const graphDrag = useRef(null);
  const hasInitialLayoutSize = useRef(false);
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const [search, setSearch] = useState("");
  const [focus, setFocus] = useState<{ key: string; group: string | undefined } | null>(null);
  const [visibility, setVisibility] = useState<DiagramVisibility>(emptyDiagramVisibility);
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const [layoutKeys, setLayoutKeys] = useState<Set<string> | null>(null);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const previousGroup = useRef(initialGroup);
  const previousResetVersion = useRef(visibilityResetVersion);

  const resetFullDiagram = useCallback(() => {
    setFocus(null);
    setVisibility(emptyDiagramVisibility());
    setHoveredCard(null);
    setLayoutKeys(null);
    setLayoutRevision((revision) => revision + 1);
    setPositions({});
    setGraphPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    setZoom(1);
  }, []);

  useEffect(() => {
    if (previousGroup.current === initialGroup) return;
    previousGroup.current = initialGroup;
    setFocus(null);
    setVisibility(emptyDiagramVisibility());
    setLayoutKeys(null);
  }, [initialGroup]);

  useEffect(() => {
    if (previousResetVersion.current === visibilityResetVersion) return;
    previousResetVersion.current = visibilityResetVersion;
    if (search.trim()) return;
    resetFullDiagram();
  }, [visibilityResetVersion, search, resetFullDiagram]);

  useEffect(() => {
    if (!scrollElement) return undefined;
    const updateSize = (width, height) => {
      if (width <= 0 || height <= 0) return;
      const nextWidth = Math.max(320, Math.floor(width));
      const nextHeight = Math.max(82, Math.floor(height));
      if (!hasInitialLayoutSize.current) {
        setLayoutSize({ width: nextWidth, height: nextHeight });
        hasInitialLayoutSize.current = true;
      }
      setLayoutSize((current) =>
        current.width === nextWidth && current.height === nextHeight
          ? current
          : { width: nextWidth, height: nextHeight },
      );
      setBoardSize((current) => current.width === nextWidth && current.height === nextHeight
        ? current
        : { width: nextWidth, height: nextHeight });
    };
    const bounds = scrollElement.getBoundingClientRect();
    updateSize(bounds.width, bounds.height);
    const observer = new ResizeObserver(([entry]) => {
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(scrollElement);
    return () => observer.disconnect();
  }, [scrollElement, suppliedTables]);

  const groups = useMemo(() => {
    if (suppliedGroups?.length) {
      return suppliedGroups
        .map((group) => ({
          name: group.name,
          tables: [...group.tables].sort((left, right) => left.name.localeCompare(right.name)),
          tone: group.tone,
        }));
    }
    const grouped = new Map(DOMAIN_ORDER.map((name) => [name, []]));
    if (suppliedTables) {
      grouped.set("All", diagramTables);
    } else {
      grouped.get("All").push(...diagramTables);
    }
    for (const table of diagramTables) {
      const domains = TABLE_DOMAINS[table.name] || ["Others"];
      for (const domain of domains) grouped.get(domain).push(table);
    }
    return [...grouped.entries()]
      .filter(([, tables]) => tables.length > 0)
      .map(([name, tables]) => ({
        name,
        tables: tables.sort((left, right) => left.name.localeCompare(right.name)),
      }));
  }, [diagramTables, suppliedGroups, suppliedTables]);

  const activeGroup = suppliedTables
    ? groups.find((group) => group.name === initialGroup)
      || groups.find((group) => group.name === "All")
      || groups[0]
    : groups[0];
  const committedGroupRef = useRef<typeof activeGroup>(undefined);
  if (!loading && activeGroup) committedGroupRef.current = activeGroup;
  const fullGroup = loading ? committedGroupRef.current || activeGroup : activeGroup;
  const focusKey = focusable && focus && focus.group === initialGroup
    && fullGroup?.tables.some((table) => cardKey(table) === focus.key) ? focus.key : null;
  const sourceRelationships = suppliedRelationships || schema.relationships;
  const neighbors = useMemo(() => {
    const tables = fullGroup?.tables || [];
    const keysByTable = new Map(tables.map((table) => [tableKey(table.schema, table.name), cardKey(table)]));
    const result = new Map<string, Set<string>>(tables.map((table) => [cardKey(table), new Set<string>()]));
    for (const relation of sourceRelationships) {
      const from = keysByTable.get(tableKey(relation.sourceSchema, relation.sourceTable));
      const to = keysByTable.get(tableKey(relation.targetSchema, relation.targetTable));
      if (!from || !to || from === to) continue;
      result.get(from)?.add(to);
      result.get(to)?.add(from);
    }
    return result;
  }, [fullGroup, sourceRelationships]);
  const renderedGroup = useMemo(() => {
    if (!focusable || !visibility.hidden.size || !fullGroup) return fullGroup;
    return { ...fullGroup, tables: fullGroup.tables.filter((table) => !visibility.hidden.has(cardKey(table))) };
  }, [focusable, visibility.hidden, fullGroup]);
  const layoutGroup = useMemo(() => {
    if (!layoutKeys || !fullGroup) return fullGroup;
    return { ...fullGroup, tables: fullGroup.tables.filter((table) => layoutKeys.has(cardKey(table))) };
  }, [fullGroup, layoutKeys]);

  const relationships = useMemo(
    () => getDiagramRelationships(renderedGroup, sourceRelationships, Boolean(focusKey || (focusable && visibility.hidden.size))),
    [renderedGroup, sourceRelationships, focusKey, focusable, visibility.hidden],
  );
  const layoutRelationships = useMemo(
    () => getDiagramRelationships(layoutGroup, sourceRelationships,
      Boolean(focusKey || (layoutKeys && layoutGroup?.tables.length !== fullGroup?.tables.length))),
    [layoutGroup, sourceRelationships, focusKey, layoutKeys, fullGroup],
  );

  const layoutSource = layoutSize;
  const layoutDirection = layoutSource.width > layoutSource.height * 1.15 ? "RIGHT" : "DOWN";

  const cardWidthFor = (table) => compactCardWidth(table.name, badges?.[table.name]);

  const layoutKey = JSON.stringify({
    tables: (layoutGroup?.tables || []).map((table) => cardKey(table)),
    relationships: layoutRelationships.map((relation) => [relation.from, relation.to]),
    direction: layoutDirection,
    compactCards,
    revision: layoutRevision,
  });

  useEffect(() => {
    if (!layoutGroup?.tables?.length) {
      setCompactLayout(null);
      setCompactLayoutKey(layoutKey);
      return undefined;
    }
    let cancelled = false;
    const nodeSize = compactCards
      ? (table) => ({ width: cardWidthFor(table), height: COMPACT_CARD_HEIGHT })
      : () => ({ width: CARD_WIDTH, height: COLLAPSED_CARD_HEIGHT });
    createCompactLayout(layoutGroup.tables, layoutRelationships, layoutDirection, nodeSize)
      .then((nextLayout) => {
        if (!cancelled) {
          setCompactLayout(nextLayout);
          setCompactLayoutKey(layoutKey);
        }
      })
      .catch((error) => {
        console.error("Unable to calculate diagram layout.", error);
        if (!cancelled) {
          setCompactLayout(null);
          setCompactLayoutKey(layoutKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [layoutKey]);
  // Cards are hidden (layout kept, so measurement still works) until the layout for the current tables is ready.
  const layoutPending = Boolean(layoutGroup?.tables?.length) && compactLayoutKey !== layoutKey;

  const compactOffsetX = Math.max(0, (layoutSize.width - (compactLayout?.width || 0)) / 2);
  const compactOffsetY = COMPACT_TOP_INSET - BOARD_MARGIN;
  const layout = useMemo(() => {
    const next = createLayout(layoutGroup?.tables || [], layoutRelationships, layoutSize.width, layoutSize.height, compactCards);
    const centeredCompactPositions = Object.fromEntries(Object.entries(compactLayout?.positions || {}).map(([key, position]) => [
      key,
      { x: position.x + compactOffsetX, y: position.y + compactOffsetY },
    ]));
    return {
      cardWidth: next.cardWidth,
      cardHeight: next.cardHeight,
      positions: {
        ...Object.fromEntries(next.positions),
        ...centeredCompactPositions,
      },
    };
  }, [compactCards, compactLayout, compactOffsetX, compactOffsetY, layoutSize, layoutRelationships, layoutGroup]);
  const basePositions = { ...layout.positions, ...positions };

  useEffect(() => {
    const visibleTables = renderedGroup?.tables || [];
    const currentPositions = { ...layout.positions, ...positions };
    const missing = visibleTables.map(cardKey).filter((key) => !currentPositions[key]);
    if (!missing.length) return;
    const occupied = visibleTables.map((table) => currentPositions[cardKey(table)]).filter(Boolean);
    const anchor = occupied[0] || { x: BOARD_MARGIN, y: COMPACT_TOP_INSET };
    const initial: Record<string, { x: number; y: number }> = {};
    if (!occupied.length) initial[missing.shift()!] = anchor;
    const added = placeExpandedCards(anchor, missing, [...occupied, ...Object.values(initial)], {
      width: layout.cardWidth,
      height: COLLAPSED_CARD_HEIGHT,
    }, boardSize, graphPan, zoom);
    setPositions((current) => ({ ...current, ...initial, ...added }));
  }, [renderedGroup, layout, positions, boardSize, graphPan, zoom]);

  const tablePositions = Object.fromEntries(Object.entries(basePositions).map(([key, position]) => [
    key,
    { x: position.x + graphPan.x, y: position.y + graphPan.y },
  ]));
  const focusedRelations = focusKey && !visibility.collapsed.has(focusKey)
    ? neighbors.get(focusKey) : undefined;
  const hasVisibleFocusedRelations = Boolean(focusedRelations
    && [...focusedRelations].some((key) => !visibility.hidden.has(key)));
  const hoveredExpansion = hoveredCard && !visibility.hidden.has(hoveredCard)
    ? hoveredCard === focusKey && hasVisibleFocusedRelations
      ? focusedRelations
      : visibility.expansions.get(hoveredCard)
    : undefined;
  const renderedBoardSize = (renderedGroup?.tables || []).reduce((size, table) => {
    const position = tablePositions[cardKey(table)];
    if (!position) return size;
    return {
      width: Math.max(size.width, position.x + layout.cardWidth),
      height: Math.max(size.height, position.y + COLLAPSED_CARD_HEIGHT),
    };
  }, { width: Math.max(boardSize.width, compactLayout?.width || 0), height: Math.max(boardSize.height, compactLayout?.height || 0) });

  const relationEdges = useMemo(() => {
    const allPositions = { ...layout.positions, ...positions };
    const panned = (key: string) => {
      const position = allPositions[key];
      return position && { x: position.x + graphPan.x, y: position.y + graphPan.y };
    };
    const movedKeys = new Set(Object.keys(positions));
    const relationKey = (relation) => JSON.stringify([
      relation.from, relation.to, relation.name, relation.isManyToMany, relation.sourceColumns, relation.targetColumns,
    ]);
    const layoutIndexes = new Map<string, number[]>();
    layoutRelationships.forEach((relation, index) => {
      const key = relationKey(relation);
      const indexes = layoutIndexes.get(key) || [];
      indexes.push(index);
      layoutIndexes.set(key, indexes);
    });
    const occurrences = new Map<string, number>();
    const routes = relationships.map((relation) => {
      const key = relationKey(relation);
      const occurrence = occurrences.get(key) || 0;
      occurrences.set(key, occurrence + 1);
      return { key: `${key}-${occurrence}`, layoutIndex: layoutIndexes.get(key)?.[occurrence] };
    });
    const requests: RouteRequest[] = [];
    relationships.forEach((relation, index) => {
      const from = panned(relation.from);
      const to = panned(relation.to);
      if (!from || !to) return;
      const touchesMoved = movedKeys.has(relation.from) || movedKeys.has(relation.to);
      const layoutIndex = routes[index].layoutIndex;
      if (!touchesMoved && layoutIndex !== undefined && compactLayout?.edgePaths[`edge-${layoutIndex}`]) return;
      const fromSize = cardSizeFor(renderedGroup?.tables.find((table) => cardKey(table) === relation.from));
      const toSize = cardSizeFor(renderedGroup?.tables.find((table) => cardKey(table) === relation.to));
      requests.push({
        index,
        from: { key: relation.from, x: from.x, y: from.y, width: fromSize.width, height: fromSize.height },
        to: { key: relation.to, x: to.x, y: to.y, width: toSize.width, height: toSize.height },
      });
    });
    const reroutedPaths = routeRelationPaths(requests);
    const offset = { x: compactOffsetX + graphPan.x, y: compactOffsetY + graphPan.y };
    return relationships.flatMap((relation, index) => {
      if (!panned(relation.from) || !panned(relation.to)) return [];
      const layoutIndex = routes[index].layoutIndex;
      const routedPath = layoutIndex === undefined ? undefined : compactLayout?.edgePaths[`edge-${layoutIndex}`];
      const path = reroutedPaths.get(index) ?? (routedPath ? translateEdgePath(routedPath, offset) : undefined);
      return path ? [{ key: routes[index].key, path, manyToMany: Boolean(relation.isManyToMany) }] : [];
    });
  }, [layout, positions, graphPan, relationships, layoutRelationships, renderedGroup, compactLayout, compactOffsetX, compactOffsetY, compactCards, badges]);

  // Handlers are stable across renders so memoized cards don't re-render on drag; they read the latest layout from this ref.
  const latest = useRef(null);
  latest.current = { basePositions, boardSize, layout, onOpenTable, zoom, focusKey, neighbors, fullGroup, renderedGroup, visibility, graphPan };

  const startDrag = useCallback((event, key) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: latest.current.basePositions[key],
    };
  }, []);

  const moveDrag = useCallback((event) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    const currentDrag = drag.current;
    const { boardSize: currentBoard, layout: currentLayout } = latest.current;
    setPositions((current) => ({
      ...current,
      [currentDrag.key]: {
        x: Math.max(0, Math.min(currentBoard.width - currentLayout.cardWidth, currentDrag.origin.x + (event.clientX - currentDrag.startX) / latest.current.zoom)),
        y: Math.max(0, Math.min(currentBoard.height - currentLayout.cardHeight, currentDrag.origin.y + (event.clientY - currentDrag.startY) / latest.current.zoom)),
      },
    }));
  }, []);

  const endDrag = useCallback((event) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }, []);

  function startGraphDrag(event) {
    const target = event.target;
    if (target instanceof Element && (target.closest(".diagram-table-card") || target.closest(".diagram-edge"))) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    graphDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      basePan: graphPan,
      zoom: latest.current.zoom,
    };
  }

  function moveGraphDrag(event) {
    if (!graphDrag.current || graphDrag.current.pointerId !== event.pointerId) return;
    const currentDrag = graphDrag.current;
    setGraphPan({
      x: currentDrag.basePan.x + (event.clientX - currentDrag.startX) / currentDrag.zoom,
      y: currentDrag.basePan.y + (event.clientY - currentDrag.startY) / currentDrag.zoom,
    });
  }

  function endGraphDrag(event) {
    if (graphDrag.current?.pointerId === event.pointerId) graphDrag.current = null;
  }
  // Card size is the header only; expanded fields are not shown on the diagram.
  function cardSizeFor(table) {
    if (compactCards && table) return { width: cardWidthFor(table), height: COMPACT_CARD_HEIGHT };
    return { width: layout.cardWidth, height: COLLAPSED_CARD_HEIGHT };
  }

  const previewTable = useCallback((table) => {
    const selection = { name: table.name, schema: table.schema };
    dispatch(selectDbTable(selection));
    dispatch(setPreviewDbTable(selection));
    dispatch(fetchDbTableData({ tableName: table.name, schema: table.schema, limit: 10, refresh: true }));
  }, [dispatch]);

  const selectTable = useCallback((table) => {
    dispatch(selectDbTable({ name: table.name, schema: table.schema }));
    latest.current.onOpenTable?.(table);
  }, [dispatch]);

  const focusTable = useCallback((table: DiagramTable) => {
    const key = cardKey(table);
    const { neighbors, fullGroup } = latest.current;
    setFocus({ key, group: initialGroup });
    setSearch(table.name);
    const visible = new Set([key, ...(neighbors.get(key) || [])]);
    setLayoutKeys(visible);
    setVisibility({
      hidden: new Set((fullGroup?.tables || []).map(cardKey).filter((otherKey) => !visible.has(otherKey))),
      collapsed: new Set(),
      expansions: new Map(),
    });
    setPositions({});
    setGraphPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    setZoom(1);
    selectTable(table);
  }, [initialGroup, selectTable]);

  const toggleRelations = useCallback((table: DiagramTable) => {
    const key = cardKey(table);
    const { neighbors, visibility: current, basePositions, renderedGroup, boardSize, layout, graphPan, zoom } = latest.current;
    const related: Set<string> = neighbors.get(key) || new Set<string>();
    const hidden = new Set<string>(current.hidden);
    const collapsed = new Set<string>(current.collapsed);
    const expansions = new Map<string, Set<string>>(current.expansions);
    if (!expansions.has(key) && (collapsed.has(key) || [...related].some((other) => hidden.has(other)))) {
      const revealed = [...related].filter((other) => hidden.has(other));
      const anchor = basePositions[key];
      if (!anchor) throw new Error(`Cannot expand relations: diagram card "${table.name}" has no position.`);
      const occupied = (renderedGroup?.tables || []).map((item) => basePositions[cardKey(item)]).filter(Boolean);
      const addedPositions = placeExpandedCards(anchor, revealed, occupied, {
        width: layout.cardWidth,
        height: COLLAPSED_CARD_HEIGHT,
      }, boardSize, graphPan, zoom);
      setPositions((positions) => ({ ...positions, ...addedPositions }));
      expansions.set(key, new Set(revealed));
      related.forEach((other) => hidden.delete(other));
      collapsed.delete(key);
    } else {
      collapsed.add(key);
      const toHide = expansions.get(key) ?? related;
      toHide.forEach((other) => hidden.add(other));
      expansions.delete(key);
      for (const [owner, revealed] of expansions) {
        if ([...toHide].some((other) => revealed.has(other))) {
          expansions.delete(owner);
        }
      }
    }
    setVisibility({ hidden, collapsed, expansions });
  }, []);

  const hideTable = useCallback((table: DiagramTable) => {
    const key = cardKey(table);
    setVisibility((current) => {
      const expansions = new Map(current.expansions);
      for (const [owner, revealed] of expansions) {
        if (revealed.has(key)) expansions.delete(owner);
      }
      return { ...current, hidden: new Set([...current.hidden, key]), expansions };
    });
    if (latest.current.focusKey === key) {
      setFocus(null);
    }
  }, []);

  // Pans the diagram so the best-matching card sits at the center of the visible board, and selects it the same
  // way a card click does. Card positions are stored without the pan offset, so the pan is solved from the card's center.
  function commitSearch(query: string) {
    const match = findDiagramSearchMatch(renderedGroup?.tables || [], query);
    if (!match) return;
    const base = basePositions[cardKey(match)];
    if (!base) return;
    const { width, height } = cardSizeFor(match);
    setGraphPan({
      x: boardSize.width / (2 * zoom) - (base.x + width / 2),
      y: boardSize.height / (2 * zoom) - (base.y + height / 2),
    });
    selectTable(match);
  }

  const zoomDiagram = useCallback((event: WheelEvent) => {
    if (!event.ctrlKey || event.deltaY === 0) return;
    event.preventDefault();
    const previousZoom = zoomRef.current;
    const nextZoom = Math.max(MIN_DIAGRAM_ZOOM, Math.min(MAX_DIAGRAM_ZOOM, previousZoom * Math.exp(-event.deltaY * 0.002)));
    if (nextZoom === previousZoom) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const anchorX = event.clientX - bounds.left;
    const anchorY = event.clientY - bounds.top;
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
    setGraphPan((current) => ({
      x: current.x + anchorX * (1 / nextZoom - 1 / previousZoom),
      y: current.y + anchorY * (1 / nextZoom - 1 / previousZoom),
    }));
  }, []);

  useEffect(() => {
    if (!scrollElement || !ctrlWheelZoom) return undefined;
    scrollElement.addEventListener("wheel", zoomDiagram, { passive: false });
    return () => scrollElement.removeEventListener("wheel", zoomDiagram);
  }, [scrollElement, ctrlWheelZoom, zoomDiagram]);

  if (!suppliedTables && (schemaStatus === "loading" || schemaStatus === "idle")) {
    return <div className="diagram-state"><Icon name="schema" size={20} /><span>Loading database relationships…</span></div>;
  }
  if (!suppliedTables && schemaStatus === "failed") {
    return <p className="diagram-state error" role="alert">{schemaError || "Unable to load database relationships."}</p>;
  }
  if (!suppliedTables && diagramTables.length === 0) {
    return <div className="diagram-state"><Icon name="table" size={20} /><span>No database tables are available.</span></div>;
  }

  return (
    <section className="database-diagram" aria-label="Database relationship diagram">
      <div className="diagram-content">
        <div className="diagram-layout-controls">
          {navigationActions}
          {searchable && (
            <input
              type="search"
              className="diagram-search-input"
              aria-label="Search entities"
              placeholder="Search entities"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitSearch(event.currentTarget.value);
              }}
            />
          )}
          <button
            type="button"
            className="diagram-layout-button"
            aria-label="Arrange diagram"
            title={focusable && searchable && !search.trim() ? "Restore all entities and arrange diagram" : "Arrange diagram"}
            onClick={() => {
              setLayoutSize(boardSize);
              if (focusable && searchable && !search.trim()) {
                resetFullDiagram();
                return;
              }
              setLayoutKeys(new Set((renderedGroup?.tables || []).map(cardKey)));
              setPositions({});
              setGraphPan({ x: 0, y: 0 });
              zoomRef.current = 1;
              setZoom(1);
            }}
          >
            <Icon name="reset" size={14} />
          </button>
        </div>
        <div
          className="diagram-scroll"
          ref={setScrollElement}
          style={layoutPending ? { visibility: "hidden" } : undefined}
        >
        <div
          className="diagram-board"
          style={ctrlWheelZoom ? { ...renderedBoardSize, transform: `scale(${zoom})`, transformOrigin: "0 0" } : renderedBoardSize}
          onPointerDown={startGraphDrag}
          onPointerMove={moveGraphDrag}
          onPointerUp={endGraphDrag}
          onPointerCancel={endGraphDrag}
        >
          <DiagramRelations width={renderedBoardSize.width} height={renderedBoardSize.height} edges={relationEdges} />
          {(renderedGroup?.tables || []).map((table) => {
            const key = cardKey(table);
            const position = tablePositions[key];
            if (!position) return null;
            const { width, height } = cardSizeFor(table);
            return (
              <DiagramCard
                key={key}
                table={table}
                cardKey={key}
                x={position.x}
                y={position.y}
                width={width}
                height={height}
                compact={compactCards}
                selected={selectedTableName === table.name}
                status={cardStatus(table.name)}
                badge={badges?.[table.name]}
                focusable={focusable}
                hasRelations={Boolean(neighbors.get(key)?.size)}
                relationsExpanded={visibility.expansions.has(key) || (!visibility.collapsed.has(key) && ![...(neighbors.get(key) || [])].some((other) => visibility.hidden.has(other)))}
                hasActiveExpansion={visibility.expansions.has(key) || (key === focusKey && hasVisibleFocusedRelations)}
                highlightedByExpansion={Boolean(hoveredExpansion?.has(key))}
                onHoverCard={setHoveredCard}
                onSelect={readOnly ? noopSelect : selectTable}
                onPreview={readOnly ? noopSelect : previewTable}
                onFocus={focusTable}
                onToggleRelations={toggleRelations}
                onHide={hideTable}
                onHeaderPointerDown={startDrag}
                onHeaderPointerMove={moveDrag}
                onHeaderPointerUp={endDrag}
              />
            );
          })}            </div>
          </div>
        {loading && (
          <div className="diagram-loading-overlay" role="status" aria-label="Loading diagram entities">
            <span className="diagram-loading-icon" aria-hidden="true">
              <i className="diagram-loading-dot" />
              <i className="diagram-loading-dot" />
              <i className="diagram-loading-dot" />
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
