/* ============================================================================
   /api/tracker  —  live numbers for the donation tracker
   ----------------------------------------------------------------------------
   GET /api/tracker
     -> { donated, market, solPrice, updatedAt }

   The donated total is read straight from pump.fun, which is where the figure
   on the coin's own page comes from. $PINK is a charity coin with creator fees
   set to 100%, so the creator's cumulative fee IS the amount routed to BCRF:

     1. swap-api.pump.fun/v1/coins/{mint}/creator-fees  names the coin's
        creators; the one with the trades behind it is the fee earner.
     2. swap-api.pump.fun/v1/creators/{creator}/fees?interval=5m  carries
        cumulativeCreatorFeeSOL on its last bucket — the running total,
        refreshed every five minutes.

   Checked against the coin page: it read 950.8801 SOL donated while the API
   returned 950.452289072, the gap being that five-minute bucket.

   Nothing needs configuring, and the number rises on its own with every trade.
   DONATED_SOL is only a fallback for if pump.fun is unreachable.

   Market data and the SOL price come from Dexscreener, with Binance as a
   second opinion on the price.
   ========================================================================== */

const TOKEN = 'AVBN6kXdaw27ySuvMevKYzNTL8d39b7sGQFDCmsvpump';
const PUMP_SWAP_API = 'https://swap-api.pump.fun/v1';

/* The fee-earning creator for $PINK. Resolved from the coin at runtime; this
   is the answer to fall back on if that lookup fails. */
const FALLBACK_CREATOR = 'GFkM7KiFUXj3LPUm5xpik5KjZGiwg2SPTB6p8kpWyNUG';

/* Last-resort figure for when pump.fun cannot be reached at all. */
function envNumber(name, fallback) {
  const raw = process.env[name];
  if (raw == null || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
const DONATED_FALLBACK = envNumber('DONATED_SOL', 0);

function json(res, status, body, cacheSeconds) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Cache-Control',
    cacheSeconds ? `public, s-maxage=${cacheSeconds}, stale-while-revalidate=900` : 'no-store'
  );
  res.end(JSON.stringify(body));
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'pinkcoin.fun tracker' },
  });
  if (!res.ok) throw new Error(url + ' -> ' + res.status);
  return res.json();
}

/* ------------------------------------------------------------- pump.fun */

/* Whichever creator has the trades behind it is the one earning the fees. */
async function resolveCreator() {
  try {
    const data = await getJson(`${PUMP_SWAP_API}/coins/${TOKEN}/creator-fees?interval=1d`);
    const creators = Array.isArray(data && data.creators) ? data.creators : [];
    if (!creators.length) return FALLBACK_CREATOR;

    const top = creators.reduce((best, c) => ((c.numTrades || 0) > (best.numTrades || 0) ? c : best));
    return top.creatorAddress || FALLBACK_CREATOR;
  } catch {
    return FALLBACK_CREATOR;
  }
}

async function donatedSol(creator) {
  /* five-minute buckets are the freshest the API offers; daily is the backstop
     for a creator with no recent trades, whose 5m window can come back empty */
  for (const interval of ['5m', '1d']) {
    try {
      const buckets = await getJson(`${PUMP_SWAP_API}/creators/${creator}/fees?interval=${interval}`);
      if (!Array.isArray(buckets) || !buckets.length) continue;

      const last = buckets[buckets.length - 1];
      const sol = Number(last && last.cumulativeCreatorFeeSOL);
      if (Number.isFinite(sol) && sol > 0) {
        return { sol, interval, bucket: last.bucket || null };
      }
    } catch {
      /* try the next interval */
    }
  }
  return null;
}

/* ---------------------------------------------------------------- market */

async function market() {
  const data = await getJson('https://api.dexscreener.com/latest/dex/tokens/' + TOKEN);
  const pairs = Array.isArray(data && data.pairs) ? data.pairs : [];
  if (!pairs.length) return null;

  /* the deepest pair is the one worth quoting */
  const pair = pairs.reduce((best, p) =>
    ((p.liquidity && p.liquidity.usd) || 0) > ((best.liquidity && best.liquidity.usd) || 0) ? p : best
  );

  const priceUsd = Number(pair.priceUsd) || null;
  const priceNative = Number(pair.priceNative) || null;

  return {
    pairAddress: pair.pairAddress || null,
    url: pair.url || null,
    priceUsd,
    marketCap: pair.marketCap || pair.fdv || null,
    liquidityUsd: (pair.liquidity && pair.liquidity.usd) || null,
    volume24h: (pair.volume && pair.volume.h24) || null,
    change24h: (pair.priceChange && pair.priceChange.h24) ?? null,
    /* $PINK is quoted in SOL, so the two prices hand us the SOL price free */
    solPrice: priceUsd && priceNative ? priceUsd / priceNative : null,
  };
}

async function solPriceFallback() {
  const data = await getJson('https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT');
  const price = Number(data && data.price);
  return price > 0 ? price : null;
}

/* --------------------------------------------------------------- handler */

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Method not allowed.' });
  }

  const creator = await resolveCreator();
  const [donated, quote] = await Promise.all([donatedSol(creator), market().catch(() => null)]);

  let solPrice = quote && quote.solPrice ? quote.solPrice : null;
  if (!solPrice) solPrice = await solPriceFallback().catch(() => null);

  const sol = donated ? donated.sol : DONATED_FALLBACK;

  return json(
    res,
    200,
    {
      donated: {
        sol,
        usd: solPrice ? sol * solPrice : null,
        source: donated ? 'pump.fun' : 'fallback',
        creator,
        /* the five-minute bucket the figure was read from */
        asOf: donated ? donated.bucket : null,
        interval: donated ? donated.interval : null,
      },
      market: quote,
      solPrice,
      updatedAt: new Date().toISOString(),
    },
    /* pump.fun moves the number every five minutes; a minute at the edge keeps
       the page feeling live without hammering them */
    60
  );
}
