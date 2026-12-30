# angular-lexical-editor

A headless, structured-content WYSIWYG editor for Angular, built on [Lexical](https://lexical.dev/). This workspace develops the `@npeersab/lexical-angular` library and its demo app.

## Layout

```
projects/
└─ lexical-angular-core/   @npeersab/lexical-angular — the headless editor library
example/                   demo app (not published)
```

The library package's documentation (API, forms integration, styling, testing) lives in [projects/lexical-angular-core/README.md](projects/lexical-angular-core/README.md). A separate, optional UI package (`@npeersab/lexical-angular-ui`) is planned.

## Development

Requires Node 22+. Chrome is used for headless tests (`/usr/bin/google-chrome`; Karma runs `ChromeHeadless`).

```bash
npm install

# Demo app (binds the library source via tsconfig path mapping)
npx ng serve angular-lexical-editor

# Tests
npx ng test lexical-angular-core --no-watch   # library specs
npx ng test angular-lexical-editor --no-watch # demo specs

# Builds
npx ng build lexical-angular-core             # → dist/lexical-angular-core
npx ng build angular-lexical-editor           # → dist/angular-lexical-editor
```

The demo imports `@npeersab/lexical-angular` through the root `tsconfig.json` path mapping, so library changes are picked up by `ng serve` without rebuilding or packing.
