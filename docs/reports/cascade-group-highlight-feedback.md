# Cascade relation tree: group highlight feedback

## Decision

- The badge shows the entity total (for example `Claims` = 678) on every path to that entity.
- Hovering a path highlights every Relation Tree row of the same entity.
- The tooltip names the other paths: `Same records also under: …`.
- Clicking any path loads the entity's full record set, so no path shows 0 records by mistake.
- The earlier "visited = 0" design was reverted.

## Changes

- `grid-delete-tree.ts`: `pathsByEntity`, `recordKeysOf`, and `groupTooltip` drive the count, tooltip, hover, and records load.
- `result-grid.css`: removed `.is-visited`; kept `.is-linked` for the group highlight.
- `grid-delete-preview.spec.ts`: the visited test was rewritten for the group behavior.
- `docs/design/result-grid-redesign.md`: the Relation Tree bullet now describes the new behavior.
- Header renamed from "Deletion Plan" to "Explore Relations" (`grid-delete-preview.ts`).
- Root grid selection button icon changed from `trash` to `explore-data` (`grid-toolbar.ts`). The icon is registered in `grid-dom.ts` `ICONS`, which the grid uses; `icon.tsx` also has a copy.
- The button label stays "Delete (N)" because only the icon was requested.

## Testing

- `npx vitest run src/components/oquery-editor/result-grid`: 96/96 passed.
- `npx vite build`: passed.
- `npx vitest run src/components/oquery-editor`: the 22 failures match a clean `HEAD` run exactly (`oquery-language`, `oquery-editor`, `oquery-inline-result`: Monaco, CSS-color, and mock issues that predate this change).
- Not yet checked in the browser: the Open Query playground with the `Sellers › Visits › Claims` and `Sellers › Policies › Claims` paths.

## Developer notes

- Records for an entity are the deduplicated union of `keys` across its paths. The server marks each record `New` on exactly one path, so this matches the entity total.
- Records of a repeated path load the full entity set, so the Records grid shows the same rows as the first path.
