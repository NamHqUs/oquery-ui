import type { GridSort, QueryResult } from "../../services/dynamic-query-service";
import type { InlineResultView } from "./oquery-inline-result";
import type { LookupTarget } from "./lookup-projection";
import "./lookup-panel.css";

export const LOOKUP_PAGE_SIZE = 10;
const LOOKUP_HEAD_HEIGHT = 34;

// One browsed entity. Levels form a chain from the root grid's foreign key: School, then District, and so on.
export type LookupLevel = {
  target: LookupTarget;
  page: number;
  columnFilters: Record<string, string>;
  sorts: GridSort[];
  status: "loading" | "succeeded" | "failed";
  // Kept while a page reloads, so the grid stays on screen during a sort, filter, or page change.
  result: QueryResult | null;
  error: string;
  controller: AbortController | null;
};

export type LookupRowsQuery = { page: number; pageSize: number; columnFilters: Record<string, string>; sorts: GridSort[] };

export type LookupPanelOptions = {
  rootColumn: string;
  onBack: (depth: number) => void;
  onClose: () => void;
};

function crumbButton(label: string, title: string, onClick: () => void, className: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.title = title;
  button.setAttribute("aria-label", title);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

function closeIcon(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const [x1, y1, x2, y2] of [["6", "6", "18", "18"], ["18", "6", "6", "18"]]) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", x1);
    line.setAttribute("y1", y1);
    line.setAttribute("x2", x2);
    line.setAttribute("y2", y2);
    svg.append(line);
  }
  return svg;
}

// The breadcrumb names each level by its relation, such as Manager. A self-relation's entity has the same name as the root grid's entity,
// so the entity is shown only in the tooltip.
function breadcrumbs(levels: LookupLevel[], options: LookupPanelOptions): HTMLElement {
  const nav = document.createElement("nav");
  nav.className = "query-oquery-lookup-crumbs";
  nav.setAttribute("aria-label", "Lookup path");
  levels.forEach((level, depth) => {
    if (depth > 0) {
      const separator = document.createElement("span");
      separator.className = "query-oquery-lookup-separator";
      separator.textContent = "›";
      nav.append(separator);
    }
    const label = level.target.relationName;
    const title = `${label} → ${level.target.refEntity}`;
    if (depth === levels.length - 1) {
      const current = document.createElement("span");
      current.className = "query-oquery-lookup-current";
      current.textContent = label;
      current.title = title;
      current.setAttribute("aria-current", "true");
      nav.append(current);
    } else {
      nav.append(crumbButton(label, `Back to ${title}`, () => options.onBack(depth), "query-oquery-lookup-crumb"));
    }
  });
  return nav;
}

// The panel is a breadcrumb above the embedded grid of the deepest level. The grid is the original result grid,
// so sorting, filtering, paging, resizing, and scrolling behave the same way.
export function buildLookupPanel(levels: LookupLevel[], grid: InlineResultView, options: LookupPanelOptions): { node: HTMLElement; height: number; rootColumn: string } {
  const node = document.createElement("div");
  node.className = "query-oquery-lookup-panel";
  node.setAttribute("aria-label", `Lookup from ${options.rootColumn}`);

  const head = document.createElement("div");
  head.className = "query-oquery-lookup-head";
  const kicker = document.createElement("span");
  kicker.className = "query-oquery-lookup-kicker";
  kicker.textContent = `Lookup · ${options.rootColumn}`;
  head.append(kicker, breadcrumbs(levels, options));
  if (grid.header) {
    const title = grid.header.querySelector(".query-oquery-inline-title");
    const tools = grid.header.querySelector(".query-oquery-inline-tools");
    const pager = grid.header.querySelector(".query-oquery-inline-pager");
    if (title) head.append(title);
    if (tools) head.append(tools);
    if (pager) head.append(pager);
  }
  const close = crumbButton("×", "Close lookup", options.onClose, "query-oquery-lookup-close");
  close.textContent = "";
  close.append(closeIcon());
  head.append(close);
  node.append(head, grid.node);

  const height = LOOKUP_HEAD_HEIGHT + grid.height;
  node.style.height = `${height}px`;
  return { node, height, rootColumn: options.rootColumn };
}
