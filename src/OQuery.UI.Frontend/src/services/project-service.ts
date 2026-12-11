import { apiUrls } from "../const/api-urls";
import {
  metadataEntityFromDto,
  type DomainEntityDto,
  type DomainRelation,
  type MetadataEntity,
} from "../components/domains/domain-model";
import { setQueryMetadata } from "../components/domains/domain-slice";
import { projectConnectionActivated } from "../components/data-sources/database-slice";
import type { WorkspaceMode } from "../components/main-layout/workspace-mode";
import { store } from "../store/store";
import { requestJson } from "./api-client";

// A project owns any number of domains. Each domain holds its own entities and relations, mapped to database tables,
// so every domain lookup needs both the project ID and the domain ID.
export type ProjectSummary = {
  id: string;
  name: string;
  description: string;
  dbConnectionProfile: string;
  /** Present for projects created from a database. The connection string is never returned. */
  connection?: { provider: string } | null;
  /** Newest change to any file in the project folder, as an ISO timestamp. */
  lastUpdatedAt?: string | null;
};

export type DomainConfig = {
  id: string;
  name: string;
  description: string;
  // "oquery" or "sql"; a missing value is an oQuery domain.
  mode?: string;
  entities: DomainEntityDto[];
  relations: DomainRelation[];
};

export type ProjectDetails = ProjectSummary & {
  dbProvider?: string;
  domains: DomainConfig[];
};

export type DomainName = {
  id: string;
  name: string;
  description: string;
};

// The domain as queries and the diagram see it: its own entities and relations.
export type DomainDetails = DomainName & {
  projectId: string;
  entities: MetadataEntity[];
  relations: DomainRelation[];
};

const domainDetailsCache = new Map<string, DomainDetails>();
const domainDetailsRequests = new Map<string, Promise<DomainDetails>>();

function cacheKey(projectId: string, domainId: string, mode: WorkspaceMode) {
  return `${projectId.trim()}\u0000${domainId.trim()}\u0000${mode}`;
}

function publishDomainMetadata(details: DomainDetails) {
  store.dispatch(setQueryMetadata({ entities: details.entities, relations: details.relations }));
}

function toDomainDetails(projectId: string, domainId: string, config: DomainConfig): DomainDetails {
  return {
    id: domainId,
    name: config.name,
    description: config.description,
    projectId,
    entities: config.entities.map(metadataEntityFromDto),
    relations: config.relations,
  };
}

