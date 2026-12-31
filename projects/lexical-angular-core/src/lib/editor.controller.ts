import { signal } from '@angular/core';
import {
  $createParagraphNode,
  $getSelection,
  $getRoot,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_EDITOR,
  createEditor,
  IS_BOLD,
  IS_CODE,
  IS_ITALIC,
  IS_STRIKETHROUGH,
  IS_UNDERLINE,
  LineBreakNode,
  ParagraphNode,
  RootNode,
  TabNode,
  TextNode,
  type AnyLexicalCommand,
  type BaseSelection,
  type CommandListener,
  type CommandListenerPriority,
  type CommandListenerPriorityBefore,
  type CommandPayloadArgs,
  type CommandPayloadType,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  type LexicalNodeConfig,
  type SerializedEditorState,
} from 'lexical';
import { $generateHtmlFromNodes, $generateNodesFromDOM } from '@lexical/html';
import {
  $isTableNode,
  TableCellNode,
  TableNode,
  TableRowNode,
  registerTablePlugin,
  registerTableSelectionObserver,
} from '@lexical/table';
import { $isCalloutNode, CalloutNode } from './nodes/callout';
import {
  $isCollapsibleContainerNode,
  CollapsibleContainerNode,
  CollapsibleTitleNode,
} from './nodes/collapsible';
import { EmbedNode } from './nodes/embed';
import { ImageNode } from './nodes/image';
import { registerCollapsibleCommands } from './commands';
import {
  $isHeadingNode,
  $isQuoteNode,
  HeadingNode,
  QuoteNode,
  registerRichText,
} from '@lexical/rich-text';
import { $isListNode, ListItemNode, ListNode, registerList } from '@lexical/list';
import {
  type LinkAttributes,
  registerLink,
  AutoLinkNode,
  $isLinkNode,
  LinkNode,
} from '@lexical/link';
import { namedSignals } from '@lexical/extension';
import { CodeHighlightNode, CodeNode } from '@lexical/code';
import { createEmptyHistoryState, registerHistory, type HistoryState } from '@lexical/history';
import DOMPurify from 'dompurify';

/**
 * Tag applied to updates this library originates (mount seeding, `setHtml`
 * imports). The update listener uses it to tell library-internal commits
 * apart from genuine content edits, so the forms layer never echoes an
 * import back as a user change.
 * @internal
 */
const INTERNAL_TAG = 'la-internal';

/** Default undo/redo merge window (ms): edits closer together merge into one entry. */
const DEFAULT_HISTORY_DELAY = 500;

/** Marks computed from text formats at the selection anchor. */
const FORMAT_MARKS: ReadonlyArray<readonly [number, string]> = [
  [IS_BOLD, 'bold'],
  [IS_ITALIC, 'italic'],
  [IS_UNDERLINE, 'underline'],
  [IS_STRIKETHROUGH, 'strikethrough'],
  [IS_CODE, 'code'],
];

/** The node set every editor gets, before consumer `config.nodes`. */
const DEFAULT_NODES: readonly LexicalNodeConfig[] = [
  RootNode,
  ParagraphNode,
  TextNode,
  LineBreakNode,
  TabNode,
  // Rich-text block nodes ship from `@lexical/rich-text` (there are no
  // separate `@lexical/headings` / `@lexical/quote` packages).
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  LinkNode,
  AutoLinkNode,
  CodeNode,
  CodeHighlightNode,
  // Structured content (M2): tables. The commands and the transforms that
  // keep Table > Row > Cell invariants are registered on mount.
  TableNode,
  TableRowNode,
  TableCellNode,
  // Structured content (M2): callouts and collapsible sections. The
  // TOGGLE_COLLAPSIBLE_COMMAND handler is registered on mount.
  CalloutNode,
  CollapsibleContainerNode,
  CollapsibleTitleNode,
  // Structured content (M2): embedded resources. Both are block-level void
  // decorators whose src/url is scheme-gated at import and at DOM write
  // (see nodes/url.ts); setHtml additionally lets <iframe> through
  // DOMPurify so embeds round-trip the forms value.
  ImageNode,
  EmbedNode,
];

const EMPTY_MARKS: ReadonlySet<string> = new Set();

