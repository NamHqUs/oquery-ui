# Analytics removal

Status: removed. Open Query does not support usage analytics or an admin dashboard.

## Architecture

- Removed the `/admin` frontend page, reports, filters, CSV exports, and admin API client.
- Removed `/analytics/admin/*` API endpoints, admin-token authorization, request
  collection, flush service, analytics DTOs, repository contract, and the dedicated
  Postgres storage project.
- Removed analytics options, configuration fallback, dependency injection, and
  middleware wiring. Old environment variables cannot re-enable collection.
- Removed consent prompts, footer settings, browser preference handling, and
  `X-Analytics-Consent` / `X-Client-Page` request headers. No replacement tracking
  path or background processing is introduced.
- `/admin` now follows the standard unknown-route redirect to the homepage.
- Privacy and Terms remain general service pages. The privacy notice no longer
  promises optional collection or analytics retention.

## Preserved behavior

The existing `oquery_uid` section-cookie mechanism used by saved-data services is
unchanged and independent of analytics consent. Desktop API-token authorization
also remains unchanged. Verification found a pre-existing hardcoded section ID;
see [testing feedback](analytics-testing-feedback.md) for the resulting test failures.

Legacy local/session storage entries are ignored. Existing analytics tables are
not dropped automatically; removing deployed secrets, rewrite rules, and stored
analytics is an operator responsibility. See [deployment notes](../frontend/deploy.md).
