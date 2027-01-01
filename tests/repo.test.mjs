// Global repository contract: test layout (extension tests live in
// extension/tests), formatter/linter/CI configuration, scripts and docs stay
// aligned so contributors can run the same commands as CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const EXTENSION_TESTS = [
  'captions',
  'content',
  'feed',
  'hostile',
  'i18n',
  'input',
  'live-form',
  'motion',
  'panel',
  'responsive',
  'session',
  'wrapped',
];

test('extension tests live in extension/tests; tests/ holds only global suites', () => {
  for (const name of EXTENSION_TESTS) {
    assert.ok(
      existsSync(resolve(root, `extension/tests/${name}.test.mjs`)),
      `extension/tests/${name}.test.mjs exists`,
    );
    assert.equal(
      existsSync(resolve(root, `tests/${name}.test.mjs`)),
      false,
      `tests/${name}.test.mjs was moved out`,
    );
  }
  assert.ok(existsSync(resolve(root, 'extension/tests/fixture.html')), 'fixture moved with tests');
  assert.ok(
    existsSync(resolve(root, 'extension/tests/vendor/ws/wrapper.mjs')),
    'ws vendor moved with tests',
  );
  assert.equal(existsSync(resolve(root, 'tests/fixture.html')), false);
  assert.equal(existsSync(resolve(root, 'tests/vendor')), false);
  // tests/ only contains global suites and shared helpers.
  const entries = readdirSync(resolve(root, 'tests')).filter((f) => f.endsWith('.test.mjs'));
  for (const name of entries) {
    assert.match(
      name,
      /^(release-desktop-extension|pack|repo|i18n-dictionaries)\.test\.mjs$/,
      `tests/${name} is a global suite`,
    );
  }
  for (const name of ['release-desktop-extension', 'pack', 'repo', 'i18n-dictionaries']) {
    assert.ok(existsSync(resolve(root, `tests/${name}.test.mjs`)), `tests/${name}.test.mjs exists`);
  }
  assert.ok(
    existsSync(resolve(root, 'desktop/tests/desktop.test.mjs')),
    'desktop static test lives in desktop/tests',
  );
  assert.equal(
    existsSync(resolve(root, 'tests/desktop.test.mjs')),
    false,
    'desktop test moved out of tests/',
  );
  assert.equal(existsSync(resolve(root, 'tests/desktop-i18n.test.mjs')), false, 'renamed');
  assert.equal(existsSync(resolve(root, 'tests/release.test.mjs')), false, 'renamed');
});

test('no active source or doc references the old tests/vendor or tests/fixture paths', () => {
  const offenders = [];
  // Directory names skipped anywhere (dependency/build output and the
  // vendored ws shim under extension/tests/vendor).
  const skipDirs = new Set([
    'node_modules',
    'dist',
    'target',
    'screenshots',
    '.remember',
    '.git',
    'vendor',
    'extension/tests',
  ]);
  const skipPaths = new Set();
  const visit = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (skipDirs.has(entry)) continue;
      const full = resolve(dir, entry);
      const rel = full.slice(root.length + 1).replaceAll('\\', '/');
      if (skipPaths.has(rel)) continue;
      const stat = statSync(full);
      if (stat.isDirectory()) visit(full);
      else if (/\.(mjs|js|json|md|yml|yaml|py|css|html)$/.test(entry)) {
        const text = readFileSync(full, 'utf8').replaceAll('extension/tests/vendor', '');
        if (
          /(?<!extension\/)tests\/(vendor|fixture\.html)/.test(text) &&
          entry !== 'repo.test.mjs'
        ) {
          offenders.push(full.slice(root.length + 1));
        }
      }
    }
  };
  visit(root);
  assert.deepEqual(offenders, [], `old test paths still referenced: ${offenders.join(', ')}`);
});

test('package.json exposes per-area test scripts and formatter/linter devDependencies', () => {
  const pkg = json('package.json');
  for (const script of [
    'test',
    'test:extension',
    'test:ui',
    'test:desktop',
    'test:sheets',
    'test:all',
    'format',
    'format:check',
    'lint',
    'lint:fix',
    'desktop:check',
    'desktop:test',
  ]) {
    assert.equal(typeof pkg.scripts[script], 'string', `script ${script}`);
  }
  assert.match(pkg.scripts['test:extension'], /extension\/tests\/\*\.test\.mjs/);
  assert.match(pkg.scripts.test, /tests\/\*\.test\.mjs/);
  assert.doesNotMatch(pkg.scripts.test, /extension\/tests/);
  assert.match(pkg.scripts['test:all'], /test:extension/);
  assert.match(pkg.scripts['test:desktop'], /desktop\/tests\/\*\.test\.mjs/);
  assert.match(pkg.scripts['test:desktop'], /desktop\/tests\/ui\/\*\.test\.mjs/);
  for (const dep of ['oxfmt', 'oxlint', 'prettier', '@prettier/plugin-xml']) {
    assert.equal(typeof pkg.devDependencies[dep], 'string', `devDependency ${dep}`);
  }
});

