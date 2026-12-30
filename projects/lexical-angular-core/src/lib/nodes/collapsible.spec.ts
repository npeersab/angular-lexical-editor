import {
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setSelection,
} from 'lexical';
import { LaEditorController } from '../editor.controller';
import { TOGGLE_COLLAPSIBLE_COMMAND } from '../commands';
import {
  $createCollapsibleContainerNode,
  $createCollapsibleTitleNode,
  $isCollapsibleContainerNode,
} from './collapsible';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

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

describe('CollapsibleContainerNode / CollapsibleTitleNode', () => {
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
  });

  it('exports the open state and the title marker', async () => {
    controller.update(() => {
      const root = $getRoot();
      // Replace the mount seed so the container is the document's only block.
      root.clear();
      const container = $createCollapsibleContainerNode(true);
      container.append($createCollapsibleTitleNode().append($createTextNode('Details')));
      container.append($createParagraphNode().append($createTextNode('Hidden body')));
      root.append(container);
    });
    await tick();

    const html = controller.html();
    expect(html).toContain('data-la-collapsible="open"');
    expect(html).toContain('data-la-collapsible-title');
    expect(html).toContain('Details');
    expect(html).toContain('Hidden body');

    const containerJson = controller.json()!.root.children[0]! as {
      type: string;
      open?: boolean;
      children?: Array<{ type: string }>;
    };
    expect(containerJson.type).toBe('collapsible-container');
    expect(containerJson.open).toBe(true);
    const childTypes = (containerJson.children ?? []).map((c) => c.type);
    expect(childTypes).toContain('collapsible-title');
  });

  it('imports through the setHtml boundary, including closed state', async () => {
    controller.setHtml(
      '<div data-la-collapsible="closed">' +
        '<div data-la-collapsible-title>T</div>' +
        '<p>C</p>' +
        '</div>',
    );
    await tick();

    const html = controller.html();
    expect(html).toContain('data-la-collapsible="closed"');
    expect(html).toContain('data-la-collapsible-title');
    expect(html).toContain('T');
    expect(html).toContain('C');

    // The open flag round-trips through the JSON schema.
    const containerJson = controller.json()!.root.children[0]! as {
      type: string;
      open?: boolean;
    };
    expect(containerJson.type).toBe('collapsible-container');
    expect(containerJson.open).toBe(false);
  });

  it('toggles the containing section via TOGGLE_COLLAPSIBLE_COMMAND', async () => {
    controller.setHtml(
      '<div data-la-collapsible="open">' +
        '<div data-la-collapsible-title>T</div>' +
        '<p>C</p>' +
        '</div>',
    );
    await tick();
    // The selection lands on the paragraph inside the section.
    selectFirstParagraph(host);
    await tick();

    expect(controller.exec(TOGGLE_COLLAPSIBLE_COMMAND)).toBe(true);
    await tick();
    expect(controller.html()).toContain('data-la-collapsible="closed"');

    expect(controller.exec(TOGGLE_COLLAPSIBLE_COMMAND)).toBe(true);
    await tick();
    expect(controller.html()).toContain('data-la-collapsible="open"');
  });

  it('toggles from a selection inside the title too', async () => {
    controller.setHtml(
      '<div data-la-collapsible="open">' +
        '<div data-la-collapsible-title>T</div>' +
        '<p>C</p>' +
        '</div>',
    );
    await tick();

    host.focus();
    const titleEl = host.querySelector('[data-la-collapsible-title]');
    if (!titleEl) {
      throw new Error('no title rendered');
    }
    const range = document.createRange();
    range.selectNodeContents(titleEl);
    range.collapse(true);
    const domSelection = window.getSelection();
    domSelection?.removeAllRanges();
    domSelection?.addRange(range);
    await tick();

    expect(controller.exec(TOGGLE_COLLAPSIBLE_COMMAND)).toBe(true);
    await tick();
    expect(controller.html()).toContain('data-la-collapsible="closed"');
  });

  it('is a no-op outside a collapsible', async () => {
    controller.setHtml('<p>plain</p>');
    await tick();
    selectFirstParagraph(host);
    await tick();

    expect(controller.exec(TOGGLE_COLLAPSIBLE_COMMAND)).toBe(false);
  });

  it('reports the collapsible mark while the selection is inside', async () => {
    controller.setHtml(
      '<div data-la-collapsible="open"><div data-la-collapsible-title>T</div><p>C</p></div>',
    );
    await tick();
    selectFirstParagraph(host);
    await tick();

    expect(controller.activeMarks().has('collapsible')).toBe(true);
  });

  it('does not claim unmarked or callout-marked divs (attribute gate)', async () => {
    // Mirror of the callout spec's negative pin: the collapsible fetchers
    // claim only their own marked divs, in either registration order.
    controller.setHtml('<div>plain</div><div data-la-callout="info"><p>c</p></div>');
    await tick();

    const types = controller.json()!.root.children.map((child) => child.type);
    expect(types).not.toContain('collapsible-container');
    expect(types).not.toContain('collapsible-title');
    expect(types).toContain('callout');
  });

  it('toggles from a node selection on the container or a descendant', async () => {
    controller.setHtml(
      '<div data-la-collapsible="open"><div data-la-collapsible-title>T</div><p>C</p></div>',
    );
    await tick();

    // Node selection on the container itself.
    controller.update(() => {
      const container = $getRoot().getFirstChild();
      if ($isCollapsibleContainerNode(container)) {
        const selection = $createNodeSelection();
        selection.add(container.getKey());
        $setSelection(selection);
      }
    });
    await tick();
    expect(controller.exec(TOGGLE_COLLAPSIBLE_COMMAND)).toBe(true);
    await tick();
    expect(controller.html()).toContain('data-la-collapsible="closed"');

    // Node selection on a descendant paragraph — the command walks up to
    // the containing section.
    controller.update(() => {
      const container = $getRoot().getFirstChild();
      if ($isCollapsibleContainerNode(container)) {
        const paragraph = container.getLastChild();
        const selection = $createNodeSelection();
        if (paragraph !== null) {
          selection.add(paragraph.getKey());
        }
        $setSelection(selection);
      }
    });
    await tick();
    expect(controller.exec(TOGGLE_COLLAPSIBLE_COMMAND)).toBe(true);
    await tick();
    expect(controller.html()).toContain('data-la-collapsible="open"');
  });
});
