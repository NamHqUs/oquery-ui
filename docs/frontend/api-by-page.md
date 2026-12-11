# Frontend API calls by page

This is the maintained API and data-ownership contract for `OQuery.UI.Frontend`.
Update it whenever an endpoint, service boundary, cache rule, or page request
changes. The API base URL is `VITE_BACKEND_API_URL`.

Implementation references:

- [`src/main.tsx`](../../src/OQuery.UI.Frontend/src/main.tsx) — routes and application shell.
- [`src/const/api-urls.ts`](../../src/OQuery.UI.Frontend/src/const/api-urls.ts) — endpoint definitions.
- [`src/components/data-sources/database-slice.ts`](../../src/OQuery.UI.Frontend/src/components/data-sources/database-slice.ts)
  — connection, schema, and table data.
- [`src/store/store.ts`](../../src/OQuery.UI.Frontend/src/store/store.ts) — Redux store.
- [`src/components/domains/domain-slice.ts`](../../src/OQuery.UI.Frontend/src/components/domains/domain-slice.ts)
  — entities and relations of the loaded project.
- [`src/components/function-definition/function-definition-slice.ts`](../../src/OQuery.UI.Frontend/src/components/function-definition/function-definition-slice.ts)
  — function definitions for the loaded project.
- [`src/components/saved-queries/saved-queries-slice.ts`](../../src/OQuery.UI.Frontend/src/components/saved-queries/saved-queries-slice.ts)
  — saved query requests.
- [`src/components/playground/playground-slice.ts`](../../src/OQuery.UI.Frontend/src/components/playground/playground-slice.ts)
  — playground inline results.

## Service ownership

Every backend call made by the frontend's data layer is performed by a service
in `src/services`. Each service owns its URL, response validation, cache and
in-flight request sharing. Redux thunks are thin adapters: they call the
service and store the result in Redux. Components dispatch thunks or call
services; they never call APIs directly.

Shared transport: `src/services/api-client.ts` (`requestJson`).

| Service | Owns (fetch + validate + cache) | Invalidation |
| --- | --- | --- |
| `ProjectService` (`project-service.ts`) | Project list and CRUD, FullDomain generate/read, sub-domain CRUD and the resolved `DomainDetails` per project and sub-domain | Resolved details cached per project and sub-domain; list reconciled with details. |
| `DbSchemaService` | Database schema and table previews | `invalidateSchema()` on connect/disconnect. |
| `FunctionDefinitionService` | Function definitions per project and create/update/delete | Per-project cache cleared on every save/delete. |
| `QueryService` | Saved-query requests per project and sub-domain (fetch, save, delete) | Per-scope entry cleared on save/delete. |
| `OQueryEditorService` | Orchestration only: dispatches the domain, function and saved-query adapters for the editor | None (delegates to the services above). |
| `DatabaseConnectionService` | Connection options, provider check, connect and disconnect (validated) | Schema cache is invalidated on connect and disconnect. |
| `DynamicQueryService` | Query execution, OQuery text execution, SQL and OQuery conversion (both `projectId` and `domainId` are sent) | None (results are not cached). |
| `DataSourceService` | External datasource loading (`VITE_DATA_SOURCE_URL`) | None. |

Duplicate protection (same for every service): a cached value is returned if
present; a pending request is shared by all callers; a failed request clears
the pending entry so the next call can retry.

### Project data

Project and sub-domain data are loaded on demand by ID. `ProjectService`
(`project-service.ts`) lists projects (`listProjects()`) and sub-domain names
(`listDomainNames(projectId)`). `getDomain(projectId, domainId)` returns the
resolved sub-domain, with overrides applied, and is the source for the query
editor and diagram.

Metadata pages produce project data through `ProjectService`. Home and Query
Builder consume the resolved sub-domain through `OQueryEditorService`. A
component must not implement a second project or domain cache or resolve
list/detail conflicts itself.

### Database schema

`DbSchema` is not global domain data. It is shared infrastructure for metadata
authoring and Database Explorer, owned by `DbSchemaService`. Metadata pages
must call `DbSchemaService.getSchema()` for table mapping and relation
selection. A database connection change invalidates the old schema before it
is used again.

### OQuery editor contract

Every OQuery editor host must provide all editor data explicitly:

```ts
type OQueryEditorInput = {
  domain: DomainDetails;
  functionDefinitions: FunctionDefinition[];
};
```

Home, Query Builder, and future editor hosts must use
`OQueryEditorService`. The editor must not fetch missing domain or function
data. Built-in filter operators are static (`oquery-editor/filter-operators.ts`)
and need no request.

