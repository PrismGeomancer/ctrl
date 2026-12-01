/*
  CTRL config. Every link, button and address on the site reads from here. An empty field hides
  whatever depends on it. Never hard-code an address anywhere else.
  The keeper reads this same file, so the site and the autopilot always agree on the rule.
*/
window.CTRL = {
  ticker: '$CTRL',
  ca: '',            // $CTRL contract; empty hides the Contract button and the coin's own page link
  x: 'https://x.com/onCTRL_', telegram: '', repo: '', site: 'https://onctrl.fun',
  rpc: 'https://solana-rpc.publicnode.com', // browser-friendly public RPC (api.mainnet-beta returns 403 to browsers); a Helius URL is better
  heliusKey: '',     // optional; if set, rpc becomes https://mainnet.helius-rpc.com/?api-key=<key>
  platformId: '',    // CTRL's Raydium LaunchLab platform config (print it with: npm run setup-platform)
  autopilot: '',     // autopilot wallet public key (signs every catch)
  liveAt: '2026-12-01T09:42:50Z', // countdown in the launch dialog while platformId is empty; empty hides it
  memoPrefix: 'ctrl:catch',
  rule: { reserveBps: 100, triggerBps: 3000, spendBps: 2000, cooldownMin: 60, scanMin: 5 },

  // Metadata upload for the launch dialog. With pinUrl + pinToken set (Pinata JWT, scoped to pinning only),
  // the image and metadata JSON are pinned for the creator. Empty: the creator pastes an image URL and a
  // hosted metadata JSON URL instead (the dialog hands them the JSON to host). See README.
  pinUrl: '',        // e.g. 'https://api.pinata.cloud'
  pinToken: '',      // public in the bundle: use a key that can only pin
  pinGateway: 'https://gateway.pinata.cloud/ipfs/',

  // Raydium LaunchLab bonding-curve config to launch on (SOL, constant product). Empty = the one Raydium's
  // config list marks as curveType 0 with SOL as quote.
  launchConfigId: '',
  migrateType: 'cpmm' // what the curve graduates into. Raydium LaunchLab currently rejects 'amm' for new coins
};
