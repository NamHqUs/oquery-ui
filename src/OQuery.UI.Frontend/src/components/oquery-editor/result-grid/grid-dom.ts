// Small DOM helpers for the vanilla grid. Values are always set with textContent, so query data is never parsed as HTML.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

type IconShape = [tag: string, attrs: Record<string, string>];

const SVG_NS = "http://www.w3.org/2000/svg";

// Stroke icons on a 24-unit grid. Icon-only buttons carry their accessible name in aria-label.
function svgIcon(size: number, shapes: IconShape[], filled = false): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", filled ? "currentColor" : "none");
  svg.setAttribute("stroke", filled ? "none" : "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of shapes) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    svg.append(element);
  }
  return svg;
}

const ICONS = {
  filter: [["path", { d: "M3 5h18l-7 8.2V19l-4 2v-7.8L3 5z" }]],
  check: [["polyline", { points: "20 6 9 17 4 12" }]],
  refresh: [["path", { d: "M22 4v6h-6" }], ["path", { d: "M19.49 15a9 9 0 1 1-2.12-9.36L22 10" }]],
  close: [["line", { x1: "6", y1: "6", x2: "18", y2: "18" }], ["line", { x1: "18", y1: "6", x2: "6", y2: "18" }]],
  save: [["path", { d: "M5 3h12l4 4v13a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" }], ["path", { d: "M7 3v6h10V3M7 21v-8h10v8" }]],
  download: [["path", { d: "M12 4v12m0 0-5-5m5 5 5-5M5 20h14" }]],
  trash: [["path", { d: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" }]],
  "explore-data": [["rect", { x: "3", y: "4", width: "13", height: "11", rx: "2" }], ["path", { d: "M3 9h13M8 9v6m5-6v6" }], ["circle", { cx: "17.5", cy: "16.5", r: "3.5" }], ["path", { d: "m20 19 2 2" }]],
  // A crosshair: the pressed toggle narrows the view to the differing items, as the diagram's focus toggle does.
  focus: [["circle", { cx: "12", cy: "12", r: "7" }], ["circle", { cx: "12", cy: "12", r: "2.5" }], ["path", { d: "M12 2v3m0 14v3M2 12h3m14 0h3" }]],
  // Two side-by-side records, for comparing the selected rows.
  compare: [["rect", { x: "3", y: "4", width: "7", height: "16", rx: "1" }], ["rect", { x: "14", y: "4", width: "7", height: "16", rx: "1" }]],
  edit: [["path", { d: "M12 20h9" }], ["path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" }]],
  // A custom (computed or aggregate) field.
  function: [["path", { d: "M18 4H7l6 8-6 8h11" }]],
  // A paperclip: checked lookup columns are attached to the root query.
  attach: [["path", { d: "M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" }]],
  copy: [["rect", { x: "8", y: "8", width: "12", height: "12", rx: "2" }], ["path", { d: "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" }]],
  prev: [["polyline", { points: "15 6 9 12 15 18" }]],
  next: [["polyline", { points: "9 6 15 12 9 18" }]],
  more: [["circle", { cx: "5", cy: "12", r: "1.6" }], ["circle", { cx: "12", cy: "12", r: "1.6" }], ["circle", { cx: "19", cy: "12", r: "1.6" }]],
  // A link: the column refers to a row of another entity.
  lookup: [["path", { d: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" }], ["path", { d: "M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" }]],
  eye: [["path", { d: "M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" }], ["circle", { cx: "12", cy: "12", r: "3" }]],
  // Stacked records: a collection relation, one row per parent record.
  collection: [["rect", { x: "3", y: "4", width: "18", height: "6", rx: "1" }], ["rect", { x: "3", y: "14", width: "18", height: "6", rx: "1" }]],
  "chevron-down": [["polyline", { points: "6 9 12 15 18 9" }]],
  "chevron-up": [["polyline", { points: "6 15 12 9 18 15" }]],
  sort: [["path", { d: "M7 4v16M3 16l4 4 4-4" }], ["path", { d: "M17 20V4M13 8l4-4 4 4" }]],
  "sort-asc": [["line", { x1: "12", y1: "19", x2: "12", y2: "5" }], ["polyline", { points: "5 12 12 5 19 12" }]],
  "sort-desc": [["line", { x1: "12", y1: "5", x2: "12", y2: "19" }], ["polyline", { points: "19 12 12 19 5 12" }]],
  plus: [["line", { x1: "12", y1: "5", x2: "12", y2: "19" }], ["line", { x1: "5", y1: "12", x2: "19", y2: "12" }]],
  // Removes a column from the query.
  remove: [["circle", { cx: "12", cy: "12", r: "9" }], ["line", { x1: "8", y1: "12", x2: "16", y2: "12" }]],
  search: [["circle", { cx: "11", cy: "11", r: "7" }], ["line", { x1: "21", y1: "21", x2: "16.65", y2: "16.65" }]],
  key: [["circle", { cx: "8", cy: "15", r: "4" }], ["path", { d: "M10.8 12.2 20 3M16 7l3 3M14 9l2 2" }]],
  // Data-type icons, the same shapes as the shared Icon set: text, number, boolean, datetime.
  type: [["path", { d: "M4 6h16M12 6v14M8 20h8" }]],
  "type-number": [["path", { d: "m9 4-2 16M16 4l-2 16M4 9h16M3 15h16" }]],
  "type-boolean": [["circle", { cx: "12", cy: "12", r: "9" }], ["path", { d: "m8 12 3 3 5-6" }]],
  "type-datetime": [["rect", { x: "4", y: "5", width: "16", height: "15", rx: "2" }], ["path", { d: "M8 3v4m8-4v4M4 10h16" }]],
} satisfies Record<string, IconShape[]>;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 14): SVGSVGElement {
  return svgIcon(size, ICONS[name], name === "more");
}

// One arrow in the header's top-right corner showing the active direction. Unsorted headers keep the empty wrapper, so the layout is the same.
export function sortIndicator(direction: "asc" | "desc" | null, rank: number | null): HTMLSpanElement {
  const wrapper = el("span", "query-oquery-inline-sort");
  wrapper.dataset.sort = direction ?? "none";
  wrapper.setAttribute("aria-hidden", "true");
  if (direction) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 10 5");
    svg.setAttribute("width", "8");
    svg.setAttribute("height", "5");
    svg.classList.add(direction === "asc" ? "query-oquery-inline-sort-up" : "query-oquery-inline-sort-down");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", direction === "asc" ? "M5 0 L9.5 5 H0.5 Z" : "M0.5 0 H9.5 L5 5 Z");
    path.setAttribute("fill", "currentColor");
    svg.append(path);
    wrapper.append(svg);
  }
  if (rank !== null) wrapper.append(el("sup", "query-oquery-inline-sort-rank", String(rank)));
  return wrapper;
}


export type ButtonSpec = {
  className: string;
  label: string;
  text?: string;
  iconName?: IconName;
  iconSize?: number;
  title?: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick?: (event: MouseEvent) => void;
};

export function button(spec: ButtonSpec): HTMLButtonElement {
  const element = el("button", spec.className);
  element.type = "button";
  if (spec.iconName) element.append(icon(spec.iconName, spec.iconSize));
  if (spec.text !== undefined) element.append(el("span", "query-oquery-inline-button-text", spec.text));
  element.title = spec.title ?? spec.label;
  element.setAttribute("aria-label", spec.label);
  if (spec.pressed !== undefined) element.setAttribute("aria-pressed", String(spec.pressed));
  element.disabled = spec.disabled ?? false;
  if (spec.onClick) element.addEventListener("click", spec.onClick);
  return element;
}
