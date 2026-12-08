// The Detail Section under the root grid. One panel at a time (Explore Relations, Comparison, and later panels) renders
// through this shell: a top-edge drag handle, a head with the title, summary, view switcher, actions and close, and a body
// that the panel fills. The zone owns the drags; the layout reserves one slot for the open panel.
import { button, el } from "./grid-dom";
import { INLINE_COLUMN_HEAD_HEIGHT, INLINE_ROW_HEIGHT } from "./grid-layout";

export type DetailKind = "relations" | "compare" | "add";

export const DETAIL_DEFAULT_HEIGHT = 300;
export const DETAIL_MIN_HEIGHT = 160;
// The grid body keeps its column header and one row while the section's top edge is dragged up.
export const DETAIL_MIN_BODY_HEIGHT = INLINE_COLUMN_HEAD_HEIGHT + INLINE_ROW_HEIGHT;

// The section has no upper limit; the grid body's minimum height is what stops a drag of the top edge.
export function clampDetailHeight(height: number): number {
  return Math.round(Math.max(DETAIL_MIN_HEIGHT, height));
}

export type DetailSwitcherOption<T extends string> = { value: T; text: string; title: string };

export type DetailSectionOptions<T extends string> = {
  kind: DetailKind;
  title: string;
  summary: string;
  ariaLabel: string;
  height: number;
  // The segmented control at the left of the head. The active value is pressed; choosing another value calls onChange.
  switcher?: { label: string; options: DetailSwitcherOption<T>[]; active: T; onChange: (value: T) => void };
  // Action buttons shown at the right of the head, before the close button, which is always the last control.
  actions?: HTMLElement[];
  onResizeStart: (event: PointerEvent) => void;
  // Shows the close icon at the far right of the head when set.
  onClose?: () => void;
};

export type DetailSection = { node: HTMLElement; body: HTMLElement; height: number };

export function buildDetailSection<T extends string>(options: DetailSectionOptions<T>): DetailSection {
  const height = clampDetailHeight(options.height);
  const node = el("div", "query-oquery-inline-detail");
  node.dataset.kind = options.kind;
  node.setAttribute("role", "region");
  node.setAttribute("aria-label", options.ariaLabel);
  node.style.height = `${height}px`;

  const splitter = el("div", "query-oquery-inline-detail-splitter");
  splitter.setAttribute("role", "separator");
  splitter.setAttribute("aria-orientation", "horizontal");
  splitter.setAttribute("aria-label", `Resize ${options.title}`);
  splitter.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    options.onResizeStart(event);
  });

  const head = el("div", "query-oquery-inline-detail-head");
  // The switcher leads the head, as the mode toggle does in the master grid toolbar.
  if (options.switcher) {
    const { switcher } = options;
    const group = el("div", "query-oquery-inline-detail-switcher query-oquery-inline-modes");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", switcher.label);
    const toggles = switcher.options.map((option) => {
      const toggle = button({
        className: "query-oquery-inline-mode",
        label: option.title,
        text: option.text,
        title: option.title,
        pressed: option.value === switcher.active,
        onClick: () => {
          for (const other of toggles) other.setAttribute("aria-pressed", String(other === toggle));
          switcher.onChange(option.value);
        },
      });
      toggle.dataset.value = option.value;
      return toggle;
    });
    group.append(...toggles);
    head.append(group);
  }
  head.append(el("strong", "", options.title), el("span", "query-oquery-inline-detail-summary", options.summary));

  const tools = el("div", "query-oquery-inline-detail-tools");
  if (options.actions?.length) {
    const actions = el("div", "query-oquery-inline-detail-actions");
    actions.append(...options.actions);
    tools.append(actions);
  }
  if (options.onClose) {
    tools.append(button({
      className: "query-oquery-inline-tool query-oquery-inline-detail-close",
      label: `Close ${options.title}`,
      iconName: "close",
      iconSize: 13,
      onClick: options.onClose,
    }));
  }
  head.append(tools);

  const body = el("div", "query-oquery-inline-detail-body");
  node.append(splitter, head, body);
  return { node, body, height };
}
