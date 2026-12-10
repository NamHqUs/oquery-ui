export type SqlStatementSpan = { text: string; start: number; end: number };

/** Splits SQL text on top-level semicolons. Semicolons inside string literals, bracketed or quoted identifiers, and comments do not split. */
export function splitSqlStatements(text: string): SqlStatementSpan[] {
  const spans: SqlStatementSpan[] = [];
  let start = 0;
  let index = 0;
  const pushSpan = (end: number) => {
    const body = text.slice(start, end);
    if (body.trim() !== "") spans.push({ text: body, start, end });
  };
  while (index < text.length) {
    const char = text[index];
    if (char === "-" && text[index + 1] === "-") {
      const newline = text.indexOf("\n", index);
      index = newline === -1 ? text.length : newline;
    } else if (char === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close === -1 ? text.length : close + 2;
    } else if (char === "'" || char === "\"" || char === "[") {
      index = skipQuoted(text, index, char === "[" ? "]" : char);
    } else if (char === ";") {
      pushSpan(index + 1);
      start = index + 1;
      index += 1;
    } else {
      index += 1;
    }
  }
  pushSpan(text.length);
  return spans;
}

// Returns the index after the closing delimiter. A doubled delimiter ('' or ]]) is an escaped character, not the end.
function skipQuoted(text: string, open: number, closer: string): number {
  let index = open + 1;
  while (index < text.length) {
    if (text[index] === closer) {
      if (text[index + 1] !== closer) return index + 1;
      index += 2;
    } else {
      index += 1;
    }
  }
  return text.length;
}

function offsetOfLine(text: string, line: number): number {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const newline = text.indexOf("\n", offset);
    if (newline === -1) return text.length;
    offset = newline + 1;
  }
  return offset;
}

/** Returns the statement span that covers the caret line. Without one, it uses the nearest span before the line, then the first span. */
export function sqlStatementSpanAtLine(text: string, line: number): SqlStatementSpan | undefined {
  const spans = splitSqlStatements(text);
  if (spans.length === 0) return undefined;
  const lineStart = offsetOfLine(text, line);
  const newline = text.indexOf("\n", lineStart);
  const lineEnd = newline === -1 ? text.length : newline;
  const covering = spans.find((span) => span.start <= lineEnd && span.end >= lineStart);
  if (covering) return covering;
  const previous = [...spans].reverse().find((span) => span.end <= lineStart);
  return previous ?? spans[0];
}

/** Returns the trimmed statement that covers the caret line. See sqlStatementSpanAtLine for the fallback rules. */
export function sqlStatementAtLine(text: string, line: number): string {
  return sqlStatementSpanAtLine(text, line)?.text.trim() ?? "";
}

