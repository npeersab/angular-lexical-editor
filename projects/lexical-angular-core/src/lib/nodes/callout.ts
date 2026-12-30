import {
  $applyNodeReplacement,
  $getDocument,
  type DOMConversionOutput,
  type DOMExportOutput,
  type EditorConfig,
  ElementNode,
  isHTMLElement,
  type LexicalEditor,
  type LexicalNode,
  type LexicalParseJSON,
  type NodeKey,
  nodeSchema,
  type SerializedElementNode,
  type SerializedPartial,
  type Spread,
  stringValue,
  withField,
} from 'lexical';

/**
 * Serialized form of a {@link CalloutNode}. The schema below is the single
 * source of truth for parsing these properties; the type exists for typed
 * `exportJSON`/`updateFromJSON` signatures (declaration merging, the pattern
 * `@lexical/link` uses for `LinkNode`).
 */
export type SerializedCalloutNode = Spread<
  {
    /**
     * The callout's kind — free-form (e.g. `info`, `warning`, `success`) so
     * consumers can theme their own set. Defaults to `info`.
     */
    calloutType: string;
  },
  SerializedElementNode
>;

const calloutNodeSchema = nodeSchema<CalloutNode>()({
  // The property *is* its field in both directions — the conventional
  // getCalloutType/setCalloutType accessors stay the public authority.
  calloutType: withField(stringValue('info'), {
    field: '__calloutType',
  }),
});

export interface CalloutNode {
  exportJSON(compact?: false): SerializedCalloutNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedCalloutNode>;
  updateFromJSON(serializedNode: LexicalParseJSON<SerializedCalloutNode>): this;
}

/**
 * A callout block: a styled container for rich text (notes, warnings, tips,
 * …). Headless contract:
 *
 * - The kind rides on the `data-la-callout` HTML attribute — consumers theme
 *   via `[data-la-callout="…"]` CSS (the library ships no chrome).
 * - Children are arbitrary block content (paragraphs, lists, …).
 * - The kind is free-form; the default is `info`.
 *
 * Registered by default — see `LaEditorConfig.nodes` for the mechanism.
 */
export class CalloutNode extends ElementNode {
  /** @internal */
  __calloutType: string;

  override $config() {
    return this.config('callout', {
      extends: ElementNode,
      importDOM: {
        // Attribute-gated: only claims divs carrying the callout marker, so
        // it can never steal a `div` from another importer.
        div: (node) =>
          node.hasAttribute('data-la-callout')
            ? { conversion: $convertCalloutElement, priority: 1 }
            : null,
      },
      json: calloutNodeSchema,
    });
  }

  /**
   * No required arguments: `$config()` synthesizes `clone`/`importJSON` by
   * invoking the constructor, and the schema-driven `afterCloneFrom` carries
   * `__calloutType` across clones.
   */
  constructor(calloutType: string = 'info', key?: NodeKey) {
    super(key);
    this.__calloutType = calloutType;
  }

  // --- State -----------------------------------------------------------------

  getCalloutType(): string {
    return this.getLatest().__calloutType;
  }

  setCalloutType(calloutType: string): this {
    const writable = this.getWritable();
    writable.__calloutType = calloutType;
    return writable;
  }

  // --- View ------------------------------------------------------------------

  override createDOM(_config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('div');
    element.setAttribute('data-la-callout', this.__calloutType);
    return element;
  }

  override updateDOM(prevNode: this, dom: HTMLElement, _config: EditorConfig): boolean {
    if (prevNode.__calloutType !== this.__calloutType) {
      dom.setAttribute('data-la-callout', this.__calloutType);
    }
    return false;
  }

  override exportDOM(editor: LexicalEditor): DOMExportOutput {
    const { element } = super.exportDOM(editor);
    if (isHTMLElement(element) && this.isEmpty()) {
      // Same as QuoteNode/ParagraphNode: an empty block would collapse in
      // rendered HTML without a line break inside.
      element.append($getDocument().createElement('br'));
    }
    return { element };
  }
}

function $convertCalloutElement(element: HTMLElement): DOMConversionOutput {
  // A valueless or empty attribute (`<div data-la-callout>`) reads as '' —
  // treat it as the default kind, matching the constructor and schema
  // defaults. (A truthiness check would also rewrite the kind "0", a
  // legitimate free-form value.)
  const raw = element.getAttribute('data-la-callout');
  return { node: $createCalloutNode(raw === null || raw === '' ? 'info' : raw) };
}

/** Creates a {@link CalloutNode} of the given kind. */
export function $createCalloutNode(calloutType: string = 'info'): CalloutNode {
  return $applyNodeReplacement(new CalloutNode(calloutType));
}

/** Returns true if the given node is a {@link CalloutNode}. */
export function $isCalloutNode(node: LexicalNode | null | undefined): node is CalloutNode {
  return node instanceof CalloutNode;
}
