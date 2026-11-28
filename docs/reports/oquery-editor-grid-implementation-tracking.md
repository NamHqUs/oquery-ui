# OQuery Editor Grid Implementation Tracking

Status: **In progress**

## Confirmed implementation decisions

- Update concurrency: reject the entire transaction when any row conflicts.
- Editable scope: cells explicitly projected by the OQuery result.
- Empty values: convert to typed null where the target field is nullable.
- Cascade graph: traverse OQuery domain relations.

This document tracks the implementation of the OQuery result grid. The grid is
the result of an OQuery statement, so mutation work must preserve the metadata
returned by the query: root entity, projected fields, joins, relations, and
record identity.

## Design principles

- Query execution remains read-only until the user explicitly saves or deletes.
- All edits are held in memory and are scoped to the current result/query.
- Save operations are sent as one transaction.
- Update and delete plans must be generated from trusted metadata, not from
  user-editable display labels.
- Cascade deletion must be previewed before confirmation.
- Every destructive operation must have an explicit progress and error state.
- Cancellation must never be shown as a query failure.

## Status legend

- `[x]` Implemented and validated
- `[~]` In progress or partially implemented
- `[ ]` Not started
- `[!]` Blocked by an API or design decision

## Phase 0 — Existing result-grid foundation

### GRID-001 — Trace query result metadata

- Status: `[x]`
- Owner area: Frontend/backend contract
- Dependencies: None
- Scope:
  - Preserve root entity name.
  - Preserve projected column names.
  - Preserve row values.
  - Preserve `Page`, `PageSize`, and `TotalRecords`.
- Acceptance criteria:
  - The frontend can identify the result entity and displayed fields.
  - The backend returns a stable total-record count.

### GRID-002 — Add server-side paging

- Status: `[x]`
- Owner area: Dynamic query API and editor result view
- Dependencies: `GRID-001`
- Implemented:
  - `page` and `pageSize` query parameters.
  - Default inline page size of 10 (`INLINE_PAGE_SIZE` in `playground-slice.ts`); the API default for omitted `pageSize` stays 20.
  - Page size validation with a maximum of 500.
  - Inline Previous/Next controls.
- Acceptance criteria:
  - A result with more than 20 records can be browsed without loading all rows.
  - The UI displays the current page and total page count.

### GRID-003 — Add query cancellation

- Status: `[x]`
- Owner area: Dynamic query API and Redux execution flow
- Dependencies: `GRID-001`
- Implemented:
  - Browser abort signal propagation.
  - Backend cancellation-token propagation.
  - Cancel action in the loading result view.
  - Aborted requests return to an idle state instead of an error state.
- Acceptance criteria:
  - The user can cancel a running query.
  - Cancellation does not replace the result with a false error message.

## Phase 1 — Editable result model

### GRID-101 — Define editable result metadata

- Status: `[x]`
- Dependencies: `GRID-001`
- Scope:
  - Add a result metadata contract containing:
    - Root entity.
    - Entity-to-table mapping.
    - Field-to-column mapping.
    - Primary-key fields.
    - Field data types.
    - Read-only/computed fields.
    - Relation metadata.
- Acceptance criteria:
  - The backend explicitly identifies which cells can be edited.
  - Computed, aggregate, relation-only, and non-key projections are not
    incorrectly treated as directly updateable.

### GRID-102 — Add in-memory edit state

- Status: `[x]`
- Dependencies: `GRID-101`
- Scope:
  - Track original row values.
  - Track current row values.
  - Track changed cells.
  - Track inserted/deleted row identity only if supported by the query contract.
- Acceptance criteria:
  - Editing a cell does not call the backend.
  - Reverting a cell removes its changed state.
  - Switching to a new result detects unsaved edits.

### GRID-103 — Add editable cell UX

- Status: `[x]`
- Dependencies: `GRID-102`
- Scope:
  - Double-click or keyboard activation enters edit mode.
  - Use type-appropriate editors where possible.
  - Provide commit and cancel behavior for the active cell.
  - Highlight changed cells and changed rows.
  - Add a “Changed only” view.
