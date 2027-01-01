/* Sela Signal Desk — real-data signal engine (0.0.1).
   Drives only what the session actually reports: a 16-bar host audio meter
   and the 60-second activity trace. No decorative wave/aurora rendering.
   The animation loop runs only while meter bars are settling on the Live
   view, with motion enabled and the window visible. */
(function () {
  'use strict';

  const TRACE_SLOTS = 60;
  const BAR_SHAPE = [
    0.42, 0.68, 0.95, 0.82, 0.58, 0.9, 0.72, 0.52, 0.88, 0.62, 0.98, 0.78, 0.5, 0.84, 0.6, 0.4,
  ];

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function parseRgb(value) {
    const raw = String(value || '').trim();
    if (raw.startsWith('#')) {
      let hex = raw.slice(1);
      if (hex.length === 3)
        hex = hex
          .split('')
          .map((c) => c + c)
          .join('');
      if (hex.length >= 6) {
        const r = parseInt(hex.slice(0, 2), 16),
          g = parseInt(hex.slice(2, 4), 16),
          b = parseInt(hex.slice(4, 6), 16);
        if ([r, g, b].every(Number.isFinite)) return [r, g, b];
      }
    }
    const m = raw.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const parts = m[1]
        .split(',')
        .slice(0, 3)
        .map((x) => Number(x.trim()));
      if (parts.length === 3 && parts.every(Number.isFinite)) return parts;
    }
    return [133, 133, 139];
  }
  const rgba = (color, alpha) => {
    const [r, g, b] = parseRgb(color);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  class SignalEngine {
    constructor() {
      this.view = 'live';
      this.reduced = false;
      this.hidden = Boolean(document.hidden);
      this.running = false;
      this.sessionActive = false;
      this.audio = false;

      this.rafId = 0;
      this.frameCount = 0;
      this.drawCount = 0;

      this.levelTarget = 0;
      this.barTargets = new Float32Array(BAR_SHAPE.length);
      this.barValues = new Float32Array(BAR_SHAPE.length);

      this.traceSec = new Float64Array(TRACE_SLOTS).fill(-1);
      this.traceLvl = new Float32Array(TRACE_SLOTS);
      this.traceTick = new Uint8Array(TRACE_SLOTS);
      this.traceDraft = new Uint8Array(TRACE_SLOTS);
      this.traceDirty = true;
      this.traceExpiryTimer = 0;

      this.traceCanvas = document.getElementById('signal-trace');
      this.traceCtx = null;
      this.meter = document.getElementById('level-meter');
      this.bars = Array.from(document.querySelectorAll('#level-bars span'));

      if (this.traceCanvas) {
        try {
          this.traceCtx = this.traceCanvas.getContext('2d', { alpha: true });
        } catch (_) {
          this.traceCtx = null;
        }
      }

      this._tick = this._tick.bind(this);
      this._onVisibility = () => {
        this.hidden = Boolean(document.hidden);
        if (this.hidden) this._cancel();
        else {
          this.resize();
          if (this.view === 'live') this._paint();
        }
      };
      this._onResize = () => {
        this.resize();
        this._paint();
      };
      document.addEventListener('visibilitychange', this._onVisibility);
      window.addEventListener('resize', this._onResize);
      if (typeof ResizeObserver !== 'undefined' && this.traceCanvas) {
        this._ro = new ResizeObserver(() => {
          this.resize();
          this._paint();
        });
        this._ro.observe(this.traceCanvas);
      }
      this.resize();
      this._updateTraceLabel();
      this._writeMeter();
      this._paint();
    }

    /* ---------- public API ---------- */

    setView(view) {
      if (this.view === view) return;
      this.view = view;
      if (view !== 'live') this._cancel();
      else {
        // Views are display:none on boot; cache the real size only once Live
        // is actually laid out.
        if (this.traceCanvas && this.traceCanvas.getBoundingClientRect().width > 0) this.resize();
        this._paint();
        // Resume smoothing for any pending level when Live comes back into view.
        if (this._pendingSmoothing()) this._schedule();
      }
    }

    setReduced(value) {
      const reduced = Boolean(value);
      if (this.reduced === reduced) return;
      this.reduced = reduced;
      this._cancel();
      if (reduced) {
        this.barValues.set(this.barTargets);
        this._writeMeter();
      }
      this._paint();
      this._scheduleTraceExpiry();
    }

    setTheme() {
      // Trace colours are read from CSS variables only inside _drawTrace().
      this.traceDirty = true;
      this._updateTraceLabel();
      this._paint();
    }

    setRunState({ running, sessionActive, audio } = {}) {
      if (typeof running === 'boolean') {
        this.running = running;
        if (!running) {
          this.levelTarget = 0;
          this.barTargets.fill(0);
          if (this.reduced) {
            this.barValues.fill(0);
            this._writeMeter();
          } else if (this.view === 'live') {
            this._schedule();
          }
        }
      }
      const wasActive = this.sessionActive;
      if (typeof sessionActive === 'boolean') this.sessionActive = sessionActive;
      if (typeof audio === 'boolean') this.audio = audio;
      // A LIVE session that ended while the connector keeps running must zero
      // the meter (reduced motion froze the last level otherwise). A fresh
      // boot with no session yet keeps targets untouched so standalone level
      // events still render.
      if (!this.running || (wasActive && !this.sessionActive)) {
        this.levelTarget = 0;
        this.barTargets.fill(0);
        if (this.reduced) {
          this.barValues.fill(0);
          this._writeMeter();
          this._drawTrace();
        } else if (this.view === 'live') {
          this._schedule();
        }
      }
      if (!this.running) this._paint();
    }

    setLevel(raw) {
      const v = Number.isFinite(raw) ? clamp(raw, 0, 1) : 0;
      this.levelTarget = v;
      this._setBarTargets(v);
      const sec = Math.floor(Date.now() / 1000);
      const slot = this._slot(sec);
      const lvl = Math.min(1, Math.pow(v * 2.4, 0.72));
      if (lvl > this.traceLvl[slot]) this.traceLvl[slot] = lvl;
      this.traceDirty = true;
      if (this.reduced) {
        this.barValues.set(this.barTargets);
        this._writeMeter();
        this._paint();
      } else if (this.view === 'live') {
        this._schedule();
      }
    }

    recordTick(kind = 'tick') {
      const sec = Math.floor(Date.now() / 1000);
      const slot = this._slot(sec);
      this.traceTick[slot] = Math.min(3, this.traceTick[slot] + 1);
      if (kind === 'draft') this.traceDraft[slot] = 1;
      this.traceDirty = true;
      this._updateTraceLabel();
      this._paint();
    }

    resetTrace() {
      this.traceSec.fill(-1);
      this.traceLvl.fill(0);
      this.traceTick.fill(0);
      this.traceDraft.fill(0);
      this.traceDirty = true;
      this._updateTraceLabel();
      this._paint();
    }

    getDebug() {
      const cv = this.traceCanvas;
      const nowSec = Math.floor(Date.now() / 1000);
      let ticks = 0,
        drafts = 0,
        valid = 0,
        maxLvl = 0;
      for (let sec = nowSec - (TRACE_SLOTS - 1); sec <= nowSec; sec++) {
        const slot = ((sec % TRACE_SLOTS) + TRACE_SLOTS) % TRACE_SLOTS;
        if (this.traceSec[slot] !== sec) continue;
        valid++;
        ticks += this.traceTick[slot];
        drafts += this.traceDraft[slot];
        maxLvl = Math.max(maxLvl, this.traceLvl[slot]);
      }
      return {
        view: this.view,
        rafRunning: Boolean(this.rafId),
        frameCount: this.frameCount,
        drawCount: this.drawCount,
        activeView: this.view,
        reduced: this.reduced,
        hidden: this.hidden,
        level: Math.round(this.levelSmoothCurrent() * 1000) / 1000,
        bars: Array.from(this.barValues).map((n) => Math.round(n * 1000) / 1000),
        traceValid: Boolean(cv && cv.width > 1 && cv.height > 1),
        traceSlots: valid,
        traceTicks: ticks,
        traceDrafts: drafts,
        traceMaxLevel: Math.round(maxLvl * 1000) / 1000,
        traceLabel: cv ? cv.getAttribute('aria-label') : '',
        canvases: {
          trace: cv ? { pixelW: cv.width, pixelH: cv.height } : { pixelW: 0, pixelH: 0 },
        },
      };
    }

    /* ---------- internals ---------- */

    _setBarTargets(v) {
      const lifted = Math.min(1, Math.pow(Math.max(0, v), 0.62));
      for (let i = 0; i < this.barTargets.length; i++) {
        this.barTargets[i] = v <= 0.001 ? 0 : clamp(lifted * BAR_SHAPE[i], 0, 1);
      }
    }

    _slot(sec) {
      const slot = ((sec % TRACE_SLOTS) + TRACE_SLOTS) % TRACE_SLOTS;
      if (this.traceSec[slot] !== sec) {
        this.traceSec[slot] = sec;
        this.traceLvl[slot] = 0;
        this.traceTick[slot] = 0;
        this.traceDraft[slot] = 0;
      }
      return slot;
    }

    levelSmoothCurrent() {
      let sum = 0;
      for (let i = 0; i < this.barValues.length; i++) sum += this.barValues[i];
      return this.barValues.length ? sum / this.barValues.length : 0;
    }

    _pendingSmoothing() {
      if (this.reduced || this.hidden) return false;
      if (this.levelTarget > 0) return true;
      for (let i = 0; i < this.barValues.length; i++)
        if (Math.abs(this.barTargets[i] - this.barValues[i]) > 0.004) return true;
      return false;
    }

    _canAnimate() {
      return !this.reduced && !this.hidden && this.view === 'live';
    }

    _schedule() {
      if (!this._canAnimate() || this.rafId) return;
      this.rafId = requestAnimationFrame(this._tick);
    }

    _cancel() {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      if (this.traceExpiryTimer) {
        clearTimeout(this.traceExpiryTimer);
        this.traceExpiryTimer = 0;
      }
      this._lastTs = 0;
    }

    _tick(ts) {
      this.rafId = 0;
      if (!this._canAnimate()) return;
      this.frameCount++;
      const dt = this._lastTs ? Math.min(0.1, (ts - this._lastTs) / 1000) : 0.016;
      this._lastTs = ts;
      if (this.levelTarget > 0) {
        this.levelTarget *= Math.exp(-dt * 5);
        if (this.levelTarget < 0.004) this.levelTarget = 0;
        this._setBarTargets(this.levelTarget);
      }
      const k = 1 - Math.exp(-dt * 14);
      let moving = false;
      for (let i = 0; i < this.barValues.length; i++) {
        const diff = this.barTargets[i] - this.barValues[i];
        if (Math.abs(diff) > 0.004) {
          this.barValues[i] += diff * k;
          moving = true;
        } else {
          this.barValues[i] = this.barTargets[i];
        }
      }
      this._writeMeter();
      if (this.traceDirty) this._drawTrace();
      if (moving || this.traceDirty || this.levelTarget > 0) this._schedule();
      else {
        this._lastTs = 0;
        this._scheduleTraceExpiry();
      }
    }

    /** When the loop is idle, redraw once when the oldest trace slot ages out. */
    _scheduleTraceExpiry() {
      if (this.traceExpiryTimer || this.view !== 'live' || this.hidden) return;
      const nowSec = Math.floor(Date.now() / 1000);
      let oldest = Infinity;
      for (let slot = 0; slot < TRACE_SLOTS; slot++) {
        const sec = this.traceSec[slot];
        if (sec >= 0 && sec >= nowSec - (TRACE_SLOTS - 1)) oldest = Math.min(oldest, sec);
      }
      if (!Number.isFinite(oldest)) return;
      const ms = Math.max(50, (oldest + TRACE_SLOTS - nowSec) * 1000 + 20);
      this.traceExpiryTimer = setTimeout(
        () => {
          this.traceExpiryTimer = 0;
          this.traceDirty = true;
          this._updateTraceLabel();
          this._drawTrace();
          this._scheduleTraceExpiry();
        },
        Math.min(ms, 61_000),
      );
    }

    _writeMeter() {
      if (!this.meter) return;
      for (let i = 0; i < this.bars.length; i++) {
        const v = Math.round((this.barValues[i] || 0) * 100) / 100;
        const val = String(v);
        if (this.bars[i].style.getPropertyValue('--b') !== val)
          this.bars[i].style.setProperty('--b', val);
      }
    }

    _paint() {
      if (this.view !== 'live' || this.hidden) return;
      if (this.reduced) {
        this.barValues.set(this.barTargets);
        this._writeMeter();
        this._drawTrace();
        this._scheduleTraceExpiry();
      } else {
        this._writeMeter();
        if (this.traceDirty) this._drawTrace();
        this._schedule();
      }
    }

    resize() {
      const cv = this.traceCanvas;
      if (!cv) return;
      const rect = cv.getBoundingClientRect();
      // A hidden view has a 0 box: keep the previous measurement instead of
      // caching a fixed 600x64 that would stretch once shown.
      if (!rect.width || !rect.height) return;
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      this._cssW = w;
      this._cssH = h;
      this._dpr = dpr;
      this.traceDirty = true;
    }

    _drawTrace() {
      const cv = this.traceCanvas;
      const ctx = this.traceCtx;
      if (!cv || !ctx) {
        this.traceDirty = false;
        return;
      }
      if (this.view !== 'live' || this.hidden) {
        this.traceDirty = true;
        return;
      }
      if (!this._cssW || !this._cssH) this.resize();
      const w = this._cssW || Math.max(1, cv.getBoundingClientRect().width);
      const h = this._cssH || 64;
      ctx.setTransform(this._dpr || 1, 0, 0, this._dpr || 1, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const styles = getComputedStyle(document.documentElement);
      const line = styles.getPropertyValue('--line').trim() || 'rgba(237,237,237,0.08)';
      const audio = styles.getPropertyValue('--border-strong').trim() || 'rgba(237,237,237,0.16)';
      const tick = styles.getPropertyValue('--accent').trim() || '#ff8a5c';
      const muted = styles.getPropertyValue('--muted').trim() || '#85858b';

      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(line, 0.9);
      for (let i = 1; i <= 2; i++) {
        const y = Math.round((h - 8) * (i / 3)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const slotW = w / TRACE_SLOTS;
      const barW = Math.max(2, slotW - 2);
      const baseY = h - 2;
      const availH = h - 14;

      ctx.fillStyle = rgba(audio, 0.55);
      for (let i = 0; i < TRACE_SLOTS; i++) {
        const sec = nowSec - (TRACE_SLOTS - 1 - i);
        const slot = ((sec % TRACE_SLOTS) + TRACE_SLOTS) % TRACE_SLOTS;
        if (this.traceSec[slot] !== sec) continue;
        const lvl = clamp(this.traceLvl[slot], 0, 1);
        if (lvl > 0.01) {
          const bh = Math.max(2, lvl * (availH - 6));
          ctx.fillRect(i * slotW + 1, baseY - bh, barW, bh);
        }
        const ticks = this.traceTick[slot];
        if (ticks > 0) {
          ctx.fillStyle = rgba(tick, this.traceDraft[slot] ? 0.62 : 0.95);
          const th = 6 + ticks * 4;
          ctx.fillRect(i * slotW + 1, baseY - th, barW, th);
          ctx.fillStyle = rgba(audio, 0.55);
        }
      }

      ctx.fillStyle = rgba(muted, 0.55);
      ctx.fillRect(w - 1, 4, 1, h - 10);

      this.drawCount++;
      this.traceDirty = false;
      this._updateTraceLabel();
    }

    _updateTraceLabel() {
      const cv = this.traceCanvas;
      if (!cv) return;
      const nowSec = Math.floor(Date.now() / 1000);
      let events = 0;
      for (let sec = nowSec - (TRACE_SLOTS - 1); sec <= nowSec; sec++) {
        const slot = ((sec % TRACE_SLOTS) + TRACE_SLOTS) % TRACE_SLOTS;
        if (this.traceSec[slot] === sec) events += this.traceTick[slot];
      }
      const tr = window.SelaI18n
        ? window.SelaI18n.t
        : (key, vars) => key.replace('{n}', vars && vars.n != null ? vars.n : '');
      cv.setAttribute(
        'aria-label',
        events > 0
          ? tr('Trace 60 detik: {n} peristiwa terjemahan', { n: events })
          : tr('Trace 60 detik: belum ada aktivitas terjemahan'),
      );
    }

    destroy() {
      this._cancel();
      document.removeEventListener('visibilitychange', this._onVisibility);
      window.removeEventListener('resize', this._onResize);
      if (this._ro) this._ro.disconnect();
    }
  }

  window.SelaSignalEngine = SignalEngine;
})();
