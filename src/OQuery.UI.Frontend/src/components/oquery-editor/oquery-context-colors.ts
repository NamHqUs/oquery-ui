export type OQueryContextKey = {
  start: number;
  end: number;
  kind: "context" | "table";
};

// Keys that structure an OQuery document. They are never context names, even when followed by a colon.
const structuralKeys = new Set([
  "entity", "contexts", "relations", "refcontext", "projection", "projections", "filter", "where", "select",
  "sort", "sorts", "orderby", "take", "skip", "joins", "join", "update", "delete", "insert", "distinct",
]);

// When knownEntityNames is given, only entity names that exist in the current domain are marked as table keys.
export function getOQueryContextKeys(text: string, knownEntityNames?: ReadonlySet<string>): OQueryContextKey[] {
  const lines = maskOQueryComments(text).split("\n");
  const lineStarts: number[] = [];
  for (let offset = 0, index = 0; index < lines.length; index++) {
    lineStarts.push(offset);
    offset += lines[index]!.length + 1;
  }
  const keys: OQueryContextKey[] = [];
  const contextNames = new Set<string>();
  const push = (lineIndex: number, start: number, end: number, kind: OQueryContextKey["kind"]) => {
    keys.push({ start: lineStarts[lineIndex]! + start, end: lineStarts[lineIndex]! + end, kind });
  };
  const isStructural = (name: string) => structuralKeys.has(name.toLowerCase());
  const isKnownEntity = (name: string) => !knownEntityNames || knownEntityNames.has(name);
  const indentOf = (line: string) => line.length - line.trimStart().length;

  lines.forEach((line, index) => {
    // A top-level "Entity:" header marks an entity source; "X is Y:" declares context X over entity Y.
    const header = /^([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(line);
    if (header && !isStructural(header[1]!) && isKnownEntity(header[1]!))
      push(index, 0, header[1]!.length, "table");

    const declaration = /^([A-Za-z_][A-Za-z0-9_]*)\s+is\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/i.exec(line);
    if (declaration) {
      contextNames.add(declaration[1]!);
      push(index, 0, declaration[1]!.length, "context");
      if (isKnownEntity(declaration[2]!)) {
        const tableStart = declaration[0].indexOf(declaration[2]!, declaration[1]!.length);
        push(index, tableStart, tableStart + declaration[2]!.length, "table");
      }
    }
  });

  // Context definitions are the keys directly under a Contexts block, in block or flow style.
  const keyPattern = /("[^"\n]+"|[A-Za-z_][A-Za-z0-9_]*)\s*:/;
  const addDefinition = (lineIndex: number, start: number, end: number, name: string) => {
    if (isStructural(name)) return;
    contextNames.add(unquote(name));
    push(lineIndex, start, end, "context");
  };
  lines.forEach((line, index) => {
    const contextsHeader = /^Contexts\s*:(.*)$/i.exec(line);
    if (!contextsHeader) return;
    const rest = contextsHeader[1]!;
    const restStart = line.length - rest.length;
    if (rest.trimStart().startsWith("{")) {
      for (const match of rest.matchAll(/[{,]\s*("[^"\n]+"|[A-Za-z_][A-Za-z0-9_]*)\s*:/g)) {
        const nameStart = restStart + match.index! + match[0].indexOf(match[1]!);
        addDefinition(index, nameStart, nameStart + match[1]!.length, match[1]!);
      }
      return;
    }

    let childIndent = -1;
    for (let next = index + 1; next < lines.length; next++) {
      const candidate = lines[next]!;
      if (!candidate.trim()) continue;
      const indent = indentOf(candidate);
      if (indent === 0) break;
      if (childIndent < 0) childIndent = indent;
      if (indent !== childIndent) continue;
      const key = keyPattern.exec(candidate.trimStart());
      if (key) addDefinition(next, indent, indent + key[1]!.length, key[1]!);
    }
  });

  // RefContext values and projection prefixes count only when they name a defined context.
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/RefContext\s*:\s*("[^"\n]+"|[A-Za-z_][A-Za-z0-9_]*)/gi)) {
      const value = match[1]!;
      if (value.toLowerCase() === "null" || !contextNames.has(unquote(value))) continue;
      const valueStart = match.index! + match[0].length - value.length;
      push(index, valueStart, valueStart + value.length, "context");
    }
    for (const name of contextNames) {
      const pattern = new RegExp(String.raw`(^|[\s,\[{(\-])(${escapeRegExp(name)})\.(?=[A-Za-z_])`, "g");
      for (const match of line.matchAll(pattern)) {
        const nameStart = match.index! + match[1]!.length;
        push(index, nameStart, nameStart + name.length, "context");
      }
    }
  });

  const unique = new Map<string, OQueryContextKey>();
  for (const key of keys) unique.set(`${key.start}:${key.end}`, key);
  return [...unique.values()].sort((left, right) => left.start - right.start);
}

function unquote(name: string): string {
  return name.length >= 2 && name.startsWith("\"") && name.endsWith("\"") ? name.slice(1, -1) : name;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function maskOQueryComments(text: string): string {
  let quote: "'" | "\"" | null = null;
  return text.split("\n").map(line => {
    quote = null;
    for (let index = 0; index < line.length; index++) {
      const character = line[index];
      if (quote) {
        if (character === quote && line[index - 1] !== "\\") quote = null;
      } else if (character === "'" || character === "\"") {
        quote = character;
      } else if (character === "#") {
        return `${line.slice(0, index)}${" ".repeat(line.length - index)}`;
      }
    }
    return line;
  }).join("\n");
}
