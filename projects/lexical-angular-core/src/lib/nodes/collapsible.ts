import {
  $applyNodeReplacement,
  $getDocument,
  booleanValue,
  type DOMConversionOutput,
  type DOMExportOutput,
  type EditorConfig,
  ElementNode,
  isHTMLElement,
  type LexicalEditor,
  type LexicalNode,
  nodeSchema,
  type NodeKey,
  withField,
} from 'lexical';

const collapsibleContainerSchema = nodeSchema<CollapsibleContainerNode>()({
  // Missing `open` in serialized JSON parses as open — the same default the
  // constructor gives a fresh node.
  open: withField(booleanValue(true), { field: '__open' }),
});

/**
 * The collapsible section container: groups a {@link CollapsibleTitleNode}
 * (conventionally its first child) with the block content it hides.
 *
 * Headless contract:
 *
 * - Open/closed state rides on the `data-la-collapsible` HTML attribute
 *   (`"open"` / `"closed"`) — consumers theme and hide closed content via
 *   CSS, e.g. `[data-la-collapsible="closed"] > :not([data-la-collapsible-title]) { display: none }`.
 * - State changes go through {@link CollapsibleContainerNode.setOpen} or the
 *   selection-based `TOGGLE_COLLAPSIBLE_COMMAND` (registered by default).
 * - The title/node pairing is a convention, not an enforced invariant: a
 *   stray title outside a container imports as a lone title node.
 */
export class CollapsibleContainerNode extends ElementNode {
  /** @internal */
  __open: boolean;

  override $config() {
    return this.config('collapsible-container', {
      extends: ElementNode,
      importDOM: {
        // Attribute-gated: only claims divs carrying the collapsible marker.
        div: (node) =>
          node.hasAttribute('data-la-collapsible')
            ? { conversion: $convertCollapsibleContainerElement, priority: 1 }
            : null,
      },
      json: collapsibleContainerSchema,
    });
  }

  /** No required arguments — see the `CalloutNode` constructor note. */
  constructor(open: boolean = true, key?: NodeKey) {
    super(key);
    this.__open = open;
  }

  // --- State -----------------------------------------------------------------

  getOpen(): boolean {
    return this.getLatest().__open;
  }

  setOpen(open: boolean): this {
    const writable = this.getWritable();
    writable.__open = open;
    return writable;
  }

  // --- View ------------------------------------------------------------------

  override createDOM(_config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('div');
    element.setAttribute('data-la-collapsible', this.stateAttribute());
    return element;
  }

  override updateDOM(prevNode: this, dom: HTMLElement, _config: EditorConfig): boolean {
    if (prevNode.__open !== this.__open) {
      dom.setAttribute('data-la-collapsible', this.stateAttribute());
    }
    return false;
  }

  override exportDOM(editor: LexicalEditor): DOMExportOutput {
    const { element } = super.exportDOM(editor);
    if (isHTMLElement(element) && this.isEmpty()) {
      element.append($getDocument().createElement('br'));
    }
    return { element };
  }

  private stateAttribute(): string {
    return this.__open ? 'open' : 'closed';
  }
}

/**
 * The title row of a {@link CollapsibleContainerNode}. Carries no state of
 * its own — the container owns the open/closed flag.
 */
export class CollapsibleTitleNode extends ElementNode {
  override $config() {
    return this.config('collapsible-title', {
      extends: ElementNode,
      importDOM: {
        div: (node) =>
          node.hasAttribute('data-la-collapsible-title')
            ? { conversion: $convertCollapsibleTitleElement, priority: 1 }
            : null,
      },
    });
  }

  override createDOM(_config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('div');
    element.setAttribute('data-la-collapsible-title', '');
    return element;
  }

  override updateDOM(_prevNode: this, _dom: HTMLElement, _config: EditorConfig): boolean {
    return false;
  }

  override exportDOM(editor: LexicalEditor): DOMExportOutput {
    const { element } = super.exportDOM(editor);
    if (isHTMLElement(element) && this.isEmpty()) {
      element.append($getDocument().createElement('br'));
    }
    return { element };
  }
}

function $convertCollapsibleContainerElement(element: HTMLElement): DOMConversionOutput {
  return {
    node: $createCollapsibleContainerNode(element.getAttribute('data-la-collapsible') === 'open'),
  };
}

function $convertCollapsibleTitleElement(): DOMConversionOutput {
  return { node: $createCollapsibleTitleNode() };
}

/** Creates a {@link CollapsibleContainerNode} (open by default). */
export function $createCollapsibleContainerNode(open: boolean = true): CollapsibleContainerNode {
  return $applyNodeReplacement(new CollapsibleContainerNode(open));
}

/** Creates a {@link CollapsibleTitleNode}. */
export function $createCollapsibleTitleNode(): CollapsibleTitleNode {
  return $applyNodeReplacement(new CollapsibleTitleNode());
}

/** Returns true if the given node is a {@link CollapsibleContainerNode}. */
export function $isCollapsibleContainerNode(
  node: LexicalNode | null | undefined,
): node is CollapsibleContainerNode {
  return node instanceof CollapsibleContainerNode;
}

/** Returns true if the given node is a {@link CollapsibleTitleNode}. */
export function $isCollapsibleTitleNode(
  node: LexicalNode | null | undefined,
): node is CollapsibleTitleNode {
  return node instanceof CollapsibleTitleNode;
}
