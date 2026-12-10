# Demo.Contracts project guidance

## Scope

This project defines the UI/demo contracts: DTOs, repository interfaces,
service interfaces, and application abstractions. It targets .NET 10 and
references the OQuery core library through the parent `oquery` submodule.

## Project model

A `ProjectDto` is the unit of metadata. Projects are stored as files only.

```text
projects/{projectId}/
  project.json                  Id, Name, Description, DbConnectionProfile, Connection
  functions/
    CustomFunctions.json        all custom functions of the project
  SqlDomains/
    {domainId}.json             SQL-mode domains (Mode "sql"), one per file
  oQueryDomains/
    {domainId}.json             oQuery-mode domains (Mode "oquery"), one per file
  SavedQueries/
    oQuerySavedQueries.json     all oQuery saved queries of the project
    SqlSavedQueries.json        all SQL saved queries of the project
```

- A domain is identified by its mode and its ID together. `main` can exist in
  both `SqlDomains/` and `oQueryDomains/`; the folder is the mode.
- Creating a project from a database builds two domains, SQL `main` and
  oQuery `main`, with the same entities and relations. They are held in
  memory and written only by Save (Ctrl+S or Files > Save). Save writes only
  domains whose serialized content changed since the last write.
- Legacy layouts (`domains/*.json`, `queries/`, and `{domainId}/playground/`
  folders) are not migrated and are not read. Legacy data is deleted and
  recreated by the user.
- Playground files are planned to be stored per mode and domain:
  `{mode}/{domainId}/playground/`. This is not implemented yet; playgrounds
  still use `{domainId}/playground/`.

## Before changing code

- Read the interface and DTO files in the same namespace before adding a type.
- Search all implementations and consumers of an interface before changing its
  members; update every implementation and test together.
- Check nullable annotations, JSON serialization attributes, and existing
  naming patterns.
- Do not place business logic, database access, ASP.NET controllers, or
  frontend concerns in this project.

## Generating code

- Prefer small, explicit interfaces with dependency-inversion boundaries.
- Keep DTOs serialization-friendly and preserve existing property names.
- Use `IReadOnlyList<T>`/`IReadOnlyCollection<T>` for returned collections when
  callers must not mutate the contract-owned collection.
- Preserve async and cancellation-token conventions used by neighboring APIs.
- Reference core OQuery types only when they are part of the established
  contract; do not duplicate core models.

## Validation

Run `dotnet build .\src\OQuery.UI.slnx` from the UI repository root. If an
interface changes, run the focused UI unit tests and inspect all implementers.
