# 0.1.0 (2026-12-31)

### Bug Fixes

- none

### Features

- `@npeersab/lexical-angular` — headless, structured-content WYSIWYG editor for Angular built on Lexical: signals-based `LaEditorController` and `<la-editor>` component, `ControlValueAccessor` with HTML/JSON value channels (pending value/disabled buffers), and structured nodes (callout, collapsible, image, embed) with a custom-node registration mechanism.
- `@npeersab/lexical-angular-ui` — optional UI package: `la-toolbar-button` primitive, a default toolbar, a bubble menu and a self-contained link editor. A pure dispatcher over the core's signals and commands — usable alongside a hand-rolled toolbar.
- Keyboard navigation and accessibility: APG toolbar pattern with roving tab stops (arrow keys with wrap, Home/End), self-healing tab stops, focus restoration on popover close, and a `role="textbox"` editor root with an optional `aria-label`.
- Prebuilt light and dark themes: `@npeersab/lexical-angular-ui/styles/light.css` and `@npeersab/lexical-angular-ui/styles/dark.css`.
- SSR hardening: `<la-editor>` skips its Lexical mount on the server (renders an empty editable surface; form values buffer and apply on the client after hydration), and `setHtml` throws a descriptive error without a DOM — pinned by a bare-Node smoke check.
