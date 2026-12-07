// Compares the selected records of one result, offline on the rows already in the grid. Records are the rows, columns are the
// fields; a column differs when its value is not the same in every selected record.
import type { QueryResult } from "../../../services/dynamic-query-service";
import type { CompareMode } from "./grid-types";
import { el } from "./grid-dom";
import { buildDetailSection, type DetailSection } from "./grid-detail-section";
import { INLINE_COLUMN_HEAD_HEIGHT, INLINE_HEAD_HEIGHT, INLINE_ROW_HEIGHT, INLINE_SCROLLBAR_SPACE } from "./grid-layout";

type CompareSource = Pick<QueryResult, "columns" | "rows">;

export type ComparePlan = {
  mode: CompareMode;
  // Row indexes of the records compared, ascending.
  records: number[];
  // Column indexes shown in this mode, in result order.
  columns: number[];
  // Column indexes whose values differ among the records.
  differing: ReadonlySet<number>;
  height: number;
};

// Records the panel shows before it scrolls.
export const COMPARE_MAX_VISIBLE_RECORDS = 6;

// Column indexes whose values are not the same in every record. null and "" are different values.
export function differingColumns(source: CompareSource, records: readonly number[]): Set<number> {
  const differing = new Set<number>();
  if (records.length < 2) return differing;
  const first = source.rows[records[0]];
  for (let column = 0; column < source.columns.length; column++) {
    const expected = first[column] ?? null;
    if (records.some((index) => (source.rows[index][column] ?? null) !== expected)) differing.add(column);
  }
  return differing;
}

// Null when fewer than two of the selected rows still exist in the result, because a comparison needs two records.
export function planCompare(source: CompareSource, selectedRows: readonly number[], mode: CompareMode): ComparePlan | undefined {
  const records = [...new Set(selectedRows)].filter((index) => index >= 0 && index < source.rows.length).sort((a, b) => a - b);
  if (records.length < 2) return undefined;
  const differing = differingColumns(source, records);
  const columns = source.columns.map((_, column) => column).filter((column) => mode === "all" || differing.has(column));
  // With nothing to show, the panel keeps one line for its message.
  const bodyRows = columns.length === 0 ? 1 : Math.min(records.length, COMPARE_MAX_VISIBLE_RECORDS);
  const height = INLINE_HEAD_HEIGHT + INLINE_COLUMN_HEAD_HEIGHT + bodyRows * INLINE_ROW_HEIGHT + INLINE_SCROLLBAR_SPACE;
  return { mode, records, columns, differing, height };
}

export type ComparePanelHandlers = {
  onModeChange: (mode: CompareMode) => void;
  onClose: () => void;
  onResizeStart: (event: PointerEvent) => void;
};

const MODE_LABEL: Record<CompareMode, string> = { differences: "Differences only", all: "All columns" };

// The comparison as a Detail Section: the mode switcher and the close button sit in the shared head, and the table fills its body.
export function buildComparePanel(source: CompareSource, plan: ComparePlan, handlers: ComparePanelHandlers, height: number): DetailSection {
  const differCount = plan.differing.size;
  const summary = `${plan.records.length} rows · ${differCount} ${differCount === 1 ? "column differs" : "columns differ"}`;
  const section = buildDetailSection<CompareMode>({
    kind: "compare",
    title: "Compare",
    summary,
    ariaLabel: "Compare selected rows",
    height,
    switcher: {
      label: "Compare view",
      active: plan.mode,
      options: (["differences", "all"] as const).map((mode) => ({
        value: mode,
        text: MODE_LABEL[mode],
        title: mode === "differences" ? "Show only the columns whose values differ" : "Show all columns and highlight the ones whose values differ",
      })),
      onChange: handlers.onModeChange,
    },
    onResizeStart: handlers.onResizeStart,
    onClose: handlers.onClose,
  });

  const content = el("div", "query-oquery-inline-compare");
  content.dataset.mode = plan.mode;
  if (plan.columns.length === 0) {
    content.append(el("p", "query-oquery-inline-compare-message", "All selected rows have the same values."));
  } else {
    const table = el("table", "query-oquery-inline-compare-table");
    const headRow = el("tr");
    headRow.append(el("th", "query-oquery-inline-compare-row", "Row"));
    for (const column of plan.columns) {
      const cell = el("th", plan.differing.has(column) ? "is-differs" : "", source.columns[column]);
      cell.dataset.column = source.columns[column];
      headRow.append(cell);
    }
    table.createTHead().append(headRow);
    const tbody = table.createTBody();
    for (const index of plan.records) {
      const row = el("tr");
      row.dataset.row = String(index);
      row.append(el("td", "query-oquery-inline-compare-row", String(index + 1)));
      for (const column of plan.columns) {
        const value = source.rows[index][column] ?? null;
        const cell = el("td", plan.differing.has(column) ? "is-differs" : "", value ?? "NULL");
        if (value === null) cell.classList.add("is-null");
        cell.dataset.column = source.columns[column];
        row.append(cell);
      }
      tbody.append(row);
    }
    content.append(table);
  }
  section.body.append(content);
  return section;
}
