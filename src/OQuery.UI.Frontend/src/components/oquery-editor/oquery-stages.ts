// Splits an OQuery document into blocks and their Select stages. Completions, validation, and highlighting all use this one model.

export const identifier = String.raw`(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_]*)`;
export const headerPattern = new RegExp(String.raw`^\s*(?:(${identifier})\s+is\s+)?(${identifier})\s*:(.*)$`, "i");
const joinPattern = new RegExp(String.raw`^\s*(?:(?:inner|left|right|full)\s+)?join\s+(${identifier})(?:\s+(?!on\b)(${identifier}))?`, "i");
const clausePattern = /^\s*(where|orderby|order\s+by|skip|take|update|delete|insert)(?![A-Za-z0-9_])/i;
const onLinePattern = /^\s*on\b/i;
const selectLinePattern = /^\s*select(?:\s|$)/i;

export type OQueryStageKeyword = "join" | "where" | "orderby" | "skip" | "take" | "update" | "delete" | "insert";

export type OQueryStageClause = { keyword: OQueryStageKeyword; line: number };

export type OQueryStage = {
  index: number;
  // The header line for the first stage, otherwise the Select line that starts the stage.
  startLine: number;
  endLine: number;
  joins: Map<string, string>;
  aliases: string[];
  // The names the stage exposes. Null when it projects nothing or "*", so it passes the previous stage's outputs through.
  outputs: string[] | null;
  clauses: OQueryStageClause[];
};

export type OQueryBlockStages = {
  name: string;
  sourceName: string;
  declared: boolean;
  headerLine: number;
  endLine: number;
  stages: OQueryStage[];
};

export function unquote(name: string): string {
  return name.length >= 2 && name.startsWith("\"") && name.endsWith("\"") ? name.slice(1, -1) : name;
}

function isIncompleteExpression(text: string) {
  return /(?:[+\-*/%&|=<>!]|\b(?:and|or|as|not|like|in|is))\s*$/i.test(text);
}