/** Configuration for a {@link LaEditorController}. */
export interface LaEditorConfig {
  /**
   * Extra Lexical node classes to register alongside the built-in set
   * (rich text, tables, callouts, collapsibles, images, embeds — the
   * built-ins need no registration). Fixed at editor construction:
   * Lexical has no runtime node registration, so this must be known before
   * the controller is created.
   */
  readonly nodes?: readonly LexicalNodeConfig[];
  /**
   * Extra plugins to register on mount (e.g. `registerAutoLink`-style
   * behaviour, syntax highlighters, collaboration). Each receives the editor
   * and may return a disposer that runs on {@link LaEditorController.destroy}.
   */
  readonly plugins?: ReadonlyArray<(editor: LexicalEditor) => (() => void) | void>;
  /**
   * Undo/redo merge window in milliseconds: consecutive edits closer together
   * than this merge into a single undo entry. Defaults to 500.
   */
  readonly historyDelay?: number;
}

/** Payload of {@link LaEditorController.onUpdate}. */
export interface LaEditorUpdate {
  /** Serialized HTML of the new content. */
  readonly html: string;
  /** Plain-text content of the new state. */
  readonly text: string;
}

/**
 * Headless controller owning a Lexical editor and bridging its state into
 * Angular signals.
 *
 * The controller is framework-light (no injection context required) so it can
 * be constructed, mounted and destroyed manually — the `<la-editor>` component
 * is a thin lifecycle wrapper around it. All Lexical work happens outside
 * `NgZone`; signal writes drive change detection under `OnPush` + zoneless.
 *
 * Lifecycle: `new LaEditorController(config)` → `mount(element)` → … →
 * `destroy()`.
 */
export class LaEditorController {
  /** The underlying Lexical editor (escape hatch). */
  readonly editor: LexicalEditor;

  /** Reactive HTML serialization of the content. */
  readonly html = signal('');
  /** Reactive plain-text content. Paragraphs are joined with `\n\n`. */
  readonly text = signal('');
  /**
   * Reactive JSON serialization (legacy form) of the content. Populated on
   * mount and updated only on commits that actually change content —
   * selection-only commits skip it, so caret movement never churns JSON
   * consumers.
   */
  readonly json = signal<SerializedEditorState | null>(null);
  /**
   * Marks active at the selection anchor: text formats (`bold`, `italic`,
   * `underline`, `strikethrough`, `code`), block context (`heading`, `quote`,
   * `list`, `table`, `callout`, `collapsible`) and `link`. Only re-set when
   * the set actually changes, so selection-only commits don't thrash
   * consumers.
   */
  readonly activeMarks = signal<ReadonlySet<string>>(EMPTY_MARKS);
  /** Whether an undo entry is available. */
  readonly canUndo = signal(false);
  /** Whether a redo entry is available. */
  readonly canRedo = signal(false);

  /**
   * Invoked after every commit that changes content and was *not* originated
   * by this library (seeding / `setHtml` are tagged internal). The
   * `<la-editor>` component uses it to feed `ControlValueAccessor.onChange`
   * without echoing programmatic imports back into the forms layer.
   */
  onUpdate?: (update: LaEditorUpdate) => void;

  private readonly config: LaEditorConfig;
  private readonly historyState: HistoryState;
  private readonly disposers: Array<() => void> = [];
  private readonly commandDisposers: Array<() => void> = [];
  private unregisterUpdateListener: (() => void) | undefined;
  private destroyed = false;

  constructor(config: LaEditorConfig = {}) {
    this.config = config;
    this.historyState = createEmptyHistoryState();
    this.editor = createEditor({
      namespace: 'lexical-angular',
      nodes: [...DEFAULT_NODES, ...(config.nodes ?? [])],
      onError: (error) => console.error('[@npeersab/lexical-angular]', error),
    });
  }

