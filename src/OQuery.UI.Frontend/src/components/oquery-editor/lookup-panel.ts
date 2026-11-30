import type { GridSort, QueryResult } from "../../services/dynamic-query-service";
import type { InlineResultView } from "./oquery-inline-result";
import type { LookupTarget } from "./lookup-projection";
import "./lookup-panel.css";

export const LOOKUP_PAGE_SIZE = 10;
const LOOKUP_HEAD_HEIGHT = 28;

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
  const close = crumbButton("×", "Close lookup", options.onClose, "query-oquery-lookup-close");
  head.append(kicker, breadcrumbs(levels, options), close);
  node.append(head, grid.node);

  const height = LOOKUP_HEAD_HEIGHT + grid.height;
  node.style.height = `${height}px`;
  return { node, height, rootColumn: options.rootColumn };
}
