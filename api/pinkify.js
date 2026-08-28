/* ============================================================================
   /api/pinkify  —  PINK COIN PFP generator backend
   ----------------------------------------------------------------------------
   Dependency-free proxy in front of the fal.ai queue API so FAL_KEY never
   reaches the browser.

     POST /api/pinkify        { image, style, note?, model?, strength? }
        -> 202 { requestId, model, style }

     GET  /api/pinkify?id=..&model=..
        -> 200 { status: 'IN_QUEUE' | 'IN_PROGRESS', queuePosition }
        -> 200 { status: 'COMPLETED', image: { url, width, height } }

     GET  /api/pinkify?ping=1
        -> 200 { configured, model, models, styles }

   Queue API reference: https://fal.ai/docs/model-apis/model-endpoints/queue
   ========================================================================== */

const FAL_QUEUE = 'https://queue.fal.run';

/* Models this endpoint is willing to forward to. Anything else is rejected so
   a crafted request cannot turn it into an open proxy for the fal account. */
const ALLOWED_MODELS = [
  'fal-ai/flux-pro/kontext',
  'fal-ai/flux-pro/kontext/max',
  'fal-ai/flux-kontext/dev',
  'fal-ai/nano-banana/edit',
];

const DEFAULT_MODEL = ALLOWED_MODELS.includes(process.env.FAL_MODEL || '')
  ? process.env.FAL_MODEL
  : 'fal-ai/flux-pro/kontext';

/* Prepended to every style. The Kontext family holds identity much better when
   you spell out what is NOT allowed to change. */
const BASE =
  'Restyle this profile picture into the PINK COIN look. ' +
  'Keep the subject exactly as it is: same pose, same framing, same composition, ' +
  'same facial features, same expression, same accessories, same silhouette. ' +
  'Do not add or remove characters. Do not change the crop. ' +
  'Only the colour, material and lighting change.';

const STYLES = {
  classic: {
    label: 'Classic',
    blurb: 'Full hot-pink monochrome. The swatch, nothing else.',
    prompt:
      'Recolour the entire image into a hot pink monochrome palette built around #FE019A. ' +
      'Every colour in the picture - skin, fur, clothing, background - becomes a shade of pink or magenta, ' +
      'from pale blush highlights to deep magenta shadows. Keep the whites of the eyes and the line art readable. ' +
      'Clean, saturated, high contrast, flat and poster-like.',
  },
  blush: {
    label: 'Blush',
    blurb: 'Soft pastel pink, gentle rim light, sticker-clean.',
    prompt:
      'Recolour into a soft pastel pink palette: baby pink, blush, rose and cream. ' +
      'Add gentle warm pink rim lighting from the upper left and a smooth soft-focus pink background. ' +
      'Low contrast, creamy, friendly, almost airbrushed.',
  },
  neon: {
    label: 'Neon',
    blurb: 'Cyber magenta, glow bloom, night-trench energy.',
    prompt:
      'Recolour into an electric neon magenta and hot pink palette on a near-black background. ' +
      'Add glowing neon rim light along the edges of the subject, bloom, subtle chromatic aberration ' +
      'and faint scanlines. Cyberpunk night lighting, high contrast, luminous.',
  },
  sticker: {
    label: 'Sticker',
    blurb: 'Bold vector outline, flat pink fill, die-cut edge.',
    prompt:
      'Redraw as a bold flat vector sticker: thick clean black outlines, flat cel-shaded fills in two or three ' +
      'shades of hot pink, no gradients, no texture. Add a thick white die-cut sticker border around the subject ' +
      'and a solid pink background. Crisp, graphic, print-ready.',
  },
  ribbon: {
    label: 'Ribbon',
    blurb: 'Pink recolour plus the awareness ribbon pinned on.',
    prompt:
      'Recolour into a hot pink palette and add a single pink awareness ribbon pinned on the chest or upper left ' +
      'side of the subject, sized naturally and following the perspective of the body. ' +
      'If the subject wears clothing, tint it hot pink. Keep the ribbon clean, glossy and clearly readable.',
  },
  chrome: {
    label: 'Chrome',
    blurb: 'Liquid metal pink. Glossy, reflective, expensive.',
    prompt:
      'Convert the subject into polished liquid chrome tinted hot pink: mirror-like reflective metal with ' +
      'sharp specular highlights, soft magenta reflections and a smooth studio gradient background. ' +
      'Glossy, iridescent, high-end 3D render feel.',
  },
  trench: {
    label: 'Trench',
    blurb: 'Degen meme edit. Pink hoodie, pump.fun grit.',
    prompt:
      'Recolour into hot pink and give the subject a pink hoodie. ' +
      'Push it toward a scrappy internet meme edit: punchy saturation, slight jpeg grit, ' +
      'hard flash-lit look, deep magenta background. Keep it funny, not polished.',
  },
};

