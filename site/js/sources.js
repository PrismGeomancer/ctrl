/*
  CTRL data sources. Read-only, keyless, plain fetch + JSON-RPC. Used by the site (window.CTRLSources)
  and by the keeper (require). Every function either returns real data or throws; nothing is invented.

  Verified against mainnet (see README):
  - LaunchLab program LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj, pool accounts are 429 bytes,
    platformId at byte 173, mintA at 205, mintB at 237, creator at 333 (Raydium SDK v2 LaunchpadPool layout).
  - https://launch-mint-v1.raydium.io/get/list?platformId=..&sort=new  (rows + nextPageId, honours platformId)
  - https://launch-mint-v1.raydium.io/get/by/mints?ids=..               (name, symbol, imgUrl, marketCap)
    Its volumeB is the LAST 24 HOURS only, so it is never used for reserves.
  - https://launch-history-v1.raydium.io/trade?poolId=..&limit=100      (curve trades newest first, amountB in SOL,
    next page with &nextPageKey=..). Lifetime curve volume = the sum over every page.
  - https://launch-history-v1.raydium.io/kline?poolId=..&interval=15m   (rows {t,o,h,l,c}, price in SOL)
  - GeckoTerminal OHLCV as fallback after a coin graduates.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rule.js'));
  else root.CTRLSources = factory(root.CTRLRule);
})(typeof self !== 'undefined' ? self : this, function (Rule) {
  'use strict';

  const LAUNCHLAB = 'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj';
  const SOL_MINT = 'So11111111111111111111111111111111111111112';
  const MEMO_PROGRAMS = ['MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo'];
  const POOL_SIZE = 429, OFF_PLATFORM = 173, OFF_MINT_A = 205, OFF_MINT_B = 237;
  const MINT_API = 'https://launch-mint-v1.raydium.io';
  const HIST_API = 'https://launch-history-v1.raydium.io';
  const GECKO = 'https://api.geckoterminal.com/api/v2/networks/solana';
  const LAMPORTS = 1e9;

  /* ---------- small utils ---------- */
  const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function b58(bytes) {
    let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
    let s = ''; while (n > 0n) { s = A58[Number(n % 58n)] + s; n /= 58n; }
    for (const b of bytes) { if (b !== 0) break; s = '1' + s; }
    return s;
  }
  function b64(str) {
    const bin = atob(str); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const u64 = (b, o) => { let v = 0n; for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]); return v; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function getJSON(url, { timeout = 15000, tries = 2 } = {}) {
    let last;
    for (let i = 0; i < tries; i++) {
      const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), timeout);
      try {
        const r = await fetch(url, { signal: ac.signal, headers: { accept: 'application/json' } });
        if (r.status === 429) { last = new Error('rate limited'); await sleep(800 * (i + 1)); continue; }
        if (!r.ok) throw new Error(`${r.status} ${url}`);
        return await r.json();
      } catch (e) { last = e; if (i < tries - 1) await sleep(400); }
      finally { clearTimeout(tm); }
    }
    throw last;
  }

  function rpcClient(url) {
    let id = 0;
    return async function rpc(method, params, { tries = 3 } = {}) {
      let last;
      for (let i = 0; i < tries; i++) {
        try {
          const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
          if (r.status === 429) { last = new Error('rpc rate limited'); await sleep(1000 * (i + 1)); continue; }
          const j = await r.json();
          if (j.error) throw new Error(`rpc ${method}: ${j.error.message || JSON.stringify(j.error)}`);
          return j.result;
        } catch (e) { last = e; await sleep(400 * (i + 1)); }
      }
      throw last;
    };
  }

  /* ---------- coins ---------- */
  function normRow(r) {
    return {
      mint: r.mint, poolId: r.poolId, name: r.name || '', symbol: r.symbol || '', image: r.imgUrl || '',
      marketCap: Number(r.marketCap) || 0, // USD, Raydium's own figure
      volumeLamports: null, // lifetime curve volume, filled in by curveVolume()
      quote: (r.mintB && (r.mintB.address || r.mintB)) || '',
      createdAt: Number(r.createAt) || 0, graduated: Number(r.finishingRate) >= 100, finishingRate: Number(r.finishingRate) || 0,
      metadataUrl: r.metadataUrl || '', creator: r.creator || '', platformId: (r.platformInfo && r.platformInfo.pubKey) || ''
    };
  }

  /* Every pool created with our platform, from Raydium's API (paged). */
  async function listCoinsApi(platformId, { maxPages = 20 } = {}) {
    const out = []; let next = '';
    for (let p = 0; p < maxPages; p++) {
      const url = `${MINT_API}/get/list?platformId=${platformId}&sort=new&size=100&mintType=default&includeNsfw=true${next ? `&nextPageId=${next}` : ''}`;
      const j = await getJSON(url);
      if (!j.success) throw new Error('raydium list: ' + (j.msg || 'failed'));
      const rows = (j.data && j.data.rows) || [];
      // the reserve is counted in SOL, so only SOL-quoted pools are CTRL coins
      rows.map(normRow).forEach(c => { if ((!c.platformId || c.platformId === platformId) && (!c.quote || c.quote === SOL_MINT)) out.push(c); });
      next = j.data && j.data.nextPageId;
      if (!next || !rows.length) break;
    }
    return out;
  }

  /* Same list straight from the chain: LaunchLab pools whose platformId is ours. */
  async function listPoolsRpc(rpc, platformId) {
    const res = await rpc('getProgramAccounts', [LAUNCHLAB, {
      encoding: 'base64', dataSlice: { offset: OFF_MINT_A, length: 64 },
      filters: [{ dataSize: POOL_SIZE }, { memcmp: { offset: OFF_PLATFORM, bytes: platformId } }]
    }]);
    return res.map(a => { const b = b64(a.account.data[0]); return { poolId: a.pubkey, mint: b58(b.slice(0, 32)), mintB: b58(b.slice(32, 64)) }; });
  }

  async function coinsByMints(mints) {
    const out = [];
    for (let i = 0; i < mints.length; i += 50) {
      const j = await getJSON(`${MINT_API}/get/by/mints?ids=${mints.slice(i, i + 50).join(',')}`);
      if (!j.success) throw new Error('raydium mints: ' + (j.msg || 'failed'));
      ((j.data && j.data.rows) || []).forEach(r => out.push(normRow(r)));
    }
    return out;
  }

  /* API first; if it fails, the chain decides which pools exist and the API only fills in names. */
  async function listCoins(rpc, platformId) {
    if (!platformId) return [];
    try { return await listCoinsApi(platformId); }
    catch (e) {
      const pools = (await listPoolsRpc(rpc, platformId)).filter(p => p.mintB === SOL_MINT);
      if (!pools.length) return [];
      let info = [];
      try { info = await coinsByMints(pools.map(p => p.mint)); } catch (_) { }
      const byMint = Object.fromEntries(info.map(c => [c.mint, c]));
      return pools.map(p => byMint[p.mint] || { mint: p.mint, poolId: p.poolId, name: '', symbol: '', image: '', marketCap: 0, volumeLamports: null, quote: SOL_MINT, createdAt: 0, graduated: false, finishingRate: 0, metadataUrl: '', creator: '', platformId });
    }
  }

  /* ---------- curve volume (for reserves) ---------- */
  /*
    Lifetime SOL volume on a coin's curve, in lamports. Walks the trade history newest first and stops at
    the newest trade already counted (cache), so later runs only read what is new. Returns null when the
    history could not be read to the end: a partial sum is never reported as the volume.
  */
  async function curveVolume(poolId, { cache, maxPages = 40 } = {}) {
    const known = cache && cache.get(poolId);
    const id = t => t.txid + ':' + t.amountB;
    let sum = 0n, key = '', newest = '';
    for (let p = 0; p < maxPages; p++) {
      const j = await getJSON(`${HIST_API}/trade?poolId=${poolId}&limit=100${key ? `&nextPageKey=${encodeURIComponent(key)}` : ''}`, { tries: 3 });
      if (!j.success) throw new Error('raydium trades: ' + (j.msg || 'failed'));
      const rows = (j.data && j.data.rows) || [];
      if (!newest && rows.length) newest = id(rows[0]);
      for (const t of rows) {
        if (known && known.newest === id(t)) {
          const total = sum + BigInt(known.lamports);
          cache.set(poolId, { newest, lamports: total.toString() });
          return total;
        }
        sum += BigInt(Math.round((Number(t.amountB) || 0) * LAMPORTS));
      }
      key = j.data && j.data.nextPageKey;
      if (!key || rows.length < 100) {
        if (cache) cache.set(poolId, { newest, lamports: sum.toString() });
        return sum;
      }
    }
    return null;
  }

  /* ---------- candles ---------- */
  async function candlesRaydium(poolId, nowSec) {
    const j = await getJSON(`${HIST_API}/kline?poolId=${poolId}&interval=15m&limit=300`);
    if (!j.success) throw new Error('raydium kline: ' + (j.msg || 'failed'));
    return Rule.cleanCandles((j.data && j.data.rows) || [], nowSec);
  }

  async function geckoPool(mint) {
    const j = await getJSON(`${GECKO}/tokens/${mint}/pools?page=1`);
    const p = (j.data || [])[0]; return p ? p.attributes.address : null;
  }
  async function candlesGecko(mint, nowSec) {
    const pool = await geckoPool(mint); if (!pool) return [];
    const j = await getJSON(`${GECKO}/pools/${pool}/ohlcv/minute?aggregate=15&limit=300&currency=token&token=base`);
    const list = (j.data && j.data.attributes && j.data.attributes.ohlcv_list) || [];
    return Rule.cleanCandles(list.map(([t, o, h, l, c]) => ({ t, o, h, l, c })), nowSec);
  }

  /*
    15-minute candles, oldest first. Raydium's own while the coin is on the curve; GeckoTerminal when the
    curve has no fresh candle (graduated coins). `unit` says what the price is quoted in.
  */
  async function candles(coin, nowSec = Math.floor(Date.now() / 1000)) {
    let k = [], src = 'raydium';
    try { k = await candlesRaydium(coin.poolId, nowSec); } catch (_) { k = []; }
    const fresh = k.length && nowSec - k[k.length - 1].t < 6 * 3600;
    // on the curve Raydium is authoritative (a quiet coin simply has no fresh candle)
    if (!k.length || (coin.graduated && !fresh)) {
      try { const g = await candlesGecko(coin.mint, nowSec); if (g.length) { k = g; src = 'geckoterminal'; } } catch (_) { }
    }
    return { candles: k, source: src, unit: 'SOL' };
  }

  /* ---------- mint facts ---------- */
  async function mintFacts(rpc, mint) {
    const r = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
    const info = r && r.value && r.value.data && r.value.data.parsed && r.value.data.parsed.info;
    if (!info) throw new Error('mint not found');
    return { mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority, supply: BigInt(info.supply), decimals: info.decimals };
  }

  /* ---------- catches (the flight log) ---------- */
  /*
    A catch counts only when one transaction, signed by the autopilot and without error, carries
    a valid ctrl:catch memo AND burns that same mint. Anything else is ignored.
  */
  function catchFromTx(tx, sig, autopilot) {
    if (!tx || !tx.meta || tx.meta.err) return null;
    const msg = tx.transaction.message;
    const signer = (msg.accountKeys || []).some(k => (k.pubkey || k) === autopilot && k.signer);
    if (!signer) return null;
    const ixs = [...msg.instructions];
    (tx.meta.innerInstructions || []).forEach(g => ixs.push(...g.instructions));
    let memo = null;
    for (const ix of ixs) {
      if (MEMO_PROGRAMS.includes(ix.programId) || ix.program === 'spl-memo') {
        const p = Rule.parseMemo(typeof ix.parsed === 'string' ? ix.parsed : '');
        if (p) { memo = p; break; }
      }
    }
    if (!memo) return null;
    let burned = 0n;
    for (const ix of ixs) {
      const p = ix.parsed;
      if (!p || (ix.program !== 'spl-token' && ix.program !== 'spl-token-2022')) continue;
      if ((p.type === 'burn' || p.type === 'burnChecked') && p.info && p.info.mint === memo.mint) {
        burned += BigInt(p.info.amount || (p.info.tokenAmount && p.info.tokenAmount.amount) || 0);
      }
    }
    if (burned <= 0n) return null;
    return { sig, mint: memo.mint, lamports: memo.lamports, drawdownBps: memo.drawdownBps, burned, time: (tx.blockTime || 0) * 1000 };
  }

  async function catches(rpc, autopilot, { maxPages = 30, cache } = {}) {
    if (!autopilot) return [];
    // the whole history: a missed old catch would make reserves look bigger than they are
    const sigs = []; let before, done = false;
    for (let p = 0; p < maxPages && !done; p++) {
      const page = await rpc('getSignaturesForAddress', [autopilot, before ? { limit: 1000, before } : { limit: 1000 }]);
      sigs.push(...page);
      done = page.length < 1000;
      if (page.length) before = page[page.length - 1].signature;
    }
    if (!done) throw new Error('flight log longer than this reader can page through');
    // the RPC hands back each tx's memo, so only memo-carrying, successful txs get fetched
    const cand = sigs.filter(s => !s.err && Rule.parseMemo(s.memo || ''));
    const out = [];
    for (const s of cand) {
      let c = cache && cache.get(s.signature);
      if (c === undefined) {
        const tx = await rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
        c = catchFromTx(tx, s.signature, autopilot);
        if (!tx) throw new Error('transaction not available yet'); // never skip a memo we could not check
        if (cache) cache.set(s.signature, c); // finalized history never changes
      }
      if (c) out.push(c);
    }
    return out.sort((a, b) => b.time - a.time);
  }

  async function solBalance(rpc, address) {
    const r = await rpc('getBalance', [address]);
    return BigInt(r.value);
  }

  /* Unclaimed platform fees still in LaunchLab: the platform vault (WSOL token account) */
  async function tokenBalance(rpc, address) {
    const r = await rpc('getAccountInfo', [address, { encoding: 'jsonParsed' }]);
    const a = r && r.value && r.value.data && r.value.data.parsed && r.value.data.parsed.info && r.value.data.parsed.info.tokenAmount;
    return a ? BigInt(a.amount) : 0n;
  }

  /* The pool's own unclaimed platform fee (u64 at byte 85 of the pool account). */
  async function poolPlatformFees(rpc, poolIds) {
    let sum = 0n;
    for (let i = 0; i < poolIds.length; i += 100) {
      const r = await rpc('getMultipleAccounts', [poolIds.slice(i, i + 100), { encoding: 'base64', dataSlice: { offset: 85, length: 8 } }]);
      (r.value || []).forEach(a => { if (a) sum += u64(b64(a.data[0]), 0); });
    }
    return sum;
  }

  return {
    LAUNCHLAB, SOL_MINT, LAMPORTS, b58, b64, rpcClient, getJSON, listCoins, listCoinsApi, listPoolsRpc, coinsByMints, curveVolume,
    candles, mintFacts, catchFromTx, catches, solBalance, tokenBalance, poolPlatformFees
  };
});
