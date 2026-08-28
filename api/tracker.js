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

/* An empty env var reads as 0 through Number(), which would silently wipe out
   a default, so blanks are treated as "not set". */
function envNumber(name, fallback) {
  const raw = process.env[name];
  if (raw == null || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/* SOL donated before this wallet started receiving, or routed to BCRF outside
   it. pump.fun reports 754 SOL donated in total, while this address has only
   ever received about 7.77 of that — the remainder is carried here so the page
   shows the published total while still rising on its own with every new
   deposit. Override with DONATED_SOL_OFFSET. */
const DONATED_OFFSET = envNumber('DONATED_SOL_OFFSET', 746.226118);

/* A hard floor, if you would rather pin the number than let it track the
   chain. The on-chain reading overtakes it by itself once it is larger. */
const DONATED_FLOOR = envNumber('DONATED_SOL', 0);

/* how much history the walk is willing to read before giving up on precision */
const MAX_SIGNATURES = 3000;
const SCAN_CONCURRENCY = 8;
const SCAN_BUDGET_MS = 20000;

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

/* --------------------------------------------------------- wallet history */

async function allSignatures() {
  const out = [];
  let before = null;

  while (out.length < MAX_SIGNATURES) {
    const options = { limit: 1000 };
    if (before) options.before = before;

    const page = await rpcCall('getSignaturesForAddress', [WALLET, options]);
    if (!Array.isArray(page) || !page.length) break;

    out.push(...page);
    if (page.length < 1000) break;
    before = page[page.length - 1].signature;
  }

  return out;
}

/* Walk the wallet's whole history and total what came in and what went back
   out. Balance deltas rather than parsed transfer instructions, so it counts
   every route in — plain transfers, program CPIs, all of it. The fee is added
   back when the wallet paid it, so network costs are not read as donations. */
async function walletFlows(signatures, startedAt) {
  const queue = signatures.filter((s) => !s.err).map((s) => s.signature);
  const total = queue.length;

  let received = 0;
  let sent = 0;
  let scanned = 0;
  let complete = true;

  async function worker() {
    while (queue.length) {
      if (Date.now() - startedAt > SCAN_BUDGET_MS) { complete = false; return; }

      const signature = queue.shift();
      let tx;
      try {
        tx = await rpcCall('getTransaction', [
          signature,
          { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
        ]);
      } catch {
        complete = false;
        continue;
      }

      /* a transaction the endpoint cannot serve would understate the total */
      if (!tx || !tx.meta || !tx.transaction) { complete = false; continue; }

      const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey));
      const index = keys.indexOf(WALLET);
      if (index < 0) { scanned++; continue; }

      let delta = tx.meta.postBalances[index] - tx.meta.preBalances[index];
      if (index === 0) delta += tx.meta.fee;
      if (delta > 0) received += delta;
      else sent += -delta;
      scanned++;
    }
  }

  await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, worker));

  return {
    complete: complete && scanned === total,
    received: received / LAMPORTS,
    sent: sent / LAMPORTS,
    transactions: total,
    scanned,
    capped: signatures.length >= MAX_SIGNATURES,
  };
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

  const startedAt = Date.now();

  const [balance, signatures, quote, pump] = await Promise.all([
    rpcCall('getBalance', [WALLET]).catch(() => null),
    allSignatures().catch(() => null),
    market().catch(() => null),
    pumpDonated().catch(() => null),
  ]);

  let solPrice = quote && quote.solPrice ? quote.solPrice : null;
  if (!solPrice) solPrice = await solPriceFallback().catch(() => null);

  const flows = Array.isArray(signatures)
    ? await walletFlows(signatures, startedAt).catch(() => null)
    : null;

  /* Three sources, in order of authority:
       1. a donated figure published by pump.fun, if it ever appears
       2. what the wallet has actually received, read off the chain, plus any
          offset for donations routed outside it
       3. the configured floor, which keeps the number honest until the
          on-chain reading overtakes it                                     */
  const reported = pump && pump.sol ? pump.sol : null;
  const onChain = flows && flows.complete ? DONATED_OFFSET + flows.received : null;

  let sol;
  let source;
  if (reported) {
    sol = reported;
    source = 'pump.fun';
  } else if (onChain != null && onChain >= DONATED_FLOOR) {
    sol = onChain;
    source = 'on-chain';
  } else {
    sol = DONATED_FLOOR;
    source = 'configured';
  }

  const lamports = balance && balance.value != null ? balance.value : null;

  return json(
    res,
    200,
    {
      donated: {
        sol,
        usd: solPrice ? sol * solPrice : null,
        source,
        floor: DONATED_FLOOR || null,
        offset: DONATED_OFFSET || null,
        onChain,
        isCharity: pump ? pump.isCharity !== false : null,
      },
      wallet: {
        address: WALLET,
        sol: lamports != null ? lamports / LAMPORTS : null,
        usd: lamports != null && solPrice ? (lamports / LAMPORTS) * solPrice : null,
        received: flows ? flows.received : null,
        sent: flows ? flows.sent : null,
        transactions: flows ? flows.transactions : null,
        /* false when the walk could not read every transaction, in which case
           the on-chain figure is not trusted for the headline */
        complete: flows ? flows.complete : null,
        historyCapped: flows ? flows.capped : null,
      },
      market: quote,
      solPrice,
      updatedAt: new Date().toISOString(),
    },
    /* a minute at the edge: fresh enough to feel live, cheap enough to serve */
    60
  );
}