test('oxfmt/oxlint/prettier ignore extension/tests/vendor and lint test files without no-eval noise', () => {
  const fmt = json('.oxfmtrc.json');
  assert.ok(fmt.ignorePatterns.includes('extension/tests/vendor/**'), 'oxfmt ignores moved vendor');
  assert.ok(!fmt.ignorePatterns.includes('tests/vendor/**'), 'old vendor ignore removed');
  for (const pattern of [
    'node_modules/**',
    'dist/**',
    'desktop/target/**',
    'desktop/src-tauri/gen/**',
  ]) {
    assert.ok(fmt.ignorePatterns.includes(pattern), `oxfmt ignores ${pattern}`);
  }
  const lint = json('.oxlintrc.json');
  assert.ok(
    lint.ignorePatterns.includes('extension/tests/vendor/**'),
    'oxlint ignores moved vendor',
  );
  const override = lint.overrides.find((o) => o.rules && o.rules['no-eval'] === 'off');
  assert.ok(override, 'test files override no-eval');
  for (const glob of ['tests/*.mjs', 'extension/tests/*.mjs', 'desktop/tests/ui/*.mjs']) {
    assert.ok(override.files.includes(glob), `no-eval override covers ${glob}`);
  }
  assert.equal(lint.rules['prefer-const'], 'error');
  assert.equal(lint.rules['no-var'], 'error');
  for (const plugin of ['eslint', 'unicorn', 'oxc']) {
    assert.ok(lint.plugins.includes(plugin), `oxlint plugin ${plugin}`);
  }
  const prettier = read('.prettierignore');
  assert.match(prettier, /extension\/tests\/vendor\//);
  assert.doesNotMatch(prettier, /^tests\/vendor\//m);
});

test('CI runs formatting, lint, global, extension and UI tests by area', () => {
  const workflow = read('.github/workflows/release-desktop.yml');
  for (const step of [
    'npm run format:check',
    'npm run lint',
    'npm run desktop:check',
    'npm test',
    'npm run test:extension',
    'npm run test:desktop',
    'python tools/pack.py --out dist',
    'cargo test --manifest-path desktop/Cargo.toml --workspace --locked',
  ]) {
    assert.ok(workflow.includes(step), `workflow runs ${step}`);
  }
  assert.doesNotMatch(workflow, /tests\/vendor|tests\/fixture/);
  assert.ok(workflow.includes('extension/manifest.json'), 'workflow reads the extension manifest');
  assert.ok(!workflow.includes('ekstensi'), 'workflow uses no stale ekstensi path');
  assert.ok(workflow.includes('playwright install'), 'workflow installs Playwright browsers');
  const components = workflow.match(/^[ \t]*components:.*$/gm) ?? [];
  assert.equal(components.length, 2, 'both rust-toolchain steps install components');
  for (const line of components) {
    assert.match(line, /rustfmt/);
    assert.match(line, /clippy/);
  }
});

test('repo hygiene: git config files exist and legacy artifacts are gone', () => {
  for (const file of [
    '.gitignore',
    '.gitattributes',
    '.git-blame-ignore-revs',
    '.oxfmtrc.json',
    '.oxlintrc.json',
    '.prettierignore',
    'desktop/rustfmt.toml',
  ]) {
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
  }
  const gitignore = read('.gitignore');
  for (const pat of ['node_modules/', 'dist/', 'desktop/target/', '.remember/', '.env']) {
    assert.ok(gitignore.includes(pat), `.gitignore covers ${pat}`);
  }
  const top = readdirSync(root);
  for (const legacy of ['Sela-Chrome.zip', 'Sela-Chrome-0.0.1.zip', 'Sela-Demo.html']) {
    assert.ok(!top.includes(legacy), `legacy ${legacy} removed`);
  }
  assert.deepEqual(
    top.filter((f) => f.startsWith('bukti-')),
    [],
    'legacy bukti-* screenshots removed',
  );
  if (existsSync(resolve(root, 'dist'))) {
    for (const entry of readdirSync(resolve(root, 'dist'))) {
      // Desktop installers keep the Tauri product name (Sela_*); extension
      // artifacts and preview pages must stay lowercase.
      if (entry !== 'SHA256SUMS' && !entry.startsWith('Sela_')) {
        assert.equal(entry, entry.toLowerCase(), `dist/${entry} is lowercase`);
      }
    }
  }
});

test('README and docs describe the per-area test commands, vendor path and dual license', () => {
  const readme = read('README.md');
  const docs = read('docs/development.md');
  for (const text of [readme, docs]) {
    assert.match(text, /test:extension/, 'mentions npm run test:extension');
    assert.match(text, /extension\/tests/, 'mentions extension/tests');
    assert.match(text, /test:all/, 'mentions npm run test:all');
    assert.match(text, /extension\/tests\/vendor\/ws/, 'mentions the moved ws vendor path');
  }
  assert.doesNotMatch(readme, /(?<!extension\/)tests\/vendor\/ws/);
  assert.doesNotMatch(docs, /(?<!extension\/)tests\/vendor\/ws/);
  for (const keyword of [
    'Sela Desktop',
    'SQLite',
    'Data',
    'Export',
    'Graphite & Ember',
    'Rust',
    'Tauri',
    'Apple Silicon',
    'Apple Intel',
    'Linux',
    'Windows',
    'chrome://extensions',
    'Twitch',
    'YouTube LIVE',
  ]) {
    assert.ok(readme.includes(keyword), `README still mentions ${keyword}`);
  }
  for (const file of [
    'LICENSE-MIT',
    'LICENSE-APACHE',
    'docs/README.md',
    'docs/installation.md',
    'docs/extension.md',
    'docs/quickstart.md',
    'docs/troubleshooting.md',
    'docs/faq.md',
  ]) {
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
  }
  assert.equal(existsSync(resolve(root, 'docs/pengujian.md')), false, 'old audit docs removed');
  assert.equal(existsSync(resolve(root, 'docs/superpowers')), false, 'old specs removed');
});