// A join stays open until its condition is complete. A top-level comma closes it.
function isJoinOpen(trimmed: string, hasOn: boolean) {
  if (/,\s*$/.test(trimmed)) return false;
  return !hasOn || /(?:\b(?:and|or|on)|[=<>!+\-*/%&|(])\s*$/i.test(trimmed);
}

// Splits projection text on top-level commas and line breaks. Commas inside calls are not separators.
export function splitProjection(source: string): string[] {
  const items: string[] = [];
  let current = "";
  let depth = 0;
  for (const character of source) {
    if (character === "(" || character === "[") depth++;
    else if ((character === ")" || character === "]") && depth > 0) depth--;
    if (depth === 0 && (character === "," || (character === "\n" && !isIncompleteExpression(current)))) {
      items.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  items.push(current);
  return items.map((item) => item.trim()).filter(Boolean);
}

// Returns the column name an item exposes, and whether that name is an explicit alias.
export function projectionOutput(item: string): { name: string; explicitAlias: boolean } | null {
  const asAlias = new RegExp(String.raw`^(.*\S)\s+as\s+(${identifier})$`, "i").exec(item);
  if (asAlias) return { name: unquote(asAlias[2]!), explicitAlias: true };
  const spacedAlias = new RegExp(String.raw`^(.*\S)\s+(${identifier})$`).exec(item);
  if (spacedAlias && !isIncompleteExpression(spacedAlias[1]!) && !/[,(]\s*$/.test(spacedAlias[1]!)) {
    return { name: unquote(spacedAlias[2]!), explicitAlias: true };
  }
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(item) ? { name: item, explicitAlias: false } : null;
}

type StageDraft = {
  startLine: number;
  joins: Map<string, string>;
  clauses: OQueryStageClause[];
  projectionLines: string[];
  projectionEnded: boolean;
  openJoin: { hasOn: boolean } | null;
};

function newDraft(startLine: number, projectionText: string): StageDraft {
  return { startLine, joins: new Map(), clauses: [], projectionLines: [projectionText], projectionEnded: false, openJoin: null };
}

function finishStage(draft: StageDraft, index: number, endLine: number): OQueryStage {
  const items = splitProjection(draft.projectionLines.join("\n"));
  const aliases: string[] = [];
  const outputs: string[] = [];
  const passThrough = items.length === 0 || items.some((item) => item === "*" || item.endsWith(".*"));
  for (const item of items) {
    const output = projectionOutput(item);
    if (!output) continue;
    if (!outputs.includes(output.name)) outputs.push(output.name);
    if (output.explicitAlias && !aliases.includes(output.name)) aliases.push(output.name);
  }
  return {
    index,
    startLine: draft.startLine,
    endLine,
    joins: draft.joins,
    aliases,
    outputs: passThrough ? null : outputs,
    clauses: draft.clauses,
  };
}

// One linear pass. A Select line starts a new stage; the header starts the first one.
// The excluded line (the cursor line) adds no names or joins, but a Select line still starts its stage.
export function splitOqueryStages(lines: string[], excludedLine = -1): OQueryBlockStages[] {
  const blocks: OQueryBlockStages[] = [];
  let open: {
    name: string;
    sourceName: string;
    declared: boolean;
    headerLine: number;
    finished: OQueryStage[];
    draft: StageDraft;
  } | null = null;

  const closeBlock = (endLine: number) => {
    if (!open) return;
    blocks.push({
      name: open.name,
      sourceName: open.sourceName,
      declared: open.declared,
      headerLine: open.headerLine,
      endLine,
      stages: [...open.finished, finishStage(open.draft, open.finished.length, endLine)],
    });
    open = null;
  };

  lines.forEach((line, index) => {
    const excluded = index === excludedLine;
    const trimmed = line.trim();
    const header = headerPattern.exec(line);
    if (header) {
      if (excluded) return;
      closeBlock(index - 1);
      open = {
        name: unquote(header[1] ?? header[2]!),
        sourceName: unquote(header[2]!),
        declared: header[1] !== undefined,
        headerLine: index,
        finished: [],
        draft: newDraft(index, header[3]!),
      };
      return;
    }
    if (!open || !trimmed) return;

    if (selectLinePattern.test(line)) {
      open.finished.push(finishStage(open.draft, open.finished.length, index - 1));
      open.draft = newDraft(index, excluded ? "" : line.replace(/^\s*select\b/i, ""));
      return;
    }
    const draft = open.draft;

    if (excluded) {
      if (clausePattern.test(line) || joinPattern.test(line)) {
        draft.projectionEnded = true;
        draft.openJoin = null;
      }
      return;
    }

    const join = joinPattern.exec(line);
    if (join) {
      const alias = unquote(join[2] ?? join[1]!);
      draft.joins.set(alias, unquote(join[1]!));
      draft.clauses.push({ keyword: "join", line: index });
      const hasOn = onLinePattern.test(line.slice(join[0].length));
      draft.openJoin = isJoinOpen(trimmed, hasOn) ? { hasOn } : null;
      return;
    }
    const clause = clausePattern.exec(line);
    if (clause) {
      draft.openJoin = null;
      draft.projectionEnded = true;
      draft.clauses.push({ keyword: clause[1]!.toLowerCase().replace(/\s+/g, "") as OQueryStageKeyword, line: index });
      return;
    }
    if (draft.openJoin || onLinePattern.test(line)) {
      const hasOn = (draft.openJoin?.hasOn ?? false) || onLinePattern.test(line);
      draft.openJoin = isJoinOpen(trimmed, hasOn) ? { hasOn } : null;
      return;
    }
    if (!draft.projectionEnded) draft.projectionLines.push(line);
  });
  closeBlock(lines.length - 1);
  return blocks;
}

// The names a stage reads from its output. A pass-through stage reads the outputs of the stage before it.
// `rootFields` is what the first stage reads when it has no explicit outputs; null means the names are unknown.
export function stageOutputsAt(stages: OQueryStage[], index: number, rootFields: string[] | null): string[] | null {
  let outputs = rootFields;
  for (let stage = 0; stage <= index; stage++) {
    const explicit = stages[stage]!.outputs;
    if (explicit !== null) outputs = explicit;
  }
  return outputs;
}

// Blanks comments, quoted text and <constant> values, keeping every column where it was.
function maskLine(line: string): string {
  let masked = "";
  let quote: string | null = null;
  for (let index = 0; index < line.length; index++) {
    const character = line[index]!;
    if (quote) {
      masked += " ";
      if (character === quote && line[index - 1] !== "\\") quote = null;
      continue;
    }
    if (character === "#") return masked + " ".repeat(line.length - index);
    if (character === "'" || character === "\"") {
      quote = character;
      masked += " ";
      continue;
    }
    if (character === "<" && line[index + 1] !== "=" && line[index + 1] !== ">") {
      const close = line.indexOf(">", index);
      if (close > index && !line.slice(index, close).includes("\n")) {
        masked += " ".repeat(close - index + 1);
        index = close;
        continue;
      }
    }
    masked += character;
  }
  return masked;
}

// Ranges of identifiers in a later Select stage that name an output of the stage before it.
export function getOqueryStageReferenceKeys(text: string): { start: number; end: number }[] {
  const lines = text.split("\n");
  const lineStarts: number[] = [];
  for (let offset = 0, index = 0; index < lines.length; index++) {
    lineStarts.push(offset);
    offset += lines[index]!.length + 1;
  }
  const keys: { start: number; end: number }[] = [];
  for (const block of splitOqueryStages(lines)) {
    block.stages.forEach((stage, index) => {
      if (index === 0) return;
      const outputs = stageOutputsAt(block.stages, index - 1, null);
      if (!outputs?.length) return;
      const names = new Set(outputs.map((name) => name.toLowerCase()));
      for (let lineIndex = stage.startLine; lineIndex <= stage.endLine; lineIndex++) {
        const masked = maskLine(lines[lineIndex]!);
        for (const match of masked.matchAll(/(?<![.\w])[A-Za-z_]\w*(?![\w.(])/g)) {
          if (!names.has(match[0].toLowerCase())) continue;
          const start = lineStarts[lineIndex]! + match.index!;
          keys.push({ start, end: start + match[0].length });
        }
      }
    });
  }
  return keys;
}
