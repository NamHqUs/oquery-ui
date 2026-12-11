type OQueryRuntimeConfig = { apiBasePath?: string; apiToken?: string | null };

// The embedded host injects window.__OQUERY_CONFIG__; the Vite dev server falls back to VITE_BACKEND_API_URL.
const runtimeConfig = (window as Window & { __OQUERY_CONFIG__?: OQueryRuntimeConfig }).__OQUERY_CONFIG__;
const backendApiUrl = runtimeConfig?.apiBasePath ?? import.meta.env.VITE_BACKEND_API_URL ?? "";

// Set only by the desktop sidecar; sent as X-OQuery-Desktop-Token on API calls.
export const desktopApiToken = runtimeConfig?.apiToken || null;

// The AI assistant is a separate FastAPI service (src/OQuery.UI.AI) that talks to the LLM directly.
const aiAssistantApiUrl = import.meta.env.VITE_AI_ASSISTANT_URL || "http://127.0.0.1:8000";

export const apiUrls = {
  backend: backendApiUrl,
  dataSource: import.meta.env.VITE_DATA_SOURCE_URL || "",
  aiAssistant: {
    chat: `${aiAssistantApiUrl}/assistant/chat`,
  },
  database: {
    connections: `${backendApiUrl}/db/connections`,
    connectionProfiles: `${backendApiUrl}/db/connection-profiles`,
    provider: `${backendApiUrl}/db/connections/provider`,
    connection: `${backendApiUrl}/db/connection`,
    testConnection: `${backendApiUrl}/db/connection/test`,
    disconnect: `${backendApiUrl}/db/disconnect`,
    schema: `${backendApiUrl}/db/schema`,
    tableData: (tableName: string, schema?: string, limit?: number) => {
      const query = new URLSearchParams();
      if (schema) query.set("schema", schema);
      if (limit) query.set("limit", String(limit));
      const queryString = query.toString();
      return `${backendApiUrl}/db/data/${encodeURIComponent(tableName)}${queryString ? `?${queryString}` : ""}`;
    },
  },
  metadata: {
    projects: `${backendApiUrl}/metadata/projects`,
    createFromDatabase: `${backendApiUrl}/metadata/projects/from-database`,
    importProject: `${backendApiUrl}/metadata/projects/import`,
    projectById: (projectId: string) => `${backendApiUrl}/metadata/projects/${encodeURIComponent(projectId)}`,
    copyProject: (projectId: string) => `${backendApiUrl}/metadata/projects/${encodeURIComponent(projectId)}/copy`,
    domainNames: (projectId: string) => `${backendApiUrl}/metadata/projects/${encodeURIComponent(projectId)}/domains/names`,
    domains: (projectId: string) => `${backendApiUrl}/metadata/projects/${encodeURIComponent(projectId)}/domains`,
    domainById: (projectId: string, domainId: string, mode: string) =>
      `${backendApiUrl}/metadata/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domainId)}?mode=${encodeURIComponent(mode)}`,
    sqlFunctions: `${backendApiUrl}/metadata/sqlfunctions`,
    sqlFunctionByName: (functionName: string) =>
      `${backendApiUrl}/metadata/sqlfunctions/${encodeURIComponent(functionName)}`,
  },
  dynamicQuery: {
    execute: `${backendApiUrl}/dynamic-query/query`,
    csv: `${backendApiUrl}/dynamic-query/query/csv`,
    run: `${backendApiUrl}/dynamic-query/query/run`,
    sqlRun: `${backendApiUrl}/dynamic-query/query/sql/run`,
    update: `${backendApiUrl}/dynamic-query/query/update`,
    toString: `${backendApiUrl}/dynamic-query/query/to-string`,
    toOQuery: `${backendApiUrl}/dynamic-query/query/to-oquery`,
    fromOQuery: `${backendApiUrl}/dynamic-query/query/from-oquery`,
    toStringText: `${backendApiUrl}/dynamic-query/query/to-string-from-text`,
    toStringContextText: (context: string) => `${backendApiUrl}/dynamic-query/query/to-string-from-text/${encodeURIComponent(context)}`,
  },
  resultGrid: {
    update: `${backendApiUrl}/result-grid/cells`,
    deletePreview: `${backendApiUrl}/result-grid/delete/preview`,
    delete: `${backendApiUrl}/result-grid/rows`,
  },
  analytics: {
    adminSummary: `${backendApiUrl}/analytics/admin/summary`,
    adminUrls: `${backendApiUrl}/analytics/admin/urls`,
    adminPages: `${backendApiUrl}/analytics/admin/pages`,
  },
  queryRequests: {
    list: `${backendApiUrl}/query-request`,
    create: `${backendApiUrl}/query-request`,
    byId: (id: string) => `${backendApiUrl}/query-request/${encodeURIComponent(id)}`,
    move: (id: string) => `${backendApiUrl}/query-request/${encodeURIComponent(id)}/move`,
  },
  playgrounds: {
    list: `${backendApiUrl}/playgrounds`,
    create: `${backendApiUrl}/playgrounds`,
    byId: (id: string) => `${backendApiUrl}/playgrounds/${encodeURIComponent(id)}`,
    move: (id: string) => `${backendApiUrl}/playgrounds/${encodeURIComponent(id)}/move`,
  },
} as const;