/* ---------------------------------------------------------------- helpers */

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 8 * 1024 * 1024) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/* This endpoint is the only one that spends money, so it only answers requests
   that a browser made from this site's own pages.

   Sec-Fetch-Site is set by the browser itself and cannot be forged by a page,
   so a cross-site or "none" value is a hard no. Origin and Referer are the
   fallback for browsers that omit it. A client sending none of the three is
   not a browser on this site, and is refused — which is what stops someone
   pointing a script at the endpoint and burning the fal.ai credits. */
function sameOriginOnly(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const fetchSite = req.headers['sec-fetch-site'];

  if (fetchSite) return fetchSite === 'same-origin';

  const stated = req.headers.origin || req.headers.referer;
  if (!stated || !host) return false;

  try {
    return new URL(stated).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/* fal hands back a URL that goes straight into an <img> and a fetch(), so it
   has to be one of theirs and it has to be https. */
function isFalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)fal\.(media|run|ai)$/.test(url.hostname);
  } catch {
    return false;
  }
}

/* Best-effort abuse brake. Serverless instances get recycled, so this only
   catches obvious hammering - it is not a real rate limiter. */
const BUCKET = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const hits = (BUCKET.get(ip) || []).filter((t) => now - t < 60000);
  hits.push(now);
  BUCKET.set(ip, hits);
  if (BUCKET.size > 500) BUCKET.clear();
  return hits.length > 12;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function pickModel(requested) {
  return typeof requested === 'string' && ALLOWED_MODELS.includes(requested) ? requested : DEFAULT_MODEL;
}

/* Kontext takes a single image_url; nano-banana takes a list. */
function buildInput(model, prompt, dataUri, strength) {
  if (model === 'fal-ai/nano-banana/edit') {
    return { prompt, image_urls: [dataUri], num_images: 1, output_format: 'png' };
  }
  const input = {
    prompt,
    image_url: dataUri,
    num_images: 1,
    output_format: 'png',
    guidance_scale: strength,
    safety_tolerance: '2',
  };
  if (model === 'fal-ai/flux-kontext/dev') {
    delete input.safety_tolerance;
    input.num_inference_steps = 28;
  }
  return input;
}

async function falFetch(url, key, init) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: 'Key ' + key,
      'Content-Type': 'application/json',
      ...((init && init.headers) || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body, keep raw */
  }
  return { ok: res.ok, status: res.status, data, text };
}

function falErrorMessage(payload, fallback) {
  if (!payload) return fallback;
  if (typeof payload.detail === 'string') return payload.detail;
  if (Array.isArray(payload.detail) && payload.detail.length) {
    const first = payload.detail[0];
    return (first && (first.msg || first.message)) || fallback;
  }
  if (typeof payload.message === 'string') return payload.message;
  if (typeof payload.error === 'string') return payload.error;
  return fallback;
}

/* ---------------------------------------------------------------- handler */

