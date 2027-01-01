import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ext = resolve(import.meta.dirname, '..');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chromium' });
});
after(() => browser?.close());
async function screen(t, options = {}) {
  const p = await browser.newPage({ viewport: { width: 1120, height: 740 }, ...options });
  t.after(() => p.close());
  await p.setContent('<div style="width:500px;background:#ddd"><span id="text"></span></div>');
  assert.ok(
    existsSync(resolve(ext, 'captions.js')),
    'the shared caption engine must ship with the extension',
  );
  await p.addScriptTag({ path: resolve(ext, 'captions.js') });
  await p.evaluate(
    async (font) => {
      const face = new FontFace(
        'Sela Lora',
        Uint8Array.from(atob(font), (a) => a.charCodeAt(0)),
        { weight: '400 700' },
      );
      document.fonts.add(face);
      await face.load();
      const text = document.querySelector('#text');
      window.begin = (cue, box = {}) => {
        text.parentElement.style.width = `${box.width || 500}px`;
        window.scene = SelaCaptions.prepare(
          text,
          { lang: 'id', motion: 'word', size: 'medium', ...cue },
          { width: 500, height: 480, ...box },
        );
      };
      window.frame = (ms) => {
        scene.paint(ms);
        const ink = Array.from(text.querySelectorAll('[data-bit]')).filter(
          (e) => Number(getComputedStyle(e).opacity) > 0.08,
        );
        const lineBoxes = Array.from(text.querySelectorAll('[data-line]'), (el) => {
          const b = el.getBoundingClientRect(),
            box = text.getBoundingClientRect();
          return { x: b.x + b.width / 2 - (box.x + box.width / 2), width: b.width };
        });
        const css = getComputedStyle(text);
        return {
          full: text.textContent,
          ink: ink.map((i) => i.textContent),
          lines: lineBoxes,
          opacity: Number(css.opacity),
          background: css.backgroundColor,
          shadow: css.boxShadow,
          font: css.fontFamily,
          fontSize: parseFloat(css.fontSize),
          width: text.offsetWidth,
          height: text.offsetHeight,
          firstX: Math.round(ink[0]?.getBoundingClientRect().x || 0),
          exit: scene.exit,
          duration: scene.duration,
          ready: scene.ready,
        };
      };
    },
    readFileSync(resolve(ext, 'assets/lora.ttf'), 'base64'),
  );
  return p;
}
test('cardless Lora words enter in reading order, keep their line positions, then fade out', async (t) => {
  const p = await screen(t);
  const [start, middle, hold, out, end] = await p.evaluate(() => {
    begin({ text: 'Aku suka sekali. Apa ini lagumu?' });
    return [
      frame(80),
      frame(420),
      frame(scene.ready + 50),
      frame(scene.duration - scene.exit / 2),
      frame(scene.duration + 1),
    ];
  });
  assert.match(start.font, /Lora/);
  assert.equal(start.background, 'rgba(0, 0, 0, 0)');
  assert.equal(start.shadow, 'none');
  assert.deepEqual(start.ink, ['Aku']);
  assert.ok(middle.ink.length > 1 && middle.ink.length < 6);
  assert.equal(hold.ink.join(' '), 'Aku suka sekali. Apa ini lagumu?');
  assert.ok(Math.abs(start.firstX - hold.firstX) < 2);
  assert.equal(start.height, hold.height);
  assert.ok(out.opacity < 1 && out.opacity > 0);
  assert.equal(end.opacity, 0);
});
test('letter mode operates on user-visible graphemes, not code units, and avoids markup', async (t) => {
  const p = await screen(t);
  const info = await p.evaluate(() => {
    begin({ text: 'e\u0301 👩🏽‍🎤 🇮🇩 <img>!', motion: 'letter' });
    return [frame(60), frame(scene.ready + 2), document.querySelectorAll('img').length];
  });
  assert.ok(info[0].ink.length < info[1].ink.length);
  assert.deepEqual(info[1].ink, ['e\u0301', '👩🏽‍🎤', '🇮🇩', '<', 'i', 'm', 'g', '>', '!']);
  assert.equal(info[2], 0);
});
test('pace and punctuation affect the delay; short cues stay centered on one line', async (t) => {
  const p = await screen(t);
  const [short, delays, sizes, heights] = await p.evaluate(() => {
    begin({ text: 'Terima kasih.' }, { width: 240, height: 465 });
    const short = frame(scene.ready);
    const delays = ['slow', 'normal', 'fast'].map((pace) => {
      begin({ text: 'Iya, benar sekali!', pace });
      return scene.ready;
    });
    begin({ text: 'Iya benar sekali!' });
    delays.push(scene.ready);
    const sizes = ['small', 'medium', 'large'].map((size) => {
      begin({ text: 'Halo.', size });
      return frame(scene.ready).fontSize;
    });
    return [
      short,
      delays,
      sizes,
      ['low', 'auto', 'high'].map((place) => SelaCaptions.offset(480, place)),
    ];
  });
  assert.equal(short.lines.length, 1);
  assert.ok(Math.abs(short.lines[0].x) < 1.5);
  assert.ok(delays[0] > delays[1] && delays[1] > delays[2]);
  assert.ok(delays[1] > delays[3] + 30);
  assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2]);
  assert.ok(heights[0] < heights[1] && heights[1] < heights[2]);
});
test('portrait captions page into at most two balanced lines, preserving text and no-space languages', async (t) => {
  const p = await screen(t);
  const texts = [
    'Aku suka sekali. Lagu dari siapa? Apa ini lagumu? Lagu kedua. Aku ingin mendengarkannya lagi.',
    'あしたもみんなと一緒に話したいです。次の配信でまた会いましょう。',
    'สวัสดีตอนเย็นครับวันนี้เป็นอย่างไรบ้างยินดีที่ได้รู้จักทุกคน',
    'AnginMalamDiKotaJakartaYangSangatPanjangTanpaSpasi1234567890',
  ];
  for (const [i, text] of texts.entries()) {
    const pages = await p.evaluate(
      ({ i, text }) => {
        begin(
          { text, lang: ['id', 'ja', 'th', 'id'][i], size: 'large' },
          { width: 240, height: 480 },
        );
        const out = [];
        for (let ms = 0; ms < scene.duration; ms += 30) {
          const view = frame(ms);
          if (view.full !== out.at(-1)?.full) out.push(view);
        }
        return out;
      },
      { i, text },
    );
    assert.ok(pages.length > 1, `did not page ${text}`);
    assert.equal(
      pages
        .map((q) => q.full)
        .join('')
        .replace(/\s/g, ''),
      text.replace(/\s/g, ''),
    );
    for (const page of pages) {
      assert.ok(page.lines.length && page.lines.length <= 2);
      assert.ok(
        page.lines.every((b) => Math.abs(b.x) < 1.5 && b.width <= page.width + 1),
        JSON.stringify(page.lines),
      );
    }
  }
});
test('instant and reduced motion show readable complete phrases immediately', async (t) => {
  const p = await screen(t, { reducedMotion: 'reduce' });
  const result = await p.evaluate(() => {
    begin({ text: 'Sampai jumpa besok!' });
    return frame(0);
  });
  assert.equal(result.ink.join(' '), result.full);
  assert.equal(result.exit, 0);
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  assert.ok(
    await p.evaluate(() => {
      begin({ text: 'Tanpa efek.', motion: 'instant' });
      return frame(0).ink.join(' ') === 'Tanpa efek.' && scene.exit === 0;
    }),
  );
});

