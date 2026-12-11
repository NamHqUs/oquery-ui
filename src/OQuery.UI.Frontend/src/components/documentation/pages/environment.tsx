import { CodeBlock, Callout } from "../doc-blocks";

const CONFIG_KEYS = [
  { key: "OQuery:DataSets:<name>:Seeds:BasePath", value: "{FileStorePath}/unit-test", meaning: "Folder of one data set. It holds its queries/ and scripts/ folders." },
  { key: "OQuery:DataSets:<name>:Dbms", value: "SqlServer, Sqlite", meaning: "DBMS that runs the data set's scripts/*.{Dbms}.sql files." },
  { key: "OQuery:DataSets:<name>:Seeds:Enabled", value: "true", meaning: "Runs the data set's seed scripts once when the API starts. Each script resets its own data. Requests never provision a database." },
  { key: "OQuery:MultiTenancy", value: "false", meaning: "When true, isolates user data under a section ID. When false, stores user data directly under UserData." },
  { key: "OQuery:Repositories:Files:UserData", value: "../../.data-storage/userdata", meaning: "File root for user data: projects, saved queries, and custom functions." },
  { key: "ConnectionStrings:<name>", value: "SqlServer, northstar-demo, Sqlite", meaning: "Connection strings referenced by OQuery:DataSets. They are not listed in the Studio." },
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
          <tr><td>Frontend, dev server</td><td><code>http://localhost:4173</code></td><td>Vite port in <code>vite.config.ts</code></td></tr>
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
      <CodeBlock language="PowerShell">{`$env:OQuery__Repositories__Files__UserData = "D:\\OQuery\\userdata"
dotnet run --project .\\src\\OQuery.UI.Api`}</CodeBlock>
      <Callout icon="play">
        <strong>Keep secrets out of source.</strong> The repository's connection strings use local development credentials.
        Set real credentials through environment variables or a secret store, not in <code>appsettings.json</code>.
      </Callout>

      <h2>Where user data lives</h2>
      <p>
        Projects, queries and custom functions inside each project, and domain files are stored under
        <code> UserData/projects/{"{projectId}"}/</code> when <code>OQuery:MultiTenancy</code> is false, or
        <code> UserData/{"{sectionId}"}/projects/{"{projectId}"}/</code> when it is true. The built-in data (datasets with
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
