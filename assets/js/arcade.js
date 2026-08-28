/* ============================================================================
   PINK COIN — arcade.js
   Three little games on one canvas. No engine, no assets, no ads.
   High scores live in localStorage on the player's own device.
   ========================================================================== */

(function () {
  'use strict';

  const PINK = (window.PINK = window.PINK || {});

  const canvas = document.getElementById('game');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  const ui = {
    score: document.getElementById('gScore'),
    lives: document.getElementById('gLives'),
    livesWrap: document.getElementById('gLivesWrap'),
    best: document.getElementById('gBest'),
    overlay: document.getElementById('gOverlay'),
    title: document.getElementById('gTitle'),
    desc: document.getElementById('gDesc'),
    start: document.getElementById('gStart'),
    hint: document.getElementById('gHint'),
    tabs: document.getElementById('arcadeTabs'),
  };

  const COLORS = {
    pink: '#FE019A',
    hot: '#FF4FB2',
    soft: '#FF9BD6',
    blush: '#FFD1EF',
    petal: '#FFE8F6',
    deep: '#D6008A',
    dark: '#A1006A',
    plum: '#6B0345',
    ink: '#4A0030',
    paper: '#FFF5FB',
  };

  /* ------------------------------------------------------------- runtime */

  let W = 0;
  let H = 0;
  let dpr = 1;
  let raf = 0;
  let last = 0;
  let running = false;
  let current = null;
  let paused = false;
  const pointer = { x: 0, y: 0, down: false, tapped: false };
  const keys = Object.create(null);
  /* keys pressed since the last frame — the edge, not the held state */
  const pressed = Object.create(null);

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (current && current.onResize) current.onResize();
  }

  function bestKey(id) { return 'pink.best.' + id; }

  function readBest(id) {
    const raw = localStorage.getItem(bestKey(id));
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) ? n : 0;
  }

  function writeBest(id, value) {
    if (value > readBest(id)) localStorage.setItem(bestKey(id), String(value));
  }

  function setScore(n) { ui.score.textContent = String(n); }
  function setLives(n) { ui.lives.textContent = String(n); }
  function setBest(n) { ui.best.textContent = String(n); }

  function showOverlay(title, desc, button) {
    ui.title.textContent = title;
    ui.desc.textContent = desc;
    /* write into the label span, not the button — the button also holds an icon */
    const label = ui.start.querySelector('span');
    if (label) label.textContent = button || 'Play';
    ui.overlay.classList.remove('is-hidden');
  }

  function hideOverlay() { ui.overlay.classList.add('is-hidden'); }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.045, (now - last) / 1000 || 0);
    last = now;
    current.update(dt);
    current.draw();
    pointer.tapped = false;
    for (const k in pressed) delete pressed[k];
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (!current) return;
    hideOverlay();
    if (!paused) current.reset();
    paused = false;
    running = true;
    last = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }

  function gameOver(score) {
    stop();
    paused = false;
    writeBest(current.id, score);
    setBest(readBest(current.id));
    showOverlay('Game over', current.name + ' — you scored ' + score + '.', 'Play again');
    const r = canvas.getBoundingClientRect();
    if (PINK.burst) PINK.burst(r.left + r.width / 2, r.top + r.height / 2, 50);
  }

  /* -------------------------------------------------------- draw helpers */

  function bg() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#fff5fb');
    grad.addColorStop(1, '#ffdcf2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(254,1,154,0.09)';
    ctx.lineWidth = 1;
    const gap = 34;
    for (let x = 0; x < W; x += gap) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += gap) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }

  /* --- shapes, all drawn as paths: no glyphs, no emoji anywhere on canvas -- */

  /* the awareness ribbon, authored in a 120-unit-tall box centred on 0,0 */
  function ribbonPath() {
    ctx.beginPath();
    ctx.moveTo(-20, 58);
    ctx.bezierCurveTo(-14, 40, -6, 22, 0, 6);
    ctx.bezierCurveTo(26, -8, 26, -50, 0, -60);
    ctx.bezierCurveTo(-26, -50, -26, -8, 0, 6);
    ctx.bezierCurveTo(6, 22, 14, 40, 20, 58);
  }

  function drawRibbon(x, y, size, color, width) {
    const s = size / 120;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 17;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ribbonPath();
    ctx.stroke();
    ctx.restore();
  }

  function coin(x, y, r) {
    const grad = ctx.createRadialGradient(x - r * 0.32, y - r * 0.36, r * 0.1, x, y, r);
    grad.addColorStop(0, '#ffe4f6');
    grad.addColorStop(0.42, COLORS.hot);
    grad.addColorStop(0.78, COLORS.pink);
    grad.addColorStop(1, COLORS.dark);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(107,3,69,0.35)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.stroke();

    drawRibbon(x, y + r * 0.04, r * 1.5, 'rgba(255,255,255,0.9)', 20);
  }

  function roundRect(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  /* ==================================================== 1. Coin Catcher == */

  const catcher = {
    id: 'catcher',
    name: 'Coin Catcher',
    desc: "Catch the coins. Drop three and it's over.",
    hint: 'Move with the arrow keys, or drag anywhere on the board.',
    usesLives: true,

    reset() {
      this.x = W / 2;
      this.items = [];
      this.spawn = 0;
      this.rate = 0.75;
      this.score = 0;
      this.lives = 3;
      this.speed = 150;
      setScore(0);
      setLives(3);
    },

    onResize() {
      if (this.x != null) this.x = Math.min(this.x, W);
    },

    update(dt) {
      const padW = Math.max(70, W * 0.16);

      if (keys.ArrowLeft) this.x -= 620 * dt;
      if (keys.ArrowRight) this.x += 620 * dt;
      if (pointer.down) this.x += (pointer.x - this.x) * Math.min(1, dt * 14);
      this.x = Math.max(padW / 2, Math.min(W - padW / 2, this.x));

      this.spawn -= dt;
      if (this.spawn <= 0) {
        this.spawn = this.rate;
        this.rate = Math.max(0.28, this.rate * 0.985);
        this.speed = Math.min(430, this.speed + 3);
        this.items.push({
          x: 24 + Math.random() * Math.max(1, W - 48),
          y: -24,
          r: 13 + Math.random() * 7,
          bad: Math.random() < 0.16,
          vy: this.speed * (0.85 + Math.random() * 0.4),
          spin: Math.random() * Math.PI,
        });
      }

      const padY = H - 34;
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i];
        it.y += it.vy * dt;
        it.spin += dt * 2;

        const caught =
          it.y + it.r >= padY - 8 &&
          it.y - it.r <= padY + 20 &&
          Math.abs(it.x - this.x) < padW / 2 + it.r * 0.6;

        if (caught) {
          this.items.splice(i, 1);
          if (it.bad) {
            this.lives -= 1;
            setLives(this.lives);
            if (this.lives <= 0) return gameOver(this.score);
          } else {
            this.score += 1;
            setScore(this.score);
          }
          continue;
        }

        if (it.y - it.r > H) {
          this.items.splice(i, 1);
          if (!it.bad) {
            this.lives -= 1;
            setLives(this.lives);
            if (this.lives <= 0) return gameOver(this.score);
          }
        }
      }
    },

    draw() {
      bg();
      const padW = Math.max(70, W * 0.16);
      const padY = H - 34;

      for (const it of this.items) {
        if (it.bad) {
          ctx.save();
          ctx.translate(it.x, it.y);
          ctx.rotate(it.spin);
          ctx.fillStyle = COLORS.ink;
          roundRect(-it.r, -it.r, it.r * 2, it.r * 2, 6);
          ctx.fill();
          ctx.strokeStyle = COLORS.blush;
          ctx.lineWidth = Math.max(2, it.r * 0.22);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-it.r * 0.42, -it.r * 0.42);
          ctx.lineTo(it.r * 0.42, it.r * 0.42);
          ctx.moveTo(it.r * 0.42, -it.r * 0.42);
          ctx.lineTo(-it.r * 0.42, it.r * 0.42);
          ctx.stroke();
          ctx.restore();
        } else {
          coin(it.x, it.y, it.r);
        }
      }

      /* the pad */
      ctx.save();
      ctx.shadowColor = 'rgba(254,1,154,0.8)';
      ctx.shadowBlur = 22;
      const grad = ctx.createLinearGradient(this.x - padW / 2, 0, this.x + padW / 2, 0);
      grad.addColorStop(0, COLORS.deep);
      grad.addColorStop(0.5, COLORS.hot);
      grad.addColorStop(1, COLORS.deep);
      ctx.fillStyle = grad;
      roundRect(this.x - padW / 2, padY, padW, 15, 8);
      ctx.fill();
      ctx.restore();
    },
  };

  /* ===================================================== 2. Ribbon Jump == */

  const jump = {
    id: 'jump',
    name: 'Ribbon Jump',
    desc: 'Hop the gaps. One clip and the run is done.',
    hint: 'Space, arrow up, or tap to jump. Hold for a higher hop.',
    usesLives: false,

    reset() {
      this.groundY = H - 46;
      this.y = this.groundY;
      this.vy = 0;
      this.onGround = true;
      this.obstacles = [];
      this.next = 0.9;
      this.speed = 300;
      this.dist = 0;
      this.score = 0;
      this.hold = 0;
      setScore(0);
    },

    onResize() {
      this.groundY = H - 46;
      if (this.onGround) this.y = this.groundY;
    },

    doJump() {
      if (!this.onGround) return;
      this.vy = -560;
      this.onGround = false;
      this.hold = 0.16;
    },

    update(dt) {
      const holding = keys.Space || keys.ArrowUp || pointer.down;
      if (pointer.tapped || pressed.Space || pressed.ArrowUp) this.doJump();

      if (!this.onGround && holding && this.hold > 0) {
        this.vy -= 900 * dt;
        this.hold -= dt;
      }

      this.vy += 1750 * dt;
      this.y += this.vy * dt;
      if (this.y >= this.groundY) {
        this.y = this.groundY;
        this.vy = 0;
        this.onGround = true;
      }

      this.speed = Math.min(660, this.speed + 14 * dt);
      this.dist += this.speed * dt;
      const nextScore = Math.floor(this.dist / 40);
      if (nextScore !== this.score) {
        this.score = nextScore;
        setScore(this.score);
      }

      this.next -= dt;
      if (this.next <= 0) {
        this.next = 0.55 + Math.random() * 0.85;
        const tall = Math.random() < 0.35;
        this.obstacles.push({
          x: W + 40,
          w: tall ? 20 : 30,
          h: tall ? 62 : 34,
        });
      }

      const px = W * 0.22;
      const pr = 17;

      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const o = this.obstacles[i];
        o.x -= this.speed * dt;
        if (o.x + o.w < -40) { this.obstacles.splice(i, 1); continue; }

        const hit =
          px + pr > o.x &&
          px - pr < o.x + o.w &&
          this.y + pr > this.groundY - o.h;
        if (hit) return gameOver(this.score);
      }
    },

    draw() {
      bg();
      const px = W * 0.22;

      /* ground */
      ctx.strokeStyle = COLORS.pink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, this.groundY + 18);
      ctx.lineTo(W, this.groundY + 18);
      ctx.stroke();

      ctx.fillStyle = 'rgba(254,1,154,0.12)';
      ctx.fillRect(0, this.groundY + 18, W, H - this.groundY - 18);

      for (const o of this.obstacles) {
        ctx.save();
        ctx.shadowColor = 'rgba(161,0,106,0.35)';
        ctx.shadowBlur = 14;
        const grad = ctx.createLinearGradient(0, this.groundY - o.h, 0, this.groundY + 18);
        grad.addColorStop(0, COLORS.hot);
        grad.addColorStop(1, COLORS.dark);
        ctx.fillStyle = grad;
        roundRect(o.x, this.groundY + 18 - o.h, o.w, o.h, 6);
        ctx.fill();
        ctx.restore();
      }

      /* the runner is the ribbon itself */
      ctx.save();
      ctx.translate(px, this.y);
      ctx.rotate(Math.min(0.5, Math.max(-0.4, this.vy / 1400)));
      ctx.shadowColor = 'rgba(161,0,106,0.4)';
      ctx.shadowBlur = 12;
      drawRibbon(0, 0, 46, COLORS.pink, 20);
      ctx.restore();
    },
  };

  /* ======================================================= 3. Pink Match == */

  /* Eight card faces, each a drawn path in a unit box from -1 to 1. */
  const SHAPES = {
    heart(s) {
      ctx.beginPath();
      ctx.moveTo(0, 0.85);
      ctx.bezierCurveTo(-1.35, -0.05, -0.8, -1.05, 0, -0.45);
      ctx.bezierCurveTo(0.8, -1.05, 1.35, -0.05, 0, 0.85);
      ctx.closePath();
      ctx.fill();
    },
    star(s) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.42 : 1;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    },
    ribbon(s) {
      ctx.save();
      ctx.scale(1 / 62, 1 / 62);
      ctx.lineWidth = 15;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ctx.fillStyle;
      ribbonPath();
      ctx.stroke();
      ctx.restore();
    },
    coin(s) {
      /* ring: outer circle plus an inner circle wound the other way */
      ctx.beginPath();
      ctx.arc(0, 0, 0.95, 0, Math.PI * 2);
      ctx.arc(0, 0, 0.52, 0, Math.PI * 2, true);
      ctx.fill();
    },
    diamond(s) {
      ctx.beginPath();
      ctx.moveTo(0, -1);
      ctx.lineTo(0.78, 0);
      ctx.lineTo(0, 1);
      ctx.lineTo(-0.78, 0);
      ctx.closePath();
      ctx.fill();
    },
    flower(s) {
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 3) * i);
        ctx.beginPath();
        ctx.ellipse(0, -0.55, 0.28, 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 0.24, 0, Math.PI * 2);
      ctx.fill();
    },
    drop(s) {
      ctx.beginPath();
      ctx.moveTo(0, -1);
      ctx.bezierCurveTo(0.75, -0.15, 0.85, 0.95, 0, 0.95);
      ctx.bezierCurveTo(-0.85, 0.95, -0.75, -0.15, 0, -1);
      ctx.closePath();
      ctx.fill();
    },
    bolt(s) {
      ctx.beginPath();
      ctx.moveTo(0.22, -1);
      ctx.lineTo(-0.62, 0.12);
      ctx.lineTo(-0.05, 0.12);
      ctx.lineTo(-0.22, 1);
      ctx.lineTo(0.62, -0.14);
      ctx.lineTo(0.05, -0.14);
      ctx.closePath();
      ctx.fill();
    },
  };

  const SYMBOLS = Object.keys(SHAPES);

  function drawShape(name, x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 2, size / 2);
    ctx.fillStyle = color;
    SHAPES[name](size);
    ctx.restore();
  }

  const match = {
    id: 'match',
    name: 'Pink Match',
    desc: 'Eight pairs, face down. Fewer moves, higher score.',
    hint: 'Click or tap a card to flip it. Two matching symbols stay up.',
    usesLives: false,

    reset() {
      const deck = SYMBOLS.concat(SYMBOLS).map((s, i) => ({ s, i }));
      for (let i = deck.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        const tmp = deck[i];
        deck[i] = deck[j];
        deck[j] = tmp;
      }
      this.cards = deck.map((d) => ({ symbol: d.s, up: false, done: false, flip: 0 }));
      this.first = -1;
      this.second = -1;
      this.lock = 0;
      this.moves = 0;
      this.found = 0;
      this.score = 0;
      this.elapsed = 0;
      setScore(0);
      this.layout();
    },

    layout() {
      const cols = 4;
      const rows = 4;
      const pad = Math.max(8, Math.min(W, H) * 0.03);
      const size = Math.min((W - pad * (cols + 1)) / cols, (H - pad * (rows + 1)) / rows);
      this.size = size;
      this.originX = (W - (size * cols + pad * (cols - 1))) / 2;
      this.originY = (H - (size * rows + pad * (rows - 1))) / 2;
      this.pad = pad;
    },

    onResize() { if (this.cards) this.layout(); },

    cardRect(index) {
      const col = index % 4;
      const row = (index / 4) | 0;
      return {
        x: this.originX + col * (this.size + this.pad),
        y: this.originY + row * (this.size + this.pad),
        w: this.size,
        h: this.size,
      };
    },

    hitTest(x, y) {
      for (let i = 0; i < this.cards.length; i++) {
        const r = this.cardRect(i);
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
      }
      return -1;
    },

    update(dt) {
      this.elapsed += dt;

      for (const card of this.cards) {
        const target = card.up || card.done ? 1 : 0;
        card.flip += (target - card.flip) * Math.min(1, dt * 12);
      }

      if (this.lock > 0) {
        this.lock -= dt;
        if (this.lock <= 0) {
          this.cards[this.first].up = false;
          this.cards[this.second].up = false;
          this.first = -1;
          this.second = -1;
        }
        return;
      }

      if (!pointer.tapped) return;
      const index = this.hitTest(pointer.x, pointer.y);
      if (index < 0) return;

      const card = this.cards[index];
      if (card.done || card.up) return;

      card.up = true;

      if (this.first < 0) {
        this.first = index;
        return;
      }

      this.second = index;
      this.moves += 1;

      if (this.cards[this.first].symbol === card.symbol) {
        this.cards[this.first].done = true;
        card.done = true;
        this.first = -1;
        this.second = -1;
        this.found += 1;
        this.score = Math.max(0, this.found * 100 - this.moves * 10 - Math.floor(this.elapsed) * 2);
        setScore(this.score);

        if (this.found === 8) {
          this.score += Math.max(0, 300 - Math.floor(this.elapsed) * 5);
          setScore(this.score);
          setTimeout(() => gameOver(this.score), 420);
        }
      } else {
        this.lock = 0.75;
      }
    },

    draw() {
      bg();
      for (let i = 0; i < this.cards.length; i++) {
        const card = this.cards[i];
        const r = this.cardRect(i);
        const t = card.flip;
        const scaleX = Math.abs(Math.cos(t * Math.PI));
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(Math.max(0.02, scaleX), 1);
        ctx.translate(-cx, -cy);

        if (t < 0.5) {
          const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
          grad.addColorStop(0, COLORS.hot);
          grad.addColorStop(1, COLORS.deep);
          ctx.fillStyle = grad;
          roundRect(r.x, r.y, r.w, r.h, 14);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.lineWidth = 2;
          ctx.stroke();
          drawRibbon(cx, cy, r.w * 0.5, 'rgba(255,255,255,0.85)', 16);
        } else {
          ctx.fillStyle = card.done ? COLORS.pink : '#ffffff';
          roundRect(r.x, r.y, r.w, r.h, 14);
          ctx.fill();
          ctx.strokeStyle = card.done ? COLORS.pink : COLORS.blush;
          ctx.lineWidth = 3;
          ctx.stroke();

          drawShape(card.symbol, cx, cy, r.w * 0.46, card.done ? '#ffffff' : COLORS.pink);
        }

        ctx.restore();
      }

      ctx.fillStyle = 'rgba(107,3,69,0.5)';
      ctx.font = '12px "Space Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('MOVES ' + this.moves + '   TIME ' + this.elapsed.toFixed(1) + 's', 10, 10);
    },
  };

  /* --------------------------------------------------------------- input */

  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
  }

  canvas.addEventListener('pointerdown', (e) => {
    pointerPos(e);
    pointer.down = true;
    pointer.tapped = true;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => { pointerPos(e); });
  canvas.addEventListener('pointerup', () => { pointer.down = false; });
  canvas.addEventListener('pointercancel', () => { pointer.down = false; });

  window.addEventListener('keydown', (e) => {
    const code = e.code === 'Space' ? 'Space' : e.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(code) || code === 'Space') {
      /* only swallow the key while a game is actually running */
      if (running) e.preventDefault();
    }
    if (!keys[code]) pressed[code] = true;
    keys[code] = true;
  });
  window.addEventListener('keyup', (e) => {
    const code = e.code === 'Space' ? 'Space' : e.key;
    keys[code] = false;
  });

  /* ------------------------------------------------------------- switching */

  const GAMES = { catcher, jump, match };

  function select(id) {
    stop();
    paused = false;
    current = GAMES[id] || catcher;
    resize();
    current.reset();
    current.draw();

    ui.livesWrap.style.display = current.usesLives ? '' : 'none';
    ui.hint.textContent = current.hint;
    setBest(readBest(current.id));
    setScore(0);
    showOverlay(current.name, current.desc, 'Play');

    Array.from(ui.tabs.children).forEach((tab) =>
      tab.classList.toggle('is-active', tab.dataset.game === current.id)
    );
  }

  Array.from(ui.tabs.children).forEach((tab) =>
    tab.addEventListener('click', () => select(tab.dataset.game))
  );

  ui.start.addEventListener('click', start);

  window.addEventListener('resize', () => {
    resize();
    if (!running && current) current.draw();
  }, { passive: true });

  /* pause when scrolled away so the loop is not burning battery off-screen */
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting && running) {
          stop();
          paused = true;
          showOverlay('Paused', current.name + ' — you scrolled away.', 'Resume');
        }
      },
      { threshold: 0 }
    ).observe(canvas);
  }

  resize();
  select('catcher');
})();