test('very long translations maintain a reading floor rather than flashing pages, even without motion', async (t) => {
  const p = await screen(t);
  for (const motion of ['instant', 'word', 'letter']) {
    const result = await p.evaluate((motion) => {
      const text = Array.from({ length: 28 }, (_, i) => `Nomor ${i} ini untuk kalian semua.`).join(
        ' ',
      );
      begin({ text, motion }, { width: 230, height: 460 });
      const times = [],
        contents = [];
      for (let ms = 0; ms < scene.duration; ms += 80) {
        scene.paint(ms);
        const phrase = document.querySelector('#text').textContent;
        if (phrase !== contents.at(-1)) {
          times.push(ms);
          contents.push(phrase);
        }
      }
      times.push(scene.duration);
      return {
        min: Math.min(...times.slice(1).map((n, i) => n - times[i])),
        count: contents.length,
        preserved: contents.join('').replace(/\s/g, '') === text.replace(/\s/g, ''),
      };
    }, motion);
    assert.ok(result.preserved && result.count > 10);
    assert.ok(result.min >= 1300, `${motion}: shortest phrase ${result.min} ms`);
  }
});
test('split long unbroken words never exceed the line limit despite font kerning', async (t) => {
  const p = await screen(t);
  const result = await p.evaluate(() => {
    // "Oj" pairs kern wider than the sum of glyph advances in Lora.
    begin({ text: 'OjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOjOj' }, { width: 320 });
    frame(60);
    const row = document.querySelector('#text [data-line]');
    const box = document.querySelector('#text').getBoundingClientRect();
    const r = row ? row.getBoundingClientRect() : null;
    return {
      rowW: r ? r.width : 0,
      boxW: box.width,
      limit: Math.max(44, Math.min(box.width * 0.917, 500 * 0.917)),
    };
  });
  assert.ok(result.rowW > 0, 'the caption renders a line');
  assert.ok(
    result.rowW <= result.boxW + 1,
    `split line ${result.rowW}px stays inside the caption box ${result.boxW}px`,
  );
});
