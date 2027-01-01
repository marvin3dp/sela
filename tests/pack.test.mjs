// Global packaging checks for tools/pack.py and tools/format-xml.mjs.
// These are cross-cutting (extension + docs + release output) and stay in tests/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const python = process.platform === 'win32' ? 'python' : 'python3';
const manifest = JSON.parse(readFileSync(resolve(root, 'extension/manifest.json'), 'utf8'));

function pack(out) {
  return spawnSync(python, [resolve(root, 'tools/pack.py'), '--out', out], {
    cwd: root,
    encoding: 'utf8',
  });
}

test('pack.py --help explains the script and exits cleanly', () => {
  const help = spawnSync(python, [resolve(root, 'tools/pack.py'), '--help'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /usage:/i);
  assert.match(help.stdout, /--out/);
});

test('pack.py emits only lowercase versioned artifacts and prints a verifiable SHA256', () => {
  const out = mkdtempSync(resolve(tmpdir(), 'sela-pack-'));
  try {
    const run = pack(out);
    assert.equal(run.status, 0, run.stderr);
    const files = readdirSync(out).sort();
    assert.deepEqual(files, ['sela-chrome-0.0.2.zip', 'sela-demo.html', 'sela-edge-0.0.2.zip']);
    assert.ok(
      files.every((f) => f === f.toLowerCase()),
      'all artifact names are lowercase',
    );
    const page = resolve(out, 'sela-demo.html');
    assert.match(run.stdout, /Preview: .*sela-demo\.html/);
    for (const target of ['chrome', 'edge']) {
      const zip = resolve(out, `sela-${target}-${manifest.version}.zip`);
      assert.match(run.stdout, new RegExp(`Package: .*sela-${target}-${manifest.version}\\.zip`));
      const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
      assert.ok(run.stdout.includes(`SHA256: ${sha}`), `printed SHA256 matches ${target} zip`);
    }
    assert.ok(readFileSync(page).length > 100000, 'preview page is populated');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('edge zip is the chrome extension with the manifest key removed and nothing else changed', () => {
  const out = mkdtempSync(resolve(tmpdir(), 'sela-pack-parity-'));
  try {
    assert.equal(pack(out).status, 0);
    const read = (name) =>
      spawnSync(
        python,
        [
          '-c',
          `import zipfile,sys,json
with zipfile.ZipFile(sys.argv[1]) as z:
 print(json.dumps({n: z.read(n).hex() for n in z.namelist()}))`,
          resolve(out, name),
        ],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      );
    const chrome = JSON.parse(read(`sela-chrome-${manifest.version}.zip`).stdout);
    const edge = JSON.parse(read(`sela-edge-${manifest.version}.zip`).stdout);
    assert.deepEqual(Object.keys(edge), Object.keys(chrome));
    for (const name of Object.keys(chrome)) {
      if (name === 'sela/extension/manifest.json') continue;
      assert.equal(edge[name], chrome[name], `${name} identical in both builds`);
    }
    const edgeManifest = JSON.parse(Buffer.from(edge['sela/extension/manifest.json'], 'hex'));
    const { key, ...withoutKey } = manifest;
    assert.ok(typeof key === 'string' && key.length > 0, 'chrome manifest carries a key');
    assert.equal('key' in edgeManifest, false);
    assert.deepEqual(edgeManifest, withoutKey);
    assert.equal(edgeManifest.version, manifest.version);
    assert.equal(edgeManifest.minimum_chrome_version, manifest.minimum_chrome_version);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('pack.py --targets limits the output to the requested Chromium target', () => {
  const out = mkdtempSync(resolve(tmpdir(), 'sela-pack-target-'));
  try {
    const run = spawnSync(
      python,
      [resolve(root, 'tools/pack.py'), '--out', out, '--targets', 'edge'],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readdirSync(out).sort(), [
      'sela-demo.html',
      `sela-edge-${manifest.version}.zip`,
    ]);
    const bad = spawnSync(
      python,
      [resolve(root, 'tools/pack.py'), '--out', out, '--targets', 'netscape'],
      { cwd: root, encoding: 'utf8' },
    );
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /--targets must be a subset/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('pack.py is deterministic: two runs produce byte-identical zips', () => {
  const a = mkdtempSync(resolve(tmpdir(), 'sela-pack-a-'));
  const b = mkdtempSync(resolve(tmpdir(), 'sela-pack-b-'));
  try {
    assert.equal(pack(a).status, 0);
    assert.equal(pack(b).status, 0);
    const name = `sela-chrome-${manifest.version}.zip`;
    const zipA = readFileSync(resolve(a, name));
    const zipB = readFileSync(resolve(b, name));
    assert.equal(
      createHash('sha256').update(zipA).digest('hex'),
      createHash('sha256').update(zipB).digest('hex'),
      'zip output is reproducible',
    );
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});

test('zip root is sela/ with a fixed timestamp and no extra top-level files', () => {
  const out = mkdtempSync(resolve(tmpdir(), 'sela-pack-zip-'));
  try {
    assert.equal(pack(out).status, 0);
    const zip = resolve(out, `sela-chrome-${manifest.version}.zip`);
    const inspect = spawnSync(
      python,
      [
        '-c',
        `import zipfile,sys
with zipfile.ZipFile(sys.argv[1]) as z:
 names=z.namelist()
 info=z.infolist()[0]
 print('badroot', sum(1 for n in names if not n.startswith('sela/')))
 print('dt', info.date_time)
 print('methods', sorted(set(i.compress_type for i in z.infolist())))
 print('hasdemo', 'sela/sela-demo.html' in names)
 print('hasext', 'sela/extension/manifest.json' in names)
 print('hasreadme', 'sela/README.md' in names)
 print('count', len(names))`,
        zip,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(inspect.status, 0, inspect.stderr);
    assert.match(inspect.stdout, /badroot 0/);
    assert.match(inspect.stdout, /dt \(2026, 12, 22, 0, 0, 0\)/);
    assert.match(inspect.stdout, /methods \[8\]/, 'deflate compression');
    assert.match(inspect.stdout, /hasdemo True/);
    assert.match(inspect.stdout, /hasext True/);
    assert.match(inspect.stdout, /hasreadme True/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
