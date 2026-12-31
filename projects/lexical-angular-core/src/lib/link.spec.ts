import { TOGGLE_LINK_COMMAND } from '@npeersab/lexical-angular';
import {
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  $isTextNode,
  UNDO_COMMAND,
  type LexicalNode,
} from 'lexical';
import { LaEditorController } from './editor.controller';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Keys of every text node in document order. Read OUTSIDE any update: the
 * single-argument `editor.read` defaults to force-commit mode, and nesting a
 * read inside an update commits mid-flight (which the dev-only freeze
 * guarantee then rejects on the next point mutation).
 */
function textNodeKeys(controller: LaEditorController): string[] {
  const keys: string[] = [];
  controller.read(() => {
    const walk = (node: LexicalNode): void => {
      if ($isTextNode(node)) {
        keys.push(node.getKey());
      }
      if ($isElementNode(node)) {
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
  });
  return keys;
}

/** Select the whole text node at `index` (command-layer selection, like the table specs). */
async function selectWholeText(controller: LaEditorController, index = 0): Promise<void> {
  const key = textNodeKeys(controller)[index];
  if (key === undefined) {
    throw new Error(`no text node at index ${index}`);
  }
  controller.update(() => {
    const node = $getNodeByKey(key);
    if ($isTextNode(node)) {
      node.select(0, node.getTextContentSize());
    }
  });
  await tick();
}

describe('links: the TOGGLE_LINK_COMMAND layer', () => {
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
    controller.setHtml('<p>Hello world</p><p>Second paragraph</p>');
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
  });

  it('wraps the selection with a string payload', async () => {
    await selectWholeText(controller);

    const handled = controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    expect(handled).toBe(true);
    await tick();

    const html = controller.html();
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('Hello world');
    // The link mark rides on the ancestor walk, same as the other block marks.
    expect(controller.activeMarks().has('link')).toBe(true);
  });

  it('unwraps with the null payload', async () => {
    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    await tick();
    // The link must exist before unwrapping: without the command layer the
    // absence assertions below would pass vacuously (review nit).
    expect(controller.html()).toContain('href="https://example.com"');

    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, null);
    await tick();

    expect(controller.html()).not.toContain('<a');
    expect(controller.activeMarks().has('link')).toBe(false);
  });

  it('carries attributes from the object payload (rel defaults to noreferrer)', async () => {
    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, { url: 'https://example.com', target: '_blank' });
    await tick();

    const html = controller.html();
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
  });

  it('neutralizes dangerous schemes on export (sanitizeUrl gate)', async () => {
    await selectWholeText(controller);
    // The command layer must exist — asserting absence alone would pass
    // vacuously without it (review nit).
    const handled = controller.exec(TOGGLE_LINK_COMMAND, 'javascript:alert(1)');
    expect(handled).toBe(true);
    await tick();

    // The command stores the URL as given (trusted-input posture), but every
    // output channel is gated: LinkNode.sanitizeUrl rewrites unsafe schemes
    // (fail-secure) — the link exists, its href is neutralized.
    const html = controller.html();
    expect(html).toContain('<a ');
    expect(html).toContain('about:blank');
    expect(html).not.toContain('javascript:');
  });

  it('wraps inline children per paragraph when the selection spans blocks', async () => {
    const [firstKey, secondKey] = textNodeKeys(controller);
    if (firstKey === undefined || secondKey === undefined) {
      throw new Error('expected two text nodes');
    }
    controller.update(() => {
      const first = $getNodeByKey(firstKey);
      const second = $getNodeByKey(secondKey);
      if (!$isTextNode(first) || !$isTextNode(second)) {
        throw new Error('expected text nodes');
      }
      const selection = first.select(0, first.getTextContentSize());
      selection.focus.set(second.getKey(), second.getTextContentSize(), 'text');
    });
    await tick();

    controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    await tick();

    // Block nodes are skipped by $toggleLink; each paragraph's inline content
    // gets its own LinkNode (the node-structure transform keeps it that way).
    const anchors = controller.html().match(/<a /g);
    expect(anchors?.length).toBe(2);
  });

  it('commits through history: the toggle is undoable', async () => {
    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    await tick();
    expect(controller.canUndo()).toBe(true);

    controller.exec(UNDO_COMMAND, undefined);
    await tick();
    expect(controller.html()).not.toContain('<a');
  });

  it('unregisters with the controller (no handler after destroy)', () => {
    controller.destroy();
    expect(controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com')).toBe(false);
  });
});
