import type { GridSort, QueryResult } from "../../services/dynamic-query-service";
import type { LookupTarget } from "./lookup-projection";
import { button, el, icon } from "./result-grid/grid-dom";
import { LOOKUP_PAGE_SIZE } from "./result-grid/grid-layout";
import type { InlineLookupDrawer, InlineResultView } from "./result-grid/grid-types";
import "./lookup-drawer.css";

export { LOOKUP_PAGE_SIZE };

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
  // The header color of the column that opened this level; its crumb takes it.
  color?: string;
};

export type LookupRowsQuery = { page: number; pageSize: number; columnFilters: Record<string, string>; sorts: GridSort[] };

export type LookupTitleOptions = {
  // The master grid's entity. Its crumb returns to the master grid.
  rootLabel: string;
  rootColor?: string;
  levels: LookupLevel[];
  onRoot: () => void;
  onBack: (depth: number) => void;
};

const CRUMB_FALLBACK_COLOR = "#7aa2ff";

export type LookupDrawerOptions = {
  rootColumn: string;
  // The Records grid of the deepest level. Its title bar is built by buildLookupTitle.
  grid: InlineResultView;
};

// Master › Relation › Relation. The master crumb returns to the master grid; each relation crumb goes back to its level.
export function buildLookupTitle(options: LookupTitleOptions): HTMLElement {
  const title = el("div", "query-oquery-lookup-title");
  const badge = el("span", "query-oquery-lookup-icon");
  badge.append(icon("lookup", 13));
  const nav = el("nav", "query-oquery-lookup-crumbs");
  nav.setAttribute("aria-label", "Lookup path");
  const root = button({ className: "query-oquery-lookup-root query-oquery-lookup-chip", label: `Back to ${options.rootLabel}`, text: options.rootLabel, onClick: options.onRoot });
  root.style.setProperty("--crumb-color", options.rootColor ?? CRUMB_FALLBACK_COLOR);
  nav.append(root);
  options.levels.forEach((level, depth) => {
    nav.append(el("span", "query-oquery-lookup-separator", "›"));
    const label = level.target.relationName;
    const color = level.color ?? CRUMB_FALLBACK_COLOR;
    if (depth === options.levels.length - 1) {
      const current = el("span", "query-oquery-lookup-current query-oquery-lookup-chip", label);
      current.style.setProperty("--crumb-color", color);
      current.title = `${label} (${level.target.refEntity})`;
      current.setAttribute("aria-current", "true");
      nav.append(current);
    } else {
      const crumb = button({ className: "query-oquery-lookup-crumb query-oquery-lookup-chip", label: `Back to ${label}`, text: label, onClick: () => options.onBack(depth) });
      crumb.style.setProperty("--crumb-color", color);
      nav.append(crumb);
    }
  });
  title.append(badge, nav);
  return title;
}

// The lookup overlays the root grid from under its column header, full width. Everything it shows is the Records grid.
export function buildLookupDrawer(options: LookupDrawerOptions): InlineLookupDrawer {
  const node = el("section", "query-oquery-lookup-drawer");
  node.setAttribute("aria-label", `Lookup from ${options.rootColumn}`);
  node.append(options.grid.node);
  return { node, height: options.grid.height, rootColumn: options.rootColumn };
}