  /**
   * Attach the editor to a `contenteditable` host element and start the state
   * bridge. Idempotent; no-ops after {@link destroy}.
   */
  mount(host: HTMLElement): void {
    if (this.destroyed || this.unregisterUpdateListener !== undefined) {
      return;
    }

    // Attach the root FIRST. `setRootElement` commits a reconcile pass that
    // carries no user content; registering the update listener after it keeps
    // that pass from reaching the forms layer as a spurious empty edit (and
    // keeps mount-time internals off the public `onUpdate` channel).
    this.editor.setRootElement(host);

    // Register the listener BEFORE the seed update, so the seeding commit
    // populates the signals by code ordering — an M0 finding: seeding before
    // registration left the first signal value to the mercy of a later async
    // reconcile.
    this.unregisterUpdateListener = this.editor.registerUpdateListener(
      ({ editorState, dirtyLeaves, dirtyElements, tags }) => {
        editorState.read(
          () => {
            const contentChanged = dirtyLeaves.size > 0 || dirtyElements.size > 0;
            // Selection-only commits (caret moves, focus) are frequent:
            // re-resolving activeMarks is cheap and must run for them, but
            // full-document serialization is O(document) and must not.
            if (contentChanged) {
              const html = $generateHtmlFromNodes(this.editor, null);
              const text = $getRoot().getTextContent();
              this.html.set(html);
              this.text.set(text);
              this.json.set(editorState.toJSON());
              // Only genuine content edits reach the forms layer: internal
              // updates (seeding, setHtml) are tagged, and selection-only
              // commits carry no dirty nodes.
              if (!tags.has(INTERNAL_TAG) && this.onUpdate !== undefined) {
                this.onUpdate({ html, text });
              }
            }
            this.updateActiveMarks($getSelection());
          },
          { editor: this.editor },
        );
      },
    );

    // `registerLink` supplies the link command layer: the TOGGLE_LINK_COMMAND
    // handler (string / `{url, ...attributes}` / `null` payload shapes) plus
    // `$linkNodeTransform` (node-structure maintenance: block lifting,
    // adjacent-link merging, caret restoration). In 0.54 it takes an extension
    // signal store — `namedSignals` builds one in a line; the store is static
    // here (no runtime reconfiguration), and the store's paste-URL-wrapping
    // effect stays dormant because `validateUrl` defaults to undefined. Link
    // *nodes* were already in DEFAULT_NODES (HTML import/export).
    // `LinkConfig` is not re-exported from the package index, so the config
    // shape `registerLink` consumes is mirrored here — a shape change fails
    // this assignment at compile time.
    const linkDefaults: {
      validateUrl: undefined | ((url: string) => boolean);
      attributes: undefined | LinkAttributes;
    } = { validateUrl: undefined, attributes: undefined };
    this.disposers.push(registerLink(this.editor, namedSignals(linkDefaults)));

    // `registerRichText` supplies the mutation-command layer (M0 finding #2:
    // without it, intercepted keystrokes dispatch into the void) plus the
    // paste/cut handlers. `registerList` adds the list commands and
    // transforms. History is wired through the primitive with an
    // `onHistoryStateChange` callback feeding the canUndo/canRedo signals.
    this.disposers.push(registerRichText(this.editor));
    this.disposers.push(registerList(this.editor));
    // Structured content (M2): the table command layer (`INSERT_TABLE_COMMAND`,
    // table-aware clipboard handling) plus the transforms that keep the
    // Table > Row > Cell invariants intact (padding ragged rows, unwrapping
    // misplaced cells). Requires the table nodes — they are in DEFAULT_NODES.
    this.disposers.push(registerTablePlugin(this.editor));
    // Structured content (M2): the table selection observer — the second
    // half of @lexical/table's contract (registerTablePlugin's docstring
    // pairs them): per-table TableSelection, cell navigation (Tab moves to
    // the adjacent cell), drag selection and the selection highlight sync.
    // Lazily attaches per table node, so registering pre-root is safe.
    this.disposers.push(registerTableSelectionObserver(this.editor));
    // Structured content (M2): the built-in collapsible commands
    // (TOGGLE_COLLAPSIBLE_COMMAND).
    this.disposers.push(registerCollapsibleCommands(this.editor));
    this.disposers.push(
      registerHistory(
        this.editor,
        this.historyState,
        this.config.historyDelay ?? DEFAULT_HISTORY_DELAY,
        undefined,
        (state) => {
          this.canUndo.set(state.undoStack.length > 0);
          this.canRedo.set(state.redoStack.length > 0);
        },
      ),
    );
    for (const plugin of this.config.plugins ?? []) {
      const dispose = plugin(this.editor);
      if (dispose !== undefined) {
        this.disposers.push(dispose);
      }
    }

    // A root with no children is not Lexical's canonical empty document (M0
    // finding #1): seed the single empty paragraph. Discrete so it flushes
    // synchronously inside mount() — signals are live before mount() returns.
    // Flush first so the seed can never share a commit with a pre-mount
    // consumer update (a coalesced commit's tags are cumulative, which would
    // misclassify the consumer's edit as internal), and tag it so the seed
    // itself never echoes into the forms layer.
    this.flushPendingUpdates();
    this.editor.update(
      () => {
        const root = $getRoot();
        if (root.getChildrenSize() === 0) {
          root.append($createParagraphNode());
        }
      },
      { discrete: true, tag: INTERNAL_TAG },
    );
    // Re-base undo/redo on the seeded document explicitly. The history plugin
    // happens to leave the stacks empty here (its `current` entry is still
    // null, so the seed yields no undo entry), but relying on that is fragile
    // — make the baseline explicit.
    this.resetHistory();

    // Guarantee the signals reflect the current state even if no commit fired
    // above (e.g. content imported before mount, whose reconcile the listener
    // never saw). Signal writes skip equal values, so this is a no-op in the
    // common path where the seed commit already populated everything.
    this.syncSignals();
  }

