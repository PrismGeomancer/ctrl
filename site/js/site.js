/*
  CTRL template engine (from the Controller page): 3D projector, render registry, hero drone, the crack,
  the pilot radar, the rule arcs, coin-life point clouds, the flyable drone, the catch pipeline and the
  chart-as-ground terrain. Copy lives here and in index.html; live data and the launch live in app.js.
*/
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, eo = t => 1 - Math.pow(1 - t, 3);
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE = matchMedia('(pointer:fine)').matches;
  const INK = '#1d2a31', GL = '#8fe3f0', GL2 = '#5fbfd0', MONO = 'JetBrains Mono, ui-monospace, monospace';
  let VW = innerWidth, VH = innerHeight;
  addEventListener('resize', () => { VW = innerWidth; VH = innerHeight; }, { passive: true });

  function cv(c) {
    const r = c.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
    if (c._w !== w || c._h !== h) { c._w = w; c._h = h; c.width = Math.round(w * DPR); c.height = Math.round(h * DPR); }
    const x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); x.clearRect(0, 0, w, h); return [x, w, h];
  }
  function prog(sec) { const r = sec.getBoundingClientRect(); return clamp(-r.top / Math.max(1, r.height - VH)); }
  function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const rY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };
  const rX = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
  const rZ = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
  function camera(o) {
    const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(-o.pitch), sp = Math.sin(-o.pitch);
    return p => { const x1 = p[0] * cy + p[2] * sy, z1 = -p[0] * sy + p[2] * cy; const y2 = p[1] * cp - z1 * sp, z2 = p[1] * sp + z1 * cp; const z = z2 + o.dist, k = o.f / Math.max(.05, z); return [o.cx + x1 * k, o.cy - y2 * k, z, k]; };
  }

  /* ---------- render registry ---------- */
  const R = [], vis = new WeakMap();
  const io = new IntersectionObserver(es => es.forEach(e => vis.set(e.target, e.isIntersecting)), { rootMargin: '120px' });
  function reg(el, fn) { io.observe(el); R.push({ el, fn }); }

  /* ---------- drone model ---------- */
  const DRONE = (() => {
    const dots = [], lines = [], rings = [], lights = []; const G = 2.39996323;
    for (let i = 0; i < 240; i++) { const y = 1 - 2 * (i + .5) / 240, r = Math.sqrt(1 - y * y), th = i * G; dots.push([Math.cos(th) * r * .36, y * .11 + .03, Math.sin(th) * r * .27, 0]); }
    for (let i = 0; i < 70; i++) { const th = i * G, rr = Math.sqrt((i + .5) / 70); dots.push([Math.cos(th) * rr * .22, .15, Math.sin(th) * rr * .17, 0]); }
    for (let i = 0; i < 110; i++) { const y = 1 - 2 * (i + .5) / 110, r = Math.sqrt(1 - y * y), th = i * G; dots.push([Math.cos(th) * r * .1, -.17 + y * .09, .17 + Math.sin(th) * r * .1, 1]); }
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => {
      const ax = a * .72, az = b * .72;
      lines.push([[ax * .3, .03, az * .3], [ax, .05, az]], [[ax * .3, -.02, az * .3], [ax, .0, az]], [[ax, -.05, az], [ax, .1, az]]);
      for (let i = 0; i < 14; i++) { const th = i / 14 * Math.PI * 2; dots.push([ax + Math.cos(th) * .06, .02, az + Math.sin(th) * .06, 2]); }
      rings.push([ax, .11, az]); lights.push([ax, -.06, az, b > 0 ? 1 : 0]);
    });
    [-1, 1].forEach(s => { lines.push([[s * .17, -.08, -.1], [s * .25, -.33, -.13]], [[s * .17, -.08, .12], [s * .25, -.33, .15]], [[s * .25, -.33, -.32], [s * .25, -.33, .34]]); });
    return { dots, lines, rings, lights };
  })();

  function drawDrone(x, cam, o) {
    const S = o.s || 1, P0 = o.pos, a = o.alpha == null ? 1 : o.alpha;
    const cr = Math.cos(o.roll || 0), sr = Math.sin(o.roll || 0), ct = Math.cos(o.tilt || 0), st = Math.sin(o.tilt || 0), cy = Math.cos(o.yaw || 0), sy = Math.sin(o.yaw || 0);
    const tf = p => { let X = p[0] * cr - p[1] * sr, Y = p[0] * sr + p[1] * cr, Z = p[2]; const Y2 = Y * ct - Z * st, Z2 = Y * st + Z * ct; Y = Y2; Z = Z2; const X3 = X * cy + Z * sy, Z3 = -X * sy + Z * cy; return cam([X3 * S + P0[0], Y * S + P0[1], Z3 * S + P0[2]]); };
    x.lineCap = 'round';
    const spin = o.spin == null ? 1 : o.spin, t = o.t || 0;
    // rotor discs (back)
    for (const c of DRONE.rings) {
      x.beginPath(); for (let i = 0; i <= 40; i++) { const th = i / 40 * Math.PI * 2; const P = tf([c[0] + Math.cos(th) * .31, c[1], c[2] + Math.sin(th) * .31]); i ? x.lineTo(P[0], P[1]) : x.moveTo(P[0], P[1]); }
      if (spin > .05) { x.fillStyle = `rgba(143,227,240,${.13 * spin * a})`; x.fill(); }
      x.strokeStyle = `rgba(29,42,49,${.3 * a})`; x.lineWidth = 1; x.stroke();
    }
    x.strokeStyle = `rgba(29,42,49,${.85 * a})`; x.lineWidth = Math.max(1, 1.4 * Math.min(1.6, S)); x.beginPath();
    for (const [p, q] of DRONE.lines) { const A = tf(p), B = tf(q); x.moveTo(A[0], A[1]); x.lineTo(B[0], B[1]); } x.stroke();
    for (const d of DRONE.dots) {
      const P = tf(d); const rr = Math.max(.55, P[3] * .0085 * S); const dep = d[3] === 1 ? .95 : .55 + .35 * clamp((d[1] + .12) / .3);
      x.fillStyle = d[3] === 1 ? `rgba(29,42,49,${a})` : `rgba(29,42,49,${dep * a})`; x.fillRect(P[0] - rr, P[1] - rr, rr * 2, rr * 2);
    }
    const L = tf([0, -.17, .275]); const lr = Math.max(1.5, L[3] * .035 * S);
    const g = x.createRadialGradient(L[0], L[1], 0, L[0], L[1], lr * 3); g.addColorStop(0, `rgba(143,227,240,${a})`); g.addColorStop(1, 'rgba(143,227,240,0)');
    x.fillStyle = g; x.beginPath(); x.arc(L[0], L[1], lr * 3, 0, 7); x.fill(); x.fillStyle = `rgba(29,42,49,${a})`; x.beginPath(); x.arc(L[0], L[1], lr * .55, 0, 7); x.fill();
    // blades
    x.lineWidth = Math.max(1, 1.6 * Math.min(1.6, S));
    DRONE.rings.forEach((c, i) => {
      const ang = t * (2 + 38 * spin) * (i % 2 ? 1 : -1) + i; const dx = Math.cos(ang) * .29, dz = Math.sin(ang) * .29; const A = tf([c[0] + dx, c[1] + .01, c[2] + dz]), B = tf([c[0] - dx, c[1] + .01, c[2] - dz]);
      x.strokeStyle = `rgba(29,42,49,${(spin > .5 ? .45 : .9) * a})`; x.beginPath(); x.moveTo(A[0], A[1]); x.lineTo(B[0], B[1]); x.stroke();
    });
    if (o.lights) {
      const blink = .55 + .45 * Math.sin(t * 6); for (const l of DRONE.lights) {
        const P = tf(l); const r = Math.max(2, P[3] * .05 * S); const col = l[3] ? '143,227,240' : '255,255,255';
        const gg = x.createRadialGradient(P[0], P[1], 0, P[0], P[1], r * 2.2); gg.addColorStop(0, `rgba(${col},${blink * a})`); gg.addColorStop(1, `rgba(${col},0)`); x.fillStyle = gg; x.beginPath(); x.arc(P[0], P[1], r * 2.2, 0, 7); x.fill();
      }
    }
  }


  /* ---------- premium hero drone (shaded mesh) ---------- */
  const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const HMAT = {
    shell: { c: [232, 238, 241], a: .5, d: .55, s: .9, p: 70, r: .5 }, glass: { c: [20, 30, 36], a: .75, d: .2, s: 1.4, p: 120, r: .45 }, carbon: { c: [36, 46, 52], a: .6, d: .45, s: .6, p: 30, r: .2 },
    metal: { c: [150, 162, 168], a: .42, d: .68, s: 1.2, p: 48, r: .15 }, lens: { c: [10, 18, 24], a: .7, d: .15, s: 1.8, p: 160, r: .4 }, accent: { c: [143, 227, 240], e: 1 }, emis: { c: [175, 240, 250], e: 1 }
  };
  const HMOT = [[.72, .72], [.72, -.72], [-.72, .72], [-.72, -.72]];
  const HMESH = (() => {
    const T = []; const P = (a, b, c, n, m) => T.push({ a, b, c, n, m });
    function ell(c, r, su, sv, m) {
      for (let i = 0; i < sv; i++)for (let j = 0; j < su; j++) {
        const v0 = i / sv * Math.PI, v1 = (i + 1) / sv * Math.PI, u0 = j / su * Math.PI * 2, u1 = (j + 1) / su * Math.PI * 2;
        const pt = (u, v) => [c[0] + r[0] * Math.sin(v) * Math.cos(u), c[1] + r[1] * Math.cos(v), c[2] + r[2] * Math.sin(v) * Math.sin(u)]; const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
        const n = nrm([Math.sin(vm) * Math.cos(um) / r[0], Math.cos(vm) / r[1], Math.sin(vm) * Math.sin(um) / r[2]]); const mm = typeof m === 'function' ? m(um, vm) : m;
        const A = pt(u0, v0), B = pt(u1, v0), C = pt(u1, v1), D = pt(u0, v1); if (i > 0) P(A, B, C, n, mm); if (i < sv - 1) P(A, C, D, n, mm);
      }
    }
    function cyl(a, b, r0, r1, seg, m, capA, capB) {
      const w = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); const tt = Math.abs(w[1]) < .9 ? [0, 1, 0] : [1, 0, 0]; const u = nrm(crs(w, tt)), v = crs(w, u);
      const dir = k => { const an = k / seg * Math.PI * 2, c = Math.cos(an), s = Math.sin(an); return [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s]; };
      const at = (o, d, r) => [o[0] + d[0] * r, o[1] + d[1] * r, o[2] + d[2] * r];
      for (let k = 0; k < seg; k++) {
        const d0 = dir(k), d1 = dir(k + 1), dm = dir(k + .5); const p0 = at(a, d0, r0), p1 = at(a, d1, r0), q0 = at(b, d0, r1), q1 = at(b, d1, r1);
        P(p0, p1, q1, dm, m); P(p0, q1, q0, dm, m); if (capB) P(b, q0, q1, w, capB); if (capA) P(a, p1, p0, [-w[0], -w[1], -w[2]], capA);
      }
    }
    ell([0, .02, 0], [.38, .125, .33], 26, 16, (u, v) => Math.abs(v - 1.67) < .1 ? 'accent' : (v < .9 && Math.sin(u) > -.1) ? 'glass' : 'shell');
    ell([0, -.065, -.02], [.31, .055, .26], 22, 8, 'carbon');
    HMOT.forEach(([ax, az]) => {
      cyl([ax * .3, 0, az * .3], [ax, 0, az], .05, .032, 10, 'carbon');
      cyl([ax, -.055, az], [ax, .07, az], .086, .086, 14, 'metal', 'carbon', null); ell([ax, .07, az], [.082, .03, .082], 14, 5, 'metal');
      cyl([ax, .004, az], [ax, .02, az], .09, .09, 14, 'accent'); cyl([ax, .09, az], [ax, .125, az], .016, .016, 8, 'metal', null, 'metal');
    });
    cyl([0, -.08, .17], [0, -.13, .19], .03, .03, 10, 'carbon');
    [-1, 1].forEach(sx => { cyl([sx * .115, -.115, .2], [sx * .115, -.19, .2], .013, .013, 6, 'metal'); cyl([sx * .1, -.19, .2], [sx * .125, -.19, .2], .03, .03, 12, 'metal', 'metal', 'metal'); });
    ell([0, -.19, .2], [.1, .095, .1], 16, 10, 'carbon');
    cyl([0, -.19, .255], [0, -.19, .305], .066, .06, 20, 'metal', null, 'lens');
    cyl([0, -.19, .305], [0, -.19, .311], .03, .03, 14, 'emis', null, 'emis');
    [-1, 1].forEach(sx => {
      cyl([sx * .17, -.09, -.11], [sx * .25, -.335, -.14], .016, .013, 6, 'carbon'); cyl([sx * .17, -.09, .12], [sx * .25, -.335, .16], .016, .013, 6, 'carbon');
      cyl([sx * .25, -.34, -.32], [sx * .25, -.34, .34], .018, .018, 8, 'carbon', 'carbon', 'carbon');
    });
    cyl([0, .13, -.13], [0, .2, -.13], .012, .012, 8, 'carbon'); ell([0, .205, -.13], [.055, .016, .055], 14, 5, 'shell');
    return T;
  })();
  const LT = nrm([-.45, .82, -.38]);
  function droneXf(o) {
    const S = o.s || 1, P0 = o.pos, cr = Math.cos(o.roll || 0), sr = Math.sin(o.roll || 0), ct = Math.cos(o.tilt || 0), st = Math.sin(o.tilt || 0), cy = Math.cos(o.yaw || 0), sy = Math.sin(o.yaw || 0);
    const R = p => { const X = p[0] * cr - p[1] * sr, Y = p[0] * sr + p[1] * cr, Z = p[2]; const Y2 = Y * ct - Z * st, Z2 = Y * st + Z * ct; return [X * cy + Z2 * sy, Y2, -X * sy + Z2 * cy]; };
    const f = p => { const q = R(p); return [q[0] * S + P0[0], q[1] * S + P0[1], q[2] * S + P0[2]]; }; f.rot = R; return f;
  }
  function heroDroneDraw(x, cp, o, t) {
    const W = droneXf(o); const cyw = Math.cos(cp.yaw), syw = Math.sin(cp.yaw), cpp = Math.cos(-cp.pitch), spp = Math.sin(-cp.pitch);
    const C = p => { const x1 = p[0] * cyw + p[2] * syw, z1 = -p[0] * syw + p[2] * cyw; return [x1, p[1] * cpp - z1 * spp, p[1] * spp + z1 * cpp]; };
    const Pj = q => { const k = cp.f / (q[2] + cp.dist); return [cp.cx + q[0] * k, cp.cy - q[1] * k, k]; };
    const list = []; let b0 = 1e9, b1 = 1e9, b2 = -1e9, b3 = -1e9;
    for (const T of HMESH) {
      const a = C(W(T.a)), b = C(W(T.b)), c = C(W(T.c)); const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3, mz = (a[2] + b[2] + c[2]) / 3 + cp.dist;
      const n = C(W.rot(T.n)); const vl = Math.hypot(mx, my, mz); const V = [-mx / vl, -my / vl, -mz / vl]; const ndv = n[0] * V[0] + n[1] * V[1] + n[2] * V[2]; if (ndv <= 0) continue;
      const M = HMAT[T.m]; let r, g, bl;
      if (M.e) { const pu = .88 + .12 * Math.sin(t * 3); r = M.c[0] * pu; g = M.c[1] * pu; bl = M.c[2] * pu; }
      else {
        const d = Math.max(0, n[0] * LT[0] + n[1] * LT[1] + n[2] * LT[2]); const H = nrm([LT[0] + V[0], LT[1] + V[1], LT[2] + V[2]]); const sp = Math.pow(Math.max(0, n[0] * H[0] + n[1] * H[1] + n[2] * H[2]), M.p) * M.s;
        const rim = Math.pow(1 - ndv, 3) * M.r, bo = Math.max(0, -n[1]) * .25, k = M.a + M.d * d;
        r = M.c[0] * k + 255 * sp + 120 * rim + 50 * bo; g = M.c[1] * k + 255 * sp + 205 * rim + 140 * bo; bl = M.c[2] * k + 255 * sp + 222 * rim + 160 * bo;
      }
      const A = Pj(a), B = Pj(b), Cc = Pj(c);
      for (const q of [A, B, Cc]) { if (q[0] < b0) b0 = q[0]; if (q[1] < b1) b1 = q[1]; if (q[0] > b2) b2 = q[0]; if (q[1] > b3) b3 = q[1]; }
      list.push([mz, A, B, Cc, `rgb(${r > 255 ? 255 : r | 0},${g > 255 ? 255 : g | 0},${bl > 255 ? 255 : bl | 0})`]);
    }
    list.sort((p, q) => q[0] - p[0]); x.lineJoin = 'round'; x.lineWidth = .7;
    for (const L of list) { x.fillStyle = x.strokeStyle = L[4]; x.beginPath(); x.moveTo(L[1][0], L[1][1]); x.lineTo(L[2][0], L[2][1]); x.lineTo(L[3][0], L[3][1]); x.closePath(); x.fill(); x.stroke(); }
    HMOT.forEach(([ax, az], i) => {
      const h0 = Pj(C(W([ax, .128, az]))), ex = Pj(C(W([ax + .31, .128, az]))), ez = Pj(C(W([ax, .128, az + .31]))); const dirn = i % 2 ? 1 : -1;
      x.save(); x.transform(ex[0] - h0[0], ex[1] - h0[1], ez[0] - h0[0], ez[1] - h0[1], h0[0], h0[1]);
      const gr = x.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.55, 'rgba(225,242,246,.10)'); gr.addColorStop(.9, 'rgba(143,227,240,.24)'); gr.addColorStop(.965, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(143,227,240,0)');
      x.fillStyle = gr; x.beginPath(); x.arc(0, 0, 1, 0, 7); x.fill();
      const ang = t * 24 * dirn + i * 1.3;
      for (let k = 0; k < 10; k++) {
        x.save(); x.rotate(ang - dirn * k * .065); x.fillStyle = `rgba(29,42,49,${.5 * Math.pow(1 - k / 10, 1.8)})`;
        for (let bb = 0; bb < 2; bb++) { if (bb) x.rotate(Math.PI); x.beginPath(); x.moveTo(.1, -.055); x.quadraticCurveTo(.6, -.09, .97, -.012); x.lineTo(.97, .018); x.quadraticCurveTo(.55, .05, .1, .05); x.closePath(); x.fill(); }
        x.restore();
      }
      const hg2 = x.createRadialGradient(-.03, -.03, 0, 0, 0, .11); hg2.addColorStop(0, '#c9d3d8'); hg2.addColorStop(1, '#1d2a31'); x.fillStyle = hg2; x.beginPath(); x.arc(0, 0, .11, 0, 7); x.fill();
      x.restore();
    });
    x.save(); x.globalCompositeOperation = 'lighter';
    const glow = (p, rr, col, al) => { const g = x.createRadialGradient(p[0], p[1], 0, p[0], p[1], rr); g.addColorStop(0, `rgba(${col},${al})`); g.addColorStop(.25, `rgba(${col},${al * .45})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.beginPath(); x.arc(p[0], p[1], rr, 0, 7); x.fill(); };
    HMOT.forEach(([ax, az]) => { const p = Pj(C(W([ax, -.065, az]))); const front = az > 0; const st = front ? .85 + .15 * Math.sin(t * 2) : (Math.sin(t * 4.4) > .93 ? 1 : .25); glow(p, p[2] * .16 * (o.s || 1), front ? '143,227,240' : '255,226,206', st); });
    const lp = Pj(C(W([0, -.19, .312]))); glow(lp, lp[2] * .22 * (o.s || 1) * (1 + .08 * Math.sin(t * 5)), '143,227,240', .95);
    x.restore();
    return [b0, b1, b2, b3];
  }

  /* ---------- preloader ---------- */
  const pre = $('#pre'), preCv = $('#preCv'), prePct = $('#prePct'), preStage = $('#preStage'), preIdx = $('#preIdx'), prePts = $('#prePts'), preBar = $('#preBar');
  const STG = ['Reading the chain', 'Checking mint and freeze authority', 'Loading every reserve', 'Autopilot engaged'];
  const FIB = []; for (let i = 0; i < 1200; i++) { const y = 1 - 2 * (i + .5) / 1200, r = Math.sqrt(1 - y * y), th = i * 2.39996323; FIB.push([Math.cos(th) * r, y, Math.sin(th) * r]); }
  const FIBO = FIB.map((_, i) => i).sort((a, b) => FIB[b][1] - FIB[a][1]);
  const preStart = performance.now(), PRE_DUR = RM ? 500 : 2800;
  function preFrame(now) {
    const t = now / 1000, p = clamp((now - preStart) / PRE_DUR), e = ease(p);
    const [x, w, h] = cv(preCv); const Rr = Math.min(w, h) * .4; const cam = camera({ cx: w / 2, cy: h / 2, f: Rr * 3.2, dist: 3.2, yaw: t * .55, pitch: .32 });
    const band = 1 - 2 * e; const n = Math.floor(FIBO.length * Math.min(1, e * 1.08));
    for (let k = 0; k < n; k++) {
      const q = FIB[FIBO[k]]; const P = cam(q); const d = clamp((4.2 - P[2]) / 2); const near = Math.abs(q[1] - band) < .06;
      x.fillStyle = near ? GL2 : `rgba(29,42,49,${.12 + .62 * d})`; const s = near ? 2.4 : .9 + d * 1.3; x.fillRect(P[0] - s / 2, P[1] - s / 2, s, s);
    }
    x.strokeStyle = 'rgba(95,191,208,.5)'; x.lineWidth = 1; x.beginPath(); x.ellipse(w / 2, h / 2 - band * Rr * .95, Rr * Math.sqrt(Math.max(0, 1 - band * band)), Rr * Math.sqrt(Math.max(0, 1 - band * band)) * .3, 0, 0, 7); x.stroke();
    prePct.textContent = Math.round(e * 100); const si = Math.min(3, Math.floor(e * 4));
    if (preStage._i !== si) { preStage._i = si; preStage.textContent = STG[si]; preStage.classList.remove('fx'); void preStage.offsetWidth; preStage.classList.add('fx'); preIdx.textContent = '0' + (si + 1) + ' / 04'; }
    prePts.textContent = (window.CTRL_READS || 0).toLocaleString('en-US'); preBar.style.transform = `scaleX(${e})`;
    if (p < 1) requestAnimationFrame(preFrame); else finishPre();
  }
  function finishPre() { pre.classList.add('done'); setTimeout(() => { document.documentElement.classList.remove('loading'); document.body.classList.add('ready'); }, 650); setTimeout(() => pre.remove(), 2000); }
  requestAnimationFrame(preFrame);

  /* ---------- chrome: clock, menu, cursor, ring ---------- */
  const clock = $('#clock'); function tick() { const d = new Date(); clock.textContent = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ':' + String(d.getUTCSeconds()).padStart(2, '0'); } tick(); setInterval(tick, 1000);
  const NAV = [['hero', 'Overview'], ['gear', 'Autopilot'], ['numbers', 'The rule'], ['solutions', 'Coin life'], ['capabilities', 'How it works'], ['terrain', 'Flight log']];
  const menu = $('#menu'), menuBtn = $('#menuBtn'), ml = $('#menuList');
  NAV.forEach(([id, t], i) => { ml.insertAdjacentHTML('beforeend', `<li><a href="#${id}"><span class="mono">0${i + 1}</span><span class="t" style="transition-delay:${i * 55}ms">${t}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7h10v10M7 17 17 7"/></svg></a></li>`); });
  function setMenu(o) { menu.classList.toggle('open', o); menu.setAttribute('aria-hidden', !o); menuBtn.setAttribute('aria-expanded', o); menuBtn.textContent = o ? 'close' : 'menu'; if (o) menu.removeAttribute('inert'); else menu.setAttribute('inert', ''); }
  setMenu(false);
  menuBtn.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
  $$('a', menu).forEach(a => a.addEventListener('click', () => setMenu(false)));
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  const cur = $('#cursor'); let cx = 0, cy = 0, tx = 0, ty = 0;
  if (FINE) { addEventListener('pointermove', e => { tx = e.clientX; ty = e.clientY; cur.style.opacity = 1; const h = e.target.closest && e.target.closest('a,button,[data-cursor],input,select,textarea,.well'); cur.classList.toggle('big', !!h); }, { passive: true }); }
  const ringArc = $('#ringArc'), reel = $('#reel'); const navSecs = NAV.map(n => document.getElementById(n[0]));

  /* ---------- word & letter splitting ---------- */
  $$('[data-words]').forEach(el => {
    const words = el.textContent.trim().split(/\s+/); el.innerHTML = words.map(w => `<span class="rw">${w}</span>`).join(' '); el._w = $$('.rw', el);
    const rg = el.dataset.range; if (rg) { el._r = rg.split(',').map(Number); el._sec = el.closest('.sec'); }
  });
  $$('[data-split]').forEach(el => { el.innerHTML = el.textContent.trim().split(/\s+/).map((w, i) => `<span class="w" style="transition-delay:${i * 28}ms">${w}</span>`).join(' '); });
  $$('[data-letters]').forEach(el => { el.innerHTML = [...el.textContent].map(c => `<span>${c}</span>`).join(''); el._l = $$('span', el); el._sec = el.closest('.sec'); });

  /* ---------- in-view classes & counters ---------- */
  const io2 = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); $$('[data-count]', e.target).forEach(countUp); } }), { threshold: .15 });
  $$('[data-io]').forEach(el => io2.observe(el));
  function countUp(el) { if (el._done) return; el._done = 1; const to = el.dataset.count != null ? +el.dataset.count : +el.dataset.to, t0 = performance.now(); (function f(n) { const p = clamp((n - t0) / 1100); el.textContent = Math.round(to * eo(p)); if (p < 1) requestAnimationFrame(f); })(t0); }

  /* ---------- HERO ---------- */
  const heroCv = $('#heroCv'); let mx = 0, my = 0, smx = 0, smy = 0;
  addEventListener('pointermove', e => { mx = e.clientX / VW - .5; my = e.clientY / VH - .5; }, { passive: true });
  const hg = (x, z) => .32 * Math.sin(x * .62 + z * .27) + .22 * Math.sin(z * .8 - x * .45) + .09 * Math.sin(x * 1.9 + z * 1.4);
  const HP = []; for (let i = 0; i <= 64; i++)for (let j = 0; j <= 34; j++) { const X = -8 + i * .25, Z = -1.6 + j * .44; HP.push([X, -1.75 + hg(X, Z), Z]); }
  let heroBB = null;
  reg(heroCv, (t) => {
    const [x, w, h] = cv(heroCv); smx = lerp(smx, mx, .05); smy = lerp(smy, my, .05);
    const f = Math.min(w < 700 ? w * 1.3 : w * .8, h * 1.2); const cp = { cx: w / 2, cy: h * .4, f, dist: 6.2, yaw: smx * .3 + Math.sin(t * .13) * .06, pitch: .36 + smy * .08 }; const cam = camera(cp);
    const sz = ((t * 1.45) % 17) - 1.6;
    for (const p of HP) {
      const P = cam(p); if (P[2] < .4 || P[0] < -4 || P[0] > w + 4 || P[1] > h + 4) continue; const dz = p[2] - sz; let a, s = 1.3, c = '29,42,49';
      if (Math.abs(dz) < .22) { c = '95,191,208'; a = .95; s = 2.2; } else if (dz < 0) { a = .12 + .4 * clamp(1 + dz / 12); } else a = .08;
      const edge = clamp(Math.min(P[0], w - P[0]) / (w * .12)); x.fillStyle = `rgba(${c},${a * edge})`; x.fillRect(P[0] - s / 2, P[1] - s / 2, s, s);
    }
    const pose = { pos: [0, .78 + Math.sin(t * 1.3) * .07, 0], yaw: Math.PI + Math.sin(t * .4) * .32 + smx * .5, tilt: -.07 + Math.sin(t * .9) * .025, roll: Math.sin(t * .7) * .045, s: 1.22 };
    const DW = droneXf(pose); const src = cam(DW([0, -.19, .31]));
    const sp = []; for (let X = -6; X <= 6.01; X += .5)sp.push(cam([X, -1.75 + hg(X, sz), sz]));
    const wg = x.createLinearGradient(0, src[1], 0, Math.max(...sp.map(q => q[1]))); wg.addColorStop(0, 'rgba(143,227,240,.22)'); wg.addColorStop(1, 'rgba(143,227,240,.02)');
    x.beginPath(); x.moveTo(src[0], src[1]); sp.forEach(q => x.lineTo(q[0], q[1])); x.closePath(); x.fillStyle = wg; x.fill();
    x.strokeStyle = 'rgba(95,191,208,.3)'; x.lineWidth = .6; x.beginPath(); for (let i = 0; i < sp.length; i += 3) { x.moveTo(src[0], src[1]); x.lineTo(sp[i][0], sp[i][1]); } x.stroke();
    x.strokeStyle = 'rgba(95,191,208,.95)'; x.lineWidth = 1.4; x.shadowColor = GL; x.shadowBlur = 10; x.beginPath(); sp.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.stroke(); x.shadowBlur = 0;
    const sh = cam([0, -1.75 + hg(0, 0), 0]); const shg = x.createRadialGradient(sh[0], sh[1], 0, sh[0], sh[1], sh[3] * .7); shg.addColorStop(0, 'rgba(29,42,49,.16)'); shg.addColorStop(1, 'rgba(29,42,49,0)');
    x.save(); x.translate(sh[0], sh[1]); x.scale(1, .26); x.fillStyle = shg; x.beginPath(); x.arc(0, 0, sh[3] * .7, 0, 7); x.fill(); x.restore();
    const top = cam(DW([0, -.34, 0])); x.strokeStyle = 'rgba(29,42,49,.22)'; x.lineWidth = 1; x.setLineDash([2, 4]); x.beginPath(); x.moveTo(top[0], top[1] + 4); x.lineTo(sh[0], sh[1]); x.stroke(); x.setLineDash([]);
    x.beginPath(); x.moveTo(sh[0] - 6, sh[1]); x.lineTo(sh[0] + 6, sh[1]); x.strokeStyle = 'rgba(29,42,49,.45)'; x.stroke();
    const bb = heroDroneDraw(x, cp, pose, t);
    if (!heroBB) heroBB = bb.slice(); for (let i = 0; i < 4; i++)heroBB[i] = lerp(heroBB[i], bb[i], .12);
    {
      const pd = 22, L = 12, [x0, y0, x1, y1] = [heroBB[0] - pd, heroBB[1] - pd, heroBB[2] + pd, heroBB[3] + pd]; x.strokeStyle = 'rgba(29,42,49,.5)'; x.lineWidth = 1; x.beginPath();
      [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]].forEach(([a2, b2, sx, sy]) => { x.moveTo(a2, b2 + sy * L); x.lineTo(a2, b2); x.lineTo(a2 + sx * L, b2); }); x.stroke();
      x.font = `600 10px ${MONO}`; x.fillStyle = 'rgba(29,42,49,.78)'; x.fillText('CTRL AUTOPILOT', x0, y0 - 9); const lab = 'WATCHING', tw = x.measureText(lab).width; x.fillText(lab, x1 - tw, y0 - 9);
      x.fillStyle = GL2; x.globalAlpha = .6 + .4 * Math.sin(t * 4); x.beginPath(); x.arc(x1 - tw - 9, y0 - 12.5, 2.6, 0, 7); x.fill(); x.globalAlpha = 1;
      x.fillStyle = 'rgba(125,138,145,1)'; x.fillText('LINE -30%', x0, y0 - 23); const l2 = 'HDG ' + String(Math.round((((pose.yaw - Math.PI) * 180 / Math.PI) % 360 + 360) % 360)).padStart(3, '0') + '°'; x.fillText(l2, x1 - x.measureText(l2).width, y0 - 23);
    }
  });

  /* ---------- PROMISE sag ---------- */
  const promSec = $('#promise'), sagCv = $('#sagCv'), promRing = $('#promRing'); const SJ = Array.from({ length: 180 }, (_, i) => { const r = rng(i + 3); return [r() - .5, r() - .5, r()]; });
  reg(sagCv, (t) => {
    const [x, w, h] = cv(sagCv); const p = prog(promSec); const e = eo(clamp((p - .05) / .55));
    const x0 = w * .1, x1 = w * .9, yb = h * .46, amp = Math.min(h * .1, 46) * e; x.font = `600 10px ${MONO}`;
    // piers
    x.fillStyle = 'rgba(29,42,49,.08)';[x0, x1].forEach(px => { x.fillRect(px - 7, yb + 10, 14, h * .3); });
    x.strokeStyle = 'rgba(29,42,49,.25)'; x.setLineDash([2, 4]); x.beginPath(); x.moveTo(x0 - 20, yb + 10 + h * .3); x.lineTo(x1 + 20, yb + 10 + h * .3); x.stroke();
    x.beginPath(); x.moveTo(x0, yb); x.lineTo(x1, yb); x.strokeStyle = 'rgba(29,42,49,.35)'; x.stroke(); x.setLineDash([]);
    // deviation fill
    x.beginPath(); x.moveTo(x0, yb); for (let i = 0; i <= 60; i++) { const u = i / 60; x.lineTo(lerp(x0, x1, u), yb + amp * Math.sin(Math.PI * u)); } x.lineTo(x1, yb); x.closePath();
    const gf = x.createLinearGradient(0, yb, 0, yb + amp + 1); gf.addColorStop(0, 'rgba(143,227,240,0)'); gf.addColorStop(1, 'rgba(143,227,240,.35)'); x.fillStyle = gf; x.fill();
    // measured deck points (3 rows)
    for (let r = 0; r < 3; r++)for (let i = 0; i < SJ.length; i++) {
      const u = i / (SJ.length - 1), X = lerp(x0, x1, u); const sag = amp * Math.sin(Math.PI * u); const Y = yb + sag + r * 5 + SJ[i][r % 2] * 1.4;
      const hot = sag > amp * .78 && e > .4; x.fillStyle = hot ? GL2 : `rgba(29,42,49,${.35 + .4 * SJ[i][2]})`; const s = hot ? 2 : 1.3; x.fillRect(X - s / 2, Y - s / 2, s, s);
    }
    // scanline
    const sx = x0 + ((t * .22) % 1) * (x1 - x0); const sl = x.createLinearGradient(sx - 30, 0, sx, 0); sl.addColorStop(0, 'rgba(143,227,240,0)'); sl.addColorStop(1, 'rgba(143,227,240,.4)'); x.fillStyle = sl; x.fillRect(sx - 30, yb - 40, 30, amp + 60);
    // delta annotation
    if (e > .05) {
      const mxp = (x0 + x1) / 2; x.strokeStyle = INK; x.lineWidth = 1; x.beginPath(); x.moveTo(mxp, yb - 24); x.lineTo(mxp, yb + amp); x.moveTo(mxp - 4, yb + amp - 5); x.lineTo(mxp, yb + amp); x.lineTo(mxp + 4, yb + amp - 5); x.stroke();
      x.fillStyle = INK; x.fillText(`Δ -${(e * 30).toFixed(1)}%`, mxp + 8, yb - 14); x.fillStyle = 'rgba(125,138,145,1)'; x.fillText('DRAWDOWN', mxp + 8, yb - 28);
    }
    // crack
    const ce = clamp((p - .4) / .2); if (ce > 0) {
      const cu = .66, cX = lerp(x0, x1, cu), cY = yb + amp * Math.sin(Math.PI * cu) + 5; x.strokeStyle = `rgba(29,42,49,${ce})`; x.beginPath(); x.moveTo(cX, cY - 4);
      for (let k = 1; k <= 5; k++)x.lineTo(cX + (k % 2 ? 2.5 : -2) * ce, cY - 4 + k * 3 * ce); x.stroke();
      x.strokeStyle = `rgba(95,191,208,${ce})`; x.beginPath(); x.arc(cX, cY + 4, 16 + Math.sin(t * 3) * 1.5, 0, 7); x.stroke();
      x.beginPath(); x.moveTo(cX + 12, cY + 16); x.lineTo(cX + 34, cY + 44); x.lineTo(cX + 80, cY + 44); x.stroke(); x.fillStyle = `rgba(29,42,49,${ce})`; x.fillText('AUTOPILOT · CRACK CAUGHT', cX + 36, cY + 58);
    }
    x.fillStyle = 'rgba(125,138,145,1)'; x.fillText('WINDOW 24H', x0, yb + h * .3 + 26); x.fillText('24H HIGH', x0, yb - 10);
    promRing.style.strokeDashoffset = 131.95 * (1 - p);
  });

  /* ---------- GEAR radar ---------- */
  const gearCv = $('#gearCv'); const gHits = []; let gA = 0;
  function gearEnv(th) {
    th = ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); const r = [];
    if (Math.abs(th - 2.45) < .022 || Math.abs(th - 2.62) < .022 || Math.abs(th - 2.79) < .022) r.push(.3 + .02 * Math.sin(th * 40));
    if (th > .5 && th < 1.5) { const R0 = .46 + .05 * Math.sin(th * 9); r.push(R0, R0 + .055 + .02 * Math.sin(th * 31), R0 + .12); if (Math.sin(th * 27) > -.2) r.push(R0 + .19); }
    if (th > 4.3 && th < 5.45) r.push(Math.min(.95, .64 / Math.cos(th - 4.88))); else r.push(.9 + .025 * Math.sin(th * 6) + .012 * Math.sin(th * 41));
    return r.slice(0, 5);
  }
  reg(gearCv, (t, dt) => {
    const [x, w, h] = cv(gearCv); const c0 = w / 2, c1 = h / 2, Rr = Math.min(w, h) * .46;
    const na = gA + dt * 2.3; for (let a = gA; a < na; a += .026) { gearEnv(a).forEach((r, k) => gHits.push([a, r, t, k])); } gA = na;
    while (gHits.length && t - gHits[0][2] > 2.7) gHits.shift();
    x.strokeStyle = 'rgba(29,42,49,.12)'; x.lineWidth = 1;[1, .66, .33].forEach(k => { x.beginPath(); x.arc(c0, c1, Rr * k, 0, 7); x.stroke(); });
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, m = i % 6 === 0; x.strokeStyle = m ? 'rgba(29,42,49,.45)' : 'rgba(29,42,49,.18)'; x.beginPath(); x.moveTo(c0 + Math.cos(a) * Rr * 1.04, c1 + Math.sin(a) * Rr * 1.04); x.lineTo(c0 + Math.cos(a) * Rr * (m ? 1.1 : 1.07), c1 + Math.sin(a) * Rr * (m ? 1.1 : 1.07)); x.stroke(); }
    x.save(); x.translate(c0, c1); x.rotate(gA); const wg = x.createLinearGradient(0, 0, 0, -Rr);
    x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, Rr, -.55, 0); x.closePath(); x.fillStyle = 'rgba(143,227,240,.13)'; x.fill();
    x.strokeStyle = 'rgba(95,191,208,.8)'; x.beginPath(); x.moveTo(0, 0); x.lineTo(Rr, 0); x.stroke(); x.restore();
    for (const [a, r, b, k] of gHits) { const al = 1 - (t - b) / 2.7; const X = c0 + Math.cos(a) * r * Rr, Y = c1 + Math.sin(a) * r * Rr; x.fillStyle = k === 0 ? `rgba(29,42,49,${al * .85})` : `rgba(95,191,208,${al})`; const s = k === 0 ? 1.6 : 2.1; x.fillRect(X - s / 2, Y - s / 2, s, s); }
    const hr = Rr * .12; const hg2 = x.createRadialGradient(c0 - hr * .3, c1 - hr * .3, 0, c0, c1, hr); hg2.addColorStop(0, '#ffffff'); hg2.addColorStop(1, '#dfe6e9');
    x.fillStyle = hg2; x.beginPath(); x.arc(c0, c1, hr, 0, 7); x.fill(); x.strokeStyle = INK; x.lineWidth = 1.2; x.stroke();
    x.beginPath(); x.arc(c0, c1, hr * .62, 0, 7); x.strokeStyle = 'rgba(29,42,49,.3)'; x.lineWidth = 1; x.stroke();
    x.strokeStyle = INK; x.lineWidth = 2; x.beginPath(); x.moveTo(c0 - Math.cos(gA) * hr * .5, c1 - Math.sin(gA) * hr * .5); x.lineTo(c0 + Math.cos(gA) * hr * .5, c1 + Math.sin(gA) * hr * .5); x.stroke();
    x.fillStyle = GL; x.beginPath(); x.arc(c0, c1, hr * .18, 0, 7); x.fill();
    x.font = `600 10px ${MONO}`; x.fillStyle = 'rgba(125,138,145,1)'; x.fillText('5 READS', c0 + Rr * .36, c1 - 6); x.fillText('24H', c0 + Rr * 1.0 - 34, c1 + Rr * .08);
  });

  /* ---------- NUMBERS ---------- */
  const numSec = $('#numbers'), arcSvg = $('#arcSvg'), numCv = $('#numCv'), numLabel = $('#numLabel'), stats = $$('.stat'), badges = $$('.num-badge g');
  (() => {
    let s = `<path id="arcMain" d="M -100 0 A 100 100 0 0 0 100 0" fill="none" stroke="#1d2a31" stroke-opacity=".55" stroke-width=".6" stroke-dasharray="314.16" stroke-dashoffset="314.16" vector-effect="non-scaling-stroke"/><path d="M -86 0 A 86 86 0 0 0 86 0" fill="none" stroke="#9aa3a8" stroke-width=".5" stroke-dasharray="1.5 4" vector-effect="non-scaling-stroke"/>`;
    for (let i = 0; i <= 36; i++) { const a = Math.PI * i / 36, c = Math.cos(a), sn = Math.sin(a), m = i % 6 === 0, r2 = m ? 91 : 95.2; s += `<line x1="${(-100 * c).toFixed(2)}" y1="${(100 * sn).toFixed(2)}" x2="${(-r2 * c).toFixed(2)}" y2="${(r2 * sn).toFixed(2)}" stroke="${m ? '#1d2a31' : '#9aa3a8'}" stroke-width="${m ? .8 : .5}" vector-effect="non-scaling-stroke"/>`; }
    [150, 90, 30].forEach((deg, i) => {
      const a = deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), px = -sn, py = c; const tip = [102.5 * c, 102.5 * sn], b1 = [109 * c + 3.4 * px, 109 * sn + 3.4 * py], b2 = [109 * c - 3.4 * px, 109 * sn - 3.4 * py];
      s += `<polygon class="mk" data-i="${i}" points="${tip.map(v => v.toFixed(2))} ${b1.map(v => v.toFixed(2))} ${b2.map(v => v.toFixed(2))}" fill="#1d2a31" style="transition:opacity .5s"/>`;
    });
    s += `<circle r="2" fill="none" stroke="#8fe3f0" stroke-width=".8" vector-effect="non-scaling-stroke"/>`; arcSvg.innerHTML = s;
  })();
  const arcMain = $('#arcMain'), mks = $$('.mk', arcSvg); let numIdx = -1; const numA = [1, 0, 0]; const NL = ['RESERVE', 'TRIGGER', 'CREATOR'];
  function setNum(i) {
    if (i === numIdx) return; numIdx = i; stats.forEach((s, k) => s.classList.toggle('on', k === i)); badges.forEach((g, k) => g.classList.toggle('on', k === i)); mks.forEach((m, k) => m.style.opacity = k === i ? 1 : .2); numLabel.textContent = NL[i];
    const v = stats[i].querySelector('[data-to]'); if (v) { v._done = 0; v.dataset.count = v.dataset.to; countUp(v); }
  }
  const ACC = Array.from({ length: 60 }, () => { const r = Math.random() * .9, a = Math.random() * 7; return [Math.cos(a) * r, Math.sin(a) * r, Math.random() * 7]; });
  reg(numCv, (t, dt) => {
    const [x, w, h] = cv(numCv); const u = w / 224, c0 = w / 2, c1 = h / 2; numA.forEach((v, i) => numA[i] = lerp(v, i === numIdx ? 1 : 0, Math.min(1, dt * 5)));
    if (numA[0] > .01) {
      x.globalAlpha = numA[0]; const cyc = (t * .7) % 1; x.strokeStyle = 'rgba(29,42,49,.25)'; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(c0, c1); x.lineTo(c0, c1 + 80 * u); x.stroke(); x.setLineDash([]);
      const hy = c1 + cyc * 84 * u; x.fillStyle = GL2; x.beginPath(); x.arc(c0, hy, 2.5, 0, 7); x.fill();
      [18, 30, 44, 58, 74].forEach((d, k) => {
        const on = cyc * 84 > d; x.fillStyle = on ? (k ? GL2 : INK) : 'rgba(29,42,49,.12)'; x.beginPath(); x.arc(c0, c1 + d * u, on ? 3 : 2, 0, 7); x.fill();
        if (on) { x.strokeStyle = `rgba(95,191,208,${.5 * (1 - (cyc * 84 - d) / 84)})`; x.beginPath(); x.arc(c0, c1 + d * u, 6 + (cyc * 84 - d) * .3, 0, 7); x.stroke(); }
      }); x.globalAlpha = 1;
    }
    if (numA[1] > .01) {
      x.globalAlpha = numA[1]; const ty = c1 + 46 * u, rr = 26 * u; x.strokeStyle = 'rgba(29,42,49,.5)'; x.beginPath(); x.arc(c0, ty, rr, 0, 7); x.stroke(); x.setLineDash([2, 3]); x.beginPath(); x.arc(c0, ty, rr * .5, 0, 7); x.stroke(); x.setLineDash([]);
      x.beginPath(); x.moveTo(c0 - rr * 1.4, ty); x.lineTo(c0 + rr * 1.4, ty); x.moveTo(c0, ty - rr * 1.4); x.lineTo(c0, ty + rr * 1.4); x.strokeStyle = 'rgba(29,42,49,.2)'; x.stroke();
      for (const p of ACC) { const j = Math.sin(t * 2 + p[2]) * .06; x.fillStyle = 'rgba(95,191,208,.9)'; x.fillRect(c0 + (p[0] + j) * rr - 1, ty + (p[1] - j) * rr - 1, 2, 2); }
      x.font = `600 9px ${MONO}`; x.fillStyle = INK; x.fillText('-30%', c0 + rr + 6, ty - rr * .6); x.globalAlpha = 1;
    }
    if (numA[2] > .01) {
      x.globalAlpha = numA[2]; for (let k = 0; k < 4; k++) { const ph = ((t * .35 + k / 4) % 1); x.strokeStyle = `rgba(95,191,208,${(1 - ph) * .8})`; x.beginPath(); x.arc(c0, c1, ph * 84 * u, 0, Math.PI); x.stroke(); }
      [.25, .5, .75, 1].forEach((k, i) => { x.fillStyle = 'rgba(125,138,145,1)'; x.font = `600 8px ${MONO}`; x.fillText(['6H', '12H', '18H', '24H'][i], c0 + 3, c1 + k * 80 * u - 2); }); x.globalAlpha = 1;
    }
  });

  /* ---------- SOLUTIONS ---------- */
  const solSec = $('#solutions'), solCv = $('#solCv'), tabs = $$('.tabs button'), tabLine = $('#tabLine'), solCopy = $$('#solCopy .sol-copy'), solCap = $$('#solCap span'), chipUls = $$('#chips ul'), solIdx = $('#solIdx'), solFlash = $('#solFlash');
  const SN = 2400;
  function buildScene(k) {
    const r = rng(19 + k * 7), pos = new Float32Array(SN * 3), kind = new Uint8Array(SN); let n = 0;
    const add = (X, Y, Z, c) => { if (n >= SN) return; pos[n * 3] = X; pos[n * 3 + 1] = Y; pos[n * 3 + 2] = Z; kind[n] = c; n++; };
    const seg = (a, b, c) => { const t = r(); add(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), c); };
    if (k === 0) {
      const rows = 7; for (let i = 0; i < 1500; i++) { const rw = i % rows, zc = -1.75 + rw * .56, u = r() * 5.4 - 2.7, v = r(); const mis = rw === 4 && u > .5 && u < 1.7; const tl = mis ? .95 : .5; add(u, .14 + v * .34 * Math.sin(tl), zc + v * .34 * Math.cos(tl), mis ? 2 : 1); }
      for (let i = 0; i < 160; i++) { const rw = i % rows, u = -2.6 + Math.floor(r() * 12) * .47; seg([u, 0, -1.75 + rw * .56 + .05], [u, .15, -1.75 + rw * .56 + .05], 1); }
      while (n < SN) { const X = r() * 6.4 - 3.2, Z = r() * 4.4 - 2.2; add(X, .03 * Math.sin(X * 1.3 + Z), Z, 0); }
    }
    else if (k === 1) {
      const d = X => -.16 * (1 - (X / 3) * (X / 3)); const S = [];
      for (let X = -3; X < 3; X += .5) {
        [-.45, .45].forEach(z => {
          S.push([[X, .6 + d(X), z], [X + .5, .6 + d(X + .5), z]]); if (X >= -2.5 && X < 2.5) S.push([[X, 1.2 + d(X), z], [X + .5, 1.2 + d(X + .5), z]]);
          if (X > -3) S.push([[X, .6 + d(X), z], [X, 1.2 + d(X), z]]); S.push([[X, .6 + d(X), z], [X + .5, 1.2 + d(X + .5), z]]);
        });
        S.push([[X, 1.2 + d(X), -.45], [X, 1.2 + d(X), .45]]);
      }
      for (let i = 0; i < 1000; i++) { const s = S[Math.floor(r() * S.length)]; const t = r(); const X = lerp(s[0][0], s[1][0], t); add(X, lerp(s[0][1], s[1][1], t), lerp(s[0][2], s[1][2], t), Math.abs(X) < .9 ? 2 : 1); }
      for (let i = 0; i < 520; i++) { const X = r() * 6 - 3; add(X, .6 + d(X), r() * .9 - .45, Math.abs(X) < .9 ? 2 : 1); }
      for (let i = 0; i < 220; i++) { const X = (i % 2 ? 3 : -3) + r() * .3 - .15; add(X, r() * .6, r() * .9 - .45, 1); }
      while (n < SN) { const X = r() * 6.8 - 3.4, Z = r() * 4.4 - 2.2; add(X, -.05 + .03 * Math.sin(X * 3 + Z * 2), Z, 0); }
    }
    else if (k === 2) {
      const tanks = [[-2.1, -.9], [-1.05, -.9], [-2.1, .35], [-1.05, .35]];
      for (let i = 0; i < 900; i++) { const tk = tanks[i % 4], a = r() * Math.PI * 2, top = r() < .25; const rr = top ? Math.sqrt(r()) * .4 : .4; add(tk[0] + Math.cos(a) * rr, top ? .8 : r() * .8, tk[1] + Math.sin(a) * rr, i % 4 === 1 ? 2 : 1); }
      for (let i = 0; i < 420; i++) { const X = -.3 + r() * 3.1, pp = i % 3; add(X, .55 + pp * .07, -.25 + pp * .06, 1); }
      for (let i = 0; i < 120; i++) { const X = -.3 + Math.floor(r() * 7) * .5; seg([X, 0, -.3], [X, .7, -.3], 1); }
      for (let i = 0; i < 420; i++) { const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * .75; add(1.75 + Math.cos(a) * rr, .62 * (1 - rr / .75), 1.15 + Math.sin(a) * rr * .8, 2); }
      while (n < SN) { const X = r() * 6.4 - 3.2, Z = r() * 4.4 - 2.2; add(X, 0, Z, 0); }
    }
    else {
      const H = (X, Z) => .45 * Math.sin(X * .75 + .4) * Math.cos(Z * .6) + .35 * Math.exp(-((X - 1.2) ** 2 + (Z + .4) ** 2) / 1.2) + .18 * Math.sin(X * 2.1 + Z * 1.7) * .4 + .25;
      const trees = []; for (let i = 0; i < 34; i++)trees.push([r() * 4 - 3, r() * 3.6 - 1.8, .2 + r() * .18]);
      for (let i = 0; i < 760; i++) { const tr = trees[i % trees.length], a = r() * Math.PI * 2, u = r() * 2 - 1, rr = tr[2] * Math.sqrt(1 - u * u); add(tr[0] + Math.cos(a) * rr, H(tr[0], tr[1]) + .35 + u * tr[2] * .8, tr[1] + Math.sin(a) * rr, 1); }
      for (let i = 0; i < 420; i++) { const tr = trees[i % trees.length], a = r() * Math.PI * 2, rr = Math.sqrt(r()) * tr[2] * 1.1; const X = tr[0] + Math.cos(a) * rr, Z = tr[1] + Math.sin(a) * rr; add(X, H(X, Z), Z, 2); }
      while (n < SN) { const X = r() * 6.4 - 3.2, Z = r() * 4.4 - 2.2; add(X, H(X, Z), Z, 0); }
    }
    const col = new Float32Array(SN * 3); for (let i = 0; i < SN; i++) { let c; if (kind[i] === 1) c = [29, 42, 49]; else if (kind[i] === 2) c = [60, 170, 190]; else { const hh = clamp(pos[i * 3 + 1] / 1.1); c = [lerp(176, 110, hh), lerp(188, 126, hh), lerp(194, 134, hh)]; } col.set(c, i * 3); }
    return { pos, col };
  }
  const SCN = [0, 1, 2, 3].map(buildScene);
  const SC = { pos: SCN[0].pos.slice(), col: SCN[0].col.slice(), from: null, fcol: null, to: 0, start: 0 }; let solK = 0, solT = 0;
  function setSol(k) {
    if (k === solK) return; solK = k; SC.from = SC.pos.slice(); SC.fcol = SC.col.slice(); SC.to = k; SC.start = solT;
    tabs.forEach((b, i) => b.setAttribute('aria-selected', i === k)); solCopy.forEach((p, i) => { p.style.opacity = i === k ? 1 : 0; p.classList.toggle('on', i === k); });
    solCap.forEach((s, i) => s.style.opacity = i === k ? 1 : 0); chipUls.forEach((u, i) => u.style.opacity = i === k ? 1 : 0); solIdx.textContent = '0' + (k + 1); moveTabLine();
    solFlash.style.setProperty('--ph', $('#solPanel').offsetHeight + 'px'); solFlash.classList.remove('go'); void solFlash.offsetWidth; solFlash.classList.add('go');
  }
  function moveTabLine() { const b = tabs[solK]; tabLine.style.transform = `translateX(${b.offsetLeft}px) scaleX(${b.offsetWidth})`; }
  addEventListener('resize', moveTabLine); document.fonts && document.fonts.ready.then(moveTabLine); setTimeout(moveTabLine, 100);
  tabs.forEach((b, i) => b.addEventListener('click', () => { const top = solSec.offsetTop + (i + .5) / 4 * (solSec.offsetHeight - VH); scrollTo({ top, behavior: RM ? 'auto' : 'smooth' }); }));
  reg(solCv, (t) => {
    solT = t; const [x, w, h] = cv(solCv); const cam = camera({ cx: w / 2, cy: h * .56, f: Math.min(w * 1.05, h * 1.9), dist: 7.5, yaw: -.45 + Math.sin(t * .15) * .35, pitch: .62 });
    const T = SCN[SC.to]; let done = true;
    for (let i = 0; i < SN; i++) {
      const i3 = i * 3; let px, py, pz, cr, cg, cb;
      if (SC.from) {
        const d = (T.pos[i3] + 3.2) / 6.4 * .5; const l = clamp((t - SC.start - d) / .9); if (l < 1) done = false; const e = ease(l); const lift = Math.sin(Math.PI * e) * .35;
        px = lerp(SC.from[i3], T.pos[i3], e); py = lerp(SC.from[i3 + 1], T.pos[i3 + 1], e) + lift; pz = lerp(SC.from[i3 + 2], T.pos[i3 + 2], e);
        cr = lerp(SC.fcol[i3], T.col[i3], e); cg = lerp(SC.fcol[i3 + 1], T.col[i3 + 1], e); cb = lerp(SC.fcol[i3 + 2], T.col[i3 + 2], e);
        SC.pos[i3] = px; SC.pos[i3 + 1] = py - lift; SC.pos[i3 + 2] = pz; SC.col[i3] = cr; SC.col[i3 + 1] = cg; SC.col[i3 + 2] = cb;
      }
      else { px = SC.pos[i3]; py = SC.pos[i3 + 1]; pz = SC.pos[i3 + 2]; cr = SC.col[i3]; cg = SC.col[i3 + 1]; cb = SC.col[i3 + 2]; }
      const P = cam([px, py, pz]); const hl = cr < 80 && cg > 150; const s = hl ? 2.1 : 1.5; const pulse = hl ? .75 + .25 * Math.sin(t * 4 + px * 2) : .9;
      x.fillStyle = `rgba(${cr | 0},${cg | 0},${cb | 0},${pulse})`; x.fillRect(P[0] - s / 2, P[1] - s / 2, s, s);
    }
    if (SC.from && done) SC.from = null;
  });

  /* ---------- CAPABILITIES ---------- */
  const capSec = $('#capabilities'), capCv = $('#capCv'), capSteps = $$('#capSteps li'), capCap = $$('#capCap span'), capStat = $$('#capStat>div'), capTick = $('#capTick'); let capK = -1; const capA = [1, 0, 0];
  const CENV = []; {
    const r = rng(5);[[-.8, -.7, .36, .24], [.38, -.78, .3, .32], [.48, .32, .38, .22], [-.78, .36, .22, .38]].forEach(([x0, y0, ww, hh]) => { for (let i = 0; i < 80; i++) { const s = r() * 2 * (ww + hh); let px, py; if (s < ww) { px = x0 + s; py = y0; } else if (s < ww + hh) { px = x0 + ww; py = y0 + s - ww; } else if (s < 2 * ww + hh) { px = x0 + ww - (s - ww - hh); py = y0 + hh; } else { px = x0; py = y0 + hh - (s - 2 * ww - hh); } CENV.push([px, py, 1]); } });
    [[-.2, .62], [.05, .7], [.85, -.1], [-.55, -.05], [.15, -.35]].forEach(([cx0, cy0]) => { for (let i = 0; i < 40; i++) { const a = r() * 7, rr = .05 + r() * .06; CENV.push([cx0 + Math.cos(a) * rr, cy0 + Math.sin(a) * rr, 2]); } });
    for (let i = 0; i < 520; i++) { const a = r() * 7, rr = Math.sqrt(r()) * .98; CENV.push([Math.cos(a) * rr, Math.sin(a) * rr, 0]); } CENV.forEach(p => p.push(Math.atan2(p[1], p[0])));
  }
  function setCap(k) {
    if (k === capK) return; capK = k; capSteps.forEach((l, i) => l.classList.toggle('on', i === k)); capCap.forEach((s, i) => s.style.opacity = i === k ? 1 : 0);
    capStat.forEach((s, i) => { s.style.opacity = i === k ? 1 : 0; s.style.transform = i === k ? 'none' : `translateY(${i < k ? -14 : 14}px)`; });
    const li = capSteps[k]; if (capTick && li) capTick.style.transform = `translateY(${li.offsetTop + li.offsetHeight / 2}px)`;
  }
  function topDrone(x, X, Y, s, fold, t, a) {
    x.save(); x.translate(X, Y); x.globalAlpha *= a; x.strokeStyle = INK; x.lineWidth = 1.4;
    const ang = [[1, -1], [1, 1], [-1, 1], [-1, -1]]; ang.forEach(([sx, sy], i) => {
      const base = Math.atan2(sy, sx); const tgt = sx > 0 ? 0 : Math.PI; const an = lerp(base, base + (tgt - base) * .0 + ((sx > 0 ? (sy > 0 ? .75 : -.75) : (sy > 0 ? -.75 : .75))) * 0, 0) + (sx > 0 ? (sy < 0 ? 1 : -1) : (sy < 0 ? -1 : 1)) * fold * .62;
      const ax = Math.cos(an) * s, ay = Math.sin(an) * s; x.beginPath(); x.moveTo(Math.cos(an) * s * .25, Math.sin(an) * s * .25); x.lineTo(ax, ay); x.stroke();
      x.beginPath(); x.arc(ax, ay, s * .42, 0, 7); x.fillStyle = `rgba(143,227,240,${.15 * (1 - fold)})`; x.fill(); x.strokeStyle = 'rgba(29,42,49,.3)'; x.lineWidth = 1; x.stroke(); x.lineWidth = 1.4; x.strokeStyle = INK;
      const b = t * 14 + i; x.beginPath(); x.moveTo(ax + Math.cos(b) * s * .38, ay + Math.sin(b) * s * .38); x.lineTo(ax - Math.cos(b) * s * .38, ay - Math.sin(b) * s * .38); x.stroke();
    });
    x.fillStyle = '#f7fafb'; x.beginPath(); x.roundRect ? x.roundRect(-s * .32, -s * .22, s * .64, s * .44, s * .14) : x.rect(-s * .32, -s * .22, s * .64, s * .44); x.fill(); x.stroke();
    x.fillStyle = GL2; x.beginPath(); x.arc(s * .2, 0, s * .05, 0, 7); x.fill(); x.restore();
  }
  reg(capCv, (t, dt) => {
    const [x, w, h] = cv(capCv); capA.forEach((v, i) => capA[i] = lerp(v, i === capK ? 1 : 0, Math.min(1, dt * 4))); const c0 = w / 2, c1 = h / 2, Rr = Math.min(w, h) * .38;
    if (capA[0] > .01) {
      x.globalAlpha = capA[0]; const A = (t * 1.4) % (Math.PI * 2);
      for (const p of CENV) {
        let d = A - p[3]; d = ((d % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); const al = Math.max(.06, 1 - d / (Math.PI * 2) * 1.15); const X = c0 + p[0] * Rr, Y = c1 + p[1] * Rr;
        x.fillStyle = p[2] === 1 ? `rgba(29,42,49,${al})` : p[2] === 2 ? `rgba(95,191,208,${al})` : `rgba(29,42,49,${al * .35})`; const s = p[2] ? 1.8 : 1.2; x.fillRect(X - s / 2, Y - s / 2, s, s);
      }
      x.save(); x.translate(c0, c1); x.rotate(A); x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, Rr, -.5, 0); x.closePath(); x.fillStyle = 'rgba(143,227,240,.18)'; x.fill(); x.strokeStyle = 'rgba(95,191,208,.9)'; x.beginPath(); x.moveTo(0, 0); x.lineTo(Rr, 0); x.stroke(); x.restore();
      x.strokeStyle = 'rgba(29,42,49,.15)'; x.beginPath(); x.arc(c0, c1, Rr, 0, 7); x.stroke(); topDrone(x, c0, c1, Rr * .13, 0, t, 1); x.globalAlpha = 1;
    }
    if (capA[1] > .01) {
      x.globalAlpha = capA[1]; const O = [w * .2, h * .72], D = [w * .8, h * .3]; const band = Math.floor(t / 3) % 2;
      const ctrl = [[w * .35, h * .15], [w * .62, h * .88]];
      ctrl.forEach((c, i) => {
        const act = i === band; x.beginPath(); x.moveTo(O[0], O[1]); if (!act) { for (let k = 0; k <= 40; k++) { const u = k / 40; const bx = (1 - u) * (1 - u) * O[0] + 2 * (1 - u) * u * c[0] + u * u * D[0], by = (1 - u) * (1 - u) * O[1] + 2 * (1 - u) * u * c[1] + u * u * D[1]; const j = Math.sin(u * 60 + t * 20) * Math.exp(-((u - .5) ** 2) / .01) * 8; x.lineTo(bx, by + j); } } else x.quadraticCurveTo(c[0], c[1], D[0], D[1]);
        x.strokeStyle = act ? 'rgba(29,42,49,.7)' : 'rgba(29,42,49,.18)'; x.setLineDash(act ? [] : [3, 4]); x.lineWidth = act ? 1.3 : 1; x.stroke(); x.setLineDash([]);
        const mid = [.25 * O[0] + .5 * c[0] + .25 * D[0], .25 * O[1] + .5 * c[1] + .25 * D[1]]; x.font = `600 10px ${MONO}`; x.fillStyle = act ? INK : 'rgba(125,138,145,1)'; x.fillText(i ? 'CATCH' : 'WAIT', mid[0] + 8, mid[1] + (i ? 14 : -6));
        if (!act) { x.fillStyle = 'rgba(255,140,120,.18)'; x.beginPath(); x.arc(mid[0], mid[1], 14 + Math.sin(t * 6) * 3, 0, 7); x.fill(); }
        if (act) {
          const c2 = ctrl[i]; for (let k = 0; k < 7; k++) {
            const u = 1 - ((t * .45 + k / 7) % 1); const bx = (1 - u) * (1 - u) * O[0] + 2 * (1 - u) * u * c2[0] + u * u * D[0], by = (1 - u) * (1 - u) * O[1] + 2 * (1 - u) * u * c2[1] + u * u * D[1];
            for (let q = 0; q < 5; q++) { x.fillStyle = GL2; x.fillRect(bx + (q % 3 - 1) * 3, by + (q > 2 ? 3 : -1), 2, 2); }
          }
        }
      });
      x.fillStyle = '#fff'; x.strokeStyle = INK; x.lineWidth = 1.2; x.beginPath(); x.rect(O[0] - 18, O[1] - 12, 36, 24); x.fill(); x.stroke(); x.fillStyle = GL2; x.fillRect(O[0] - 12, O[1] - 7, 24, 14);
      topDrone(x, D[0], D[1], Math.min(w, h) * .045, 0, t, 1);
      const ly = w < 500 ? h * .82 : h * .9; x.strokeStyle = 'rgba(29,42,49,.25)'; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(O[0], ly); x.lineTo(D[0], ly); x.stroke(); x.setLineDash([]); x.fillStyle = INK; x.font = `600 10px ${MONO}`; x.fillText('RESERVE → COIN', (O[0] + D[0]) / 2 - 40, ly - 6); x.globalAlpha = 1;
    }
    if (capA[2] > .01) {
      x.globalAlpha = capA[2]; const fold = ease(clamp((Math.sin(t * .9) + 1) / 2 * 1.3 - .15)); const s = Math.min(w, h) * .16; topDrone(x, c0, c1, s, fold, t * (1 - fold), 1);
      const bw = lerp(s * 2.8, s * 1.9, fold), bh = lerp(s * 2.8, s * 1.0, fold);
      x.strokeStyle = 'rgba(29,42,49,.5)'; x.lineWidth = 1; x.setLineDash([3, 3]); x.strokeRect(c0 - bw / 2, c1 - bh / 2, bw, bh); x.setLineDash([]);
      x.beginPath(); x.moveTo(c0 - bw / 2, c1 + bh / 2 + 14); x.lineTo(c0 + bw / 2, c1 + bh / 2 + 14); x.moveTo(c0 - bw / 2, c1 + bh / 2 + 10); x.lineTo(c0 - bw / 2, c1 + bh / 2 + 18); x.moveTo(c0 + bw / 2, c1 + bh / 2 + 10); x.lineTo(c0 + bw / 2, c1 + bh / 2 + 18);
      x.moveTo(c0 + bw / 2 + 14, c1 - bh / 2); x.lineTo(c0 + bw / 2 + 14, c1 + bh / 2); x.stroke(); x.font = `600 10px ${MONO}`; x.fillStyle = INK; const left = Math.round(100 * (1 - fold)) + '% LEFT'; x.fillText(left, c0 - x.measureText(left).width / 2, c1 + bh / 2 + 30);
      x.fillStyle = 'rgba(125,138,145,1)'; x.fillText(fold > .9 ? 'BURNED' : fold < .1 ? 'BOUGHT' : 'BURNING', 16, h - 40); x.globalAlpha = 1;
    }
  });

  /* ---------- CONTROLLER ---------- */
  const ctlSec = $('#controller'), ctlCv = $('#ctlCv'), compass = $('#compass');
  (() => {
    let s = '';[[96, 26, .16], [64, 17.3, .1], [32, 8.7, .08]].forEach(([a, b, o]) => s += `<ellipse rx="${a}" ry="${b}" fill="none" stroke="#1d2a31" stroke-opacity="${o}" vector-effect="non-scaling-stroke"/>`);
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, m = i % 6 === 0, r1 = m ? .9 : .94; s += `<line x1="${(Math.cos(a) * 96 * r1).toFixed(2)}" y1="${(Math.sin(a) * 26 * r1).toFixed(2)}" x2="${(Math.cos(a) * 96).toFixed(2)}" y2="${(Math.sin(a) * 26).toFixed(2)}" stroke="#1d2a31" stroke-opacity="${m ? .4 : .18}" vector-effect="non-scaling-stroke"/>`; }
    s += `<line id="needle" x1="0" y1="0" x2="96" y2="0" stroke="#5fbfd0" stroke-opacity=".85" vector-effect="non-scaling-stroke"/><circle r="1.1" fill="#1d2a31" fill-opacity=".5"/>`; compass.innerHTML = s;
  })();
  const needle = $('#needle');
  const ctl = { x: 0, y: 1.2, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, tilt: 0, roll: 0, spin: 1, awake: true, lights: true, scan: true, bat: 98 };
  const sticks = { L: { x: 0, y: 0 }, R: { x: 0, y: 0 } }, keys = {}, trig = { q: 0, e: 0 };
  const GRID = [], GN = 19; for (let i = 0; i < GN; i++)for (let j = 0; j < GN; j++)GRID.push({ x: -4.5 + i * .5, z: -4.5 + j * .5, m: 0 }); let mapped = 0, pts = 0;
  const tEls = {}; $$('[data-t]').forEach(e => (tEls[e.dataset.t] = tEls[e.dataset.t] || []).push(e)); const bars = {}; $$('[data-bar]').forEach(e => bars[e.dataset.bar] = e);
  function setT(k, v) { (tEls[k] || []).forEach(e => e.textContent = v); }
  function bindStick(el, S) {
    const knob = $('.knob', el); let id = null;
    const upd = e => {
      const r = el.getBoundingClientRect(); const rad = r.width * .33; let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const d = Math.hypot(dx, dy); if (d > rad) { dx *= rad / d; dy *= rad / d; }
      S.x = dx / rad; S.y = -dy / rad; knob.style.transition = 'none'; knob.style.transform = `translate(${dx}px,${dy}px)`;
    };
    el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); el.classList.add('drag'); upd(e); e.preventDefault(); });
    el.addEventListener('pointermove', e => { if (e.pointerId === id) upd(e); });
    const end = e => { if (e.pointerId !== id) return; id = null; S.x = 0; S.y = 0; el.classList.remove('drag'); knob.style.transition = 'transform .35s cubic-bezier(.34,1.56,.64,1)'; knob.style.transform = ''; };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  bindStick($('#stickL'), sticks.L); bindStick($('#stickR'), sticks.R);
  $$('[data-trig]').forEach(b => { const k = b.dataset.trig; const on = v => { trig[k] = v; b.classList.toggle('on', !!v); }; b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); on(1); }); b.addEventListener('pointerup', () => on(0)); b.addEventListener('pointercancel', () => on(0)); });
  $$('[data-act]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.act; ctl[k] = !ctl[k]; b.setAttribute('aria-pressed', ctl[k]); }));
  const KS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
  function ctlActive() { const r = ctlSec.getBoundingClientRect(); return r.top < VH * .3 && r.bottom > VH * .7; }
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase(); if (!ctlActive() || e.target.closest('input,textarea,select,dialog')) return;
    if (k === 'r') { Object.assign(ctl, { x: 0, y: 1.2, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0 }); GRID.forEach(g => g.m = 0); return; }
    if (KS.has(k)) { keys[k] = 1; if (k.startsWith('arrow')) e.preventDefault(); if (k === 'q' || k === 'e') $(`[data-trig="${k}"]`).classList.add('on'); }
  });
  addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys[k] = 0; if (k === 'q' || k === 'e') $(`[data-trig="${k}"]`).classList.remove('on'); });
  let telT = 0;
  reg(ctlCv, (t, dt) => {
    const [x, w, h] = cv(ctlCv);
    const lx = clamp(sticks.L.x + (keys.d || 0) - (keys.a || 0), -1, 1), ly = clamp(sticks.L.y + (keys.w || 0) - (keys.s || 0), -1, 1);
    const rx = clamp(sticks.R.x + (keys.arrowright || 0) - (keys.arrowleft || 0), -1, 1), ry = clamp(sticks.R.y + (keys.arrowup || 0) - (keys.arrowdown || 0), -1, 1);
    const boost = (keys.e || trig.e) ? 1.9 : (keys.q || trig.q) ? .45 : 1;
    ctl.spin = lerp(ctl.spin, ctl.awake ? 1 : 0, Math.min(1, dt * 2));
    if (ctl.awake) {
      ctl.yaw += lx * 1.7 * dt * boost; const fwd = ry * 2.2 * boost, side = rx * 2.2 * boost;
      const tvx = Math.sin(ctl.yaw) * fwd + Math.cos(ctl.yaw) * side, tvz = Math.cos(ctl.yaw) * fwd - Math.sin(ctl.yaw) * side;
      const k = Math.min(1, dt * 2.5); ctl.vx = lerp(ctl.vx, tvx, k); ctl.vz = lerp(ctl.vz, tvz, k); ctl.vy = lerp(ctl.vy, ly * 1.6, Math.min(1, dt * 3));
      ctl.tilt = lerp(ctl.tilt, ry * .32 * Math.min(boost, 1.3), Math.min(1, dt * 4)); ctl.roll = lerp(ctl.roll, -rx * .32 * Math.min(boost, 1.3), Math.min(1, dt * 4));
    }
    else { ctl.vx *= .92; ctl.vz *= .92; ctl.vy = lerp(ctl.vy, -1.4, Math.min(1, dt * 2)); ctl.tilt = lerp(ctl.tilt, 0, Math.min(1, dt * 4)); ctl.roll = lerp(ctl.roll, 0, Math.min(1, dt * 4)); }
    ctl.x = clamp(ctl.x + ctl.vx * dt, -4.2, 4.2); ctl.z = clamp(ctl.z + ctl.vz * dt, -4.2, 4.2); ctl.y = clamp(ctl.y + ctl.vy * dt, .34, 3.2);
    if (ctl.awake && ctl.scan && ctl.y > .4) { const rr = .35 + ctl.y * .3; let nm = 0; for (const g of GRID) { if (!g.m && Math.hypot(g.x - ctl.x, g.z - ctl.z) < rr) { g.m = t; nm++; } } mapped += nm; pts += Math.round(240000 * dt); }
    const cam = camera({ cx: w / 2, cy: h * .5, f: Math.min(w * 1.05, h * 1.7), dist: 10, yaw: -.55 + Math.sin(t * .1) * .08, pitch: .48 });
    for (const g of GRID) { const P = cam([g.x, 0, g.z]); if (g.m) { const age = clamp((t - g.m) / .8); x.fillStyle = `rgba(95,191,208,${.4 + .5 * age})`; const s = 2 + (1 - age) * 4; x.fillRect(P[0] - s / 2, P[1] - s / 2, s, s); } else { x.fillStyle = 'rgba(29,42,49,.2)'; x.fillRect(P[0] - .75, P[1] - .75, 1.5, 1.5); } }
    const sh = cam([ctl.x, 0, ctl.z]); const sk = 1 / (1 + ctl.y * .4); x.fillStyle = `rgba(29,42,49,${.12 * sk})`; x.beginPath(); x.ellipse(sh[0], sh[1], sh[3] * .85 * sk, sh[3] * .3 * sk, 0, 0, 7); x.fill();
    if (ctl.awake && ctl.scan && ctl.y > .4) {
      const rr = .35 + ctl.y * .3; const S = cam([ctl.x + Math.sin(ctl.yaw) * .17, ctl.y - .17, ctl.z + Math.cos(ctl.yaw) * .17]); x.beginPath();
      for (let i = 0; i <= 32; i++) { const a = i / 32 * Math.PI * 2; const P = cam([ctl.x + Math.cos(a) * rr, 0, ctl.z + Math.sin(a) * rr]); i ? x.lineTo(P[0], P[1]) : x.moveTo(P[0], P[1]); } x.closePath();
      x.fillStyle = 'rgba(143,227,240,.14)'; x.fill(); x.strokeStyle = 'rgba(95,191,208,.55)'; x.stroke();
      x.strokeStyle = 'rgba(95,191,208,.25)'; x.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + t; const P = cam([ctl.x + Math.cos(a) * rr, 0, ctl.z + Math.sin(a) * rr]); x.moveTo(S[0], S[1]); x.lineTo(P[0], P[1]); } x.stroke();
    }
    drawDrone(x, cam, { pos: [ctl.x, ctl.y + (ctl.awake ? Math.sin(t * 2) * .03 : 0), ctl.z], yaw: ctl.yaw, tilt: ctl.tilt, roll: ctl.roll, t, spin: ctl.spin, lights: ctl.lights, s: 1.1 });
    const hd = ((ctl.yaw * 180 / Math.PI) % 360 + 360) % 360; needle.setAttribute('x2', (Math.sin(ctl.yaw) * 96).toFixed(2)); needle.setAttribute('y2', (Math.cos(ctl.yaw) * 26).toFixed(2));
    if (t - telT > .08) {
      telT = t; const sp = Math.hypot(ctl.vx, ctl.vz) * 4.5; const pd = Math.round(ctl.tilt * 180 / Math.PI), rd = Math.round(-ctl.roll * 180 / Math.PI); const mp = Math.round(mapped / GRID.length * 100);
      setT('hdg', String(Math.round(hd)).padStart(3, '0') + '°'); setT('pit', (pd < 0 ? '-' : ' ') + String(Math.abs(pd)).padStart(2, '0') + '°'); setT('rol', (rd < 0 ? '-' : ' ') + String(Math.abs(rd)).padStart(2, '0') + '°');
      setT('spd', sp.toFixed(1)); setT('alt', (ctl.y * 10).toFixed(1)); setT('map', mp + '%'); setT('pts', pts > 999999 ? (pts / 1e6).toFixed(1) + 'M' : pts > 999 ? Math.round(pts / 1000) + 'K' : pts);
      ctl.bat = Math.max(12, ctl.bat - (ctl.awake ? .002 : 0)); setT('bat', Math.round(ctl.bat));
      if (bars.hdg) { bars.hdg.style.transform = `scaleX(${hd / 360})`; bars.pit.style.transform = `scaleX(${Math.abs(pd) / 20})`; bars.rol.style.transform = `scaleX(${Math.abs(rd) / 20})`; bars.spd.style.transform = `scaleX(${clamp(sp / 20)})`; bars.map.style.transform = `scaleX(${mp / 100})`; }
    }
  });

  /* ---------- SOFTWARE pipeline ---------- */
  const pipe = $('#pipe'), pTime = $('#pipeTime'), pFill = $('#pipeFill'), pDot = $('#pipeDot'), pSt = $$('#pStages li'), pFiles = $$('#files span'), pState = $('#pipeState'); let pipeT0 = null;
  const PS = ['Reading candles', 'Price under the line, armed', 'Buying through Jupiter', 'Burning what it bought', 'Logged on chain'];
  reg(pipe, (t) => {
    if (pipeT0 === null) pipeT0 = t; const cyc = (t - pipeT0) % 8, p = ease(clamp(cyc / 6)); const mins = p * 4.8;
    pTime.innerHTML = String(Math.floor(mins)).padStart(2, '0') + ':' + String(Math.floor((mins % 1) * 60)).padStart(2, '0') + '<small>min</small>';
    pFill.style.transform = `scaleX(${p})`; pDot.style.left = (p * 100) + '%'; const si = Math.min(4, Math.floor(p * 4.999)); pSt.forEach((l, i) => l.classList.toggle('on', i <= si && p > 0)); pState.textContent = p >= 1 ? PS[4] : PS[si];
    pFiles.forEach((f, i) => f.classList.toggle('on', p > .55 + i * .12));
  });

  /* ---------- TERRAIN ---------- */
  const terSec = $('#terrain'), terCv = $('#terCv'), terOver = $('#terOver'), terClip = $('#terClip'), terFoot = $('#terFoot'), terLine = $('#terLine'), hsWrap = $('#hsWrap');
  const TC = 100, TR = 44, TH = new Float32Array(TC * TR); const PK = [[.5, .22, 1, .11], [.27, .42, .72, .1], [.73, .4, .82, .1], [.6, .72, .5, .09], [.16, .7, .45, .1], [.88, .18, .55, .09], [.38, .12, .6, .08]];
  for (let j = 0; j < TR; j++)for (let i = 0; i < TC; i++) {
    const u = i / (TC - 1), v = j / (TR - 1); let hh = 0; for (const p of PK) { const d2 = ((u - p[0]) ** 2 + ((v - p[1]) * .85) ** 2) / (p[3] * p[3]); hh += p[2] * Math.exp(-d2); }
    hh += .05 * Math.sin(u * 31 + v * 7) * Math.sin(v * 17) + .04 * Math.abs(Math.sin(u * 57 - v * 21)) + .02 * Math.sin(u * 120); hh *= Math.pow(Math.sin(Math.PI * u), .35); TH[j * TC + i] = Math.max(0, hh);
  }
  function tPt(i, j, w, h) { const u = i / (TC - 1), v = j / (TR - 1), k = .6 + .4 * v; return [w / 2 + (u - .5) * w * 1.0 * k, lerp(h * .4, h * .95, Math.pow(v, 1.08)) - TH[j * TC + i] * h * .3 * k]; }
  const HS = [{ n: '24h high', u: .5, v: .22, d: [['Price', 'the peak'], ['Window', '24 hours'], ['Line', 'moves up with it']] }, { n: 'Trigger line', u: .73, v: .4, d: [['Sits at', '-30%'], ['Checked', 'every 5 min'], ['State', 'Armed under it', 1]] },
  { n: 'Catch', u: .39, v: .33, d: [['Spends', '20% of reserve'], ['Route', 'Jupiter'], ['Cooldown', '1 hour', 1]] }, { n: 'Burn', u: .27, v: .42, d: [['Burned', '100% of the buy'], ['Memo', 'ctrl:catch'], ['Proof', 'Solscan link']] }];
  HS.forEach(hs => {
    let bi = Math.round(hs.u * (TC - 1)), bj = Math.round(hs.v * (TR - 1)); hs.i = bi; hs.j = bj;
    const el = document.createElement('div'); el.className = 'hs'; el.innerHTML = `<span class="stem"></span><span class="halo"></span><button type="button" aria-label="${hs.n} details"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M12 5v14"/></svg></button><div class="card"><p class="mono">${hs.n}</p><p class="mono" style="margin-top:4px;color:${hs.d.some(d => d[2]) ? '#0f7f92' : 'var(--haze)'}">${hs.d.some(d => d[2]) ? '● Autopilot armed' : '○ Autopilot watching'}</p><dl>${hs.d.map(d => `<div><dt>${d[0]}</dt><dd${d[2] ? ' class="warn"' : ''}>${d[1]}</dd></div>`).join('')}</dl></div>`; hsWrap.appendChild(el); hs.el = el;
  });
  let terP = 0;
  reg(terCv, (t) => {
    const [x, w, h] = cv(terCv); const p = terP; const rev = clamp((p - .1) / .58) * TR;
    const bg = x.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#cfe3eb'); bg.addColorStop(.42, '#dcebf0'); bg.addColorStop(.7, '#e2eef2'); bg.addColorStop(1, '#e8f1f4'); x.fillStyle = bg; x.fillRect(0, 0, w, h);
    const nr = Math.min(TR, Math.ceil(rev));
    for (let j = 0; j < nr; j++) {
      const part = clamp(rev - j); const v = j / (TR - 1); const imax = Math.floor((TC - 1) * (j === nr - 1 ? part : 1)); if (imax < 1) continue;
      x.beginPath(); let P = tPt(0, j, w, h); x.moveTo(P[0], P[1]); for (let i = 1; i <= imax; i++) { P = tPt(i, j, w, h); x.lineTo(P[0], P[1]); }
      const last = P; x.lineTo(last[0], h); x.lineTo(tPt(0, j, w, h)[0], h); x.closePath(); x.fillStyle = bg; x.fill();
      x.beginPath(); P = tPt(0, j, w, h); x.moveTo(P[0], P[1]); for (let i = 1; i <= imax; i++) { P = tPt(i, j, w, h); x.lineTo(P[0], P[1]); }
      const head = j === nr - 1 && rev < TR; x.strokeStyle = head ? GL2 : `rgba(29,42,49,${.22 + .55 * v})`; x.lineWidth = head ? 1.8 : 1; if (head) { x.shadowColor = GL; x.shadowBlur = 10; } x.stroke(); x.shadowBlur = 0;
    }
    const g2 = x.createRadialGradient(w / 2, 0, 0, w / 2, 0, w * .8); g2.addColorStop(0, 'rgba(255,255,255,.35)'); g2.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g2; x.fillRect(0, 0, w, h * .7);
    HS.forEach(hs => { const P = tPt(hs.i, hs.j, w, h); hs.el.style.transform = `translate(${P[0]}px,${P[1]}px)`; hs.el.dataset.side = P[0] > w * .62 ? 'left' : 'right'; hs.el.classList.toggle('show', rev > hs.j + 1.5); });
    terLine.textContent = String(Math.floor(rev)).padStart(3, '0');
    // overlay: drone + lasers
    const [o, ow, oh] = cv(terOver); const dX = ow / 2 + Math.sin(t * .35) * ow * .16, dY = oh * .3 + Math.sin(t * 1.2) * 4;
    if (rev < TR && rev > 0) {
      const j = Math.min(TR - 1, Math.floor(rev)); o.strokeStyle = 'rgba(95,191,208,.28)'; o.lineWidth = .8; o.beginPath();
      const ic = Math.round(((dX - ow / 2) / (ow * (.6 + .4 * j / (TR - 1))) + .5) * (TC - 1)); for (let k = -18; k <= 18; k += 3) { const i = clamp(ic + k, 0, TC - 1); const P = tPt(i, j, ow, oh); o.moveTo(dX, dY + 8); o.lineTo(P[0], P[1]); } o.stroke();
    }
    const ocam = camera({ cx: dX, cy: dY, f: Math.min(ow, oh) * .5, dist: 7, yaw: .4, pitch: .45 }); drawDrone(o, ocam, { pos: [0, 0, 0], yaw: Math.sin(t * .35) * .3, tilt: .05, roll: Math.cos(t * .35) * .08, t, spin: 1, lights: true });
  });

  /* ---------- FOOTER viewer ---------- */
  const viewer = $('#viewer'), viewCv = $('#viewCv'), dragHint = $('#dragHint'); let vYaw = .6, vVel = .25, vDrag = null;
  viewer.addEventListener('pointerdown', e => { vDrag = { x: e.clientX, t: performance.now() }; viewer.setPointerCapture(e.pointerId); dragHint.style.opacity = 0; });
  viewer.addEventListener('pointermove', e => { if (!vDrag) return; const dx = e.clientX - vDrag.x; vDrag.x = e.clientX; vYaw += dx * .01; vVel = dx * .6; });
  const vEnd = () => { vDrag = null; }; viewer.addEventListener('pointerup', vEnd); viewer.addEventListener('pointercancel', vEnd);
  viewer.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { vVel = -2.2; e.preventDefault(); } if (e.key === 'ArrowRight') { vVel = 2.2; e.preventDefault(); } });
  reg(viewCv, (t, dt) => {
    const [x, w, h] = cv(viewCv); if (!vDrag) { vYaw += vVel * dt; vVel = lerp(vVel, .25, Math.min(1, dt * 1.5)); }
    const cam = camera({ cx: w / 2, cy: h * .52, f: Math.min(w * .9, h * 2.2), dist: 6, yaw: 0, pitch: .32 });
    const sh = cam([0, -.62, 0]); x.fillStyle = 'rgba(29,42,49,.08)'; x.beginPath(); x.ellipse(sh[0], sh[1], sh[3] * 1.1, sh[3] * .24, 0, 0, 7); x.fill();
    x.strokeStyle = 'rgba(29,42,49,.12)'; x.setLineDash([2, 4]); x.beginPath(); x.ellipse(sh[0], sh[1], sh[3] * 1.5, sh[3] * .36, 0, 0, 7); x.stroke(); x.setLineDash([]);
    for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2 + vYaw; const P = cam([Math.cos(a) * 1.5, -.62, Math.sin(a) * 1.5]); x.fillStyle = i % 9 === 0 ? INK : 'rgba(29,42,49,.25)'; x.fillRect(P[0] - 1, P[1] - 1, 2, 2); }
    drawDrone(x, cam, { pos: [0, Math.sin(t * 1.1) * .05, 0], yaw: vYaw, tilt: .05, roll: 0, t, spin: 1, lights: true, s: 1.25 });
    x.font = `600 10px ${MONO}`; x.fillStyle = 'rgba(125,138,145,1)'; x.fillText('HDG ' + String(Math.round(((vYaw * 180 / Math.PI) % 360 + 360) % 360)).padStart(3, '0') + '°', w / 2 - 28, h * .92);
  });

  /* ---------- hand-off to app.js (launch dialog, routes, live HUD) ---------- */
  window.CTRLSite = { setMenu };

  /* ---------- scroll tick ---------- */
  function scrollTick() {
    const st = scrollY, max = document.documentElement.scrollHeight - VH; ringArc.style.strokeDashoffset = 128.8 * (1 - clamp(st / Math.max(1, max)));
    let ci = 0; navSecs.forEach((s, i) => { if (s.getBoundingClientRect().top < VH * .5) ci = i; }); reel.style.transform = `translateY(${-34 * ci}px)`;
    $$('[data-words]').forEach(el => {
      let p; if (el._r) { p = clamp((prog(el._sec) - el._r[0]) / (el._r[1] - el._r[0])); } else { const r = el.getBoundingClientRect(); p = clamp((VH * .9 - r.top) / (VH * .55)); }
      const n = Math.round(p * el._w.length); if (el._n !== n) { el._n = n; el._w.forEach((w, i) => w.classList.toggle('on', i < n)); }
    });
    $$('[data-letters]').forEach(el => { const p = prog(el._sec); const lit = clamp(p * 2.2) * el._l.length; el._l.forEach((s, i) => { const k = clamp(lit - i + 1); s.style.color = `rgb(${Math.round(lerp(198, 29, k))},${Math.round(lerp(205, 42, k))},${Math.round(lerp(208, 49, k))})`; }); });
    const np = prog(numSec); arcMain.style.strokeDashoffset = 314.16 * (1 - clamp(np * 1.15)); setNum(Math.min(2, Math.floor(np * 3)));
    const sp = prog(solSec); setSol(Math.min(3, Math.floor(sp * 4))); const sub = (sp * 4) % 1; const ci2 = Math.min(3, Math.floor(sub * 4)); $$('li', chipUls[solK]).forEach((l, i) => l.classList.toggle('on', i === ci2));
    setCap(Math.min(2, Math.floor(prog(capSec) * 3)));
    terP = prog(terSec); const c = eo(clamp(terP / .22)); terClip.style.clipPath = `inset(${lerp(58, 14, c)}% ${lerp(6, 3, c)}% ${lerp(6, 4, c)}% ${lerp(6, 3, c)}% round 24px)`; terFoot.style.opacity = clamp((terP - .2) / .15);
  }
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now; const t = now / 1000;
    if (FINE) { cx = lerp(cx, tx, .22); cy = lerp(cy, ty, .22); cur.style.transform = `translate(${cx}px,${cy}px)`; }
    scrollTick(); for (const r of R) if (vis.get(r.el)) r.fn(t, dt); requestAnimationFrame(loop);
  }
  setSol(0); setCap(0); setNum(0); requestAnimationFrame(loop);
})();
