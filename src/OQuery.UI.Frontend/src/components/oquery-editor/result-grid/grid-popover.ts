import { button, el, type IconName } from "./grid-dom";

// One menu surface per grid. Native popovers render in the top layer, above Monaco's clipped view zone.
// Dismissal is handled here (outside pointer, Escape, scrolling) so behavior is the same in every browser that supports popovers.
export class GridPopover {
  readonly node: HTMLElement;
  private trigger: HTMLElement | null = null;
  private cleanup: (() => void) | null = null;
  private layout: (() => void) | null = null;

  constructor() {
    this.node = el("div", "query-oquery-inline-popover");
    this.node.setAttribute("popover", "manual");
    this.node.setAttribute("role", "dialog");
    // The popover is in the grid's DOM subtree, so the grid's key isolation already applies; Escape is handled before it.
    this.node.addEventListener("toggle", (event) => {
      if ((event as ToggleEvent).newState === "closed") this.detach();
    });
  }

  get isOpen(): boolean {
    try {
      return this.node.matches(":popover-open");
    } catch {
      return this.trigger !== null;
    }
  }

  // `header: false` drops the title bar for dropdown-style menus; the title stays as the accessible name.
  // `headerAction` replaces the header's close icon, so a column menu can put its Remove action at the top right.
  // `alignRight` aligns the menu's right edge with the grid it belongs to, instead of the anchor's left edge.
  // `picker` sets the data-picker styling before positioning, so the menu is measured at its final width.
  // `focus: false` leaves focus where it is, for menus that open on hover. `menu` tags the menu so its opener can recognize it.
  // `side: "right"` opens beside the anchor, top-aligned with it, so the menu does not cover the checkboxes below.
  open(trigger: HTMLElement, title: string, content: HTMLElement[], anchor: HTMLElement = trigger, subtitle?: string, options: { header?: boolean; headerAction?: HTMLElement; alignRight?: boolean; picker?: string; focus?: boolean; menu?: string; side?: "right" } = {}): void {
    this.detach();
    if (options.picker) this.node.dataset.picker = options.picker;
    else delete this.node.dataset.picker;
    if (options.menu) this.node.dataset.menu = options.menu;
    else delete this.node.dataset.menu;
    const showHeader = options.header !== false;
    const children: HTMLElement[] = [];
    if (showHeader) {
      const heading = el("div", "query-oquery-inline-popover-head");
      const titles = el("div", "query-oquery-inline-popover-titles");
      titles.append(el("strong", undefined, title));
      if (subtitle) titles.append(el("span", "query-oquery-inline-popover-subtitle", subtitle));
      // The popover's close and menu buttons use the app's .button, with the ghost modifier for flat menu rows.
      const closeButton = options.headerAction ?? button({ className: "button ghost query-oquery-inline-popover-close", label: "Close menu", iconName: "close", iconSize: 12, onClick: () => this.close() });
      heading.append(titles, closeButton);
      children.push(heading);
    }
    this.node.classList.toggle("is-dropdown", !showHeader);
    this.node.replaceChildren(...children, ...content);
    this.node.setAttribute("aria-label", title);
    this.trigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    this.node.showPopover?.();
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const gap = 4;
      const edge = 8;
      if (options.side === "right") {
        // Falls back to the anchor's left side when the right has no room for the menu.
        this.node.style.maxHeight = `${Math.max(0, window.innerHeight - edge * 2)}px`;
        const width = this.node.offsetWidth;
        const left = rect.right + gap + width <= window.innerWidth - edge ? rect.right + gap : rect.left - gap - width;
        this.node.style.left = `${Math.max(edge, Math.min(left, window.innerWidth - width - edge))}px`;
        this.node.style.top = `${Math.max(edge, Math.min(rect.top, window.innerHeight - this.node.offsetHeight - edge))}px`;
        return;
      }
      // Opens below the anchor, keeping a gap from it and the viewport edge; the menu scrolls when there is too little room.
      const available = Math.max(0, window.innerHeight - rect.bottom - gap - edge);
      this.node.style.maxHeight = `${available}px`;
      const grid = this.node.parentElement?.getBoundingClientRect();
      const left = options.alignRight && grid ? grid.right - this.node.offsetWidth : rect.left;
      this.node.style.left = `${Math.max(8, Math.min(left, window.innerWidth - this.node.offsetWidth - 8))}px`;
      this.node.style.top = `${rect.bottom + gap}px`;
    };
    this.layout = position;
    position();
    const dismiss = (event: Event) => {
      // A rebuilt grid drops this popover's node; its listeners must not keep acting on the page.
      if (!this.node.isConnected) {
        this.detach();
        return;
      }
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        this.close();
        trigger.focus({ preventScroll: true });
        return;
      }
      const target = event.target as Node;
      if (!this.node.contains(target) && !trigger.contains(target)) this.close();
    };
    const reposition = (event: Event) => {
      if (!this.node.isConnected) {
        this.detach();
        return;
      }
      if (event.target instanceof Node && this.node.contains(event.target)) return;
      position();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    this.cleanup = () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
    if (options.focus !== false) this.node.querySelector<HTMLElement>("input, select, .query-oquery-inline-menu-item:not(:disabled)")?.focus({ preventScroll: true });
  }

  close(): void {
    if (this.isOpen) this.node.hidePopover?.();
    this.detach();
  }

  // Re-anchors the open menu after its content changed width, e.g. a resized panel.
  refresh(): void {
    this.layout?.();
  }

  private detach(): void {
    this.cleanup?.();
    this.cleanup = null;
    this.layout = null;
    this.trigger?.setAttribute("aria-expanded", "false");
    this.trigger = null;
  }
}

