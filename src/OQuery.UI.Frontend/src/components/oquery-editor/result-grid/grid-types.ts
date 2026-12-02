import type { GridSort, QueryResult, QueryStatementJson } from "../../../services/dynamic-query-service";
import type { LookupTarget } from "../lookup-projection";

// The OQuery text a run executed. Its SQL is generated only when the user opens the SQL view.
export type InlineSqlSource = { text: string; context?: string; columnFilters?: Record<string, string>; sorts?: GridSort[] };

// Inline results are keyed by OQuery context name and stay until cleared or replaced by another run of that context.
// statement is the QueryStatement the run returned; the grid applies its filters, sorts, and paging to a copy of it.
export type InlineQueryResult = {
  status: "loading" | "succeeded" | "failed";
  result: QueryResult | null;
  statement?: QueryStatementJson | null;
  sql: string | null;
  sqlSource?: InlineSqlSource;
  sqlLoading?: boolean;
  error: string;
  selectedQueryText?: string;
};

export type InlineResultMode = "data" | "sql";
export type InlineResultView = { node: HTMLElement; height: number; mainHeight: number; fullMainHeight: number };

// A null value is a database NULL; it is what a Boolean editor's NULL state and a cleared datetime produce.
export type InlineCellChange = {
  rowIndex: number;
  column: string;
  value: string | null;
  originalValue: string | null;
  keyValues: Record<string, string>;
  rowValues: Record<string, string>;
};
export type InlineRowSelection = { rowIndex: number; keyValues: Record<string, string> };

export type InlineLookupOptions = {
  targetFor: (column: string) => LookupTarget | null;
  // `keyValue` is the cell's value when the lookup opens from a foreign-key cell (Alt-click); the lookup then filters its ref key to it. Omitted from headers and menus.
  onOpen: (column: string, target: LookupTarget, keyValue?: string | null) => void;
  // The root column whose lookup drawer is open, highlighted in the header. Its header is the only root control that stays active; clicking it closes the lookup.
  activeColumn?: string;
  onClose: () => void;
};

// The lookup overlays the root grid from under its column header. `height` is the Records grid's height.
export type InlineLookupDrawer = { node: HTMLElement; height: number; rootColumn: string };

// Column-menu actions of a lookup Records grid: a column of the lookup entity can be added to or removed from the root query.
export type InlineAttachOptions = {
  expressionFor: (column: string) => string;
  isAttached: (expression: string) => boolean;
  onToggle: (expression: string, attached: boolean) => void;
};

export type InlineGridOptions = {
  contextName: string;
  entry: InlineQueryResult;
  mode?: InlineResultMode;
  collapsed?: boolean;
  // "full" is an editor result: Data/SQL, clear, editing and selection. "compact" is a lookup's Records grid: editing and selection
  // are enabled only when its save and delete handlers are given.
  variant?: "full" | "compact";
  // Called for any change that needs the grid rebuilt (toggles, edits, selection). The mode is the one to render next.
  onModeChange: (mode: InlineResultMode) => void;
  // Caps the body height set by the editor's splitter. Undefined fits all rows.
  maxBodyHeight?: number;
  onClear?: () => void;
  // Runs the result's context again and resets its filters, sorts, paging, selection, and pending edits.
  onReload?: () => void;
  onCancel?: () => void;
  onPageChange?: (page: number) => void;
  onSaveChanges?: (changes: InlineCellChange[]) => void | Promise<void>;
  onDiscardChanges?: () => void;
  onDeleteRows?: (rows: InlineRowSelection[]) => void;
  onFilterChange?: (filters: Record<string, string>) => void;
  onSortChange?: (sorts: GridSort[]) => void;
  onColumnReorder?: (columns: string[]) => void;
  onRemoveColumn?: (column: string) => void;
  // A compact grid's title bar: its lead (a lookup's breadcrumb) comes first and its close control last.
  titleBar?: { lead: HTMLElement; onClose: () => void };
  // A lookup's staged column choices. While any are pending, the action bar offers the button that attaches them to the root query.
  attachSelection?: { count: number; onApply: () => void };
  lookup?: InlineLookupOptions;
  drawer?: InlineLookupDrawer;
  attach?: InlineAttachOptions;
  // The sorts the user has asked for, read when a header is clicked. A reload may not have replaced entry yet.
  currentSorts?: () => GridSort[];
};
