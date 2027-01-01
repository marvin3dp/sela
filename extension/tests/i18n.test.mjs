// Interface language: extension follows the system locale, keeps manual
// choices, and localizes the TikTok composer overlay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const SELA_ORIGIN = 'chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb';
const folder = resolve(import.meta.dirname, '..');
const fixture = readFileSync(resolve(import.meta.dirname, 'fixture.html'), 'utf8');

test(
  'extension panel follows en-US, keeps manual language, and fixes the language-row icon overlap',
  { timeout: 24000 },
  async (t) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      viewport: { width: 360, height: 760 },
      args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
    });
    t.after(() => context.close());
    const p = await context.newPage();
    p.setDefaultTimeout(3500);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(SELA_ORIGIN + '/panel.html');
    await p.locator('#tryDemo').waitFor();
    await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
    assert.equal(await p.locator('#mainAction span').innerText(), 'Start translation');
    assert.equal(await p.locator('label[for=host]').innerText(), 'Host language');
    assert.equal(await p.locator('#host option').first().innerText(), 'Auto');
    assert.equal(await p.locator('#target option[value=en]').innerText(), 'English');
    const missing = await p.evaluate(() => SelaI18n.missing().filter((x) => !/^\d+$/.test(x)));
    assert.deepEqual(missing, [], `untranslated extension static strings: ${missing.join(' | ')}`);
    await p.locator('#helpButton').click();
    await p.locator('#help').waitFor();
    assert.match(await p.locator('#help .steps p').first().innerText(), /In Chrome desktop 116\+/);
    assert.equal(await p.locator('#help .steps code').first().innerText(), 'chrome://extensions');
    await p.keyboard.press('Escape');
    await p.locator('#settingsButton').click();
    await p.locator('#settings').waitFor();
    assert.equal(await p.locator('#settingsTitle').innerText(), 'Settings');
    assert.equal(await p.locator('#uiLang').inputValue(), 'system');
    const languageRow = await p.evaluate(() => {
      const select = document.querySelector('#uiLang');
      const icon = select.closest('label').querySelector('.langIcon');
      const cs = getComputedStyle(select);
      return {
        paddingLeft: parseFloat(cs.paddingLeft),
        href: icon?.querySelector('use')?.getAttribute('href'),
        overflow:
          document.querySelector('#settings').scrollWidth -
          document.querySelector('#settings').clientWidth,
      };
    });
    const iconStyle = await p.evaluate(() => {
      const lang = document
        .querySelector('#uiLang')
        .closest('.themeChoice')
        .querySelector('.langIcon');
      const theme = document
        .querySelector('#theme')
        .closest('.themeChoice')
        .querySelector('.themeIcon');
      const lr = lang.getBoundingClientRect(),
        tr = theme.getBoundingClientRect();
      return {
        langColor: getComputedStyle(lang).color,
        themeColor: getComputedStyle(theme).color,
        langSize: [Math.round(lr.width), Math.round(lr.height)],
        themeSize: [Math.round(tr.width), Math.round(tr.height)],
      };
    });
    assert.ok(
      languageRow.paddingLeft >= 32,
      `language select text must clear the icon, got ${languageRow.paddingLeft}px`,
    );
    assert.equal(languageRow.href, '#ic-globe');
    assert.equal(
      iconStyle.langColor,
      iconStyle.themeColor,
      'language globe matches the theme icon tone',
    );
    assert.deepEqual(
      iconStyle.langSize,
      iconStyle.themeSize,
      'language globe matches the theme icon size',
    );
    assert.ok(languageRow.overflow < 2, 'language row does not overflow the dialog');
    await p.locator('#uiLang').selectOption('id');
    await p.locator('#saveSettings').click();
    await p.waitForFunction(() => document.documentElement.lang === 'id');
    assert.equal(await p.locator('#mainAction span').innerText(), 'Mulai terjemahan');
    const stored = await p.evaluate(() => chrome.storage.local.get('settings'));
    assert.equal(stored.settings.uiLang, 'id');
    await p.reload();
    await p.locator('#tryDemo').waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'id');
    assert.equal(await p.locator('#mainAction span').innerText(), 'Mulai terjemahan');
    await p.locator('#settingsButton').click();
    await p.locator('#uiLang').selectOption('en');
    await p.locator('#saveSettings').click();
    await p.waitForFunction(() => document.documentElement.lang === 'en');
    assert.equal(await p.locator('#mainAction span').innerText(), 'Start translation');
    assert.deepEqual(errors, []);
  },
);

