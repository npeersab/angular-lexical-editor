import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  IS_BOLD,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalNode,
} from 'lexical';
import {$isLinkNode} from '@lexical/link';
import {LaEditorController, type LaEditorUpdate} from './editor.controller';

const tick = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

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
  const holder: {url: string | null} = {url: null};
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
    controller = new LaEditorController({historyDelay: 0});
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

    const {root} = controller.editor.getEditorState().toJSON();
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
    expect(controller.json()).toBeTruthy();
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

    controller.setHtml('<p>first</p>');
    await tick();
    expect(controller.text()).toBe('first');
    expect(controller.canUndo()).toBe(true);

    controller.exec(UNDO_COMMAND, undefined);
    await tick();
    expect(controller.text()).toBe('');
    expect(controller.canRedo()).toBe(true);

    controller.exec(REDO_COMMAND, undefined);
    await tick();
    expect(controller.text()).toBe('first');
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
    const local = new LaEditorController({historyDelay: 0});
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
    const local = new LaEditorController({historyDelay: 0});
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
});