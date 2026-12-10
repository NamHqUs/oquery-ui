# Function Definition Changes

## Changes

- Selected custom functions show the Delete action with its trash icon immediately before New in the detail header.
- Built-in functions remain read-only; custom definitions without optional `canDelete` metadata are treated consistently with the function list.
- Create, edit, and delete operations remain in memory until Files > Save; the Files badge reflects the unsaved Function Definitions area.
- Files > Save commits the staged operations. Reload or confirmed navigation discards them, and successful operations are removed from the pending queue so retries do not repeat them.
- Saves are no longer throttled after completion; the in-flight guard and saved-content fingerprint still avoid duplicate submissions while allowing a quick subsequent save of changed content.

## Validation

- Focused Function Definitions and File-menu tests — 5 files, 11 tests passed, including staged create/edit/delete and immediate subsequent saves.
- `npm run build` — passed; Vite reported a large-chunk warning.
- `git -c core.whitespace=cr-at-eol diff --check` — passed.
