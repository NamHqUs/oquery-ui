import { useEffect, useState } from "react";
import Icon from "../shared/icon/icon";
import { requestQueryResultFromText, type QueryResult } from "../../services/dynamic-query-service";
import type { LookupTarget } from "./lookup-projection";
import "./lookup-column-picker.css";

export const LOOKUP_PAGE_SIZE = 10;

type LookupColumnPickerProps = {
  projectId: string;
  domainId: string;
  fkColumn: string;
  target: LookupTarget;
  // Result columns already attached through this relation, such as School.Name. They are shown as added.
  attachedColumns: string[];
  onPick: (column: string) => void;
  onClose: () => void;
};

type LookupState = { status: "loading" } | { status: "ready"; result: QueryResult } | { status: "failed"; error: string };

export default function LookupColumnPicker({ projectId, domainId, fkColumn, target, attachedColumns, onPick, onClose }: LookupColumnPickerProps) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LookupState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    requestQueryResultFromText(`${target.refEntity}: *`, projectId, domainId, page, LOOKUP_PAGE_SIZE, controller.signal)
      .then((result) => setState({ status: "ready", result }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: "failed", error: error instanceof Error ? error.message : "Unable to load the lookup entity." });
      });
    return () => controller.abort();
  }, [projectId, domainId, target.refEntity, page]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const result = state.status === "ready" ? state.result : null;
  // A negative total means the server stopped counting, so the next page exists when this one is full.
  const hasNext = result
    ? result.totalRecords < 0 ? result.rows.length === LOOKUP_PAGE_SIZE : page * LOOKUP_PAGE_SIZE < result.totalRecords
    : false;
  const title = `${target.refEntity} via ${fkColumn}`;

  return (
    <div className="lookup-picker-backdrop" onMouseDown={onClose}>
      <div className="lookup-picker" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="lookup-picker-head">
          <div>
            <span className="lookup-picker-kicker">LOOKUP · {target.relationName}</span>
            <h3>{title}</h3>
          </div>
          <button type="button" className="lookup-picker-close" onClick={onClose} aria-label="Close lookup">
            <Icon name="close" size={12} />
          </button>
        </header>
        <p className="lookup-picker-hint">Choose columns to add to the query as <code>{target.relationName}.&lt;column&gt;</code> next to {fkColumn}. The popup stays open, so you can add several.</p>
        {state.status === "loading" && <p className="lookup-picker-message" role="status">Loading {target.refEntity}…</p>}
        {state.status === "failed" && <p className="lookup-picker-message error" role="alert">{state.error}</p>}
        {result && (
          <div className="lookup-picker-body">
            <table className="lookup-picker-table">
              <thead>
                <tr>{result.columns.map((column) => {
                  const added = attachedColumns.includes(`${target.relationName}.${column}`);
                  return (
                    <th key={column}>
                      <button
                        type="button"
                        className={added ? "lookup-picker-attach is-added" : "lookup-picker-attach"}
                        onClick={() => onPick(column)}
                        disabled={added}
                        title={added ? `${target.relationName}.${column} is already in the query` : `Add ${target.relationName}.${column} next to ${fkColumn}`}
                      >
                        <span>{column}</span>
                        <span className="lookup-picker-attach-hint">{added ? "✓ added" : `+ ${target.relationName}.${column}`}</span>
                      </button>
                    </th>
                  );
                })}</tr>
              </thead>
              <tbody>
                {result.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>{row.map((value, columnIndex) => <td key={columnIndex} title={value ?? undefined}>{value}</td>)}</tr>
                ))}
                {result.rows.length === 0 && <tr><td colSpan={Math.max(result.columns.length, 1)} className="is-empty">No records in {target.refEntity}.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <footer className="lookup-picker-pager">
          <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || state.status === "loading"}>Previous</button>
          <span>Page {page}{result && result.totalRecords >= 0 ? ` of ${Math.max(1, Math.ceil(result.totalRecords / LOOKUP_PAGE_SIZE))}` : ""}</span>
          <button type="button" onClick={() => setPage((current) => current + 1)} disabled={!hasNext || state.status === "loading"}>Next</button>
        </footer>
      </div>
    </div>
  );
}
