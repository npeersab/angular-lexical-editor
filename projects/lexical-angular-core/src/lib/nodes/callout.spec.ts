import { $createParagraphNode, $createTextNode, $getRoot } from 'lexical';
import { LaEditorController } from '../editor.controller';
import { $createCalloutNode, $isCalloutNode } from './callout';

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

describe('CalloutNode', () => {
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

  it('exports the kind as a data attribute and a JSON schema field', async () => {
    controller.update(() => {
      const root = $getRoot();
      // Replace the mount seed so the callout is the document's only block.
      root.clear();
      const callout = $createCalloutNode('warning');
      callout.append($createParagraphNode().append($createTextNode('careful')));
      root.append(callout);
    });
    await tick();

    expect(controller.html()).toContain('data-la-callout="warning"');
    expect(controller.html()).toContain('careful');

    const calloutJson = controller.json()!.root.children[0]!;
    expect(calloutJson.type).toBe('callout');
    expect((calloutJson as { calloutType?: string }).calloutType).toBe('warning');
  });

  it('carries the kind across the clone a write makes', async () => {
    // The schema-driven `afterCloneFrom` copies declared fields onto the
    // writable clone — if it dropped `__calloutType`, the first write after
    // creation would silently reset the kind.
    controller.update(() => {
      const callout = $createCalloutNode('warning');
      callout.append($createParagraphNode());
      $getRoot().append(callout);
    });
    await tick();

    expect(controller.html()).toContain('data-la-callout="warning"');
  });

  it('imports through the setHtml boundary and round-trips', async () => {
    // DOMPurify keeps data-* attributes by default, so the marker survives
    // the forms value path.
    controller.setHtml('<div data-la-callout="info"><p>inside</p></div>');
    await tick();

    expect(controller.json()!.root.children[0]!.type).toBe('callout');
    expect(controller.html()).toContain('data-la-callout="info"');
    expect(controller.html()).toContain('inside');
  });

  it('treats a valueless marker attribute as the default kind', async () => {
    controller.setHtml('<div data-la-callout><p>x</p></div>');
    await tick();

    const calloutJson = controller.json()!.root.children[0]! as {
      calloutType?: string;
    };
    expect(calloutJson.calloutType).toBe('info');
  });

  it('preserves the falsy-but-legitimate kind "0" (no truthiness rewrite)', async () => {
    // The kind is free-form; "0" is falsy, so a `|| 'info'` fallback would
    // silently rewrite it. Only null/'' (absent/empty attribute) mean the
    // default.
    controller.setHtml('<div data-la-callout="0"><p>x</p></div>');
    await tick();

    const calloutJson = controller.json()!.root.children[0]! as {
      calloutType?: string;
    };
    expect(calloutJson.calloutType).toBe('0');
    expect(controller.html()).toContain('data-la-callout="0"');
  });

  it('syncs the rendered attribute when the kind changes', async () => {
    controller.setHtml('<div data-la-callout="info"><p>x</p></div>');
    await tick();

    // Mutate through the node accessor — the updateDOM path must sync the
    // rendered attribute.
    controller.update(() => {
      const first = $getRoot().getFirstChild();
      if ($isCalloutNode(first)) {
        first.setCalloutType('error');
      }
    });
    await tick();

    expect(controller.html()).toContain('data-la-callout="error"');
    expect(controller.html()).not.toContain('data-la-callout="info"');
  });

  it('reports the callout mark while the selection is inside', async () => {
    controller.setHtml('<div data-la-callout="info"><p>inside</p></div>');
    await tick();
    selectFirstParagraph(host);
    await tick();

    expect(controller.activeMarks().has('callout')).toBe(true);
  });

  it('does not claim unmarked or collapsible-marked divs (attribute gate)', async () => {
    // The conversion cache picks the highest-priority non-null fetcher, so
    // an ungated fetcher would silently steal every div. Pin the negative
    // case: plain divs never become callouts, and collapsible-marked divs
    // belong to the collapsible family.
    controller.setHtml('<div>plain</div><div data-la-collapsible="open"><p>x</p></div>');
    await tick();

    const types = controller.json()!.root.children.map((child) => child.type);
    expect(types).not.toContain('callout');
    expect(types).toContain('collapsible-container');
  });
});
