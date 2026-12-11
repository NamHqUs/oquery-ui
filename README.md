# OQuery UI

OQuery UI is a metadata-driven query application built around the OQuery engine.
The repository contains the React frontend, ASP.NET Core API and host library,
file-backed repositories, optional Python AI assistant, and Tauri desktop shell.
The OQuery engine and SQL dialects are included as the `oquery` Git submodule.

Documentation starts at [`docs/README.md`](./docs/README.md).

## Repository map

| Area | Project | Purpose |
|---|---|---|
| Frontend | `src/OQuery.UI.Frontend` | React 19, TypeScript, Vite, Redux Toolkit, Monaco Editor |
| API host | `src/OQuery.UI.Api` | Executable ASP.NET Core host, Swagger, launch profiles |
| Backend library | `src/OQuery.UI` | Controllers, services, middleware, embedded UI hosting |
| Contracts | `src/OQuery.UI.Abstracts` | DTOs, repository interfaces, service interfaces |
| File storage | `src/OQuery.UI.Storage.Files` | Projects, domains, queries, playgrounds and functions on disk |
| AI service | `src/OQuery.UI.AI` | Optional FastAPI/LangGraph/Ollama or OpenAI-compatible assistant |
| Desktop | `src/OQuery.UI.Desktop` | Windows-first Tauri 2 shell and API sidecar |
| Engine | `oquery/src/OQuery.Core`, `oquery/src/OQuery.Abstracts` | Core parser, query model, compiler and execution engine |
| Dialects | `oquery/src/OQuery.*` | SQL Server, PostgreSQL, CockroachDB, MySQL, Oracle, Db2, Firebird, SAP HANA and SQLite |

## Clone

```powershell
git clone --recurse-submodules <repository-url>
```

If the repository is already cloned, initialize the submodule:

```powershell
git submodule update --init --recursive
```

## Run the demo on Windows

Install the x64 .NET 10 SDK and Node.js/npm, then run from the repository root:

```powershell
.\demo-start.ps1
```

The script stops existing demo processes on ports `21210` and `4173`, installs
frontend dependencies with `npm ci` if needed, starts the API and Vite, and opens
the frontend in the browser.

- API and Swagger: <http://localhost:21210/swagger>
- Frontend demo: <http://localhost:4173>
- `npm run dev` in `src/OQuery.UI.Frontend` is Vite-only and normally uses port `4173`
  because `vite.config.ts` fixes that port.

Stop the demo with:

```powershell
.\demo-stop.ps1
```

The API host and providers target x64; the IBM Db2 provider requires an x64 process.

## Configuration

Backend configuration is under `OQuery` in `src/OQuery.UI.Api/appsettings.json`
and can be overridden with environment variables:

- `OQuery:DataSets` - one entry per database, keyed by data-set name. Each entry has `Dbms`
  (for example `SqlServer`), `ConnectionString`, and `Seeds`: `Enabled` and `BasePath`, the
  data-set folder that holds `queries/` and `scripts/`. Built-in queries are read-only and
  handed to the repositories, which never seed them. Built-in projects are not supported;
  projects are created from a connected database.
- `OQuery:DataSets:<name>:Seeds:Enabled` - when true, the API runs that data set's
  `scripts/*.{Dbms}.sql` once at startup on its own database. Each script resets its own data
  (it drops and recreates what it creates). Requests never provision a database.
- `OQuery:MultiTenancy` - when true, isolates user data under a section ID; when
  false, stores it directly under `UserData`.
- `OQuery:Repositories:Files:UserData` - file repository root for user data
  (`UserData/{sectionId}/projects/{projectId}/...` when multi-tenancy is enabled,
  or `UserData/projects/{projectId}/...` when disabled). Projects, queries and
  function definitions inside each project are always file-based.
- `OQuery:Security:EncryptionKey` - required key used to encrypt project connection strings.
- `OQuery:Api:BasePath` - optional API route prefix. The UI prefix must not overlap it.
- Dialects are registered explicitly in
  `src/OQuery.UI.Api/Application/DialectModules.cs` (`DialectModules.RegisterAll`);
  `PUT /db/connection` accepts only the registered providers.

The database is connected directly with `PUT /db/connection` (provider and
connection string).

Build the complete solution:

```powershell
dotnet build .\src\OQuery.UI.slnx
```

Run provider tests against every database service:

```powershell
docker compose -f .\oquery\docker\docker-compose.dbservers.yml up -d
dotnet test .\oquery\src\OQuery.UnitTest\OQuery.UnitTest.csproj
```

The engine tests live in `oquery/src/OQuery.UnitTest`; SQLite-only and unit-level
tests do not require Docker database services. UI tests are in
`src/OQuery.UI.UnitTest` and `src/OQuery.UI.Api.UnitTest`.

Usage analytics and the `/admin` dashboard are not implemented. The
`oquery_uid` section cookie remains for saved-data separation.

The compose file starts SQL Server, PostgreSQL, CockroachDB, MariaDB,
Firebird, Oracle, SAP HANA, SQLite, and IBM Db2. The provider tests run all
cases on .NET 10; Db2 cases are intentionally skipped on .NET 8 and .NET 9
because the IBM native client is only available for the .NET 10 target.

If Windows reserves PostgreSQL's default host port, start the services with a
different host port. The container continues to use PostgreSQL's standard
internal port:

```powershell
.\oquery\docker\start-dbservers.ps1 -PostgresHostPort 15432
$env:POSTGRES_HOST_PORT = "15432"
```

Set `POSTGRES_HOST_PORT` before running the provider tests so their PostgreSQL
connection uses the same host port:

```powershell
dotnet test .\oquery\src\OQuery.UnitTest\OQuery.UnitTest.csproj
```
