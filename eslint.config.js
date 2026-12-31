// @ts-check

// ESLint 10 flat config — mirrors the house angular-mydatepicker setup.
// eslint:recommended + typescript-eslint recommended + Angular tsRecommended
// for *.ts; Angular templateRecommended for external *.html. Inline component
// templates (the libraries are inline-template-first) are NOT linted — there is
// no template processor, the same posture the house adopted under eslintrc. The
// recommended sets live in the meta-packages: the @angular-eslint 22 /
// typescript-eslint 8 split packages no longer export shareable configs.

const { defineConfig } = require('eslint/config');
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = defineConfig([
  {
    // Components, directives, pipes, services, specs — TypeScript files
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...angular.configs.tsRecommended,
    ],
    rules: {
      // House rule: lifecycle hooks must implement their interface
      '@angular-eslint/use-lifecycle-interface': 'error',
      // Deliberate opt-outs (dev-only config, not published)
      '@angular-eslint/prefer-standalone': 'off',
      '@angular-eslint/prefer-inject': 'off',
      // The custom-node pattern refines inherited serialization signatures by
      // merging `interface XNode` (exportJSON overloads) with `class XNode` —
      // safe declaration merging the rule cannot tell from the unsafe kind.
      '@typescript-eslint/no-unsafe-declaration-merging': 'off',
      // `_`-prefixed parameters are the deliberate "required by the overridden
      // signature but unused" convention (Lexical node hooks: _config/_prevNode/
      // _dom). Ignore them; keep the rule for everything else.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // External templates only (the demo's app.html) — no inline-template
    // processor, so the libraries' inline templates are out of scope.
    files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended],
    rules: {
      // House parity opt-out.
      '@angular-eslint/template/prefer-control-flow': 'off',
    },
  },
]);
