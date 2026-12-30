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
 * Serialized form of an {@link EmbedNode}. The schema below is the single
 * source of truth for parsing these properties; the type exists for typed
 * `exportJSON`/`updateFromJSON` signatures (declaration merging, the pattern
 * `@lexical/link` uses for `LinkNode`).
 */
export type SerializedEmbedNode = Spread<
  {
    /** The embed source URL (import-validated; see `nodes/url.ts`). */
    url: string;
  },
  SerializedLexicalNode
>;

const embedNodeSchema = nodeSchema<EmbedNode>()({
  // Parsing is fail-secure: a url that does not pass the policy — e.g. from
  // persisted JSON re-loaded through `parseEditorState`, or from the
  // `application/x-lexical-editor` clipboard MIME path, which bypasses the
  // DOM importers — parses to the default instead of entering node state.
  url: withField(
    transformValue(stringValue(''), (value) => (isSafeResourceUrl(value, false) ? value : '')),
    { field: '__url' },
  ),
});

export interface EmbedNode {
  exportJSON(compact?: false): SerializedEmbedNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedEmbedNode>;
  updateFromJSON(serializedNode: LexicalParseJSON<SerializedEmbedNode>): this;
}

/**
 * An embedded resource (video, map, …): a block-level void decorator
 * rendering a plain `<iframe>`.
 *
 * Headless contract:
 *
 * - The element is `<iframe src="…">`; style it with plain CSS. Only `src`
 *   is carried — no `srcdoc`, `sandbox`, or other attributes: the forms
 *   value round-trips the URL, and the host page owns the iframe policy.
 *   (`setHtml` allows the `iframe` tag through DOMPurify for this reason;
 *   `srcdoc` stays stripped.)
 * - `url` is policy-gated on every input channel, exactly like
 *   {@link ImageNode}: the `iframe` importer rejects anything
 *   {@link isSafeResourceUrl} does not positively accept (the paste/drop path
 *   never passes through DOMPurify), the schema's `transformValue` parser
 *   closes the JSON/clipboard-MIME path, and `createDOM`/`updateDOM` only
 *   write an accepted `src`.
 * - Allowed schemes: `http:`/`https:` and schemeless (relative) values.
 *   `data:` is never allowed here — unlike an `<img>`, a `data:` iframe can
 *   execute scripts — and neither can any other explicit scheme.
 *
 * Registered by default — see `LaEditorConfig.nodes` for the mechanism.
 */
export class EmbedNode extends DecoratorNode<null> {
  /** @internal */
  __url: string;

  override $config() {
    return this.config('embed', {
      extends: DecoratorNode,
      importDOM: {
        // Core Lexical registers no `iframe` importer, so this fetcher is
        // the tag's only claimant.
        iframe: () => ({ conversion: $convertEmbedElement, priority: 0 }),
      },
      json: embedNodeSchema,
    });
  }

  /**
   * No required arguments: `$config()` synthesizes `clone`/`importJSON` by
   * invoking the constructor, and the schema-driven `afterCloneFrom` carries
   * `__url` across clones.
   */
  constructor(url: string = '', key?: NodeKey) {
    super(key);
    this.__url = url;
  }

  // --- State -----------------------------------------------------------------

  getUrl(): string {
    return this.getLatest().__url;
  }

  setUrl(url: string): this {
    const writable = this.getWritable();
    writable.__url = url;
    return writable;
  }

  // --- View ------------------------------------------------------------------

  /** Block-level void: the caret steps over it, never inside it. */
  override isInline(): false {
    return false;
  }

  override createDOM(_config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('iframe');
    // Embeds never allow data: (a data: iframe can execute scripts).
    setSafeResourceSrc(element, this.__url, false);
    return element;
  }

  override updateDOM(prevNode: this, dom: HTMLElement, _config: EditorConfig): boolean {
    if (prevNode.__url !== this.__url) {
      setSafeResourceSrc(dom, this.__url, false);
    }
    return false;
  }

  // No exportDOM override needed: the base writes createDOM's element, so
  // the attribute gate above covers the HTML export path too.
}

function $convertEmbedElement(element: HTMLElement): DOMConversionOutput {
  const url = element.getAttribute('src') ?? '';
  if (!isSafeResourceUrl(url, false)) {
    // Fail-secure: drop the element rather than import a node whose url
    // would not render anyway (the DOM-write gate would strip it).
    return { node: null };
  }
  return { node: $createEmbedNode(url) };
}

/** Creates an {@link EmbedNode} with the given source URL. */
export function $createEmbedNode(url: string = ''): EmbedNode {
  return $applyNodeReplacement(new EmbedNode(url));
}

/** Returns true if the given node is an {@link EmbedNode}. */
export function $isEmbedNode(node: LexicalNode | null | undefined): node is EmbedNode {
  return node instanceof EmbedNode;
}
