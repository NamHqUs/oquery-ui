// Public entry point of the inline result grid. The implementation lives in ./result-grid; see docs/design/result-grid-redesign.md.
export type {
  InlineAttachOptions,
  InlineCellChange,
  InlineGridOptions,
  InlineLookupDrawer,
  InlineLookupOptions,
  InlineRelationPicker,
  InlineQueryResult,
  InlineResultMode,
  InlineResultView,
  InlineRowSelection,
  InlineSqlSource,
} from "./result-grid/grid-types";
export { buildInlineResultView, setInlineResultLoading } from "./result-grid/grid-view";
export { clearInlineChanges, forgetInlineScroll, hasInlineChanges, restoreInlineScroll } from "./result-grid/grid-state";
export { nextGridSorts } from "./result-grid/grid-sort";
export { fittedColumnWidth } from "./result-grid/grid-widths";
export { RELATION_COLORS } from "./result-grid/grid-table";
export { INLINE_HEAD_HEIGHT, INLINE_ROW_HEIGHT } from "./result-grid/grid-layout";