test(
  'TikTok composer tooltip and picker follow uiLang messages in English and Indonesian',
  { timeout: 20000 },
  async (t) => {
    const browser = await chromium.launch({ channel: 'chromium' });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    t.after(() => page.close());
    page.setDefaultTimeout(3500);
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));
    await page.goto('https://www.tiktok.com/@tester/live');
    await page.evaluate(() => {
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (options) {
        const shadow = attach.call(this, options);
        if (this.hasAttribute('data-sela-compose')) window.composeRoot = shadow;
        if (this.hasAttribute('data-sela-picker')) window.pickerRoot = shadow;
        return shadow;
      };
      const connect = [],
        receive = [];
      window.events = [];
      window.chrome.runtime = { id: 'sela', onConnect: { addListener: (f) => connect.push(f) } };
      const port = {
        name: 'sela',
        sender: { id: 'sela', url: 'chrome-extension://sela/panel.html' },
        postMessage: (m) => window.events.push(m),
        onMessage: { addListener: (f) => receive.push(f) },
        onDisconnect: { addListener: () => {} },
        disconnect: () => {},
      };
      window.connectSela = () => connect.forEach((f) => f(port));
      window.command = (m) => receive.forEach((f) => f(m));
    });
    await page.addScriptTag({ path: resolve(folder, 'i18n.js') });
    await page.addScriptTag({ path: resolve(folder, 'captions.js') });
    await page.addScriptTag({ path: resolve(folder, 'content.js') });
    await page.evaluate(() => window.connectSela());
    await page.evaluate(() =>
      window.command({ type: 'watch', chat: true, path: location.pathname, uiLang: 'en' }),
    );
    await page.waitForFunction(() => events.some((e) => e.type === 'room'));
    await page.evaluate(() =>
      window.command({ type: 'hostLang', lang: 'ja', label: 'Japanese', source: 'voice' }),
    );
    await page.waitForFunction(() => window.composeRoot?.querySelector('button.selaBtn'));
    await page.waitForTimeout(80);
    assert.equal(
      await page.evaluate(() => composeRoot.querySelector('button.selaBtn').title),
      'Translate comment to Japanese (right-click to change language)',
    );
    await page.evaluate(() =>
      composeRoot
        .querySelector('button.selaBtn')
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    );
    const picker = await page.evaluate(() => ({
      title: pickerRoot.querySelector('.title').textContent,
      auto: pickerRoot.querySelector('.autoOpt').textContent,
      ja: pickerRoot.querySelector('[data-lang="ja"] span').textContent,
      aria: pickerRoot.querySelector('.picker').getAttribute('aria-label'),
    }));
    assert.deepEqual(picker, {
      title: 'Comment language',
      auto: 'Auto',
      ja: 'Japanese',
      aria: 'Choose comment target language',
    });
    await page.evaluate(() => command({ type: 'uiLang', lang: 'id' }));
    await page.waitForFunction(
      () =>
        composeRoot.querySelector('button.selaBtn').title ===
        'Terjemahkan komentar ke Jepang (klik kanan untuk ganti bahasa)',
    );
    await page.evaluate(() =>
      composeRoot
        .querySelector('button.selaBtn')
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    );
    const pickerId = await page.evaluate(() => ({
      title: pickerRoot.querySelector('.title').textContent,
      auto: pickerRoot.querySelector('.autoOpt').textContent,
      ja: pickerRoot.querySelector('[data-lang="ja"] span').textContent,
    }));
    assert.deepEqual(pickerId, { title: 'Bahasa komentar', auto: 'Otomatis', ja: 'Jepang' });
  },
);
