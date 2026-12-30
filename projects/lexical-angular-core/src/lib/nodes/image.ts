import {
  $applyNodeReplacement,
  $getDocument,
  DecoratorNode,
  type DOMConversionOutput,
  type EditorConfig,
  type LexicalNode,
  type LexicalParseJSON,
  nodeSchema,
  type NodeKey,
  type SerializedLexicalNode,
  type SerializedPartial,
  type Spread,
  stringValue,
  transformValue,
  withField,
} from 'lexical';

import { isSafeResourceUrl, setSafeResourceSrc } from './url';

/**
 * Serialized form of an {@link ImageNode}. The schema below is the single
 * source of truth for parsing these properties; the type exists for typed
 * `exportJSON`/`updateFromJSON` signatures (declaration merging, the pattern
 * `@lexical/link` uses for `LinkNode`).
 */
export type SerializedImageNode = Spread<
  {
    /** The image source URL (import-validated; see `nodes/url.ts`). */
    src: string;
    /** Alternative text for the image. */
    altText: string;
  },
  SerializedLexicalNode
>;

const imageNodeSchema = nodeSchema<ImageNode>()({
  // Parsing is fail-secure: a src that does not pass the policy — e.g. from
  // persisted JSON re-loaded through `parseEditorState`, or from the
  // `application/x-lexical-editor` clipboard MIME path, which bypasses the
  // DOM importers — parses to the default instead of entering node state.
  src: withField(
    transformValue(stringValue(''), (value) => (isSafeResourceUrl(value, true) ? value : '')),
    { field: '__src' },
  ),
  altText: withField(stringValue(''), { field: '__altText' }),
});

export interface ImageNode {
  exportJSON(compact?: false): SerializedImageNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedImageNode>;
  updateFromJSON(serializedNode: LexicalParseJSON<SerializedImageNode>): this;
}

/**
 * An embedded image: a block-level void decorator rendering a plain `<img>`.
 *
 * Headless contract:
 *
 * - The element is `<img src="…" alt="…">`; style it with plain CSS.
 * - `src` is policy-gated on every input channel (plan §8, revisited for M2;
 *   the full model is documented in `nodes/url.ts`):
 *   1. **DOM import** — the `img` importer rejects anything
 *      {@link isSafeResourceUrl} does not positively accept (the paste/drop
 *      path never passes through DOMPurify, so the importer is its gate).
 *   2. **JSON import** — the schema's `transformValue` parser normalizes a
 *      rejected src to the default, closing the `parseEditorState` and
 *      clipboard-MIME paths.
 *   3. **DOM write** — `createDOM`/`updateDOM` only write a `src` the policy
 *      accepts, so a programmatically-set dangerous URL renders without one
 *      rather than crashing or echoing back (the `LinkNode.sanitizeUrl`
 *      posture).
 * - Allowed schemes: `http:`/`https:`, `data:image/*`, and schemeless
 *   (relative) values. `data:` non-image and every other scheme are
 *   rejected — scripts never run in an `<img>` context, but there is no
 *   reason to carry arbitrary `data:` payloads either.
 *
 * Registered by default — see `LaEditorConfig.nodes` for the mechanism.
 */
export class ImageNode extends DecoratorNode<null> {
  /** @internal */
  __src: string;
  /** @internal */
  __altText: string;

  override $config() {
    return this.config('image', {
      extends: DecoratorNode,
      importDOM: {
        // Core Lexical registers no `img` importer, so this fetcher is the
        // tag's only claimant — no priority contest with another node.
        img: () => ({ conversion: $convertImageElement, priority: 0 }),
      },
      json: imageNodeSchema,
    });
  }

  /**
   * No required arguments: `$config()` synthesizes `clone`/`importJSON` by
   * invoking the constructor, and the schema-driven `afterCloneFrom` carries
   * `__src`/`__altText` across clones.
   */
  constructor(src: string = '', altText: string = '', key?: NodeKey) {
    super(key);
    this.__src = src;
    this.__altText = altText;
  }

  // --- State -----------------------------------------------------------------

  getSrc(): string {
    return this.getLatest().__src;
  }

  setSrc(src: string): this {
    const writable = this.getWritable();
    writable.__src = src;
    return writable;
  }

  getAltText(): string {
    return this.getLatest().__altText;
  }

  setAltText(altText: string): this {
    const writable = this.getWritable();
    writable.__altText = altText;
    return writable;
  }

  // --- View ------------------------------------------------------------------

  /** Block-level void: the caret steps over it, never inside it. */
  override isInline(): false {
    return false;
  }

  override createDOM(_config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('img');
    setSafeResourceSrc(element, this.__src, true);
    element.setAttribute('alt', this.__altText);
    return element;
  }

  override updateDOM(prevNode: this, dom: HTMLElement, _config: EditorConfig): boolean {
    if (prevNode.__src !== this.__src) {
      setSafeResourceSrc(dom, this.__src, true);
    }
    if (prevNode.__altText !== this.__altText) {
      dom.setAttribute('alt', this.__altText);
    }
    return false;
  }

  // No exportDOM override needed: the base writes createDOM's element, so
  // the attribute gate above covers the HTML export path too.
}

function $convertImageElement(element: HTMLElement): DOMConversionOutput {
  const src = element.getAttribute('src') ?? '';
  if (!isSafeResourceUrl(src, true)) {
    // Fail-secure: drop the element rather than import a node whose src
    // would not render anyway (the DOM-write gate would strip it).
    return { node: null };
  }
  return { node: $createImageNode(src, element.getAttribute('alt') ?? '') };
}

/** Creates an {@link ImageNode} with the given source and alt text. */
export function $createImageNode(src: string = '', altText: string = ''): ImageNode {
  return $applyNodeReplacement(new ImageNode(src, altText));
}

/** Returns true if the given node is an {@link ImageNode}. */
export function $isImageNode(node: LexicalNode | null | undefined): node is ImageNode {
  return node instanceof ImageNode;
}
