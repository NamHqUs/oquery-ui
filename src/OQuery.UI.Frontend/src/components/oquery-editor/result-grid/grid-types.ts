import type { GridSort, QueryResult, QueryStatementJson } from "../../../services/dynamic-query-service";
import type { LookupTarget } from "../lookup-projection";
import type { LookupRowsQuery } from "../lookup-drawer";
import type { GroupedBuilder } from "./grouped-builder";
import type { InlineDeletePreview } from "./grid-delete-preview";
import type { AddRecordField, AddRecordValues } from "./grid-add-record";

// The OQuery text a run executed. Its SQL and OQuery views are generated only when the user opens them.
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
  // The OQuery text the grid posts back for its view (the statement with filters and sorts, no paging).
  oqueryText?: string | null;
  oqueryLoading?: boolean;
  error: string;
  selectedQueryText?: string;
  // Set while a column edit reloads. The result then holds the new columns with blank rows, until the response replaces it.
  structurePending?: boolean;
  requestId?: string;
};

export type InlineResultMode = "data" | "sql" | "oquery";
export type InlineTextMode = Exclude<InlineResultMode, "data">;

export const TEXT_MODE_LABEL: Record<InlineTextMode, string> = { sql: "SQL", oquery: "OQuery" };

// The generated text a text view shows; null in the data view.
export function displayedTextOf(entry: InlineQueryResult, mode: InlineResultMode): string | null {
  if (mode === "sql") return entry.sql;
  if (mode === "oquery") return entry.oqueryText ?? null;
  return null;
}
// openRelations reopens the Relations popup on this view, when the grid has one. The editor calls it after a rebuild that kept the popup open.
export type InlineResultView = { node: HTMLElement; height: number; mainHeight: number; fullMainHeight: number; detailHeight?: number; openRelations?: () => void };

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
// "differences" shows only the columns whose values differ among the selected records; "all" shows every column and highlights the differing ones.
export type CompareMode = "differences" | "all";

export type InlineLookupOptions = {
  targetFor: (column: string) => LookupTarget | null;
  // `keyValue` is the cell's value when the lookup opens from a foreign-key cell (Alt-click); the lookup then filters its ref key to it. Omitted from headers and menus.
  // `color` is the opening column's header color, which its breadcrumb crumb takes.
  onOpen: (column: string, target: LookupTarget, keyValue?: string | null, color?: string) => void;
  // The root column whose lookup drawer is open, highlighted in the header. Its header is the only root control that stays active; clicking it closes the lookup.
  activeColumn?: string;
  onClose: () => void;
};

// The lookup overlays the root grid from under its column header. `height` is the Records grid's height.
export type InlineLookupDrawer = { node: HTMLElement; height: number; rootColumn: string };

// A lookup drawer whose body is capped to the room below its top. The grid builds it after the layout knows that room.
export type InlineLookupDrawerSource = { rootColumn: string; build: (roomHeight: number) => InlineLookupDrawer };

// One row of the relation picker: a field of an entity, or a relation that leads to another entity.
// `expression` is the full dotted path from the grid's context, such as Manager.Department.Name.
export type InlineRelationNode = {
  expression: string;
  label: string;
  kind: "field" | "relation";
  side?: "source" | "target";
  refEntity?: string;
  mapping?: string;
  dataType?: string;
  // A foreign-key field's lookup relation, such as Manager.Department for Manager.DepartmentId.
  // lookupName and lookupRefEntity are its relation name (Department) and the entity it leads to.
  lookupExpression?: string;
  lookupName?: string;
  lookupRefEntity?: string;
};

// The picker's place, kept by the editor so a rebuilt grid reopens the same path.
export type RelationPickerState = { context: string | null };

export type InlineRelationPicker = {
  entityName: string;
  state: RelationPickerState;
  // Rows under a relation path; null lists the root entity's fields and collection relations. Called again when the context changes.
  children: (expression: string | null) => InlineRelationNode[];
  // The header color of the master a relation path belongs to (null is the root). The grid that draws the headers sets it; its breadcrumb crumbs take it.
  colorOf?: (expression: string | null) => string | undefined;
  // The grid's visible columns, in order. The Displayed fields section lists them, and a dropped column takes its position.
  columns: () => string[];
  isAttached: (expression: string) => boolean;
  // The field or count a grid column shows, without its alias. A column with no alias is its own source.
  sourceOf?: (column: string) => string;
  // Writes the staged checks, the displayed order (every checked column, in its new order), and the new names of renamed columns.
  // `builder` is the staged grouping when the popup's custom columns changed; absent when they did not.
  onApply: (changes: { attach: string[]; remove: string[]; order: string[]; aliases?: Record<string, string>; builder?: GroupedBuilder | null }) => boolean | void;
  // The grouped builder's masters. When set, the popup's Custom columns section edits aggregates and computed columns.
  masters?: InlineCollectionMasters;
};

