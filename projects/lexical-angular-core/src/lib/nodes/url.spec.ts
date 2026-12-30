import { isSafeResourceUrl } from './url';

describe('isSafeResourceUrl (resource URL policy)', () => {
  // The policy is fail-secure: anything that is not positively safe is
  // rejected. Images allow data:image/*; embeds (iframes) never do.

  describe('accepted for both images and embeds', () => {
    it('accepts http(s) URLs in any scheme case', () => {
      expect(isSafeResourceUrl('http://example.com/a', false)).toBe(true);
      expect(isSafeResourceUrl('https://example.com/a', false)).toBe(true);
      expect(isSafeResourceUrl('HTTPS://EXAMPLE.COM/a', true)).toBe(true);
    });

    it('accepts schemeless values (they resolve against the host page)', () => {
      expect(isSafeResourceUrl('/assets/a.png', false)).toBe(true);
      expect(isSafeResourceUrl('assets/a.png', false)).toBe(true);
      expect(isSafeResourceUrl('//cdn.example.com/a.png', false)).toBe(true);
      expect(isSafeResourceUrl('#section', false)).toBe(true);
      expect(isSafeResourceUrl('?q=1', false)).toBe(true);
    });
  });

  describe('rejected for both images and embeds', () => {
    it('rejects script-bearing schemes', () => {
      expect(isSafeResourceUrl('javascript:alert(1)', true)).toBe(false);
      expect(isSafeResourceUrl('JaVaScRiPt:alert(1)', false)).toBe(false);
      expect(isSafeResourceUrl('vbscript:msgbox(1)', false)).toBe(false);
    });

    it('rejects other non-embeddable schemes', () => {
      expect(isSafeResourceUrl('file:///etc/passwd', false)).toBe(false);
      expect(isSafeResourceUrl('blob:https://x/abc', false)).toBe(false);
      expect(isSafeResourceUrl('about:blank', false)).toBe(false);
      expect(isSafeResourceUrl('mailto:someone@example.com', false)).toBe(false);
    });

    it('rejects values with C0 control characters or DEL (scheme obfuscation)', () => {
      // Browsers ignore these when resolving a scheme (WHATWG URL parsing
      // strips ASCII tab/newline), so 'java\x09script:' must not pass.
      expect(isSafeResourceUrl('java\x00script:alert(1)', true)).toBe(false);
      expect(isSafeResourceUrl('java\tscript:alert(1)', false)).toBe(false);
      expect(isSafeResourceUrl('java\nscript:alert(1)', false)).toBe(false);
      expect(isSafeResourceUrl('https://exa\u007Fmple.com', false)).toBe(false);
    });

    it('rejects scheme obfuscation via leading/trailing whitespace', () => {
      expect(isSafeResourceUrl('  javascript:alert(1)', true)).toBe(false);
      expect(isSafeResourceUrl('\t\njavascript:alert(1)', false)).toBe(false);
      expect(isSafeResourceUrl('javascript:alert(1)  ', false)).toBe(false);
    });

    it('rejects empty and whitespace-only values', () => {
      expect(isSafeResourceUrl('', true)).toBe(false);
      expect(isSafeResourceUrl('   ', false)).toBe(false);
    });
  });

  describe('data: URIs', () => {
    it('accepts data:image/* for images only', () => {
      expect(isSafeResourceUrl('data:image/png;base64,aGVsbG8=', true)).toBe(true);
      expect(isSafeResourceUrl('DATA:IMAGE/PNG;base64,x', true)).toBe(true);
      // SVG-as-image cannot run scripts (image context disables them), so
      // the posture matches DOMPurify's DATA_URI_TAGS treatment of <img>.
      expect(isSafeResourceUrl('data:image/svg+xml,<svg/>', true)).toBe(true);
      // Iframes must never see data: — a data: iframe can execute scripts.
      expect(isSafeResourceUrl('data:image/png;base64,aGVsbG8=', false)).toBe(false);
    });

    it('rejects non-image data: URIs even for images', () => {
      expect(isSafeResourceUrl('data:text/html,<script>alert(1)</script>', true)).toBe(false);
      expect(isSafeResourceUrl('data:application/json,{}', true)).toBe(false);
      // A lookalike scheme is not data:.
      expect(isSafeResourceUrl('dataimagex:foo', true)).toBe(false);
    });
  });
});
