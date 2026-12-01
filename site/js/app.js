/*
  CTRL app: live totals in the hero HUD, hash routes (#/coins, #/coin/<mint>, #/log, #/launch),
  config-driven links, toasts and the launch dialog. Read-only data comes from sources.js; the launch is a
  real Raydium LaunchLab transaction signed in the user's wallet. No private key is ever asked for.
*/
(() => {
  'use strict';
  const C = window.CTRL || {}, Rule = window.CTRLRule, Src = window.CTRLSources;
  const RULE = Object.assign({}, Rule.DEFAULT_RULE, C.rule || {});
  const RPC_URL = C.heliusKey ? `https://mainnet.helius-rpc.com/?api-key=${C.heliusKey}` : (C.rpc || 'https://solana-rpc.publicnode.com');
  // Raydium SDK + web3.js, bundled with the site (npm run build:vendor); loaded only when needed.
  // The path is relative to this script, so it works under any subpath.
  const loadChainKit = () => import('./vendor/launch.js');
  const DECIMALS = 6, LAUNCH_COST = 30000000n; // 0.03 SOL network fees and rent
  const MSG = {
    noCoins: 'No coins flying yet. Launch the first one.',
    noCatches: 'No cracks caught yet. The autopilot is watching.',
    notFound: "That coin isn't on CTRL.",
    rpcDown: "The chain isn't answering right now. Numbers will show when it does.",
    noWallet: 'Install Phantom, Solflare or Backpack to launch.',
    wrongNet: 'Switch your wallet to Solana mainnet.',
    name: 'Add a name.', ticker: 'Add a ticker.', image: 'Add an image.',
    taken: 'That ticker already flies on CTRL.',
    funds: 'Your wallet needs about 0.03 SOL plus your first buy.',
    notLive: ''
  };
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

  /* ---------- count real reads for the preloader ---------- */
  window.CTRL_READS = 0;
  const _fetch = window.fetch.bind(window);
  window.fetch = (...a) => _fetch(...a).then(r => { if (r.ok) window.CTRL_READS++; return r; });
  const rpc = Src.rpcClient(RPC_URL);

  /* ---------- formatting ---------- */
  function sol(l, dp = 2) { if (l == null) return '--'; const v = Number(BigInt(l)) / 1e9; return v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }) + ' SOL'; }
  function tokens(raw) { if (raw == null) return '--'; const v = Number(BigInt(raw)) / 10 ** DECIMALS; return v >= 1e6 ? (v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'M' : v.toLocaleString('en-US', { maximumFractionDigits: 0 }); }
  function price(p) { if (!(p > 0)) return '--'; if (p >= 1) return p.toFixed(4) + ' SOL'; const e = Math.floor(Math.log10(p)); return p.toFixed(Math.min(14, 3 - e)) + ' SOL'; }
  function usd(v) { if (!(v > 0)) return '--'; return '$' + (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v.toFixed(0)); }
  const pct = bps => bps == null ? '--' : '-' + (bps / 100).toFixed(1) + '%';
  const tick = s => '$' + String(s || '?').replace(/^\$+/, '');
  const short = a => a ? a.slice(0, 4) + '…' + a.slice(-4) : '';
  function ago(ms) { const s = Math.max(0, (Date.now() - ms) / 1000); if (s < 90) return Math.round(s) + 's ago'; if (s < 5400) return Math.round(s / 60) + ' min ago'; if (s < 129600) return Math.round(s / 3600) + 'h ago'; return new Date(ms).toISOString().slice(0, 10); }
  const solscan = (kind, id) => `https://solscan.io/${kind}/${id}`;

  /* ---------- toast ---------- */
  const toastEl = $('#toast'); let toastT;
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2600); }

  /* ---------- config-driven links ---------- */
  $$('[data-cfg]').forEach(li => { if (!C[li.dataset.cfg]) li.hidden = true; });
  $$('[data-link]').forEach(a => { const v = C[a.dataset.link]; if (v) a.href = v; });
  async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch (_) { prompt('Copy:', text); } }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy-ca]'); if (b && C.ca) { e.preventDefault(); copy(C.ca, 'Contract copied'); }
    const m = e.target.closest('[data-copy]'); if (m) { e.preventDefault(); copy(m.dataset.copy, 'Contract copied'); }
  });

  /* ---------- caches ---------- */
  const ser = v => JSON.stringify(v, (k, x) => typeof x === 'bigint' ? { $b: x.toString() } : x);
  const de = s => JSON.parse(s, (k, x) => x && typeof x === 'object' && '$b' in x ? BigInt(x.$b) : x);
  function sGet(k, maxAge) { try { const o = de(sessionStorage.getItem(k)); if (o && Date.now() - o.at < maxAge) return o.v; } catch (_) { } return undefined; }
  function sSet(k, v) { try { sessionStorage.setItem(k, ser({ at: Date.now(), v })); } catch (_) { } }
  const txCache = { // finalized catches never change, so they are kept for good
    get(sig) { try { const s = localStorage.getItem('ctrl:tx:' + sig); return s == null ? undefined : de(s); } catch (_) { return undefined; } },
    set(sig, v) { try { localStorage.setItem('ctrl:tx:' + sig, ser(v)); } catch (_) { } }
  };

  const inflight = {};
  function once(key, fn) { if (!inflight[key]) inflight[key] = fn().finally(() => setTimeout(() => delete inflight[key], 0)); return inflight[key]; }

  function getCoins(force) {
    if (!C.platformId) return Promise.resolve([]);
    const key = 'ctrl:coins:' + C.platformId;
    if (!force) { const c = sGet(key, 60000); if (c) return Promise.resolve(c); }
    return once('coins', async () => { const v = await Src.listCoins(rpc, C.platformId); sSet(key, v); return v; });
  }
  function getCatches(force) {
    if (!C.autopilot) return Promise.resolve([]);
    const key = 'ctrl:catches:' + C.autopilot;
    if (!force) { const c = sGet(key, 60000); if (c) return Promise.resolve(c); }
    return once('catches', async () => {
      // only catches for coins launched on CTRL count
      const v = await Src.catches(rpc, C.autopilot, { cache: txCache });
      sSet(key, v); return v;
    });
  }
  async function getCandles(coin) {
    const key = 'ctrl:k:' + coin.poolId, c = sGet(key, 60000); if (c) return c;
    const v = await Src.candles(coin); sSet(key, v); return v;
  }

  const volCache = {
    get(id) { try { return JSON.parse(localStorage.getItem('ctrl:vol:' + id)) || undefined; } catch (_) { return undefined; } },
    set(id, v) { try { localStorage.setItem('ctrl:vol:' + id, JSON.stringify(v)); } catch (_) { } }
  };
  function addVolumes(coins) {
    return once('vol', async () => {
      const out = {}, queue = coins.slice();
      const worker = async () => { while (queue.length) { const c = queue.shift(); try { out[c.mint] = await Src.curveVolume(c.poolId, { cache: volCache, maxPages: 300 }); } catch (_) { out[c.mint] = null; } } };
      await Promise.all([worker(), worker()]);
      return out;
    });
  }

  /* Coins, catches that belong to them, and each coin's reserve. A reserve that can't be computed is null. */
  async function state(force) {
    const [coins, all] = await Promise.all([getCoins(force), getCatches(force)]);
    const mints = new Set(coins.map(c => c.mint));
    const catches = all.filter(c => mints.has(c.mint));
    const sum = Rule.sumCatches(catches);
    const vols = await addVolumes(coins);
    let reserves = 0n;
    coins.forEach(c => {
      const s = sum.byMint[c.mint]; c.spent = s ? s.spent : 0n; c.burned = s ? s.burned : 0n; c.catchCount = s ? s.count : 0; c.lastCatch = s ? s.last : 0;
      c.volumeLamports = vols[c.mint] == null ? null : vols[c.mint];
      c.reserve = c.volumeLamports == null ? null : Rule.reserveLamports(c.volumeLamports, c.spent, RULE.reserveBps);
      reserves = reserves == null || c.reserve == null ? null : reserves + c.reserve;
    });
    return { coins, catches, sum, reserves };
  }

  /* ---------- hero HUD ---------- */
  async function hud() {
    const r = $('#hRes'), n = $('#hCoins'), k = $('#hCatch');
    if (!C.platformId) return; // pre-launch: the HUD keeps showing --
    try {
      const s = await state();
      n.textContent = String(s.coins.length).padStart(2, '0');
      if (C.autopilot) { r.textContent = sol(s.reserves); k.textContent = String(s.catches.length).padStart(2, '0'); }
    } catch (e) { [r, n, k].forEach(el => { el.textContent = '--'; el.title = MSG.rpcDown; }); }
  }

  /* ---------- router ---------- */
  const view = $('#view'), viewBody = $('#viewBody'); let pageTimer = null, lastNonLaunch = '';
  function showView(on) {
    view.hidden = !on; document.documentElement.classList.toggle('view-open', on);
    if (!on) { clearInterval(pageTimer); pageTimer = null; viewBody.innerHTML = ''; }
  }
  function route() {
    const h = location.hash || '';
    if (h === '#/launch') { openLaunch(); return; }
    if (dlg.open && h !== '#/launch') dlg.close();
    lastNonLaunch = h;
    clearInterval(pageTimer); pageTimer = null;
    let m;
    if (h === '#/coins') { showView(true); pageCoins(); }
    else if (h === '#/log') { showView(true); pageLog(); }
    else if ((m = /^#\/coin\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(h))) { showView(true); pageCoin(m[1]); }
    else if (h.startsWith('#/')) { showView(true); viewBody.innerHTML = `<section class="pg"><p class="pg-empty">${esc(MSG.notFound)}</p></section>`; }
    else {
      const wasOpen = !view.hidden; showView(false);
      if (wasOpen && h.length > 1) { const el = document.getElementById(h.slice(1)); if (el) el.scrollIntoView(); }
    }
    if (!view.hidden) { view.scrollTop = 0; viewBody.focus({ preventScroll: true }); }
  }
  addEventListener('hashchange', route);

  /* ---------- pages ---------- */
  function pill(st) {
    if (!st) return '<span class="pill">--</span>';
    if (st.key === 'cool') return `<span class="pill cool">Cooling down · ${st.minutes} min</span>`;
    if (st.key === 'armed') return '<span class="pill armed">Armed</span>';
    return '<span class="pill watch">Watching</span>';
  }
  const errBox = () => `<p class="pg-empty err-line">${esc(MSG.rpcDown)}</p>`;

  async function pageCoins() {
    viewBody.innerHTML = `<section class="pg"><div class="pg-head"><span class="mono br haze">Coins</span><h1 class="pg-h">Every coin on autopilot.</h1></div><div id="coinList"><p class="pg-empty mono">--</p></div></section>`;
    const box = $('#coinList');
    let s; try { s = await state(); } catch (e) { box.innerHTML = errBox(); return; }
    if (!s.coins.length) { box.innerHTML = `<div class="pg-empty"><p>${esc(MSG.noCoins)}</p><button class="btn" type="button" data-book>Launch a coin</button></div>`; return; }
    box.innerHTML = `<div class="ctable" role="table" aria-label="Coins">
      <div class="crow chead mono" role="row"><span role="columnheader">Coin</span><span role="columnheader">Market cap</span><span role="columnheader">From high</span><span role="columnheader">State</span><span role="columnheader">Reserve</span></div>
      ${s.coins.map(c => `<a class="crow" role="row" href="#/coin/${c.mint}" data-mint="${c.mint}">
        <span class="ccoin" role="cell">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" width="36" height="36">` : '<i class="noimg"></i>'}<span><b>${esc(c.name || short(c.mint))}</b><em class="mono">${esc(tick(c.symbol))}</em></span></span>
        <span role="cell" class="mono" data-l="Market cap">${usd(c.marketCap)}</span>
        <span role="cell" class="mono" data-k="dd" data-l="From high">--</span>
        <span role="cell" data-k="st">${pill(null)}</span>
        <span role="cell" class="mono" data-l="Reserve">${C.autopilot ? sol(c.reserve, 3) : '--'}</span></a>`).join('')}
    </div>`;
    // from-high and state need candles: fill them in as they arrive, a few at a time
    const queue = s.coins.slice(); const now = Math.floor(Date.now() / 1000);
    async function worker() {
      while (queue.length) {
        const c = queue.shift(); const row = $(`.crow[data-mint="${c.mint}"]`, box); if (!row) continue;
        try {
          const k = await getCandles(c); const last = k.candles[k.candles.length - 1]; const hi = Rule.high24(k.candles, now);
          const p = last ? last.c : 0;
          $('[data-k="dd"]', row).textContent = hi > 0 && p > 0 ? pct(Rule.drawdownBps(p, hi)) : '--';
          $('[data-k="st"]', row).innerHTML = hi > 0 ? pill(Rule.coinState({ price: p, high: hi, lastCatchMs: c.lastCatch, nowMs: Date.now(), rule: RULE })) : pill(null);
        } catch (_) { }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }

  async function pageCoin(mint) {
    viewBody.innerHTML = `<section class="pg"><p class="pg-empty mono">--</p></section>`;
    let s; try { s = await state(); } catch (e) { viewBody.innerHTML = `<section class="pg">${errBox()}</section>`; return; }
    const coin = s.coins.find(c => c.mint === mint);
    if (!coin) { viewBody.innerHTML = `<section class="pg"><p class="pg-empty">${esc(MSG.notFound)}</p></section>`; return; }
    const ray = `https://raydium.io/launchpad/token/?mint=${mint}`, jup = `https://jup.ag/swap/SOL-${mint}`;
    viewBody.innerHTML = `<section class="pg coin">
      <div class="coin-head">
        ${coin.image ? `<img src="${esc(coin.image)}" alt="" width="64" height="64">` : '<i class="noimg big"></i>'}
        <div><h1 class="pg-h">${esc(tick(coin.symbol))} <span class="haze">${esc(coin.name)}</span></h1>
          <p class="mono ca">${esc(mint)} <button type="button" class="linkbtn" data-copy="${esc(mint)}">copy</button></p></div>
        <span id="cState">${pill(null)}</span>
      </div>
      <div class="coin-grid">
        <div class="chart-box"><canvas id="coinCv" aria-label="15-minute candles with the 24h high and the trigger line" role="img"></canvas>
          <div class="chart-leg mono"><span><i class="lg-hi"></i>24h high</span><span><i class="lg-line"></i>Trigger line -30%</span><span><i class="lg-dot"></i>Catch</span><span id="cSrc" class="haze"></span></div></div>
        <dl class="readouts" id="cRead"></dl>
      </div>
      <div class="coin-foot">
        <div class="facts"><span class="mono br haze">Live from chain</span><ul id="cFacts" class="mono"><li>--</li></ul></div>
        <div class="trade"><a class="btn" href="${ray}" target="_blank" rel="noopener">Buy on Raydium</a><a class="btn btn-line" href="${jup}" target="_blank" rel="noopener">Trade on Jupiter</a></div>
      </div>
      <div class="coin-log"><span class="mono br haze">Catches</span><div id="cLog"></div></div>
    </section>`;
    // facts: only what the chain confirms
    Src.mintFacts(rpc, mint).then(f => {
      const li = [];
      if (f.mintAuthority === null) li.push('Mint authority: None');
      if (f.freezeAuthority === null) li.push('Freeze authority: None');
      li.push('Supply: ' + (Number(f.supply) / 10 ** f.decimals).toLocaleString('en-US'));
      $('#cFacts').innerHTML = li.map(x => `<li>${esc(x)}</li>`).join('');
    }).catch(() => { const el = $('#cFacts'); if (el) el.innerHTML = `<li>${esc(MSG.rpcDown)}</li>`; });

    const myCatches = s.catches.filter(c => c.mint === mint);
    $('#cLog').innerHTML = myCatches.length ? logTable(myCatches, s.coins, false) : `<p class="pg-empty">${esc(MSG.noCatches)}</p>`;

    async function refresh() {
      if (!$('#coinCv')) return;
      let k; try { k = await getCandles(coin); } catch (_) { k = { candles: [] }; }
      const now = Math.floor(Date.now() / 1000), cs = k.candles, last = cs[cs.length - 1];
      const p = last ? last.c : 0, hi = Rule.high24(cs, now), line = Rule.triggerLine(hi, RULE.triggerBps);
      const dd = hi > 0 && p > 0 ? Rule.drawdownBps(p, hi) : null;
      const st = hi > 0 ? Rule.coinState({ price: p, high: hi, lastCatchMs: coin.lastCatch, nowMs: Date.now(), rule: RULE }) : null;
      $('#cState').innerHTML = pill(st);
      const auto = !!C.autopilot;
      const rows = [['Price', price(p)], ['24h high', price(hi)], ['Trigger line', price(line)], ['From high', pct(dd)],
        ['Reserve', auto ? sol(coin.reserve, 3) : '--'], ['Next catch', auto && coin.reserve != null ? sol(Rule.spendLamports(coin.reserve, RULE.spendBps), 3) : '--'],
        ['Catches', auto ? String(coin.catchCount) : '--'], ['Burned', auto ? tokens(coin.burned) : '--']];
      $('#cRead').innerHTML = rows.map(([a, b]) => `<div><dt class="mono">${a}</dt><dd>${esc(b)}</dd></div>`).join('');
      $('#cSrc').textContent = cs.length ? `15m · ${k.source}` : 'No candles yet';
      drawChart($('#coinCv'), cs, hi, line, myCatches, now);
    }
    await refresh();
    pageTimer = setInterval(refresh, 60000);
    const ro = new ResizeObserver(() => { const cv = $('#coinCv'); if (cv && cv._last) drawChart(cv, ...cv._last); }); ro.observe($('#coinCv'));
  }

  function drawChart(cv, cs, hi, line, catches, now) {
    cv._last = [cs, hi, line, catches, now];
    const DPR = Math.min(devicePixelRatio || 1, 2), r = cv.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
    cv.width = Math.round(w * DPR); cv.height = Math.round(h * DPR);
    const x = cv.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); x.clearRect(0, 0, w, h);
    const MONO = '10px JetBrains Mono, ui-monospace, monospace'; x.font = MONO;
    const data = cs.filter(k => k.t >= now - 36 * 3600);
    if (!data.length) { x.fillStyle = '#7d8a91'; x.fillText('NO CANDLES IN THE LAST 36H', 16, h / 2); return; }
    let lo = Infinity, top = 0; data.forEach(k => { lo = Math.min(lo, k.l); top = Math.max(top, k.h); });
    if (line > 0) lo = Math.min(lo, line); if (hi > 0) top = Math.max(top, hi);
    const pad = (top - lo) * .08 || top * .05; lo -= pad; top += pad;
    const L = 8, R = w - 8, T = 14, B = h - 22, n = data.length, cw = (R - L) / Math.max(n, 1);
    const Y = v => B - (v - lo) / (top - lo) * (B - T);
    x.strokeStyle = 'rgba(29,42,49,.08)'; x.lineWidth = 1; for (let i = 1; i < 4; i++) { const yy = T + (B - T) * i / 4; x.beginPath(); x.moveTo(L, yy); x.lineTo(R, yy); x.stroke(); }
    data.forEach((k, i) => {
      const cx = L + cw * (i + .5), up = k.c >= k.o; x.strokeStyle = x.fillStyle = up ? '#1d2a31' : '#5fbfd0';
      x.beginPath(); x.moveTo(cx, Y(k.h)); x.lineTo(cx, Y(k.l)); x.stroke();
      const y0 = Y(Math.max(k.o, k.c)), y1 = Y(Math.min(k.o, k.c)); const bw = Math.max(1, cw * .62);
      if (up) x.strokeRect(cx - bw / 2, y0, bw, Math.max(1, y1 - y0)); else x.fillRect(cx - bw / 2, y0, bw, Math.max(1, y1 - y0));
    });
    if (hi > 0) { x.strokeStyle = '#1d2a31'; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(L, Y(hi)); x.lineTo(R, Y(hi)); x.stroke(); x.setLineDash([]); x.fillStyle = '#1d2a31'; x.fillText('24H HIGH', L + 4, Y(hi) - 5); }
    if (line > 0) { x.strokeStyle = '#5fbfd0'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(L, Y(line)); x.lineTo(R, Y(line)); x.stroke(); x.lineWidth = 1; x.fillStyle = '#0f7f92'; x.fillText('TRIGGER -30%', L + 4, Y(line) - 5); }
    catches.forEach(c => {
      const t = c.time / 1000; const i = data.findIndex(k => t >= k.t && t < k.t + 900); if (i < 0) return;
      const cx = L + cw * (i + .5), cy = Math.min(B + 10, Y(data[i].l) + 9);
      x.fillStyle = '#8fe3f0'; x.strokeStyle = '#1d2a31'; x.beginPath(); x.arc(cx, cy, 4, 0, 7); x.fill(); x.stroke();
    });
    x.fillStyle = '#7d8a91'; x.fillText('-36H', L, h - 6); const nw = 'NOW'; x.fillText(nw, R - x.measureText(nw).width, h - 6);
  }

  function logTable(list, coins, withCoin = true) {
    const sym = Object.fromEntries(coins.map(c => [c.mint, c.symbol]));
    return `<div class="ltable" role="table" aria-label="Catches">
      <div class="lrow lhead mono" role="row">${withCoin ? '<span>Coin</span>' : ''}<span>Drawdown</span><span>Spent</span><span>Burned</span><span>Time</span><span>Tx</span></div>
      ${list.map(c => `<div class="lrow mono" role="row">${withCoin ? `<span data-l="Coin"><a href="#/coin/${c.mint}">${esc(tick(sym[c.mint] || short(c.mint)))}</a></span>` : ''}
        <span data-l="Drawdown">${pct(c.drawdownBps)}</span><span data-l="Spent">${sol(c.lamports, 3)}</span><span data-l="Burned">${tokens(c.burned)}</span>
        <span data-l="Time">${ago(c.time)}</span><span data-l="Tx"><a href="${solscan('tx', c.sig)}" target="_blank" rel="noopener">${short(c.sig)} ↗</a></span></div>`).join('')}
    </div>`;
  }

  async function pageLog() {
    viewBody.innerHTML = `<section class="pg"><div class="pg-head"><span class="mono br haze">Flight log</span><h1 class="pg-h">Flight log</h1>
      <p class="pg-sub">Every catch is one public Solana transaction: the swap, the burn and the memo, together.</p></div>
      <dl class="totals" id="lTot">${['In reserves now', 'Spent on catches', 'Tokens burned', 'Catches'].map(t => `<div><dt class="mono">${t}</dt><dd>--</dd></div>`).join('')}</dl>
      <p class="proof mono" id="lProof">Reserves add up against the SOL the autopilot wallet holds plus the fees still in LaunchLab's vault.</p>
      <div id="lList"><p class="pg-empty mono">--</p></div></section>`;
    if (!C.platformId || !C.autopilot) { $('#lList').innerHTML = `<p class="pg-empty">${esc(MSG.noCatches)}</p>`; return; }
    let s; try { s = await state(); } catch (e) { $('#lList').innerHTML = errBox(); return; }
    let burned = 0n; s.catches.forEach(c => burned += c.burned);
    const vals = [sol(s.reserves, 3), sol(s.sum.spent, 3), tokens(burned), String(s.catches.length)];
    $$('#lTot dd').forEach((dd, i) => dd.textContent = vals[i]);
    $('#lList').innerHTML = s.catches.length ? logTable(s.catches, s.coins) : `<p class="pg-empty">${esc(MSG.noCatches)}</p>`;
    // proof of reserves: autopilot SOL + fees not yet claimed from LaunchLab
    if (s.reserves != null) try {
      const [bal, poolFees, vault] = await Promise.all([Src.solBalance(rpc, C.autopilot), Src.poolPlatformFees(rpc, s.coins.map(c => c.poolId)), platformVaultBalance().catch(() => null)]);
      const held = bal + poolFees + (vault || 0n);
      const ok = held >= s.reserves;
      const el = $('#lProof'); if (!el) return;
      el.innerHTML = `Reserves add up against the SOL the autopilot wallet holds plus the fees still in LaunchLab's vault.<br>
        <span>Autopilot wallet ${sol(bal, 3)}</span> · <span>Unclaimed in LaunchLab ${vault == null ? sol(poolFees, 3) + ' (vault unread)' : sol(poolFees + vault, 3)}</span> ·
        <b class="${ok ? 'is-ok' : 'is-short'}">Held ${sol(held, 3)} vs ${sol(s.reserves, 3)} in reserves</b>
        · <a href="${solscan('account', C.autopilot)}" target="_blank" rel="noopener">wallet ↗</a>`;
    } catch (_) { }
  }

  async function platformVaultBalance() {
    const web3 = await loadChainKit();
    const pid = new web3.PublicKey(C.platformId), mintB = new web3.PublicKey(Src.SOL_MINT);
    const [vault] = web3.PublicKey.findProgramAddressSync([pid.toBuffer(), mintB.toBuffer()], new web3.PublicKey(Src.LAUNCHLAB));
    return Src.tokenBalance(rpc, vault.toBase58());
  }

  /* ---------- launch dialog ---------- */
  const dlg = $('#dlg'), form = $('#form'), ok = $('#ok'), sendBtn = $('#sendBtn'), sendTxt = $('#sendTxt'), formErr = $('#formErr');
  const walletBtn = $('#walletBtn'), walletLine = $('#walletLine'), costLine = $('#costLine');
  const PIN = !!(C.pinUrl && C.pinToken);
  let wallet = null; // { provider, pubkey, name }

  if (!PIN) { form.imageFile.hidden = true; $('#metaField').hidden = false; }
  $$('[data-book]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); location.hash = '#/launch'; }));
  document.addEventListener('click', e => { const b = e.target.closest('#viewBody [data-book]'); if (b) location.hash = '#/launch'; });

  const liveAt = Date.parse(C.liveAt || '');
  if (!C.platformId && liveAt) {
    const tickDown = () => { const s = Math.max(0, Math.ceil((liveAt - Date.now()) / 1000)); $('#countdownTime').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
    tickDown(); setInterval(tickDown, 1000); $('#countdown').hidden = false;
  }

  function openLaunch() {
    window.CTRLSite && window.CTRLSite.setMenu(false);
    if (!dlg.open) {
      form.style.display = ''; ok.classList.remove('show'); $('#okRing').style.strokeDashoffset = 170;
      setBusy(false); formErr.textContent = C.platformId ? '' : MSG.notLive; sendBtn.disabled = !C.platformId;
      dlg.showModal(); setTimeout(() => form.name.focus(), 50);
    }
  }
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
  dlg.addEventListener('close', () => { if (location.hash === '#/launch') history.replaceState(null, '', lastNonLaunch || location.pathname + location.search); });

  function providers() {
    const out = [], w = window;
    if (w.phantom && w.phantom.solana && w.phantom.solana.isPhantom) out.push({ name: 'Phantom', p: w.phantom.solana });
    if (w.solflare && w.solflare.isSolflare) out.push({ name: 'Solflare', p: w.solflare });
    if (w.backpack && w.backpack.solana) out.push({ name: 'Backpack', p: w.backpack.solana });
    else if (w.backpack && w.backpack.connect) out.push({ name: 'Backpack', p: w.backpack });
    return out;
  }
  async function connect() {
    const list = providers();
    if (!list.length) { walletLine.textContent = MSG.noWallet; return null; }
    const pick = list[0];
    const res = await pick.p.connect();
    const pk = (res && res.publicKey) || pick.p.publicKey;
    if (!pk) throw new Error('no public key');
    wallet = { provider: pick.p, pubkey: pk.toString(), name: pick.name };
    walletLine.textContent = `${pick.name} · ${short(wallet.pubkey)}`; walletBtn.textContent = 'Disconnect';
    toast('Wallet connected'); return wallet;
  }
  walletBtn.addEventListener('click', async () => {
    if (wallet) { try { await wallet.provider.disconnect(); } catch (_) { } wallet = null; walletLine.textContent = 'Connect a wallet. Never paste a key.'; walletBtn.textContent = 'Connect wallet'; toast('Wallet disconnected'); return; }
    try { await connect(); } catch (e) { walletLine.textContent = 'Connect a wallet. Never paste a key.'; }
  });

  function buyLamports() {
    const raw = form.buy.value.trim().replace(',', '.'); if (!raw) return 0n;
    if (!/^\d+(\.\d{1,9})?$/.test(raw)) return null;
    const [a, b = ''] = raw.split('.'); return BigInt(a) * 1000000000n + BigInt((b + '000000000').slice(0, 9));
  }
  function updateCost() {
    const b = buyLamports();
    costLine.textContent = b && b > 0n ? `About ${sol(LAUNCH_COST + b, 3)} in total: 0.03 SOL in network fees and rent plus your ${sol(b, 3)} first buy.` : 'About 0.03 SOL in network fees and rent, plus your first buy.';
  }
  form.buy.addEventListener('input', updateCost);
  $$('.inp', form).forEach(i => i.addEventListener('input', () => { i.removeAttribute('aria-invalid'); const k = i.name === 'imageUrl' || i.name === 'imageFile' ? 'image' : i.name; const e = $(`[data-err="${k}"]`); if (e) e.textContent = ''; formErr.textContent = C.platformId ? '' : MSG.notLive; }));
  form.ticker.addEventListener('input', () => { const p = form.ticker.selectionStart; form.ticker.value = form.ticker.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); form.ticker.setSelectionRange(p, p); });

  function metadata(image) {
    const m = { name: form.name.value.trim(), symbol: form.ticker.value.trim(), description: form.description.value.trim(), image, showName: true, createdOn: C.site || undefined, ctrl: Rule.metadataBlock(RULE) };
    if (form.xlink.value.trim()) m.twitter = form.xlink.value.trim();
    if (form.website.value.trim()) m.website = form.website.value.trim();
    return m;
  }
  $('#metaDl').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(metadata(form.imageUrl.value.trim()), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'metadata.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  function setBusy(on, label) { sendBtn.classList.toggle('busy', on); sendBtn.disabled = on || !C.platformId; sendTxt.textContent = label || 'Sign and launch'; }
  function fieldErr(n, m) { const e = $(`[data-err="${n}"]`); if (e) e.textContent = m; const i = form[n === 'image' ? 'imageUrl' : n]; if (i) i.setAttribute('aria-invalid', !!m); return !!m; }

  async function pinFile(file) {
    const fd = new FormData(); fd.append('file', file);
    const r = await fetch(C.pinUrl.replace(/\/$/, '') + '/pinning/pinFileToIPFS', { method: 'POST', headers: { Authorization: 'Bearer ' + C.pinToken }, body: fd });
    if (!r.ok) throw new Error('image upload failed'); return C.pinGateway + (await r.json()).IpfsHash;
  }
  async function pinJSON(obj) {
    const r = await fetch(C.pinUrl.replace(/\/$/, '') + '/pinning/pinJSONToIPFS', { method: 'POST', headers: { Authorization: 'Bearer ' + C.pinToken, 'content-type': 'application/json' }, body: JSON.stringify({ pinataContent: obj, pinataMetadata: { name: obj.symbol + '.json' } }) });
    if (!r.ok) throw new Error('metadata upload failed'); return C.pinGateway + (await r.json()).IpfsHash;
  }

  form.addEventListener('submit', async e => {
    e.preventDefault(); if (!C.platformId) { formErr.textContent = MSG.notLive; return; }
    formErr.textContent = '';
    const name = form.name.value.trim(), ticker = form.ticker.value.trim();
    const file = PIN && form.imageFile.files[0], imgUrl = form.imageUrl.value.trim();
    let bad = false;
    bad = fieldErr('name', name ? '' : MSG.name) || bad;
    bad = fieldErr('ticker', ticker ? '' : MSG.ticker) || bad;
    bad = fieldErr('image', file || /^https?:\/\/\S+$/.test(imgUrl) ? '' : MSG.image) || bad;
    if (!PIN) bad = fieldErr('metaUrl', /^https?:\/\/\S+$/.test(form.metaUrl.value.trim()) ? '' : 'Add the metadata JSON URL.') || bad;
    const buy = buyLamports(); bad = fieldErr('buy', buy === null ? 'First buy is an amount of SOL, like 0.5.' : '') || bad;
    if (bad) { (form.querySelector('[aria-invalid=true]') || form.name).focus(); return; }

    setBusy(true, 'Checking…');
    try {
      // ticker must be new on CTRL (case-insensitive)
      let coins; try { coins = await getCoins(true); } catch (_) { throw new Error(MSG.rpcDown); }
      if (coins.some(c => (c.symbol || '').toLowerCase() === ticker.toLowerCase())) { setBusy(false); fieldErr('ticker', MSG.taken); form.ticker.focus(); return; }
      if (!wallet) { const w = await connect().catch(() => null); if (!w) throw new Error(providers().length ? 'Connect a wallet to launch.' : MSG.noWallet); }
      const bal = await Src.solBalance(rpc, wallet.pubkey);
      if (bal < LAUNCH_COST + buy) throw new Error(MSG.funds);

      // metadata: pinned for the creator, or their own hosted JSON, which must carry the CTRL rule
      let uri;
      if (PIN) { const image = file ? await pinFile(file) : imgUrl; uri = await pinJSON(metadata(image)); }
      else {
        uri = form.metaUrl.value.trim(); let m;
        try { m = await (await fetch(uri, { cache: 'no-store' })).json(); } catch (_) { throw new Error("Can't read that metadata URL. Check it opens in a browser and allows other sites to read it."); }
        if (!Rule.sameRule(m && m.ctrl, RULE)) throw new Error("That metadata doesn't carry the CTRL rule block. Download metadata.json above and host that file.");
        if ((m.symbol || '') !== ticker || (m.name || '') !== name) throw new Error('The name and ticker in the metadata must match the form.');
      }

      setBusy(true, 'Waiting for your wallet…');
      const kit = await loadChainKit(), sdk = kit, web3 = kit, BN = kit.BN;
      const connection = new web3.Connection(RPC_URL, 'confirmed');
      const owner = new web3.PublicKey(wallet.pubkey);
      const signAll = async txs => { const s = await wallet.provider.signAllTransactions(txs); setBusy(true, 'Sending…'); return s; };
      const raydium = await sdk.Raydium.load({ connection, owner, cluster: 'mainnet', disableLoadToken: true, disableFeatureCheck: true, signAllTransactions: signAll });
      let configId = C.launchConfigId;
      if (!configId) {
        const cfgs = await raydium.api.fetchLaunchConfigs();
        const c = cfgs.find(c => c.key.curveType === 0 && c.key.mintB === Src.SOL_MINT && (!c.key.requiresPlatformAuth || (c.key.platformIds || []).includes(C.platformId)));
        if (!c) throw new Error('No SOL launch config found on Raydium.'); configId = c.key.pubKey;
      }
      const mintKp = web3.Keypair.generate();
      const { execute } = await raydium.launchpad.createLaunchpad({
        programId: sdk.LAUNCHPAD_PROGRAM, mintA: mintKp.publicKey, decimals: DECIMALS, name, symbol: ticker, uri,
        migrateType: C.migrateType === 'amm' ? 'amm' : 'cpmm', configId: new web3.PublicKey(configId), platformId: new web3.PublicKey(C.platformId),
        txVersion: sdk.TxVersion.V0, slippage: new BN(100), buyAmount: new BN(buy.toString()), createOnly: buy === 0n,
        extraSigners: [mintKp], supply: new BN('1000000000000000') // 1,000,000,000 with 6 decimals
      });
      const res = await execute({ sequentially: true, skipPreflight: false });
      const ids = (res && (res.txIds || (res.txId ? [res.txId] : []))) || [];
      const sig = ids[ids.length - 1];
      setBusy(true, 'Confirming…');
      if (sig) { const st = await connection.confirmTransaction(sig, 'confirmed'); if (st.value && st.value.err) throw new Error('The transaction failed on chain.'); }

      const mint = mintKp.publicKey.toBase58();
      try { sessionStorage.removeItem('ctrl:coins:' + C.platformId); } catch (_) { }
      setBusy(false); form.reset(); updateCost(); form.style.display = 'none'; ok.classList.add('show');
      $('#okTxt').textContent = `$${ticker} is live on Raydium LaunchLab. Its autopilot is watching. Share the coin page and keep the transaction link.`;
      $('#okCoin').href = '#/coin/' + mint; $('#okTx').href = sig ? solscan('tx', sig) : solscan('token', mint);
      requestAnimationFrame(() => $('#okRing').style.strokeDashoffset = 0);
      toast('Coin launched. The autopilot is watching.');
    } catch (err) {
      setBusy(false);
      const m = String((err && err.message) || err);
      if (/reject|denied|cancel|declined/i.test(m) || (err && err.code === 4001)) { toast('Launch cancelled in your wallet'); return; }
      if (/network|cluster|genesis/i.test(m)) { formErr.textContent = MSG.wrongNet; return; }
      formErr.textContent = Object.values(MSG).includes(m) || m.length < 160 ? m : MSG.rpcDown;
    }
  });
  $('#okCoin').addEventListener('click', () => dlg.close());

  /* ---------- start ---------- */
  const qp = new URLSearchParams(location.search).get('c');
  if (qp && B58.test(qp)) history.replaceState(null, '', location.pathname + '#/coin/' + qp);
  route(); hud(); setInterval(hud, 60000);
})();
