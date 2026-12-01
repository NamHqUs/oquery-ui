// Column widths are measured from header text (canvas metrics of the UI font) and the widest value of the first page shown.

export const INLINE_MAX_COLUMN_CHARS = 48;
export const MIN_COLUMN_WIDTH = 56;
export const SELECT_COLUMN_WIDTH = 32;
// Header cells pad 8px per side, hold the 8px sort indicator with a 4px gap, reserve 18px for the column menu button,
// and have a 1px border; the rest absorbs sub-pixel rounding and font-loading differences.
const HEADER_CHROME_PX = 54;
// A lookup button (18px plus a 4px gap) is drawn after the label of a foreign-key header.
export const LOOKUP_BUTTON_CHROME_PX = 22;
// Value cells pad 8px per side and have a 1px border.
const VALUE_CHROME_PX = 18;
const HEADER_FONT = "600 11px Manrope, system-ui, sans-serif";
// Used only when no canvas is available to measure text.
const HEADER_FALLBACK_CH_PER_CHAR = 0.8;

let measureContext: CanvasRenderingContext2D | null | undefined;

function measureTextPx(text: string, font: string): number | null {
  if (measureContext === undefined) {
    try {
      measureContext = document.createElement("canvas").getContext("2d");
    } catch {
      measureContext = null;
    }
  }
  if (!measureContext) return null;
  measureContext.font = font;
  return measureContext.measureText(text).width;
}

// The header label's width as a CSS length, capped at the maximum column width.
export function headerCssWidth(label: string): string {
  const textPx = measureTextPx(label, HEADER_FONT);
  if (textPx === null) return `min(${label.length * HEADER_FALLBACK_CH_PER_CHAR}ch, ${INLINE_MAX_COLUMN_CHARS}ch)`;
  return `min(${Math.ceil(textPx)}px, ${INLINE_MAX_COLUMN_CHARS}ch)`;
}

// The column is as wide as the wider of its header (text, chrome, and an optional lookup button) and its widest value.
export function fittedColumnWidth(header: string, valueChars: number, headerExtraPx = 0): string {
  return `max(${header} + ${HEADER_CHROME_PX + headerExtraPx}px, ${valueChars}ch + ${VALUE_CHROME_PX}px, ${MIN_COLUMN_WIDTH}px)`;
}
