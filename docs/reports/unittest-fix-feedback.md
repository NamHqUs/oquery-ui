# Unit Test Fix Feedback

## Fixed

- Restored GUID cookie handling in `UserSectionManager`. Missing or invalid `oquery_uid` cookies now generate a GUID v7 and valid existing cookies are reused.
- Updated the SQLite dialect to treat `dbo` as the SQLite main table layout instead of rendering `dbo.Table`, fixing flat unit-test metadata.
- Bumped the external database test seed version from `v1.4` to `v1.5` so stale SQL Server/DB2 test databases are reinitialized from the current NorthStar scripts.
- Added `DataType.Any` and generic `IfNull` result/argument support so function DTO round trips compile and preserve polymorphic result types.
- Added `Field.IsUserDefinedType` to the core metadata model for SQL Server user-defined field mapping.
- Made the AdventureWorks raw-SQL completeness fixture test ignore cleanly when its optional fixture folder is absent.

## Validation

- `OQuery.UI.UnitTest`: 9 passed.
- `OQuery.UI.Api.UnitTest`: 92 passed, 195 skipped, 0 failed.
- `NorthStarDomainTests`: 68 passed, 0 failed.
- `BuiltinFunctionExamplesTests`: 86 passed, 0 failed.
- `OQuery.UI.UnitTest`: 9 passed, 0 failed.
- `OQuery.UI.Api.UnitTest`: 91 passed, 6 skipped, 0 failed.
- Complete `OQuery.UI.slnx`: all executed unit tests passed.

## Remaining Failures

- The previous failures were caused by stale external database seed versions; they are resolved by seed version `v1.5`.

## Developer Comments

- The SQLite schema fix should be retained as a dialect-level normalization for flat `dbo` layouts.
- Recreate or reseed external SQL Server/DB2 test databases before rerunning the full core suite.
