import type { GridSort, QueryResult } from "../../services/dynamic-query-service";
import type { LookupTarget } from "./lookup-projection";
import { button, el, icon } from "./result-grid/grid-dom";
import { normalizedType } from "./result-grid/grid-format";
import { LOOKUP_DRAWER_HEIGHT, LOOKUP_PAGE_SIZE } from "./result-grid/grid-layout";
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

export type LookupTab = "fields" | "records";

export type LookupDrawerOptions = {
  rootColumn: string;
  levels: LookupLevel[];
  tab: LookupTab;
  search: string;
  // The compact Records grid of the deepest level; built only while the Records tab is shown.
  records: InlineResultView | null;
  // Columns of the root result, used to show which lookup fields are already in the query.
  attachedColumns: string[];
  expressionFor: (column: string) => string;
  // The next lookup level for a field of the deepest level, or null when the field is not a foreign key.
  targetFor: (column: string) => LookupTarget | null;
  onTab: (tab: LookupTab) => void;
  onSearch: (text: string) => void;
  onBack: (depth: number) => void;
  onClose: () => void;
  onDrill: (target: LookupTarget) => void;
  onToggleAttach: (expression: string, attached: boolean) => void;
};

// Root column › Relation › Relation. The root column is where the chain starts; each relation crumb goes back to its level.
function buildBreadcrumbs(options: LookupDrawerOptions): HTMLElement {
  const nav = el("nav", "query-oquery-lookup-crumbs");
  nav.setAttribute("aria-label", "Lookup path");
  nav.append(el("span", "query-oquery-lookup-root", options.rootColumn));
  options.levels.forEach((level, depth) => {
    nav.append(el("span", "query-oquery-lookup-separator", "›"));
    const label = level.target.relationName;
    const title = label === level.target.refEntity ? label : `${label} (${level.target.refEntity})`;
    if (depth === options.levels.length - 1) {
      const current = el("span", "query-oquery-lookup-current", label);
      current.title = title;
      current.setAttribute("aria-current", "true");
      nav.append(current);
    } else {
      const crumb = button({ className: "query-oquery-lookup-crumb", label: `Back to ${title}`, text: label, onClick: () => options.onBack(depth) });
      nav.append(crumb);
    }
  });
  return nav;
}

function buildTabs(options: LookupDrawerOptions, attachedCount: number, totalRecords: number | null): HTMLElement {
  const tabs = el("div", "query-oquery-lookup-tabs");
  tabs.setAttribute("role", "tablist");
  const tab = (id: LookupTab, text: string, count: string | null) => {
    const selected = options.tab === id;
    const item = el("button", "query-oquery-lookup-tab");
    item.type = "button";
    item.setAttribute("role", "tab");
    item.setAttribute("aria-selected", String(selected));
    item.tabIndex = selected ? 0 : -1;
    item.append(el("span", undefined, text));
    if (count !== null) item.append(el("span", "query-oquery-lookup-tab-count", count));
    item.addEventListener("click", () => {
      if (!selected) options.onTab(id);
    });
    return item;
  };
  const records = totalRecords === null ? null : totalRecords < 0 ? "1000+" : totalRecords.toLocaleString("en-US");
  tabs.append(tab("fields", "Fields", attachedCount ? `${attachedCount} added` : null), tab("records", "Records", records));
  // Arrow keys move between tabs, as in any tablist.
  tabs.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    options.onTab(options.tab === "fields" ? "records" : "fields");
  });
  return tabs;
}

