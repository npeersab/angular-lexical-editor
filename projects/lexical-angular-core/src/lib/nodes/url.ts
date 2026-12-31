/**
 * URL policy shared by the resource-bearing structured nodes
 * (`ImageNode`, `EmbedNode`).
 *
 * The paste/drop path is NOT DOMPurify-sanitized — it relies on
 * registered-node import (plan §8: "revisit when M2 adds image/embed
 * nodes"). These nodes' importers are the gate on that path, so scheme
 * validation lives here rather than at a central boundary:
 *
 * - Explicit schemes are allowlisted: `http:`/`https:` everywhere, plus
 *   `data:image/*` for images only (matching DOMPurify's own
 *   `DATA_URI_TAGS` treatment of `<img>` — scripts never run in an `<img>`
 *   context; a `data:` iframe, by contrast, can execute scripts, so embeds
 *   never allow `data:`).
 * - Schemeless values (relative paths, protocol-relative `//host/…`,
 *   fragments) are allowed: they resolve against the host page and cannot
 *   carry a script scheme.
 * - Values containing C0 control characters or DEL are rejected outright:
 *   browsers ignore these when resolving a scheme (the obfuscation
 *   `LinkNode.sanitizeUrl` guards against — `java\x00script:`, and WHATWG
 *   URL parsing strips ASCII tab/newline), and no legitimate URL contains
 *   them. Leading/trailing spaces are trimmed first, mirroring the browser.
 *
 * The three input channels, and their gate:
 *
 * - **DOM import** (`setHtml`, paste/drop): the node importers drop anything
 *   the policy rejects — the gate on the unsanitized paste path.
 * - **JSON import** (`parseEditorState`/`setEditorState`, and the
 *   `application/x-lexical-editor` clipboard MIME path, which bypasses the
 *   DOM importers): the node schemas run the policy in their `transformValue`
 *   parsers, so a rejected URL parses to the default instead of entering node
 *   state.
 * - **Programmatic setters**: the consumer's own code writing its own value
 *   is trusted input (same posture as `LinkNode` URLs); the DOM-write gate
 *   keeps a rejected URL from rendering — and from the HTML export — while
 *   the JSON value model carries the stored value as-is and the schema gate
 *   normalizes it on any re-import.
 */

// eslint-disable-next-line no-control-regex
const CONTROL_OR_DEL = /[\u0000-\u001F\u007F]/;
const EXPLICIT_SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const DATA_IMAGE_PREFIX = 'data:image/';

/**
 * Whether `url` is safe to write into an `src` attribute of an embeddable
 * resource element. Returns `false` for anything that is not positively
 * safe (fail-secure, like `LinkNode.sanitizeUrl`).
 *
 * @param allowDataImage - images allow `data:image/*`; iframes must not.
 */
export function isSafeResourceUrl(url: string, allowDataImage: boolean): boolean {
  if (CONTROL_OR_DEL.test(url)) {
    return false;
  }
  // Browsers strip leading/trailing C0-control-or-space from URLs; mirror
  // that before scheme detection so ' javascript:x' cannot slip through.
  // eslint-disable-next-line no-control-regex
  const trimmed = url.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
  if (trimmed === '') {
    // An empty src is useless and can resolve against the document base
    // URL in some contexts — fail-secure drops it.
    return false;
  }
  const schemeMatch = EXPLICIT_SCHEME.exec(trimmed);
  if (schemeMatch === null) {
    // Schemeless: relative / protocol-relative / fragment — safe.
    return true;
  }
  const scheme = schemeMatch[1]!.toLowerCase();
  if (scheme === 'http' || scheme === 'https') {
    return true;
  }
  return (
    allowDataImage &&
    scheme === 'data' &&
    trimmed.slice(0, DATA_IMAGE_PREFIX.length).toLowerCase() === DATA_IMAGE_PREFIX
  );
}

/**
 * Writes `url` into an element's `src` attribute when — and only when —
 * {@link isSafeResourceUrl} accepts it; an invalid value removes the
 * attribute instead (fail-secure: nothing dangerous renders, nothing
 * throws). This is the output-sanitization half of the policy — the import
 * half drops invalid nodes at conversion time.
 */
export function setSafeResourceSrc(
  element: HTMLElement,
  url: string,
  allowDataImage: boolean,
): void {
  if (isSafeResourceUrl(url, allowDataImage)) {
    element.setAttribute('src', url);
  } else {
    element.removeAttribute('src');
  }
}
