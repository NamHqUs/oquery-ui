# Add record form: test feedback

## Verified

### Datetime insert regression

- The Sellers form inserted the supplied record successfully in the browser; the refreshed grid shows it as ID 99 with HireDate `2026-12-16`. The database column stores a date, so the grid shows midnight.
- `grid-add-record.spec.ts`: 13 tests passed. `npx vite build` passed with CSS minification and chunk-size warnings.
- The original open page retained the old frontend code; a fresh page loaded the fix.

| Check | Result |
|---|---|
| `ProjectServiceTests` (`src/OQuery.UI.Api.UnitTest`), includes `CreateFromDatabaseDerivesRequiredDefaultsIdentityAndNumericKind` | 10/10 pass |
| `grid-add-record.spec.ts` (required split, defaults, validation, insert text) | 12/12 pass |
| `wizard-draft.spec.ts` (wizard derives `isRequired` from NOT NULL, default, and identity columns; Sellers-style table) | 32/32 pass across wizard and add-record specs; `vite build` passes |
| `npx vite build` (`src/OQuery.UI.Frontend`) | Builds |
| Type check of changed files (ad-hoc `tsc`, no project tsconfig) | No errors in `grid-add-record*.ts`, `grid-types.ts`, grid menu, grid view, grid state, detail section |
| Backend metadata | Committed in `oquery` submodule (`0df84b5`) |

### Redesign round (lookup drawer, pick mode, layout)

| Check | Result |
|---|---|
| `lookup-drawer.spec.ts`, `oquery-inline-result.spec.ts` (pick-mode row click, lookup height cap, "at least as tall" overlay), `grid-add-record.spec.ts` (line-break rule) | New tests pass; the lookup overlay height test passes again after restoring `minHeight` in `grid-view.ts` |
| Full focused run, 77 tests | 14 fail. All 14 are in the clean `HEAD` baseline failure list (ResizeObserver stubs, Monaco/jsdom, CSS string checks), so none are caused by this change |
| `npx vite build` | Builds |

Environmental baseline failures are the same at `HEAD` and with this change. Do not treat them as regressions.

Known pre-existing type errors remain in `oquery-inline-zones.ts` (`cached`, `collapseGrainOf`) and `playground.tsx` (Redux thunk typing). They are not from this change.

## Not yet verified

- The SQL Server catalog query (`defaultConstraints.definition`, `columns.is_identity`) has not run against a live database.
- The UI has not been run in a browser. Layout, the lookup picker, and the insert round trip are untested.
- Re-running the full .NET solution build is blocked while `OQuery.UI.Api` (PID 41928) holds its output DLLs.

## Manual test script

1. Re-create a domain from a SQL Server database. Confirm `isRequired`, `isIdentity`, and `numericKind` are set on fields (for example, `User.Name` NOT NULL, `User.Id` identity).
2. Open a grid for `User` and choose `...` > **Add new...**. The form opens under the grid with no popup. The header shows the entity name, and **Insert** sits in the detail head. The head keeps its height when the bottom splitter is dragged; it must not squeeze. The grid toolbar has no search box.
3. Check the **Required** section lists only NOT NULL fields without defaults. The **Optional** section lists the rest. Click each group heading to collapse and expand it (`aria-expanded` toggles). The "Blank saves NULL" note appears once, at the top of the body.
4. Submit with a required field blank. Expect the field to highlight and the status line to show an error. Nothing is sent.
5. Enter a non-number in a number field. Expect a validation error.
6. Click the lookup icon on a foreign-key field. The lookup opens as a drawer over the master grid. The detail-top splitter must still move while the drawer is open. Clicking a cell picks its row and closes the drawer. The field then becomes read-only and shows `<key> - <clicked cell value>`, for example `2 - Bob`. The key is what gets inserted. In pick mode there are no checkboxes and no attach controls.
6a. Enter `12.5` in an integer-only field, a value with a line break, and a blank required field. Each must be rejected in the browser, and no request must reach the server.
7. Submit a valid row. Expect a success notice and a refreshed grid. The form stays open with cleared inputs.
8. Submit with every field blank. Expect "Enter a value for at least one field." The client check must stop the request before it is sent.

## Number types

Recommendation: keep one `DataType.Number` and add `NumericKind` (`None`, `Integer`, `Decimal`, `Float`) on `Field`. This is already implemented. Reasons:

- Function definitions and `ResultGridService` switch on `DataType.Number`. Adding `Integer`, `Decimal`, and `Float` members would break those switches and every consumer.
- The grain only affects validation and input behavior, not SQL generation.
- `IsNumber()` should be a helper on `DataType` (or on `Field`) so callers ask "is this numeric" in one place. It is not yet added.

Trade-off: a separate `DataType` per grain would make the type self-describing, but it forces every numeric case in the engine to handle four types. `NumericKind` keeps the engine unchanged.

## Open questions

- Should the lookup picker load all rows or page them? The current design pages through `requestLookupRows`.
- Should blank optional fields with a database default be omitted from the insert (current) or sent as `DEFAULT`?
