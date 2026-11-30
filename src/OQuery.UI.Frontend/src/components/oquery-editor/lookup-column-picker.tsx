import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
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
  const [search, setSearch] = useState("");
  const [state, setState] = useState<LookupState>({ status: "loading" });
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    searchRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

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

  const handleKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
    if (event.key === "Tab") {
      const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(":is(button:not(:disabled), input)") ?? []);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!dialogRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        first?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  const result = state.status === "ready" ? state.result : null;
  // A negative total means the server stopped counting, so the next page exists when this one is full.
  const hasNext = result
    ? result.totalRecords < 0 ? result.rows.length === LOOKUP_PAGE_SIZE : page * LOOKUP_PAGE_SIZE < result.totalRecords
    : false;
  const title = `${target.refEntity} via ${fkColumn}`;
  const matchingColumns = result?.columns.filter((column) => column.toLocaleLowerCase().includes(search.toLocaleLowerCase())) ?? [];
  const addedCount = result?.columns.filter((column) => attachedColumns.includes(`${target.relationName}.${column}`)).length ?? 0;

  return (
    <div className="lookup-picker-backdrop" onMouseDown={onClose}>
      <div ref={dialogRef} className="lookup-picker" role="dialog" aria-modal="true" aria-label={title} onKeyDown={handleKey} onMouseDown={(event) => event.stopPropagation()}>
        <header className="lookup-picker-head">
          <div>
            <span className="lookup-picker-kicker">LOOKUP · {target.relationName}</span>
            <h3>{title}</h3>
          </div>
          <button type="button" className="lookup-picker-close" onClick={onClose} aria-label="Close lookup">
            <Icon name="close" size={12} />
          </button>
        </header>
        <p className="lookup-picker-hint">Add related fields next to <code>{fkColumn}</code>. Browse the preview below; keep adding without closing.</p>
        <div className="lookup-picker-toolbar">
          <input ref={searchRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a field to add…" aria-label="Find lookup fields" />
          <span>{addedCount} added</span>
        </div>
        {result && (
          <div className="lookup-picker-fields" aria-label="Available lookup fields">
            {matchingColumns.map((column) => {
              const expression = `${target.relationName}.${column}`;
              const added = attachedColumns.includes(expression);
              return (
                <button type="button" key={column} disabled={added} className={added ? "is-added" : ""} onClick={() => onPick(column)} aria-label={added ? `${expression} already added` : `Add ${expression}`} title={expression}>
                  <span aria-hidden="true">{added ? "✓" : "+"}</span> {column}
                </button>
              );
            })}
            {!matchingColumns.length && <span className="lookup-picker-message">No matching fields.</span>}
          </div>
        )}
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
                        aria-label={added ? `${target.relationName}.${column} already added from preview` : `Add ${target.relationName}.${column} from preview`}
                        title={added ? `${target.relationName}.${column} is already in the query` : `Add ${target.relationName}.${column} next to ${fkColumn}`}
                      >
                        <span>{column}</span>
                        <span className="lookup-picker-attach-hint">{added ? "✓ added" : "+ Add field"}</span>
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
          <span className="lookup-picker-preview-label">Preview · {LOOKUP_PAGE_SIZE} rows per page</span>
          <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || state.status === "loading"}>Previous</button>
          <span>Page {page}{result && result.totalRecords >= 0 ? ` of ${Math.max(1, Math.ceil(result.totalRecords / LOOKUP_PAGE_SIZE))}` : ""}</span>
          <button type="button" onClick={() => setPage((current) => current + 1)} disabled={!hasNext || state.status === "loading"}>Next</button>
          <button type="button" onClick={onClose} className="lookup-picker-done">Done</button>
        </footer>
      </div>
    </div>
  );
}
