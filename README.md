# PINK COIN

Site for **$PINK** — a Solana memecoin whose creator fees go, in full, to the
Breast Cancer Research Foundation.

Static front end plus one serverless function. No build step, no framework, no
runtime dependencies.

---

## What's in it

| Section | Notes |
| --- | --- |
| Hero | WebGL plasma, falling petal/ribbon canvas, and a **3D coin** built from DOM nodes — two faces plus a hundred-slat knurled rim. Drag it to spin, fling it, double-click to flip, arrow keys work too. |
| Why pink / Where fees go / BCRF / How to buy | Copy and figures follow the reference site. |
| **Live tracker** | The SOL total routed to BCRF, valued at the live SOL price, refreshed every minute — plus a strip of live $PINK price, market cap, 24h volume and liquidity. |
| Chart | The Dexscreener embed for the PINK/SOL pair, light themed, with a fallback card if the frame is blocked. |
| **PFP generator** | Drop a picture, get it back in PINK COIN colours. One button, no settings. |
| Arcade | Coin Catcher, Ribbon Jump, Pink Match. Hand-written, scores in `localStorage`. |

Every icon on the page is inline SVG — there is no emoji anywhere in the markup
or on the game canvases.

---

## The PFP generator

Two engines behind one button:

* **AI** — the browser posts the image to `/api/pinkify`, which forwards it to a
  fal.ai image-edit model through the queue API and polls until it is done. The
  `FAL_KEY` stays on the server.
* **Instant** — a duotone pipeline on a `<canvas>` right in the page. No network,
  no key. It runs when the API is unavailable, and it also catches any failed AI
  run so the visitor always ends up with a pink PFP.

Uploads are downscaled to 1024 px and sent as a base64 data URI. Nothing is
stored: the fal result URL is handed straight to the page.

### Enabling the AI engine

1. Get a key at <https://fal.ai/dashboard/keys>.
2. In Vercel: **Project → Settings → Environment Variables → `FAL_KEY`**.
3. Redeploy.

The badge next to the section heading reads `AI engine live` once the key is
picked up, and `instant engine` until then.

Optional `FAL_MODEL` picks the model. Allowed values are listed in
[`api/pinkify.js`](api/pinkify.js); anything else is rejected so the endpoint
cannot be used as an open proxy:

```
fal-ai/flux-pro/kontext       (default — best identity preservation)
fal-ai/flux-pro/kontext/max   (highest quality, pricier)
fal-ai/flux-kontext/dev       (cheapest)
fal-ai/nano-banana/edit       (Gemini 2.5 Flash Image)
```

---

## Running it

```bash
npx vercel dev
```

That serves the page **and** the two functions. For markup-and-CSS work a plain
static server is enough — the generator falls back to instant mode and the
tracker shows its dashes:

```bash
npm start
```

Opening `index.html` straight off disk mostly works, but the Dexscreener embed
will show its fallback card. That is expected; iframes need http(s).

---

## Deploying

Import the repo in Vercel and deploy. `vercel.json` already sets the function
duration, clean URLs, asset caching and security headers. No build command, no
output directory — it is a static site with one function.

---

## Layout

```
index.html              one page, all sections
api/pinkify.js          fal.ai proxy: submit + poll + capability ping
api/tracker.js          donation total, wallet, live SOL price and market data
assets/css/style.css    palette, layout, the 3D coin, every component
assets/css/generator.css the pinkifier panels
assets/js/fx.js         WebGL plasma, petal field, confetti
assets/js/coin.js       the 3D coin: geometry, drag, momentum, sway
assets/js/app.js        loader, cursor, nav, reveals, counters, copy buttons
assets/js/generator.js  upload, AI call, canvas fallback, compare slider
assets/js/arcade.js     three games on one canvas
assets/img/newlogo.png  the logo: favicon, apple-touch-icon and brand mark
assets/img/logo.jpg     the opaque version, used for OG and Twitter cards
```

---

## Notes

* `prefers-reduced-motion` is honoured throughout: the plasma, petals, confetti,
  coin sway and every reveal stand still.

---

## The live tracker

[`api/tracker.js`](api/tracker.js) walks the donation wallet's entire history on
every call — paginated signatures, then each transaction, totalling the wallet's
balance deltas — so **SOL arriving in the wallet raises the figure on its own**,
with no redeploy. The dollar amount is that total at the current SOL price, and
the page re-reads it every minute (pausing while the tab is hidden).

The one wrinkle: the 754 SOL pump.fun reports as donated did not move through
this wallet. On chain it has only ever received about 7.77 of it. The remaining
`746.226118` is the built-in default for `DONATED_SOL_OFFSET`, so **nothing
needs configuring** — the page shows 754 SOL and climbs from there on its own.

Two escape hatches, both in [`.env.example`](.env.example):

| Setting | Effect |
| --- | --- |
| `DONATED_SOL_OFFSET=0` | show only what this wallet has actually received |
| `DONATED_SOL=754` | a hard floor; the on-chain reading overtakes it once larger |

If pump.fun ever publishes a donated figure in its coin API — today it exposes
`is_charity` and nothing else — the handler picks it up and both settings stop
mattering.

The response also carries the wallet's balance, total received and total sent,
and live $PINK price, market cap, 24h volume and liquidity from Dexscreener.
It is cached for a minute at the edge.

---

PINK COIN is a memecoin with no intrinsic value and no expectation of financial
return. Nothing here is financial advice. Not affiliated with or endorsed by the
Breast Cancer Research Foundation, pump.fun, or Donate.gg.
