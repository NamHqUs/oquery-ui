import type { ChatModelAdapter, ThreadMessage } from "@assistant-ui/react";
import { apiUrls } from "../../../const/api-urls";
import { getTablePreview } from "../../../services/db-schema-service";
import type { MetadataEntity } from "../../domains/domain-model";

export type AssistantMode = "oquery" | "sql";

export type AssistantSession = {
  mode: AssistantMode;
  entities: MetadataEntity[];
  editorText: string;
  applyStatement: (statement: string) => void;
};

// Limits mirror the request validation in src/OQuery.UI.AI/app/main.py.
const MAX_SCHEMA_ENTITIES = 150;
const MAX_FIELDS = 40;
const MAX_SAMPLE_TABLES = 3;
const SAMPLE_ROW_LIMIT = 5;
const MAX_HISTORY_TURNS = 10;
const MAX_TEXT_CHARS = 8000;

const FENCED_BLOCK = /```([\w-]*)[ \t]*\n([\s\S]*?)```/g;

// Prefers the block labelled for the current mode. An unlabelled block is used only when no labelled block matches.
export function extractStatement(reply: string, mode: AssistantMode): string | null {
  let unlabelled: string | null = null;
  for (const match of reply.matchAll(FENCED_BLOCK)) {
    const label = match[1].toLowerCase();
    const code = match[2].trim();
    if (!code) continue;
    if (label === mode) return code;
    if (label === "") unlabelled ??= code;
  }
  return unlabelled;
}

function textOf(message: ThreadMessage): string {
  return message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

function schemaPayload(entities: MetadataEntity[], mode: AssistantMode) {
  return entities.slice(0, MAX_SCHEMA_ENTITIES).map((entity) => ({
    name: entity.name,
    schema: entity.schema ?? null,
    dbTable: entity.dbTable ?? null,
    // SQL statements use physical column names; OQuery uses the entity field names.
    fields: entity.fields.map((field) => (mode === "sql" ? field.dbColumn || field.name : field.name)).slice(0, MAX_FIELDS),
  }));
}

// Sample rows are sent only for tables the user names in the message, so the prompt stays small.
async function sampleRowsFor(message: string, entities: MetadataEntity[]) {
  const lower = message.toLowerCase();
  const mentioned = entities
    .filter((entity) => [entity.name, entity.dbTable].some((name) => name && lower.includes(name.toLowerCase())))
    .slice(0, MAX_SAMPLE_TABLES);

  const previews = await Promise.all(
    mentioned.map(async (entity) => {
      const table = entity.dbTable || entity.name;
      try {
        const preview = await getTablePreview(table, entity.schema ?? "", SAMPLE_ROW_LIMIT);
        return { table, schema: entity.schema ?? null, columns: preview.columns, rows: preview.rows.slice(0, SAMPLE_ROW_LIMIT) };
      } catch {
        // A failed sample fetch should not block the question; the model simply gets no rows for that table.
        return null;
      }
    }),
  );
  return previews.filter((preview) => preview !== null);
}

// Streams the assistant reply from the LangGraph service. When the stream ends, the first matching statement is applied to the editor.
export function createLangGraphChatAdapter(getSession: () => AssistantSession): ChatModelAdapter {
  return {
    async *run({ messages, abortSignal }) {
      const session = getSession();
      const message = textOf(messages[messages.length - 1]);
      const history = messages
        .slice(0, -1)
        .slice(-MAX_HISTORY_TURNS)
        .map((turn) => ({ role: turn.role === "assistant" ? "assistant" : "user", content: textOf(turn).slice(0, MAX_TEXT_CHARS) }));

      const response = await fetch(apiUrls.aiAssistant.chat, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          mode: session.mode,
          history,
          editorText: session.editorText.slice(0, MAX_TEXT_CHARS),
          schema: schemaPayload(session.entities, session.mode),
          sampleRows: await sampleRowsFor(message, session.entities),
        }),
        signal: abortSignal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`AI assistant request failed (${response.status}).`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        yield { content: [{ type: "text", text }] };
      }
      text += decoder.decode();
      yield { content: [{ type: "text", text }] };

      const statement = extractStatement(text, session.mode);
      if (statement) session.applyStatement(statement);
    },
  };
}
