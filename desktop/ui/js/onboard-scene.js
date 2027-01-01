/* Sela — onboarding ambient scene (three.js r188, vendored locally).
   A quiet "signal field": three dot-matrix spheres for the three roles Sela
   bridges (STT, AI translation, local gateway) with thin orbit rings.
   No WebGL (or reduced motion) leaves the view clean / renders one frame. */
(function () {
  'use strict';
  const canvas = document.getElementById('onboard-scene');
  if (!canvas) return;

  const state = { reduced: false, started: false, raf: 0, visible: true, ok: false };
  let THREE = null,
    renderer = null,
    scene = null,
    camera = null,
    group = null;
  const dots = [],
    rings = [];
  const bubbles = []; // extra spheres born from onboarding form transitions
  const BUBBLE_LIMIT = 6;
  let lastT = 0,
    threePromise = null;
  const current = []; // animated {x,y} per sphere
  let targets = [];

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function colorOf(name, fallback) {
    return new THREE.Color(cssVar(name, fallback));
  }
  function isLight() {
    return document.documentElement.dataset.theme === 'light';
  }
  // Three well-separated spheres: small top-left, medium top-right, biggest
  // bottom-right. Fractions are of the visible box (x in -halfW..halfW,
  // y in -halfH..halfH) so all three stay on screen with the sidebar open
  // (narrow stage) or closed (wide stage); they glide between the two.
  function aspectTargets() {
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
    const halfW = halfH * (camera.aspect || 1);
    const W = halfW * 2;
    const k = Math.max(0.6, Math.min(1, W / 14.5));
    const rSmall = 0.72 * k,
      rMedium = 1.2 * k,
      rBig = 1.85 * k;
    // Spread evenly with clear gaps; sphere centres kept a full radius inside
    // the frame so each sphere is visible in both sidebar states.
    return [
      { x: -halfW * 0.8, y: halfH * 0.7, r: rSmall },
      { x: halfW * 0.58, y: halfH * 0.68, r: rMedium },
      { x: halfW * 0.52, y: -halfH * 0.5, r: rBig },
    ];
  }
  function makeFrame(immediate) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || canvas.clientWidth || 800);
    const h = Math.max(1, rect.height || canvas.clientHeight || 600);
    if (camera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      // Point sizes are in shader units scaled by uDpr: refresh it on every
      // pixel-ratio change (monitor switch / browser zoom).
      const dpr = renderer.getPixelRatio();
      for (const d of dots) {
        if (d.material?.uniforms?.uDpr) d.material.uniforms.uDpr.value = dpr;
      }
    }
    if (!group || !dots.length) return;
    const next = aspectTargets();
    // Bubbles keep their random spots, clamped inside the new frame bounds.
    // Radius is derived from the unscaled base radius each time: multiplying a
    // previously scaled r by k again would shrink bubbles on every resize.
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
    const halfW = halfH * (camera.aspect || 1);
    const k = Math.max(0.6, Math.min(1, (halfW * 2) / 14.5));
    const extra = targets.slice(3).map((t) => {
      const r = (t.rBase ?? t.r) * k;
      return {
        x: Math.max(-(halfW - r - 0.15), Math.min(halfW - r - 0.15, t.x)),
        y: Math.max(-(halfH - r - 0.15), Math.min(halfH - r - 0.15, t.y)),
        r,
        rBase: t.rBase ?? t.r,
      };
    });
    group.scale.setScalar(1);
    targets = next.concat(extra);
    if (immediate) {
      const prev = current.slice();
      current.length = 0;
      targets.forEach((t, i) => {
        const p = prev[i];
        current.push(p && i < 3 ? { x: p.x, y: p.y, r: t.r } : { x: t.x, y: t.y, r: t.r });
      });
      applyPositions();
    }
  }
  const BASE_R = [0.8, 1.4, 2.05];
  function applyPositions() {
    dots.forEach((d, i) => {
      const c = current[i];
      if (!c) return;
      d.position.set(c.x, c.y, d.position.z);
      d.scale.setScalar(c.r / (i < 3 ? BASE_R[i] : 1));
      if (rings[i]) {
        rings[i].position.set(c.x, c.y, rings[i].position.z);
        rings[i].scale.setScalar(c.r / (i < 3 ? BASE_R[i] : 1));
      }
    });
  }
  function bubbleTarget(hint) {
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
    const halfW = halfH * (camera.aspect || 1);
    const k = Math.max(0.6, Math.min(1, (halfW * 2) / 14.5));
    const rBase = 0.5 + Math.random() * 0.18;
    const r = rBase * k;
    const taken = [];
    for (let i = 0; i < dots.length; i++) {
      const c = current[i] || { x: dots[i].position.x, y: dots[i].position.y, r: 0.6 };
      taken.push({ x: c.x, y: c.y, r: (i < 3 ? BASE_R[i] : 0.5) * (c.r || 1) });
    }
    const marginX = Math.max(0.2, halfW - r - 0.2),
      marginY = Math.max(0.2, halfH - r - 0.2);
    let best = { x: 0, y: 0, r, rBase },
      bestScore = -Infinity;
    for (let n = 0; n < 48; n++) {
      const x = (Math.random() * 2 - 1) * marginX;
      const y = (Math.random() * 2 - 1) * marginY;
      let minGap = Infinity;
      for (const t of taken)
        minGap = Math.min(minGap, Math.hypot(x - t.x, y - t.y) - (t.r + r) * 0.9);
      // Prefer a spot near the old card (hint) but never overlapping a sphere.
      const hintScore = hint ? -Math.hypot(x - hint.x, y - hint.y) * 0.3 : 0;
      const score = Math.min(minGap, 2.4) + hintScore;
      if (minGap > 0.6) return { x, y, r, rBase };
      if (score > bestScore) {
        bestScore = score;
        best = { x, y, r, rBase };
      }
    }
    return best;
  }
  function addBubble(hint) {
    if (!state.ok || !THREE || bubbles.length >= BUBBLE_LIMIT) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(fib(260, 1), 3));
    const m = dotMaterial(new THREE.Color('#ffffff'), 1.9, 0.9);
    m.uniforms.uDpr.value = renderer.getPixelRatio();
    const pts = new THREE.Points(geo, m);
    pts.userData.speed = 0.2;
    pts.userData.axis = 'y';
    pts.rotation.x = 0.4;
    group.add(pts);
    dots.push(pts);
    bubbles.push(pts);
    const t = bubbleTarget(hint);
    // Start as a tiny point near the old card, then spring out to its random spot.
    const sx = hint ? hint.x : t.x,
      sy = hint ? hint.y : t.y - 1;
    // B7-03: under reduced motion the spring never runs, so start at the
    // final spot/size instead of a tiny point stuck at the birth position.
    if (state.reduced) current.push({ x: t.x, y: t.y, r: t.r });
    else current.push({ x: sx, y: sy, r: 0.25 });
    targets.push({ x: t.x, y: t.y, r: t.r, rBase: t.rBase });
    const ring = ringLoop(0.86, new THREE.Color('#ffffff'), 0.16, 64);
    ring.rotation.x = 1.1;
    group.add(ring);
    rings.push(ring);
    pts.position.set(sx, sy, -0.7);
    pts.scale.setScalar(0.04);
    ring.position.set(sx, sy, -0.7);
    ring.scale.setScalar(0.04);
    applyTheme();
    kick();
  }
  function popBubble() {
    if (!state.ok || bubbles.length === 0) return;
    const idx = dots.length - 1;
    const pts = dots.pop();
    const ring = rings.pop();
    bubbles.pop();
    current.pop();
    targets.pop();
    if (pts) {
      group.remove(pts);
      if (pts.geometry) pts.geometry.dispose();
      if (pts.material) pts.material.dispose();
    }
    if (ring) {
      group.remove(ring);
      if (ring.geometry) ring.geometry.dispose();
      if (ring.material) ring.material.dispose();
    }
    void idx;
    applyTheme();
    kick();
  }
  function springToTargets(dt) {
    if (!targets.length || current.length !== targets.length) return false;
    let moving = false;
    const k = 1 - Math.exp(-dt * 6.5); // frame-rate independent ease toward target
    for (let i = 0; i < targets.length; i++) {
      const c = current[i],
        t = targets[i];
      const dx = t.x - c.x,
        dy = t.y - c.y;
      if (Math.abs(dx) > 0.004 || Math.abs(dy) > 0.004 || Math.abs(t.r - c.r) > 0.004)
        moving = true;
      c.x += dx * k;
      c.y += dy * k;
      c.r += (t.r - c.r) * k;
    }
    if (moving) applyPositions();
    return moving;
  }
  function fib(n, r) {
    const pts = new Float32Array(n * 3);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / Math.max(1, n - 1)) * 2;
      const rad = Math.sqrt(1 - y * y);
      const t = i * golden;
      pts[i * 3] = Math.cos(t) * rad * r;
      pts[i * 3 + 1] = y * r;
      pts[i * 3 + 2] = Math.sin(t) * rad * r;
    }
    return pts;
  }
  function dotMaterial(color, size, alpha) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: color },
        uSize: { value: size },
        uAlpha: { value: alpha },
        uDpr: { value: 1 },
      },
      vertexShader:
        'uniform float uSize; uniform float uDpr; varying float vFace; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vFace = dot(normalize(normalMatrix * position), normalize(-mv.xyz)); gl_PointSize = uSize * uDpr; gl_Position = projectionMatrix * mv; }',
      fragmentShader:
        'uniform vec3 uColor; uniform float uAlpha; varying float vFace; void main(){ if (length(gl_PointCoord - 0.5) > 0.5) discard; gl_FragColor = vec4(uColor, uAlpha * smoothstep(-0.05, 0.45, vFace)); }',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }
  function ringLoop(radius, color, alpha, segments) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: alpha,
      depthWrite: false,
    });
    return new THREE.Line(geo, mat);
  }
  function applyTheme() {
    if (!group) return;
    const k = isLight() ? 0.5 : 1;
    const accent = colorOf('--accent', '#ff8a5c');
    const success = colorOf('--success', '#4cc38a');
    const ink = colorOf('--ink-2', '#a8a8ae');
    const palette = [success, ink, accent];
    dots.forEach((d, i) => {
      d.material.uniforms.uColor.value.copy(i < 3 ? palette[i] : i % 2 === 0 ? accent : ink);
      d.material.uniforms.uAlpha.value =
        (i === 0 ? 0.5 : i === 1 ? 0.55 : i === 2 ? 0.6 : 0.55) * k;
    });
    rings.forEach((r, i) => {
      r.material.color.copy(i === 1 ? accent : ink);
      r.material.opacity = (i === 1 ? 0.22 : 0.12) * k;
    });
  }
  function clearScene() {
    for (const obj of [...dots, ...rings]) {
      if (obj.parent) obj.parent.remove(obj);
      if (typeof obj.geometry?.dispose === 'function') obj.geometry.dispose();
      if (typeof obj.material?.dispose === 'function') obj.material.dispose();
    }
    dots.length = 0;
    rings.length = 0;
  }
  function build() {
    // A rebuild after context loss must not stack new dots/rings on the old ones.
    clearScene();
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0, 12);
    group = new THREE.Group();
    scene.add(group);
    const specs = [
      { r: 0.8, n: 300, x: 0, y: 0, speed: 0.13 },
      { r: 1.4, n: 560, x: 0, y: 0, speed: 0.1 },
      { r: 2.05, n: 900, x: 0, y: 0, speed: 0.07 },
    ];
    specs.forEach((sp, idx) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(fib(sp.n, sp.r), 3));
      const m = dotMaterial(new THREE.Color('#ffffff'), 2.0 + (2 - idx) * 0.3, 0.85);
      m.uniforms.uDpr.value = renderer.getPixelRatio();
      const pts = new THREE.Points(geo, m);
      pts.position.set(sp.x, sp.y, idx === 0 ? -0.8 : idx === 1 ? -0.5 : -0.9);
      pts.rotation.x = 0.32 + idx * 0.22;
      pts.userData.speed = sp.speed;
      pts.userData.axis = idx % 2 === 0 ? 'y' : 'x';
      group.add(pts);
      dots.push(pts);
      const ring = ringLoop(sp.r * 1.16, new THREE.Color('#ffffff'), 0.2, 96);
      ring.position.copy(pts.position);
      ring.rotation.x = 1.18 + idx * 0.25;
      ring.rotation.y = idx * 0.5;
      ring.userData.speed = sp.speed * 0.6;
      group.add(ring);
      rings.push(ring);
    });
    applyTheme();
    targets = aspectTargets();
    makeFrame(true);
  }
  function renderFrame(dt) {
    if (!renderer) return;
    dots.forEach((d) => {
      d.rotation[d.userData.axis] += d.userData.speed * dt;
    });
    rings.forEach((r) => {
      r.rotation.z += r.userData.speed * dt;
    });
    group.rotation.z = Math.sin(performance.now() / 9000) * 0.05;
    springToTargets(dt);
    renderer.render(scene, camera);
  }
  function loop(now) {
    state.raf = 0;
    if (!state.ok || state.reduced || !state.visible || document.hidden || !state.started) return;
    const dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    renderFrame(dt);
    state.raf = requestAnimationFrame(loop);
  }
  function kick() {
    if (state.raf || !state.ok) return;
    if (state.reduced) {
      lastT = 0;
      renderFrame(0);
      return;
    }
    if (!state.visible || document.hidden || !state.started) return;
    lastT = 0;
    state.raf = requestAnimationFrame(loop);
  }
  function stopLoop() {
    if (state.raf) {
      cancelAnimationFrame(state.raf);
      state.raf = 0;
    }
  }
  function ensureThree() {
    if (THREE) {
      // Already imported (e.g. stop() happened before the first import finished):
      // build the scene on the next start instead of staying dead forever.
      if (!state.ok && state.started) {
        try {
          build();
          state.ok = true;
          kick();
        } catch (_) {
          state.ok = false;
        }
      }
      return Promise.resolve(state.ok);
    }
    if (!threePromise) {
      threePromise = import('../vendor/three.module.min.js')
        .then((mod) => {
          THREE = mod;
          if (state.started && !state.ok) {
            try {
              build();
              state.ok = true;
              kick();
            } catch (_) {
              state.ok = false;
            }
          }
          return state.ok;
        })
        .catch(() => {
          threePromise = null;
          return false;
        });
    }
    return threePromise;
  }
  const onChange = () => window.dispatchEvent(new Event('sela:scene-change'));
  window.SelaOnboardScene = {
    start() {
      state.started = true;
      if (!state.ok) ensureThree().then(onChange);
      else kick();
    },
    stop() {
      state.started = false;
      stopLoop();
    },
    setReduced(v) {
      state.reduced = Boolean(v);
      if (state.reduced) {
        stopLoop();
        if (state.ok) makeFrame(true);
      } else kick();
    },
    refreshTheme() {
      applyTheme();
      if (state.ok && state.reduced) renderFrame(0);
    },
    addBubble(hint) {
      addBubble(hint);
    },
    popBubble() {
      popBubble();
    },
    get active() {
      return Boolean(state.raf);
    },
  };
  // Pause when hidden / off-screen; resize-aware.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else kick();
  });
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => {
      if (state.ok) {
        makeFrame(state.reduced);
        kick();
        if (state.reduced) renderFrame(0);
      }
    });
    ro.observe(canvas);
  }
  if (window.IntersectionObserver) {
    const io = new IntersectionObserver((entries) => {
      state.visible = entries.some((e) => e.isIntersecting);
      if (state.visible) kick();
      else stopLoop();
    });
    io.observe(canvas);
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.ok = false;
    stopLoop();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    // Old renderer/context is dead: drop it and rebuild on the next start.
    clearScene();
    renderer = null;
    state.ok = false;
    threePromise = null;
    if (state.started) ensureThree().then(onChange);
  });
  window.addEventListener('sela:bubble', (e) => {
    const d = e && e.detail;
    if (!state.ok) return;
    if (d && Number.isFinite(d.x) && Number.isFinite(d.y)) {
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
      const halfW = halfH * (camera.aspect || 1);
      addBubble({ x: (d.x * 2 - 1) * halfW, y: -(d.y * 2 - 1) * halfH });
    } else {
      addBubble();
    }
  });
  const frame = document.getElementById('app-frame');
  if (frame && window.MutationObserver) {
    new MutationObserver(() => {
      if (state.ok) {
        makeFrame(state.reduced);
        kick();
        if (state.reduced) renderFrame(0);
      }
    }).observe(frame, { attributes: true, attributeFilter: ['data-sidebar'] });
  }
})();
