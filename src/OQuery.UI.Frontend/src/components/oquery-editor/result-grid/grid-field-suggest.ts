import { el } from "./grid-dom";

const MAX_SUGGESTIONS = 8;

// The identifier that ends at the caret, and where it starts. An empty prefix means the caret follows a non-identifier character.
export function identifierBeforeCaret(text: string, caret: number): { start: number; prefix: string } {
  const match = /[A-Za-z_][A-Za-z0-9_]*$/.exec(text.slice(0, caret));
  return match ? { start: caret - match[0].length, prefix: match[0] } : { start: caret, prefix: "" };
}

// Field names that start with the typed prefix, ignoring case. A name that already equals the prefix is left out, so Enter still breaks the line.
export function fieldSuggestions(names: string[], prefix: string): string[] {
  const lower = prefix.toLowerCase();
  return names
    .filter((name) => name !== prefix && name.toLowerCase().startsWith(lower))
    .slice(0, MAX_SUGGESTIONS);
}

// Suggests field names under an expression or condition input. The list opens while an identifier is typed, or on demand,
// Ctrl+Space opens it on demand. The list is fixed to the viewport so the popover's scroll area never clips it.
export function attachFieldSuggestions(input: HTMLTextAreaElement, fieldNames: () => string[]): void {
  const list = el("ul", "query-oquery-inline-field-suggest");
  list.setAttribute("role", "listbox");
  let items: string[] = [];
  let active = 0;
  let replaceStart = 0;

  const isOpen = () => list.isConnected;

  const hide = () => {
    list.remove();
  };

  const place = () => {
    const rect = input.getBoundingClientRect();
    const gap = 2;
    const below = window.innerHeight - rect.bottom - gap >= list.offsetHeight;
    list.style.left = `${rect.left}px`;
    list.style.width = `${rect.width}px`;
    list.style.top = `${below ? rect.bottom + gap : Math.max(8, rect.top - gap - list.offsetHeight)}px`;
  };

  const highlight = () => {
    [...list.children].forEach((child, index) => {
      child.setAttribute("aria-selected", String(index === active));
    });
  };

  const accept = (name: string) => {
    const caret = input.selectionEnd;
    input.setRangeText(name, replaceStart, caret, "end");
    hide();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const show = () => {
    const { start, prefix } = identifierBeforeCaret(input.value, input.selectionEnd);
    replaceStart = start;
    items = fieldSuggestions(fieldNames(), prefix);
    if (items.length === 0) {
      hide();
      return;
    }
    active = 0;
    list.replaceChildren(...items.map((name) => {
      const item = el("li", "query-oquery-inline-field-suggest-item", name);
      item.setAttribute("role", "option");
      // mousedown keeps focus in the input, so the textarea does not blur before the click lands.
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        accept(name);
      });
      return item;
    }));
    highlight();
    if (!isOpen()) input.after(list);
    place();
  };

  // Typing opens the list only while an identifier ends at the caret; a click or a selection closes it.
  const refresh = () => {
    const { prefix } = identifierBeforeCaret(input.value, input.selectionEnd);
    if (prefix && input.selectionStart === input.selectionEnd) show();
    else hide();
  };

  input.addEventListener("input", refresh);
  input.addEventListener("click", refresh);
  input.addEventListener("blur", hide);

  input.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.code === "Space") {
      event.preventDefault();
      show();
      return;
    }
    if (!isOpen()) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      active = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      highlight();
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      accept(items[active]!);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      hide();
    }
  });
}
