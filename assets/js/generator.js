/* ============================================================================
   PINK COIN — generator.js
   The pinkifier. One button, no settings.

     drop a picture  ->  it starts immediately
     AI engine       ->  POST /api/pinkify, then poll it. The server talks to
                         fal.ai, so the API key never reaches the browser.
     fallback        ->  a duotone pipeline running on a canvas right here.
                         No network, no key. Used when the API is unavailable
                         and whenever an AI run fails, so the user always ends
                         up with a pink PFP.
   ========================================================================== */

(function () {
  'use strict';

  const PINK = (window.PINK = window.PINK || {});
  const $ = (sel) => document.querySelector(sel);

  const MAX_SIDE = 1024;
  const POLL_MS = 1500;
  const POLL_LIMIT = 90; /* ~2 minutes */
  const STRENGTH = 3.5;
  const STYLE = 'classic';

  const WORKING_MESSAGES = [
    'warming the pink…',
    'mixing #FE019A…',
    'draining the greens…',
    'convincing the pixels…',
    'tying the ribbon…',
    'still pinking…',
    'almost trench-ready…',
  ];

  const state = {
    sourceDataUrl: null,
    resultUrl: null,
    configured: false,
    busy: false,
    history: [],
  };

  /* ----------------------------------------------------------- elements */

  const el = {};
  function cacheEls() {
    el.drop = $('#drop');
    el.file = $('#fileInput');
    el.preview = $('#preview');
    el.clear = $('#dropClear');
    el.browse = $('#browseBtn');
    el.go = $('#goBtn');
    el.error = $('#genError');
    el.badge = $('#genBadge');
    el.badgeText = $('#genBadgeText');
    el.stage = $('#stage');
    el.stageEmpty = $('#stageEmpty');
    el.compare = $('#compare');
    el.before = $('#beforeImg');
    el.after = $('#afterImg');
    el.handle = $('#compareHandle');
    el.working = $('#working');
    el.workingMsg = $('#workingMsg');
    el.download = $('#downloadBtn');
    el.tweet = $('#tweetBtn');
    el.gallery = $('#gallery');
  }

  /* -------------------------------------------------------------- utils */

  function showError(message) {
    if (!el.error) return;
    if (!message) {
      el.error.classList.remove('is-on');
      el.error.textContent = '';
      return;
    }
    el.error.textContent = message;
    el.error.classList.add('is-on');
  }

  function setBusy(on) {
    state.busy = on;
    el.working.classList.toggle('is-on', on);
    el.go.disabled = on || !state.sourceDataUrl;
    const label = el.go.querySelector('span');
    if (label) label.textContent = on ? 'Pinkifying…' : state.resultUrl ? 'Pinkify again' : 'Pinkify';
  }

  let msgTimer = 0;
  function cycleMessages(on) {
    clearInterval(msgTimer);
    if (!on) return;
    let i = 0;
    el.workingMsg.textContent = WORKING_MESSAGES[0];
    msgTimer = setInterval(() => {
      i = (i + 1) % WORKING_MESSAGES.length;
      el.workingMsg.textContent = WORKING_MESSAGES[i];
    }, 2400);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('The image could not be decoded.'));
      img.src = src;
    });
  }

  /* Shrink to MAX_SIDE and normalise to a JPEG data URI. Keeps the upload
     small enough for the serverless body limit without visible quality loss. */
  async function fileToDataUrl(file) {
    const raw = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.readAsDataURL(file);
    });

    const img = await loadImage(raw);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  /* ==================================================== local pinkifier == */

  /* Five-stop pink ramp, sampled by luminance. Dark ends deep magenta, light
     ends blush, mid lands on the brand swatch. */
  const RAMP = [
    [92, 0, 56],
    [176, 0, 108],
    [240, 12, 152],
    [255, 108, 205],
    [255, 232, 248],
  ];

  function sampleRamp(t) {
    const clamped = Math.min(0.9999, Math.max(0, t));
    const span = RAMP.length - 1;
    const pos = clamped * span;
    const i = Math.floor(pos);
    const f = pos - i;
    const a = RAMP[i];
    const b = RAMP[Math.min(span, i + 1)];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }

  function localPinkify(img) {
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    const frame = ctx.getImageData(0, 0, w, h);
    const px = frame.data;

    for (let i = 0; i < px.length; i += 4) {
      let l = (px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722) / 255;
      /* gentle S-curve so faces keep their modelling instead of flattening */
      l = Math.min(1, Math.max(0, (l - 0.5) * 1.18 + 0.5));

      const c = sampleRamp(l);
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
    }

    ctx.putImageData(frame, 0, 0);

    /* a soft pink bloom from the upper left, the same light the logo has */
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(w * 0.3, h * 0.24, 0, w * 0.4, h * 0.4, Math.max(w, h) * 0.9);
    glow.addColorStop(0, 'rgba(255,175,225,0.34)');
    glow.addColorStop(1, 'rgba(255,175,225,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    /* and a gentle warm falloff at the edges so it reads as one object */
    ctx.globalCompositeOperation = 'multiply';
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.38, w / 2, h / 2, Math.max(w, h) * 0.82);
    vig.addColorStop(0, 'rgba(255,255,255,1)');
    vig.addColorStop(1, 'rgba(255,132,205,1)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';

    return canvas.toDataURL('image/png');
  }

  /* ========================================================== AI engine == */

  async function callApi(dataUrl) {
    const submit = await fetch('/api/pinkify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: dataUrl, style: STYLE, strength: STRENGTH }),
    });

    let body = null;
    try { body = await submit.json(); } catch { /* non-JSON error page */ }

    if (!submit.ok) {
      throw new Error((body && body.error) || 'The renderer returned ' + submit.status + '.');
    }
    if (!body || !body.requestId) throw new Error('The renderer did not start a job.');

    const params = new URLSearchParams({ id: body.requestId, model: body.model });

    for (let i = 0; i < POLL_LIMIT; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const poll = await fetch('/api/pinkify?' + params.toString());
      let status = null;
      try { status = await poll.json(); } catch { /* keep polling */ }

      if (!poll.ok) throw new Error((status && status.error) || 'Lost track of the job.');
      if (status && status.status === 'COMPLETED') return status.image.url;
    }

    throw new Error('That took too long.');
  }

  /* =========================================================== rendering */

  /* The server already checks this, but the value ends up in an <img> src and
     a window.open, so it is checked again here rather than trusted twice. */
  function isSafeResult(value) {
    if (typeof value !== 'string') return false;
    if (value.startsWith('data:image/')) return true;
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' && /(^|\.)fal\.(media|run|ai)$/.test(url.hostname);
    } catch {
      return false;
    }
  }

  function showResult(url) {
    if (!isSafeResult(url)) throw new Error('The renderer returned an unexpected image location.');
    el.before.src = state.sourceDataUrl;
    el.after.src = url;
    state.resultUrl = url;

    el.stageEmpty.style.display = 'none';
    el.compare.classList.add('is-on');
    setSplit(50);

    el.download.disabled = false;
    el.tweet.href =
      'https://x.com/intent/tweet?text=' +
      encodeURIComponent('just pinkified my pfp for $PINK — 100% of creator fees go to breast cancer research') +
      '&url=' +
      encodeURIComponent(location.origin && location.origin !== 'null' ? location.origin : 'https://pinkcoin.fun');

    pushHistory(url);
  }

  function pushHistory(url) {
    state.history.unshift(url);
    state.history = state.history.slice(0, 8);
    el.gallery.innerHTML = '';
    state.history.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = 'Show this one';
      const img = document.createElement('img');
      img.src = item;
      img.alt = 'Earlier result';
      btn.appendChild(img);
      btn.addEventListener('click', () => {
        el.after.src = item;
        state.resultUrl = item;
        el.download.disabled = false;
      });
      el.gallery.appendChild(btn);
    });
  }

  async function renderLocally() {
    /* let the spinner paint before the main thread stalls on the pixel loop */
    await new Promise((r) => setTimeout(r, 60));
    const img = await loadImage(state.sourceDataUrl);
    return localPinkify(img);
  }

  async function generate() {
    if (state.busy || !state.sourceDataUrl) return;
    showError('');
    setBusy(true);
    cycleMessages(true);

    try {
      let url = null;

      if (state.configured) {
        try {
          url = await callApi(state.sourceDataUrl);
        } catch (err) {
          /* never leave the user empty-handed — fall back and say why */
          url = await renderLocally();
          showError((err.message || 'The AI engine failed.') + ' Rendered in the browser instead.');
        }
      } else {
        url = await renderLocally();
      }

      showResult(url);

      const r = el.stage.getBoundingClientRect();
      if (PINK.burst) PINK.burst(r.left + r.width / 2, r.top + r.height / 3, 60);
      if (PINK.toast) PINK.toast('Pinkified.');
    } catch (err) {
      showError(err.message || 'Something went wrong with that picture.');
    } finally {
      setBusy(false);
      cycleMessages(false);
    }
  }

  /* ========================================================== download == */

  async function download() {
    if (!state.resultUrl) return;
    try {
      const res = await fetch(state.resultUrl, { mode: 'cors' });
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'pinkcoin-pfp.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 4000);
    } catch {
      /* cross-origin fetch blocked — hand the file over the only other way */
      window.open(state.resultUrl, '_blank', 'noopener');
      if (PINK.toast) PINK.toast('Opened in a new tab — save it from there.');
    }
  }

  /* ==================================================== compare slider == */

  function setSplit(pct) {
    const clamped = Math.min(100, Math.max(0, pct));
    el.compare.style.setProperty('--split', clamped + '%');
    el.handle.style.left = clamped + '%';
    el.handle.setAttribute('aria-valuenow', String(Math.round(clamped)));
  }

  function initCompare() {
    let dragging = false;

    function fromEvent(e) {
      const r = el.compare.getBoundingClientRect();
      setSplit(((e.clientX - r.left) / r.width) * 100);
    }

    el.compare.addEventListener('pointerdown', (e) => {
      dragging = true;
      el.compare.setPointerCapture(e.pointerId);
      fromEvent(e);
    });
    el.compare.addEventListener('pointermove', (e) => { if (dragging) fromEvent(e); });
    el.compare.addEventListener('pointerup', () => { dragging = false; });
    el.compare.addEventListener('pointercancel', () => { dragging = false; });

    el.handle.addEventListener('keydown', (e) => {
      const now = parseFloat(el.handle.getAttribute('aria-valuenow') || '50');
      if (e.key === 'ArrowLeft') { setSplit(now - 4); e.preventDefault(); }
      if (e.key === 'ArrowRight') { setSplit(now + 4); e.preventDefault(); }
    });
  }

  /* =============================================================== input */

  async function acceptFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      showError('That is not an image. PNG, JPG or WebP please.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      showError('That file is over 20 MB. Try a smaller one.');
      return;
    }

    showError('');
    try {
      state.sourceDataUrl = await fileToDataUrl(file);
      el.preview.src = state.sourceDataUrl;
      el.preview.hidden = false;
      el.drop.classList.add('has-image');
      el.go.disabled = false;
      el.before.src = state.sourceDataUrl;
      generate(); /* one button, and it does not even wait to be pressed */
    } catch (err) {
      showError(err.message || 'Could not read that image.');
    }
  }

  function clearFile() {
    state.sourceDataUrl = null;
    state.resultUrl = null;
    el.preview.removeAttribute('src');
    el.preview.hidden = true;
    el.drop.classList.remove('has-image');
    el.file.value = '';
    el.go.disabled = true;
    el.download.disabled = true;
    el.compare.classList.remove('is-on');
    el.stageEmpty.style.display = '';
    const label = el.go.querySelector('span');
    if (label) label.textContent = 'Pinkify';
    showError('');
  }

  function initInput() {
    el.file.addEventListener('change', (e) => acceptFile(e.target.files && e.target.files[0]));

    /* an explicit button, for anyone who does not realise the panel is clickable */
    if (el.browse) el.browse.addEventListener('click', () => el.file.click());

    el.clear.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      clearFile();
    });

    ['dragenter', 'dragover'].forEach((type) =>
      el.drop.addEventListener(type, (e) => {
        e.preventDefault();
        el.drop.classList.add('is-drag');
      })
    );
    ['dragleave', 'drop'].forEach((type) =>
      el.drop.addEventListener(type, (e) => {
        e.preventDefault();
        el.drop.classList.remove('is-drag');
      })
    );
    el.drop.addEventListener('drop', (e) => {
      acceptFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
    });

    document.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.indexOf('image') === 0) {
          acceptFile(item.getAsFile());
          if (PINK.toast) PINK.toast('Pasted.');
          break;
        }
      }
    });
  }

  /* =============================================================== probe */

  function setBadge(kind, text) {
    el.badge.classList.remove('is-live', 'is-local');
    el.badge.classList.add(kind === 'live' ? 'is-live' : 'is-local');
    el.badgeText.textContent = text;
  }

  async function probe() {
    try {
      const res = await fetch('/api/pinkify?ping=1', { cache: 'no-store' });
      if (!res.ok) throw new Error('no api');
      const info = await res.json();
      state.configured = Boolean(info.configured);
      setBadge(
        state.configured ? 'live' : 'local',
        state.configured ? 'AI engine live' : 'instant engine'
      );
    } catch {
      state.configured = false;
      setBadge('local', 'instant engine');
    }
  }

  /* =============================================================== boot */

  function boot() {
    cacheEls();
    if (!el.drop) return;

    initInput();
    initCompare();
    el.go.addEventListener('click', generate);
    el.download.addEventListener('click', download);
    probe();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
