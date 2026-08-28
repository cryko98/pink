/* ============================================================================
   PINK COIN — app.js
   Chrome for the page: loader, cursor, nav, scroll reveals, counters,
   magnetic buttons, card tilt, copy-to-clipboard, chart fallback.
   ========================================================================== */

(function () {
  'use strict';

  const PINK = (window.PINK = window.PINK || {});
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* ============================================================= toast == */

  let toastTimer = 0;
  function toast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-up');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-up'), 2600);
  }
  PINK.toast = toast;

  /* ============================================================ loader == */

  function runLoader() {
    const loader = $('#loader');
    const count = $('#loaderCount');
    if (!loader) return;

    let pct = 0;
    const tick = setInterval(() => {
      pct = Math.min(100, pct + 3 + Math.random() * 11);
      if (count) count.textContent = Math.floor(pct) + '%';
      if (pct >= 100) clearInterval(tick);
    }, 70);

    const finish = () => {
      clearInterval(tick);
      if (count) count.textContent = '100%';
      setTimeout(() => {
        loader.classList.add('is-done');
        document.body.classList.remove('is-locked');
        setTimeout(() => loader.remove(), 800);
      }, 260);
    };

    document.body.classList.add('is-locked');
    if (document.readyState === 'complete') setTimeout(finish, 600);
    else window.addEventListener('load', () => setTimeout(finish, 500));
    /* never trap the page behind a stuck asset */
    setTimeout(finish, 4200);
  }

  /* ============================================================ cursor == */

  function initCursor() {
    const ribbon = $('#cursor');
    if (!ribbon) return;

    /* the ribbon stands in for the arrow, so it cannot lag far behind it —
       but a touch of easing keeps it from feeling mechanical */
    if (REDUCED || window.matchMedia('(pointer: coarse)').matches) {
      ribbon.remove();
      return;
    }

    document.body.classList.add('has-ribbon-cursor');

    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    let rx = x;
    let ry = y;

    document.addEventListener('pointermove', (e) => {
      x = e.clientX;
      y = e.clientY;
      ribbon.classList.remove('is-hidden');
    });

    document.addEventListener('pointerleave', () => ribbon.classList.add('is-hidden'));
    document.addEventListener('pointerdown', () => ribbon.classList.add('is-down'));
    document.addEventListener('pointerup', () => ribbon.classList.remove('is-down'));

    (function loop() {
      rx += (x - rx) * 0.42;
      ry += (y - ry) * 0.42;
      ribbon.style.transform = 'translate(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px)';
      requestAnimationFrame(loop);
    })();

    const hot = 'a, button, .tab, input, textarea, select, label, [data-magnetic], .drop, .compare__handle, .coin-scene';
    document.addEventListener('pointerover', (e) => {
      if (e.target.closest && e.target.closest(hot)) ribbon.classList.add('is-hot');
    });
    document.addEventListener('pointerout', (e) => {
      if (e.target.closest && e.target.closest(hot)) ribbon.classList.remove('is-hot');
    });
  }

  /* =============================================================== nav == */

  function initNav() {
    const nav = $('#nav');
    const burger = $('#burger');
    const drawer = $('#drawer');
    const bar = $('#progressBar');
    let lastY = window.scrollY;

    function onScroll() {
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (bar) bar.style.width = (max > 0 ? (y / max) * 100 : 0) + '%';

      if (nav) {
        nav.classList.toggle('is-stuck', y > 30);
        const goingDown = y > lastY && y > 460;
        nav.classList.toggle('is-hidden', goingDown && !drawer.classList.contains('is-open'));
      }
      lastY = y;
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    function closeDrawer() {
      drawer.classList.remove('is-open');
      burger.classList.remove('is-open');
      burger.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('is-locked');
    }

    if (burger && drawer) {
      burger.addEventListener('click', () => {
        const open = drawer.classList.toggle('is-open');
        burger.classList.toggle('is-open', open);
        burger.setAttribute('aria-expanded', String(open));
        document.body.classList.toggle('is-locked', open);
      });
      $$('a', drawer).forEach((a) => a.addEventListener('click', closeDrawer));
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && drawer.classList.contains('is-open')) closeDrawer();
      });
    }

    /* scroll spy */
    const links = $$('.nav__link[href^="#"]');
    const sections = links
      .map((a) => ({ link: a, el: document.getElementById(a.getAttribute('href').slice(1)) }))
      .filter((s) => s.el);

    if (sections.length && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const match = sections.find((s) => s.el === entry.target);
            if (!match) return;
            links.forEach((l) => l.classList.remove('is-active'));
            match.link.classList.add('is-active');
          });
        },
        { rootMargin: '-45% 0px -50% 0px' }
      );
      sections.forEach((s) => io.observe(s.el));
    }
  }

  /* ============================================================ reveal == */

  function initReveal() {
    const items = $$('.reveal').filter((el) => !el.classList.contains('is-in'));
    if (!items.length) return;

    if (!('IntersectionObserver' in window) || REDUCED) {
      items.forEach((el) => el.classList.add('is-in'));
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.08 }
    );
    items.forEach((el) => io.observe(el));
  }

  /* ========================================================== counters == */

  function initCounters() {
    const nodes = $$('[data-count]');
    if (!nodes.length) return;

    function run(el) {
      const target = parseFloat(el.dataset.count);
      const decimals = parseInt(el.dataset.decimals || '0', 10);
      const prefix = el.dataset.prefix || '';
      const suffix = el.dataset.suffix || '';
      const duration = 1500;
      const start = performance.now();

      function step(now) {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = prefix + (target * eased).toFixed(decimals) + suffix;
        if (t < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }

    if (!('IntersectionObserver' in window) || REDUCED) {
      nodes.forEach((el) => {
        el.textContent =
          (el.dataset.prefix || '') +
          parseFloat(el.dataset.count).toFixed(parseInt(el.dataset.decimals || '0', 10)) +
          (el.dataset.suffix || '');
      });
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            run(entry.target);
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.4 }
    );
    nodes.forEach((el) => io.observe(el));
  }

  /* ========================================================== magnetic == */

  function initMagnetic() {
    if (REDUCED || window.matchMedia('(pointer: coarse)').matches) return;

    $$('[data-magnetic]').forEach((el) => {
      let raf = 0;
      let tx = 0;
      let ty = 0;
      let cx = 0;
      let cy = 0;

      function loop() {
        cx += (tx - cx) * 0.18;
        cy += (ty - cy) * 0.18;
        el.style.transform = 'translate(' + cx.toFixed(2) + 'px,' + cy.toFixed(2) + 'px)';
        if (Math.abs(tx - cx) > 0.1 || Math.abs(ty - cy) > 0.1) raf = requestAnimationFrame(loop);
        else raf = 0;
      }

      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        tx = (e.clientX - (r.left + r.width / 2)) * 0.3;
        ty = (e.clientY - (r.top + r.height / 2)) * 0.42;
        if (!raf) raf = requestAnimationFrame(loop);
      });

      el.addEventListener('pointerleave', () => {
        tx = 0;
        ty = 0;
        if (!raf) raf = requestAnimationFrame(loop);
      });
    });
  }

  /* ============================================================== tilt == */

  function initTilt() {
    $$('.card').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', e.clientX - r.left + 'px');
        card.style.setProperty('--my', e.clientY - r.top + 'px');

        if (REDUCED || !card.hasAttribute('data-tilt')) return;
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform =
          'perspective(900px) rotateX(' + (-py * 5).toFixed(2) + 'deg) rotateY(' +
          (px * 6).toFixed(2) + 'deg) translateY(-5px)';
      });

      card.addEventListener('pointerleave', () => {
        card.style.transform = '';
      });
    });
  }

  /* ========================================================== hero coin == */

  function initCoinParallax() {
    const coin = $('#coin');
    if (!coin || REDUCED) return;
    window.addEventListener(
      'pointermove',
      (e) => {
        const px = e.clientX / window.innerWidth - 0.5;
        const py = e.clientY / window.innerHeight - 0.5;
        coin.style.setProperty(
          'transform',
          'rotateY(' + (px * 22).toFixed(2) + 'deg) rotateX(' + (-py * 16).toFixed(2) + 'deg)'
        );
      },
      { passive: true }
    );
  }

  /* ============================================================== copy == */

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* clipboard API needs a secure context — fall back to the old trick */
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      document.body.removeChild(ta);
      return ok;
    }
  }
  PINK.copyText = copyText;

  function initCopy() {
    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-copy]');
      if (!btn) return;
      e.preventDefault();

      const ok = await copyText(btn.dataset.copy);
      if (!ok) {
        toast('Copy failed — select it by hand.');
        return;
      }

      const original = btn.textContent;
      btn.textContent = 'Copied ✓';
      btn.classList.add('is-copied');
      toast('Contract address copied.');

      const r = btn.getBoundingClientRect();
      if (PINK.burst) PINK.burst(r.left + r.width / 2, r.top + r.height / 2, 40);

      setTimeout(() => {
        btn.textContent = original;
        btn.classList.remove('is-copied');
      }, 1800);
    });
  }

  /* =========================================================== headline == */

  function initSplitHeadline() {
    const h1 = $('.hero h1');
    if (!h1) return;

    if (REDUCED) {
      h1.classList.add('is-revealed');
      return;
    }

    const words = $$('.split-word > i', h1);
    words.forEach((w, i) => {
      w.style.transitionDelay = 0.35 + i * 0.075 + 's';
    });

    /* drop the clip once the last word has finished travelling */
    const last = 350 + (words.length - 1) * 75 + 850;
    setTimeout(() => h1.classList.add('is-revealed'), last + 100);
  }

  /* ============================================================= chart == */

  function initChart() {
    const frame = $('#dexFrame');
    const fallback = $('#chartFallback');
    if (!frame || !fallback) return;

    const loading = $('#chartLoading');

    if (location.protocol === 'file:') {
      frame.remove();
      if (loading) loading.remove();
      fallback.hidden = false;
      return;
    }

    let loaded = false;
    frame.addEventListener('load', () => {
      loaded = true;
      fallback.hidden = true;
      if (loading) loading.classList.add('is-done');
    });

    /* The frame is lazy, so it does not even begin fetching until it is near
       the viewport. Starting the clock at page load would show the fallback
       to anyone who takes more than a few seconds to scroll down here. */
    let timer = 0;
    function startClock() {
      if (timer) return;
      /* generous: the chart routinely takes fifteen-odd seconds to boot */
      timer = setTimeout(() => {
        if (loaded) return;
        fallback.hidden = false;
        if (loading) loading.classList.add('is-done');
      }, 45000);
    }

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          if (!entries[0].isIntersecting) return;
          startClock();
          io.disconnect();
        },
        { rootMargin: '400px' }
      );
      io.observe(frame);
    } else {
      startClock();
    }
  }

  /* =========================================================== tracker == */

  function money(value, decimals) {
    if (value == null || !isFinite(value)) return null;
    const abs = Math.abs(value);
    if (abs >= 1e9) return '$' + (value / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (value / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + (value / 1e3).toFixed(1) + 'K';
    return '$' + value.toFixed(decimals == null ? 2 : decimals);
  }

  function price(value) {
    if (value == null || !isFinite(value)) return null;
    if (value >= 1) return '$' + value.toFixed(4);
    /* sub-dollar memecoin prices need enough digits to mean anything */
    return '$' + value.toPrecision(4).replace(/0+$/, '').replace(/\.$/, '');
  }

  function amount(value) {
    if (value == null || !isFinite(value)) return null;
    /* round first, so 754.0000002 prints as 754 and not 754.00 */
    const rounded = Math.round(value * 100) / 100;
    if (Number.isInteger(rounded)) return rounded.toLocaleString('en-US');
    if (rounded >= 1000) return Math.round(rounded).toLocaleString('en-US');
    if (rounded >= 1) return rounded.toFixed(2);
    return value.toFixed(4);
  }

  /* The headline is the SOL total routed to BCRF, converted at the live SOL
     price — so the dollar figure moves with the market. It re-reads every
     minute, and pauses while the tab is hidden. */
  function initTracker() {
    const usd = $('#trackUsd');
    const sol = $('#trackSol');
    const meta = $('#trackerMeta');
    const dot = $('#trackerLive');
    const strip = $('#marketStrip');
    if (!usd || !sol) return;

    function fill(id, text, className) {
      const el = $(id);
      if (!el || text == null) return;
      el.textContent = text;
      if (className) el.className = className;
    }

    function clock() {
      try {
        return new Date().toLocaleTimeString();
      } catch {
        return '';
      }
    }

    function render(data) {
      const donated = data.donated || {};
      const market = data.market || {};

      if (donated.sol != null) {
        usd.textContent = donated.usd != null ? money(donated.usd) : amount(donated.sol) + ' SOL';
        sol.textContent = amount(donated.sol);

        const parts = ['Donated to BCRF'];
        if (data.solPrice) parts.push(amount(donated.sol) + ' SOL at $' + data.solPrice.toFixed(2));
        parts.push(clock());

        /* separate elements, so a narrow screen wraps between the parts
           instead of breaking one of them mid-number */
        if (meta) {
          meta.textContent = '';
          parts.forEach((part) => {
            const span = document.createElement('span');
            span.className = 'tracker-sub__item';
            span.textContent = part;
            meta.appendChild(span);
          });
        }
        if (dot) dot.classList.add('is-live');

        usd.title = 'The SOL total routed to BCRF, valued at the live SOL price.';
      }

      if (market.priceUsd != null && strip) {
        strip.hidden = false;
        fill('#mPrice', price(market.priceUsd));
        fill('#mCap', money(market.marketCap));
        fill('#mVol', money(market.volume24h));
        fill('#mLiq', money(market.liquidityUsd));

        if (market.change24h != null) {
          const up = market.change24h >= 0;
          fill('#mChange', (up ? '+' : '') + market.change24h.toFixed(1) + '%', up ? 'is-up' : 'is-down');
        }
      }
    }

    function load() {
      if (document.hidden) return;
      fetch('/api/tracker', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error('tracker ' + res.status))))
        .then(render)
        .catch(() => {
          if (dot) dot.classList.remove('is-live');
          if (meta) meta.textContent = 'Tracker unreachable — retrying';
        });
    }

    load();
    setInterval(load, 60000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) load();
    });
  }

  /* ============================================================== boot == */

  function boot() {
    runLoader();
    initCursor();
    initNav();
    initReveal();
    initCounters();
    initMagnetic();
    initTilt();
    initCoinParallax();
    initCopy();
    initSplitHeadline();
    initChart();
    initTracker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
