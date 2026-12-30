import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  createCommand,
  IS_BOLD,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalNode,
} from 'lexical';
import { $isLinkNode } from '@lexical/link';
import { $createQuoteContainerNode, QuoteContainerNode } from '@lexical/rich-text';
import { LaEditorController, type LaEditorUpdate } from './editor.controller';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Walk the model and collect every element node's type name. */
function collectElementTypes(controller: LaEditorController): string[] {
  const types: string[] = [];
  controller.read(() => {
    const walk = (node: LexicalNode): void => {
      if ($isElementNode(node)) {
        types.push(node.getType());
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
  });
  return types;
}

/** Find the first LinkNode's URL, if any. */
function findLinkUrl(controller: LaEditorController): string | null {
  const holder: { url: string | null } = { url: null };
  controller.read(() => {
    const walk = (node: LexicalNode): void => {
      if ($isLinkNode(node)) {
        holder.url = node.getURL();
      }
      if ($isElementNode(node)) {
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
  });
  return holder.url;
}

/** Put a real DOM selection at the start of the first paragraph. */
function selectFirstParagraph(host: HTMLElement): void {
  host.focus();
  const paragraphEl = host.querySelector('p');
  if (!paragraphEl) {
    throw new Error('no paragraph rendered');
  }
  const range = document.createRange();
  range.setStart(paragraphEl, 0);
  range.collapse(true);
  const domSelection = window.getSelection();
  domSelection?.removeAllRanges();
  domSelection?.addRange(range);
}

describe('LaEditorController', () => {
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    // historyDelay: 0 makes every change its own undo entry — deterministic specs.
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
  });

  it('seeds the document with a paragraph so it is immediately editable', async () => {
    // A fresh root with no children reconciles to a contenteditable with no
    // block element to place a caret in, which silently swallows the first
    // keystroke (M0 finding #1).
    await tick();

    const { root } = controller.editor.getEditorState().toJSON();
    expect(root.children.length).toBe(1);
    expect(root.children[0]!.type).toBe('paragraph');
    expect(controller.text()).toBe('');
  });

  it('applies intercepted keystrokes through the rich-text command layer', async () => {
    // An intercepted keystroke dispatches CONTROLLED_TEXT_INSERTION_COMMAND;
    // registerRichText must be wired for it to mutate the document (M0 finding #2).
    await tick();
    selectFirstParagraph(host);

    controller.exec(CONTROLLED_TEXT_INSERTION_COMMAND, 'x');
    await tick();

    expect(controller.text()).toBe('x');
    expect(controller.html()).toContain('x');
  });

  it('exposes html, text and json signals', async () => {
    controller.setHtml('<p>Hello Lexical</p>');
    await tick();

    expect(controller.text()).toContain('Hello Lexical');
    expect(controller.html()).toContain('Hello Lexical');
    expect(JSON.stringify(controller.json())).toContain('Hello Lexical');
  });

  it('derives activeMarks from the selection', async () => {
    await tick();

    controller.update(() => {
      const root = $getRoot();
      root.clear();
      const paragraph = $createParagraphNode();
      const text = $createTextNode('hello');
      text.setFormat(text.getFormat() | IS_BOLD);
      paragraph.append(text);
      root.append(paragraph);
    });
    await tick();

    selectFirstParagraph(host);
    // Any update re-resolves the selection from the DOM.
    controller.update(() => {});
    await tick();

    expect(controller.activeMarks().has('bold')).toBe(true);
  });

  it('tracks undo/redo availability and restores state', async () => {
    await tick();

    // A load is not an edit: importing must not leave a phantom undo entry
    // baselined on the empty seed — undo would otherwise wipe the document
    // and write the empty state back through onChange (review finding).
    controller.setHtml('<p>first</p>');
    await tick();
    expect(controller.text()).toBe('first');
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(false);

    // A genuine edit after the load is undoable — back TO the loaded
    // document, which is the re-based undo baseline.
    selectFirstParagraph(host);
    controller.exec(CONTROLLED_TEXT_INSERTION_COMMAND, '!');
    await tick();
    expect(controller.text()).toContain('!');
    expect(controller.canUndo()).toBe(true);

    controller.exec(UNDO_COMMAND, undefined);
    await tick();
    expect(controller.text()).toBe('first');
    expect(controller.canRedo()).toBe(true);

    controller.exec(REDO_COMMAND, undefined);
    await tick();
    expect(controller.text()).toContain('!');
  });

  it('imports heading, quote, list and code blocks from HTML', async () => {
    controller.setHtml(
      '<h1>Title</h1><blockquote>Quoted</blockquote>' +
        '<ul><li>Item</li></ul><pre><code>const x = 1;</code></pre>',
    );
    await tick();

    expect(controller.text()).toContain('Title');
    expect(controller.text()).toContain('Quoted');
    expect(controller.text()).toContain('Item');
    expect(controller.text()).toContain('const x = 1;');

    const types = collectElementTypes(controller);
    expect(types).toContain('heading');
    expect(types).toContain('quote');
    expect(types).toContain('list');
    expect(types).toContain('code');
  });

  it('imports links from HTML', async () => {
    controller.setHtml('<p><a href="https://example.com">example</a></p>');
    await tick();

    expect(findLinkUrl(controller)).toBe('https://example.com');
  });

  it('sanitizes setHtml input at the DOMPurify boundary', async () => {
    const w = window as unknown as Record<string, unknown>;
    controller.setHtml(
      '<script>w.__laPwned = true</script>' +
        '<p onclick="w.__laPwned = true">hello ' +
        '<a href="javascript:w.__laPwned = true">link</a></p>',
    );
    await tick();

    expect(w['__laPwned']).toBeUndefined();
    expect(controller.text()).toContain('hello');

    const url = findLinkUrl(controller);
    expect(url === null || !url.startsWith('javascript:')).toBe(true);
  });

  it('does not echo internal updates (seeding, setHtml) through onUpdate', async () => {
    const updates: LaEditorUpdate[] = [];
    controller.onUpdate = (update) => updates.push(update);

    controller.setHtml('<p>programmatic</p>');
    await tick();

    expect(updates.length).toBe(0);
    expect(controller.text()).toBe('programmatic');
  });

  it('does not emit mount-time reconcile commits through onUpdate', async () => {
    // `setRootElement` commits a reconcile pass before the update listener
    // exists, and the paragraph seed is tagged internal — neither may reach
    // the forms layer, or a remount under a live control would wipe its value
    // with an empty edit.
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    const local = new LaEditorController({ historyDelay: 0 });
    const updates: LaEditorUpdate[] = [];
    local.onUpdate = (update) => updates.push(update);

    local.mount(localHost);
    await tick();

    expect(updates.length).toBe(0);
    expect(local.text()).toBe('');
    local.destroy();
    localHost.remove();
  });

  it('forwards genuine content updates through onUpdate', async () => {
    const updates: LaEditorUpdate[] = [];
    controller.onUpdate = (update) => updates.push(update);

    controller.update(() => {
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode('typed'));
      $getRoot().append(paragraph);
    });
    await tick();

    expect(updates.length).toBeGreaterThan(0);
    expect(updates[updates.length - 1]!.html).toContain('typed');
  });

  it('delivers a same-tick consumer update through onUpdate (seed-coalescing guard)', async () => {
    // Lexical coalesces updates scheduled in the same tick and the listener's
    // `tags` are cumulative across coalesced updates. The mount seed is
    // discrete (flushes inside mount()), so a consumer update issued in the
    // same tick must not be misclassified as internal.
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    const local = new LaEditorController({ historyDelay: 0 });
    const updates: LaEditorUpdate[] = [];
    local.onUpdate = (update) => updates.push(update);

    local.mount(localHost);
    local.update(() => {
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode('same-tick'));
      $getRoot().append(paragraph);
    });
    await tick();

    expect(updates.length).toBeGreaterThan(0);
    local.destroy();
    localHost.remove();
  });

  it('stops updating signals after destroy', async () => {
    controller.setHtml('<p>before</p>');
    await tick();
    expect(controller.text()).toBe('before');

    controller.destroy();
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode('after'));
      root.append(paragraph);
    });
    await tick();

    expect(controller.text()).toBe('before');
  });

  it('does not let an internal import swallow a pending consumer update', async () => {
    // Lexical's `$beginUpdate` reuses a pending editor state even for
    // discrete updates, and a commit's tags are cumulative. Without the
    // pre-import flush, an internal import issued in the same tick as a
    // consumer update would coalesce with it, and the import's INTERNAL_TAG
    // would silence the consumer's genuine edit (review finding).
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    const local = new LaEditorController({ historyDelay: 0 });
    const updates: LaEditorUpdate[] = [];
    local.onUpdate = (update) => updates.push(update);

    local.mount(localHost);
    local.update(() => {
      $getRoot().append($createParagraphNode().append($createTextNode('pending')));
    });
    // Same tick, before anything has committed: an internal import that
    // overwrites the pending edit.
    local.setHtml('<p>imported</p>');
    await tick();

    // The import wins the document …
    expect(local.text()).toBe('imported');
    // … but the consumer's genuine update committed on its own first and
    // still reached onUpdate — exactly once; the import itself stayed silent.
    expect(updates.length).toBe(1);
    expect(updates[0]!.text).toContain('pending');

    local.destroy();
    localHost.remove();
  });

  it('runs config.plugins and their disposers', () => {
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    let disposed = false;
    const local = new LaEditorController({
      historyDelay: 0,
      plugins: [
        () => {
          return () => {
            disposed = true;
          };
        },
      ],
    });

    local.mount(localHost);
    expect(disposed).toBe(false);
    local.destroy();
    expect(disposed).toBe(true);
    localHost.remove();
  });

  it('mount() is idempotent — a second mount does not double-register listeners', async () => {
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    const local = new LaEditorController({ historyDelay: 0 });
    const updates: LaEditorUpdate[] = [];
    local.onUpdate = (update) => updates.push(update);

    local.mount(localHost);
    local.mount(localHost);
    await tick();

    local.update(() => {
      $getRoot().append($createParagraphNode().append($createTextNode('x')));
    });
    await tick();

    // One genuine commit → exactly one onUpdate. A duplicated listener would
    // double-fire it.
    expect(updates.length).toBe(1);
    local.destroy();
    localHost.remove();
  });

  it('destroy() is idempotent, resets undo state, keeps post-destroy calls safe', () => {
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    const local = new LaEditorController({ historyDelay: 0 });
    local.mount(localHost);
    local.setHtml('<p>content</p>');

    expect(() => local.destroy()).not.toThrow();
    expect(() => local.destroy()).not.toThrow();
    // Derived state must not outlive the editor.
    expect(local.canUndo()).toBe(false);
    expect(local.canRedo()).toBe(false);

    // The rootless editor stays usable; nothing throws and no signals move.
    expect(() => local.setHtml('<p>after</p>')).not.toThrow();
    expect(() => local.exec(CONTROLLED_TEXT_INSERTION_COMMAND, 'x')).not.toThrow();
    expect(local.text()).toBe('content');
    localHost.remove();
  });

  it('registers consumer-provided custom nodes (config.nodes)', async () => {
    const localHost = document.createElement('div');
    document.body.appendChild(localHost);
    // QuoteContainerNode is not part of the default rich-text set. Appending
    // a node whose class never reached `createEditor` throws an invariant
    // (routed to onError) and the node never materializes — so a successful
    // append that round-trips through JSON proves `config.nodes` is wired.
    const local = new LaEditorController({
      historyDelay: 0,
      nodes: [QuoteContainerNode],
    });
    local.mount(localHost);

    local.update(() => {
      $getRoot().append($createQuoteContainerNode());
    });
    await tick();

    expect(JSON.stringify(local.json())).toContain('quote-container');
    local.destroy();
    localHost.remove();
  });

  it('registers and unregisters custom commands through the registry', async () => {
    // The command registry: unlike nodes (fixed at editor construction),
    // command handlers can be registered at any time and are torn down with
    // the controller.
    const TEST_COMMAND = createCommand<{ value: string }>('LA_TEST_COMMAND');
    const seen: string[] = [];
    const off = controller.registerCommand(TEST_COMMAND, (payload) => {
      seen.push(payload.value);
      return true;
    });

    expect(controller.exec(TEST_COMMAND, { value: 'a' })).toBe(true);
    expect(seen).toEqual(['a']);

    off();
    expect(controller.exec(TEST_COMMAND, { value: 'b' })).toBe(false);
    expect(seen).toEqual(['a']);

    // Early unregistration is idempotent.
    expect(() => off()).not.toThrow();
  });

  it('tears down registry commands on destroy and ignores post-destroy registrations', async () => {
    const TEST_COMMAND = createCommand<void>('LA_TEST_COMMAND_2');
    let calls = 0;
    controller.registerCommand(TEST_COMMAND, () => {
      calls++;
      return true;
    });

    controller.destroy();
    expect(calls).toBe(0);
    expect(controller.exec(TEST_COMMAND)).toBe(false);

    // Post-destroy registration is a safe no-op, not a leak.
    const off = controller.registerCommand(TEST_COMMAND, () => true);
    expect(() => off()).not.toThrow();
  });

  it('honors the priority argument of registerCommand', () => {
    // Higher priority consumes first; a declining higher-priority handler
    // lets the lower-priority one run. The LOW handler is registered FIRST
    // in both cases: same-priority listeners run in registration order, so
    // if registerCommand dropped the priority argument the low handler
    // would consume first and these assertions would fail — the spec pins
    // the priority, not the registration order.
    const ORDER_COMMAND = createCommand<string>('LA_TEST_ORDER');
    const order: string[] = [];
    controller.registerCommand(
      ORDER_COMMAND,
      () => {
        order.push('low');
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );
    controller.registerCommand(
      ORDER_COMMAND,
      () => {
        order.push('high');
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );

    expect(controller.exec(ORDER_COMMAND, '')).toBe(true);
    expect(order).toEqual(['high']);

    const DECLINING_COMMAND = createCommand<string>('LA_TEST_DECLINING');
    controller.registerCommand(
      DECLINING_COMMAND,
      () => {
        order.push('low-ran');
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );
    controller.registerCommand(
      DECLINING_COMMAND,
      () => {
        order.push('high-declined');
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );

    expect(controller.exec(DECLINING_COMMAND, '')).toBe(true);
    expect(order).toEqual(['high', 'high-declined', 'low-ran']);
  });
});
