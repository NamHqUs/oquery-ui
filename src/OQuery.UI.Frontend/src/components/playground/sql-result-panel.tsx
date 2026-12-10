import type { SqlQueryResultJson } from "../../services/dynamic-query-service";
import "./sql-result-panel.css";

export type SqlRunState = {
  status: "idle" | "running" | "succeeded" | "failed";
  statement: string;
  result?: SqlQueryResultJson;
  error?: string;
  // The tab that ran the statement, the run's sequence number, and the statement's last line, where its result is shown.
  tabId?: string;
  runId?: number;
  anchorLine?: number;
};

/** Plain result grid for SQL mode. It shows raw cell values only: no lookups, filters, sorts, or paging. */
export default function SqlResultPanel({ run }: { run: SqlRunState }) {
  if (run.status === "idle") return null;
  if (run.status === "running") return <section className="sql-result-panel" aria-label="SQL result"><p className="sql-result-message">Running...</p></section>;
  if (run.status === "failed") return <section className="sql-result-panel" aria-label="SQL result"><p className="sql-result-message sql-result-error" role="alert">{run.error}</p></section>;

  const result = run.result;
  if (!result) return null;
  const hasColumns = result.columns.length > 0;
  const rowCount = `${result.rows.length} row${result.rows.length === 1 ? "" : "s"}`;
  const message = hasColumns
    ? result.truncated ? `Showing the top ${result.rowLimit} rows.` : `${rowCount} returned.`
    : `${result.recordsAffected} row${result.recordsAffected === 1 ? "" : "s"} affected.`;

  return (
    <section className="sql-result-panel" aria-label="SQL result">
      <p className="sql-result-message">{message}</p>
      {hasColumns && (
        <div className="sql-result-scroll">
          <table className="sql-result-grid">
            <thead>
              <tr>{result.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr>
            </thead>
            <tbody>
              {result.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className={cell === null ? "sql-result-null" : undefined}>{cell ?? "NULL"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