```text
Home / Query Builder
  -> OQueryEditorService
     -> ProjectService.getDomain(projectId, domainId)
     -> FunctionDefinitionService.getDefinitions(projectId)

Query Builder saved-query bar
  -> QueryService.fetchQueryRequestPayload(projectId, domainId)

Query Builder project and sub-domain selector
  -> ProjectService.listProjects()
  -> ProjectService.listDomainNames(projectId)

Metadata > Projects (project, FullDomain, sub-domains)
  -> ProjectService.listProjects()
  -> ProjectService.getProject(projectId)
  -> ProjectService.generateFullDomain(projectId) / getFullDomain(projectId)
  -> ProjectService.createDomain/updateDomain/deleteDomain(...)
  -> ProjectService.getDomain(projectId, domainId)   // diagram
  -> DbSchemaService.getSchema()                       // FullDomain generation source

Metadata > Database Explorer
  -> DbSchemaService.getSchema()
  -> schema cache or GET /db/schema
```

## Global application-shell requests

These requests are outside page ownership:

| Request | Trigger | Purpose |
| --- | --- | --- |
| `GET /db/connections/provider` | Application startup | Detects the current database provider. |
| `GET /db/connections` | Connection dialog opens | Loads the detected providers. |
| `PUT /db/connection` | Connection submitted | Connects directly with provider and connection string. |
| `POST /db/disconnect` | User disconnects | Clears the database connection and schema state. |

Redux holds the state read by components. Thunks are adapters that call a
service and store its result; they must not contain `fetch` calls.

## Page API contract

### Projects (`/projects`)

Try Playground on the Home page opens this page, and the top menu's **Files** item opens it too. The page renders inside `MainLayout` (view
`workspace`), so the top menu stays visible. It offers **New project** and **Open project folder** cards, plus an **Available DB connections** card. Clicking a
connection opens the New project popup for it. The list is followed by the projects, ordered with recently opened folders first. Recent project IDs are kept in browser
local storage; the server remains the source of project data.

Each project row offers **Edit** and **Delete**:

- **Edit** changes the name and description only (`ProjectService.updateProject`,
  `PUT /metadata/projects/{projectId}`). The server keeps the stored encrypted
  connection, so the connection string cannot be changed here.
- **Delete** asks for the project name to be typed, then calls
  `ProjectService.deleteProject` (`DELETE /metadata/projects/{projectId}`). It
  removes the project folder with its domains, saved queries and playgrounds.

Both actions refresh the project list and the main layout's project selector.

