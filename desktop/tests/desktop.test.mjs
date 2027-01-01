import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

test('desktop app metadata: Tauri 2, workspace version 0.0.2, strict loopback CSP and 4-target CI', () => {
  const conf = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
  assert.equal(conf.productName, 'Sela');
  assert.equal(conf.version, '0.0.2');
  assert.equal(conf.identifier, 'app.sela.desktop');
  assert.equal(conf.app.withGlobalTauri, true);
  assert.equal(conf.app.windows[0].width, 1080);
  assert.equal(conf.app.windows[0].minWidth, 900);
  const csp = conf.app.security.csp;
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost/);
  // Only the Tauri IPC custom-protocol host may appear; no other localhost or
  // loopback origin is allowed in the CSP.
  assert.doesNotMatch(csp.replace('http://ipc.localhost', ''), /127\.0\.0\.1|localhost/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval|\*/);
  for (const icon of [
    '32x32.png',
    '128x128.png',
    '128x128@2x.png',
    'icon.icns',
    'icon.ico',
    'icon.png',
  ]) {
    assert.ok(conf.bundle.icon.includes('icons/' + icon), `icon ${icon}`);
    assert.ok(existsSync(resolve(root, 'desktop/src-tauri/icons', icon)), `missing icon ${icon}`);
  }
  const cargo = read('desktop/Cargo.toml');
  assert.match(cargo, /version = "0\.0\.2"/);
  assert.match(cargo, /members = \["crates\/connector", "src-tauri"\]/);
  assert.match(cargo, /lto = "fat"/);
  const appCargo = read('desktop/src-tauri/Cargo.toml');
  assert.match(appCargo, /sela-connector/);
  assert.match(appCargo, /tauri = \{ version = "2"/);
  assert.match(
    appCargo,
    /rusqlite = \{ version = "0\.44", features = \["bundled"\] \}/,
    'bundled SQLite for local history',
  );
  const cap = JSON.parse(read('desktop/src-tauri/capabilities/default.json'));
  assert.deepEqual(cap.windows, ['main']);
  assert.deepEqual(cap.permissions, ['core:default']);

  const workflow = read('.github/workflows/release-desktop.yml');
  assert.match(workflow, /ubuntu-22\.04/);
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /macos-latest/);
  assert.match(workflow, /universal-apple-darwin/);
  assert.match(workflow, /aarch64-apple-darwin/);
  assert.match(workflow, /x86_64-apple-darwin/);
  assert.match(workflow, /tauri-apps\/tauri-action@[0-9a-f]{40} # v1/);
  assert.match(workflow, /libwebkit2gtk-4\.1-dev/);
  assert.match(workflow, /releaseDraft: true/);
});

test('Rust connector exposes the local protocol and security invariants without Node or OpenSSL', () => {
  const server = read('desktop/crates/connector/src/server.rs');
  assert.match(
    server,
    /pub const SELA_ORIGIN: &str = "chrome-extension:\/\/dpimnfikcpglljnkgpofcejmdiameckb"/,
  );
  assert.match(server, /pub const DEFAULT_PORT: u16 = 43127/);
  assert.match(server, /path == "\/sela"/);
  assert.match(server, /PCM_FRAME: usize = 3200/);
  assert.match(server, /MAX_PAYLOAD: usize = 65_536/);
  assert.match(server, /127\.0\.0\.1/);
  const connCargo = read('desktop/crates/connector/Cargo.toml');
  assert.match(connCargo, /reqwest = [\s\S]*?rustls-tls/);
  assert.match(connCargo, /tokio-tungstenite = [\s\S]*?rustls-tls-native-roots/);
  assert.doesNotMatch(connCargo, /native-tls|openssl/);
  const speech = read('desktop/crates/connector/src/speech.rs');
  assert.match(speech, /gemini-transcribe-live-1/);
  assert.match(speech, /silenceDurationMs.*300/s);
  const keys = read('desktop/crates/connector/src/keys.rs');
  assert.match(keys, /pub fn overview/);
  assert.match(keys, /per \(key, model\/endpoint\)/);
  const text = read('desktop/crates/connector/src/text.rs');
  assert.match(text, /hedge_cancels_losing_request/);
  const queue = read('desktop/crates/connector/src/queue.rs');
  assert.match(queue, /inflight_duplicate_chat_joins_the_same_translation/);
});

