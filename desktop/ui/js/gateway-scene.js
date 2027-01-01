/* Sela — Gateway flow ambient scene (three.js r188, vendored locally).
   Streams of soft dots drift along the same link curves the SVG draws
   (read from the router's live path data), coloured by role. It is pure
   atmosphere: the SVG paths and pulse circles remain the source of truth.
   Without WebGL or under reduced motion the stage simply stays clean. */
(function () {
  'use strict';
  const state = {
    reduced: false,
    started: false,
    raf: 0,
    ok: false,
    stage: null,
    canvas: null,
    threePromise: null,
    lastT: 0,
    live: [],
    liveUntil: 0,
  };
  // A call is "recent" for this long after its usage event; the dots idle
  // otherwise so an unused Metrics page stays perfectly still.
  const ACTIVITY_MS = 12000;
  let THREE = null,
    renderer = null,
    scene = null,
    camera = null,
    points = null;
  let posAttr = null,
    colAttr = null,
    flows = [],
    W = 720,
    H = 300,
    DPR = 1;

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function palette() {
    return {
      translate: new THREE.Color(cssVar('--accent', '#ff8a5c')),
      compose: new THREE.Color(cssVar('--ink-2', '#a8a8ae')),
      stt: new THREE.Color(cssVar('--success', '#4cc38a')),
    };
  }
  function parsePaths() {
    const svg = state.stage ? state.stage.querySelector('svg.router-svg') : null;
    const raw = svg && Array.isArray(svg._paths) ? svg._paths : [];
    const routes = svg && Array.isArray(svg._routes) ? svg._routes : [];
    const nums = (s) => (s.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    const out = [];
    for (let i = 1; i < raw.length; i++) {
      const n = nums(raw[i]);
      if (n.length < 8) continue;
      const route = routes[i - 1] || { role: 'translate' };
      out.push({
        p0: [n[0], n[1]],
        c1: [n[2], n[3]],
        c2: [n[4], n[5]],
        p1: [n[6], n[7]],
        role: route.role || 'translate',
      });
    }
    return out;
  }
  function bez(f, t) {
    const u = 1 - t;
    const a = u * u * u,
      b = 3 * u * u * t,
      c = 3 * u * t * t,
      d = t * t * t;
    return [
      a * f.p0[0] + b * f.c1[0] + c * f.c2[0] + d * f.p1[0],
      a * f.p0[1] + b * f.c1[1] + c * f.c2[1] + d * f.p1[1],
    ];
  }
  const PER_FLOW = 22;
  function rebuild() {
    if (!state.ok || !state.stage) return;
    const rect = state.stage.getBoundingClientRect();
    W = Math.max(200, Math.round(rect.width || 720));
    H = Math.max(160, Math.round(rect.height || 300));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(DPR);
    renderer.setSize(W, H, false);
    renderer.setClearColor(0x000000, 0);
    camera.left = 0;
    camera.right = W;
    camera.top = 0;
    camera.bottom = H;
    camera.updateProjectionMatrix();
    flows = parsePaths().map((f) => ({
      ...f,
      seeds: Array.from({ length: PER_FLOW }, (_, k) => ({
        t: (k / PER_FLOW + Math.random() * 0.04) % 1,
        speed: 0.1 + Math.random() * 0.1,
      })),
    }));
    // Resting frame: dots stay hidden while the page is idle.
    if (points) points.visible = active(null);
    const total = Math.max(1, flows.length * PER_FLOW);
    if (!posAttr || posAttr.count < total) {
      const geo = new THREE.BufferGeometry();
      posAttr = new THREE.BufferAttribute(new Float32Array(total * 3), 3);
      colAttr = new THREE.BufferAttribute(new Float32Array(total * 3), 3);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('color', colAttr);
      const mat = new THREE.PointsMaterial({
        size: 3.0 * DPR,
        vertexColors: true,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        sizeAttenuation: false,
        blending: THREE.AdditiveBlending,
      });
      if (points) {
        scene.remove(points);
        points.geometry?.dispose();
        points.material?.dispose();
      }
      points = new THREE.Points(geo, mat);
      scene.add(points);
    }
    const colors = palette();
    let idx = 0;
    for (const f of flows) {
      const c = colors[f.role] || colors.translate;
      for (let k = 0; k < PER_FLOW; k++) {
        colAttr.setXYZ(idx, c.r, c.g, c.b);
        idx++;
      }
    }
    colAttr.needsUpdate = true;
  }
  function step(dt) {
    if (!state.ok || !points) return;
    let idx = 0;
    for (const f of flows) {
      for (const s of f.seeds) {
        s.t += s.speed * dt;
        if (s.t > 1) s.t -= 1;
        const [x, y] = bez(f, s.t);
        // World coordinates are stage pixels (origin top-left), so dots ride
        // exactly on the SVG path the browser drew.
        posAttr.setXYZ(idx, x, y, 0);
        idx++;
      }
    }
    // Hide unused slots.
    for (; idx < posAttr.count; idx++) posAttr.setXYZ(idx, -9999, -9999, 0);
    posAttr.needsUpdate = true;
    renderer.render(scene, camera);
  }
  function active(now) {
    // rAF timestamps and performance.now() share one time origin; mixing in
    // Date.now() made `now - ts` negative and the dot stream never idled.
    const t = now == null ? performance.now() : now;
    state.live = state.live.filter((ts) => t - ts < ACTIVITY_MS);
    return state.live.length > 0;
  }
  function loop(now) {
    state.raf = 0;
    if (!state.ok || state.reduced || !state.started || document.hidden) return;
    if (!active(now)) {
      // Nothing recent: keep the stage still and hide the dot stream until a
      // call actually arrives.
      if (points) points.visible = false;
      if (renderer) renderer.render(scene, camera);
      state.lastT = 0;
      return;
    }
    if (points) points.visible = true;
    const dt = Math.min(0.05, state.lastT ? (now - state.lastT) / 1000 : 0.016);
    state.lastT = now;
    step(dt);
    state.raf = requestAnimationFrame(loop);
  }
  function kick() {
    if (state.raf || !state.ok) return;
    if (state.reduced) {
      if (points) points.visible = false;
      if (renderer) renderer.render(scene, camera);
      return;
    }
    if (!state.started || document.hidden) return;
    if (!active(null)) {
      if (points) points.visible = false;
      if (renderer) renderer.render(scene, camera);
      return;
    }
    if (points) points.visible = true;
    state.lastT = 0;
    state.raf = requestAnimationFrame(loop);
  }
  function settleTimer() {
    clearTimeout(state.settle);
    state.settle = setTimeout(() => {
      kick();
    }, ACTIVITY_MS + 50);
  }
  function stopLoop() {
    if (state.raf) {
      cancelAnimationFrame(state.raf);
      state.raf = 0;
    }
  }
  function ensureThree() {
    if (!state.threePromise) {
      state.threePromise = import('../vendor/three.module.min.js')
        .then((mod) => {
          THREE = mod;
          const [stageId, canvasId] = state.pendingStage || ['router-stage', 'gateway-scene'];
          state.canvas = document.getElementById(canvasId);
          state.stage = document.getElementById(stageId);
          if (!state.canvas || !state.stage) return false;
          hookContext(state.canvas);
          renderer = new THREE.WebGLRenderer({
            canvas: state.canvas,
            alpha: true,
            antialias: true,
            powerPreference: 'low-power',
          });
          state.pendingStage = null;
          scene = new THREE.Scene();
          camera = new THREE.OrthographicCamera(0, 360, 0, 150, -100, 100);
          camera.position.z = 10;
          state.ok = true;
          rebuild();
          kick();
          return true;
        })
        .catch(() => {
          state.threePromise = null;
          return false;
        });
    }
    return state.threePromise;
  }
  function hookContext(canvas) {
    if (!canvas || canvas.dataset.gwListeners) return;
    canvas.dataset.gwListeners = '1';
    canvas.addEventListener('webglcontextlost', (e) => {
      if (state.canvas !== canvas) return;
      e.preventDefault();
      state.ok = false;
      stopLoop();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (state.canvas !== canvas) return;
      // Old renderer/context is dead: rebuild scene state on the next sync.
      renderer = null;
      points = null;
      posAttr = null;
      colAttr = null;
      state.ok = false;
      state.threePromise = null;
      state.pendingStage = [state.stage?.id || 'router-stage', state.canvas?.id || 'gateway-scene'];
      ensureThree().then(() => {
        if (state.started) {
          rebuild();
          kick();
        }
      });
    });
  }
  function attach(stageId, canvasId) {
    // Rebind to another stage/canvas (card vs fullscreen) when needed.
    if (!state.ok) return;
    const nextStage = document.getElementById(stageId);
    const nextCanvas = document.getElementById(canvasId);
    if (!nextStage || !nextCanvas) return;
    if (state.stage === nextStage && state.canvas === nextCanvas) return;
    state.stage = nextStage;
    state.canvas = nextCanvas;
    if (renderer) {
      state.ok = false;
      try {
        renderer.dispose();
      } catch (_) {}
    }
    hookContext(nextCanvas);
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: nextCanvas,
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
      });
      state.ok = true;
    } catch (_) {
      renderer = null;
      state.ok = false;
      state.threePromise = null;
    }
  }
  window.SelaGatewayScene = {
    /** Called after the router SVG has been (re)laid out. */
    sync(opts) {
      const stageId = opts && opts.fullscreen ? 'router-stage-full' : 'router-stage';
      const canvasId = opts && opts.fullscreen ? 'gateway-scene-full' : 'gateway-scene';
      state.started = document.querySelector('#view-metrics.is-active') !== null;
      if (!state.ok) {
        if (state.started) {
          state.pendingStage = [stageId, canvasId];
          ensureThree().then(() => {
            if (state.pendingStage) {
              attach(state.pendingStage[0], state.pendingStage[1]);
              rebuild();
              kick();
            }
          });
        }
        return;
      }
      attach(stageId, canvasId);
      if (state.started) {
        rebuild();
        kick();
      } else stopLoop();
    },
    /** A usage call just landed: wake the stream for ACTIVITY_MS. */
    pulse() {
      state.live.push(performance.now());
      if (state.live.length > 64) state.live.splice(0, state.live.length - 64);
      state.started = document.querySelector('#view-metrics.is-active') !== null;
      if (!state.ok) {
        if (state.started) {
          state.pendingStage = ['router-stage', 'gateway-scene'];
          ensureThree().then(() => {
            if (state.pendingStage) {
              attach(state.pendingStage[0], state.pendingStage[1]);
              rebuild();
              kick();
            }
          });
        }
        settleTimer();
        return;
      }
      kick();
      settleTimer();
    },
    isLive() {
      return active(null);
    },
    stop() {
      state.started = false;
      stopLoop();
      clearTimeout(state.settle);
    },
    setReduced(v) {
      state.reduced = Boolean(v);
      if (state.reduced) stopLoop();
      else kick();
    },
    refreshTheme() {
      if (state.ok) {
        rebuild();
        if (state.reduced) step(0);
      }
    },
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else kick();
  });
  document.addEventListener('sela:usage', () => {
    if (window.SelaGatewayScene) window.SelaGatewayScene.pulse();
  });
  if (window.ResizeObserver) {
    let pending = 0;
    const ro = new ResizeObserver(() => {
      if (!state.ok || !state.started) return;
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        rebuild();
        if (state.reduced) step(0);
      });
    });
    for (const id of ['router-stage', 'router-stage-full']) {
      const el = document.getElementById(id);
      if (el) ro.observe(el);
    }
  }
})();
