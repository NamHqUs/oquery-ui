import { el } from "./grid-dom";
import type { InlineCollectionMasters } from "./grid-types";
import { collectionOwnerOf } from "./grouped-builder";

// The master row sits above the column headers. Consecutive columns of one collection share one cell that spans them;
// root columns share another. The cells only label the columns: custom columns are edited from the Fields visibility popup.
export function buildMasterRow(options: {
  columns: string[];
  masters: InlineCollectionMasters;
  selectable: boolean;
}): HTMLElement {
  const { columns, masters } = options;
  const paths = masters.collections.map((collection) => collection.path);
  const owners = columns.map((column) => collectionOwnerOf(column, paths, masters.builder));
  const row = el("tr", "query-oquery-inline-master-row");
  if (options.selectable) row.append(el("th", "is-select"));

  let start = 0;
  while (start < columns.length) {
    const owner = owners[start];
    let end = start + 1;
    while (end < columns.length && owners[end] === owner) end += 1;

    const isRoot = owner === undefined;
    const cell = el("th", isRoot ? "query-oquery-inline-master is-root" : "query-oquery-inline-master is-collection");
    cell.colSpan = end - start;
    cell.scope = "colgroup";
    const title = el("span", "query-oquery-inline-master-title", isRoot ? "Root" : owner);
    title.title = isRoot ? "Root entity" : `Collection ${owner}`;
    cell.append(title);
    row.append(cell);
    start = end;
  }
  return row;
}
