import { store } from "../../store/store";
import { parseOQuery } from "../../services/dynamic-query-service";
import { fetchQueryRequestPayload, saveQueryPayload } from "../../services/query-service";
import { createDomain, getDomainConfig, listDomainNames, updateDomain } from "../../services/project-service";
import { fetchQueryRequests } from "../saved-queries/saved-queries-slice";
import type { WorkspaceMode } from "../main-layout/workspace-mode";

export type ConflictChoice = "overwrite" | "skip";
// Asks the user what to do with an item whose ID or name already exists in the project.
export type ConfirmConflict = (kind: "domain" | "query", name: string) => Promise<ConflictChoice>;

export type ImportOutcome = {
  name: string;
  status: "imported" | "overwritten" | "skipped" | "failed";
  message?: string;
  // Set on domain outcomes that wrote a domain, so the caller can select it.
  domainId?: string;
  mode?: WorkspaceMode;
  // Set on query outcomes that wrote a query, so the caller can open it.
  queryId?: string;
};

function savedId(saved: unknown): string | undefined {
  const id = (saved as { id?: unknown } | null)?.id;
  return typeof id === "string" ? id : undefined;
}

type OpenedDomain = { id: string; name: string; mode: WorkspaceMode; body: Record<string, unknown> };

// Opens the browser file picker for several files at once. It must be called directly from a click handler.
export function pickFiles(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = accept;
    input.addEventListener("change", () => resolve(Array.from(input.files ?? [])));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

function fieldOf(body: Record<string, unknown>, name: string): unknown {
  const key = Object.keys(body).find((item) => item.toLowerCase() === name);
  return key === undefined ? undefined : body[key];
}

// Domain files use the stored layout (Id, Name, Mode, ...). Keys are matched without regard to case.
export function parseDomainFile(text: string, fileName: string): OpenedDomain {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The file is not a JSON object.");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => key.toLowerCase() === "fulldomain")) {
    throw new Error(`${fileName} uses the legacy format. Open the project once in this version, then load it again.`);
  }
  const id = fieldOf(body, "id");
  const name = fieldOf(body, "name");
  if (typeof id !== "string" || !id.trim()) throw new Error("The domain has no Id.");
  if (typeof name !== "string" || !name.trim()) throw new Error("The domain has no Name.");
  const mode: WorkspaceMode = fieldOf(body, "mode") === "sql" ? "sql" : "oquery";
  return { id: id.trim(), name: name.trim(), mode, body };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

// Adds each domain file to the project. An existing domain ID asks the user to overwrite or skip it.
export async function importDomainFiles(projectId: string, files: File[], confirmConflict: ConfirmConflict): Promise<ImportOutcome[]> {
  const existingIds = new Set((await listDomainNames(projectId)).map((domain) => domain.id));
  const outcomes: ImportOutcome[] = [];
  for (const file of files) {
    try {
      const domain = parseDomainFile(await file.text(), file.name);
      if (!existingIds.has(domain.id)) {
        await createDomain(projectId, domain.body);
        existingIds.add(domain.id);
        outcomes.push({ name: domain.name, status: "imported", domainId: domain.id, mode: domain.mode });
        continue;
      }
      if (await confirmConflict("domain", domain.name) === "skip") {
        outcomes.push({ name: domain.name, status: "skipped" });
        continue;
      }
      await updateDomain(projectId, domain.id, domain.mode, domain.body);
      outcomes.push({ name: domain.name, status: "overwritten", domainId: domain.id, mode: domain.mode });
    } catch (error) {
      outcomes.push({ name: file.name, status: "failed", message: errorMessage(error) });
    }
  }
  return outcomes;
}

type SavedQuerySummary = { id: string; name: string; isBuiltin: boolean };

// Adds each .oquery file as a saved query of the domain. The server parses the text again when it is saved.
export async function importQueryFiles(projectId: string, domainId: string, files: File[], confirmConflict: ConfirmConflict): Promise<ImportOutcome[]> {
  const payload = await fetchQueryRequestPayload(projectId, domainId);
  const saved = (Array.isArray(payload) ? payload : []) as SavedQuerySummary[];
  const outcomes: ImportOutcome[] = [];
  for (const file of files) {
    const name = file.name.replace(/\.oquery$/i, "");
    try {
      const text = await file.text();
      const statement = await parseOQuery(text) as { entity?: unknown };
      if (typeof statement.entity !== "string" || !statement.entity) throw new Error("The file is not a query.");
      const existing = saved.find((query) => query.name.toLowerCase() === name.toLowerCase());
      const body = { name, domainId, entity: statement.entity, rawText: text, projections: [], isBuiltin: false };
      if (!existing) {
        const saved = await saveQueryPayload(projectId, domainId, body);
        outcomes.push({ name, status: "imported", queryId: savedId(saved) });
        continue;
      }
      if (existing.isBuiltin) {
        outcomes.push({ name, status: "failed", message: "A built-in query already has this name." });
        continue;
      }
      if (await confirmConflict("query", name) === "skip") {
        outcomes.push({ name, status: "skipped" });
        continue;
      }
      await saveQueryPayload(projectId, domainId, { ...body, id: existing.id }, existing.id);
      outcomes.push({ name, status: "overwritten", queryId: existing.id });
    } catch (error) {
      outcomes.push({ name, status: "failed", message: errorMessage(error) });
    }
  }
  if (outcomes.some((outcome) => outcome.status === "imported" || outcome.status === "overwritten")) {
    void store.dispatch(fetchQueryRequests({ projectId, domainId }));
  }
  return outcomes;
}

// Saves the domain as a new domain with the given name. The server generates a new Id, so the source is not changed.
export async function saveDomainAs(projectId: string, sourceDomainId: string, mode: WorkspaceMode, name: string) {
  const config = await getDomainConfig(projectId, sourceDomainId, mode);
  return createDomain(projectId, { ...config, id: undefined, name });
}

// Saves OQuery text as a new saved query of the domain. Names are unique per project, so a taken name is rejected.
// Returns the new query's ID.
export async function saveQueryAs(projectId: string, domainId: string, name: string, text: string): Promise<string | undefined> {
  const statement = await parseOQuery(text) as { entity?: unknown };
  if (typeof statement.entity !== "string" || !statement.entity) throw new Error("The text is not a query.");
  const payload = await fetchQueryRequestPayload(projectId, domainId);
  const saved = (Array.isArray(payload) ? payload : []) as SavedQuerySummary[];
  if (saved.some((query) => query.name.toLowerCase() === name.toLowerCase())) throw new Error(`A query named "${name}" already exists.`);
  const created = await saveQueryPayload(projectId, domainId, { name, domainId, entity: statement.entity, rawText: text, projections: [], isBuiltin: false });
  void store.dispatch(fetchQueryRequests({ projectId, domainId }));
  return savedId(created);
}

// One line per file, so the user can see what was added, skipped, or rejected.
export function describeOutcomes(outcomes: ImportOutcome[]): string {
  const labels: Record<ImportOutcome["status"], string> = {
    imported: "Added",
    overwritten: "Overwritten",
    skipped: "Skipped",
    failed: "Failed",
  };
  return outcomes.map((outcome) => `${labels[outcome.status]}: ${outcome.name}${outcome.message ? ` (${outcome.message})` : ""}`).join("\n");
}
