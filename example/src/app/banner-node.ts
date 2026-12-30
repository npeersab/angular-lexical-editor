import {
  $applyNodeReplacement,
  $getDocument,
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

/**
 * A consumer-defined custom block — the `LaEditorConfig.nodes` mechanism in
 * action. Nothing here ships with the library: this file is the demo's own
 * node, registered through `[config]` on `<la-editor>`. It follows the same
 * modern-node pattern the library's own custom blocks use (`$config()` +
 * `nodeSchema`, no legacy `getType`/`clone`/`importJSON` boilerplate):
 *
 * - `importDOM` is **attribute-gated**: it only claims `<div>`s carrying the
 *   banner marker, so it can never steal a `div` from another importer.
 * - `createDOM`/`updateDOM` write the marker as the styling hook — the
 *   headless contract: no classes, theme with plain CSS (see `styles.css`).
 * - The `nodeSchema` is the single source of truth for the JSON round-trip;
 *   the declaration-merged interface types `exportJSON`/`updateFromJSON`.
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

export interface BannerNode {
  exportJSON(compact?: false): SerializedBannerNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedBannerNode>;
  updateFromJSON(serializedNode: LexicalParseJSON<SerializedBannerNode>): this;
}

export class BannerNode extends ElementNode {
  /** @internal */
  __label: string;

  override $config() {
    return this.config('banner', {
      extends: ElementNode,
      importDOM: {
        // Attribute-gated (same convention as the library's own custom
        // blocks): only claims divs carrying the banner marker.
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

export function $createBannerNode(label: string = ''): BannerNode {
  return $applyNodeReplacement(new BannerNode(label));
}
