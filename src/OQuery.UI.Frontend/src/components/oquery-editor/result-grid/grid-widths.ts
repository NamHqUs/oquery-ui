// Column widths are measured from header text and the widest value of the rows shown, using canvas metrics of the fonts the cells render with.

export const INLINE_MAX_COLUMN_CHARS = 48;
export const MIN_COLUMN_WIDTH = 28;
export const SELECT_COLUMN_WIDTH = 32;
// Header cells pad 8px per side and have a 1px border. The sort indicator is absolutely positioned, so it takes no width.
const HEADER_CHROME_PX = 18;
// Value cells pad 8px per side and have a 1px border.
const VALUE_CHROME_PX = 18;
const HEADER_FONT = "600 11px Manrope, system-ui, sans-serif";
const VALUE_FONT = '12px "Cascadia Mono", Consolas, ui-monospace, monospace';
// Used only when no canvas is available to measure text.
const FALLBACK_CH_PER_CHAR = 0.8;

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

// The label's natural width as a CSS length, capped at the maximum column width.
function textCssWidth(texts: readonly string[], font: string): string {
  let widest = 0;
  let widestLength = 0;
  for (const text of texts) {
    widestLength = Math.max(widestLength, text.length);
    const px = measureTextPx(text, font);
    if (px !== null) widest = Math.max(widest, px);
  }
  if (measureTextPx("", font) === null) return `min(${widestLength * FALLBACK_CH_PER_CHAR}ch, ${INLINE_MAX_COLUMN_CHARS}ch)`;
  return `min(${Math.ceil(widest)}px, ${INLINE_MAX_COLUMN_CHARS}ch)`;
}

export function headerCssWidth(label: string): string {
  return textCssWidth([label], HEADER_FONT);
}

// The widest displayed value of a column, as a CSS length.
export function valueCssWidth(values: readonly string[]): string {
  return textCssWidth(values, VALUE_FONT);
}

// The column is as wide as the wider of its header and its widest value, and never narrower than the minimum.
export function fittedColumnWidth(header: string, value: string): string {
  return `max(${header} + ${HEADER_CHROME_PX}px, ${value} + ${VALUE_CHROME_PX}px, ${MIN_COLUMN_WIDTH}px)`;
}