**Open project folder** asks the browser for a project folder (the
`projects/{projectId}` folder of the server's data directory) through
`showDirectoryPicker`. This needs a Chromium-based browser; elsewhere the button
is disabled with a message. The page reads these files and sends them in one
request:

- `project.json` (required; the encrypted connection is carried as stored)
- `domains/*.json` (required, at least one; the current format only)
- `queries/*.json` (optional saved queries)
- `{domainId}/playground/*.json` (optional saved playgrounds)

| Service call | Trigger | Purpose |
| --- | --- | --- |
| `ProjectService.listProjects()` | Page load | Lists project IDs, names and descriptions. Ciphertext is never returned. |
| `ProjectService.importProjectFromDisk(bundle)` (`POST /metadata/projects/import`) | Open project folder | Imports the project. The server keeps the project ID when it is free and assigns a new one otherwise. The import fails if the encrypted connection cannot be decrypted with this server's key, or if the name or a domain name already exists. Nothing is written on failure. On success the page opens `/playground/{projectId}/{firstDomainId}` and records it as recent. |

### New project popup (`/projects/create` redirects to `/workspace`)

Rendered inside the main layout (view `workspace`) from the Workspace page's **New project** card,
the **New DB connection** button in the empty state, or any item under **Available DB connections**. It opens
as a popup over the list, with a close button, and Escape or a click outside closes it. Closing is blocked
while a request runs.

Fields: project name (a textbox, generated as `{DB type}-{database name}` until the user edits it), description,
connection (**New connection string** or a configured connection), DBMS, and connection string (new connections
only). Clicking a configured connection sets the connection and the name automatically. For example,
`SqlServer-DynamicSqlTest`. If the connection name does not match a DBMS, the user chooses one. Connection strings
are encrypted by the server with the configured `OQuery:Security:EncryptionKey` before they are saved.

Configured connections come from `OQuery:DataSets` in appsettings, one per item, named `{Dbms}-{database}`
(for example `SqlServer-AdventureWorks`). Only the name, DBMS, and database name are
sent to the browser (`GET /db/connection-profiles`). The server reads the connection string and DBMS itself
(`ConnectionProfile` on `POST /metadata/projects/from-database`), so the secret never reaches the browser.
Test Connection is available only for new connection strings.

| Service call | Trigger | Purpose |
| --- | --- | --- |
| `GET /db/connections` via the database connection service | Popup open | Fills the DBMS list from the dialects registered in DI. |
| `GET /db/connection-profiles` via `getConnectionProfiles()` | Page load | Lists configured connections with their provider and database name. |
| `ProjectService.testProjectConnection(provider, connectionString)` (`POST /metadata/projects/test-connection`) | Test Connection (new connection string only) | Opens the connection and returns a success result or the error details. Nothing is saved. |
| `ProjectService.createProjectFromDatabase(...)` (`POST /metadata/projects/from-database`) | Create Project | Creates the project, FullDomain and `Main` domain in one server call. Sends `connectionProfile` for a configured connection. On success the page navigates to `/playground/{projectId}/main`. |

Any failure (validation, connection, schema load, or write) keeps the popup open and shows the server's error
details. The server removes any partly written project folder before it responds. Projects never provision a
database: the seed scripts run once at API startup (`OQuery:DataSets:<name>:Seeds:Enabled`), so an in-memory SQLite connection
(`Data Source=:memory:`) starts empty for each new connection.

### Playground (`/playground/{projectId}/{mode}/{domainId}/{entities|queries}?file={queryId}`)

The playground is the workspace component (`playground-workspace.tsx`)
shown in the content area. `domainId` and `queryId` are optional trailing
segments. The header's Current Project and Active Domain selects change the
URL, and the connection button reuses the topbar `database-status` style. The
old `/projects/{projectId}?domain={domainId}` URL redirects here, and
`/query-builder` redirects through it as well.


### Home (`/`)

Home does not load a project list and does not call function APIs directly. It
uses `VITE_HOME_PROJECT_ID` and `VITE_HOME_DOMAIN_ID` (the sub-domain) through
`OQueryEditorService`. When either is unset, Home makes no metadata request.

| Service call | Trigger | Purpose |
| --- | --- | --- |
| `OQueryEditorService` with configured project and sub-domain IDs | Page load | Provides the resolved sub-domain, functions, and operators required by the editor. |

### Playground OQuery and SQL panels (`/playground/{projectId}/{mode}/{domainId}/{entities|queries}`)

The Query Builder page was removed. The playground at the same URL uses the
calls below.

| Service call or API action | Trigger | Purpose |
| --- | --- | --- |
| `ProjectService.listDomainNames(projectId)` | Sub-domain selector load | Provides selector options. |
| `OQueryEditorService` | Sub-domain selection | Provides the resolved sub-domain, functions, and operators. |
| `POST /dynamic-query/query/run?projectId={projectId}&domainId={domainId}&context={context}&page={page}&pageSize={pageSize}` | Run OQuery text (`runQueryText`) | Body is the text (whole tab, or one context when `context` is set; a selection is posted as the text). A query returns `{ kind: "query", statement, data }`: `statement` is the `QueryStatement` the grid binds filters, sorts, and paging to, and `data` is the first page. Update text returns `{ kind: "update", update }` without executing it; the client posts `update` to `POST /dynamic-query/query/update`. Delete text returns `{ kind: "delete", delete: { entity, keyRows, cascade, confirm } }`: `statement` and `data` are the rows the clause shows under the statement, and `delete` holds the primary keys of every row it selects, without removing anything. The playground shows the delete preview under the statement with the grid's cascade preview (`POST /result-grid/delete/preview`) and deletes them through the grid's delete; a delete that would reach related rows is refused unless `Cascade` is present. || `POST /dynamic-query/query?projectId={projectId}&domainId={domainId}&page={page}&pageSize={pageSize}` | Grid requery (`requeryInlineResult`) | Body is the grid's `QueryStatement` (JSON). The client builds `filter` from column filters, `sorts` from sort keys, and `take`/`skip` from the page, then posts it. Returns the page's table data. || `POST /dynamic-query/query/update?projectId={projectId}&domainId={domainId}&confirmMultipleRows={bool}` | Run a parsed Update (`executeUpdateStatement`) | Body is the `UpdateStatement`. Returns `{ kind: "update", affectedRows }`. Returns `409` with `{code: "confirmation_required", reasons, message}` when the update needs confirmation; the client retries with `confirmMultipleRows=true`. |
| Context SQL preview (`oqueryContextToSql`) | Inline context run | Converts the context text to SQL for the inline result. |
| `PATCH /result-grid/cells` | Save changed result cells | Turns each changed row into one OQuery Update: `Where` on the primary key and the foreign keys of any related entity the row edits, `Update` with root fields or `Relation.Field` assignments. All rows run in one transaction through the OQuery core batch API. Verifies each statement changed a row, and rolls back all rows otherwise. Each row sends `keyValues`, `values`, and `rowValues` (the full row, used for foreign keys). |
| `POST /result-grid/delete/preview` | Delete confirmation | Walks the collection relations depth-first from the selected primary-key rows (cycle-safe). Returns a `DeletePlan`: `entities` with the deleted-record count per table (`{ entityName, count }`, no values and no columns), `totalRows`, and the delete tree. Each tree node carries `id`, `entityName`, `relation`, `status` (`new`, `repeated`, or `cycle`), `key` (the primary-key values by field name), and `children`. No record values are sent; the Data view reads them through `POST /dynamic-query/query` (see the grid requery row) with a key-match filter, and columns come from the domain metadata of the entity. |
| `DELETE /result-grid/rows` | Confirm delete | Executes the cascade plan in one transaction. |

Saved queries are loaded by `fetchQueryRequests` (`saved-queries-slice.ts`),
which uses `QueryService`. Callers must not call
`GET /query-request?projectId={projectId}&domainId={domainId}` directly.

### Metadata: Projects (`/metadata`)

The initial list requires only `ProjectService.listProjects()`. Project detail,
sub-domain detail and the FullDomain are loaded only for the selected project.

| Service call | Trigger | Purpose |
| --- | --- | --- |
| `ProjectService.listProjects()` | Page load | Lists project IDs, names and descriptions. |
| `ProjectService.getProject(id)` | Project selected | Loads the project and its sub-domain configuration. |
| `ProjectService.generateFullDomain(id)` / `getFullDomain(id)` | Full domain panel | Generates or reads the FullDomain. |
| `ProjectService.createDomain/updateDomain/deleteDomain(...)` | Sub-domain mutation | Persists the sub-domain and reconciles caches. |
| `ProjectService.getDomain(projectId, domainId)` | Diagram / playground | Loads the resolved sub-domain. |
| `DbSchemaService.getSchema()` | Database-backed editing | Provides tables and relationships for the FullDomain generate action. |

### Metadata: Database Explorer (`/database-explorer`)

The page is wrapped in `MainLayout` (`database-explorer-page.tsx`), the same way as Custom functions, and renders the
`DataSources` component. It is not project-scoped; the header shows the connected data source. Top menu items
navigate to the other views and return to the last playground selection.

| Service call | Trigger | Purpose |
| --- | --- | --- |
| `DbSchemaService.getSchema()` | Connected explorer load | Loads tables, columns, and relationships. |
| `GET /db/data/{tableName}?schema={schema}&limit=10` | Table Data tab | Loads a maximum of 10 preview rows. |

### Custom functions (`/sqlfunctions`)

Uses `FunctionDefinitionService.getDefinitions()`, `saveDefinition()` and
`deleteDefinition()`, which call `/metadata/sqlfunctions`. Definitions are stored once per user section
(`{userSection}/sqlfunctions/{databaseType}/`), so the URL carries no project or domain. The page is wrapped in `MainLayout` (`custom-functions-page.tsx`). Its header
actions are Save, Reload, and New function. Delete is in the editor header. Save and Delete are disabled
for built-in functions. Delete asks for confirmation. The page produces global function data; Home and the
playground consume it through `OQueryEditorService`.

### Filter operators

Built-in filter operators are static and owned by
`oquery-editor/filter-operators.ts`. No API request is made for them.

### Documentation (`/documentation`)

No page-specific API request. The global provider check still runs.

## API ownership summary

| API group | Service/owner |
| --- | --- |
| `/db/connections*`, `/db/connection`, `/db/disconnect` | Database connection flow and application shell |
| `/db/schema`, `/db/data/*` | `DbSchemaService` |
| `/metadata/projects*` (projects, FullDomain, sub-domains, functions) | `ProjectService`, `FunctionDefinitionService` |
| `/metadata/projects/test-connection`, `/metadata/projects/from-database` | `ProjectService` (Create Project page) |
| `/metadata/projects/import` | `ProjectService` (Workspace, Load Project From Disk) |
| `/dynamic-query/*` | `OQueryEditorService` |
| `/query-request*` | `QueryService` |

When investigating a Network request, first classify it as a global shell
request, a service-owned page request, or an action-triggered request. The
visible page can contain mounted components retained by the application shell.
