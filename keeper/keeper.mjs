/*
  CTRL autopilot keeper. A script that follows a fixed rule; run it every 5 minutes.

    npm run keeper -- --dry     print what it would do, send nothing (no key needed)
    npm run keeper              act (needs AUTOPILOT_KEYPAIR in the environment)

  Environment:
    AUTOPILOT_KEYPAIR   secret key of the autopilot wallet (JSON array or base58). Never commit it.
    RPC_URL             optional, overrides config.js
    DUST_SOL            skip coins whose reserve is below this (default 0.01)
    CLAIM_SOL           claim platform fees once this much is waiting (default 0.05)
    KEEP_SOL            never spend the wallet below this, for network fees and rent (default 0.02)
    SLIPPAGE_BPS        Jupiter slippage (default 100)
    JUPITER_API         default https://lite-api.jup.ag/swap/v1
    JUPITER_API_KEY     optional, sent as x-api-key
*/
import { createRequire } from 'node:module';
import { loadConfig, rpcUrl, keypairFromEnv } from './lib.mjs';

const require = createRequire(import.meta.url);
const Rule = require('../site/js/rule.js');
const Src = require('../site/js/sources.js');

const DRY = process.argv.includes('--dry');
const cfg = loadConfig();
const RULE = { ...Rule.DEFAULT_RULE, ...cfg.rule };
const URL_RPC = rpcUrl(cfg);
const lamports = (name, def) => BigInt(Math.round(Number(process.env[name] ?? def) * 1e9));
const DUST = lamports('DUST_SOL', 0.01), CLAIM_AT = lamports('CLAIM_SOL', 0.05), KEEP = lamports('KEEP_SOL', 0.02);
const SLIPPAGE = Number(process.env.SLIPPAGE_BPS || 100);
const JUP = (process.env.JUPITER_API || 'https://lite-api.jup.ag/swap/v1').replace(/\/$/, '');
const MAX_PRICE_OVER_LINE = 1.02; // do not buy if the live quote is already back above the line
const s = l => (Number(l) / 1e9).toFixed(4) + ' SOL';
const rpc = Src.rpcClient(URL_RPC);

async function jup(path, body) {
  const headers = { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...(process.env.JUPITER_API_KEY ? { 'x-api-key': process.env.JUPITER_API_KEY } : {}) };
  const r = await fetch(JUP + path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`jupiter ${r.status}: ${j.error || 'request failed'}`);
  return j;
}

const quoteFor = (mint, amount) => jup(`/quote?inputMint=${Src.SOL_MINT}&outputMint=${mint}&amount=${amount}&slippageBps=${SLIPPAGE}&swapMode=ExactIn&restrictIntermediateTokens=true`);

