# OQuery UI

The UI, API, frontend, and demo projects for OQuery.
The OQuery engine is included as the `oquery` Git submodule.

Documentation is centralized in [`docs/`](./docs/README.md). Start there to find
the right file for product, frontend, project, engine, or report questions.

Clone with the submodule initialized:

```powershell
git clone --recurse-submodules <repository-url>
```

If you already cloned the repository, initialize the submodule with:

```powershell
git submodule update --init --recursive
```

## Run the demo

Install the **x64 .NET 10 SDK**, **Node.js with npm**, and **Windows Terminal**,
then run this from the repository root in PowerShell:

```powershell
.\demo-start.ps1
```

The script installs frontend dependencies on first run, then opens the API and
frontend in separate Windows Terminal tabs. The API's Swagger UI is at
<http://localhost:21210/swagger>; the frontend is at <http://localhost:5173>.

The API host and database-services project target x64 because the IBM DB2
provider requires an x64 process.

Configuration is split by responsibility under `OQuery` in `appsettings.json`:

- `OQuery:Seeds:BasePath` - root of the built-in data. `OQuery:Seeds:DataSets`
  lists the dataset subfolders to load (for example `northstar-demo`,
  `unit-test`). Each dataset may contain `queries/` and `scripts/`.
  `BuiltinDataLoader` (SetupTests) reads them, and the built-in queries are
  read-only and handed to the repositories, which never seed them. Built-in
  projects are not supported; projects are created from a connected database.
- `OQuery:Seeds:DataSets` items are `{ "Name": "<folder>", "ConnectionString": "..." }`.
  Each item provisions its own database with the `scripts/*.{provider}.sql` of
  its folder, so datasets never share a database and table names may repeat.
  Items that share a DBMS and connection string are seeded together.
- `OQuery:Seeds:Enabled` - when true, the API runs the seed scripts of every `DataSets` database once at startup.
  Each script resets its own data (it drops and recreates what it creates). Requests never provision a database.
- `OQuery:Repositories:Files:UserData` - file repository root for user data
  (`UserData/{sectionId}/projects/{projectId}/...`). Projects, the queries and
  function definitions inside each project are always file-based.
- Dialects are registered explicitly in
  `src/OQuery.UI.Api/Application/DialectModules.cs` (`DialectModules.RegisterAll`);
  `PUT /db/connection` accepts only the registered providers.

The database is connected directly with `PUT /db/connection` (provider and
connection string).

The API and demo projects are in `src/`; the OQuery engine is in
`oquery/src/OQuery.Core` (engine) and `oquery/src/OQuery.Abstracts` (input and output contracts). Build the complete solution with:

```powershell
dotnet build .\src\OQuery.UI.slnx
```

Run the engine and provider tests against every database service with:

```powershell
docker compose -f .\oquery\docker\docker-compose.dbservers.yml up -d
dotnet test .\oquery\src\OQuery.UnitTest\OQuery.UnitTest.csproj
```

The engine tests live in `oquery/src/OQuery.UnitTest`; the Sqlite-only and
unit-level tests run without any database server. `src/OQuery.UI.UnitTest` now
holds UI hosting tests.

Usage analytics and the `/admin` dashboard are not supported. There is no
analytics configuration, consent prompt, or page-tracking header. The existing
`oquery_uid` section-cookie mechanism is unchanged.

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