  /**
   * Detach the editor, unregister all listeners and run every plugin
   * disposer. Idempotent. The editor instance remains usable rootless (e.g.
   * for JSON exports) but no longer updates signals.
   */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.unregisterUpdateListener?.();
    this.unregisterUpdateListener = undefined;
    for (const dispose of this.disposers) {
      dispose();
    }
    this.disposers.length = 0;
    for (const dispose of this.commandDisposers) {
      dispose();
    }
    this.commandDisposers.length = 0;
    this.editor.setRootElement(null);
    this.onUpdate = undefined;
    // Derived state must not outlive the editor: a consumer still holding the
    // controller must not see stale undo availability.
    this.canUndo.set(false);
    this.canRedo.set(false);
  }

  /**
   * Replace the editor content with HTML.
   *
   * Security boundary: the HTML is sanitized with DOMPurify first (strips
   * scripts, event-handler attributes and dangerous URI schemes such as
   * `javascript:`; `iframe` is explicitly added so {@link EmbedNode}
   * embeds round-trip — its `srcdoc` stays stripped), then imported
   * through `$generateNodesFromDOM`, which only materializes registered
   * node types. Resource URLs (`<img src>`, `<iframe src>`) are validated
   * again at the node importer — the paste/drop path does not pass through
   * DOMPurify, so those importers are the gate there (plan §8). The import
   * runs as a single discrete (synchronously flushed, internally tagged)
   * update after {@link flushPendingUpdates}, so it can never share a
   * commit with a pending consumer update and never echoes back through
   * {@link LaEditorController.onUpdate}. A load is not an edit: undo/redo
   * is re-based on the imported document afterwards.
   */
  setHtml(html: string): void {
    // SSR / no-DOM guard. `DOMParser` is the capability this method fundamentally
    // needs (parse HTML → DOM nodes for `$generateNodesFromDOM`), and it is the
    // first thing that is absent in a bare-Node server context — where
    // `DOMPurify.sanitize` is also not a function. Fail loudly and actionably
    // instead of with a cryptic `TypeError`/`ReferenceError`. `<la-editor>` never
    // hits this on the server (it buffers pre-mount values); a standalone
    // controller calling `setHtml` off-DOM gets this message.
    if (typeof DOMParser === 'undefined') {
      throw new Error(
        '[@npeersab/lexical-angular] setHtml() requires a DOM environment ' +
          '(`DOMParser` is unavailable), so HTML cannot be sanitized and imported. ' +
          'This usually means the call is running on the server. <la-editor> buffers ' +
          'values written before mount instead — see the SSR section of the README.',
      );
    }
    this.flushPendingUpdates();
    const clean = DOMPurify.sanitize(html, { ADD_TAGS: ['iframe'] });
    const dom = new DOMParser().parseFromString(clean, 'text/html');
    this.editor.update(
      () => {
        const nodes = $generateNodesFromDOM(this.editor, dom);
        const root = $getRoot();
        root.clear();
        for (const node of nodes) {
          root.append(node);
        }
        // Keep the document canonical even when the import produced nothing.
        if (root.getChildrenSize() === 0) {
          root.append($createParagraphNode());
        }
      },
      { discrete: true, tag: INTERNAL_TAG },
    );
    // A load is not an edit. Reset undo/redo so the imported document becomes
    // the new baseline: the first user edit is undoable back TO it, and Undo
    // immediately after loading is a no-op instead of wiping the document (and
    // writing the empty state back through onChange). `registerHistory` does
    // not recognise INTERNAL_TAG, so without this the import itself lands on
    // the undo stack baselined on the mount seed.
    this.resetHistory();
  }

  /**
   * Re-base undo/redo on the current editor state and clear both stacks.
   * Mirrors the history plugin's internal `clearHistory`, but re-bases
   * `current` to the *post-load* state (not `null`) so the next genuine edit
   * is undoable back to the loaded document rather than past it.
   */
  private resetHistory(): void {
    this.historyState.undoStack.length = 0;
    this.historyState.redoStack.length = 0;
    this.historyState.current = {
      editor: this.editor,
      editorState: this.editor.getEditorState(),
    };
    this.canUndo.set(false);
    this.canRedo.set(false);
  }

  /**
   * Commit any pending (not-yet-flushed) editor state on its own.
   *
   * Lexical's `$beginUpdate` reuses an existing pending editor state even for
   * discrete updates, and a commit's `tags` are cumulative across everything
   * coalesced into it. Without this, a discrete internal import would
   * coalesce with a pending consumer `update()` and the import's
   * INTERNAL_TAG would silently swallow the consumer's genuine edit from
   * `onUpdate`. When nothing is pending the no-op is completely free: no
   * commit fires and the cloned pending state is discarded with tags cleared.
   */
  private flushPendingUpdates(): void {
    this.editor.update(() => {}, { discrete: true });
  }

  /**
   * Dispatch a Lexical command (e.g. `FORMAT_TEXT_COMMAND`, `UNDO_COMMAND`,
   * `INSERT_ORDERED_LIST_COMMAND`). Mirrors `editor.dispatchCommand`,
   * including its payload typing: void commands take an optional `undefined`.
   *
   * Returns whether any handler consumed the command.
   */
  exec<TCommand extends AnyLexicalCommand>(
    command: TCommand,
    ...payload: CommandPayloadArgs<CommandPayloadType<TCommand>>
  ): boolean {
    return this.editor.dispatchCommand(command, ...payload);
  }

  /**
   * The command registry: register a handler for a built-in or custom command
   * on this controller's editor. Unlike nodes (fixed at editor construction),
   * commands can be registered at any time — including before `mount` — and
   * every registration is unregistered automatically on {@link destroy}.
   *
   * The returned function unregisters the handler early; it is idempotent.
   * Calls after {@link destroy} are ignored (a no-op disposer is returned),
   * mirroring the controller's post-destroy safety elsewhere.
   *
   * @example
   * ```ts
   * const off = controller.registerCommand(MY_COMMAND, payload => {
   *   // ...payload is typed from the command...
   *   return true;
   * }, COMMAND_PRIORITY_EDITOR);
   * ```
   */
  registerCommand<TPayload>(
    command: LexicalCommand<TPayload>,
    listener: CommandListener<TPayload>,
    priority: CommandListenerPriority | CommandListenerPriorityBefore = COMMAND_PRIORITY_EDITOR,
  ): () => void {
    if (this.destroyed) {
      return () => {};
    }
    const unregister = this.editor.registerCommand(command, listener, priority);
    this.commandDisposers.push(unregister);
    return () => {
      const index = this.commandDisposers.indexOf(unregister);
      if (index !== -1) {
        this.commandDisposers.splice(index, 1);
      }
      unregister();
    };
  }

  /** Wrap `editor.update` for programmatic content changes. */
  update(fn: () => void): void {
    this.editor.update(fn);
  }

  /** Wrap `editor.read` for read-scope queries outside an update. */
  read<T>(fn: () => T): T {
    return this.editor.read(fn);
  }

  /**
   * Push the current editor state into the signals. Idempotent: Angular
   * signals skip equal-value writes, and {@link updateActiveMarks} has its own
   * content guard, so repeated calls cause no consumer churn.
   */
  private syncSignals(): void {
    this.editor.read(() => {
      this.html.set($generateHtmlFromNodes(this.editor, null));
      this.text.set($getRoot().getTextContent());
      this.updateActiveMarks($getSelection());
      this.json.set(this.editor.getEditorState().toJSON());
    });
  }

  /**
   * Recompute {@link activeMarks} from the current selection. Only writes the
   * signal when the set actually changed — selection-only commits are frequent
   * (caret moves commit too) and must not churn consumers.
   */
  private updateActiveMarks(selection: BaseSelection | null): void {
    const marks = new Set<string>();
    if ($isRangeSelection(selection)) {
      const anchor = selection.anchor.getNode();
      if ($isTextNode(anchor)) {
        const format = anchor.getFormat();
        for (const [bit, mark] of FORMAT_MARKS) {
          if ((format & bit) !== 0) {
            marks.add(mark);
          }
        }
      }
      let ancestor: LexicalNode | null = $isElementNode(anchor) ? anchor : anchor.getParent();
      while (ancestor !== null) {
        if ($isHeadingNode(ancestor)) {
          marks.add('heading');
        } else if ($isQuoteNode(ancestor)) {
          marks.add('quote');
        } else if ($isListNode(ancestor)) {
          marks.add('list');
        } else if ($isLinkNode(ancestor)) {
          marks.add('link');
        } else if ($isTableNode(ancestor)) {
          marks.add('table');
        } else if ($isCalloutNode(ancestor)) {
          marks.add('callout');
        } else if ($isCollapsibleContainerNode(ancestor)) {
          marks.add('collapsible');
        }
        ancestor = ancestor.getParent();
      }
    }

    const previous = this.activeMarks();
    if (previous.size !== marks.size || ![...marks].every((mark) => previous.has(mark))) {
      this.activeMarks.set(marks);
    }
  }
}