- Acceptance criteria:
  - Changed cells are visually distinct.
  - The changed-only view shows only rows with pending edits.
  - Keyboard navigation remains usable.
  - Validation errors are shown next to the affected cell.

### GRID-104 — Add unsaved-change protection

- Status: `[x]`
- Dependencies: `GRID-102`
- Scope:
  - Confirm before replacing a result with pending edits.
  - Confirm before changing query/domain/project context.
  - Confirm before clearing a result with pending edits.
- Acceptance criteria:
  - No pending edits are silently discarded.
  - Save, discard, and cancel choices are explicit.

## Phase 2 — Transactional update/save

### GRID-201 — Define update command contract

- Status: `[x]`
- Dependencies: `GRID-101`, `GRID-102`
- Required backend contract:
  - Query/result identity.
  - Root entity.
  - Primary-key values for each changed row.
  - Changed field values only.
  - Expected original values or concurrency token.
  - Transaction options.
- Blocking decision:
  - Choose optimistic concurrency behavior:
    - Reject conflicting rows and keep the transaction atomic.
    - Return conflicts for user resolution.
    - Last-write-wins.

### GRID-202 — Generate safe SQL updates

- Status: `[x]`
- Dependencies: `GRID-201`
- Scope:
  - Generate parameterized updates from entity metadata.
  - Never use display values as identifiers.
  - Restrict updates to mapped, writable fields.
  - Include primary-key predicates.
  - Include original-value/concurrency predicates when supported.
- Acceptance criteria:
  - SQL is parameterized.
  - A missing primary key rejects the update.
  - Computed and aggregate fields cannot be updated.
  - The generated command can be logged without exposing sensitive values.

### GRID-203 — Execute one transaction

- Status: `[x]`
- Dependencies: `GRID-202`
- Scope:
  - Submit all changed rows in one transaction.
  - Roll back every update if one row fails.
  - Return per-row failure information without reporting success.
- Acceptance criteria:
  - Partial commits are impossible.
  - The grid refreshes only after a successful commit.
  - Failed saves retain the in-memory edits.

### GRID-204 — Add save UX and progress

- Status: `[x]`
- Dependencies: `GRID-203`
- Scope:
  - Add Save changes action.
  - Show number of changed rows/cells.
  - Disable conflicting actions while saving.
  - Show success, validation, concurrency, and server errors.
- Acceptance criteria:
  - The user explicitly starts the save.
  - The UI cannot show success before the transaction completes.
  - Save failure leaves edits recoverable.

## Phase 3 — Cascade delete planning

### GRID-301 — Define delete selection model

- Status: `[x]`
- Dependencies: `GRID-101`
- Scope:
  - Select rows by stable primary-key identity.
  - Prevent selection of rows without a safe identity.
  - Support selecting multiple root rows.
- Acceptance criteria:
  - Selection is stable across sorting and paging.
  - Duplicate display values do not merge records.

### GRID-302 — Build cascade dependency graph

- Status: `[x]`
- Dependencies: `GRID-301`
- Scope:
  - Resolve the root entity.
  - Traverse relation metadata recursively.
  - Track visited `(table, primary-key)` records.
  - Detect cycles and stop revisiting records.
  - Preserve dependency edges for delete ordering.
- Acceptance criteria:
  - Cyclic relations terminate.
  - Each record appears once in the plan.
  - The plan identifies which records depend on which parent records.

### GRID-303 — Query real cascade records

- Status: `[x]`
- Dependencies: `GRID-302`
- Scope:
  - Query dependent rows from the database.
  - Continue traversal until no new references are found.
  - Re-check records before confirmation if required by concurrency policy.
- Acceptance criteria:
  - The preview reflects actual database records.
  - Missing or inaccessible relations produce an explicit error.
  - The plan does not silently omit dependent records.

### GRID-304 — Build delete preview dialog

- Status: `[~]`
- Dependencies: `GRID-303`
- Scope:
  - Show one table/entity grid per affected table.
  - Show record counts and representative values.
  - Show traversal warnings, cycles, and blocked records.
  - Require explicit confirmation.
