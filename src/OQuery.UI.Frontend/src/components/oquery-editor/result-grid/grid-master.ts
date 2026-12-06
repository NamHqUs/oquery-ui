import { button, el } from "./grid-dom";
import type { InlineCollectionMasters } from "./grid-types";

// A master is one relation (the root entity is one too). Its columns form one contiguous block, so the grid shows exactly one
// master header per relation. The block keeps the position of its first column; `ownerOf` is undefined for root columns.
type Block = { owner: string | undefined; columns: string[] };
export type OwnerOf = (column: string) => string | undefined;

function blocksOf(columns: string[], ownerOf: OwnerOf): Block[] {
  const blocks: Block[] = [];
  const byOwner = new Map<string, Block>();
  for (const column of columns) {
    const owner = ownerOf(column);
    const key = owner ?? "";
    let block = byOwner.get(key);
    if (!block) {
      block = { owner, columns: [] };
      byOwner.set(key, block);
      blocks.push(block);
    }
    block.columns.push(column);
  }
  return blocks;
}

/** The columns with each master's block contiguous, in the order each master first appears. Columns keep their order inside a block. */
export function columnsByMaster(columns: string[], ownerOf: OwnerOf): string[] {
  return blocksOf(columns, ownerOf).flatMap((block) => block.columns);
}

/** Moves a column to another column's position. Null when they belong to different masters: a field reorders only inside its group. */
export function moveWithinMaster(columns: string[], ownerOf: OwnerOf, dragged: string, target: string): string[] | null {
  if (dragged === target || ownerOf(dragged) !== ownerOf(target)) return null;
  const next = columns.filter((name) => name !== dragged);
  next.splice(columns.indexOf(target), 0, dragged);
  return next;
}

/** Moves a whole master block to another master's position. `fromOwner` and `toOwner` are the owner paths; the root block has owner undefined. */
export function moveMasterBlock(columns: string[], ownerOf: OwnerOf, fromOwner: string | undefined, toOwner: string | undefined): string[] | null {
  const blocks = blocksOf(columns, ownerOf);
  const from = blocks.findIndex((block) => block.owner === fromOwner);
  const to = blocks.findIndex((block) => block.owner === toOwner);
  if (from < 0 || to < 0 || from === to) return null;
  const next = blocks.filter((_, index) => index !== from);
  next.splice(to, 0, blocks[from]!);
  return next.flatMap((block) => block.columns);
}

// The master row sits above the column headers, with one cell per master. The root entity is labelled by its name. A collection
// master has a collapse control: collapsed, its rows group per parent and it shows one count column. Masters reorder as blocks.
export function buildMasterRow(options: {
  columns: string[];
  ownerOf: OwnerOf;
  masters: InlineCollectionMasters;
  selectable: boolean;
  onReorder?: (columns: string[]) => void;
  // Opens the Fields visibility popup scoped to one master (undefined for the root). Undefined here hides the control.
  onVisibility?: (owner: string | undefined, trigger: HTMLElement) => void;
  // The color of a master's columns, so its header reads the same. Undefined keeps the default text color.
  colorOf?: (owner: string | undefined) => string | undefined;
  // Starts a resize of every column in one master from its right edge. Undefined hides the grip.
  onResize?: (owner: string | undefined, event: MouseEvent, grip: HTMLElement) => void;
  // Fits every column in one master to its content.
  onFit?: (owner: string | undefined) => void;
}): HTMLElement {
  const { columns, ownerOf, masters } = options;
  const row = el("tr", "query-oquery-inline-master-row");
  if (options.selectable) row.append(el("th", "is-select"));

  for (const block of blocksOf(columns, ownerOf)) {
    const owner = block.owner;
    const isRoot = owner === undefined;
    const collapsed = !isRoot && !!masters.builder?.collections.some((node) => node.path === owner && node.collapsed);
    const cell = el("th", isRoot ? "query-oquery-inline-master is-root" : "query-oquery-inline-master is-collection");
    cell.colSpan = block.columns.length;
    cell.scope = "colgroup";
    cell.dataset.master = owner ?? "";
    cell.classList.toggle("is-collapsed", collapsed);

    const title = el("span", "query-oquery-inline-master-title", isRoot ? masters.entityName : owner);
    title.title = isRoot ? `Entity ${masters.entityName}` : `Collection ${owner}`;
    const color = options.colorOf?.(owner);
    if (color) {
      cell.style.setProperty("--relation-color", color);
      cell.style.borderBottomColor = color;
      title.style.color = color;
    }
    const content = el("div", "query-oquery-inline-master-content");
    content.append(title);
    cell.append(content);
    if (options.onResize) {
      const onResize = options.onResize;
      const onFit = options.onFit;
      const grip = el("span", "query-oquery-inline-col-resize");
      grip.title = "Drag to resize all columns · double-click to fit all columns";
      grip.setAttribute("role", "separator");
      grip.setAttribute("aria-orientation", "vertical");
      grip.setAttribute("aria-label", `Resize all columns of ${isRoot ? masters.entityName : owner}`);
      grip.addEventListener("mousedown", (event) => onResize(owner, event, grip));
      grip.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        onFit?.(owner);
      });
      grip.addEventListener("click", (event) => event.stopPropagation());
      cell.append(grip);
    }
    if (options.onVisibility) {
      const onVisibility = options.onVisibility;
      const visibility = button({
        className: "button ghost query-oquery-inline-master-visibility",
        label: `Column visibility for ${isRoot ? masters.entityName : owner}`,
        iconName: "eye",
        iconSize: 12,
        disabled: collapsed,
        title: collapsed ? "Expand the collection to change its columns" : undefined,
        onClick: (event) => onVisibility(owner, event.currentTarget as HTMLElement),
      });
      visibility.addEventListener("mousedown", (event) => event.stopPropagation());
      content.append(visibility);
    }
    if (!isRoot) {
      const toggle = button({
        className: "button ghost query-oquery-inline-master-collapse",
        label: collapsed ? `Expand ${owner}` : `Collapse ${owner} to one row per parent`,
        iconName: collapsed ? "chevron-down" : "chevron-up",
        iconSize: 12,
        onClick: () => masters.onToggleCollapse(owner),
      });
      toggle.setAttribute("aria-expanded", String(!collapsed));
      toggle.addEventListener("mousedown", (event) => event.stopPropagation());
      content.append(toggle);
    }

    if (options.onReorder) {
      const onReorder = options.onReorder;
      cell.draggable = true;
      cell.classList.add("is-draggable");
      cell.addEventListener("dragstart", (event) => {
        event.dataTransfer?.setData("text/plain", `master:${owner ?? ""}`);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      });
      cell.addEventListener("dragover", (event) => {
        event.preventDefault();
        cell.classList.add("is-drop-target");
      });
      cell.addEventListener("dragleave", () => cell.classList.remove("is-drop-target"));
      cell.addEventListener("drop", (event) => {
        event.preventDefault();
        cell.classList.remove("is-drop-target");
        const dragged = event.dataTransfer?.getData("text/plain") ?? "";
        if (!dragged.startsWith("master:")) return;
        const next = moveMasterBlock(columns, ownerOf, dragged.slice("master:".length) || undefined, owner);
        if (next) onReorder(next);
      });
    }
    row.append(cell);
  }
  return row;
}

