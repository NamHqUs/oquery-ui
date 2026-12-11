import { CodeBlock, Callout } from "../doc-blocks";

const CONFIG_KEYS = [
  { key: "OQuery:Seeds:BasePath", value: "{FileStorePath}", meaning: "Root of the built-in data. Each dataset is a folder below it." },
  { key: "OQuery:Seeds:DataSets", value: "unit-test -> SqlServer, unit-test -> Sqlite, AdventureWorks2022 -> AdventureWorks2022", meaning: "Each item is a dataset folder (Name) and the database it seeds (ConnectionString). Datasets never share a database." },
  { key: "OQuery:Seeds:Enabled", value: "true", meaning: "Runs the scripts/*.{provider}.sql files of the datasets that target each database." },
  { key: "OQuery:Seeds:DBVersion", value: "2", meaning: "Version of the seed scripts. A change drops and recreates the tracked tables." },
  { key: "OQuery:Repositories:Files:UserData", value: "../../.data-storage/userdata", meaning: "File root for user data: projects, saved queries, and custom functions." },
  { key: "OQuery:DbProvider", value: "SqlServer", meaning: "Provider and connection string used by default." },
  { key: "OQuery:Analytics:FlushIntervalSeconds", value: "60", meaning: "How often collected usage analytics are written." },
  { key: "ConnectionStrings:<name>", value: "SqlServer, AdventureWorks2022, Sqlite", meaning: "Named connections offered in the Studio. Uncomment ConnectionStrings:Analytics to enable the Postgres analytics tables." },
];

export default function EnvironmentPage() {
  return (
    <>
      <h2>Ports</h2>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Part</th><th scope="col">Address</th><th scope="col">Set by</th></tr>
        </thead>
        <tbody>
          <tr><td>API and Swagger</td><td><code>http://localhost:21210</code></td><td><code>demo-start.ps1</code> ($apiPort)</td></tr>
          <tr><td>Frontend, demo</td><td><code>http://localhost:4173</code></td><td><code>demo-start.ps1</code> ($frontendPort)</td></tr>
          <tr><td>Frontend, dev server</td><td><code>http://localhost:5173</code></td><td>Vite default for <code>npm run dev</code></td></tr>
        </tbody>
      </table>

      <h2>Configuration</h2>
      <p>
        The API reads <code>src/OQuery.UI.Api/appsettings.json</code>. Keys are grouped by responsibility under
        <code> OQuery</code>. The main ones are below.
      </p>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Key</th><th scope="col">Default in the repository</th><th scope="col">Meaning</th></tr>
        </thead>
        <tbody>
          {CONFIG_KEYS.map((item) => (
            <tr key={item.key}>
              <td><code>{item.key}</code></td>
              <td><code>{item.value}</code></td>
              <td>{item.meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Override a value</h2>
      <p>ASP.NET Core reads environment variables with double underscores as nested keys. Set them before starting the API:</p>
      <CodeBlock language="PowerShell">{`$env:ConnectionStrings__Analytics = "Host=localhost;Port=5432;Database=oquery;Username=postgres;Password=<secret>;"
dotnet run --project .\\src\\OQuery.UI.Api`}</CodeBlock>
      <Callout icon="play">
        <strong>Keep secrets out of source.</strong> The repository's connection strings use local development credentials.
        Set real credentials through environment variables or a secret store, not in <code>appsettings.json</code>.
      </Callout>

      <h2>Where user data lives</h2>
      <p>
        Projects, the queries and custom functions inside each project, and the domain files are stored on disk under
        <code> UserData/{"{sectionId}"}/projects/{"{projectId}"}/</code>. The built-in data (datasets with
        <code> queries/</code> and <code>scripts/</code>) is read-only. Built-in projects are not supported: projects are
        created from a connected database.
      </p>

      <h2>Database providers</h2>
      <p>
        Dialects are registered explicitly in <code>src/OQuery.UI.Api/Application/DialectModules.cs</code>. The API
        accepts a <code>PUT /db/connection</code> only for a registered provider. The registered providers are:
      </p>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Provider</th><th scope="col">Dialect</th></tr>
        </thead>
        <tbody>
          <tr><td>SqlServer</td><td>Microsoft SQL Server</td></tr>
          <tr><td>Sqlite</td><td>SQLite</td></tr>
          <tr><td>Postgres</td><td>PostgreSQL</td></tr>
          <tr><td>Cockroach</td><td>CockroachDB</td></tr>
          <tr><td>MySql</td><td>MySQL and MariaDB</td></tr>
          <tr><td>Firebird</td><td>Firebird</td></tr>
          <tr><td>Oracle</td><td>Oracle Database</td></tr>
          <tr><td>SapHana</td><td>SAP HANA</td></tr>
          <tr><td>Db2</td><td>IBM Db2 (x64 process, .NET 10)</td></tr>
        </tbody>
      </table>
      <p>
        Adding a dialect means adding its <code>OQuery.&lt;Db&gt;</code> project reference and one
        <code> Register</code> line in that file. The Studio's provider list comes from <code>GET /db/connections</code>.
      </p>

      <h2>Test database servers</h2>
      <p>
        The provider tests expect the servers from <code>oquery/docker/docker-compose.dbservers.yml</code>. If Windows
        reserves PostgreSQL's default host port, start it on another port and set <code>POSTGRES_HOST_PORT</code> before
        running the tests.
      </p>
      <CodeBlock language="PowerShell">{`.\\oquery\\docker\\start-dbservers.ps1 -PostgresHostPort 15432
$env:POSTGRES_HOST_PORT = "15432"
dotnet test .\\oquery\\src\\OQuery.UnitTest\\OQuery.UnitTest.csproj`}</CodeBlock>
    </>
  );
}
