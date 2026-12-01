import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../site/js/rule.js');

const MINT = 'DPMqgJjmRqrV73js4NmrDQKTxYPVRaCq2tzaivgdiHLo';
const NOW = 1_800_000_000;
const k = (ago, h, c = h) => ({ t: NOW - ago, o: c, h, l: Math.min(c, h), c });

test('24h high only counts candles that opened in the last 24h', () => {
  const cs = R.cleanCandles([k(90000, 50), k(3600, 10), k(900, 8)], NOW);
  assert.equal(R.high24(cs, NOW), 10);
  assert.equal(R.high24([], NOW), 0);
});

test('cleanCandles sorts, dedupes and drops junk and future candles', () => {
  const cs = R.cleanCandles([k(900, 2), k(1800, 3), k(900, 4), { t: NOW + 3600, o: 1, h: 9, l: 1, c: 1 }, { t: NOW, o: 'x', h: 1, l: 1, c: 1 }], NOW);
  assert.deepEqual(cs.map(c => c.h), [3, 4]);
});

test('trigger line sits 30% under the high', () => {
  assert.equal(R.triggerLine(10, 3000), 7);
  assert.equal(R.triggerLine(0, 3000), 0);
});

test('drawdown in basis points, never negative', () => {
  assert.equal(R.drawdownBps(7, 10), 3000);
  assert.equal(R.drawdownBps(12, 10), 0);
  assert.equal(R.drawdownBps(0, 10), 10000);
  assert.equal(R.drawdownBps(5, 0), 0);
});

test('armed exactly at -30%, not at -29.99%', () => {
  assert.equal(R.isArmed(7, 10, 3000), true);
  assert.equal(R.isArmed(7.001, 10, 3000), false);
  assert.equal(R.isArmed(1, 0, 3000), false);
});

test('spend is 20% of the reserve, floored to lamports', () => {
  assert.equal(R.spendLamports(1_000_000_000n, 2000), 200_000_000n);
  assert.equal(R.spendLamports(9n, 2000), 1n);
  assert.equal(R.spendLamports(0n, 2000), 0n);
  assert.equal(R.spendLamports(-5n, 2000), 0n);
});

test('cooldown: 60 minutes between catches', () => {
  const last = NOW * 1000;
  assert.equal(R.cooldownLeftMs(last, last + 59 * 60000, 60), 60000);
  assert.equal(R.cooldownLeftMs(last, last + 60 * 60000, 60), 0);
  assert.equal(R.cooldownLeftMs(0, last, 60), 0);
});

test('memo format and parse round-trip', () => {
  const m = R.formatMemo(MINT, 123456789n, 3412);
  assert.equal(m, `ctrl:catch:${MINT}:123456789:3412`);
  assert.deepEqual(R.parseMemo(m), { mint: MINT, lamports: 123456789n, drawdownBps: 3412 });
  // the RPC's getSignaturesForAddress form: "[len] memo"
  assert.deepEqual(R.parseMemo(`[${m.length}] ${m}`), { mint: MINT, lamports: 123456789n, drawdownBps: 3412 });
});

test('memo with a wrong prefix is rejected', () => {
  assert.equal(R.parseMemo(`ctrl:katch:${MINT}:1000:3000`), null);
  assert.equal(R.parseMemo(`xctrl:catch:${MINT}:1000:3000`), null);
  assert.equal(R.parseMemo(`CTRL:CATCH:${MINT}:1000:3000`), null);
  assert.equal(R.parseMemo(`ctrl:catch:${MINT}:1000:3000:extra`), null);
  assert.equal(R.parseMemo(`ctrl:catch:not-a-mint:1000:3000`), null);
  assert.equal(R.parseMemo(`ctrl:catch:${MINT}:0:3000`), null);
  assert.equal(R.parseMemo(`ctrl:catch:${MINT}:1000:10001`), null);
  assert.equal(R.parseMemo(null), null);
});

test('formatMemo refuses bad input', () => {
  assert.throws(() => R.formatMemo('nope', 1n, 3000));
  assert.throws(() => R.formatMemo(MINT, 0n, 3000));
  assert.throws(() => R.formatMemo(MINT, 1n, 3000.5));
});

test('reserve = 1% of curve volume minus SOL spent on catches, never below 0', () => {
  assert.equal(R.reserveFromVolume(100_000_000_000n, 100), 1_000_000_000n);
  assert.equal(R.reserveLamports(100_000_000_000n, 200_000_000n, 100), 800_000_000n);
  assert.equal(R.reserveLamports(100_000_000_000n, 5_000_000_000n, 100), 0n);
});

test('sumCatches totals per coin and overall', () => {
  const s = R.sumCatches([{ mint: 'A', lamports: 10n, burned: 5n, time: 1 }, { mint: 'A', lamports: 20n, burned: 7n, time: 3 }, { mint: 'B', lamports: 1n, burned: 1n, time: 2 }]);
  assert.equal(s.spent, 31n); assert.equal(s.count, 3);
  assert.deepEqual(s.byMint.A, { spent: 30n, burned: 12n, count: 2, last: 3 });
});

test('decide: waits above the line, in cooldown, under dust; catches otherwise', () => {
  const cs = R.cleanCandles([k(7200, 10), k(900, 7, 6.9)], NOW);
  const base = { candles: cs, price: 6.9, nowSec: NOW, reserve: 1_000_000_000n, lastCatchMs: 0, dustLamports: 10_000_000n };
  const d = R.decide(base);
  assert.equal(d.action, 'catch'); assert.equal(d.spend, 200_000_000n); assert.equal(d.drawdownBps, 3100); assert.equal(d.line, 7);
  assert.equal(R.decide({ ...base, price: 8 }).action, 'wait');
  assert.equal(R.decide({ ...base, lastCatchMs: (NOW - 1800) * 1000 }).action, 'wait');
  assert.equal(R.decide({ ...base, reserve: 1_000_000n }).action, 'wait');
  assert.equal(R.decide({ ...base, candles: [] }).action, 'wait');
});

test('metadata block matches the rule and is checked field by field', () => {
  const b = R.metadataBlock();
  assert.deepEqual(b, { version: 1, reserveBps: 100, triggerBps: 3000, spendBps: 2000, cooldownMin: 60 });
  assert.equal(R.sameRule(b), true);
  assert.equal(R.sameRule({ ...b, spendBps: 5000 }), false);
  assert.equal(R.sameRule(null), false);
});
