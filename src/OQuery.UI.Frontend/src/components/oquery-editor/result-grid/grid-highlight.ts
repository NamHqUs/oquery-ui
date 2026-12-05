import { getOQueryContextKeys } from "../oquery-context-colors";
import { OQUERY_LANGUAGE_ID, OQUERY_TOKEN_RULES } from "../oquery-monaco-language";
import { monaco } from "../oquery-monaco-setup";
import type { InlineTextMode } from "./grid-types";

// Context-key kinds per character: 0 is none. They use the classes the editor's decorations use.
const TABLE_KEY = 1;
const CONTEXT_KEY = 2;
const KEY_CLASS: Record<number, string> = { [TABLE_KEY]: "query-oquery-table-key", [CONTEXT_KEY]: "query-oquery-context-key" };

// Colors a text view with the editor's own tokenizer and theme, so SQL and OQuery read as they do in the editor.
// SQL is colorized by Monaco. OQuery is tokenized and its context keys are overlaid the way the editor draws them.
export function highlightInto(pre: HTMLElement, text: string, mode: InlineTextMode): void {
  if (mode === "oquery") {
    renderOQueryInto(pre, text);
    return;
  }
  monaco.editor.colorize(text, "sql", { tabSize: 2 })
    .then((html) => {
      if (pre.textContent === text) pre.innerHTML = html;
    })
    .catch(() => undefined);
}

// Without the domain's entity names, every entity header counts as a table key. The generated text always names the statement's entity, so that matches the editor.
function renderOQueryInto(pre: HTMLElement, text: string): void {
  const source = text.replace(/\r\n?/g, "\n");
  const tokenLines = monaco.editor.tokenize(source, OQUERY_LANGUAGE_ID);
  const keyKinds = new Uint8Array(source.length);
  for (const key of getOQueryContextKeys(source)) keyKinds.fill(key.kind === "table" ? TABLE_KEY : CONTEXT_KEY, key.start, key.end);

  const fragment = document.createDocumentFragment();
  let lineStart = 0;
  source.split("\n").forEach((line, lineIndex) => {
    if (lineIndex > 0) fragment.append("\n");
    const tokens = tokenLines[lineIndex] ?? [];
    tokens.forEach((token, tokenIndex) => {
      const end = lineStart + (tokens[tokenIndex + 1]?.offset ?? line.length);
      appendRuns(fragment, source, lineStart + token.offset, end, token.type, keyKinds);
    });
    lineStart += line.length + 1;
  });
  pre.replaceChildren(fragment);
}

// Splits one token at context-key boundaries. A key's color replaces the token's color, as the editor's decorations do.
function appendRuns(parent: Node, source: string, start: number, end: number, tokenType: string, keyKinds: Uint8Array): void {
  const rule = OQUERY_TOKEN_RULES.find((candidate) => candidate.token === tokenType.split(".")[0]);
  let runStart = start;
  for (let index = start + 1; index <= end; index++) {
    if (index < end && keyKinds[index] === keyKinds[runStart]) continue;
    const kind = keyKinds[runStart]!;
    const value = source.slice(runStart, index);
    if (kind === 0 && !rule) {
      parent.append(value);
    } else {
      const span = document.createElement("span");
      span.textContent = value;
      if (kind) span.className = KEY_CLASS[kind]!;
      else if (rule) {
        span.style.color = `#${rule.foreground}`;
        if (rule.fontStyle) span.style.fontStyle = rule.fontStyle;
      }
      parent.append(span);
    }
    runStart = index;
  }
}
