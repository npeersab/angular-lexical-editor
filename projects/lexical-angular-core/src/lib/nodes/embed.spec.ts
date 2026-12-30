import { $generateNodesFromDOM } from '@lexical/html';
import { $getRoot } from 'lexical';
import { LaEditorController } from '../editor.controller';
import { $createEmbedNode, $isEmbedNode } from './embed';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('EmbedNode', () => {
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

  it('renders a contentEditable=false void and exports the url', async () => {
    controller.update(() => {
      const root = $getRoot();
      // Replace the mount seed so the embed is the document's only block.
      root.clear();
      root.append($createEmbedNode('https://example.com/embed'));
    });
    await tick();

    // The decorator's own DOM — Lexical also inserts zero-size <img>
    // boundary anchors around block decorators, so target the decorator
    // attribute rather than the tag.
    const iframe = host.querySelector('[data-lexical-decorator]');
    expect(iframe).not.toBeNull();
    expect(iframe!.getAttribute('src')).toBe('https://example.com/embed');
    expect(iframe!.getAttribute('contenteditable')).toBe('false');

    expect(controller.html()).toContain('<iframe src="https://example.com/embed"');

    const json = controller.json()!.root.children[0]! as {
      type: string;
      url?: string;
    };
    expect(json.type).toBe('embed');
    expect(json.url).toBe('https://example.com/embed');
  });

  it('round-trips an iframe through the setHtml boundary', async () => {
    // setHtml adds <iframe> to DOMPurify's allowed tags for exactly this
    // round-trip; without it the tag would be stripped before import.
    controller.setHtml('<iframe src="https://example.com/embed"></iframe>');
    await tick();

    expect(controller.json()!.root.children[0]!.type).toBe('embed');
    expect(controller.html()).toContain('<iframe src="https://example.com/embed"');
  });

  it('strips srcdoc at the boundary (only the url round-trips)', async () => {
    controller.setHtml('<iframe src="https://example.com/embed" srcdoc="<p>hi</p>"></iframe>');
    await tick();

    expect(controller.json()!.root.children[0]!.type).toBe('embed');
    expect(controller.html()).not.toContain('srcdoc');
    expect(controller.html()).toContain('https://example.com/embed');
  });

  it('round-trips through the JSON value model (parseEditorState path)', async () => {
    controller.setHtml('<iframe src="https://example.com/embed"></iframe>');
    await tick();
    const json = controller.json()!;

    controller.editor.setEditorState(controller.editor.parseEditorState(json));
    await tick();

    const reloaded = controller.json()!.root.children[0]! as {
      type: string;
      url?: string;
    };
    expect(reloaded.type).toBe('embed');
    expect(reloaded.url).toBe('https://example.com/embed');
  });

  it('normalizes a rejected URL on the JSON load path (parseEditorState gate)', async () => {
    // Mirror of the image spec's JSON-channel pin: a rejected url in a
    // persisted value must not re-enter node state through parseEditorState.
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      root.append($createEmbedNode('https://example.com/embed'));
    });
    await tick();
    const tampered = JSON.stringify(controller.json()!).replace(
      'https://example.com/embed',
      'javascript:alert(1)',
    );

    controller.editor.setEditorState(controller.editor.parseEditorState(JSON.parse(tampered)));
    await tick();

    const reloaded = controller.json()!.root.children[0]! as {
      type: string;
      url?: string;
    };
    expect(reloaded.type).toBe('embed');
    expect(reloaded.url).toBe('');
    expect(controller.html()).not.toContain('javascript:');
  });

  it('gates dangerous urls at import even without DOMPurify (paste-path gate)', async () => {
    controller.update(() => {
      const parsed = new DOMParser().parseFromString(
        '<iframe src="javascript:alert(1)"></iframe>' +
          '<iframe src="data:text/html,<script>alert(1)</script>"></iframe>' +
          '<iframe src="https://example.com/ok"></iframe>' +
          '<iframe src="/relative"></iframe>',
        'text/html',
      );
      const nodes = $generateNodesFromDOM(controller.editor, parsed);
      const embeds = nodes.filter($isEmbedNode);
      expect(embeds.length).toBe(2);
      expect(embeds.map((embed) => embed.getUrl())).toEqual([
        'https://example.com/ok',
        '/relative',
      ]);
    });
  });

  it('never accepts data: urls, even data:image (iframe script risk)', async () => {
    controller.update(() => {
      const parsed = new DOMParser().parseFromString(
        '<iframe src="data:image/png;base64,aGVsbG8="></iframe>',
        'text/html',
      );
      const nodes = $generateNodesFromDOM(controller.editor, parsed);
      expect(nodes.filter($isEmbedNode).length).toBe(0);
    });
  });

  it('refuses to render a dangerous url (DOM-write gate, both directions)', async () => {
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      root.append($createEmbedNode('javascript:alert(1)'));
    });
    await tick();

    const iframe = host.querySelector('[data-lexical-decorator]');
    expect(iframe).not.toBeNull();
    expect(iframe!.hasAttribute('src')).toBe(false);
    expect(controller.html()).not.toContain('src=');

    controller.update(() => {
      const first = $getRoot().getFirstChild();
      if ($isEmbedNode(first)) {
        first.setUrl('https://example.com/ok');
      }
    });
    await tick();
    expect(host.querySelector('[data-lexical-decorator]')!.getAttribute('src')).toBe(
      'https://example.com/ok',
    );

    controller.update(() => {
      const first = $getRoot().getFirstChild();
      if ($isEmbedNode(first)) {
        first.setUrl('data:text/html,x');
      }
    });
    await tick();
    expect(host.querySelector('[data-lexical-decorator]')!.hasAttribute('src')).toBe(false);
  });

  it('does not pollute the text signal (void node contributes no text)', async () => {
    controller.setHtml('<p>before</p>');
    await tick();
    controller.update(() => {
      $getRoot().append($createEmbedNode('https://example.com/embed'));
    });
    await tick();

    // The void node itself carries no text; the document text only gains
    // Lexical's standard block separator once the paragraph is no longer
    // the last block. No URL material leaks into the forms text value.
    controller.read(() => {
      const embed = $getRoot()
        .getChildren()
        .find((child) => $isEmbedNode(child));
      expect(embed).toBeDefined();
      expect(embed!.getTextContent()).toBe('');
    });
    expect(controller.text()).not.toContain('example.com');
    expect(controller.json()!.root.children.length).toBe(2);
  });
});
