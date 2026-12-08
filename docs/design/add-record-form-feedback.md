# Add record form: test feedback

## Verified

| Check | Result |
|---|---|
| `ProjectServiceTests` (`src/OQuery.UI.Api.UnitTest`), includes `CreateFromDatabaseDerivesRequiredDefaultsIdentityAndNumericKind` | 10/10 pass |
| `grid-add-record.spec.ts` (required split, defaults, validation, insert text) | 12/12 pass |
| `npx vite build` (`src/OQuery.UI.Frontend`) | Builds |
| Type check of changed files (ad-hoc `tsc`, no project tsconfig) | No errors in `grid-add-record*.ts`, `grid-types.ts`, grid menu, grid view, grid state, detail section |
| Backend metadata | Committed in `oquery` submodule (`0df84b5`) |

Known pre-existing type errors remain in `oquery-inline-zones.ts` (`cached`, `collapseGrainOf`) and `playground.tsx` (Redux thunk typing). They are not from this change.

## Not yet verified

- The SQL Server catalog query (`defaultConstraints.definition`, `columns.is_identity`) has not run against a live database.
- The UI has not been run in a browser. Layout, the lookup picker, and the insert round trip are untested.
- Re-running the full .NET solution build is blocked while `OQuery.UI.Api` (PID 41928) holds its output DLLs.

## Manual test script

1. Re-create a domain from a SQL Server database. Confirm `isRequired`, `hasDefault`, `isIdentity`, and `numericKind` are set on fields (for example, `User.Name` NOT NULL, `User.Id` identity).
2. Open a grid for `User` and choose `...` > **Add new...**. A form opens under the grid, with no popup. Explore relations and compare close it.
3. Check the **Required** section lists only NOT NULL fields without defaults. The **Optional** section lists the rest.
4. Submit with a required field blank. Expect the field to highlight and the status line to show an error. Nothing is sent.
5. Enter a non-number in a number field. Expect a validation error.
6. Use a foreign-key lookup button. Expect an inline picker. Choosing a row fills the key field.
7. Submit a valid row. Expect a success notice and a refreshed grid. The form stays open with cleared inputs.
8. Submit with every field blank. Expect "Enter a value for at least one field."

## Number types

Recommendation: keep one `DataType.Number` and add `NumericKind` (`None`, `Integer`, `Decimal`, `Float`) on `Field`. This is already implemented. Reasons:

- Function definitions and `ResultGridService` switch on `DataType.Number`. Adding `Integer`, `Decimal`, and `Float` members would break those switches and every consumer.
- The grain only affects validation and input behavior, not SQL generation.
- `IsNumber()` should be a helper on `DataType` (or on `Field`) so callers ask "is this numeric" in one place. It is not yet added.

Trade-off: a separate `DataType` per grain would make the type self-describing, but it forces every numeric case in the engine to handle four types. `NumericKind` keeps the engine unchanged.

## Open questions

- Should the lookup picker load all rows or page them? The current design pages through `requestLookupRows`.
- Should blank optional fields with a database default be omitted from the insert (current) or sent as `DEFAULT`?
