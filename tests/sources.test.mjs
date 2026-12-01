import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../site/js/sources.js');

const AUTO = 'YvWXoyyRpD5fPVZHZV6SY8NS1nuTFmyewxudD3mwuE3', MINT = 'DPMqgJjmRqrV73js4NmrDQKTxYPVRaCq2tzaivgdiHLo';
const tx = ({ memo = `ctrl:catch:${MINT}:5000000:3200`, signer = true, err = null, burnMint = MINT, amount = '777' } = {}) => ({
  blockTime: 1800000000, meta: { err, innerInstructions: [] },
  transaction: { message: { accountKeys: [{ pubkey: AUTO, signer }], instructions: [
    { program: 'spl-memo', programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: memo },
    { program: 'spl-token', parsed: { type: 'burnChecked', info: { mint: burnMint, tokenAmount: { amount } } } }] } }
});

test('a catch needs memo + burn of the same mint, signed by the autopilot, without error', () => {
  const c = S.catchFromTx(tx(), 'sig1', AUTO);
  assert.equal(c.mint, MINT); assert.equal(c.lamports, 5000000n); assert.equal(c.burned, 777n); assert.equal(c.drawdownBps, 3200);
  assert.equal(S.catchFromTx(tx({ signer: false }), 's', AUTO), null);
  assert.equal(S.catchFromTx(tx({ err: { x: 1 } }), 's', AUTO), null);
  assert.equal(S.catchFromTx(tx({ burnMint: AUTO }), 's', AUTO), null);
  assert.equal(S.catchFromTx(tx({ memo: `ctrl:kaboom:${MINT}:5000000:3200` }), 's', AUTO), null);
  assert.equal(S.catchFromTx(null, 's', AUTO), null);
});

test('base58 round trip of a known key', () => {
  const bytes = Uint8Array.from(Buffer.from('BUFFER'.padEnd(32, '\0')));
  assert.match(S.b58(bytes), /^[1-9A-HJ-NP-Za-km-z]+$/);
  assert.equal(S.b58(new Uint8Array(32)), '1'.repeat(32));
});
