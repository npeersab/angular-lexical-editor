// SSR hygiene smoke check.
//
// Verifies the core library fails *actionably* in a bare-Node (no-DOM) context —
// the posture server-side rendering relies on. The Karma suites all run in a
// browser (full DOM), so nothing else exercises the no-DOM path; this is the
// regression guard for it.
//
// Run after building the core library:
//
//   ng build lexical-angular-core && node scripts/ssr-smoke.mjs
//
// What it pins:
//   1. the FESM bundle imports cleanly in bare Node (with the JIT compiler
//      loaded — partial-compiled libraries need it when imported outside an
//      AOT-linked app, since the Angular Linker hasn't run on them here);
//   2. `new LaEditorController()` constructs (Lexical's createEditor is DOM-free);
//   3. `setHtml()` throws the documented DOM/SSR error — not the cryptic
//      `DOMPurify.sanitize is not a function` / `DOMParser is not defined`
//      that an unguarded call produces.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, 'dist', 'lexical-angular-core');

function fail(message) {
  console.error(`\nFAIL: ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`ok: ${message}`);
}

// --- Locate the built bundle (robust to bundle-name changes) ----------------

if (!existsSync(join(distDir, 'package.json'))) {
  fail(`dist not found at ${distDir} — run \`ng build lexical-angular-core\` first.`);
}

const manifest = JSON.parse(readFileSync(join(distDir, 'package.json'), 'utf8'));
const bundleRel = manifest.module ?? manifest.main;
if (!bundleRel) {
  fail('the generated manifest has no module/main entry.');
}
const bundlePath = join(distDir, bundleRel.replace(/^\.\//, ''));
if (!existsSync(bundlePath)) {
  fail(`bundle not found: ${bundlePath}`);
}

// --- Import the bundle in bare Node ------------------------------------------

// Partial-compiled libraries need the JIT compiler when imported outside an
// AOT-linked application; without it Angular throws "needs to be compiled using
// the JIT compiler".
await import('@angular/compiler');

const mod = await import(pathToFileURL(bundlePath).href);
const { LaEditorController } = mod;
if (typeof LaEditorController !== 'function') {
  fail('LaEditorController is not exported from the bundle.');
}
ok(`bundle imported (${bundleRel}).`);

// --- Assert the bare-Node precondition ---------------------------------------

if (
  typeof globalThis.DOMParser !== 'undefined' ||
  typeof globalThis.document !== 'undefined' ||
  typeof globalThis.window !== 'undefined'
) {
  fail('this check must run in a bare-Node context (DOMParser/document/window present?).');
}
ok('bare-Node context confirmed (no DOMParser/document/window).');

// --- createEditor must be DOM-free -------------------------------------------

let controller;
try {
  controller = new LaEditorController();
} catch (error) {
  fail(`constructing LaEditorController threw in bare Node: ${error?.message}`);
}
ok('LaEditorController constructs in bare Node (createEditor is DOM-free).');

// --- setHtml must fail loudly and actionably ---------------------------------

let threw;
try {
  controller.setHtml('<p>hi</p>');
} catch (error) {
  threw = error;
}
if (!threw) {
  fail('setHtml did not throw in bare Node — expected the DOM guard to fire.');
}
if (!(threw instanceof Error)) {
  fail(`setHtml threw a non-Error: ${threw}`);
}
if (!/DOM/i.test(threw.message) || !/server/i.test(threw.message)) {
  fail(`setHtml error is not the documented DOM/SSR message:\n  ${threw.message}`);
}
// The pre-guard cryptic failures must be gone.
if (/DOMPurify\.sanitize is not a function/.test(threw.message)) {
  fail('setHtml still leaks the cryptic "DOMPurify.sanitize is not a function" TypeError.');
}
if (/DOMParser is not (defined|a constructor)/.test(threw.message)) {
  fail('setHtml still leaks a cryptic "DOMParser is not defined" ReferenceError.');
}
ok('setHtml() throws the documented DOM/SSR error in bare Node.');
console.log(`     message: ${threw.message}`);

console.log('\nSSR smoke check passed.');
