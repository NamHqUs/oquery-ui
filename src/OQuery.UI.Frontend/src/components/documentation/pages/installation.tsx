import { CodeBlock, Callout } from "../doc-blocks";

export default function InstallationPage() {
  return (
    <>
      <h2>Prerequisites</h2>
      <ul>
        <li>The <strong>x64 .NET 10 SDK</strong>. The API and the database-services project target x64 because the IBM Db2 provider needs an x64 process.</li>
        <li><strong>Node.js with npm</strong>, used for the frontend dependencies and the Vite dev server.</li>
        <li><strong>Windows Terminal</strong>, which the demo script uses to open the API and the frontend in separate tabs.</li>
        <li>Optional: <strong>Docker</strong>, to start the database servers used by the provider tests.</li>
      </ul>

      <h2>Get the code</h2>
      <p>The OQuery engine is a Git submodule under <code>oquery/</code>. Clone with submodules, or initialize them after a plain clone.</p>
      <CodeBlock language="PowerShell">{`git clone --recurse-submodules <repository-url>

# If you already cloned the repository:
git submodule update --init --recursive`}</CodeBlock>

      <h2>Run the demo</h2>
      <p>From the repository root, one script builds the API, installs frontend dependencies on the first run, and starts both.</p>
      <CodeBlock language="PowerShell">{`.\\demo-start.ps1`}</CodeBlock>
      <ul>
        <li>The API's Swagger UI is at <code>http://localhost:21210/swagger</code>.</li>
        <li>The frontend URL is printed by the script. The script's <code>$frontendPort</code> is 4173.</li>
        <li><code>demo-stop.ps1</code> stops both processes.</li>
      </ul>

      <h2>Start the parts yourself</h2>
      <p>Use this path when you change code and want a faster loop.</p>
      <CodeBlock language="PowerShell">{`# Build every project
dotnet build .\\src\\OQuery.UI.slnx

# Terminal 1: the API
cd .\\src\\OQuery.UI.Api
dotnet run

# Terminal 2: the frontend (Vite dev server, 5173 by default)
cd .\\src\\OQuery.UI.Frontend
npm install
npm run dev`}</CodeBlock>

      <h2>Connect a database</h2>
      <p>
        Open the Playground, choose <strong>New project</strong>, and pick one of the providers listed under
        <strong> Available DB connections</strong>. The Studio connects with <code>PUT /db/connection</code>, sending the
        provider and the connection string. Connection strings are never returned to the browser.
      </p>
      <Callout icon="play">
        <strong>The demo database.</strong> The sample configuration includes an AdventureWorks2022 connection on SQL Server.
        The screenshots in this guide use that connection. Use a copy of the database for any example that writes rows.
      </Callout>

      <h2>Run the tests</h2>
      <CodeBlock language="PowerShell">{`# Frontend: unit tests (Vitest) and a production build
cd .\\src\\OQuery.UI.Frontend
npm test
npm run build

# Engine tests: start the database servers first (Docker), then run them
docker compose -f .\\oquery\\docker\\docker-compose.dbservers.yml up -d
dotnet test .\\oquery\\src\\OQuery.UnitTest\\OQuery.UnitTest.csproj`}</CodeBlock>
      <p>
        The Sqlite-only and unit-level engine tests need no server. The compose file starts SQL Server, PostgreSQL,
        CockroachDB, MariaDB, Firebird, Oracle, SAP HANA, SQLite, and IBM Db2. Db2 cases run only on .NET 10.
      </p>
    </>
  );
}