function buildFields(options: LookupDrawerOptions, level: LookupLevel): HTMLElement {
  const panel = el("div", "query-oquery-lookup-panel-fields");
  if (!level.result) {
    const message = el("p", level.status === "failed" ? "query-oquery-lookup-message is-error" : "query-oquery-lookup-message",
      level.status === "failed" ? level.error : "Loading fields…");
    if (level.status === "failed") message.setAttribute("role", "alert");
    panel.append(message);
    return panel;
  }
  const { columns, columnTypes, keyColumns = [] } = level.result;
  const search = el("label", "query-oquery-lookup-search");
  const input = el("input");
  input.type = "search";
  input.placeholder = `Find a ${level.target.refEntity} field…`;
  input.value = options.search;
  input.setAttribute("aria-label", "Find field");
  input.dataset.focusKey = `lookup-search\u0000${options.rootColumn}`;
  search.append(icon("search", 13), input);

  const list = el("ul", "query-oquery-lookup-fields");
  list.setAttribute("aria-label", `${level.target.refEntity} fields`);
  const items = columns.map((column, index) => {
    const expression = options.expressionFor(column);
    const attached = options.attachedColumns.includes(expression);
    const item = el("li", attached ? "query-oquery-lookup-field is-attached" : "query-oquery-lookup-field");
    item.dataset.field = column;
    const toggle = el("label", "query-oquery-lookup-field-toggle");
    const box = el("input");
    box.type = "checkbox";
    box.checked = attached;
    box.setAttribute("aria-label", attached ? `Remove ${expression} from query` : `Add ${expression} to query`);
    box.addEventListener("change", () => options.onToggleAttach(expression, attached));
    toggle.title = attached ? `${expression} is in the query` : `Add ${expression} to the query`;
    toggle.append(box, el("span", "query-oquery-lookup-field-name", column));
    item.append(toggle);
    const meta = el("span", "query-oquery-lookup-field-meta");
    if (keyColumns.includes(column)) {
      const key = el("span", "query-oquery-lookup-badge is-key");
      key.append(icon("key", 10), el("span", undefined, "key"));
      key.title = "Primary key";
      meta.append(key);
    }
    meta.append(el("span", "query-oquery-lookup-badge", normalizedType(columnTypes?.[index]).toLowerCase()));
    item.append(meta);
    const target = keyColumns.includes(column) ? null : options.targetFor(column);
    if (target) {
      const drill = button({
        className: "query-oquery-lookup-drill",
        label: `Open ${target.refEntity} lookup`,
        title: `Browse ${target.relationName} (${target.refEntity}) fields`,
        text: target.relationName,
        iconName: "next",
        iconSize: 12,
        onClick: () => options.onDrill(target),
      });
      item.append(drill);
    }
    list.append(item);
    return { column, item };
  });
  const empty = el("li", "query-oquery-lookup-empty", "No field matches this search.");
  list.append(empty);
  // The search filters the rendered list; it needs no request and no rebuild.
  const applySearch = () => {
    const query = input.value.trim().toLowerCase();
    let shown = 0;
    for (const { column, item } of items) {
      const match = column.toLowerCase().includes(query);
      item.hidden = !match;
      if (match) shown++;
    }
    empty.hidden = shown > 0;
  };
  input.addEventListener("input", () => {
    options.onSearch(input.value);
    applySearch();
  });
  applySearch();
  const hint = el("p", "query-oquery-lookup-hint");
  hint.append("Checked fields are added to the query as ", el("code", undefined, options.expressionFor("<field>")), ".");
  panel.append(search, list, hint);
  return panel;
}

// The drawer shown beside the root grid: a breadcrumb of the chain, a Fields tab to add columns, and a Records tab to browse rows.
export function buildLookupDrawer(options: LookupDrawerOptions): InlineLookupDrawer {
  const deepest = options.levels[options.levels.length - 1]!;
  const node = el("section", "query-oquery-lookup-drawer");
  node.setAttribute("aria-label", `Lookup from ${options.rootColumn}`);
  node.style.height = `${LOOKUP_DRAWER_HEIGHT}px`;

  const head = el("header", "query-oquery-lookup-head");
  const badge = el("span", "query-oquery-lookup-icon");
  badge.append(icon("lookup", 13));
  head.append(badge, buildBreadcrumbs(options));
  head.append(button({ className: "query-oquery-lookup-close", label: "Close lookup", title: "Close lookup", iconName: "close", iconSize: 14, onClick: options.onClose }));

  const attachedCount = (deepest.result?.columns ?? []).filter((column) => options.attachedColumns.includes(options.expressionFor(column))).length;
  const tabs = buildTabs(options, attachedCount, deepest.result?.totalRecords ?? null);

  const content = el("div", "query-oquery-lookup-content");
  content.setAttribute("role", "tabpanel");
  content.setAttribute("aria-label", options.tab === "fields" ? "Fields" : "Records");
  if (options.tab === "fields") content.append(buildFields(options, deepest));
  else if (options.records) content.append(options.records.node);

  node.append(head, tabs, content);
  return { node, height: LOOKUP_DRAWER_HEIGHT, rootColumn: options.rootColumn };
}
