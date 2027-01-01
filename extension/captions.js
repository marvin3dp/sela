// Loaded as a classic script in Chrome's isolated world, a side-effect module
// in the panel, and inline in the offline viewer. No network, player or timer.
(() => {
  if (globalThis.SelaCaptions) return;
  const family = '"Sela Lora", Lora, "Sela Thai", Georgia, "Times New Roman", serif';
  const clamp = (low, x, high) => Math.max(low, Math.min(high, x));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const strong = /[.!?…。！？؟][’”»」』)\]]*$/u;
  const pause = /[,;:،、，；：—][’”»」』)\]]*$/u;
  const noSpace =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Lao}]/u;
  const joined = /[\p{Script=Arabic}\p{Script=Devanagari}]/u;
  const canvas = document.createElement('canvas').getContext('2d');
  const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const letters = (str) => Array.from(glyphs.segment(str), (part) => part.segment);

  // Keep punctuation with the word being pronounced. Use dictionary breaks
  // for languages where whitespace isn't a reliable boundary.
  function words(text, lang) {
    let dictionary;
    const result = [];
    for (const run of text.trim().split(/\s+/u)) {
      if (!run) continue;
      const group = [];
      if (noSpace.test(run)) {
        dictionary ??= new Intl.Segmenter(lang || undefined, { granularity: 'word' });
        let prefix = '';
        for (const { segment, isWordLike } of dictionary.segment(run)) {
          if (isWordLike || /\p{Extended_Pictographic}/u.test(segment)) {
            group.push(prefix + segment);
            prefix = '';
          } else if (!group.length || /[「『“‘(（]/u.test(segment)) prefix += segment;
          else group[group.length - 1] += segment;
        }
        if (prefix) group.push(prefix);
      } else group.push(run);
      for (let i = 0; i < group.length; i++)
        result.push({ text: group[i], space: !!result.length && i === 0 });
    }
    return result;
  }

  function measure(tokens, font, limit, letterMode) {
    canvas.font = font;
    const width = (s) => canvas.measureText(s).width;
    const blank = width(' '),
      list = [];
    for (const { text, space } of tokens) {
      let gap = space ? blank : 0;
      const parts = letters(text);
      // Word mode renders the full string in one inline-block (kerning applies),
      // so measure the joined string there too; letter mode renders one span
      // per grapheme and therefore sums glyph advances.
      const w =
        letterMode && !joined.test(text) ? parts.reduce((a, c) => a + width(c), 0) : width(text);
      if (w <= limit || parts.length <= 1) {
        list.push({ text, gap, w, parts });
        continue;
      }
      // Very long URLs, hashtags and unbroken strings: split only between
      // whole graphemes. Do not lose their ends to a line clamp. Measure the
      // joined string (not a sum of glyph advances): fonts apply kerning, so
      // the sum can underestimate the rendered line and overflow the box.
      // In letter mode each glyph is its own inline-block span, so the sum of
      // glyph advances is what renders; otherwise measure the joined string.
      const perLetter = letterMode && !joined.test(text);
      const measurePiece = (arr) =>
        perLetter ? arr.reduce((a, c) => a + width(c), 0) : width(arr.join(''));
      let piece = [];
      for (const glyph of parts) {
        piece.push(glyph);
        if (piece.length > 1 && measurePiece(piece) > limit) {
          piece.pop();
          list.push({ text: piece.join(''), gap, w: measurePiece(piece), parts: piece });
          gap = 0;
          piece = [glyph];
        }
      }
      if (piece.length)
        list.push({ text: piece.join(''), gap, w: measurePiece(piece), parts: piece });
    }
    return list;
  }

  // Two rows at most. Prefer a sentence or clause boundary when paging, then
  // balance the rows by measured advance, not by the number of characters.
  function paginate(items, limit) {
    const sum = [0],
      pages = [];
    for (const item of items) sum.push(sum.at(-1) + item.gap + item.w);
    const width = (a, b) => (a >= b ? 0 : sum[b] - sum[a] - items[a].gap);
    function fit(a) {
      let end = a;
      while (end < items.length && (end === a || width(a, end + 1) <= limit)) end++;
      return end;
    }
    for (let a = 0; a < items.length;) {
      const first = fit(a),
        max = fit(first);
      let end = max;
      if (max < items.length) {
        let best = -Infinity;
        for (let b = first; b <= max; b++) {
          const part = items[b - 1].text;
          const breath = strong.test(part) ? 0.72 : pause.test(part) ? 0.34 : 0;
          const orphan = clamp(0, 0.69 - width(b, items.length) / limit, 0.69);
          const score = width(a, b) / limit + breath - orphan * 1.8;
          if (score >= best) {
            best = score;
            end = b;
          }
        }
      }
      if (end <= first) pages.push([items.slice(a, end)]);
      else {
        let best = Infinity,
          cut = first;
        for (let b = a + 1; b <= first; b++) {
          const left = width(a, b),
            right = width(b, end);
          if (right > limit) continue;
          const last = items[b - 1].text;
          const score =
            Math.abs(left - right) - (strong.test(last) || pause.test(last) ? limit * 0.16 : 0);
          if (score < best) {
            best = score;
            cut = b;
          }
        }
        pages.push([items.slice(a, cut), items.slice(cut, end)]);
      }
      a = end;
    }
    return pages;
  }

  function timing(lines, letterMode, still, pace) {
    let elapsed = 0,
      count = 0;
    const rise = still ? 0 : (letterMode ? 145 : 225) * Math.sqrt(pace);
    for (const line of lines) {
      for (const unit of line) {
        const len = unit.parts.length;
        const rest = strong.test(unit.text) ? 172 : pause.test(unit.text) ? 107 : 0;
        const duration = letterMode ? len * 31 + 30 : Math.min(275, 102 + len * 16);
        unit.at = elapsed;
        elapsed += (duration + rest) * pace;
        count += len;
      }
    }
    const tail = lines.at(-1).at(-1);
    const ink = still ? 0 : tail.at + (letterMode ? (tail.parts.length - 1) * 31 * pace : 0) + rise;
    // Keep the complete phrase legible even if reveal is turned off.
    const hold = clamp(still ? 1450 : 1180, 620 + count * (still ? 69 : 34), 3400);
    return { lines, ink, rise, hold };
  }
  function schedule(pages, still, pace, windowMs) {
    const out = still ? 0 : 210;
    const natural = pages.reduce((sum, p) => sum + p.ink + p.hold + out, 0);
    // Only the pre-timed demo has a fixed window. A long final transcript
    // should not race through its pages just to fit an arbitrary time limit.
    const duration = windowMs || Math.max(4050, natural + 580);
    const scale = Math.min(1, duration / natural);
    const extra = Math.max(0, duration - natural) / pages.length;
    let ms = 0;
    for (const page of pages) {
      page.start = ms;
      page.step = 31 * pace * scale;
      page.rise *= scale;
      for (const line of page.lines) for (const word of line) word.at *= scale;
      page.ready = ms + page.ink * scale;
      ms += (page.ink + page.hold + out) * scale + extra;
      page.end = ms;
    }
    return { duration, exit: out * scale, ready: pages.at(-1).ready };
  }

  // Lay out even the hidden words in their final positions. As the line is
  // written nothing shifts left and the second line never pushes the first up.
  function compose(node, page, letterMode) {
    const block = document.createDocumentFragment(),
      bits = [];
    for (const line of page.lines) {
      const row = document.createElement('span');
      row.dataset.line = '';
      row.style.cssText = 'display:block;width:max-content;white-space:nowrap;margin:0 auto;';
      for (const word of line) {
        if (word.gap) row.append(' ');
        const group = document.createElement('span');
        group.style.display = 'inline-block';
        const bind = (el, text, at, inline = false) => {
          el.textContent = text;
          el.dataset.bit = '';
          if (!inline) el.style.display = 'inline-block';
          bits.push({ el, at, inline, progress: -1 });
        };
        if (letterMode) {
          const connected = joined.test(word.text);
          word.parts.forEach((part, i) => {
            const el = document.createElement('span');
            bind(el, part, word.at + i * page.step, connected);
            group.append(el);
          });
        } else bind(group, word.text, word.at);
        row.append(group);
      }
      block.append(row);
    }
    node.replaceChildren(block);
    return bits;
  }
  function reveal(bit, t, rise, letterMode) {
    const q = rise ? clamp(0, (t - bit.at) / rise, 1) : 1;
    if (q === bit.progress) return;
    bit.progress = q;
    const css = bit.el.style;
    if (q === 1) {
      css.opacity = '1';
      css.transform = css.filter = 'none';
      return;
    }
    if (q === 0) {
      css.opacity = '0';
      return;
    }
    const remaining = (1 - q) ** 3;
    css.opacity = String(1 - (1 - q) ** 2);
    if (!bit.inline) css.transform = `translateY(${remaining * (letterMode ? 0.105 : 0.21)}em)`;
    css.filter = `blur(${remaining * (letterMode ? 1.3 : 2.2)}px)`;
  }

  function prepare(node, cue, box) {
    const lang = cue.lang || 'id',
      text = cue.text.trim();
    const still = cue.motion === 'instant' || reduced.matches;
    const letterMode = !still && cue.motion === 'letter';
    const pace = cue.pace === 'slow' ? 1.33 : cue.pace === 'fast' ? 0.69 : 1;
    const zoom = cue.size === 'small' ? 0.84 : cue.size === 'large' ? 1.2 : 1;
    const short = text.length <= 15;
    const base = box.sample ? 17 : clamp(16, Math.min(box.height * 0.05, box.width * 0.069), 43);
    const px =
      Math.round(
        10 * clamp(13.5, base * zoom * (short ? 1.07 : 1), Math.max(15, box.height * 0.139)),
      ) / 10;
    const font = `650 ${px}px ${family}`;
    const limit = Math.max(44, Math.min(box.width * 0.917, px * 22));
    const units = measure(words(text, lang), font, limit, letterMode);
    const lines = units.length ? paginate(units, limit) : [[[{ text: '', gap: 0, parts: [''] }]]];
    const pages = lines.map((group) => timing(group, letterMode, still, pace));
    const { duration, ready, exit } = schedule(pages, still, pace, box.duration);
    node.lang = lang;
    node.dir = 'auto';
    node.dataset.size = cue.size || 'medium';
    node.dataset.motion = still ? 'instant' : letterMode ? 'letter' : 'word';
    Object.assign(node.style, {
      display: 'block',
      boxSizing: 'border-box',
      width: '100%',
      maxWidth: 'none',
      padding: '0',
      margin: '0',
      background: 'transparent',
      boxShadow: 'none',
      border: '0',
      color: '#fff',
      font,
      lineHeight: '1.245',
      letterSpacing: '-.012em',
      textAlign: 'center',
      whiteSpace: 'normal',
      fontSynthesis: 'none',
      paintOrder: 'stroke fill',
      webkitTextStroke: '.075em rgba(14,10,7,.65)',
      textShadow: '0 .04em .085em #100c08e8,0 .085em .28em #0b0806cc,0 0 .16em #100b0773',
      pointerEvents: 'none',
      userSelect: 'none',
    });
    let page, bits;
    const current = (t) => pages.find((p) => p.end > t) || pages.at(-1);
    function phraseAt(t) {
      const { ready, end } = current(t);
      return { ready, end };
    }
    // A deterministic clock lets the same cue pause or seek in the demo.
    function paint(ms, mix = 1) {
      const t = clamp(0, ms, duration);
      const next = current(t);
      if (next !== page) {
        page = next;
        bits = compose(node, page, letterMode);
      }
      const k = exit ? clamp(0, (t - page.end + exit) / exit, 1) : 0;
      const fade = k * k * (3 - 2 * k);
      const opacity = t >= duration ? 0 : (1 - fade) * mix;
      node.style.opacity = String(opacity);
      node.style.transform =
        opacity < 1 && !still ? `translateY(${(opacity - 1) * 0.17}em)` : 'none';
      for (const bit of bits) reveal(bit, t - page.start, page.rise, letterMode);
    }
    return { duration, ready, exit, paint, phraseAt };
  }
  // Bottom edge measured from the visible image, not the whole webpage.
  function offset(height, position, clearance = 0) {
    const fraction = position === 'low' ? 0.094 : position === 'high' ? 0.26 : 0.152;
    return Math.round(
      Math.min(height * 0.36, Math.max(Math.min(38, height * 0.18), height * fraction, clearance)),
    );
  }
  globalThis.SelaCaptions = Object.freeze({ prepare, offset });
})();