export default async function handler(req, res) {
  const key = process.env.FAL_KEY;
  const query = req.query || {};

  /* no CORS headers anywhere: nothing off-site is meant to call this */
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return json(res, 204, {});
  }

  if (!sameOriginOnly(req)) {
    return json(res, 403, { error: 'This endpoint only answers requests from the site itself.' });
  }

  /* capability ping - lets the front-end choose AI mode vs local mode */
  if (req.method === 'GET' && (query.ping || String(req.url || '').includes('ping='))) {
    return json(res, 200, {
      configured: Boolean(key),
      model: DEFAULT_MODEL,
      models: ALLOWED_MODELS,
      styles: Object.entries(STYLES).map(([id, s]) => ({ id, label: s.label, blurb: s.blurb })),
    });
  }

  if (!key) {
    return json(res, 503, {
      configured: false,
      error: 'FAL_KEY is not configured on the server.',
      hint: 'Add FAL_KEY in Vercel -> Settings -> Environment Variables and redeploy. The generator falls back to local rendering until then.',
    });
  }

  /* ---- poll ---- */
  if (req.method === 'GET') {
    const id = String(query.id || '');
    const model = pickModel(query.model);
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) {
      return json(res, 400, { error: 'Missing or malformed request id.' });
    }

    const status = await falFetch(FAL_QUEUE + '/' + model + '/requests/' + id + '/status', key, { method: 'GET' });
    if (!status.ok) {
      return json(res, status.status === 404 ? 404 : 502, {
        error: falErrorMessage(status.data, 'Could not read the job status from fal.ai.'),
      });
    }

    const state = status.data && status.data.status;
    if (state !== 'COMPLETED') {
      return json(res, 200, {
        status: state || 'IN_PROGRESS',
        queuePosition: (status.data && status.data.queue_position) ?? null,
      });
    }

    const result = await falFetch(FAL_QUEUE + '/' + model + '/requests/' + id, key, { method: 'GET' });
    if (!result.ok) {
      return json(res, 502, { error: falErrorMessage(result.data, 'The job finished but the result could not be read.') });
    }

    const image = (result.data && result.data.images && result.data.images[0]) || (result.data && result.data.image);
    if (!image || !image.url) {
      return json(res, 502, { error: 'fal.ai returned no image. Try another style or a different photo.' });
    }
    if (!isFalUrl(image.url)) {
      return json(res, 502, { error: 'The renderer returned an unexpected image location.' });
    }

    return json(res, 200, {
      status: 'COMPLETED',
      image: { url: image.url, width: image.width || null, height: image.height || null },
      description: (result.data && result.data.description) || null,
    });
  }

  /* ---- submit ---- */
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return json(res, 405, { error: 'Method not allowed.' });
  }

  if (rateLimited(clientIp(req))) {
    return json(res, 429, { error: 'Slow down a little - too many generations from this address. Try again in a minute.' });
  }

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return json(res, 413, {
      error: err.message === 'payload too large'
        ? 'That image is too large. Keep it under 8 MB.'
        : 'Could not read the request body.',
    });
  }

  const image = body && body.image;
  if (typeof image !== 'string' || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(image)) {
    return json(res, 400, { error: 'Send the image as a PNG, JPEG or WebP base64 data URI.' });
  }
  if (image.length > 7000000) {
    return json(res, 413, { error: 'That image is too large after encoding. Try a smaller one.' });
  }

  const styleId = typeof body.style === 'string' && STYLES[body.style] ? body.style : 'classic';
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 220) : '';
  const model = pickModel(body.model);

  let strength = Number(body.strength);
  if (!Number.isFinite(strength)) strength = 3.5;
  strength = Math.min(8, Math.max(1.5, strength));

  const prompt = [BASE, STYLES[styleId].prompt, note && 'Extra direction from the user: ' + note]
    .filter(Boolean)
    .join(' ');

  const submit = await falFetch(FAL_QUEUE + '/' + model, key, {
    method: 'POST',
    body: JSON.stringify(buildInput(model, prompt, image.replace(/\s/g, ''), strength)),
  });

  if (!submit.ok) {
    const unauthorized = submit.status === 401 || submit.status === 403;
    return json(res, unauthorized ? 401 : 502, {
      error: unauthorized
        ? 'The fal.ai key was rejected. Check FAL_KEY in the Vercel project settings.'
        : falErrorMessage(submit.data, 'fal.ai refused the request.'),
    });
  }

  const requestId = submit.data && submit.data.request_id;
  if (!requestId) {
    return json(res, 502, { error: 'fal.ai did not return a request id.' });
  }

  return json(res, 202, { requestId, model, style: styleId });
}
