// Shared by the keeper and the platform setup script. Secrets come from the environment only.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);

/* The site's own config.js, so the site and the autopilot can't disagree. */
export function loadConfig() {
  const window = {};
  vm.runInNewContext(readFileSync(new URL('../site/js/config.js', import.meta.url), 'utf8'), { window });
  return window.CTRL;
}

export function rpcUrl(cfg) {
  if (process.env.RPC_URL) return process.env.RPC_URL;
  if (cfg.heliusKey) return `https://mainnet.helius-rpc.com/?api-key=${cfg.heliusKey}`;
  return cfg.rpc || 'https://api.mainnet-beta.solana.com';
}

/* Accepts the solana-keygen JSON array or a base58 secret key. Never printed, never written. */
export function keypairFromEnv(name) {
  const raw = (process.env[name] || '').trim();
  if (!raw) return null;
  const { Keypair } = require('@solana/web3.js');
  try {
    if (raw.startsWith('[')) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    const bs58 = require('bs58');
    return Keypair.fromSecretKey((bs58.default || bs58).decode(raw));
  } catch {
    throw new Error(`${name} is set but is not a valid keypair (JSON array or base58).`);
  }
}
