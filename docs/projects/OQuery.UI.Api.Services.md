# OQuery.UI API services and implementation guidance

## Scope

The implementation lives in `src/OQuery.UI/Services`, `src/OQuery.UI/Application`,
and `src/OQuery.UI/Operations`. Services coordinate contracts, repositories,
and the OQuery core engine. Database connection services, metadata, function
definitions, playgrounds, saved queries, and result-grid mutations live here.
Dialect discovery is registered in `src/OQuery.UI.Api/DialectModules.cs`.

## Before changing code

- Trace the incoming contract, repository interface, controller caller, and
  core OQuery API before changing a service method.
- Search provider-selection and operator/function registration paths before
  changing SQL generation.
- Read nearby exception handling and logging patterns.

## Generating code

- Keep orchestration in services and query compilation/execution in OQuery
  core; do not duplicate the engine.
- Preserve section/user isolation and configured storage-provider behavior.
- Validate input at the service boundary and return explicit errors using the
  established project conventions.
- Do not catch broad exceptions or convert failures into empty successful
  responses.
- Keep services testable through the existing interfaces and dependency
  injection.

## Validation

Run `dotnet build .\src\OQuery.UI.slnx`.
