import { $generateNodesFromDOM } from '@lexical/html';
import { $getRoot, REDO_COMMAND, UNDO_COMMAND } from 'lexical';
import { LaEditorController } from '../editor.controller';
import { $createImageNode, $isImageNode } from './image';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('ImageNode', () => {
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

  it('renders a contentEditable=false void and exports src/alt', async () => {
    controller.update(() => {
      const root = $getRoot();
      // Replace the mount seed so the image is the document's only block.
      root.clear();
      root.append($createImageNode('https://example.com/a.png', 'Alt A'));
    });
    await tick();

    // The reconciler renders createDOM's element as-is for a null
    // decoration, marked non-editable. The selector targets the decorator's
    // own DOM: Lexical also inserts zero-size <img> boundary anchors around
    // block decorators for caret management, which would match a bare
    // `querySelector('img')`.
    const img = host.querySelector('[data-lexical-decorator]');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toBe('https://example.com/a.png');
    expect(img!.getAttribute('alt')).toBe('Alt A');
    expect(img!.getAttribute('contenteditable')).toBe('false');

    expect(controller.html()).toContain('src="https://example.com/a.png"');

    const json = controller.json()!.root.children[0]! as {
      type: string;
      src?: string;
      altText?: string;
    };
    expect(json.type).toBe('image');
    expect(json.src).toBe('https://example.com/a.png');
    expect(json.altText).toBe('Alt A');
  });

  it('imports through the setHtml boundary and round-trips', async () => {
    controller.setHtml('<img src="https://example.com/a.png" alt="x">');
    await tick();

    expect(controller.json()!.root.children[0]!.type).toBe('image');
    expect(controller.html()).toContain('src="https://example.com/a.png"');
    expect(controller.html()).toContain('alt="x"');
  });

  it('round-trips through the JSON value model (parseEditorState path)', async () => {
    controller.setHtml('<img src="https://example.com/a.png" alt="x">');
    await tick();
    const json = controller.json()!;

    // The JSON load path: parseEditorState runs the synthesized importJSON
    // (schema-driven updateFromJSON) per node; setEditorState commits it.
    controller.editor.setEditorState(controller.editor.parseEditorState(json));
    await tick();

    const reloaded = controller.json()!.root.children[0]! as {
      type: string;
      src?: string;
      altText?: string;
    };
    expect(reloaded.type).toBe('image');
    expect(reloaded.src).toBe('https://example.com/a.png');
    expect(reloaded.altText).toBe('x');
    expect(controller.html()).toContain('src="https://example.com/a.png"');
  });

  it('normalizes a rejected URL on the JSON load path (parseEditorState gate)', async () => {
    // The JSON channel — persisted values re-loaded via parseEditorState and
    // the application/x-lexical-editor clipboard MIME path — bypasses the DOM
    // importers. The schema parser must normalize a rejected src to the
    // default, or it would re-enter node state (and the JSON export) here.
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      root.append($createImageNode('https://example.com/a.png', 'x'));
    });
    await tick();
    const tampered = JSON.stringify(controller.json()!).replace(
      'https://example.com/a.png',
      'javascript:alert(1)',
    );

    controller.editor.setEditorState(controller.editor.parseEditorState(JSON.parse(tampered)));
    await tick();

    const reloaded = controller.json()!.root.children[0]! as {
      type: string;
      src?: string;
    };
    expect(reloaded.type).toBe('image');
    expect(reloaded.src).toBe('');
    expect(controller.html()).not.toContain('javascript:');
  });

  it('gates dangerous src at import even without DOMPurify (paste-path gate)', async () => {
    // The paste/drop path never passes through DOMPurify — the node
    // importer is the gate there, so pin it directly via
    // $generateNodesFromDOM instead of through setHtml.
    controller.update(() => {
      const parsed = new DOMParser().parseFromString(
        '<img src="javascript:alert(1)">' +
          '<img src="data:text/html,<script>alert(1)</script>">' +
          '<img src="https://example.com/ok.png">' +
          '<img src="/relative.png">',
        'text/html',
      );
      const nodes = $generateNodesFromDOM(controller.editor, parsed);
      const images = nodes.filter($isImageNode);
      expect(images.length).toBe(2);
      expect(images.map((image) => image.getSrc())).toEqual([
        'https://example.com/ok.png',
        '/relative.png',
      ]);
    });
  });

  it('accepts data:image at import but never data:text/html', async () => {
    controller.update(() => {
      const parsed = new DOMParser().parseFromString(
        '<img src="data:image/png;base64,aGVsbG8=">',
        'text/html',
      );
      const nodes = $generateNodesFromDOM(controller.editor, parsed);
      const images = nodes.filter($isImageNode);
      expect(images.length).toBe(1);
      expect(images[0]!.getSrc()).toBe('data:image/png;base64,aGVsbG8=');
    });
  });

  it('refuses to render a dangerous src (DOM-write gate, both directions)', async () => {
    // A programmatically-set dangerous URL must not crash or render — the
    // attribute simply is not written (LinkNode.sanitizeUrl posture).
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      root.append($createImageNode('javascript:alert(1)', 'x'));
    });
    await tick();

    const img = host.querySelector('[data-lexical-decorator]');
    expect(img).not.toBeNull();
    expect(img!.hasAttribute('src')).toBe(false);
    // The export path carries the same gate.
    expect(controller.html()).not.toContain('src=');

    // A valid → invalid transition strips an existing attribute
    // (the updateDOM path), not just skips the first write.
    controller.update(() => {
      const first = $getRoot().getFirstChild();
      if ($isImageNode(first)) {
        first.setSrc('https://example.com/ok.png');
      }
    });
    await tick();
    expect(host.querySelector('[data-lexical-decorator]')!.getAttribute('src')).toBe(
      'https://example.com/ok.png',
    );

    controller.update(() => {
      const first = $getRoot().getFirstChild();
      if ($isImageNode(first)) {
        first.setSrc('javascript:alert(1)');
      }
    });
    await tick();
    expect(host.querySelector('[data-lexical-decorator]')!.hasAttribute('src')).toBe(false);
  });

  it('documents the trusted-input posture: raw in the JSON value model, gated on render and re-import', async () => {
    // Programmatic setters are the consumer's own code (LinkNode posture),
    // so the JSON value model exports the stored value as-is — the schema
    // parser only gates the import direction. The security boundary is:
    // it never renders (DOM-write gate, pinned above), never reaches the
    // HTML export, and never survives a JSON round-trip (schema gate).
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      root.append($createImageNode('javascript:alert(1)', 'x'));
    });
    await tick();

    expect(controller.html()).not.toContain('javascript:');
    const exported = controller.json()!.root.children[0]! as { src?: string };
    expect(exported.src).toBe('javascript:alert(1)');

    controller.editor.setEditorState(controller.editor.parseEditorState(controller.json()!));
    await tick();
    const reloaded = controller.json()!.root.children[0]! as { src?: string };
    expect(reloaded.src).toBe('');
  });

  it('does not pollute the text signal (void node contributes no text)', async () => {
    controller.setHtml('<p>before</p>');
    await tick();
    controller.update(() => {
      $getRoot().append($createImageNode('https://example.com/a.png'));
    });
    await tick();

    // The invariant: the void node itself carries no text. (The document
    // text gains Lexical's standard '\n\n' block separation once the image
    // stops the paragraph from being the last block — that separator is not
    // the image's text.)
    controller.read(() => {
      const image = $getRoot()
        .getChildren()
        .find((child) => $isImageNode(child));
      expect(image).toBeDefined();
      expect(image!.getTextContent()).toBe('');
    });
    // And no URL material leaks into the forms text value.
    expect(controller.text()).not.toContain('example.com');
    expect(controller.text()).not.toContain('.png');
    // The document still round-trips: paragraph + image.
    expect(controller.json()!.root.children.length).toBe(2);
  });

  it('undoes and redoes an inserted image (void nodes live in history)', async () => {
    controller.setHtml('<p>seed</p>');
    await tick();
    controller.update(() => {
      $getRoot().append($createImageNode('https://example.com/a.png'));
    });
    await tick();
    expect(controller.html()).toContain('<img');

    controller.exec(UNDO_COMMAND, undefined);
    await tick();
    expect(controller.html()).not.toContain('<img');

    controller.exec(REDO_COMMAND, undefined);
    await tick();
    expect(controller.html()).toContain('<img');
  });
});
