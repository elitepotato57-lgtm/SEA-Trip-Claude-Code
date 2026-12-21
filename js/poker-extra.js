/* ---------- poker extras (Dylan, 20 Dec 2026, third round): the crab that walks across the table once a game, and the
   commentator (developers only) ---------- */

/* The crab: once a game, at least five minutes in (and up to two more: the same moment on every phone, worked out from the game's
   start and its id), a horn-eyed ghost crab (the sandy beach crab of Thailand, black eyes on tall stalks with little horns, one
   claw bigger than the other) creeps out from under the jungle on the right, freezes, dashes down the sand, climbs over the rail,
   crosses the felt just below the pot in quick bursts (stopping still in between, eyes twitching), climbs out over the
   left rail and runs off the screen. It's drawn on the phone (no picture), on a small canvas under everything on the table
   (cards, chips, seats, the tally), so it never covers anything and can't be tapped. */
const PK_CRAB_AFTER = 300e3, PK_CRAB_SPREAD = 120e3;
const pkCrabHash = t => { let h = 2166136261; for (const ch of String(t)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const pkCrabDue = P => (typeof P.cfg.t === "number" ? P.cfg.t : P.openAt || 0) + PK_CRAB_AFTER + pkCrabHash(P.pid + ":" + P.k) % PK_CRAB_SPREAD;
function pkCrabCheck(){
  const P = PK; if (!P || P.crab || P.loading || !P.live || !P.box || P.actSig === "final" || document.hidden) return;
  const key = P.pid + ":" + P.k, seen = lsGet("pk-crab", {}) || {};
  if (seen[key] || pkNow() < pkCrabDue(P)) return;
  const keep = Object.keys(seen).slice(-30).reduce((o, k) => (o[k] = 1, o), {}); keep[key] = 1; lsSet("pk-crab", keep);
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  pkCrabGo();
}
// the walk, in the table's own mockup pixels (j: from the bottom of the leaves at the right edge instead; m: whichever is lower of
// that and a point on the table, so it stops to look round just clear of the tally's sign), across the felt between the pot and
// the bets; pause: stands still
const PK_CRAB_PATH = [
  {to:[792, -70, "j"]},
  {to:[742, 8, "j"], dur:1.3, ease:"creep", snd:"sand"},
  {to:[734, [34, 332], "m"], dur:1, ease:"creep"},
  {pause:1.3},
  {to:[668, 474], dur:0.9, ease:"dash", snd:"sand"},
  {pause:0.6},
  {to:[606, 490], dur:1, ease:"climb", snd:"scuttle"},
  {to:[560, 494], dur:0.55, ease:"climb", snd:"scuttle"},
  {pause:1},
  {to:[468, 492], dur:0.7, ease:"dash", snd:"sand"},
  {pause:1.5},
  {to:[288, 496], dur:0.75, ease:"dash", snd:"sand"},
  {pause:0.9},
  {to:[200, 495], dur:0.5, ease:"dash", snd:"sand"},
  {to:[150, 494], dur:0.8, ease:"climb", snd:"scuttle"},
  {to:[104, 498], dur:0.55, ease:"climb", snd:"scuttle"},
  {to:[-95, 522], dur:0.9, ease:"dash", snd:"sand"}];
const PK_CRAB_JUNGLE = 488;                     // the jungle's leaves come down to here at the right edge (its own pixels)
// how high things are where the crab walks: the sand 0, the felt 8 and the wooden rails 18 (only on its way across)
const pkCrabSurf = (x, y) => {
  if (y < 478 || y > 560) return 0;
  const band = (a, b, e) => Math.max(0, Math.min(1, (x - a) / e + 0.5)) * Math.max(0, Math.min(1, (b - x) / e + 0.5));
  return Math.max(18 * band(126, 171, 10), 8 * band(166, 589, 7), 18 * band(583, 628, 10));      // (measured off table.webp at y 496)
};
// the canvas (mockup pixels) and where the crab's middle sits on it; the table seen at an angle: depth squashed, heights go up
const PK_CRAB_W = 230, PK_CRAB_H = 180, PK_CRAB_OX = 115, PK_CRAB_OY = 128, PK_CRAB_K = 0.62, PK_CRAB_M = 0.85;
// its walking legs, right side (the left mirrors them): where each joins the shell, where its tip rests, the thigh and the rest
const PK_CRAB_LEGS = [[[21.5, 4], [44, 20], 28, 34], [[22, -3], [51, 5], 32, 38], [[19.5, -9.5], [49, -11], 30, 36], [[15.5, -14.5], [39, -26], 25, 31]];
let pkCrabTex = null, pkCrabJungle = null;
// only the leaves of the jungle's picture (it has sand painted into its lower part), to draw back over the crab as it comes out
function pkCrabLeaves(im){
  try {
    const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext("2d"); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
    for (let i = 0; i < px.length; i += 4){
      const r = px[i], gr = px[i + 1], b = px[i + 2], sum = r + gr + b;
      let a = Math.max(0, Math.min(1, (gr - Math.max(r, b) - 2) / 12));
      if (sum < 170) a = Math.max(a, Math.min(1, (170 - sum) / 60));
      px[i + 3] = Math.round(px[i + 3] * a);
    }
    g.putImageData(d, 0, 0);
    return c;
  } catch(e){ return 1; }
}
function pkCrabGo(){
  const P = PK; if (!P || !P.box || P.crab) return false;
  const pk = $(".pk", P.box), stage = $("#pkView", P.box), tray = $(".pk-tray0", P.box);
  if (!pk || !stage || !tray) return false;
  if (!pkCrabJungle){ const im = new Image(); im.onload = () => { pkCrabJungle = pkCrabLeaves(im); }; im.src = "img/poker/jungle.webp"; pkCrabJungle = 1; }
  if (!pkCrabTex) pkCrabTex = pkCrabSpeckle();
  const cv = document.createElement("canvas");
  cv.className = "pk-crab"; cv.setAttribute("aria-hidden", "true");
  pk.insertBefore(cv, stage);
  // the walk as a timeline: each step starts where the one before ended
  let t = 0; const steps = [];
  PK_CRAB_PATH.forEach((p, i) => { if (!i) return; const d = p.pause || p.dur; steps.push(Object.assign({t0:t, t1:t + d}, p)); t += d; });
  if (typeof pkCmSay === "function") pkCmSay(pkCmLine("crab", "crab" + P.k, {}), 2, Date.now() + 2600);
  P.crab = {cv, pk, tray, t0:performance.now(), last:0, steps, total:t, ph:0, w:0, th:null, x:0, y:0, snd:-1, seed:Math.random() * 100};
  requestAnimationFrame(() => pkCrabFrame(P));
  return true;
}
// little dark and pale flecks for the shell
function pkCrabSpeckle(){
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"); let r = 7;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++){
    const dark = rnd() < 0.6;
    g.fillStyle = dark ? `rgba(110,80,45,${0.25 + rnd() * 0.4})` : `rgba(255,248,225,${0.3 + rnd() * 0.4})`;
    g.beginPath(); g.arc(rnd() * 64, rnd() * 64, 0.3 + rnd() * (dark ? 0.9 : 0.6), 0, 7); g.fill();
  }
  return c;
}
const pkCrabEase = (e, u) => e === "creep" ? u * (0.85 + 0.15 * Math.sin(u * 9)) : 0.5 - 0.5 * Math.cos(Math.PI * u);
// where the crab is at time t: in the table's own coordinates, and the bit of the walk it's on
function pkCrabAt(C, t, dyU){
  const pt = p => p[2] === "j" ? [p[0], pkCrabFromAbs(PK_CRAB_JUNGLE + p[1], dyU)] : p[2] === "m" ? [p[0], Math.max(pkCrabFromAbs(PK_CRAB_JUNGLE + p[1][0], dyU), p[1][1])] : [p[0], p[1]];
  let at = pt(PK_CRAB_PATH[0].to), cur = null;
  for (const s of C.steps){
    if (s.pause){ if (t < s.t1){ cur = s; break; } continue; }
    const to = pt(s.to);
    if (t < s.t1){ const u = pkCrabEase(s.ease, Math.max(0, (t - s.t0) / (s.t1 - s.t0))); at = [at[0] + (to[0] - at[0]) * u, at[1] + (to[1] - at[1]) * u]; cur = s; break; }
    at = to;
  }
  return {x:at[0], y:at[1], step:cur};
}
// a point measured from the top of the screen (in mockup pixels) in the table's own coordinates (which grow with the table)
const pkCrabFromAbs = (yAbs, dyU) => { const y = yAbs - dyU; return y >= PK_TRAY_Y ? y : PK_TK_BASE + (y - PK_TK_BASE) / PK_GROW[1]; };
function pkCrabFrame(P){
  const C = P.crab; if (!C) return;
  if (PK !== P || !C.cv.isConnected || document.hidden){ pkCrabEnd(P); return; }
  const now = performance.now(), t = (now - C.t0) / 1000, dt = Math.min(0.05, C.last ? (now - C.last) / 1000 : 0.016); C.last = now;
  if (t > C.total + 0.2){ pkCrabEnd(P); return; }
  const u = C.pk.clientWidth / 756; if (!(u > 0)){ pkCrabEnd(P); return; }
  const dyU = C.tray.offsetTop / u - PK_TRAY_Y;
  const a = pkCrabAt(C, t, dyU);
  // its sounds: a scurry over the sand and felt, little clicks of its feet on the wood
  const si = a.step ? C.steps.indexOf(a.step) : -1;
  if (si !== C.snd){ C.snd = si; if (a.step && a.step.snd){ pkSnd(a.step.snd); if (a.step.t1 - a.step.t0 > 0.8) pkSnd(a.step.snd, 0.55); } }
  // how fast it's going (on the ground, so going down the screen counts for more), which way it faces: crabs go sideways
  const gx = a.x - (C.x || a.x), gy = (a.y - (C.y || a.y)) / PK_CRAB_K, dist = Math.hypot(gx, gy), speed = dt > 0 ? dist / dt : 0;
  C.x = a.x; C.y = a.y;
  if (speed > 12){
    let want = Math.atan2(gy, gx) - Math.PI; want = Math.atan2(Math.sin(want), Math.cos(want));
    if (C.th == null) C.th = want;
    const d = Math.atan2(Math.sin(want - C.th), Math.cos(want - C.th)); C.th += d * (1 - Math.exp(-dt * 7));
  }
  if (C.th == null){ const n = pkCrabAt(C, 1, dyU); C.th = Math.atan2((n.y - a.y) / PK_CRAB_K, n.x - a.x) - Math.PI; }
  C.ph += dist / 30;                                                         // a step for every 30 pixels or so
  C.w += (Math.min(1, speed / 55) - C.w) * (1 - Math.exp(-dt * 10));         // how much its legs move
  // the canvas sits round it, under the table's stage
  const dpr = Math.min(2.5, window.devicePixelRatio || 1), W = Math.round(PK_CRAB_W * u * dpr), H = Math.round(PK_CRAB_H * u * dpr);
  if (C.cv.width !== W || C.cv.height !== H){ C.cv.width = W; C.cv.height = H; C.cv.style.width = PK_CRAB_W * u + "px"; C.cv.style.height = PK_CRAB_H * u + "px"; }
  const sx = pkMx(a.x), sy = pkMy(a.y) + dyU;                                // where it is on the screen (mockup pixels)
  const left = sx - PK_CRAB_OX, top = sy - PK_CRAB_OY;
  C.cv.style.transform = `translate3d(${(left * u).toFixed(2)}px,${(top * u).toFixed(2)}px,0)`;
  const g = C.cv.getContext("2d"), sc = u * dpr;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  // fading in as it comes out from the leaves, out as it goes off the screen
  g.globalAlpha = Math.min(1, t / 0.4, (C.total - t) / 0.35 + 0.15);
  pkCrabDraw(g, C, t, sc, a, u);
  g.globalAlpha = 1;
  // under the jungle at the start: the leaves are drawn back over it (only where the crab is)
  if (top < 660 && pkCrabJungle && pkCrabJungle.getContext){
    const x0 = Math.max(0, left), y0 = Math.max(0, top), x1 = Math.min(756, left + PK_CRAB_W), y1 = Math.min(640, top + PK_CRAB_H);
    if (x1 > x0 && y1 > y0){
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-atop";
      const k = pkCrabJungle.width / 756;
      g.drawImage(pkCrabJungle, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k, (x0 - left) * sc, (y0 - top) * sc, (x1 - x0) * sc, (y1 - y0) * sc);
      g.globalCompositeOperation = "source-over";
    }
  }
  requestAnimationFrame(() => pkCrabFrame(P));
}
function pkCrabEnd(P){ const C = P.crab; if (!C) return; C.cv.remove(); P.crab = null; }
// the crab itself: legs (each a thigh and a shin worked out so its foot stays put on the ground while it steps), the shell,
// the claws in front and the eyes up on their stalks, with soft shadows under it all
function pkCrabDraw(g, C, t, sc, a, u){
  const K = PK_CRAB_K, M = PK_CRAB_M, OX = PK_CRAB_OX, OY = PK_CRAB_OY, th = C.th, c = Math.cos(th), s = Math.sin(th), w = C.w;
  const surfB = pkCrabSurf(a.x, a.y);
  // the height of the ground under a point near the crab (local coordinates): the rails and the felt on its way across
  const surfAt = (lx, ly) => pkCrabSurf(a.x + (c * lx - s * ly) / PK_GROW[0], a.y + K * (s * lx + c * ly));
  const pr = (x, y, z) => [OX + c * x - s * y, OY + K * (s * x + c * y) - M * (z - surfB)];
  // the legs first, so the shell lies over where they join it
  const legs = [], A = 9 * w;
  let zSum = 0;
  PK_CRAB_LEGS.forEach(([base, rest, L1, L2], i) => [1, -1].forEach(sd => {
    const off = ((i + (sd > 0 ? 0 : 1)) % 2) * 0.5, p = ((C.ph + off) % 1 + 1) % 1;
    let st, lift = 0;
    if (p < 0.62) st = 1 - 2 * p / 0.62; else { const q = (p - 0.62) / 0.38; st = -1 + 2 * q * q * (3 - 2 * q); lift = Math.sin(Math.PI * q) * 5.5 * w; }
    // standing still it shifts its feet a little now and then
    const idle = (1 - w) * 0.8 * Math.sin(t * 1.7 + i * 2.1 + sd);
    const tx = sd * rest[0] - st * A + idle, ty = rest[1] + idle * 0.4, tz = surfAt(tx, ty) + lift;
    legs.push({i, sd, base:[sd * base[0], base[1]], tip:[tx, ty, tz], L1, L2});
    zSum += tz - lift;
  }));
  const bob = 0.7 * Math.sin(C.ph * Math.PI * 4) * w, breathe = 0.25 * Math.sin(t * 2.4);
  const zb = 0.5 * surfB + 0.5 * zSum / legs.length + 8.5 + bob + breathe;
  legs.forEach(L => {
    const B = [L.base[0], L.base[1], zb - 1.5], T = L.tip;
    let hx = T[0] - B[0], hy = T[1] - B[1], h = Math.hypot(hx, hy) || 1, dz = T[2] - B[2], d = Math.hypot(h, dz);
    const maxD = (L.L1 + L.L2) * 0.985; if (d > maxD){ const f = maxD / d; h *= f; dz *= f; d = maxD; }
    const ux = hx / Math.hypot(hx, hy || 1e-6), uy = hy / Math.hypot(hx, hy || 1e-6);
    const a1 = Math.atan2(dz, h) + Math.acos(Math.max(-1, Math.min(1, (L.L1 * L.L1 + d * d - L.L2 * L.L2) / (2 * L.L1 * d))));
    const Kn = [B[0] + ux * L.L1 * Math.cos(a1), B[1] + uy * L.L1 * Math.cos(a1), B[2] + L.L1 * Math.sin(a1)];
    const Tt = [B[0] + ux * h, B[1] + uy * h, B[2] + dz];
    const J = [Kn[0] + (Tt[0] - Kn[0]) * 0.36, Kn[1] + (Tt[1] - Kn[1]) * 0.36, Kn[2] + (Tt[2] - Kn[2]) * 0.36 + 1.6];
    const D = [Kn[0] + (Tt[0] - Kn[0]) * 0.8, Kn[1] + (Tt[1] - Kn[1]) * 0.8, Kn[2] + (Tt[2] - Kn[2]) * 0.8 + 0.6];
    L.pts = [B, Kn, J, D, Tt];
    L.depth = s * B[0] + c * B[1];
  });
  // shadows on the ground (the light comes from the top left, as on the rest of the table)
  const sh = p => { const zs = surfAt(p[0], p[1]), q = pr(p[0], p[1], zs), hgt = Math.max(0, p[2] - zs); return [q[0] + hgt * 0.32, q[1] + hgt * 0.2]; };
  g.save();
  g.shadowColor = "rgba(46,28,10,.42)"; g.shadowBlur = 3.2 * sc; g.shadowOffsetX = 4000;
  g.setTransform(sc, 0, 0, sc, -4000, 0);
  g.strokeStyle = "#000"; g.lineCap = "round"; g.lineJoin = "round";
  legs.forEach(L => { g.lineWidth = 2.6; g.beginPath(); L.pts.forEach((p, k) => { const q = sh(p); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke(); });
  const bs = sh([0, 0, zb]);
  g.fillStyle = "#000"; g.beginPath(); g.ellipse(bs[0], bs[1], 24, 24 * K * 0.95, th * K, 0, 7); g.fill();
  g.restore();
  // the legs, back ones first
  g.setTransform(sc, 0, 0, sc, 0, 0); g.lineCap = "round"; g.lineJoin = "round";
  legs.slice().sort((p, q) => p.depth - q.depth).forEach(L => pkCrabLeg(g, L.pts.map(p => pr(...p)), L.i));
  // the shell: its side first (a little lower), then the top, lit from the top left
  const mat = z => { const o = pr(0, 0, z); g.setTransform(sc * c, sc * K * s, -sc * s, sc * K * c, sc * o[0], sc * o[1]); };
  const lx = Math.cos(-th) * -0.6 - Math.sin(-th) * -1, ly = Math.sin(-th) * -0.6 + Math.cos(-th) * -1;   // the light, in the crab's own terms
  [["#6E5536", 7], ["#7E6440", 5.8], ["#8E7349", 4.6], ["#9C8153", 3.4], ["#AA8F5F", 2.2], ["#B79C6B", 1.1]].forEach(([col, d]) => { mat(zb - d); pkCrabShell(g); g.fillStyle = col; g.fill(); });
  mat(zb);
  pkCrabShell(g);
  const gr = g.createRadialGradient(lx * 9, ly * 9 - 2, 2, 0, -2, 30);
  gr.addColorStop(0, "#F2E6C6"); gr.addColorStop(0.45, "#D8C192"); gr.addColorStop(0.85, "#B39565"); gr.addColorStop(1, "#987A4D");
  g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  g.globalAlpha *= 0.55; g.fillStyle = g.createPattern(pkCrabTex, "repeat"); g.fillRect(-30, -30, 60, 60); g.globalAlpha /= 0.55;
  // the grooves on its back (an H), a paler band along the front
  g.strokeStyle = "rgba(112,82,44,.42)"; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(-8, 4); g.quadraticCurveTo(-5, -2, -6.5, -9); g.moveTo(8, 4); g.quadraticCurveTo(5, -2, 6.5, -9);
  g.moveTo(-5.5, -2.5); g.quadraticCurveTo(0, -0.5, 5.5, -2.5); g.moveTo(-12, -13); g.quadraticCurveTo(0, -9, 12, -13); g.stroke();
  const fb = g.createLinearGradient(0, 13, 0, 5); fb.addColorStop(0, "rgba(255,246,222,.45)"); fb.addColorStop(1, "rgba(255,246,222,0)");
  g.fillStyle = fb; g.fillRect(-24, 4, 48, 10);
  const hl = g.createRadialGradient(lx * 10, ly * 10, 0, lx * 10, ly * 10, 11);
  hl.addColorStop(0, "rgba(255,255,245,.55)"); hl.addColorStop(1, "rgba(255,255,245,0)");
  g.fillStyle = hl; g.fillRect(-30, -30, 60, 60);
  g.restore();
  pkCrabShell(g); g.strokeStyle = "rgba(92,66,34,.75)"; g.lineWidth = 0.9; g.stroke();
  // the mouthparts under the front edge
  g.fillStyle = "rgba(120,92,58,.8)"; g.beginPath(); g.ellipse(0, 13.2, 4.6, 1.6, 0, 0, 7); g.fill();
  // the claws, held in front: the right one much bigger, as on a ghost crab
  [1, -1].forEach(sd => pkCrabClaw(g, sd, pr, zb, sc, t, sd > 0 ? 1.45 : 1.02, c, s, K, w));
  // the eyes up on their stalks, with the little horns on top (they twitch while it stands still)
  g.setTransform(sc, 0, 0, sc, 0, 0);
  [1, -1].forEach(sd => {
    const tw = (1 - w) * Math.sin(t * 3.1 + sd * 1.3 + C.seed) * Math.max(0, Math.sin(t * 0.9 + sd + C.seed));
    const leanX = sd * (1.5 + tw * 2), leanY = 2.2 + tw * 1.2 - w * 1.2;
    const B = [sd * 11.5, 11.4, zb - 1.5], T = [sd * 12 + leanX, 11.6 + leanY, zb + 15.5 - w * 1.5];
    const at = f => [B[0] + (T[0] - B[0]) * f, B[1] + (T[1] - B[1]) * f, B[2] + (T[2] - B[2]) * f];
    const p0 = pr(...B), p1 = pr(...at(0.5)), e0 = pr(...at(0.38)), em = pr(...at(0.72)), e1 = pr(...T);
    const hn = pr(T[0] + leanX * 0.8, T[1] + leanY * 0.3, T[2] + 7);
    g.strokeStyle = "#7E6440"; g.lineWidth = 4.4; g.beginPath(); g.moveTo(...p0); g.lineTo(...p1); g.stroke();
    g.strokeStyle = "#DCCAA0"; g.lineWidth = 3.2; g.beginPath(); g.moveTo(...p0); g.lineTo(...p1); g.stroke();
    g.strokeStyle = "#120F0C"; g.lineWidth = 5.6; g.beginPath(); g.moveTo(...e0); g.lineTo(...em); g.stroke();
    g.lineWidth = 6.6; g.beginPath(); g.moveTo(...em); g.lineTo(...e1); g.stroke();
    g.strokeStyle = "#2B241E"; g.lineWidth = 4.2; g.beginPath(); g.moveTo(...e0); g.lineTo(...e1); g.stroke();
    const sheen = g.createLinearGradient(e0[0] - 2, e0[1], e1[0] + 2, e1[1]);
    sheen.addColorStop(0, "rgba(120,140,160,0)"); sheen.addColorStop(0.6, "rgba(150,170,190,.55)"); sheen.addColorStop(1, "rgba(120,140,160,.1)");
    g.strokeStyle = sheen; g.lineWidth = 2; g.beginPath(); g.moveTo(e0[0] - sd * 0.8, e0[1]); g.lineTo(e1[0] - sd * 0.8, e1[1]); g.stroke();
    g.fillStyle = "rgba(255,255,255,.9)"; g.beginPath(); g.arc(e1[0] - sd * 1, e1[1] + 0.6, 0.75, 0, 7); g.fill();
    // the horn: thin, dark, curving off the top of the eye
    g.strokeStyle = "#2A1E14"; g.lineWidth = 1.7; g.beginPath(); g.moveTo(...e1);
    g.quadraticCurveTo(e1[0] + sd * 0.4, (e1[1] + hn[1]) / 2, hn[0], hn[1]); g.stroke();
    g.lineWidth = 0.8; g.beginPath(); g.moveTo((e1[0] + hn[0]) / 2, (e1[1] + hn[1]) / 2); g.lineTo(hn[0] + sd * 0.6, hn[1] - 1.4); g.stroke();
  });
}
// the outline of its shell (seen from above, the front towards you), squarish with notches for the eyes
function pkCrabShell(g){
  g.beginPath(); g.moveTo(-19, 12.2);
  g.quadraticCurveTo(-23.5, 12.6, -23.4, 6); g.bezierCurveTo(-24.2, -4, -21.5, -13, -15.5, -18.2); g.quadraticCurveTo(0, -22.5, 15.5, -18.2);
  g.bezierCurveTo(21.5, -13, 24.2, -4, 23.4, 6); g.quadraticCurveTo(23.5, 12.6, 19, 12.2);
  g.lineTo(14.6, 12.6); g.quadraticCurveTo(11.5, 10.2, 8.2, 12.6); g.quadraticCurveTo(0, 15, -8.2, 12.6); g.quadraticCurveTo(-11.5, 10.2, -14.6, 12.6);
  g.closePath();
}
// one leg: thigh, knee, shin and the pointed foot, thick to thin, with a darker edge, a light along the top and fine hairs
function pkCrabLeg(g, q, i){
  const wd = [4.4, 3.7, 2.9, 1.9, 0.35], seg = (p, r, w0, w1) => {
    const dx = r[0] - p[0], dy = r[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    g.beginPath(); g.moveTo(p[0] + nx * w0 / 2, p[1] + ny * w0 / 2); g.lineTo(r[0] + nx * w1 / 2, r[1] + ny * w1 / 2);
    g.lineTo(r[0] - nx * w1 / 2, r[1] - ny * w1 / 2); g.lineTo(p[0] - nx * w0 / 2, p[1] - ny * w0 / 2); g.closePath();
    return [nx * (ny > 0 ? -1 : 1), ny * (ny > 0 ? -1 : 1)];                 // the side facing up the screen, where the light is
  };
  const COL = [["#F1E4C2", "#C9AE7E", "#9C7E50"], ["#EEDFB9", "#C4A776", "#977848"], ["#E6D3A8", "#B9996A", "#8A6B40"], ["#C9A271", "#8F6A3C", "#5E4325"]];
  for (let k = 0; k < 4; k++){
    const p = q[k], r = q[k + 1];
    seg(p, r, wd[k] + 1.1, wd[k + 1] + 1.1); g.fillStyle = "rgba(84,60,32,.9)"; g.fill();
    const up = seg(p, r, wd[k], wd[k + 1]), m = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2], h = wd[k] / 2;
    const lg = g.createLinearGradient(m[0] + up[0] * h, m[1] + up[1] * h, m[0] - up[0] * h, m[1] - up[1] * h);
    lg.addColorStop(0, COL[k][0]); lg.addColorStop(0.55, COL[k][1]); lg.addColorStop(1, COL[k][2]); g.fillStyle = lg; g.fill();
    // a darker band where each part meets the next
    if (k < 3){
      const e = [p[0] + (r[0] - p[0]) * 0.82, p[1] + (r[1] - p[1]) * 0.82];
      seg(e, r, wd[k + 1] * 1.02 + (wd[k] - wd[k + 1]) * 0.18, wd[k + 1]); g.fillStyle = "rgba(150,104,52,.55)"; g.fill();
      g.fillStyle = "#8A6236"; g.beginPath(); g.arc(r[0], r[1], wd[k + 1] * 0.5, 0, 7); g.fill();
    }
  }
  // a pale line along the top of the thigh, and fine hairs along the last two parts
  g.strokeStyle = "rgba(255,250,232,.6)"; g.lineWidth = 0.6; g.beginPath(); g.moveTo(q[0][0], q[0][1] - 1); g.lineTo(q[1][0], q[1][1] - 1.1); g.stroke();
  g.strokeStyle = "rgba(96,70,40,.55)"; g.lineWidth = 0.3; g.beginPath();
  for (let k = 1; k <= 9; k++){
    const f = k / 10, a = k < 6 ? q[2] : q[3], b = k < 6 ? q[3] : q[4], ff = k < 6 ? f * 1.6 : (f - 0.5) * 2;
    const x = a[0] + (b[0] - a[0]) * ff, y = a[1] + (b[1] - a[1]) * ff; g.moveTo(x, y); g.lineTo(x + (i % 2 ? 1.1 : -1.1), y - 1.5);
  }
  g.stroke();
}
// a claw: the arm out to the side and forward, then the hand turned in across the front, its two fingers closing
function pkCrabClaw(g, sd, pr, zb, sc, t, big, c, s, K, w){
  const z = zb - 2.6, B = pr(sd * 14.5, 12, zb - 1.5), E = pr(sd * 21.5, 19.5, z), W = pr(sd * 15, 24.5, z - 0.5);
  g.setTransform(sc, 0, 0, sc, 0, 0);
  [[B, E, 4.6 * big ** 0.5], [E, W, 4.2 * big ** 0.5]].forEach(([p, r, w0]) => {
    g.strokeStyle = "rgba(84,60,32,.9)"; g.lineWidth = w0 + 1.1; g.beginPath(); g.moveTo(...p); g.lineTo(...r); g.stroke();
    g.strokeStyle = "#D3BC8C"; g.lineWidth = w0; g.beginPath(); g.moveTo(...p); g.lineTo(...r); g.stroke();
    g.strokeStyle = "rgba(255,248,226,.6)"; g.lineWidth = w0 * 0.3; g.beginPath(); g.moveTo(p[0], p[1] - w0 * 0.25); g.lineTo(r[0], r[1] - w0 * 0.25); g.stroke();
  });
  // the hand, drawn flat in the crab's own terms
  const o = pr(sd * 9, 27.5, z - 0.8);
  g.setTransform(sc * c, sc * K * s, -sc * s, sc * K * c, sc * o[0], sc * o[1]);
  g.scale(sd * big, big);
  const open = 0.18 + 0.12 * Math.sin(t * 2.2 + sd) * (1 - w);
  g.beginPath(); g.moveTo(5.2, -4.6); g.bezierCurveTo(9.4, -4.4, 9.8, 4.6, 5, 5); g.bezierCurveTo(1, 5.4, -3, 4.6, -3.6, 3);
  g.bezierCurveTo(-5.6, 1.4, -5.6, -2.6, -3.2, -3.8); g.bezierCurveTo(-1, -4.8, 2, -4.8, 5.2, -4.6); g.closePath();
  const pg = g.createRadialGradient(1.5, -2, 0.5, 1, 0, 8); pg.addColorStop(0, "#FFFBF0"); pg.addColorStop(0.55, "#EADCC0"); pg.addColorStop(1, "#BFA47A");
  g.fillStyle = pg; g.fill(); g.strokeStyle = "rgba(96,70,38,.7)"; g.lineWidth = 0.6; g.stroke();
  // the fixed finger and the moving one, pointing in to the middle
  g.save(); g.translate(-2.5, 0);
  g.fillStyle = "#E8D9BA"; g.beginPath(); g.moveTo(0, 0.4); g.quadraticCurveTo(-5, 1.6, -8.4, 0.8); g.quadraticCurveTo(-5, 3.4, 0, 3.2); g.closePath(); g.fill(); g.stroke();
  g.rotate(-open); g.beginPath(); g.moveTo(0, -0.4); g.quadraticCurveTo(-5, -2, -8.2, -1); g.quadraticCurveTo(-5, -3.6, 0, -3.2); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = "rgba(122,86,96,.7)"; g.beginPath(); g.arc(-8, 0.9, 0.7, 0, 7); g.arc(-7.8, -1.1, 0.7, 0, 7); g.fill();
  g.restore();
  g.fillStyle = "rgba(255,255,255,.5)"; g.beginPath(); g.ellipse(2, -1.8, 2.6, 0.8, 0, 0, 7); g.fill();
}

/* The commentator (Dylan, 20 Dec 2026): a cheeky pundit who talks over the game as it happens. Only developer phones get the
   switch (••• › Commentator); with friends it's switched on for the whole table (parties/{pid}/cm {on, by, t}), so everyone at
   the table and anyone watching gets it; against bots it's just this phone. Written lines, no AI service: each is picked the same
   on every phone (from the game, the hand and the move), shows on a wooden board under the top bar for a few seconds and is read
   out by the phone's own voice while the sounds are on. The winner is never given away before the cards are all turned over. */
const PK_CM = {
  hello:["Good evening and welcome to the beach. I’ll be your commentator, and I’ve had three Changs.", "Live from the sand: it’s poker, it’s hot, and somebody’s about to lose their shirt."],
  deal:["Hand {k}. Cards in the air, dignity on the line.", "Shuffle up and deal. Somebody’s about to make a terrible decision.", "Hand {k}, and the sun’s still out. Lovely stuff.",
    "New hand. Fresh hope, same old faces.", "Here we go, hand {k}. Eyes on the cards, not on the Changs.", "Hand {k}. The dealer’s smiling. That’s never a good sign."],
  fold:["{n} folds. Sensible. Boring, but sensible.", "{n} throws them away like a soggy pad thai.", "And {n} bins it. No shame. Bit of shame.",
    "{n} folds faster than a deckchair in a monsoon.", "{n} wants no part of this. Can’t blame them.", "Gone. {n} is off to the bar."],
  to:["{n} ran out of time. Asleep in a hammock, probably.", "Nothing from {n}. Someone check they’re breathing.", "{n}’s gone quiet. Phone in the sea, I reckon."],
  check:["{n} checks. Living on the edge, that one.", "Knock knock. {n} checks.", "{n} checks. Saving the drama for later.", "A check from {n}. Thrilling scenes."],
  call:["{n} calls {v}. Brave or skint, we’ll soon find out.", "{n} sticks {v} in. Not going anywhere.", "{n} calls. Smells a rat, wants to see the rat.",
    "{n} pays the {v}. Sure, why not."],
  raise:["{n} makes it {v}! Somebody’s feeling spicy.", "{n} raises to {v}. Chest out, chin up.", "Raise from {n}, {v}. Is it real or is it a Khao San Road Rolex?",
    "{n} goes to {v}. The tuk-tuk is leaving the station.", "{n} bets {v}. Bold. Very bold."],
  big:["Whoa! {n} fires {v} in. That’s a lot of Changs.", "{n} slams {v} in the middle. The dealer’s raised an eyebrow.", "{v} from {n}! Somebody’s either got it or lost it."],
  allin:["{n} is ALL IN! That’s either the nuts or a cry for help.", "All in from {n}! Hold onto your bucket hats.", "{n} shoves the lot! Somebody ring their mum.",
    "ALL IN! {n} has lost the plot or found the nuts."],
  flop:["The flop: {b}. Faces are giving nothing away. Mostly.", "Here’s the flop: {b}. Somebody liked that. I can tell.", "The flop comes {b}. Ooh, interesting."],
  flopPair:["A pair on the flop, {b}. Somebody might be sitting on three of a kind and a big grin."],
  flopSuit:["Three {s} on the flop. Flush dreams for someone."],
  flopAce:["An ace on the flop. Every pocket king at this table just went very quiet."],
  turn:["The turn: the {c}. The plot thickens like a massaman curry.", "Turn card, the {c}. Somebody just sat up straighter.", "The {c} on the turn. Here we go."],
  river:["The river: the {c}. Last card, lads. No more excuses.", "And the river is the {c}. Hearts are broken somewhere.", "River, the {c}. Moment of truth."],
  win:["{n} wins with {h}! Somebody get them a Chang.", "{h} for {n}, and {v} with it. Tidy.", "It’s {n}! {h}. The beach erupts. Well, the crab does."],
  fold1:["{n} takes it down without a fight. Nobody wanted to know.", "Everyone folds and {n} scoops {v}. Daylight robbery.", "{n} wins it. No showdown, no questions asked."],
  split:["A split pot! Everybody gets a bit, nobody’s happy."],
  think:["{n} is thinking harder than at a 7-Eleven at 3am.", "{n} tanks. You can hear the cogs from here.", "Tick tock, {n}. The ferry won’t wait.", "{n} is having a proper think. Or a little nap."],
  gift:["{n} hands {to} {v}. Kindness, or a bribe?", "{v} from {n} to {to}. That’s love, that is."],
  bust:["{n} is out of tokens. Back to the hostel bar.", "And that’s {n} done. Out of chips, out of luck."],
  crab:["Hang on! There’s a crab on the table. Security!", "We have a pitch invader! A ghost crab, and frankly it plays better than some of you."]};
const pkCmOn = () => { const P = PK; if (!P) return false; return P.local ? lsGet("pk-cm", false) === true : !!(((P.ctx && P.ctx.party) || {}).cm || {}).on; };
// a line for this moment: the same one on every phone, never the one just said
function pkCmLine(kind, id, vals, P = PK){
  const list = PK_CM[kind]; if (!P || !list) return "";
  let i = pkCrabHash(`${P.pid}:${P.k}:${id}`) % list.length;
  if (list.length > 1 && P.cmLast === kind + i) i = (i + 1) % list.length;
  P.cmLast = kind + i;
  return list[i].replace(/\{(\w+)\}/g, (m, k) => vals[k] != null ? vals[k] : "").replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
}
// say something: pri 2 can't be missed (all in, the winner), 1 is a raise or a new card, 0 is chatter (dropped if things are busy)
function pkCmSay(text, pri = 0, at = 0){
  const P = PK; if (!P || !text || !pkCmOn()) return;
  const q = P.cmQ || (P.cmQ = []);
  if (pri === 0 && q.length) return;
  q.push({text, pri, at:at || Date.now()});
  q.sort((a, b) => a.at - b.at || b.pri - a.pri);
  while (q.length > 3) q.splice(q.findIndex(x => x.pri === Math.min(...q.map(y => y.pri))), 1);
  pkCmPump();
}
function pkCmPump(){
  const P = PK; if (!P) return;
  clearTimeout(P.cmT);
  const now = Date.now(), q = P.cmQ || [];
  if (!pkCmOn()){ P.cmQ = []; pkCmShow(""); return; }                                  // switched off on another phone
  if (now < (P.cmUntil || 0)){ P.cmT = setTimeout(pkCmPump, P.cmUntil - now + 30); return; }
  // what's waiting and still fresh (chatter goes stale after a few seconds)
  while (q.length && q[0].at <= now && now - q[0].at > (q[0].pri ? 9e3 : 4e3)) q.shift();
  const i = q.findIndex(x => x.at <= now);
  if (i < 0){ pkCmShow(""); if (q.length) P.cmT = setTimeout(pkCmPump, q[0].at - now + 30); return; }
  const it = q.splice(i, 1)[0], words = it.text.split(/\s+/).length;
  P.cmUntil = now + Math.max(3200, 900 + words * 360);
  pkCmShow(it.text);
  pkCmSpeak(it.text);
  P.cmT = setTimeout(pkCmPump, P.cmUntil - now + 30);
}
// the board under the top bar (made again if the table was redrawn)
function pkCmShow(text){
  const P = PK; if (!P || !P.box) return;
  const pk = $(".pk", P.box); if (!pk) return;
  let el = $(".pk-cm", pk);
  if (!text){ if (el) el.classList.remove("on"); return; }
  if (!el){ el = document.createElement("div"); el.className = "pk-cm"; el.setAttribute("aria-live", "polite"); pk.insertBefore(el, $("#pkView", pk)); }
  el.innerHTML = `<i aria-hidden="true">🎙️</i><span>${esc(text)}</span>`;
  el.classList.remove("on"); void el.offsetWidth; el.classList.add("on");
}
// read out by the phone (a British voice where there is one), only while the table's sounds are on
let pkCmVoice;
function pkCmSpeak(text){
  try {
    if (!pkSndOn() || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function") return;
    if (pkCmVoice === undefined){ const vs = speechSynthesis.getVoices(); if (vs.length) pkCmVoice = vs.find(v => /en[-_]GB/i.test(v.lang) && /Daniel|Arthur|Male|George/i.test(v.name)) || vs.find(v => /en[-_]GB/i.test(v.lang)) || null; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[^\p{L}\p{N}\s.,!?’'’:-]/gu, "").replace(/ALL IN/g, "all in"));
    u.lang = "en-GB"; u.rate = 1.06; u.pitch = 0.92; u.volume = 0.9; if (pkCmVoice) u.voice = pkCmVoice;
    speechSynthesis.speak(u);
  } catch(e){}
}
// iPhones only let a page speak after a tap: the first tap on the table wakes the voice (silently)
let pkCmPrimed = false;
function pkCmPrime(){
  if (pkCmPrimed || !pkCmOn() || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function") return;
  pkCmPrimed = true; try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch(e){}
}
function pkCmStop(P = PK){ if (P){ clearTimeout(P.cmT); P.cmQ = []; P.cmUntil = 0; } try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch(e){} }
// switched on and off from the ••• menu (developer phones only)
function pkCmToggle(){
  const P = PK; if (!P || S.dev !== true) return;
  const on = !pkCmOn();
  if (P.local) lsSet("pk-cm", on); else P.ctx.set("cm", {on, by:P.me, t:Date.now()});
  toast(on ? "Commentator on, for everyone at the table" : "Commentator off");
  if (on){ P.cmSeen = null; pkCmSay(pkCmLine("hello", "hello" + Date.now(), {}), 2); } else { pkCmStop(); pkCmShow(""); }
}
// a plain name for what's said and spoken (yours as your friends see it)
function pkCmName(u){
  const P = PK, m = (P.ctx.party && P.ctx.party.m) || {};
  if (u === P.me) return m[u] || frState().name || "Our hero";
  return frState().list[u] ? frNameOf(u) : m[u] || "Someone";
}
// what just happened on the table, from pkRender: each move, card and result once (nothing from before the table opened)
function pkCmTick(H, s, o){
  const P = PK; if (!P || !pkCmOn() || !H.fxReady) return;
  const seen = P.cmSeen || (P.cmSeen = new Set()); if (seen.size > 500) seen.clear();
  const once = (id, f) => { const k = H.n + ":" + id; if (seen.has(k)) return; seen.add(k); if (o.fxAge(id) < 2.5) f(); };
  const cfg = P.cfg, nm = pkCmName, amt = v => `${pkAmtS(v, cfg)} tokens`, bb = 2;
  if (o.dealt) once("deal", () => pkCmSay(pkCmLine("deal", H.n + "deal", {k:H.n}), 0));
  s.log.forEach((e, i) => once("l" + i, () => {
    const id = H.n + ":" + i, v = {n:nm(e.u), v:amt(e.v || 0)};
    if (e.all && e.a !== "f") pkCmSay(pkCmLine("allin", id, v), 2);
    else if (e.a === "bet" || e.a === "r") pkCmSay(pkCmLine(e.v >= 10 * bb && e.v >= o.pot * 0.75 ? "big" : "raise", id, v), 1);
    else if (e.a === "f") { if (pkCrabHash(id) % 3) pkCmSay(pkCmLine("fold", id, v), 0); }
    else if (e.a === "to") pkCmSay(pkCmLine("to", id, v), 1);
    else if (e.a === "c") { if (pkCrabHash(id) % 2) pkCmSay(pkCmLine("call", id, v), 0); }
    else if (e.a === "x") { if (pkCrabHash(id) % 4 === 0) pkCmSay(pkCmLine("check", id, v), 0); }
  }));
  // the cards on the board, said the way you'd say them
  const name = c => pkCardName(c).toLowerCase(), rk = c => c >> 2, su = c => c & 3;
  const b = o.board;
  if (b.length >= 3 && b[2] != null) once("b2", () => {
    const f = b.slice(0, 3), id = H.n + "flop", pair = new Set(f.map(rk)).size < 3, suit = new Set(f.map(su)).size === 1, ace = f.some(c => rk(c) === 12);
    const kind = pair ? "flopPair" : suit ? "flopSuit" : ace ? "flopAce" : "flop";
    pkCmSay(pkCmLine(kind, id, {b:f.map(c => PK_RANK1[rk(c)]).join(", "), s:PK_SUITN[su(f[0])]}), 1);
  });
  if (b.length >= 4 && b[3] != null) once("b3", () => pkCmSay(pkCmLine("turn", H.n + "turn", {c:name(b[3])}), 1));
  if (b.length >= 5 && b[4] != null) once("b4", () => pkCmSay(pkCmLine("river", H.n + "river", {c:name(b[4])}), 1));
  (s.gifts || []).forEach((g, i) => once("g" + i, () => pkCmSay(pkCmLine("gift", H.n + "g" + i, {n:nm(g.u), to:nm(g.to), v:amt(g.v)}), 1)));
  // the result, once the cards are all turned over (at a showdown, not before)
  if (o.over && o.winners.size) once("win", () => {
    const ws = [...o.winners], at = Date.now() + (o.winAt + 1.4) * 1000, id = H.n + "win";
    if (ws.length > 1) pkCmSay(pkCmLine("split", id, {}), 2, at);
    else if (o.showdown && o.best[ws[0]]) pkCmSay(pkCmLine("win", id, {n:nm(ws[0]), h:(h => /^(pair|flush|straight|full house|royal)/.test(h) ? "a " + h : h)(pkShort(o.best[ws[0]]).toLowerCase()), v:amt(o.potNow)}), 2, at);
    else pkCmSay(pkCmLine("fold1", id, {n:nm(ws[0]), v:amt(o.potNow)}), 2, at);
    const next = s.next; if (next) s.parts.filter(u => (next.stacks[u] || 0) <= 0).forEach(u => pkCmSay(pkCmLine("bust", id + u, {n:nm(u)}), 2, at + 4500));
  });
}
// someone taking their time (from the clock tick): once a turn, after 8 seconds
function pkCmThink(){
  const P = PK; if (!P || !pkCmOn() || P.prev || !P.live || !P.live.s) return;
  const s = P.live.s; if (s.stage !== "bet" || !s.toAct || s.toAct === P.me) return;
  const id = `${P.live.n}:t${s.street}:${s.log.length}`, waited = pkNow() - s.tLast;
  if (waited < 8000 || waited > 14000 || (P.cmThink || "") === id) return;
  P.cmThink = id; pkCmSay(pkCmLine("think", id, {n:pkCmName(s.toAct)}), 0);
}
