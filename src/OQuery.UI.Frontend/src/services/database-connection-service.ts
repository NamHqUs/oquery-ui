import { apiUrls } from "../const/api-urls";
import type { DatabaseConnectRequest } from "../components/data-sources/database-slice";
import { requestJson } from "./api-client";
import * as dbSchemaService from "./db-schema-service";

export type DatabaseConnectionOptions = {
  providers: string[];
};

export type DatabaseConnectionResult = {
  provider: string;
};

export async function getConnectionOptions(): Promise<DatabaseConnectionOptions> {
  const payload = await requestJson(apiUrls.database.connections);
  if (!payload || !Array.isArray(payload.providers)
    || payload.providers.some((provider: unknown) => typeof provider !== "string")) {
    throw new Error("Database connection API returned invalid provider data.");
  }
  return payload;
}

// A configured connection. Its secret stays on the server; the provider is null when the name does not match a DBMS.
export type ConnectionProfile = { name: string; provider: string | null; database: string };

function isConnectionProfile(item: unknown): item is { name: string; provider?: string | null; database: string } {
  if (typeof item !== "object" || item === null) return false;
  const { name, provider, database } = item as Record<string, unknown>;
  // The API omits a null provider from its JSON, so a missing provider is the same as null.
  return typeof name === "string" && typeof database === "string" && (provider === undefined || provider === null || typeof provider === "string");
}

export async function getConnectionProfiles(): Promise<ConnectionProfile[]> {
  const payload = await requestJson(apiUrls.database.connectionProfiles);
  if (!Array.isArray(payload) || !payload.every(isConnectionProfile)) {
    throw new Error("Database connection profiles API returned invalid data.");
  }
  return payload.map((profile) => ({ name: profile.name, provider: profile.provider ?? null, database: profile.database }));
}

export async function getProvider(): Promise<string | null> {
  const payload = await requestJson(apiUrls.database.provider);
  if (payload !== null && typeof payload !== "string") {
    throw new Error("Database provider API returned an invalid provider.");
  }
  return payload;
}

export async function connect(request: DatabaseConnectRequest): Promise<DatabaseConnectionResult> {
  const payload = await requestJson(apiUrls.database.connection, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!payload || typeof payload.provider !== "string") {
    throw new Error("Database connection API returned an invalid connection result.");
  }
  dbSchemaService.invalidateSchema();
  return payload;
}

export async function disconnect(): Promise<void> {
  await requestJson(apiUrls.database.disconnect, { method: "POST" });
  dbSchemaService.invalidateSchema();
}
