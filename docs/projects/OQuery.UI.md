# OQuery.UI library guidance

## Scope

`src/OQuery.UI` is the reusable backend library. It contains ASP.NET Core
controllers, service implementations, middleware, hosted services, dialect
registration helpers, and embedded-frontend hosting extensions. It does not
own a process entry point.

## Key boundaries

- `Application/Controllers` exposes HTTP endpoints and should remain thin.
- `Application/Middlewares` owns user-section isolation and API exceptions.
- `Services` coordinates repositories and the OQuery core.
- `Operations` contains update and delete planning/execution helpers.
- `Hosting` registers services and serves the optional embedded frontend.
- `Database` registers dialects and connection providers.

## Before changing code

Read the controller, DTO, interface, implementation, repository, and tests for
the affected flow. Preserve section isolation, problem-details responses,
serialization names, transaction behavior, and API route prefixes.

## Validation

Run `dotnet build .\src\OQuery.UI.slnx`, then the focused UI/API unit test
project. Test mutation flows with the seeded SQLite data set when available.
