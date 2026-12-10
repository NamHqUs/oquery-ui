import Icon from "../../shared/icon/icon";
import { isSameSchema } from "../domain-model";
import type { DatabaseRelationship } from "../domain-wizard/wizard-draft";
import type { DatabaseTableOption } from "./entity-definition";
import "./db-table-details.css";

type DbTableDetailsProps = {
  table: DatabaseTableOption | undefined;
  // Null while the schema loads or when it failed; foreign keys are then not shown.
  relationships: DatabaseRelationship[] | null;
};

// Read-only DbTable view used by the SQL workspace in place of the oQuery entity editor.
// SQL relations are shown by their key columns only; relation names are not used in SQL mode.
export default function DbTableDetails({ table, relationships }: DbTableDetailsProps) {
  if (!table) {
    return <div className="db-table-details-empty">Select a table to see its columns and keys.</div>;
  }
  const outgoing = (relationships ?? []).filter((item) => item.sourceTable === table.name && isSameSchema(item.sourceSchema, table.schema));
  const incoming = (relationships ?? []).filter((item) => item.targetTable === table.name && isSameSchema(item.targetSchema, table.schema));
  return <div className="db-table-details">
    <div className="db-table-details-meta">
      <span><Icon name="database" size={14} /> {table.schema || "dbo"}.{table.name}</span>
      <span>{table.isView ? "View" : "Table"}</span>
      <span>{table.columns.length} columns</span>
    </div>
    <section aria-label="Columns">
      <h4>Columns</h4>
      <table className="db-table-details-grid">
        <thead><tr><th>Name</th><th>Type</th><th>Nullable</th><th>Key</th><th>Default</th></tr></thead>
        <tbody>
          {table.columns.map((column) => <tr key={column.name}>
            <td>{column.name}</td>
            <td>{column.dataType || ""}</td>
            <td>{column.isNullable ? "Yes" : "No"}</td>
            <td>{column.isPrimaryKey ? "PK" : ""}{column.isIdentity ? " identity" : ""}</td>
            <td>{column.defaultExpression || ""}</td>
          </tr>)}
        </tbody>
      </table>
    </section>
    <section aria-label="Foreign keys">
      <h4>Foreign keys</h4>
      {outgoing.length === 0 && incoming.length === 0 && <p className="db-table-details-muted">{relationships === null ? "Relationship metadata is not available." : "No foreign keys."}</p>}
      <ul className="db-table-details-keys">
        {outgoing.map((item) => <li key={`out-${item.name}`}>({item.sourceColumns.join(", ")}) → {item.targetTable}({item.targetColumns.join(", ")})</li>)}
        {incoming.map((item) => <li key={`in-${item.name}`}>{item.sourceTable}({item.sourceColumns.join(", ")}) → ({item.targetColumns.join(", ")})</li>)}
      </ul>
    </section>
  </div>;
}