// Column-menu actions of a lookup Records grid: a column of the lookup entity can be added to or removed from the root query.
export type InlineAttachOptions = {
  expressionFor: (column: string) => string;
  isAttached: (expression: string) => boolean;
  onToggle: (expression: string, attached: boolean) => void;
};

// One master header of the grouped builder: the root entity or a flat collection relation, with the fields its display columns
// and aggregates can use. `numeric` marks the fields Sum, Avg, Min, and Max accept.
export type GroupableField = { name: string; numeric: boolean };
export type InlineCollectionMasters = {
  // The root entity's name, which labels the root master.
  entityName: string;
  root: GroupableField[];
  collections: { path: string; fields: GroupableField[] }[];
  // The collection of each result column that its statement projects from, keyed by the column's alias. Undefined when unknown.
  columnOwners?: ReadonlyMap<string, string>;
  builder: GroupedBuilder | null;
  // Receives the whole builder, or null when nothing is grouped. The editor text is not changed.
  onBuilderChange: (builder: GroupedBuilder | null) => void;
  // Collapses a collection to one row per parent with its count, or expands it back to its rows.
  onToggleCollapse: (path: string) => void;
};

// What the Add new... form needs from the zone: the root entity's fields and the insert it runs. onSubmit resolves to an error message, or null on success.
export type InlineAddRecord = {
  entity: string;
  fields: AddRecordField[];
  // Opens the lookup of a foreign-key field in pick mode. The chosen row's key is written to that field.
  openLookup: (fieldName: string) => void;
  onSubmit: (values: AddRecordValues) => Promise<string | null>;
};

export type InlineGridOptions = {
  contextName: string;
  entry: InlineQueryResult;
  // Master headers of the grouped builder. Undefined when the context cannot be grouped (a selected-text run, a lookup, a statement-less result).
  collections?: InlineCollectionMasters;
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
  onDownloadCsv?: () => void | Promise<void>;
  onSaveChanges?: (changes: InlineCellChange[]) => void | Promise<void>;
  onDiscardChanges?: () => void;
  // Explore Relations for the ticked rows. Shows the relations read-only.
  onDeleteRows?: (rows: InlineRowSelection[]) => void;
  // Deletes the ticked rows. `cascade` also removes their related rows; without it, rows that have related rows are refused.
  onDeleteSelectedRows?: (rows: InlineRowSelection[], cascade: boolean) => void;
  onFilterChange?: (filters: Record<string, string>) => void;
  onSortChange?: (sorts: GridSort[]) => void;
  onColumnReorder?: (columns: string[]) => void;
  // A compact grid's title bar: its lead (a lookup's breadcrumb) comes first and its close control last.
  titleBar?: { lead: HTMLElement; onClose: () => void; closeTitle?: string };
  // A lookup's staged column choices are applied by its title bar's close control.
  lookup?: InlineLookupOptions;
  relationPicker?: InlineRelationPicker;
  drawer?: InlineLookupDrawerSource;
  // Pick mode: a row click hands its values to the caller. Checks, editing, and deletes are off, and the lookup is not drilled into.
  // `cell` is the column and text of the clicked cell, which becomes the label shown next to the picked key.
  onPickRow?: (rowValues: Record<string, string | null>, cell: { column: string; value: string | null }) => void;
  // The cascade delete preview under the root grid. Undefined when no delete is being reviewed. It is the Detail Section's Explore Relations panel.
  deletePreview?: InlineDeletePreview;
  // The Add new... form under the root grid. Undefined when the context cannot take inserts (lookup grids, selected-text runs, raw SQL).
  addRecord?: InlineAddRecord;
  // The Detail Section's height the zone keeps for this context. Undefined uses the panel's default.
  detailHeight?: number;
  // Starts a drag of the Detail Section's top edge. The zone moves the boundary between the grid body and the section.
  onDetailResize?: (event: PointerEvent) => void;
  // Closes the Explore Relations panel. Opening Compare calls it, because one Detail Section is open at a time.
  onCloseRelations?: () => void;
  attach?: InlineAttachOptions;
  // The sorts the user has asked for, read when a header is clicked. A reload may not have replaced entry yet.
  currentSorts?: () => GridSort[];
};
