# Collection `Where` and `Select` (local filter)

Status: Implemented. Filter chains (`Where(...).Count|Sum|Avg|Min|Max`), `Select` with and without group keys, bare filtered fields, the root form, and removal of `CountIf`/`SumIf`/`AvgIf`/`MinIf`/`MaxIf` from user text are in place. Saved queries that use the old text are migrated in the repo's demo fixtures; other saved text that uses the removed names is rejected with a migration message.

## Decisions

| # | Topic | Decision |
| --- | --- | --- |
| 1 | Grouped `Select` output | Row expansion (flat rows, parent fields repeated per group) |
| 2 | Bare primitive after `Where` | Row expansion, one row per matching child |
| 3 | `Where(p).Count()` / `Where(p).Sum(x)` | Not aliases. The `*If` family is removed, so `Where` plus an aggregate is the only form. |
| 4 | Syntax | One consistent form: `Collection.Where(...).Select(...)` and `Collection.Where(...).Aggregate(...)`. Fewer functions to learn. |
| 5 | Removal scope | Hard remove everywhere: engine function catalog, dialect templates, frontend completion and function catalog, docs, reports, and tests. |
| 6 | Saved queries | Not migrated. Saved queries that use `*If` fail to parse after the change. |

Impact (breaking): `CountIf`, `SumIf`, `AvgIf`, `MinIf`, `MaxIf` are removed.
This replaces the compatibility rule in
[FUNCTION-ARGUMENTS.md](D:/SourceCode/Github/public/oquery-ui/oquery/FUNCTION-ARGUMENTS.md)
(section 4), which must be revised in the same change.

Affected files (found by search): engine `OQuery.Core`, `OQuery.Abstracts`,
`OQuery.SqlServer`, `OQuery.Db2`, and unit tests in `OQuery.UnitTest`; frontend
`oquery-completions.ts`, `oquery-inline-zones.ts`, `grouped-builder.ts`,
`grid-statement.ts`, `home-content.ts`, and `builtin-function-catalog.json`;
docs `product-definitions.md`, `studio-guide.md`, `result-grid-redesign.md`,
`bugs-and-improvements.md`, `bug-fix-editor-count-suggestions.md`, and the two
builtin-function reports.

## 1. Problem

Collection aggregates today filter per aggregate. Each `*If` call carries its own
predicate, so one filter cannot be shared by several aggregates or by primitive
fields, and each `*If` produces a separate grouped source:

```text
Sellers: *,
    Members.CountIf(Salary > 120000) HighPaidCount,
    Members.SumIf(Salary, Salary > 120000) HighPaidTotal
```

The filter is repeated, and the engine cannot reason about the filtered set as one
unit.

## 2. Goals

- A single `Where` defines a local filter over a collection. Every projection
  attached to it uses that filter.
- `Select` declares the output shape explicitly. Grouping is written by the user
  (group key list), never inferred by the engine.
- Existing `*If` syntax keeps working and keeps the same SQL.

## 3. Syntax and semantics

