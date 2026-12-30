import {
  $applyNodeReplacement,
  $createParagraphNode,
  $createTextNode,
  $getDocument,
  $getRoot,
  type DOMConversionOutput,
  type EditorConfig,
  ElementNode,
  type LexicalParseJSON,
  nodeSchema,
  type NodeKey,
  type SerializedElementNode,
  type SerializedPartial,
  type Spread,
  stringValue,
  withField,
} from 'lexical';
import { LaEditorController } from './editor.controller';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A consumer-defined custom block — the pattern `LaEditorConfig.nodes` exists
 * for. Defined inline here (not shipped by the library) to prove the
 * mechanism end to end: registration, rendering, the data-attribute styling
 * hook, and both round-trips (HTML via the attribute-gated importer, JSON via
 * the schema). The demo app carries the same pattern for live use.
 */

type SerializedBannerNode = Spread<
  {
    /** The banner's label — free-form, exported as the data attribute. */
    label: string;
  },
  SerializedElementNode
>;

const bannerNodeSchema = nodeSchema<BannerNode>()({
  label: withField(stringValue(''), { field: '__label' }),
});

interface BannerNode {
  exportJSON(compact?: false): SerializedBannerNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedBannerNode>;
  updateFromJSON(serializedNode: LexicalParseJSON<SerializedBannerNode>): this;
}

class BannerNode extends ElementNode {
  /** @internal */
  __label: string;

  override $config() {
    return this.config('banner', {
      extends: ElementNode,
      importDOM: {
        // Attribute-gated (same convention as the library's own custom
        // blocks): only claims divs carrying the banner marker, so it can
        // never steal a `div` from another importer.
        div: (node) =>
          node.hasAttribute('data-demo-banner')
            ? { conversion: $convertBannerElement, priority: 1 }
            : null,
      },
      json: bannerNodeSchema,
    });
  }

  constructor(label: string = '', key?: NodeKey) {
    super(key);
    this.__label = label;
  }

  getLabel(): string {
    return this.getLatest().__label;
  }

  override createDOM(_config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('div');
    element.setAttribute('data-demo-banner', this.__label);
    return element;
  }

  override updateDOM(prevNode: this, dom: HTMLElement, _config: EditorConfig): boolean {
    if (prevNode.__label !== this.__label) {
      dom.setAttribute('data-demo-banner', this.__label);
    }
    return false;
  }
}

function $convertBannerElement(element: HTMLElement): DOMConversionOutput {
  return {
    node: $createBannerNode(element.getAttribute('data-demo-banner') ?? ''),
  };
}

function $createBannerNode(label: string = ''): BannerNode {
  return $applyNodeReplacement(new BannerNode(label));
}

describe('consumer-defined custom block (config.nodes)', () => {
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({
      historyDelay: 0,
      nodes: [BannerNode],
    });
    controller.mount(host);
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
  });

  it('registers, renders, and round-trips a consumer-defined block', async () => {
    controller.update(() => {
      const root = $getRoot();
      root.clear();
      const banner = $createBannerNode('tip');
      banner.append($createParagraphNode().append($createTextNode('Custom content.')));
      root.append(banner);
    });
    await tick();

    // Renders with its data-attribute styling hook.
    expect(controller.html()).toContain('data-demo-banner="tip"');
    expect(controller.html()).toContain('Custom content.');

    // The JSON value model carries the label under the schema's field name.
    const node = controller.json()!.root.children[0]! as {
      type: string;
      label?: string;
    };
    expect(node.type).toBe('banner');
    expect(node.label).toBe('tip');

    // HTML round-trip through the forms boundary (the setHtml/writeValue
    // path): the attribute-gated importer claims the div back.
    controller.setHtml(controller.html());
    await tick();

    const reimported = controller.json()!.root.children[0]! as {
      type: string;
      label?: string;
    };
    expect(reimported.type).toBe('banner');
    expect(reimported.label).toBe('tip');
    expect(controller.html()).toContain('Custom content.');

    // JSON round-trip: the schema parser reads the label back.
    controller.editor.setEditorState(controller.editor.parseEditorState(controller.json()!));
    await tick();

    const reparsed = controller.json()!.root.children[0]! as {
      type: string;
      label?: string;
    };
    expect(reparsed.type).toBe('banner');
    expect(reparsed.label).toBe('tip');
  });

  it('does not claim unmarked divs (attribute gate)', async () => {
    // An ungated div fetcher would silently steal every div (the conversion
    // cache picks the highest-priority non-null fetcher). Pin the negative:
    // only the marked div becomes a banner.
    controller.setHtml('<div>plain</div><div data-demo-banner="tip"><p>x</p></div>');
    await tick();

    const types = controller.json()!.root.children.map((child) => child.type);
    expect(types.filter((type) => type === 'banner').length).toBe(1);
    expect(types).not.toContain('callout');
  });
});
