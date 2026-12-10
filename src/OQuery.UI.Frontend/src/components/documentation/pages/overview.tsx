import { Link } from "react-router-dom";
import { Callout, DocFigure, InfoCard } from "../doc-blocks";
import { docPagePath } from "../doc-paths";
import Icon from "../../shared/icon/icon";

export default function OverviewPage() {
  return (
    <>
      <p>
        oQuery describes queries as data. An entity, its fields, and its relations live in metadata, and a query is
        a short piece of text or a C# expression that names what you want. The engine compiles that intent into
        parameterized SQL for the database you connected, so the same query runs on SQL Server, SQLite, PostgreSQL,
        and the other supported dialects without a generated class for each table.
      </p>

      <div className="doc-cards cols-3">
        <InfoCard icon={<Icon name="schema" size={16} />} title="Metadata">
          Entities, fields, and relations describe the database in your vocabulary. A domain groups them for one use.
        </InfoCard>
        <InfoCard icon={<Icon name="query" size={16} />} title="Query text">
          An OQuery block is a header, a projection, and clauses such as <code>Where</code> and <code>OrderBy</code>.
        </InfoCard>
        <InfoCard icon={<Icon name="database" size={16} />} title="Provider aware">
          The dialect for your connection quotes names, pages rows, and renders booleans and functions.
        </InfoCard>
      </div>

      <h2>Two parts</h2>
      <p>
        <strong>The engine</strong> is a .NET library. It accepts C# expressions, JSON query definitions, and OQuery text,
        and it executes them through ADO.NET. <strong>The Studio</strong> is the web application in this repository. It
        edits metadata, runs OQuery text in the Playground, and shows results in the DataResult grid.
      </p>

      <DocFigure
        name="overview-playground.png"
        alt="The Playground with the entity list on the left, an OQuery block in the editor, and its result grid below."
        caption="The Playground: entities on the left, an OQuery block in the editor, and its DataResult grid under the block."
      />

      <h2>Where to go next</h2>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">If you want to</th><th scope="col">Read</th></tr>
        </thead>
        <tbody>
          <tr><td>Start the demo</td><td><Link to={docPagePath("installation")}>Installation</Link></td></tr>
          <tr><td>Change ports, data folders, or connections</td><td><Link to={docPagePath("environment")}>Environment and configuration</Link></td></tr>
          <tr><td>Understand how a query travels</td><td><Link to={docPagePath("architecture")}>Architecture</Link> and <Link to={docPagePath("engine")}>Query engine</Link></td></tr>
          <tr><td>Write Select, Insert, Update, or Delete</td><td><Link to={docPagePath("editor")}>Editor</Link></td></tr>
          <tr><td>Work with the result grid</td><td><Link to={docPagePath("dataresult")}>DataResult</Link></td></tr>
        </tbody>
      </table>

      <Callout icon="play">
        <strong>Try it without writing code.</strong> Open the Playground, choose a project, and run a query such as
        <code> Department: DepartmentID, Name, GroupName</code>.
      </Callout>
    </>
  );
}