| Form | Meaning | SQL shape |
| --- | --- | --- |
| `Members.Where(p).Count()` | Count of matching rows | `COUNT(CASE WHEN p THEN 1 END)` in the grouped source |
| `Members.Where(p).Sum(x)` | Sum of `x` over matching rows | `SUM(CASE WHEN p THEN x END)` |
| `Members.Where(p).Select(Count(), Sum(Salary))` | One group per parent row. Group key list is empty, so aggregates cover the whole filtered set. | Scalar aggregates in the grouped source, one row per parent |
| `Members.Where(p).Select(FirstName, Count(), Sum(Salary))` | Group by `FirstName` inside the filtered set | Grouped source with `GROUP BY FirstName` |
| `Members.Where(p).FirstName` | Primitive field from the filtered rows (see [open decisions](#open-decisions)) | Row-level, depends on decision 2 |
| `Members.Where(p)` alone | Not valid as a projection. A filtered collection must be consumed by `Select` or a function. | Parse error |

Rules:

1. `Where` takes one predicate. Chained `Where` calls combine with `AND`.
2. `Select` with no group key list is a single group. The engine never infers a
   group key from the projection.
3. `Select` with a group key list groups by exactly the listed fields. Every
   non-aggregate item must be in the key list.
4. Predicates are compiled by the existing `WhereVisitor` (fluent path) so the
   text and fluent forms share one predicate pipeline.

## 4. Algorithm

Parse the chain into a `CollectionQuery` node:

```text
CollectionQuery {
    RelationPath      // Members, Orders, Items.Reviews ...
    Filters[]         // from Where, combined with AND
    GroupKeys[]       // from Select, possibly empty
    Projections[]     // aggregates and primitive fields
}
```

Lowering reuses the existing grouped relation source path
(`ApplyGroupedJoinAggregate` in
[QueryCompilationResolver.cs](D:/SourceCode/Github/public/oquery-ui/oquery/src/OQuery.Core/Compilation/Shared/QueryCompilationResolver.cs)):

1. Build the relation join once per `CollectionQuery`.
2. Apply `Filters` as `WHERE` inside the grouped source, before aggregation. This
   is the aggregation barrier already documented in
   [OQUERY-SYNTAX.md](D:/SourceCode/Github/public/oquery-ui/oquery/OQUERY-SYNTAX.md) section 7.
3. Group by the parent relation key plus `GroupKeys`.
4. Join the grouped source back to the parent by relation key.
5. Aggregates over a filtered collection lower to the existing aggregate templates
   with the filter as `CASE WHEN`. No `*If` node remains.

Reuse key: two projections over the same `(RelationPath, Filters, GroupKeys)`
share one grouped source. The key is the canonical text of the predicate, so
`Where(Salary > 120000)` written twice reuses one source.

## 5. Performance

- One grouped source per distinct `(RelationPath, Filters, GroupKeys)`. Multiple
  projections on the same filter do not add joins.
- The filter runs before `GROUP BY`, so only matching child rows are aggregated.
- No engine-side detection of group keys, so the plan is predictable from the
  text.
- Group keys increase output rows per parent. A `Select` with group keys on a
  collection of size N and K distinct keys yields up to K rows per parent
  (see decision 1).

## 6. Architecture and touch points

| Area | Change |
| --- | --- |
| Text parser (`FieldDefinitionParser`, `ConditionDefinitionParser`) | Accept `Path.Where(cond).Select(...)` as a chained collection expression. |
| `QueryCompilationResolver` | Lower `CollectionQuery` to the grouped source. Add reuse key. |
| `WhereVisitor` | Reused for predicate compilation. No new predicate code. |
| `FUNCTION-DEFINITIONS.md` | No new SQL templates. `Where(...).Count()` maps to existing `CountIf`. |
| Dialect packages | No change. Existing `CASE WHEN` templates are reused. |
| Docs | Update OQUERY-SYNTAX.md sections 7-8 and FUNCTION-ARGUMENTS.md section 4 (the `oquery/` folder is a submodule, so commit there). |

## 7. Compatibility

- Breaking: `CountIf`, `SumIf`, `AvgIf`, `MinIf`, `MaxIf` are removed. Saved
  queries that use them fail to parse (decision 6).
- Queries without `*If` and without `Where`/`Select` are unchanged.

## 8. Test plan

- `Where(p).Count()` produces the same results as the removed `CountIf(p)` on every dialect (checked against the old expected values in the existing tests).
- `*If` names are rejected by the parser with a clear error.
- `Select(Count(), Sum(x))` returns one row per parent with the same totals as the
  equivalent `*If` pair.
- `Select(FirstName, Count())` returns one row per `(parent, FirstName)` and
  matches a hand-written group-by on the test database.
- Two projections on the same filter produce one grouped source (SQL assertion).
- Empty filtered set returns `0` for `Count` and `NULL` for `Sum`, `Avg`, `Min`,
  `Max`, consistent with `*If`.
- Non-grouped primitive field alongside an aggregate without a group key is
  rejected with a clear error.

## Open decisions

None. All decisions are listed in [Decisions](#decisions).
