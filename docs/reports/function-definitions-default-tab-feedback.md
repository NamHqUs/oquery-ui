# Function Definitions Default Tab

## Change

- The Builtin tab is selected when the Function Definitions page is opened, including while definitions are loading.
- Selecting a function later still switches to the tab containing that function.

## Validation

- `npx vitest run src/components/function-definition/function-list/function-list.spec.tsx` — 1 file, 3 tests passed.
- `npm run build` — passed; Vite reported its existing large-chunk warning.
- `git diff --check` — passed.
