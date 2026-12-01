/*
  CTRL rule math. One file, used by the site (window.CTRLRule), the keeper and the tests (require).
  Pure functions only: no network, no DOM. Lamports and token amounts are BigInt.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CTRLRule = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PREFIX = 'ctrl:catch';
  const BPS = 10000n;
  const DAY = 86400; // seconds
  const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

  const DEFAULT_RULE = Object.freeze({ reserveBps: 100, triggerBps: 3000, spendBps: 2000, cooldownMin: 60, scanMin: 5 });

  /* The block written into every coin's metadata JSON. */
  function metadataBlock(rule = DEFAULT_RULE) {
    return { version: 1, reserveBps: rule.reserveBps, triggerBps: rule.triggerBps, spendBps: rule.spendBps, cooldownMin: rule.cooldownMin };
  }
  function sameRule(block, rule = DEFAULT_RULE) {
    if (!block || typeof block !== 'object') return false;
    const want = metadataBlock(rule);
    return Object.keys(want).every(k => Number(block[k]) === want[k]);
  }

  /* Candles: [{ t (unix seconds, open time), o, h, l, c }]. Returns them sorted, deduped, finite. */
  function cleanCandles(rows, nowSec) {
    const seen = new Map();
    for (const r of rows || []) {
      const t = Number(r.t), o = Number(r.o), h = Number(r.h), l = Number(r.l), c = Number(r.c);
      if (![t, o, h, l, c].every(Number.isFinite) || h <= 0 || c <= 0) continue;
      if (nowSec != null && t > nowSec + 60) continue; // never trust candles from the future
      seen.set(t, { t, o, h, l, c });
    }
    return [...seen.values()].sort((a, b) => a.t - b.t);
  }

  /* Highest high of candles that opened within the last 24h. 0 when there are none. */
  function high24(candles, nowSec) {
    let hi = 0;
    for (const k of candles) if (k.t >= nowSec - DAY && k.t <= nowSec && k.h > hi) hi = k.h;
    return hi;
  }

  function triggerLine(high, triggerBps = DEFAULT_RULE.triggerBps) {
    if (!(high > 0)) return 0;
    return high * (1 - triggerBps / 10000);
  }

  /* How far price sits under high, in basis points (0..10000). Never negative. */
  function drawdownBps(price, high) {
    if (!(high > 0) || !(price >= 0)) return 0;
    if (price >= high) return 0;
    return Math.min(10000, Math.floor((1 - price / high) * 10000 + 1e-9));
  }

  /* Armed when the latest price is at least triggerBps under the 24h high. */
  function isArmed(price, high, triggerBps = DEFAULT_RULE.triggerBps) {
    return high > 0 && price > 0 && drawdownBps(price, high) >= triggerBps;
  }

  const big = v => (typeof v === 'bigint' ? v : BigInt(Math.trunc(Number(v) || 0)));

  /* 20% of the reserve, floored to whole lamports. */
  function spendLamports(reserveLamports, spendBps = DEFAULT_RULE.spendBps) {
    const r = big(reserveLamports);
    if (r <= 0n) return 0n;
    return (r * BigInt(spendBps)) / BPS;
  }

  /* 1% of curve volume, floored. */
  function reserveFromVolume(volumeLamports, reserveBps = DEFAULT_RULE.reserveBps) {
    const v = big(volumeLamports);
    if (v <= 0n) return 0n;
    return (v * BigInt(reserveBps)) / BPS;
  }

  /* What is left in a coin's reserve: its 1% of volume minus every lamport spent on its catches. */
  function reserveLamports(volumeLamports, spentLamports, reserveBps = DEFAULT_RULE.reserveBps) {
    const left = reserveFromVolume(volumeLamports, reserveBps) - big(spentLamports);
    return left > 0n ? left : 0n;
  }

  /* Milliseconds left before the coin may be caught again. 0 = free. */
  function cooldownLeftMs(lastCatchMs, nowMs, cooldownMin = DEFAULT_RULE.cooldownMin) {
    if (!lastCatchMs) return 0;
    const left = lastCatchMs + cooldownMin * 60000 - nowMs;
    return left > 0 ? left : 0;
  }

  /* ctrl:catch:<mint>:<lamports>:<drawdownBps> */
  function formatMemo(mint, lamports, ddBps) {
    const l = big(lamports), d = Number(ddBps);
    if (!B58.test(String(mint))) throw new Error('bad mint');
    if (l <= 0n) throw new Error('bad lamports');
    if (!Number.isInteger(d) || d < 0 || d > 10000) throw new Error('bad drawdown');
    return `${PREFIX}:${mint}:${l}:${d}`;
  }

  /* Returns { mint, lamports (BigInt), drawdownBps } or null. Accepts the RPC's "[len] memo" form too. */
  function parseMemo(raw) {
    if (typeof raw !== 'string') return null;
    // getSignaturesForAddress returns memos as "[70] ctrl:catch:..." and may join several with "; "
    const parts = raw.split(/;\s*/).map(s => s.replace(/^\[\d+\]\s*/, '').trim());
    for (const s of parts) {
      const m = /^ctrl:catch:([1-9A-HJ-NP-Za-km-z]{32,44}):(\d{1,20}):(\d{1,5})$/.exec(s);
      if (!m) continue;
      const lamports = BigInt(m[2]), dd = Number(m[3]);
      if (lamports <= 0n || dd > 10000) continue;
      return { mint: m[1], lamports, drawdownBps: dd };
    }
    return null;
  }

  /* Totals over verified catches: [{ mint, lamports, burned (BigInt), time }] */
  function sumCatches(catches) {
    const byMint = {};
    let spent = 0n, count = 0;
    for (const c of catches) {
      const m = byMint[c.mint] || (byMint[c.mint] = { spent: 0n, burned: 0n, count: 0, last: 0 });
      m.spent += big(c.lamports); m.burned += big(c.burned || 0n); m.count++; m.last = Math.max(m.last, c.time || 0);
      spent += big(c.lamports); count++;
    }
    return { spent, count, byMint };
  }

  /*
    The whole decision for one coin, exactly as the keeper runs it.
    in:  { candles, price, nowSec, reserve (lamports), lastCatchMs, rule, dustLamports }
    out: { action: 'wait' | 'catch', reason, high, line, drawdownBps, spend }
  */
  function decide({ candles, price, nowSec, reserve, lastCatchMs, rule = DEFAULT_RULE, dustLamports = 10000000n }) {
    const high = high24(candles, nowSec);
    const line = triggerLine(high, rule.triggerBps);
    const dd = drawdownBps(price, high);
    const out = { action: 'wait', reason: '', high, line, drawdownBps: dd, spend: 0n };
    if (!(high > 0) || !(price > 0)) { out.reason = 'no price data'; return out; }
    if (dd < rule.triggerBps) { out.reason = `above the line (${(dd / 100).toFixed(1)}% from high)`; return out; }
    const cd = cooldownLeftMs(lastCatchMs, nowSec * 1000, rule.cooldownMin);
    if (cd > 0) { out.reason = `cooling down, ${Math.ceil(cd / 60000)} min left`; return out; }
    const r = big(reserve);
    if (r < big(dustLamports)) { out.reason = 'reserve below dust minimum'; return out; }
    out.spend = spendLamports(r, rule.spendBps);
    if (out.spend <= 0n) { out.reason = 'nothing to spend'; return out; }
    out.action = 'catch'; out.reason = `armed at ${(dd / 100).toFixed(1)}% under the 24h high`;
    return out;
  }

  /* State pill for the coin page. */
  function coinState({ price, high, lastCatchMs, nowMs, rule = DEFAULT_RULE }) {
    const cd = cooldownLeftMs(lastCatchMs, nowMs, rule.cooldownMin);
    if (cd > 0) return { key: 'cool', minutes: Math.ceil(cd / 60000) };
    if (isArmed(price, high, rule.triggerBps)) return { key: 'armed' };
    return { key: 'watch' };
  }

  return {
    PREFIX, DEFAULT_RULE, metadataBlock, sameRule, cleanCandles, high24, triggerLine, drawdownBps, isArmed,
    spendLamports, reserveFromVolume, reserveLamports, cooldownLeftMs, formatMemo, parseMemo, sumCatches, decide, coinState
  };
});