test('retired Node connector and launchers are gone; extension help points to Sela Desktop', () => {
  for (const gone of ['penghubung', 'Mulai-Windows.cmd', 'Mulai-Mac.command', 'mulai-linux.sh']) {
    assert.equal(existsSync(resolve(root, gone)), false, `${gone} should be retired`);
  }
  const panel = read('extension/panel.html');
  assert.match(panel, /Sela Desktop/);
  assert.doesNotMatch(panel, /Mulai-Windows\.cmd|Mulai-Mac\.command|mulai-linux\.sh|nodejs\.org/);
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['desktop:build']);
  assert.ok(pkg.scripts['desktop:test']);
  assert.ok(pkg.scripts['test:ui']);
});

test('desktop UI is bundled locally: icons only in chrome, no remote assets, no emoji in interface copy', () => {
  const html = read('desktop/ui/index.html');
  const css = read('desktop/ui/styles.css');
  const app = read('desktop/ui/js/app.js');
  const signal = read('desktop/ui/js/signal.js');
  assert.equal(
    existsSync(resolve(root, 'desktop/ui/js/aurora.js')),
    false,
    'aurora.js retired in 1.4.0',
  );
  for (const file of [html, css, app, signal]) {
    assert.doesNotMatch(
      file,
      /https?:\/\/(?!www\.w3\.org|schema\.tauri\.app|www\.tiktok\.com|www\.twitch\.tv|www\.youtube\.com|aistudio\.google\.com|console\.cloud\.google\.com|platform\.openai\.com|platform\.claude\.com|api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.deepseek\.com|platform\.deepseek\.com|api-docs\.deepseek\.com|api\.deepgram\.com|console\.deepgram\.com|developers\.deepgram\.com)[a-z0-9]/i,
      'no remote runtime assets',
    );
    assert.doesNotMatch(file, /cdn\.|googleapis\.com\/ajax|unpkg|jsdelivr/i);
  }
  assert.ok(!/<script[^>]+src=["']https?:/.test(html));
  assert.ok(!/<link[^>]+href=["']https?:/.test(html));
  assert.match(html, /data-drag/);
  assert.match(html, /id="view-onboarding"/);
  assert.match(html, /id="view-live"/);
  assert.match(html, /id="view-keys"/);
  assert.match(html, /id="view-data"/);
  assert.match(html, /id="view-settings"/);
  assert.match(html, /id="view-metrics"/);
  assert.match(html, /id="view-models"/);
  assert.match(html, /data-view="metrics"/);
  assert.match(html, /data-view="models"/);
  assert.match(html, /id="router-expand"/);
  assert.match(html, /id="router-fullscreen"/);
  for (const sym of ['b-google', 'b-openai', 'b-anthropic'])
    assert.match(html, new RegExp('id="' + sym + '"'), `brand symbol ${sym}`);
  for (const asset of ['Brands-NOTICE.txt', 'Three-MIT.txt', 'GSAP-LICENSE.txt'])
    assert.ok(existsSync(resolve(root, 'desktop/ui/assets', asset)), `missing UI asset ${asset}`);
  for (const asset of ['three.module.min.js', 'three.core.min.js', 'gsap.min.js'])
    assert.ok(
      existsSync(resolve(root, 'desktop/ui/vendor', asset)),
      `missing vendored library ${asset}`,
    );
  assert.match(html, /<script src="vendor\/gsap\.min\.js"><\/script>/);
  assert.match(html, /<script src="js\/onboard-scene\.js"><\/script>/);
  assert.match(html, /<script src="js\/gateway-scene\.js"><\/script>/);
  assert.match(html, /id="onboard-scene"/);
  assert.match(html, /id="gateway-scene"/);
  assert.match(html, /id="router-title">Gateway</);
  assert.match(html, /data-view="data"/);
  assert.match(html, /#i-database/);
  assert.match(html, /id="data-clear-root"/);
  const history = read('desktop/src-tauri/src/history.rs');
  assert.match(history, /pub fn record_ui_event/);
  assert.match(history, /pub fn export_to_dir/);
  assert.match(history, /PRAGMA user_version/);
  assert.match(history, /fn csv_field/);
  const keysSrc = read('desktop/crates/connector/src/keys.rs');
  assert.match(keysSrc, /pub fn set_usage_sink/);
  assert.match(keysSrc, /pub struct UsageEvent/);
  assert.match(html, /id="data-export-menu"/);
  assert.match(html, /id="app-frame"[^>]*data-sidebar="open"/);
  assert.match(html, /id="btn-sidebar"[^>]*aria-controls="sidebar"/);
  assert.match(html, /id="sidebar"/);
  assert.match(html, /#i-panel-left-close/);
  assert.match(html, /#i-panel-left-open/);
  assert.match(html, /<svg/);
  // Interface copy must use icons, not emoji. Chat/caption data is allowed to contain emoji at runtime.
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  assert.equal(emoji.test(html), false, 'index.html must not contain emoji');
  assert.equal(emoji.test(css), false, 'styles.css must not contain emoji');
  assert.equal(
    emoji.test(app),
    false,
    'app.js interface copy must not contain emoji (comments are escaped data only)',
  );
  assert.equal(emoji.test(signal), false, 'signal.js must not contain emoji');
  // Fonts and licenses ship with the UI.
  for (const asset of [
    'dm-sans.woff2',
    'lora.ttf',
    'noto-thai.woff2',
    'sela.svg',
    'DM-Sans-OFL.txt',
    'Lora-OFL.txt',
    'Noto-Thai-OFL.txt',
    'Lucide-ISC.txt',
    'Brands-NOTICE.txt',
  ]) {
    assert.ok(existsSync(resolve(root, 'desktop/ui/assets', asset)), `missing UI asset ${asset}`);
  }
  // 1.4.0 Graphite & Ember design guards: no decorative gradients, glass or generic transitions.
  // Gradients are forbidden as paint; only the scrollport edge fade uses a mask-image linear-gradient.
  const cssPaint = css.replace(/--mask\s*:[^;]+;|[-a-z]*mask-image\s*:[^;]+;/gi, '');
  assert.doesNotMatch(
    cssPaint,
    /(?:linear|radial|conic)-gradient\(/i,
    'no hue gradients in chrome',
  );
  assert.doesNotMatch(css, /backdrop-filter/i, 'no glass blur');
  assert.doesNotMatch(css, /transition:\s*all/i, 'no catch-all transitions');
  assert.doesNotMatch(
    css,
    /@keyframes\s+(?:pulseRing|ripple|nudge|orbit)/i,
    'no decorative keyframes',
  );
  assert.doesNotMatch(
    html + app + signal,
    /aurora\.js|SelaAurora|#aurora\b/i,
    'aurora engine stays removed',
  );
  assert.doesNotMatch(html, /voiceprint/i, 'decorative voiceprints stay removed');
  assert.match(css, /--accent:\s*#ff8a5c/, 'ember accent token');
  assert.match(css, /--radius:\s*10px/, 'shadcn-style radius base');
  assert.match(html, /Icons: Lucide \(lucide\.dev\), ISC License/, 'icon sprite uses Lucide');
  assert.doesNotMatch(html, /Signal stage|Broadcast Field Recorder|nol gesekan/i);
  const docs = read('README.md');
  for (const keyword of [
    'Sela Desktop',
    '0.0.2',
    'SQLite',
    'Data',
    'Export',
    'Rust',
    'Tauri',
    'Apple Silicon',
    'Apple Intel',
    'Linux',
    'Windows',
  ]) {
    assert.ok(docs.includes(keyword), `README missing ${keyword}`);
  }
});

test('desktop source tree contains no committed secrets or raw test API keys', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (['target', 'gen', '.git'].includes(entry.name)) continue;
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(resolve(root, 'desktop'));
  const secretPattern = /AQ\.Ab8RN6|AIza[0-9A-Za-z_-]{30,}/;
  for (const file of files) {
    if (
      file.endsWith('.png') ||
      file.endsWith('.ico') ||
      file.endsWith('.icns') ||
      file.endsWith('.ttf') ||
      file.endsWith('.woff2')
    )
      continue;
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, secretPattern, `possible secret in ${file}`);
  }
});

test('tools/format-xml.mjs --check reports success on the repository', () => {
  const run = spawnSync(process.execPath, [resolve(root, 'tools/format-xml.mjs'), '--check'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout + run.stderr, /XML formatting OK/);
});
