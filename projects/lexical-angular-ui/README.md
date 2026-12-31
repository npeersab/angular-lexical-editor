# @npeersab/lexical-angular-ui

Optional UI for [`@npeersab/lexical-angular`](../lexical-angular-core/README.md): a
default toolbar, a bubble (floating) menu and a link editor — built as thin,
headless-core-first components.

## What this is (and isn't)

Every component here is a **pure dispatcher**: it consumes only the core's
signals (`controller.activeMarks()`, `canUndo()`, …) and commands
(`controller.exec`, `controller.update`). No command handlers, no state of
its own beyond presentation. That means:

- the headless core stays swappable and testable without any of this;
- you can ignore this package entirely and wire your own toolbar against the
  core (see the core README's _Controller + toolbar signals_);
- these components carry the accessibility basics (`role="toolbar"`,
  `type="button"`, `aria-pressed`/`aria-label`) plus WAI-ARIA APG toolbar
  keyboard navigation (see _Keyboard navigation_ below) and prebuilt light/dark
  themes (see _Theming_ below).

## Installation

```bash
npm install @npeersab/lexical-angular-ui
```

### Peer dependencies

| Peer dependency             | Version   |
| --------------------------- | --------- |
| `@angular/core`             | `^22.3.0` |
| `@npeersab/lexical-angular` | `^0.1.0`  |
| `lexical`                   | `^0.54.0` |
| `@lexical/link`             | `^0.54.0` |
| `@lexical/list`             | `^0.54.0` |
| `@lexical/rich-text`        | `^0.54.0` |
| `@lexical/selection`        | `^0.54.0` |

## Usage

Bind the controller from the editor's `(ready)` output — every component
no-ops while the controller is `undefined`, so it is safe to render the UI
before the editor mounts:

```html
<la-editor (ready)="editor = $event" [(ngModel)]="content" />

<la-toolbar [controller]="editor" />
<la-bubble-menu [controller]="editor" />
```

### `<la-toolbar>`

The packaged default toolbar: undo/redo, text formats (bold, italic,
underline, strikethrough, inline code), block types (paragraph, H1–H3,
quote), lists (bullet/numbered with toggle-off), and a link editor popover.

Block/list pressed states are resolved precisely — H1/H2/H3 light up
individually, and re-clicking the active list type removes the list.

### `<la-bubble-menu>`

Appears above a non-collapsed selection inside the editor; offers the text
formats plus the link editor. Repositions on commit/scroll/resize; hides on
collapse or when the selection leaves the editor.

### `<la-toolbar-button>` (primitive)

Build your own toolbar on the same primitive:

```html
<la-toolbar-button
  [controller]="editor"
  [command]="FORMAT_TEXT_COMMAND"
  payload="bold"
  mark="bold"
  label="Bold"
>
  <strong>B</strong>
</la-toolbar-button>
```

- `[command]` + `[payload]` — dispatches through `controller.exec`; or
  `[handler]` for arbitrary click logic (takes precedence when both are set).
- `[mark]` — pressed state follows `controller.activeMarks().has(mark)` and
  reports `aria-pressed`; `[active]` overrides the mark lookup.
- `[expanded]` — renders `aria-expanded` on disclosure buttons (ones that
  open a popover, like the link button); leave unset for plain buttons.
- Every button prevents the default `mousedown` so the editor selection
  survives the click.

### `<la-link-editor>`

A self-contained popover form (URL input, Apply, Remove). Consumers own
open/close — render it conditionally and listen for `(dismiss)`:

```html
@if (linkOpen()) {
<la-link-editor [controller]="editor" (dismiss)="linkOpen.set(false)" />
}
```

It prefills from the selection's current link, formats bare input through
`formatUrl` (bare domain → `https://`, email → `mailto:`), and Apply/Remove
dispatch `TOGGLE_LINK_COMMAND`. URL safety is the core's job: dangerous
schemes are neutralized on every DOM write/export.

### Keyboard navigation

`<la-toolbar>` and `<la-bubble-menu>` follow the [WAI-ARIA Authoring
Practices toolbar pattern](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/):

- The toolbar is a **single tab stop** (roving tabindex): Tab lands on it
  once, arrow keys move between the buttons. Disabled buttons (undo/redo
  with no history) are skipped, and the tab stop self-heals whenever the
  enabled set changes — it is never stranded on a disabled button, so Tab
  always reaches the toolbar.
- **Arrow keys** (←/→/↑/↓) move focus with wrap-around; **Home**/**End**
  jump to the ends.
- The link editor popover is outside arrow-key navigation: its input keeps
  its own cursor keys, and its buttons keep their natural tab order.
- Closing the link popover restores focus to where it belongs: the Link
  disclosure button (toolbar — it persists), or the editor root (bubble
  menu — the menu normally hides on close, and Lexical restores the
  in-editor selection when the root is focused again).

The `<la-toolbar-button>` primitive itself has no keyboard contract — custom
toolbars built from it keep native Tab behavior unless they adopt the same
pattern.

## Theming

### Prebuilt themes

The package ships light and dark themes as plain CSS files that set the
`--la-ui-*` custom properties. Pick one and add it to your app's global
`styles` (angular.json):

```json
"styles": ["node_modules/@npeersab/lexical-angular-ui/styles/dark.css"]
```

…or import it once in your entry point (`sideEffects` preserves the CSS):

```ts
import '@npeersab/lexical-angular-ui/styles/dark.css';
```

Both files target the same `:root` properties, so importing both makes the
later one win. For an automatic light/dark switch, import `dark.css` inside
your own `prefers-color-scheme: dark` media query, or copy its block under a
`[data-theme='dark']` selector.

### Custom tuning

Component styles ship with the package; tune them with CSS variables (all
have fallbacks, so no setup is required):

| Variable                | Default                    | Used for           |
| ----------------------- | -------------------------- | ------------------ |
| `--la-ui-bg`            | `#ffffff`                  | popover/toolbar bg |
| `--la-ui-fg`            | `#1f2328`                  | text/icon color    |
| `--la-ui-border`        | `#d0d7de`                  | borders            |
| `--la-ui-hover-bg`      | `rgba(31, 35, 40, 0.08)`   | hover              |
| `--la-ui-active-bg`     | `rgba(76, 139, 245, 0.18)` | active (pressed)   |
| `--la-ui-active-fg`     | `#0a3069`                  | active text        |
| `--la-ui-primary`       | `#4c8bf5`                  | primary button     |
| `--la-ui-primary-hover` | `#3a76d4`                  | primary hover      |
| `--la-ui-focus`         | `#4c8bf5`                  | focus outline      |

No global CSS is injected — set the variables on any ancestor of the
components.
