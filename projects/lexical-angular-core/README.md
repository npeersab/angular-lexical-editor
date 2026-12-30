# @npeersab/lexical-angular

A headless, structured-content WYSIWYG editor core for Angular, built on [Lexical](https://lexical.dev/).

> **Status:** Milestone 1 (headless core MVP). No toolbar/menus ship — those will live in a separate, optional package (`@npeersab/lexical-angular-ui`). The editable region carries minimal default styling (border, padding, focus ring), customizable via the `--la-border`, `--la-border-focus` and `--la-focus-ring` CSS variables.

## What this does

It mounts a Lexical editor inside an Angular component and provides a clean **signal bridge** between Lexical's editor state and Angular:

- Lexical's input runs **outside `NgZone`** (`runOutsideAngular`), so keystrokes don't trigger full-application change detection. The `NgZone` injection is optional, so the component also works in zoneless apps — the configuration verified by this repo's tests.
- An update listener reads the editor state and writes it into reactive **signals** (`html`, `text`, `json`, `activeMarks`, `canUndo`, `canRedo`).
- Combined with `OnPush` + zoneless change detection, only the bindings that actually changed re-render.
- A `LaEditorController` owns the editor and exposes the same signals plus `exec`/`update`/`read` — usable headlessly, without the component.
- The `<la-editor>` component is a `ControlValueAccessor`: HTML in via `ngModel`/`formControl`, HTML out on genuine content edits only (programmatic imports never echo back).

## Installation

```bash
npm install @npeersab/lexical-angular lexical @lexical/rich-text @lexical/list @lexical/link @lexical/code @lexical/history @lexical/html
```

### Peer dependencies

| Peer dependency | Version |
| --- | --- |
| `@angular/core` | `^22.3.0` |
| `@angular/forms` | `^22.3.0` |
| `lexical` | `^0.54.0` |
| `@lexical/html` | `^0.54.0` |
| `@lexical/rich-text` | `^0.54.0` |
| `@lexical/list` | `^0.54.0` |
| `@lexical/link` | `^0.54.0` |
| `@lexical/code` | `^0.54.0` |
| `@lexical/history` | `^0.54.0` |

`dompurify` is a direct dependency. It sanitizes everything imported through `writeValue`/`setHtml`. Paste/drop is **not** DOMPurify-sanitized; it relies on Lexical's registered-node import instead (`$generateNodesFromDOM` materializes only registered node types, and link URLs are scheme-checked on export). If you register node types that import arbitrary HTML via `config.nodes`, revisit this boundary.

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
model = signal({body: '<p>Hello</p>'});
myForm = form(this.model);
```

### Controller + toolbar signals

```html
<la-editor (ready)="editor = $event" />

<button (click)="editor.exec(FORMAT_TEXT_COMMAND, 'bold')">Bold</button>
<button (click)="editor.exec(UNDO_COMMAND)" [disabled]="!editor.canUndo()">
  Undo
</button>

<p>active marks: {{ editor.activeMarks() | json }}</p>
```

```ts
editor?: LaEditorController; // set from (ready)
```

### Headless (no component)

```ts
import {LaEditorController} from '@npeersab/lexical-angular';

const controller = new LaEditorController({historyDelay: 300});
controller.mount(document.querySelector('#host')!);
controller.setHtml('<p>Hi</p>');
controller.onUpdate = ({html}) => save(html);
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
npm publish --access public
```