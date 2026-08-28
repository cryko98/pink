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

[`api/tracker.js`](api/tracker.js) reads the donated total from pump.fun — the
same number the coin's own page shows — so it **rises on its own with every
trade** and nothing needs configuring.

$PINK is a charity coin with creator fees at 100%, which makes the creator's
cumulative fee the amount routed to BCRF. Two calls get it:

1. `swap-api.pump.fun/v1/coins/{mint}/creator-fees` names the coin's creators;
   the one with the trades behind it is the fee earner.
2. `swap-api.pump.fun/v1/creators/{creator}/fees?interval=5m` carries
   `cumulativeCreatorFeeSOL` on its last bucket — the running total.

Checked against the coin page: it read `950.8801 SOL donated` while the API
returned `950.452289072`, the gap being that five-minute bucket.

The dollar amount is that SOL total at the live SOL price (Dexscreener, with
Binance as a second opinion), and the page re-reads the endpoint every minute,
pausing while the tab is hidden. `DONATED_SOL` exists only as a figure to fall
back on if pump.fun is unreachable; left unset the tracker shows a dash rather
than inventing one.

The response also carries live $PINK price, market cap, 24h volume and
liquidity. It is cached for a minute at the edge and answers in well under a
second.

---

## Security

The site has no database, no accounts, no wallet connection and no admin
surface, so the things worth protecting are narrow and specific.

**Nothing can inject code into the page.** There are no inline `<script>`
blocks, no `eval`, and no `innerHTML` that writes anything but an empty string,
so [`vercel.json`](vercel.json) can serve a strict `script-src 'self'` policy
with no `unsafe-inline` escape hatch. The rest of the policy is closed by
default: `default-src 'self'`, `object-src 'none'`, `base-uri 'none'`,
`form-action 'none'`, and an allowlist naming exactly the four outside origins
the page legitimately touches — Google Fonts for the CSS and the font files,
Dexscreener for the chart frame, fal.media for generated images. Verified with
the real policy served locally: zero violations, everything still works.

**The site cannot be framed.** `frame-ancestors 'none'` plus
`X-Frame-Options: DENY`, so it cannot be wrapped in a lookalike page and
clickjacked. HSTS is preloaded, `Referrer-Policy` is tight, and
`Permissions-Policy` switches off every device API.

**The endpoint that spends money only answers this site.**
[`api/pinkify.js`](api/pinkify.js) is the one route with a paid key behind it.
It rejects anything whose `Sec-Fetch-Site` is not `same-origin` — a header the
browser sets and a page cannot forge — falling back to `Origin`/`Referer` when
it is absent, and refusing clients that send none of the three. A script
pointed at the endpoint gets a 403 rather than a bill. On top of that: a model
allowlist so it cannot be turned into a general-purpose proxy for the account,
an 8 MB body cap, a strict data-URI check on the upload, and a per-IP brake.
The URL fal hands back is checked to be an https fal host before it reaches an
`<img>` — on the server and again in the browser.

**No secret has ever been in the repo.** `.env` is ignored; only
`.env.example` is tracked, and it holds names, not values. `FAL_KEY` lives in
the Vercel project settings and is only ever read server-side. There are zero
npm dependencies, so there is no supply chain to compromise.

What this does **not** cover, and what is worth knowing:

* **Your accounts are the real attack surface.** Anyone who gets into the
  GitHub or Vercel account can change the site, contract address included.
  Turn on 2FA for both. That single step matters more than everything above.
* **Nothing stops a copycat.** A phishing clone on a similar domain is a
  separate problem from this site's security — the defence is that people
  verify the contract address, which is why it is repeated in the hero, the
  buy section and the footer.
* **The tracker reports what pump.fun reports.** It is read-only and cannot be
  influenced from the browser, but it is only as correct as its source.

---

PINK COIN is a memecoin with no intrinsic value and no expectation of financial
return. Nothing here is financial advice. Not affiliated with or endorsed by the
Breast Cancer Research Foundation, pump.fun, or Donate.gg.
