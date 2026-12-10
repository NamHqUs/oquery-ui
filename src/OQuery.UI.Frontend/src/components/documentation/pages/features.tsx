import { Link } from "react-router-dom";
import { docPagePath } from "../doc-paths";

const FEATURES: { feature: string; what: string; page: string; label: string }[] = [
  { feature: "Projects", what: "Connect a database once and keep its domains, saved queries, and custom functions in one project folder.", page: "installation", label: "Installation" },
  { feature: "Domains and modes", what: "A project holds domains of two modes: oQuery domains for the metadata model, and SQL domains for plain tables.", page: "environment", label: "Environment" },
  { feature: "Metadata diagram", what: "Edit entities, fields, and relations. Schema mismatches with the database are highlighted in the entity editor.", page: "engine", label: "Query engine" },
  { feature: "Data sources", what: "Browse connections, tables, and schema, and preview the first rows of a table.", page: "features", label: "Features" },
  { feature: "Editor", what: "Write OQuery text with completions, validation, folding, and inline results.", page: "editor", label: "Editor" },
  { feature: "Select", what: "Project fields, follow relations, filter, sort, and page.", page: "editor-select", label: "Select" },
  { feature: "Insert, Update, Delete", what: "Change rows with a Where-scoped statement. Deletes preview the rows they remove first.", page: "editor-delete", label: "Delete" },
  { feature: "DataResult grid", what: "Sort, filter, page, resize, and edit rows. Work on selected rows with Compare, Explore, and Delete.", page: "dataresult", label: "DataResult" },
  { feature: "Saved queries", what: "Keep a named query in the Saved tab of the entity list, stored in the project.", page: "editor", label: "Editor" },
  { feature: "Custom functions", what: "Define functions for calculations and filters. Custom functions are shared by all projects; built-in functions are read-only.", page: "architecture", label: "Architecture" },
  { feature: "AI assistant", what: "Ask a question in the Playground's assistant panel. The panel can be collapsed to widen the editor.", page: "overview", label: "Overview" },
];

export default function FeaturesPage() {
  return (
    <>
      <p>
        The Studio has one workspace with a project, a mode, and a domain at the top. The table lists its main features and
        the page that documents each one.
      </p>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Feature</th><th scope="col">What it does</th><th scope="col">Read</th></tr>
        </thead>
        <tbody>
          {FEATURES.map((item) => (
            <tr key={item.feature}>
              <td>{item.feature}</td>
              <td>{item.what}</td>
              <td><Link to={docPagePath(item.page)}>{item.label}</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Modes</h2>
      <p>
        <strong>oQuery</strong> mode is the default. Metadata shows entities and relations, and the Playground runs OQuery text.
        <strong> SQL</strong> mode works on the database directly: Metadata shows the schema diagram, and the Playground runs SQL
        statements. The two modes keep separate text in the Playground for the current session.
      </p>
    </>
  );
}
