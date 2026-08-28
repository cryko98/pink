/* ============================================================================
   PINK COIN — coin.js
   The hero coin, built as a real 3D object out of DOM nodes: two faces plus a
   rim made of ~100 tangent slats arranged around the Z axis. Drag it to spin,
   let go and it keeps going. No WebGL, no libraries.
   ========================================================================== */

(function () {
  'use strict';

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scene = document.getElementById('coinScene');
  const coin = document.getElementById('coin3d');
  const rim = document.getElementById('coinRim');
  if (!scene || !coin || !rim) return;

  const SLATS = 100;
  const THICKNESS_RATIO = 0.15;

  /* ------------------------------------------------------------- geometry */

  let size = 0;

  function build() {
    const next = scene.clientWidth;
    if (!next || next === size) return;
    size = next;

    const radius = size / 2;
    const thickness = Math.max(14, size * THICKNESS_RATIO);
    /* circumscribed polygon: a hair of overlap hides the seams */
    const chord = (2 * Math.PI * radius) / SLATS + 1.5;

    rim.textContent = '';
    const frag = document.createDocumentFragment();

    for (let i = 0; i < SLATS; i++) {
      const deg = (360 / SLATS) * i;
      const slat = document.createElement('i');
      slat.className = 'coin3d__slat';
      slat.style.width = chord.toFixed(2) + 'px';
      slat.style.height = thickness.toFixed(2) + 'px';
      slat.style.marginLeft = (-chord / 2).toFixed(2) + 'px';
      slat.style.marginTop = (-thickness / 2).toFixed(2) + 'px';
      slat.style.transform =
        'rotateZ(' + deg + 'deg) translateX(' + radius.toFixed(2) + 'px) rotateZ(90deg) rotateX(90deg)';

      /* bake a key light coming from the upper left of the coin */
      const rad = ((deg - 135) * Math.PI) / 180;
      const lit = 0.52 + 0.62 * Math.max(0, Math.cos(rad));
      slat.style.filter = 'brightness(' + lit.toFixed(3) + ')';

      /* alternating slats read as the knurled milling on the logo's edge */
      if (i % 2 === 0) slat.style.filter = 'brightness(' + (lit * 0.82).toFixed(3) + ')';

      frag.appendChild(slat);
    }

    rim.appendChild(frag);

    const half = (thickness / 2).toFixed(2) + 'px';
    const front = coin.querySelector('.coin3d__face--front');
    const back = coin.querySelector('.coin3d__face--back');
    if (front) front.style.transform = 'translateZ(' + half + ')';
    if (back) back.style.transform = 'rotateY(180deg) translateZ(' + half + ')';
  }

  /* -------------------------------------------------------------- motion */

  /* the pose the logo is rendered in — the coin always drifts back to it */
  const BASE_X = -6;
  const BASE_Y = -20;
  const SWAY_X = REDUCED ? 0 : 5;
  const SWAY_Y = REDUCED ? 0 : 15;

  let rotX = BASE_X;
  let rotY = BASE_Y;
  let velX = 0;
  let velY = 0;
  let sway = 0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let lastMove = 0;

  function onDown(e) {
    dragging = true;
    scene.setPointerCapture(e.pointerId);
    lastX = e.clientX;
    lastY = e.clientY;
    lastMove = performance.now();
    velX = 0;
    velY = 0;
    scene.classList.add('is-dragging');
  }

  function onMove(e) {
    if (!dragging) return;
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastMove) / 1000);
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;

    rotY += dx * 0.45;
    rotX = Math.max(-52, Math.min(52, rotX - dy * 0.35));

    velY = (dx * 0.45) / dt;
    velX = (-dy * 0.35) / dt;

    lastX = e.clientX;
    lastY = e.clientY;
    lastMove = now;
    e.preventDefault();
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    scene.classList.remove('is-dragging');
    /* cap the fling so a violent swipe does not turn into a blur */
    velY = Math.max(-900, Math.min(900, velY));
    velX = Math.max(-500, Math.min(500, velX));
  }

  scene.addEventListener('pointerdown', onDown);
  scene.addEventListener('pointermove', onMove);
  scene.addEventListener('pointerup', onUp);
  scene.addEventListener('pointercancel', onUp);
  scene.addEventListener('pointerleave', onUp);

  /* double click flips it to the ribbon side */
  scene.addEventListener('dblclick', () => {
    velY = 0;
    rotY = Math.round(rotY / 180) * 180 + 180;
  });

  /* keyboard, for anyone not using a pointer */
  scene.tabIndex = 0;
  scene.setAttribute('role', 'img');
  scene.setAttribute('aria-label', 'PINK COIN token, rotatable');
  scene.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { rotY -= 15; e.preventDefault(); }
    if (e.key === 'ArrowRight') { rotY += 15; e.preventDefault(); }
    if (e.key === 'ArrowUp') { rotX = Math.max(-52, rotX - 10); e.preventDefault(); }
    if (e.key === 'ArrowDown') { rotX = Math.min(52, rotX + 10); e.preventDefault(); }
  });

  /* --------------------------------------------------------------- loop */

  let visible = true;
  let last = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!dragging) {
      /* a fling spins freely, decays, and then the coin eases back into the
         logo pose with a slow sway so it never looks frozen */
      velY *= Math.exp(-dt * 1.1);
      velX *= Math.exp(-dt * 3.0);
      rotY += velY * dt;
      rotX += velX * dt;
      sway += dt;

      if (Math.abs(velY) < 45) {
        const goalY = BASE_Y + Math.sin(sway * 0.55) * SWAY_Y;
        /* settle to the nearest full turn so it does not unwind all the way */
        const turns = Math.round((rotY - goalY) / 360);
        rotY += (goalY + turns * 360 - rotY) * Math.min(1, dt * 1.1);
      }

      const goalX = BASE_X + Math.sin(sway * 0.4) * SWAY_X;
      rotX += (goalX - rotX) * Math.min(1, dt * 1.2);
    }

    coin.style.transform = 'rotateX(' + rotX.toFixed(2) + 'deg) rotateY(' + rotY.toFixed(2) + 'deg)';

    if (visible) requestAnimationFrame(frame);
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        const wasVisible = visible;
        visible = entries[0].isIntersecting;
        if (visible && !wasVisible) {
          last = performance.now();
          requestAnimationFrame(frame);
        }
      },
      { threshold: 0 }
    ).observe(scene);
  }

  let resizeTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(build, 160);
    },
    { passive: true }
  );

  build();
  /* fonts change the glyph metrics, so rebuild once they land */
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(build);
  requestAnimationFrame(frame);
})();