/* One transaction: swap through Jupiter + burn + memo. Simulated first, sent only if the simulation passes. */
async function doCatch(web3, spl, connection, kp, coin, d) {
  const mint = new web3.PublicKey(coin.mint);
  const mintAcc = await connection.getAccountInfo(mint);
  if (!mintAcc) throw new Error('mint account not found');
  const program = mintAcc.owner;
  const { decimals } = await spl.getMint(connection, mint, 'confirmed', program);

  const quote = await quoteFor(coin.mint, d.spend);
  const quotedPrice = (Number(d.spend) / 1e9) / (Number(quote.outAmount) / 10 ** decimals);
  if (quotedPrice > d.line * MAX_PRICE_OVER_LINE) return `skip: live quote ${quotedPrice.toExponential(3)} is back above the line ${d.line.toExponential(3)}`;

  const ata = spl.getAssociatedTokenAddressSync(mint, kp.publicKey, false, program);
  const ataInfo = await connection.getAccountInfo(ata);
  const leftover = ataInfo ? (await spl.getAccount(connection, ata, 'confirmed', program)).amount : 0n;
  // The swap output is only fixed once it lands. Burn the amount the swap guarantees, plus anything an
  // earlier catch received above its guarantee (that remainder is burned here).
  const burnAmount = BigInt(quote.otherAmountThreshold) + leftover;

  const sw = await jup('/swap-instructions', { quoteResponse: quote, userPublicKey: kp.publicKey.toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: false });
  const ix = i => new web3.TransactionInstruction({
    programId: new web3.PublicKey(i.programId),
    keys: i.accounts.map(a => ({ pubkey: new web3.PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(i.data, 'base64')
  });
  const tables = [];
  for (const a of sw.addressLookupTableAddresses || []) {
    const t = (await connection.getAddressLookupTable(new web3.PublicKey(a))).value; if (t) tables.push(t);
  }
  const memo = Rule.formatMemo(coin.mint, d.spend, d.drawdownBps);
  const priority = (sw.computeBudgetInstructions || []).map(ix).filter(i => i.data[0] === 3); // keep the price, set our own limit
  const build = async units => {
    const instructions = [
      web3.ComputeBudgetProgram.setComputeUnitLimit({ units }), ...priority,
      ...(sw.otherInstructions || []).map(ix), ...(sw.setupInstructions || []).map(ix), ix(sw.swapInstruction),
      ...(sw.cleanupInstruction ? [ix(sw.cleanupInstruction)] : []),
      spl.createBurnCheckedInstruction(ata, mint, kp.publicKey, burnAmount, decimals, [], program),
      new web3.TransactionInstruction({ programId: new web3.PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'), keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(memo, 'utf8') })
    ];
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    const tx = new web3.VersionedTransaction(new web3.TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message(tables));
    tx.sign([kp]);
    return { tx, blockhash, lastValidBlockHeight };
  };
  const probe = await build(1_400_000);
  const sim = await connection.simulateTransaction(probe.tx, { commitment: 'confirmed' });
  if (sim.value.err) return `skip: simulation failed ${JSON.stringify(sim.value.err)}`;
  const final = await build(Math.min(1_400_000, Math.ceil((sim.value.unitsConsumed || 600_000) * 1.2)));
  const check = await connection.simulateTransaction(final.tx, { commitment: 'confirmed' });
  if (check.value.err) return `skip: simulation failed ${JSON.stringify(check.value.err)}`;
  const sig = await connection.sendRawTransaction(final.tx.serialize(), { skipPreflight: false, maxRetries: 3 });
  const res = await connection.confirmTransaction({ signature: sig, blockhash: final.blockhash, lastValidBlockHeight: final.lastValidBlockHeight }, 'confirmed');
  if (res.value.err) throw new Error(`catch failed on chain: ${sig}`);
  return `caught: spent ${s(d.spend)}, burned ${burnAmount} raw units, tx ${sig}`;
}

/* Move waiting platform fees (platform vault and per-pool) into the autopilot wallet as SOL. */
async function claimFees(web3, spl, connection, kp, coins) {
  const sdk = await import('@raydium-io/raydium-sdk-v2');
  const platformId = new web3.PublicKey(cfg.platformId), wsol = spl.NATIVE_MINT;
  const vault = sdk.getPdaPlatformVault(sdk.LAUNCHPAD_PROGRAM, platformId, wsol).publicKey.toBase58();
  const inVault = await Src.tokenBalance(rpc, vault);
  const due = [];
  if (inVault >= CLAIM_AT) due.push({ kind: 'vault', amount: inVault });
  for (const c of coins) {
    const fee = await Src.poolPlatformFees(rpc, [c.poolId]);
    if (fee >= CLAIM_AT) due.push({ kind: 'pool', amount: fee, poolId: c.poolId });
  }
  if (!due.length) { console.log(`fees: nothing above ${s(CLAIM_AT)} to claim (vault ${s(inVault)})`); return; }
  if (DRY) { due.forEach(d => console.log(`fees: would claim ${s(d.amount)} from ${d.kind}${d.poolId ? ' ' + d.poolId : ''}`)); return; }
  const raydium = await sdk.Raydium.load({ connection, owner: kp, cluster: 'mainnet', disableLoadToken: true, disableFeatureCheck: true });
  for (const d of due) {
    try {
      const built = d.kind === 'vault'
        ? await raydium.launchpad.claimVaultPlatformFee({ platformId, mintB: wsol, claimFeeWallet: kp.publicKey, txVersion: sdk.TxVersion.V0 })
        : await raydium.launchpad.claimPlatformFee({ platformId, platformClaimFeeWallet: kp.publicKey, poolId: new web3.PublicKey(d.poolId), txVersion: sdk.TxVersion.V0 });
      const { txId } = await built.execute({ sendAndConfirm: true, skipPreflight: false });
      console.log(`fees: claimed ${s(d.amount)} from ${d.kind}, tx ${txId}`);
    } catch (e) { console.log(`fees: claim from ${d.kind} failed: ${e.message}`); }
  }
  // fees arrive as wrapped SOL: close the account so they become spendable SOL
  const ata = spl.getAssociatedTokenAddressSync(wsol, kp.publicKey);
  if (await connection.getAccountInfo(ata)) {
    const sig = await web3.sendAndConfirmTransaction(connection, new web3.Transaction().add(spl.createCloseAccountInstruction(ata, kp.publicKey, kp.publicKey)), [kp]);
    console.log(`fees: unwrapped to SOL, tx ${sig}`);
  }
}

async function main() {
  const now = () => Math.floor(Date.now() / 1000);
  console.log(`CTRL autopilot ${DRY ? '(dry run) ' : ''}${new Date().toISOString()}`);
  if (!cfg.platformId || !cfg.autopilot) {
    console.log('Nothing to do: set platformId and autopilot in site/js/config.js first (npm run setup-platform).');
    return;
  }
  const kp = keypairFromEnv('AUTOPILOT_KEYPAIR');
  if (!DRY) {
    if (!kp) throw new Error('AUTOPILOT_KEYPAIR is not set (use --dry to look without a key).');
    if (kp.publicKey.toBase58() !== cfg.autopilot) throw new Error(`AUTOPILOT_KEYPAIR is not the autopilot in config.js (${cfg.autopilot}).`);
  }
  const web3 = require('@solana/web3.js'), spl = require('@solana/spl-token');
  const connection = new web3.Connection(URL_RPC, 'confirmed');

  const coins = await Src.listCoins(rpc, cfg.platformId);
  console.log(`${coins.length} coin(s) on the platform`);
  if (!coins.length) return;

  try { await claimFees(web3, spl, connection, kp, coins); } catch (e) { console.log('fees: ' + e.message); }

  // reading the log must succeed: without it neither cooldowns nor reserves are known
  const mints = new Set(coins.map(c => c.mint));
  const catches = (await Src.catches(rpc, cfg.autopilot)).filter(c => mints.has(c.mint));
  const totals = Rule.sumCatches(catches);
  let spendable = (await Src.solBalance(rpc, cfg.autopilot)) - KEEP;

  let failed = 0;
  for (const coin of coins) {
    const tag = `$${coin.symbol || coin.mint.slice(0, 6)}`.padEnd(12);
    try {
      const k = await Src.candles(coin, now());
      const last = k.candles[k.candles.length - 1];
      const price = last ? last.c : 0;
      const mine = totals.byMint[coin.mint];
      const base = { candles: k.candles, price, nowSec: now(), lastCatchMs: mine ? mine.last : 0, rule: RULE, dustLamports: DUST };
      // cheap check first; the trade history is only walked for coins that could actually be caught
      const pre = Rule.decide({ ...base, reserve: 1n << 62n });
      if (pre.action !== 'catch') { console.log(`${tag} wait: ${pre.reason}`); continue; }
      const volume = await Src.curveVolume(coin.poolId, { maxPages: 2000 });
      if (volume == null) { console.log(`${tag} wait: trade history incomplete, reserve unknown`); continue; }
      const reserve = Rule.reserveLamports(volume, mine ? mine.spent : 0n, RULE.reserveBps);
      const d = Rule.decide({ ...base, reserve });
      if (d.action !== 'catch') { console.log(`${tag} wait: ${d.reason}`); continue; }
      if (d.spend > spendable) { console.log(`${tag} wait: needs ${s(d.spend)}, wallet can spare ${s(spendable > 0n ? spendable : 0n)}`); continue; }
      if (DRY) {
        let route = 'no Jupiter route';
        try { const q = await quoteFor(coin.mint, d.spend); route = `Jupiter quotes ${q.outAmount} raw units`; } catch (e) { route = e.message; }
        console.log(`${tag} would catch: ${d.reason}; reserve ${s(reserve)}, spend ${s(d.spend)}; ${route}`);
        spendable -= d.spend; continue;
      }
      const result = await doCatch(web3, spl, connection, kp, coin, d);
      if (result.startsWith('caught')) spendable -= d.spend;
      console.log(`${tag} ${result}`);
    } catch (e) { failed++; console.log(`${tag} error: ${e.message}`); }
  }
  if (failed) process.exitCode = 1;
}

main().catch(e => { console.error('keeper stopped:', e.message); process.exit(1); });