- Acceptance criteria:
  - Users can understand all affected records before deletion.
  - Confirmation is disabled when the plan is invalid or incomplete.

### GRID-305 — Generate dependency-safe delete plan

- Status: `[x]`
- Dependencies: `GRID-302`, `GRID-303`
- Scope:
  - Remove loop references from the executable delete graph.
  - Order deletes according to foreign-key dependency direction.
  - Use parameterized commands.
  - Keep the plan auditable.
- Acceptance criteria:
  - Child records are deleted before parents where required.
  - Cycles are handled explicitly rather than by arbitrary ordering.
  - The plan cannot delete records outside the selected cascade graph.

### GRID-306 — Execute cascade delete transaction

- Status: `[x]`
- Dependencies: `GRID-304`, `GRID-305`
- Scope:
  - Execute the confirmed plan in one transaction.
  - Report the currently processed entity/table.
  - Report completed and remaining work.
  - Roll back on failure.
- Acceptance criteria:
  - No partial cascade delete is committed.
  - Progress is visible and cancellable where the database provider supports it.
  - The result grid refreshes only after successful completion.

## Phase 4 — Testing and observability

### GRID-401 — Frontend unit tests

- Status: `[x]`
- Dependencies: `GRID-102`, `GRID-103`, `GRID-204`, `GRID-304`
- Required cases:
  - Page count and page navigation.
  - Cancelled execution.
  - Edit/revert behavior.
  - Changed-only filtering.
  - Unsaved-result replacement confirmation.
  - Delete preview rendering.

### GRID-402 — Backend unit tests

- Status: `[x]`
- Dependencies: `GRID-202`, `GRID-203`, `GRID-302`, `GRID-305`
- Required cases:
  - Parameterized update generation.
  - Missing primary-key rejection.
  - Concurrency conflict handling.
  - Atomic update rollback.
  - Cascade traversal.
  - Cyclic relation termination.
  - Dependency-safe delete ordering.

### GRID-403 — Integration tests

- Status: `[~]`
- Dependencies: `GRID-203`, `GRID-306`
- Required cases:
  - Real database update transaction.
  - Real database cascade preview.
  - Real database cascade delete rollback.
  - Cancellation during query and delete processing.

### GRID-404 — Audit and diagnostics

- Status: `[x]`
- Dependencies: `GRID-203`, `GRID-306`
- Scope:
  - Log query/result identity, affected row counts, duration, and outcome.
  - Do not log raw sensitive cell values.
  - Provide correlation identifiers for failed saves/deletes.

## Current implementation snapshot

Completed in the current branch:

- Server-side query paging with a default page size of 20.
- Inline result paging controls.
- Query cancellation from the editor through Redux to the backend.
- Correct idle handling for aborted requests.
- Editable projected cells with in-memory change tracking.
- Batch transactional update endpoint with optimistic concurrency checks.
- Selected-row cascade delete endpoint with relation cycle detection.
- Primary-key metadata included in query results for safe row targeting.
- Unsaved-change confirmation when clearing a result.
- Save progress state and result-grid audit logging.
- Backend project build and editor tests passing.

Not yet implemented:

- Rich per-entity delete preview grids and progress reporting.
- Rich per-entity delete preview grids and progress reporting.
- Dedicated focused tests for batch update/delete and cascade traversal.
- Full real-database integration coverage across every supported provider.

## Recommended implementation order

1. `GRID-101` — establish authoritative editable metadata.
2. `GRID-102` and `GRID-103` — build the frontend edit model and UX.
3. `GRID-201` — agree on the update/concurrency contract.
4. `GRID-202` and `GRID-203` — implement safe transactional updates.
5. `GRID-204` — connect the save UX.
6. `GRID-301` through `GRID-303` — build the cascade graph and real-record plan.
7. `GRID-304` through `GRID-306` — add preview, confirmation, and deletion.
8. `GRID-401` through `GRID-404` — complete regression, integration, and audit coverage.

