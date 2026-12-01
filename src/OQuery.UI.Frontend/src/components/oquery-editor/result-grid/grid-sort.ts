import type { GridSort } from "../../../services/dynamic-query-service";

// Header click cycles one column: unsorted -> ascending -> descending -> unsorted. Shift adds the column
// to the sort keys instead, and an additive click on a sorted column keeps its place in the priority order.
export function nextGridSorts(current: GridSort[], column: string, additive: boolean): GridSort[] {
  const existing = current.find((sort) => sort.column === column);
  const next: GridSort | null = !existing
    ? { column, descending: false }
    : existing.descending
      ? null
      : { column, descending: true };
  if (!additive) return next ? [next] : [];
  if (!existing) return [...current, { column, descending: false }];
  if (next) return current.map((sort) => (sort.column === column ? next : sort));
  return current.filter((sort) => sort.column !== column);
}

// Sorts one column explicitly. `append` keeps the other keys and puts this one last.
export function setGridSort(current: GridSort[], column: string, descending: boolean, append: boolean): GridSort[] {
  if (!append) return [{ column, descending }];
  const index = current.findIndex((sort) => sort.column === column);
  if (index >= 0) return current.map((sort) => (sort.column === column ? { column, descending } : sort));
  return [...current, { column, descending }];
}
