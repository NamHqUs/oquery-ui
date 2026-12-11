// Width reserved for the "..." button, which lists the tabs that do not fit.
export const TAB_OVERFLOW_BUTTON_WIDTH = 32;

// Returns the IDs of the tabs that stay in the strip. All tabs stay when they fit. Otherwise the "..." button takes room,
// and the active tab is always kept: it replaces the last tabs that fit so it is never hidden.
export function tabsThatFit(ids: string[], widthOf: (id: string) => number, available: number, activeId: string): Set<string> {
  const total = ids.reduce((sum, id) => sum + widthOf(id), 0);
  if (total <= available) return new Set(ids);

  const budget = available - TAB_OVERFLOW_BUTTON_WIDTH;
  const visible: string[] = [];
  let used = 0;
  for (const id of ids) {
    const width = widthOf(id);
    if (used + width > budget) break;
    visible.push(id);
    used += width;
  }

  if (!visible.includes(activeId) && ids.includes(activeId)) {
    used += widthOf(activeId);
    while (visible.length > 0 && used > budget) used -= widthOf(visible.pop() ?? "");
    visible.push(activeId);
  }
  return new Set(visible);
}
