/* ============================================================================
   /api/tracker  —  live numbers for the donation tracker
   ----------------------------------------------------------------------------
   GET /api/tracker
     -> { donated, wallet, market, solPrice, updatedAt }

   The donated total is a SOL figure: the amount pump.fun reports as routed to
   BCRF through its charity feature. That number is not exposed by any public
   endpoint today — pump.fun's coin API carries `is_charity: true` and nothing
   else — so it is configured through DONATED_SOL and the handler keeps trying
   pump.fun in case the field ever appears.

   What IS live, every time this is called, is the price it is converted at.
   The USD figure on the page is the SOL total times the current SOL price, so
   it moves with the market exactly like the reference site's does.

   Also returned, all live and needing no keys:
     * the donation wallet's balance and transaction count (Solana RPC)
     * $PINK price, market cap, 24h volume and liquidity (Dexscreener)
   ========================================================================== */

const WALLET = 'EkUJG4ZVToqc4xwLUhnCBN8hzvet8NmhbDwna7d3PZk1';
const TOKEN = 'AVBN6kXdaw27ySuvMevKYzNTL8d39b7sGQFDCmsvpump';

/* publicnode answers happily and needs no key; api.mainnet-beta rate-limits
   almost immediately. SOLANA_RPC overrides it. */
const DEFAULT_RPC = 'https://solana-rpc.publicnode.com';
const LAMPORTS = 1e9;

/* the SOL total routed to BCRF so far — override in the environment as it grows */
const DONATED_SOL = Number(process.env.DONATED_SOL) > 0 ? Number(process.env.DONATED_SOL) : 754;

function json(res, status, body, cacheSeconds) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Cache-Control',
    cacheSeconds ? `public, s-maxage=${cacheSeconds}, stale-while-revalidate=900` : 'no-store'
  );
  res.end(JSON.stringify(body));
}

async function rpcCall(method, params) {
  const res = await fetch(process.env.SOLANA_RPC || DEFAULT_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error('rpc ' + res.status);
  const out = await res.json();
  if (out && out.error) throw new Error(out.error.message || 'rpc error');
  return out ? out.result : null;
}

/* ---------------------------------------------------------------- market */

async function market() {
  const res = await fetch('https://api.dexscreener.com/latest/dex/tokens/' + TOKEN, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error('dexscreener ' + res.status);

  const data = await res.json();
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

/* Second opinion on the SOL price, in case Dexscreener is unreachable or the
   pair goes thin enough to skew the implied rate. */
async function solPriceFallback() {
  const res = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT');
  if (!res.ok) throw new Error('binance ' + res.status);
  const data = await res.json();
  const price = Number(data && data.price);
  return price > 0 ? price : null;
}

/* ----------------------------------------------------------- pump.fun ---- */

/* pump.fun does not publish a donated total yet. If it ever starts, this picks
   it up without a redeploy; until then it returns null and DONATED_SOL stands. */
const DONATED_FIELDS = [
  'total_donated_sol',
  'donated_sol',
  'charity_donated_sol',
  'creator_rewards_donated',
  'total_donated',
];

async function pumpDonated() {
  const res = await fetch('https://frontend-api-v3.pump.fun/coins/' + TOKEN, {
    headers: { Accept: 'application/json', 'User-Agent': 'pinkcoin.fun tracker' },
  });
  if (!res.ok) throw new Error('pump ' + res.status);

  const coin = await res.json();
  for (const field of DONATED_FIELDS) {
    const value = Number(coin && coin[field]);
    if (Number.isFinite(value) && value > 0) return { sol: value, field };
  }
  return { sol: null, isCharity: Boolean(coin && coin.is_charity) };
}

/* --------------------------------------------------------------- handler */

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Method not allowed.' });
  }

  const [balance, signatures, quote, pump] = await Promise.all([
    rpcCall('getBalance', [WALLET]).catch(() => null),
    rpcCall('getSignaturesForAddress', [WALLET, { limit: 1000 }]).catch(() => null),
    market().catch(() => null),
    pumpDonated().catch(() => null),
  ]);

  let solPrice = quote && quote.solPrice ? quote.solPrice : null;
  if (!solPrice) solPrice = await solPriceFallback().catch(() => null);

  const reported = pump && pump.sol ? pump.sol : null;
  const sol = reported || DONATED_SOL;

  const lamports = balance && balance.value != null ? balance.value : null;
  const settled = Array.isArray(signatures) ? signatures.filter((s) => !s.err) : [];

  return json(
    res,
    200,
    {
      donated: {
        sol,
        usd: solPrice ? sol * solPrice : null,
        /* 'pump.fun' once the API starts publishing it, 'configured' until then */
        source: reported ? 'pump.fun' : 'configured',
        isCharity: pump ? pump.isCharity !== false : null,
      },
      wallet: {
        address: WALLET,
        sol: lamports != null ? lamports / LAMPORTS : null,
        usd: lamports != null && solPrice ? (lamports / LAMPORTS) * solPrice : null,
        transactions: settled.length,
        transactionsCapped: settled.length >= 1000,
      },
      market: quote,
      solPrice,
      updatedAt: new Date().toISOString(),
    },
    /* a minute at the edge: fresh enough to feel live, cheap enough to serve */
    60
  );
}
