import type { GridSort } from "../../../services/dynamic-query-service";
import { button, el, icon, type IconName } from "./grid-dom";
import { typeIconName } from "./grid-format";
import type { GridPopover } from "./grid-popover";
import { setGridSort } from "./grid-sort";

export type GridField = { name: string; type: string };

type ColumnRow = { column: string; row: HTMLElement; asc: HTMLButtonElement; desc: HTMLButtonElement; remove: HTMLButtonElement };

// Moves one sort key to a new priority position; the position is clamped to the list.
function moveDraftSort(draft: GridSort[], column: string, toIndex: number): GridSort[] {
  const from = draft.findIndex((item) => item.column === column);
  if (from < 0) return draft;
  const next = [...draft];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, moved!);
  return next;
}

// The menu edits a draft. The ascending, descending, and remove icons change only the draft; Clear all empties it; Apply commits it.
// Sorted columns sit at the top in priority order and can be reordered by drag or Alt+ArrowUp/ArrowDown.
export function openSortMenu(popover: GridPopover, trigger: HTMLElement, fields: GridField[], sorts: GridSort[], onSortChange: (sorts: GridSort[]) => void): void {
  let draft = sorts;
  let dragging: string | null = null;

  const clearAll = button({ className: "query-oquery-inline-sort-action", label: "Clear all sorting", text: "Clear all sorting", onClick: () => {
    draft = [];
    sync();
  } });
  const apply = button({ className: "query-oquery-inline-sort-action is-primary", label: "Apply sort", text: "Apply", onClick: () => {
    popover.close();
    onSortChange(draft);
  } });

  const search = el("input", "query-oquery-inline-sort-search");
  search.type = "search";
  search.placeholder = "Search fields";
  search.setAttribute("aria-label", "Search fields");
  const list = el("ul", "query-oquery-inline-sort-columns");
  const empty = el("li", "query-oquery-inline-menu-hint", "No matching fields");
  empty.hidden = true;

  const rows: ColumnRow[] = fields.map(({ name: column, type }) => {
    const row = el("li", "query-oquery-inline-sort-column");
    row.dataset.column = column;
    const choices = el("span", "query-oquery-inline-sort-choices");
    const choice = (iconName: IconName, label: string, action: () => void): HTMLButtonElement => {
      const control: HTMLButtonElement = button({
        className: "query-oquery-inline-sort-choice",
        label,
        iconName,
        iconSize: 13,
        onClick: () => {
          action();
          sync();
          // Moving a row in the DOM drops focus, so the same control gets it back.
          control.focus({ preventScroll: true });
        },
      });
      return control;
    };
    const asc = choice("sort-asc", `Sort ${column} ascending`, () => {
      draft = setGridSort(draft, column, false, true);
    });
    const desc = choice("sort-desc", `Sort ${column} descending`, () => {
      draft = setGridSort(draft, column, true, true);
    });
    const remove = choice("remove", `Remove ${column} from sorting`, () => {
      draft = draft.filter((item) => item.column !== column);
    });
    remove.classList.add("is-remove");
    const handle = el("span", "query-oquery-inline-sort-handle", "⋮⋮");
    handle.setAttribute("aria-hidden", "true");
    const typeBadge = el("span", "query-oquery-inline-field-type");
    typeBadge.append(icon(typeIconName(type), 13));
    typeBadge.title = type;
    typeBadge.setAttribute("aria-hidden", "true");
    choices.append(asc, desc, remove);
    row.append(handle, typeBadge, el("span", "query-oquery-inline-sort-column-name", column), choices);
    list.append(row);

    const isSorted = () => draft.some((item) => item.column === column);
    row.addEventListener("dragstart", (event) => {
      if (!isSorted()) {
        event.preventDefault();
        return;
      }
      dragging = column;
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", column);
      }
      row.classList.add("is-dragging");
    });
    row.addEventListener("dragover", (event) => {
      if (!dragging || !isSorted()) return;
      event.preventDefault();
      row.classList.add("is-drop-target");
    });
    row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
    row.addEventListener("drop", (event) => {
      if (!dragging || !isSorted()) return;
      event.preventDefault();
      const moving = dragging;
      dragging = null;
      draft = moveDraftSort(draft, moving, draft.findIndex((item) => item.column === column));
      sync();
    });
    row.addEventListener("dragend", () => {
      dragging = null;
      sync();
    });
    row.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || !isSorted()) return;
      event.preventDefault();
      const index = draft.findIndex((item) => item.column === column);
      draft = moveDraftSort(draft, column, index + (event.key === "ArrowUp" ? -1 : 1));
      sync();
      (event.target as HTMLElement).focus({ preventScroll: true });
    });
    return { column, row, asc, desc, remove };
  });
  list.append(empty);
  search.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    for (const row of list.querySelectorAll<HTMLElement>(".query-oquery-inline-sort-column")) {
      row.hidden = query !== "" && !row.dataset.column!.toLowerCase().includes(query);
      if (!row.hidden) matches += 1;
    }
    empty.hidden = matches > 0;
  });

  // Shows the draft, not the applied sorts, on every button, and keeps sorted columns first in priority order.
  const sync = () => {
    clearAll.disabled = draft.length === 0;
    for (const row of rows) {
      const sort = draft.find((item) => item.column === row.column);
      const ascending = sort?.descending === false;
      const descending = sort?.descending === true;
      row.asc.classList.toggle("is-active", ascending);
      row.asc.setAttribute("aria-pressed", String(ascending));
      row.desc.classList.toggle("is-active", descending);
      row.desc.setAttribute("aria-pressed", String(descending));
      row.remove.disabled = !sort;
      row.row.draggable = Boolean(sort);
      row.row.classList.toggle("is-sorted", Boolean(sort));
      row.row.classList.remove("is-dragging", "is-drop-target");
    }
    const sorted = draft.flatMap((item) => rows.filter((row) => row.column === item.column));
    const unsorted = rows.filter((row) => !draft.some((item) => item.column === row.column));
    for (const row of [...sorted, ...unsorted]) list.insertBefore(row.row, empty);
  };
  sync();

  const actions = el("div", "query-oquery-inline-sort-actions");
  actions.append(clearAll, apply);
  const body = el("div", "query-oquery-inline-sort-menu");
  body.append(search, list, actions);
  popover.open(trigger, "Sort columns", [body], trigger, undefined, { header: false });
  search.focus({ preventScroll: true });
}
