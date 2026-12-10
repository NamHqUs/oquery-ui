# File Menu Change Badges

## Behavior

- The Files menu shows a badge for unsaved Metadata, Function Definitions, and Playground areas.
- The count tracks distinct areas, so it ranges from 0 to 3 even if multiple Metadata pages are dirty.
- The Save menu item shows the same count while changes are pending.

## Validation

- `npx vitest run src/components/main-layout/main-layout-top-nav.spec.tsx` — 1 test passed.
- `npm run build` — passed; Vite reported its existing large-chunk warning.
- `git -c core.whitespace=cr-at-eol diff --check` — passed.
