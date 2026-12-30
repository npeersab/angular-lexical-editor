/*
 * Public API Surface of @npeersab/lexical-angular
 */

export * from './lib/editor.controller';
export * from './lib/lexical-editor';
export * from './lib/commands';
export * from './lib/nodes/callout';
export * from './lib/nodes/collapsible';
export * from './lib/nodes/embed';
export * from './lib/nodes/image';
// The resource URL policy is public: consumers building custom resource
// nodes (config.nodes) should reuse the library's security posture instead
// of re-implementing it.
export { isSafeResourceUrl, setSafeResourceSrc } from './lib/nodes/url';

// Structured content (M2): tables. The library registers the table node set
// and command layer by default; these re-exports keep consumers on a single
// import surface (`@lexical/table` remains a peer dependency either way).
// The selection-based row/column utilities are the headless-friendly API —
// they operate on the current selection and need no DOM references.
export {
  $createTableNodeWithDimensions,
  $deleteTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $insertTableColumnAtSelection,
  $insertTableRowAtSelection,
  $mergeCells,
  $unmergeCell,
  INSERT_TABLE_COMMAND,
  TableCellHeaderStates,
  TableCellNode,
  TableNode,
  TableRowNode,
  type InsertTableCommandPayload,
} from '@lexical/table';
