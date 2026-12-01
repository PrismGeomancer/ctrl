/*
  Creates CTRL's Raydium LaunchLab platform config: 1% platform fee, 0% creator fee, the autopilot wallet
  as fee receiver. Run once. DRY RUN BY DEFAULT.

    AUTOPILOT_PUBKEY=<pubkey> ADMIN_PUBKEY=<pubkey> npm run setup-platform            shows what would be created
    ADMIN_KEYPAIR=<secret> AUTOPILOT_PUBKEY=<pubkey> npm run setup-platform -- --send  creates it

  Fee rates are in millionths (SDK FEE_RATE_DENOMINATOR_VALUE = 1_000_000), so 1% = 10000.
  The platform id is derived from the admin wallet: one platform per admin.
*/
import { createRequire } from 'node:module';
import { loadConfig, rpcUrl, keypairFromEnv } from './lib.mjs';

const require = createRequire(import.meta.url);
const SEND = process.argv.includes('--send');
const cfg = loadConfig();
// Raydium CPMM fee config index 0 (0.25% trade fee) for coins that graduate into CPMM
const CP_CONFIG = process.env.CP_CONFIG_ID || 'D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2';

async function main() {
  const web3 = require('@solana/web3.js'), BN = require('bn.js');
  const sdk = await import('@raydium-io/raydium-sdk-v2');
  const admin = keypairFromEnv('ADMIN_KEYPAIR');
  const adminPk = admin ? admin.publicKey : (process.env.ADMIN_PUBKEY ? new web3.PublicKey(process.env.ADMIN_PUBKEY) : null);
  const autopilotStr = process.env.AUTOPILOT_PUBKEY || cfg.autopilot;
  if (!adminPk) throw new Error('Set ADMIN_KEYPAIR (to send) or ADMIN_PUBKEY (to preview).');
  if (!autopilotStr) throw new Error('Set AUTOPILOT_PUBKEY, or autopilot in site/js/config.js.');
  const autopilot = new web3.PublicKey(autopilotStr);
  const feeRate = new BN(Math.round((cfg.rule?.reserveBps ?? 100) * 100)); // bps → millionths
  const platformId = sdk.getPdaPlatformId(sdk.LAUNCHPAD_PROGRAM, adminPk).publicKey;
  const params = {
    platformAdmin: adminPk,
    platformClaimFeeWallet: autopilot,
    platformLockNftWallet: autopilot,
    platformVestingWallet: autopilot,
    transferFeeExtensionAuth: autopilot,
    cpConfigId: new web3.PublicKey(CP_CONFIG),
    // liquidity of a graduated CPMM pool: 100% burned, nothing to platform or creator
    migrateCpLockNftScale: { platformScale: new BN(0), creatorScale: new BN(0), burnScale: new BN(1_000_000) },
    creatorFeeRate: new BN(0),
    feeRate,
    name: 'CTRL',
    web: cfg.site || 'https://github.com',
    img: cfg.site ? cfg.site.replace(/\/?$/, '/') + 'img/logo-512.png' : 'https://github.com'
  };

  const connection = new web3.Connection(rpcUrl(cfg), 'confirmed');
  console.log('CTRL LaunchLab platform config');
  console.log('  program        ', sdk.LAUNCHPAD_PROGRAM.toBase58());
  console.log('  admin          ', adminPk.toBase58());
  console.log('  fee receiver   ', autopilot.toBase58(), '(autopilot)');
  console.log('  platform fee   ', feeRate.toString(), 'millionths =', feeRate.toNumber() / 10000, '%');
  console.log('  creator fee     0');
  console.log('  CPMM config    ', CP_CONFIG);
  console.log('  LP on migrate   100% burned');
  console.log('  platformId     ', platformId.toBase58());
  if (await connection.getAccountInfo(platformId)) { console.log('\nThis platform already exists. Put the platformId above into site/js/config.js.'); return; }
  if (!SEND) { console.log('\nDry run: nothing sent. Add --send (with ADMIN_KEYPAIR) to create it.'); return; }
  if (!admin) throw new Error('--send needs ADMIN_KEYPAIR.');
  const raydium = await sdk.Raydium.load({ connection, owner: admin, cluster: 'mainnet', disableLoadToken: true, disableFeatureCheck: true });
  const { execute } = await raydium.launchpad.createPlatformConfig({ ...params, txVersion: sdk.TxVersion.V0 });
  const { txId } = await execute({ sendAndConfirm: true, skipPreflight: false });
  console.log(`\nCreated. tx ${txId}\nPaste into site/js/config.js:\n  platformId: '${platformId.toBase58()}',\n  autopilot: '${autopilot.toBase58()}',`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
