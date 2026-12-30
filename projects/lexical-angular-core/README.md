# lexical-angular-core

A headless, structured-content WYSIWYG editor core for Angular, built on [Lexical](https://lexical.dev/).

> **Status:** Milestone 0 integration spike. This package will be published as `@npeersab/lexical-angular` in Milestone 1. It intentionally ships **no UI chrome** — the toolbar/menus will live in a separate, optional package.

## What this does

It mounts a Lexical editor inside an Angular component and provides a clean **signal bridge** between Lexical's editor state and Angular:

- Lexical's input runs **outside `NgZone`** (`runOutsideAngular`), so keystrokes don't trigger full-application change detection.
- A `registerUpdateListener` reads the editor state and writes it into `html` / `text` **signals**.
- Combined with `OnPush` + zoneless change detection, only the bindings that actually changed re-render.

## Requirements

| Peer dependency | Version |
| --- | --- |
| `@angular/core` | `^22.3.0` |
| `lexical` | `^0.54.0` |
| `@lexical/html` | `^0.54.0` |
| `@lexical/rich-text` | `^0.54.0` |

## Usage

```html
<la-editor #editor></la-editor>

<p>text: {{ editor.text() }}</p>
<p>html: {{ editor.html() }}</p>
```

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

## Publishing

```bash
cd dist/lexical-angular-core
npm publish
```