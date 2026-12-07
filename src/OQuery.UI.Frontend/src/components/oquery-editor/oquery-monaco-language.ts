export const OQUERY_LANGUAGE_ID = "oquery";

export type OQueryTokenRule = { token: string; foreground: string; fontStyle?: string };

// Token colors of the OQuery editor theme. The result-grid text view reads the same rules, so its colors match the editor.
export const OQUERY_TOKEN_RULES: OQueryTokenRule[] = [
  { token: "comment", foreground: "687080", fontStyle: "italic" },
  { token: "string", foreground: "fde68a" },
  { token: "number", foreground: "f9a8d4" },
  { token: "keyword", foreground: "c4b5fd" },
  { token: "function", foreground: "86efac" },
  { token: "operator", foreground: "94a3b8" },
];

export const OQUERY_KEYWORDS = [
  "select", "where", "orderby", "skip", "take", "join", "left", "inner", "right", "full", "on", "update", "delete",
      "insert", "cascade", "confirm", "distinct",
  "asc", "desc", "and", "or", "is", "in", "between", "not", "like",
  "null", "true", "false",
];

export const OQUERY_LANGUAGE_CONFIGURATION = {
  comments: { lineComment: "#" },
  brackets: [["(", ")"], ["[", "]"], ["{", "}"]] as [string, string][],
  autoClosingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: "\"", close: "\"", notIn: ["string"] },
    { open: "'", close: "'", notIn: ["string"] },
  ],
  surroundingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: "\"", close: "\"" },
    { open: "'", close: "'" },
  ],
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Longest names first so that a shorter function name never shadows a longer one.
export function getOqueryMonarchLanguage(functionNames: string[]) {
  const names = [...new Set(functionNames)]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp);
  const functionRule: [RegExp, string][] = names.length
    ? [[new RegExp(`\\b(${names.join("|")})(?=\\s*\\()`, "i"), "function"]]
    : [];
  return {
    ignoreCase: true,
    keywords: OQUERY_KEYWORDS,
    tokenizer: {
      root: [
        [/#.*$/, "comment"],
        [/"(?:[^"\\]|\\.)*"?/, "string"],
        [/'(?:[^'\\]|\\.)*'?/, "string"],
        // A constant value such as <Order by> is plain text until its closing '>'.
        [/<(?![=>])(?=[^>\n]*>)/, { token: "", next: "@constant" }],
        [/\b\d+(?:\.\d+)?\b/, "number"],
        // "Order By" is the same clause keyword as "OrderBy".
        [/\border\s+by\b/i, "keyword"],
        ...functionRule,
        [/[A-Za-z_]\w*/, { cases: { "@keywords": "keyword", "@default": "identifier" } }],
        [/[()[\]{}]/, "@brackets"],
        [/[<>=!]+|[+\-*/%&|]/, "operator"],
      ],
      constant: [
        [/[^>\n]+/, ""],
        [/>/, { token: "", next: "@pop" }],
      ],
    },
  };
}
