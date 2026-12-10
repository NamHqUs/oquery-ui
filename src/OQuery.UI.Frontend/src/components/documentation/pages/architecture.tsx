import { Link } from "react-router-dom";
import { CodeBlock } from "../doc-blocks";
import { docPagePath } from "../doc-paths";

const LAYERS = [
  "Studio (React, Vite)",
  "API (ASP.NET Core)",
  "Services (OQuery.UI)",
  "Engine (OQuery.Core)",
  "Dialect (ISqlDialect)",
  "ADO.NET provider",
  "Database",
];

export default function ArchitecturePage() {
  return (
    <>
      <h2>Layers</h2>
      <p>
        Each layer talks only to the layer below it. Query semantics live in the engine. The services and the API
        validate input and report errors, but they never build SQL themselves.
      </p>
      <ol className="doc-flow" aria-label="Layers from the Studio to the database">
        {LAYERS.map((layer, index) => (
          <li key={layer} className="doc-flow-step">
            <span className="doc-flow-number">{String(index + 1).padStart(2, "0")}</span>
            <strong>{layer}</strong>
            {index < LAYERS.length - 1 && <i className="doc-flow-arrow" aria-hidden="true" />}
          </li>
        ))}
      </ol>

      <h2>Projects</h2>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Folder</th><th scope="col">Responsibility</th></tr>
        </thead>
        <tbody>
          <tr><td><code>src/OQuery.UI.Frontend</code></td><td>The Studio: Playground, Metadata, Data sources, Functions, Docs.</td></tr>
          <tr><td><code>src/OQuery.UI.Api</code></td><td>The ASP.NET Core host, controllers, Swagger, and dialect registration.</td></tr>
          <tr><td><code>src/OQuery.UI</code></td><td>Services for projects, domains, the dynamic query endpoint, and the result grid.</td></tr>
          <tr><td><code>src/OQuery.UI.Abstracts</code></td><td>Request and response contracts shared by the API and the services.</td></tr>
          <tr><td><code>src/OQuery.UI.Storage.Files</code></td><td>File repository for projects, queries, custom functions, and domains.</td></tr>
          <tr><td><code>src/OQuery.UI.Storage.Postgres</code></td><td>Optional repository for analytics tables.</td></tr>
          <tr><td><code>src/OQuery.UI.AI</code></td><td>The AI assistant's backend.</td></tr>
          <tr><td><code>oquery/src/OQuery.Abstracts</code></td><td>Input and output contracts of the engine (QueryStatement, QueryDto, results).</td></tr>
          <tr><td><code>oquery/src/OQuery.Core</code></td><td>The engine: parsing, compilation, the SQL IR, and rendering.</td></tr>
          <tr><td><code>oquery/src/OQuery.&lt;Db&gt;</code></td><td>One dialect per database: the SQL rules and the schema loader.</td></tr>
        </tbody>
      </table>

      <h2>Path of an OQuery block</h2>
      <p>When you press Run on a block, the Studio sends its text to the dynamic query API. The path below runs on the server.</p>
      <CodeBlock language="text">{`OQuery text
  -> QueryDefinitionOQueryParser         parse the header, projection, and clauses
  -> OQueryableCreator                   build an IOQuery with Select, Where, OrderBy, Take
  -> SqlQueryCompiler + QueryVisitor     resolve metadata, relations, aliases, and parameters
  -> SqlExpression IR                    dialect-independent tree
  -> SqlStatementGenerator(ISqlDialect)  quote names, page rows, render booleans
  -> SQL text + DbParameters
  -> OQueryProvider (ADO.NET)            execute and map rows to dictionaries
  -> JSON rows and totals to the grid`}</CodeBlock>

      <h2>Rules that keep the layers honest</h2>
      <ul>
        <li>Values are sent as parameters. Only trusted metadata, such as table names and raw SQL configuration, is rendered as SQL text.</li>
        <li>Each field is checked by <code>IMetadataFieldAuthorizer</code> immediately before its column is rendered, so a hidden field cannot slip into a projection, filter, sort, or join.</li>
        <li>The visitors never own a dialect. They produce an intermediate representation that any dialect can render.</li>
        <li><code>QueryDto</code> is the transport model for JSON. It is compiled through the same visitors and generator as the C# API.</li>
        <li>Saved queries and custom functions are per project files, so a project's definitions move with its folder.</li>
      </ul>

      <h2>Where to read more</h2>
      <p>
        The architecture is also described in <code>oquery/TECH.md</code>. The engine's execution rules are in
        <code> oquery/OQUERY-ENGINE.md</code>, and the detailed page on the engine is <Link to={docPagePath("engine")}>Query engine</Link>.
      </p>
    </>
  );
}
