import {
  $findMatchingParent,
  $getSelection,
  $isNodeSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_EDITOR,
  createCommand,
  type LexicalCommand,
  type LexicalEditor,
} from 'lexical';

import { $isCollapsibleContainerNode, type CollapsibleContainerNode } from './nodes/collapsible';

/**
 * Toggles the open/closed state of the collapsible section containing the
 * current selection — a range selection's anchor, or (for a node selection)
 * the first selected node's nearest container. A no-op (`false`) when the
 * selection is not inside a collapsible.
 *
 * Registered by default on every editor the controller mounts; dispatch it
 * through `LaEditorController.exec(TOGGLE_COLLAPSIBLE_COMMAND)`.
 */
export const TOGGLE_COLLAPSIBLE_COMMAND: LexicalCommand<void> = createCommand(
  'TOGGLE_COLLAPSIBLE_COMMAND',
);

/**
 * Registers the library's built-in collapsible commands on the editor.
 * @returns a disposer (the controller runs it on destroy).
 */
export function registerCollapsibleCommands(editor: LexicalEditor): () => void {
  return editor.registerCommand(
    TOGGLE_COLLAPSIBLE_COMMAND,
    () => {
      const selection = $getSelection();
      let container: CollapsibleContainerNode | null = null;
      if ($isRangeSelection(selection)) {
        // $findMatchingParent includes the anchor node itself, so a selection
        // anchored on the container (or on its title) toggles it too.
        container = $findMatchingParent(selection.anchor.getNode(), $isCollapsibleContainerNode);
      } else if ($isNodeSelection(selection)) {
        for (const node of selection.getNodes()) {
          const found = $findMatchingParent(node, $isCollapsibleContainerNode);
          if (found !== null) {
            container = found;
            break;
          }
        }
      }
      if (container === null) {
        return false;
      }
      container.setOpen(!container.getOpen());
      return true;
    },
    COMMAND_PRIORITY_EDITOR,
  );
}