// A menu row. Clicking it closes the menu first, so a rebuild triggered by the action never leaves a stale popover open.
export function menuItem(popover: GridPopover, text: string, action: () => void, options: { disabled?: boolean; danger?: boolean; hint?: string; icon?: IconName } = {}): HTMLButtonElement {
  const item = button({
    className: `button ghost query-oquery-inline-menu-item${options.danger ? " is-danger" : ""}`,
    label: text,
    text,
    iconName: options.icon,
    disabled: options.disabled,
    onClick: () => {
      popover.close();
      action();
    },
  });
  if (options.hint) item.append(el("span", "query-oquery-inline-menu-hint", options.hint));
  return item;
}

// A menu row that opens a flyout of related items to its right, or to its left when there is no room. The flyout is fixed to the viewport,
// so the menu's own layout does not clip it. Hovering or focusing the row opens it; the items close the whole menu when run.
export function menuSubmenu(title: string, icon: IconName, items: HTMLElement[]): HTMLElement {
  const row = el("div", "query-oquery-inline-menu-submenu");
  const trigger = button({ className: "button ghost query-oquery-inline-menu-item has-submenu", label: title, text: title, iconName: icon });
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.append(el("span", "query-oquery-inline-menu-chevron", "›"));
  const flyout = el("div", "query-oquery-inline-menu-flyout");
  flyout.setAttribute("role", "menu");
  flyout.append(...items);
  const place = (): void => {
    const margin = 8;
    const rect = row.getBoundingClientRect();
    const width = flyout.offsetWidth;
    const flipped = rect.right + width > window.innerWidth - margin;
    const left = flipped ? rect.left - width : rect.right;
    flyout.classList.toggle("is-left", flipped);
    flyout.style.left = `${Math.max(margin, left)}px`;
    flyout.style.top = `${Math.max(margin, Math.min(rect.top, window.innerHeight - margin - flyout.offsetHeight))}px`;
  };
  const open = (): void => {
    row.classList.add("is-open");
    place();
  };
  row.addEventListener("pointerenter", open);
  row.addEventListener("pointerleave", () => row.classList.remove("is-open"));
  trigger.addEventListener("focus", open);
  trigger.addEventListener("click", open);
  row.addEventListener("focusout", (event) => {
    if (!row.contains(event.relatedTarget as Node | null)) row.classList.remove("is-open");
  });
  row.append(trigger, flyout);
  return row;
}

// Icon-only buttons in one row. Each keeps its name as aria-label and tooltip. `active` marks the state the column is already in.
export function menuIconRow(popover: GridPopover, actions: { label: string; icon: IconName; action: () => void; active?: boolean; danger?: boolean; disabled?: boolean }[]): HTMLElement {
  const row = el("div", "query-oquery-inline-menu-icons");
  for (const { label, icon, action, active, danger, disabled } of actions) {
    row.append(button({
      className: `button ghost query-oquery-inline-menu-icon${danger ? " is-danger" : ""}`,
      label,
      iconName: icon,
      iconSize: 14,
      pressed: active,
      disabled,
      onClick: () => {
        popover.close();
        action();
      },
    }));
  }
  return row;
}

export function menuSection(title: string, ...items: HTMLElement[]): HTMLElement {
  const section = el("div", "query-oquery-inline-menu-section");
  section.dataset.menuSection = title.toLowerCase();
  section.setAttribute("role", "group");
  section.setAttribute("aria-label", title);
  section.append(el("div", "query-oquery-inline-menu-section-title", title), ...items);
  return section;
}
