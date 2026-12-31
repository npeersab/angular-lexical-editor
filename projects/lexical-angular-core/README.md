# @npeersab/lexical-angular

A headless, structured-content WYSIWYG editor core for Angular, built on [Lexical](https://lexical.dev/).

> **Status:** `0.1.0` — initial release. Rich text, lists, links, tables, callouts, collapsible sections, images and embeds ship in the default node set, with commands, undo/redo and HTML/JSON value channels. Toolbar and menus ship in the separate, optional package [`@npeersab/lexical-angular-ui`](../lexical-angular-ui/README.md). The editable region carries minimal default styling (border, padding, focus ring), customizable via the `--la-border`, `--la-border-focus` and `--la-focus-ring` CSS variables.

## What this does

It mounts a Lexical editor inside an Angular component and provides a clean **signal bridge** between Lexical's editor state and Angular:

- Lexical's input runs **outside `NgZone`** (`runOutsideAngular`), so keystrokes don't trigger full-application change detection. The `NgZone` injection is optional, so the component also works in zoneless apps — the configuration verified by this repo's tests.
- An update listener reads the editor state and writes it into reactive **signals** (`html`, `text`, `json`, `activeMarks`, `canUndo`, `canRedo`).
- Combined with `OnPush` + zoneless change detection, only the bindings that actually changed re-render.
- A `LaEditorController` owns the editor and exposes the same signals plus `exec`/`update`/`read` — usable headlessly, without the component.
- The `<la-editor>` component is a `ControlValueAccessor`: HTML in via `ngModel`/`formControl`, HTML out on genuine content edits only (programmatic imports never echo back).

## Installation

```bash
npm install @npeersab/lexical-angular lexical @lexical/rich-text @lexical/list @lexical/link @lexical/extension @lexical/code @lexical/history @lexical/html @lexical/table
```

### Peer dependencies

| Peer dependency      | Version   |
| -------------------- | --------- |
| `@angular/common`    | `^22.3.0` |
| `@angular/core`      | `^22.3.0` |
| `@angular/forms`     | `^22.3.0` |
| `lexical`            | `^0.54.0` |
| `@lexical/html`      | `^0.54.0` |
| `@lexical/rich-text` | `^0.54.0` |
| `@lexical/list`      | `^0.54.0` |
| `@lexical/link`      | `^0.54.0` |
| `@lexical/extension` | `^0.54.0` |
| `@lexical/code`      | `^0.54.0` |
| `@lexical/history`   | `^0.54.0` |
| `@lexical/table`     | `^0.54.0` |

`dompurify` is a direct dependency. It sanitizes everything imported through `writeValue`/`setHtml` (with `<iframe>` explicitly allowed so embeds round-trip; `srcdoc` stays stripped). Paste/drop is **not** DOMPurify-sanitized; it relies on Lexical's registered-node import instead (`$generateNodesFromDOM` materializes only registered node types). Resource URLs (`<img src>`, `<iframe src>`) are scheme-checked on every input channel — node importer, JSON/schema parser, and DOM write (see [Resource URL policy](#resource-url-policy)). Link URLs are scheme-checked on export. If you register node types that import arbitrary HTML via `config.nodes`, revisit this boundary.

## Usage

### Forms (two-way binding)

The component is a standard `ControlValueAccessor`, so it works with every Angular forms API:

```html
<!-- Template-driven -->
<la-editor [(ngModel)]="content" name="body" />

<!-- Reactive -->
<la-editor [formControl]="control" />

<!-- Signal Forms (stable in Angular 22+) — binds via the ControlValueAccessor
     interop; no extra integration needed -->
<la-editor [formField]="myForm.body" />
```

```ts
content = '<p>Hello</p>';
control = new FormControl('<p>Hello</p>');

// Signal Forms
model = signal({ body: '<p>Hello</p>' });
myForm = form(this.model);
```

### Controller + toolbar signals

```html
<la-editor (ready)="editor = $event" />

<button (click)="editor.exec(FORMAT_TEXT_COMMAND, 'bold')">Bold</button>
<button (click)="editor.exec(UNDO_COMMAND)" [disabled]="!editor.canUndo()">Undo</button>

<p>active marks: {{ editor.activeMarks() | json }}</p>
```

```ts
editor?: LaEditorController; // set from (ready)
```

### Headless (no component)

```ts
import { LaEditorController } from '@npeersab/lexical-angular';

const controller = new LaEditorController({ historyDelay: 300 });
controller.mount(document.querySelector('#host')!);
controller.setHtml('<p>Hi</p>');
controller.onUpdate = ({ html }) => save(html);
// ...
controller.destroy();
```

### Configuration

`[config]` is read once at init (Lexical's node set is fixed at editor construction — there is no runtime node registration):

```ts
{
  nodes: [MyCustomNode],          // extra Lexical node classes
  plugins: [(editor) => { /* ... */ return () => {/* dispose */}; }],
  historyDelay: 500,              // undo/redo merge window (ms)
}
```

### Accessibility

The editing surface renders as a `role="textbox"` with `aria-multiline="true"`
(Lexical sets no ARIA attributes of its own — the component owns them). Give
it an accessible name with `[ariaLabel]`:

```html
<la-editor [ariaLabel]="'Article body'" />
```

### SSR (server-side rendering)

Lexical needs a real DOM, so the editor does **not** mount on the server. On the
server `<la-editor>` renders its editable surface empty and stays inert:

- Values written through the forms layer (`writeValue`) and `setDisabledState`
  calls buffer instead of touching the DOM. On the client the component mounts
  and the forms layer re-applies the bound value, so the editor receives the
  content — nothing is lost across the boundary.
- `(ready)` does not fire on the server and the `controller` property is
  `undefined` there.
- A headless `LaEditorController` can still be constructed on the server, but
  `setHtml()` throws a descriptive error without a DOM (`DOMParser` is
  unavailable) — don't import content server-side.

On the client the editor mounts during the initial render / hydration pass and
becomes interactive as usual. The server-rendered HTML therefore does not
include the editor's content — the same trade-off every DOM-driven editor makes
under SSR. `scripts/ssr-smoke.mjs` pins the no-DOM posture (see Testing).

## Structured content

The default node set ships beyond rich text: **tables, callouts, collapsible
sections, images and embeds**. The library is headless — nodes render bare,
semantic HTML and every styling hook is a `data-*` attribute, so consumers
theme with plain CSS (no classes ship):

| Node        | Rendered HTML                                                                  | Styling hook                                                                           | JSON fields            |
| ----------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ---------------------- |
| Table       | `<table><tr><td>` (`@lexical/table` nodes)                                     | tag selectors                                                                          | `@lexical/table` shape |
| Callout     | `<div data-la-callout="<kind>">`                                               | `[data-la-callout="info"]`, … (kind is free-form, default `info`)                      | `calloutType`          |
| Collapsible | `<div data-la-collapsible="open\|closed">` + `<div data-la-collapsible-title>` | `[data-la-collapsible="closed"] > :not([data-la-collapsible-title]) { display: none }` | `open` (container)     |
| Image       | `<img src alt>` (void, `contenteditable=false`)                                | tag selectors                                                                          | `src`, `altText`       |
| Embed       | `<iframe src>` (void, `contenteditable=false`)                                 | tag selectors                                                                          | `url`                  |

> **Table exception:** `@lexical/table`'s nodes export cells with inline
> `style` attributes (border / width / alignment — upstream behaviour).
> Inside the editor `createDOM` writes no borders, so consumer CSS applies
> there; when rendering an exported form value outside the editor, those
> inline styles outrank stylesheet rules for cells. The temporary
> `data-temporary-table-cell-lexical-key` attribute is stripped on export.

```css
/* Example: the whole styling contract for a closed collapsible */
[data-la-collapsible='closed'] > :not([data-la-collapsible-title]) {
  display: none;
}
```

### Custom blocks

Need a block the library doesn't ship? `config.nodes` is the mechanism —
pass your own `ElementNode`/`DecoratorNode` subclasses at editor
construction (the node set is fixed there; there is no runtime node
registration):

```ts
<la-editor [config]="{nodes: [MyBlockNode]}" />
```

Follow the same modern-node pattern the library's own blocks use —
`$config()` + `nodeSchema`, no legacy `getType`/`clone`/`importJSON`:

- **DOM import:** gate the `importDOM` fetcher on your own marker
  attribute (`node.hasAttribute('data-my-block') ? {...} : null`) so your
  node can never claim elements another importer owns. Ungated `div`
  fetchers silently steal every `div`.
- **DOM write:** `createDOM`/`updateDOM` write the marker attribute — the
  headless styling contract again (no classes, theme with CSS).
- **JSON:** a `nodeSchema` is the single source of truth for the
  round-trip; declaration-merge the `exportJSON`/`updateFromJSON`
  signatures to type it.

Both round-trips then work through the library's boundaries: HTML via the
`setHtml`/`writeValue` path (the DOMPurify step allows `data-*` attributes
by default, so the attribute-gated pattern round-trips with no extra setup),
JSON via `exportJSON`/`parseEditorState`. A complete, runnable example lives
in the demo: `example/src/app/banner-node.ts` (registered through
`[config]`, exercised by the demo spec).

### Commands and utilities

Selection-based and headless-friendly — all re-exported from the package:

- `INSERT_TABLE_COMMAND` (`exec(INSERT_TABLE_COMMAND, {rows: '2', columns: '3'})`), plus `$insertTableRowAtSelection`, `$insertTableColumnAtSelection`, `$deleteTableRowAtSelection`, `$deleteTableColumnAtSelection`, `$mergeCells`, `$unmergeCell` (call inside `controller.update`).
- `TOGGLE_COLLAPSIBLE_COMMAND` — toggles the collapsible containing the selection (range anchor or node selection).
- `TOGGLE_LINK_COMMAND` — link editing out of the box: `exec(TOGGLE_LINK_COMMAND, 'https://…')` wraps the selection in a link (object payloads carry extra attributes, e.g. `{url, rel: 'noreferrer'}`), `exec(TOGGLE_LINK_COMMAND, null)` unwraps it. The handler is mounted with the editor (via `@lexical/extension`'s `registerLink`); `$isLinkNode` and `LinkAttributes` are re-exported. Unsafe schemes are stored as given but neutralized on every DOM write/export (`about:blank`), so a pasted or scripted `javascript:` URL never renders. The optional UI package builds its link editor on this command.
- `activeMarks` gains block-context marks: `table`, `callout`, `collapsible` (alongside `heading`, `quote`, `list`, text formats and `link`).

Node factories (`$createCalloutNode`, `$createCollapsibleContainerNode`,
`$createImageNode`, `$createEmbedNode`, …) are exported for programmatic
document building; `controller.update(() => $getRoot().append(...))` is all
it takes.

### Custom commands

Unlike nodes (fixed at editor construction), command handlers can be
registered at any time:

```ts
const MY_COMMAND = createCommand<string>('MY_COMMAND');
const off = controller.registerCommand(MY_COMMAND, (payload) => {
  // ... runs in Lexical state scope; use $ helpers freely
  return true; // handled
});
controller.exec(MY_COMMAND, 'arg');
off(); // idempotent disposer; also torn down automatically on destroy
```

### Resource URL policy

`<img>`/`<iframe>` sources are fail-secure across all three input channels:

- **DOM import** (`setHtml`, paste/drop): the node importers drop anything
  not positively safe — the paste/drop path never passes through DOMPurify,
  so the importer is its gate.
- **JSON import** (`parseEditorState`/`setEditorState`, and the
  `application/x-lexical-editor` clipboard MIME path): the schemas' parsers
  normalize a rejected URL to the default, so it never enters node state.
- **Programmatic setters**: trusted input (same posture as `LinkNode` URLs).
  `createDOM`/`updateDOM` only write an accepted `src`, so a rejected URL
  never renders and never reaches the HTML export; the JSON value model
  carries the stored value as-is (the schema parser gates the import
  direction only), and the schema gate normalizes it on any re-import.

Allowed: `http:`/`https:`, schemeless/relative everywhere; `data:image/*` for
images only. Never allowed: `data:` in iframes, any other explicit scheme,
values with control characters (scheme obfuscation), empty values. The policy
helpers (`isSafeResourceUrl`, `setSafeResourceSrc`) are exported so custom
resource nodes can reuse the posture instead of re-implementing it.

## Building

```bash
ng build lexical-angular-core
```

Build artifacts are emitted to `dist/lexical-angular-core`.

## Testing

Unit tests run with **Karma** in headless Chrome (this project does **not** use Vitest):

```bash
ng test lexical-angular-core
```

The SSR hygiene smoke check (`scripts/ssr-smoke.mjs`) verifies the library fails
_actionably_ in a bare-Node (no-DOM) context — the path the Karma suites (which
all run in a browser) never exercise. Run it after building:

```bash
ng build lexical-angular-core && node scripts/ssr-smoke.mjs
```

## Publishing

```bash
cd dist/lexical-angular-core
npm publish --access public
```
