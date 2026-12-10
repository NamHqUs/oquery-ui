# Teal theme update - testing feedback

## Changes

- Replaced purple-hued frontend colors and SVG branding accents with teal.
- Kept scrollbar colors neutral charcoal rather than teal.
- Kept metadata and wizard card surfaces neutral charcoal rather than teal.
- Step 1 source cards show the table/view icon before the name, omit the entity subtitle,
  and align the checkbox to the right.
- Selected-source cards show an entity label only when it differs from the table name.
- Step 2 entity rows use a transparent surface with only a bottom border; field chips are
  transparent, with dark neutral backgrounds on editable field-name and relation inputs.
  Entity-name inputs remain transparent.
- Metadata and Entity Definition header bars use shorter heights and dark neutral
  backgrounds instead of teal; the Entity Definition content is darker than its header.
- Updated the OQuery keyword highlight color and related theme documentation.
- Updated the expected editor-highlight color in its focused test.

## Verification

- Frontend production build: passed. Vite reports its existing large-chunk warning.
- Focused grid-highlight tests: 2 passed.
- Purple-hue scan across frontend CSS, TypeScript, SVG, and HTML: 0 remaining.
- Full Vitest suite: 508 passed, 45 failed, and 2 errors across 5 failing files. Failures include Monaco/jsdom `CSS.escape` errors and unrelated API/editor assertions.
- `git diff --check`: passed.