function jsonRequest(method: "POST" | "PUT", body: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

// Fired after a project is edited or deleted, so the main layout's project selector reloads its list.
export const PROJECTS_CHANGED_EVENT = "oquery:projects-changed";

function notifyProjectsChanged() {
  window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
}

export async function listProjects(): Promise<ProjectSummary[]> {
  return requestJson<ProjectSummary[]>(apiUrls.metadata.projects);
}

function publishProjectConnection(project: ProjectDetails): ProjectDetails {
  if (project.dbProvider) store.dispatch(projectConnectionActivated(project.dbProvider));
  return project;
}

export async function getProject(projectId: string): Promise<ProjectDetails> {
  const project = await requestJson<ProjectDetails>(apiUrls.metadata.projectById(projectId.trim()));
  return publishProjectConnection(project);
}

// The server ignores the incoming ID on create, but its request DTO still requires the field to be present.
export async function createProject(body: object): Promise<ProjectDetails> {
  return requestJson<ProjectDetails>(apiUrls.metadata.projects, jsonRequest("POST", { id: "", ...body }));
}

export async function updateProject(projectId: string, body: object): Promise<ProjectDetails> {
  const updated = await requestJson<ProjectDetails>(apiUrls.metadata.projectById(projectId.trim()), jsonRequest("PUT", body));
  publishProjectConnection(updated);
  notifyProjectsChanged();
  return updated;
}

export async function deleteProject(projectId: string): Promise<void> {
  await requestJson(apiUrls.metadata.projectById(projectId.trim()), { method: "DELETE" });
  invalidateDomain(projectId);
  notifyProjectsChanged();
}

export type DatabaseProjectRequest = {
  name: string;
  description: string;
  provider: string;
  // Empty when connectionProfile is set; the server then reads the configured connection string.
  connectionString: string;
  connectionProfile?: string;
};

function connectionValue(connectionString: string, keys: string[]) {
  for (const part of connectionString.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim().toLowerCase();
    if (keys.includes(key)) return part.slice(separator + 1).trim();
  }
  return "";
}

/** Builds the default project label without retaining or exposing the connection string. */
export function projectNameFromConnection(provider: string, connectionString: string) {
  const normalizedProvider = provider.trim() || "Database";
  let database = connectionValue(connectionString, ["database", "initial catalog", "dbname", "filename", "data source"]);
  if (!database && /^(postgres|postgresql|mysql|mariadb|cockroach)/i.test(connectionString.trim())) {
    database = connectionString.trim().split("/").pop()?.split("?")[0] ?? "";
  }
  database = database.replace(/^.*[\\/]/, "").trim();
  return `${normalizedProvider}-${database || "Database"}`;
}

// Opens the connection without saving anything. Failures reject with the database's error details.
export async function testDatabaseConnection(provider: string, connectionString: string): Promise<void> {
  await requestJson(apiUrls.database.testConnection, jsonRequest("POST", { provider, connectionString }));
}

// The server creates the project, its encrypted connection and the Main domain, or nothing at all.
export async function createProjectFromDatabase(body: DatabaseProjectRequest): Promise<ProjectDetails> {
  const project = await requestJson<ProjectDetails>(apiUrls.metadata.createFromDatabase, jsonRequest("POST", body));
  return publishProjectConnection(project);
}

// A project folder read from disk: the JSON objects are sent as stored, and the server validates them.
export type ProjectImportBundle = {
  project: Record<string, unknown>;
  domains: Record<string, unknown>[];
  queries: Record<string, unknown>[];
  playgrounds: Record<string, unknown>[];
};

// The server keeps the project ID when it is free, otherwise it assigns a new one. The encrypted connection is kept as stored.
export function importProjectFromDisk(bundle: ProjectImportBundle): Promise<ProjectDetails> {
  return requestJson<ProjectDetails>(apiUrls.metadata.importProject, jsonRequest("POST", bundle));
}

// Copies the saved project on the server under a new name. The copy gets a new ID and keeps the source's connection.
export function copyProject(projectId: string, body: { name: string; description: string }): Promise<ProjectDetails> {
  return requestJson<ProjectDetails>(apiUrls.metadata.copyProject(projectId.trim()), jsonRequest("POST", body));
}

export async function listDomainNames(projectId: string): Promise<DomainName[]> {
  const domains = await requestJson<Array<{ id: string; name: string }>>(apiUrls.metadata.domainNames(projectId.trim()));
  return domains.map((domain) => ({ id: domain.id, name: domain.name, description: "" }));
}

export function getDomainConfig(projectId: string, domainId: string, mode: WorkspaceMode): Promise<DomainConfig> {
  return requestJson<DomainConfig>(apiUrls.metadata.domainById(projectId.trim(), domainId.trim(), mode));
}

export async function createDomain(projectId: string, body: object): Promise<DomainConfig> {
  const created = await requestJson<DomainConfig>(apiUrls.metadata.domains(projectId.trim()), jsonRequest("POST", body));
  invalidateDomain(projectId);
  return created;
}

// A domain ID can be used by both an oQuery and a SQL domain, so every by-ID call names the mode too.
export async function updateDomain(projectId: string, domainId: string, mode: WorkspaceMode, body: object): Promise<DomainConfig> {
  const saved = await requestJson<DomainConfig>(
    apiUrls.metadata.domainById(projectId.trim(), domainId.trim(), mode),
    jsonRequest("PUT", body),
  );
  invalidateDomain(projectId, domainId, mode);
  // Publish the saved relations too, so Redux metadata (Playground, Home) does not keep the previous ones.
  publishDomainMetadata(toDomainDetails(projectId.trim(), domainId.trim(), saved));
  return saved;
}

export async function deleteDomain(projectId: string, domainId: string, mode: WorkspaceMode): Promise<void> {
  await requestJson(apiUrls.metadata.domainById(projectId.trim(), domainId.trim(), mode), { method: "DELETE" });
  invalidateDomain(projectId, domainId, mode);
}

// Domain metadata is cached per project, domain and mode. Concurrent calls share one request.
export async function getDomain(projectId: string, domainId: string, mode: WorkspaceMode): Promise<DomainDetails> {
  const normalizedProjectId = projectId.trim();
  const normalizedDomainId = domainId.trim();
  if (!normalizedProjectId || !normalizedDomainId) throw new Error("A project ID and a domain ID are required.");
  const key = cacheKey(normalizedProjectId, normalizedDomainId, mode);
  const cached = domainDetailsCache.get(key);
  if (cached) {
    publishDomainMetadata(cached);
    return cached;
  }
  const pending = domainDetailsRequests.get(key);
  if (pending) return pending;

  const request = getDomainConfig(normalizedProjectId, normalizedDomainId, mode)
    .then((config) => {
      const details = toDomainDetails(normalizedProjectId, normalizedDomainId, config);
      domainDetailsCache.set(key, details);
      publishDomainMetadata(details);
      return details;
    })
    .finally(() => {
      domainDetailsRequests.delete(key);
    });
  domainDetailsRequests.set(key, request);
  return request;
}

// Without a domain ID, drops the whole project. Without a mode, drops the domain in both modes.
export function invalidateDomain(projectId: string, domainId?: string, mode?: WorkspaceMode) {
  const prefix = domainId === undefined
    ? `${projectId.trim()}\u0000`
    : mode === undefined
      ? `${projectId.trim()}\u0000${domainId.trim()}\u0000`
      : cacheKey(projectId, domainId, mode);
  for (const key of [...domainDetailsCache.keys()]) if (key.startsWith(prefix)) domainDetailsCache.delete(key);
}
