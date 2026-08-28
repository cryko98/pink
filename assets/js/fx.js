/* ============================================================================
   PINK COIN — fx.js
   The eye candy layer: a WebGL plasma behind the hero, a petal/ribbon particle
   field on top of it, and a confetti burst used by the copy buttons.
   No dependencies. Degrades to a static gradient when WebGL is unavailable.
   ========================================================================== */

(function () {
  'use strict';

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PINK = (window.PINK = window.PINK || {});

  /* ======================================================= WebGL plasma == */

  const VERT = `
    attribute vec2 p;
    void main() { gl_Position = vec4(p, 0.0, 1.0); }
  `;

  /* Domain-warped fbm. Cheap, and it reads as liquid pink smoke. */
  const FRAG = `
    precision highp float;
    uniform vec2  u_res;
    uniform float u_time;
    uniform vec2  u_mouse;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p *= 2.02;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / u_res.xy;
      vec2 st = uv;
      st.x *= u_res.x / u_res.y;

      float t = u_time * 0.045;
      vec2 m = (u_mouse - 0.5) * 0.45;

      // domain warp
      vec2 q = vec2(fbm(st + vec2(0.0, t)), fbm(st + vec2(5.2, 1.3) - t));
      vec2 r = vec2(fbm(st + 3.4 * q + vec2(1.7, 9.2) + 0.15 * t + m),
                    fbm(st + 3.4 * q + vec2(8.3, 2.8) + 0.12 * t - m));
      float f = fbm(st + 3.0 * r);

      // The hero already paints a pink gradient underneath. This layer only
      // adds light: blush filaments, soft magenta pockets, a pointer glow.
      vec3 light = vec3(1.000, 0.860, 0.960);
      vec3 deep  = vec3(0.560, 0.000, 0.340);

      float veins  = pow(clamp(length(r) * 1.08, 0.0, 1.0), 2.6);
      float pocket = pow(clamp(1.0 - f * 1.45, 0.0, 1.0), 2.2);

      vec3 col = mix(deep, light, veins);
      float a = clamp(veins * 0.72 + pocket * 0.26, 0.0, 0.86);

      // pointer glow
      vec2 mp = u_mouse;
      mp.x *= u_res.x / u_res.y;
      float d = distance(st, mp);
      float glow = 0.30 * exp(-d * 4.4);
      col = mix(col, vec3(1.0), glow);
      a = clamp(a + glow, 0.0, 0.92);

      // fade out at the edges so it blends into the gradient
      a *= smoothstep(1.25, 0.30, distance(uv, vec2(0.5)));
      a += (hash(gl_FragCoord.xy + u_time) - 0.5) * 0.02;

      // premultiplied: the canvas composites over the CSS gradient
      gl_FragColor = vec4(col * a, a);
    }
  `;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[pink/fx] shader:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function initPlasma(canvas) {
    if (!canvas) return false;

    const fallback = () => {
      /* the hero gradient already carries the look; just add a soft bloom */
      canvas.style.background =
        'radial-gradient(760px circle at 26% 22%, rgba(255,214,240,0.55) 0%, rgba(255,120,200,0.22) 38%, transparent 70%)';
      return false;
    };

    if (REDUCED) return fallback();

    const gl =
      canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' }) ||
      canvas.getContext('experimental-webgl');
    if (!gl) return fallback();

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return fallback();

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return fallback();
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');

    /* Half-resolution render: the shader is heavy and the result is a blur
       anyway, so nobody can tell — and laptops keep their fans quiet. */
    const SCALE = 0.55;
    let mx = 0.5;
    let my = 0.5;
    let tx = 0.5;
    let ty = 0.5;

    function resize() {
      const w = Math.max(1, Math.floor(canvas.clientWidth * SCALE));
      const h = Math.max(1, Math.floor(canvas.clientHeight * SCALE));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    }

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener(
      'pointermove',
      (e) => {
        tx = e.clientX / window.innerWidth;
        ty = 1 - e.clientY / window.innerHeight;
      },
      { passive: true }
    );

    let running = true;
    const hero = canvas.closest('section');
    if (hero && 'IntersectionObserver' in window) {
      new IntersectionObserver(
        (entries) => { running = entries[0].isIntersecting; if (running) requestAnimationFrame(frame); },
        { threshold: 0 }
      ).observe(hero);
    }

    const start = performance.now();
    function frame(now) {
      if (!running) return;
      resize();
      mx += (tx - mx) * 0.05;
      my += (ty - my) * 0.05;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform2f(uMouse, mx, my);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return true;
  }

  /* ====================================================== petal field == */

  function initPetals(canvas) {
    if (!canvas || REDUCED) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    let petals = [];
    let running = true;

    function makePetal(seeded) {
      return {
        x: Math.random() * w,
        y: seeded ? Math.random() * h : -30,
        r: 5 + Math.random() * 13,
        vy: 16 + Math.random() * 42,
        vx: -14 + Math.random() * 28,
        rot: Math.random() * Math.PI * 2,
        vr: (-0.6 + Math.random() * 1.2),
        a: 0.2 + Math.random() * 0.55,
        kind: Math.random() < 0.28 ? 'ribbon' : 'petal',
        /* white and blush read as falling petals over the pink gradient */
        hue: Math.random() < 0.45 ? '255,255,255' : '255,209,239',
      };
    }

    function resize() {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(Math.min(70, Math.max(22, w / 22)));
      petals = Array.from({ length: target }, () => makePetal(true));
    }

    function drawPetal(p) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.a;

      if (p.kind === 'ribbon') {
        /* the awareness ribbon: one stroke, two tails crossing under a loop */
        const s = p.r / 58;
        ctx.scale(s, s);
        ctx.strokeStyle = 'rgba(' + p.hue + ',1)';
        ctx.lineWidth = Math.max(4, 58 * 0.2);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-20, 58);
        ctx.bezierCurveTo(-14, 40, -6, 22, 0, 6);
        ctx.bezierCurveTo(26, -8, 26, -50, 0, -60);
        ctx.bezierCurveTo(-26, -50, -26, -8, 0, 6);
        ctx.bezierCurveTo(6, 22, 14, 40, 20, 58);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(' + p.hue + ',1)';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 0.55, p.r, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    let last = performance.now();
    function frame(now) {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < petals.length; i++) {
        const p = petals[i];
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin((now / 1000 + i) * 0.9) * 12) * dt;
        p.rot += p.vr * dt;
        if (p.y - p.r > h) petals[i] = makePetal(false);
        drawPetal(p);
      }
      requestAnimationFrame(frame);
    }

    window.addEventListener('resize', resize, { passive: true });
    resize();

    const hero = canvas.closest('section');
    if (hero && 'IntersectionObserver' in window) {
      new IntersectionObserver(
        (entries) => {
          running = entries[0].isIntersecting;
          if (running) { last = performance.now(); requestAnimationFrame(frame); }
        },
        { threshold: 0 }
      ).observe(hero);
    }
    requestAnimationFrame(frame);
  }

  /* ========================================================= confetti == */

  let confettiCanvas = null;
  let confettiCtx = null;
  let confetti = [];
  let confettiRaf = 0;

  function ensureConfettiCanvas() {
    if (confettiCanvas) return;
    confettiCanvas = document.createElement('canvas');
    Object.assign(confettiCanvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '9400',
    });
    document.body.appendChild(confettiCanvas);
    confettiCtx = confettiCanvas.getContext('2d');
  }

  function burst(x, y, count) {
    if (REDUCED) return;
    ensureConfettiCanvas();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    confettiCanvas.width = Math.floor(window.innerWidth * dpr);
    confettiCanvas.height = Math.floor(window.innerHeight * dpr);
    confettiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ['#FE019A', '#FF3DAF', '#FFC5F6', '#C4007A', '#FFFFFF'];
    for (let i = 0; i < (count || 46); i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 130 + Math.random() * 380;
      confetti.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 130,
        w: 5 + Math.random() * 8,
        h: 3 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vr: -7 + Math.random() * 14,
        life: 1,
        color: colors[(Math.random() * colors.length) | 0],
      });
    }
    if (!confettiRaf) {
      lastConfetti = performance.now();
      confettiRaf = requestAnimationFrame(confettiFrame);
    }
  }

  let lastConfetti = 0;
  function confettiFrame(now) {
    const dt = Math.min(0.05, (now - lastConfetti) / 1000);
    lastConfetti = now;
    confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    confetti = confetti.filter((c) => c.life > 0);
    for (const c of confetti) {
      c.vy += 900 * dt;
      c.vx *= 0.99;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vr * dt;
      c.life -= dt * 0.62;

      confettiCtx.save();
      confettiCtx.translate(c.x, c.y);
      confettiCtx.rotate(c.rot);
      confettiCtx.globalAlpha = Math.max(0, c.life);
      confettiCtx.fillStyle = c.color;
      confettiCtx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      confettiCtx.restore();
    }

    if (confetti.length) {
      confettiRaf = requestAnimationFrame(confettiFrame);
    } else {
      confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      confettiRaf = 0;
    }
  }

  /* ============================================================= boot == */

  PINK.burst = burst;
  PINK.reduced = REDUCED;

  function boot() {
    initPlasma(document.getElementById('gl'));
    initPetals(document.getElementById('petals'));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
