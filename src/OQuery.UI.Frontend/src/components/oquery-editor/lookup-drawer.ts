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
};

export type LookupRowsQuery = { page: number; pageSize: number; columnFilters: Record<string, string>; sorts: GridSort[] };

export type LookupTitleOptions = {
  rootColumn: string;
  levels: LookupLevel[];
  onBack: (depth: number) => void;
};

export type LookupDrawerOptions = {
  rootColumn: string;
  // The Records grid of the deepest level. Its title bar is built by buildLookupTitle.
  grid: InlineResultView;
};

// Root column › Relation › Relation. The root column is where the chain starts; each relation crumb goes back to its level.
export function buildLookupTitle(options: LookupTitleOptions): HTMLElement {
  const title = el("div", "query-oquery-lookup-title");
  const badge = el("span", "query-oquery-lookup-icon");
  badge.append(icon("lookup", 13));
  const nav = el("nav", "query-oquery-lookup-crumbs");
  nav.setAttribute("aria-label", "Lookup path");
  nav.append(el("span", "query-oquery-lookup-root", options.rootColumn));
  options.levels.forEach((level, depth) => {
    nav.append(el("span", "query-oquery-lookup-separator", "›"));
    const label = level.target.refEntity;
    const titleText = level.target.relationName === label ? label : `${level.target.relationName} (${label})`;
    if (depth === options.levels.length - 1) {
      const current = el("span", "query-oquery-lookup-current", label);
      current.title = titleText;
      current.setAttribute("aria-current", "true");
      nav.append(current);
    } else {
      nav.append(button({ className: "query-oquery-lookup-crumb", label: `Back to ${titleText}`, text: label, onClick: () => options.onBack(depth) }));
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
