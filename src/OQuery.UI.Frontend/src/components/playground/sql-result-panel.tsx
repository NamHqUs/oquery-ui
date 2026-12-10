import { useEffect, useRef } from "react";
import type { SqlQueryResultJson } from "../../services/dynamic-query-service";
import "./sql-result-panel.css";

export type SqlRunState = {
  status: "running" | "succeeded" | "failed";
  statement: string;
  result?: SqlQueryResultJson;
  error?: string;
  // The tab that ran the statement, the run's unique id, and the statement's last line, where its result is shown.
  tabId: string;
  runId: number;
  anchorLine: number;
};

/** Plain result grid for SQL mode. It shows raw cell values only: no lookups, filters, sorts, or paging. */
export default function SqlResultPanel({ run, onClose }: { run: SqlRunState; onClose?: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // Monaco captures the pointer on mousedown in its ancestors and swallows the click, so close on a native
  // mousedown listener on the button itself, which runs before Monaco's listener. Keyboard activation still uses onClick.
  useEffect(() => {
    const button = closeRef.current;
    if (!button || !onClose) return;
    const closeOnMouseDown = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    button.addEventListener("mousedown", closeOnMouseDown);
    return () => button.removeEventListener("mousedown", closeOnMouseDown);
  }, [onClose]);
  const closeButton = onClose && (
    <button
      ref={closeRef}
      type="button"
      className="sql-result-close"
      aria-label="Close result"
      title="Close result"
      onClick={(event) => { if (event.detail === 0) onClose(); }}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </svg>
    </button>
  );
  if (run.status === "running") return <section className="sql-result-panel" aria-label="SQL result"><div className="sql-result-header"><p className="sql-result-message">Running...</p>{closeButton}</div></section>;
  if (run.status === "failed") return <section className="sql-result-panel" aria-label="SQL result"><div className="sql-result-header"><p className="sql-result-message sql-result-error" role="alert">{run.error}</p>{closeButton}</div></section>;

  const result = run.result;
  if (!result) return null;
  const hasColumns = result.columns.length > 0;
  const rowCount = `${result.rows.length} row${result.rows.length === 1 ? "" : "s"}`;
  const message = hasColumns
    ? result.truncated ? `Showing the top ${result.rowLimit} rows.` : `${rowCount} returned.`
    : `${result.recordsAffected} row${result.recordsAffected === 1 ? "" : "s"} affected.`;

  return (
    <section className="sql-result-panel" aria-label="SQL result">
      <div className="sql-result-header">
        <p className="sql-result-message">{message}</p>
        {closeButton}
      </div>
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
