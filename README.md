# angular-lexical-editor

A headless, structured-content WYSIWYG editor for Angular, built on [Lexical](https://lexical.dev/). This workspace develops the `@npeersab/lexical-angular` library, its optional UI package, and the demo app.

## Layout

```
projects/
├─ lexical-angular-core/   @npeersab/lexical-angular    — the headless editor library
└─ lexical-angular-ui/     @npeersab/lexical-angular-ui — optional UI (toolbar, bubble menu, link editor)
example/                   demo app (not published)
```

The core package's documentation (API, forms integration, styling, testing) lives in [projects/lexical-angular-core/README.md](projects/lexical-angular-core/README.md); the UI package's lives in [projects/lexical-angular-ui/README.md](projects/lexical-angular-ui/README.md). The UI package is a pure dispatcher over the core's signals and commands — usable on its own or alongside a hand-rolled toolbar.

## Development

Requires Node 22+. Chrome is used for headless tests (`/usr/bin/google-chrome`; Karma runs `ChromeHeadless`).

```bash
npm install

# Demo app (binds the library sources via tsconfig path mapping)
npx ng serve angular-lexical-editor

# Tests
npx ng test lexical-angular-core --no-watch   # core specs
npx ng test lexical-angular-ui --no-watch     # UI specs
npx ng test angular-lexical-editor --no-watch # demo specs

# Builds
npx ng build lexical-angular-core             # → dist/lexical-angular-core
npx ng build lexical-angular-ui               # → dist/lexical-angular-ui
npx ng build angular-lexical-editor           # → dist/angular-lexical-editor
```

The demo imports both packages through the root `tsconfig.json` path mappings, so library changes are picked up by `ng serve` without rebuilding or packing.
