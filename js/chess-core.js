/* ============================================================
   Chess: the rules and the thinking (js/chess.js is the table). Nothing here touches the page, so it's tested in Node
   (tests/chess.js) and also runs by itself as a worker, so the bots think without freezing the board.
   The board is 16 wide and 8 high (0x88): square = rank * 16 + file, a1 = 0; a square is on the board when !(sq & 0x88).
   Pieces: 1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king; black's have 8 added. A move is one number:
   from | to << 7 | promotes to << 14 | kind << 17 (1 en passant, 2 castles, 4 pawn's double step) | taken << 20.
   ============================================================ */
const CH_START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const CH_L = ".PNBRQK..pnbrqk";
const chSq = s => (s.charCodeAt(1) - 49) * 16 + s.charCodeAt(0) - 97;
const chName = q => String.fromCharCode(97 + (q & 7)) + ((q >> 4) + 1);
const chFrom = m => m & 127, chTo = m => m >> 7 & 127, chPromo = m => m >> 14 & 7, chKind = m => m >> 17 & 7, chTaken = m => m >> 20 & 15;
const CH_KN = [33, 31, 18, 14, -33, -31, -18, -14], CH_KI = [1, -1, 16, -16, 17, 15, -17, -15], CH_BI = [17, 15, -17, -15], CH_RO = [1, -1, 16, -16];
const CH_DIRS = [null, null, CH_KN, CH_BI, CH_RO, CH_KI, CH_KI];
// what castling is still allowed once something moves from or to a square (1 white short, 2 white long, 4 black short, 8 black long)
const CH_CR = (() => { const a = new Uint8Array(128).fill(15); a[0] = 13; a[7] = 14; a[4] = 12; a[112] = 7; a[119] = 11; a[116] = 3; return a; })();

/* ---------- how good a position is: material and where each piece stands, for the middle game and the endgame (a1 is the
   bottom left of each table as printed for white, rank 8 first) ---------- */
const CH_VAL = [[0, 82, 337, 365, 477, 1025, 0], [0, 94, 281, 297, 512, 936, 0]], CH_PHASE = [0, 0, 1, 1, 2, 4, 0];
const CH_PST = [[null,
  [0,0,0,0,0,0,0,0,98,134,61,95,68,126,34,-11,-6,7,26,31,65,56,25,-20,-14,13,6,21,23,12,17,-23,-27,-2,-5,12,17,6,10,-25,-26,-4,-4,-10,3,3,33,-12,-35,-1,-20,-23,-15,24,38,-22,0,0,0,0,0,0,0,0],
  [-167,-89,-34,-49,61,-97,-15,-107,-73,-41,72,36,23,62,7,-17,-47,60,37,65,84,129,73,44,-9,17,19,53,37,69,18,22,-13,4,16,13,28,19,21,-8,-23,-9,12,10,19,17,25,-16,-29,-53,-12,-3,-1,18,-14,-19,-105,-21,-58,-33,-17,-28,-19,-23],
  [-29,4,-82,-37,-25,-42,7,-8,-26,16,-18,-13,30,59,18,-47,-16,37,43,40,35,50,37,-2,-4,5,19,50,37,37,7,-2,-6,13,13,26,34,12,10,4,0,15,15,15,14,27,18,10,4,15,16,0,7,21,33,1,-33,-3,-14,-21,-13,-12,-39,-21],
  [32,42,32,51,63,9,31,43,27,32,58,62,80,67,26,44,-5,19,26,36,17,45,61,16,-24,-11,7,26,24,35,-8,-20,-36,-26,-12,-1,9,-7,6,-23,-45,-25,-16,-17,3,0,-5,-33,-44,-16,-20,-9,-1,11,-6,-71,-19,-13,1,17,16,7,-37,-26],
  [-28,0,29,12,59,44,43,45,-24,-39,-5,1,-16,57,28,54,-13,-17,7,8,29,56,47,57,-27,-27,-16,-16,-1,17,-2,1,-9,-26,-9,-10,-2,-4,3,-3,-14,2,-11,-2,-5,2,14,5,-35,-8,11,2,8,15,-3,1,-1,-18,-9,10,-15,-25,-31,-50],
  [-65,23,16,-15,-56,-34,2,13,29,-1,-20,-7,-8,-4,-38,-29,-9,24,2,-16,-20,6,22,-22,-17,-20,-12,-27,-30,-25,-14,-36,-49,-1,-27,-39,-46,-44,-33,-51,-14,-14,-22,-46,-44,-30,-15,-27,1,7,-8,-64,-43,-16,9,8,-15,36,12,-54,8,-28,24,14]],
 [null,
  [0,0,0,0,0,0,0,0,178,173,158,134,147,132,165,187,94,100,85,67,56,53,82,84,32,24,13,5,-2,4,17,17,13,9,-3,-7,-7,-8,3,-1,4,7,-6,1,0,-5,-1,-8,13,8,8,10,13,0,2,-7,0,0,0,0,0,0,0,0],
  [-58,-38,-13,-28,-31,-27,-63,-99,-25,-8,-25,-2,-9,-25,-24,-52,-24,-20,10,9,-1,-9,-19,-41,-17,3,22,22,22,11,8,-18,-18,-6,16,25,16,17,4,-18,-23,-3,-1,15,10,-3,-20,-22,-42,-20,-10,-5,-2,-20,-23,-44,-29,-51,-23,-15,-22,-18,-50,-64],
  [-14,-21,-11,-8,-7,-9,-17,-24,-8,-4,7,-12,-3,-13,-4,-14,2,-8,0,-1,-2,6,0,4,-3,9,12,9,14,10,3,2,-6,3,13,19,7,10,-3,-9,-12,-3,8,10,13,3,-7,-15,-14,-18,-7,-1,4,-9,-15,-27,-23,-9,-23,-5,-9,-16,-5,-17],
  [13,10,18,15,12,12,8,5,11,13,13,11,-3,3,8,3,7,7,7,5,4,-3,-5,-3,4,3,13,1,2,1,-1,2,3,5,8,4,-5,-6,-8,-11,-4,0,-5,-1,-7,-12,-8,-16,-6,-6,0,2,-9,-9,-11,-3,-9,2,3,-1,-5,-13,4,-20],
  [-9,22,22,27,27,19,10,20,-17,20,32,41,58,25,30,0,-20,6,9,49,47,35,19,9,3,22,24,45,57,40,57,36,-18,28,19,47,31,34,39,23,-16,-27,15,6,9,17,10,5,-22,-23,-30,-16,-16,-23,-36,-32,-33,-28,-22,-43,-5,-32,-20,-41],
  [-74,-35,-18,-18,-11,15,4,-17,-12,17,14,17,17,38,23,11,10,17,23,15,20,45,44,13,-8,22,24,27,26,33,26,3,-18,-4,21,24,27,23,9,-11,-19,-3,11,21,23,16,7,-9,-27,-11,4,13,14,4,-5,-17,-53,-34,-21,-11,-28,-14,-24,-43]]];
// one table per piece and square, material included; black's are white's turned over
const CH_T = [new Int16Array(16 * 128), new Int16Array(16 * 128)];
for (let g = 0; g < 2; g++) for (let p = 1; p <= 6; p++) for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++){
  const v = CH_VAL[g][p] + CH_PST[g][p][(7 - r) * 8 + f];
  CH_T[g][p << 7 | r * 16 + f] = v; CH_T[g][(p + 8) << 7 | (7 - r) * 16 + f] = -v;
}
// numbers that make up each position's fingerprint (the same every time, so a game replays the same)
const CH_Z = (() => { let s = 0x9E3779B9; const next = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s | 0; }; const mk = n => { const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = next(); return a; }; return {a:mk(16 * 128), b:mk(16 * 128), c:mk(16), d:mk(16), e:mk(8), f:mk(8), s:next(), t:next()}; })();

/* ---------- a position, and making and taking back moves ---------- */
function chNew(fen = CH_START){
  const [bd, sd, cr, ep, hm, fm] = fen.trim().split(/\s+/), P = {b:new Uint8Array(128), side:sd === "b" ? 8 : 0, cr:0, ep:-1, half:+hm || 0, full:+fm || 1, k:[-1, -1], h1:0, h2:0, mg:0, eg:0, ph:0, st:[], ms:[]};
  bd.split("/").forEach((row, i) => { let f = 0; for (const c of row) if (c >= "1" && c <= "8") f += +c; else { const q = (7 - i) * 16 + f++, p = CH_L.indexOf(c); if (p > 0 && !(q & 0x88)) chPut(P, q, p); } });
  for (const c of cr || "") P.cr |= {K:1, Q:2, k:4, q:8}[c] || 0;
  // castling only with the king and rook at home
  if (P.b[4] !== 6) P.cr &= 12; if (P.b[116] !== 14) P.cr &= 3;
  if (P.b[7] !== 4) P.cr &= 14; if (P.b[0] !== 4) P.cr &= 13; if (P.b[119] !== 12) P.cr &= 11; if (P.b[112] !== 12) P.cr &= 7;
  if (/^[a-h][36]$/.test(ep || "")) P.ep = chSq(ep);
  P.h1 ^= CH_Z.c[P.cr]; P.h2 ^= CH_Z.d[P.cr];
  if (P.ep >= 0 && !chEpReal(P)) P.ep = -1;
  if (P.ep >= 0){ P.h1 ^= CH_Z.e[P.ep & 7]; P.h2 ^= CH_Z.f[P.ep & 7]; }
  if (P.side){ P.h1 ^= CH_Z.s; P.h2 ^= CH_Z.t; }
  return P;
}
function chPut(P, q, p){ P.b[q] = p; const i = p << 7 | q; P.h1 ^= CH_Z.a[i]; P.h2 ^= CH_Z.b[i]; P.mg += CH_T[0][i]; P.eg += CH_T[1][i]; P.ph += CH_PHASE[p & 7]; if ((p & 7) === 6) P.k[p >> 3] = q; }
function chLift(P, q){ const p = P.b[q], i = p << 7 | q; P.b[q] = 0; P.h1 ^= CH_Z.a[i]; P.h2 ^= CH_Z.b[i]; P.mg -= CH_T[0][i]; P.eg -= CH_T[1][i]; P.ph -= CH_PHASE[p & 7]; return p; }
// is there a pawn that could take en passant (else the square doesn't count, so repeated positions are told apart rightly)
function chEpReal(P){ const s = P.side, pw = 1 | s, d = s ? 16 : -16; return [P.ep + d + 1, P.ep + d - 1].some(q => !(q & 0x88) && P.b[q] === pw); }
function chMake(P, m){
  const b = P.b, a = m & 127, z = m >> 7 & 127, pr = m >> 14 & 7, k = m >> 17 & 7, tk = m >> 20 & 15, s = P.side;
  P.st.push([P.cr, P.ep, P.half, P.h1, P.h2, P.mg, P.eg, P.ph]); P.ms.push(m);
  if (P.ep >= 0){ P.h1 ^= CH_Z.e[P.ep & 7]; P.h2 ^= CH_Z.f[P.ep & 7]; }
  if (k === 1) chLift(P, z + (s ? 16 : -16)); else if (tk) chLift(P, z);
  const p = chLift(P, a); chPut(P, z, pr ? pr | s : p);
  if (k === 2){ const short = z > a; chPut(P, short ? z - 1 : z + 1, chLift(P, short ? z + 1 : z - 2)); }
  const cr = P.cr & CH_CR[a] & CH_CR[z];
  if (cr !== P.cr){ P.h1 ^= CH_Z.c[P.cr] ^ CH_Z.c[cr]; P.h2 ^= CH_Z.d[P.cr] ^ CH_Z.d[cr]; P.cr = cr; }
  P.half = tk || (p & 7) === 1 ? 0 : P.half + 1; if (s) P.full++;
  P.side = s ^ 8; P.h1 ^= CH_Z.s; P.h2 ^= CH_Z.t; P.ep = -1;
  if (k === 4){
    const them = 1 | P.side;
    if ((!((z + 1) & 0x88) && b[z + 1] === them) || (!((z - 1) & 0x88) && b[z - 1] === them)){ P.ep = (a + z) >> 1; P.h1 ^= CH_Z.e[P.ep & 7]; P.h2 ^= CH_Z.f[P.ep & 7]; }
  }
}
function chUndo(P){
  const m = P.ms.pop(), o = P.st.pop(), b = P.b, a = m & 127, z = m >> 7 & 127, pr = m >> 14 & 7, k = m >> 17 & 7, tk = m >> 20 & 15;
  P.side ^= 8; const s = P.side; if (s) P.full--;
  const p = pr ? 1 | s : b[z]; b[z] = 0; b[a] = p; if ((p & 7) === 6) P.k[s >> 3] = a;
  if (k === 1) b[z + (s ? 16 : -16)] = 1 | (s ^ 8); else if (tk) b[z] = tk;
  if (k === 2){ const short = z > a, r = short ? z - 1 : z + 1; b[short ? z + 1 : z - 2] = b[r]; b[r] = 0; }
  [P.cr, P.ep, P.half, P.h1, P.h2, P.mg, P.eg, P.ph] = o;
  return m;
}
// is square q attacked by side s (0 white, 8 black)
function chHit(P, q, s){
  const b = P.b, d = s ? 16 : -16, pw = 1 | s;
  let x = q + d + 1; if (!(x & 0x88) && b[x] === pw) return true;
  x = q + d - 1; if (!(x & 0x88) && b[x] === pw) return true;
  for (let i = 0; i < 8; i++){ x = q + CH_KN[i]; if (!(x & 0x88) && b[x] === (2 | s)) return true; }
  for (let i = 0; i < 8; i++){
    const dd = CH_KI[i]; x = q + dd; if (x & 0x88) continue;
    if (b[x] === (6 | s)) return true;
    while (!(x & 0x88)){ const p = b[x]; if (p){ if ((p & 8) === s){ const t = p & 7; if (t === 5 || t === (i < 4 ? 4 : 3)) return true; } break; } x += dd; }
  }
  return false;
}
const chCheck = P => chHit(P, P.k[P.side >> 3], P.side ^ 8);
// every move the pieces can make (some may leave the king in check); caps: only captures and promotions
function chMoves(P, caps, out = []){
  const b = P.b, s = P.side, them = s ^ 8;
  for (let a = 0; a < 120; a++){
    if (a & 0x88){ a += 7; continue; }
    const p = b[a]; if (!p || (p & 8) !== s) continue;
    const t = p & 7;
    if (t === 1){
      const d = s ? -16 : 16, last = s ? 0 : 7, home = s ? 6 : 1; let z = a + d;
      if (!b[z]){
        if (z >> 4 === last) for (const q of [5, 2, 4, 3]) out.push(a | z << 7 | q << 14);
        else if (!caps){ out.push(a | z << 7); if (a >> 4 === home && !b[z + d]) out.push(a | (z + d) << 7 | 4 << 17); }
      }
      for (let i = -1; i < 2; i += 2){
        z = a + d + i; if (z & 0x88) continue;
        const c = b[z];
        if (c && (c & 8) === them){ if (z >> 4 === last) for (const q of [5, 2, 4, 3]) out.push(a | z << 7 | q << 14 | c << 20); else out.push(a | z << 7 | c << 20); }
        else if (z === P.ep) out.push(a | z << 7 | 1 << 17 | (1 | them) << 20);
      }
      continue;
    }
    const dirs = CH_DIRS[t], slide = t > 2 && t < 6;
    for (let i = 0; i < dirs.length; i++){
      let z = a + dirs[i];
      while (!(z & 0x88)){
        const c = b[z];
        if (c){ if ((c & 8) === them) out.push(a | z << 7 | c << 20); break; }
        if (!caps) out.push(a | z << 7);
        if (!slide) break;
        z += dirs[i];
      }
    }
    if (t === 6 && !caps){
      const h = s ? 112 : 0, sh = s ? 4 : 1, lo = s ? 8 : 2;
      if (P.cr & sh && !b[h + 5] && !b[h + 6] && !chHit(P, h + 4, them) && !chHit(P, h + 5, them)) out.push(a | (h + 6) << 7 | 2 << 17);
      if (P.cr & lo && !b[h + 3] && !b[h + 2] && !b[h + 1] && !chHit(P, h + 4, them) && !chHit(P, h + 3, them)) out.push(a | (h + 2) << 7 | 2 << 17);
    }
  }
  return out;
}
function chSafe(P, m){ const s = P.side; chMake(P, m); const bad = chHit(P, P.k[s >> 3], s ^ 8); chUndo(P); return !bad; }
const chLegal = P => chMoves(P).filter(m => chSafe(P, m));
function chPerft(P, d){ let n = 0; for (const m of chLegal(P)){ if (d <= 1) n++; else { chMake(P, m); n += chPerft(P, d - 1); chUndo(P); } } return n; }

/* ---------- writing it down ---------- */
function chFen(P){
  let s = "";
  for (let r = 7; r >= 0; r--){ let e = 0; for (let f = 0; f < 8; f++){ const p = P.b[r * 16 + f]; if (p){ if (e) s += e; e = 0; s += CH_L[p]; } else e++; } if (e) s += e; if (r) s += "/"; }
  return `${s} ${P.side ? "b" : "w"} ${(P.cr & 1 ? "K" : "") + (P.cr & 2 ? "Q" : "") + (P.cr & 4 ? "k" : "") + (P.cr & 8 ? "q" : "") || "-"} ${P.ep >= 0 ? chName(P.ep) : "-"} ${P.half} ${P.full}`;
}
const chUci = m => chName(chFrom(m)) + chName(chTo(m)) + (chPromo(m) ? ".pnbrqk"[chPromo(m)] : "");
const chParse = (P, u) => chLegal(P).find(m => chUci(m) === u) || 0;
// a move as players write it (Nf3, exd5, O-O, e8=Q+), before it's made
function chSan(P, m){
  const a = chFrom(m), z = chTo(m), t = P.b[a] & 7, tk = chTaken(m); let s;
  if (chKind(m) === 2) s = z > a ? "O-O" : "O-O-O";
  else if (t === 1) s = (tk ? chName(a)[0] + "x" : "") + chName(z) + (chPromo(m) ? "=" + CH_L[chPromo(m)] : "");
  else {
    const same = chLegal(P).filter(x => x !== m && chTo(x) === z && (P.b[chFrom(x)] & 7) === t), n = chName(a);
    s = CH_L[t] + (!same.length ? "" : !same.some(x => (chFrom(x) & 7) === (a & 7)) ? n[0] : !same.some(x => chFrom(x) >> 4 === a >> 4) ? n[1] : n) + (tk ? "x" : "") + chName(z);
  }
  chMake(P, m); if (chCheck(P)) s += chLegal(P).length ? "+" : "#"; chUndo(P);
  return s;
}
// the position after a list of moves ("e2e4 e7e5 ..."); stops at the first that isn't legal
function chReplay(list, fen){
  const P = chNew(fen);
  for (const u of Array.isArray(list) ? list : String(list || "").split(" ").filter(Boolean)){ const m = chParse(P, u); if (!m){ P.bad = u; break; } chMake(P, m); }
  return P;
}
/* ---------- is it over ---------- */
function chBare(P){                                                   // neither side could ever mate
  const m = [[], []]; for (let q = 0; q < 120; q++) if (!(q & 0x88) && P.b[q] && (P.b[q] & 7) !== 6) m[P.b[q] >> 3].push([P.b[q] & 7, (q + (q >> 4)) & 1]);
  const all = m[0].concat(m[1]);
  if (all.some(([t]) => t === 1 || t > 3)) return false;
  return all.length <= 1 || (all.every(([t]) => t === 3) && all.every(([, c]) => c === all[0][1]));
}
const chLone = (P, s) => { for (let q = 0; q < 120; q++) if (!(q & 0x88) && P.b[q] && (P.b[q] & 8) === s && (P.b[q] & 7) !== 6) return false; return true; };
function chTimes(P){                                                  // how many times this position has been on the board
  let n = 1; for (let i = P.st.length - 2, k = P.half; i >= 0 && k > 1; i -= 2, k -= 2) if (P.st[i][3] === P.h1 && P.st[i][4] === P.h2) n++;
  return n;
}
// null while the game goes on, else {w: "w" | "b" | "" (a draw), why}
function chOver(P){
  if (!chLegal(P).length) return chCheck(P) ? {w:P.side ? "w" : "b", why:"mate"} : {w:"", why:"stale"};
  if (chBare(P)) return {w:"", why:"bare"};
  if (P.half >= 100) return {w:"", why:"fifty"};
  if (chTimes(P) >= 3) return {w:"", why:"three"};
  return null;
}
const chCount = P => { const n = {}; for (let q = 0; q < 120; q++) if (!(q & 0x88) && P.b[q]) n[P.b[q]] = (n[P.b[q]] || 0) + 1; return n; };

/* ---------- thinking: how good it is for the side to move, in hundredths of a pawn ---------- */
const CH_PF = [new Uint8Array(10), new Uint8Array(10)], CH_PMIN = [new Int8Array(10), new Int8Array(10)], CH_PASS = [0, 5, 12, 22, 42, 72, 115, 0];
function chEval(P){
  const b = P.b; let mg = P.mg, eg = P.eg, bw = 0, bb = 0;
  const W = CH_PF[0], B = CH_PF[1], Wm = CH_PMIN[0], Bm = CH_PMIN[1]; W.fill(0); B.fill(0); Wm.fill(9); Bm.fill(-1);
  for (let r = 1; r < 7; r++) for (let f = 0; f < 8; f++){ const p = b[r * 16 + f]; if (p === 1){ W[f + 1]++; if (r < Wm[f + 1]) Wm[f + 1] = r; } else if (p === 9){ B[f + 1]++; if (r > Bm[f + 1]) Bm[f + 1] = r; } }
  for (let q = 0; q < 120; q++){
    if (q & 0x88){ q += 7; continue; }
    const p = b[q]; if (!p) continue;
    const r = q >> 4, f = (q & 7) + 1;
    switch (p){
      case 1: if (!W[f - 1] && !W[f + 1]){ mg -= 10; eg -= 14; } if (W[f] > 1){ mg -= 5; eg -= 12; }
        if (Bm[f] <= r && Bm[f - 1] <= r && Bm[f + 1] <= r){ mg += CH_PASS[r] >> 1; eg += CH_PASS[r]; } break;
      case 9: if (!B[f - 1] && !B[f + 1]){ mg += 10; eg += 14; } if (B[f] > 1){ mg += 5; eg += 12; }
        if (Wm[f] >= r && Wm[f - 1] >= r && Wm[f + 1] >= r){ mg -= CH_PASS[7 - r] >> 1; eg -= CH_PASS[7 - r]; } break;
      case 3: bw++; mg += chReach(b, q, CH_BI) * 4 - 20; break;
      case 11: bb++; mg -= chReach(b, q, CH_BI) * 4 - 20; break;
      case 4: if (!W[f]){ mg += B[f] ? 12 : 26; eg += 8; } eg += chReach(b, q, CH_RO) * 2 - 14; break;
      case 12: if (!B[f]){ mg -= W[f] ? 12 : 26; eg -= 8; } eg -= chReach(b, q, CH_RO) * 2 - 14; break;
      case 6: if (r < 2) for (let k = -1; k < 2; k++) if (!W[f + k] && f + k > 0 && f + k < 9) mg -= B[f + k] ? 14 : 22; break;
      case 14: if (r > 5) for (let k = -1; k < 2; k++) if (!B[f + k] && f + k > 0 && f + k < 9) mg += W[f + k] ? 14 : 22; break;
    }
  }
  if (bw > 1){ mg += 24; eg += 42; } if (bb > 1){ mg -= 24; eg -= 42; }
  const ph = Math.min(24, P.ph); let v = (mg * ph + eg * (24 - ph)) / 24 | 0;
  // a bare king and a big lead: drive the king to the edge and bring yours closer, so won endgames get finished
  if (ph < 9 && Math.abs(v) > 350){ const w = v > 0, lose = P.k[w ? 1 : 0], win = P.k[w ? 0 : 1], c = Math.max(3 - (lose >> 4), (lose >> 4) - 4) + Math.max(3 - (lose & 7), (lose & 7) - 4), dd = Math.abs((lose >> 4) - (win >> 4)) + Math.abs((lose & 7) - (win & 7)); const x = c * 9 + (14 - dd) * 4; v += w ? x : -x; }
  return (P.side ? -v : v) + 10;
}
function chReach(b, q, dirs){ let n = 0; for (let i = 0; i < 4; i++){ let z = q + dirs[i]; while (!(z & 0x88)){ n++; if (b[z]) break; z += dirs[i]; } } return n; }

const CH_MATE = 30000, CH_TT = 1 << 18;
let chMem = null;
const chNowMs = () => typeof performance !== "undefined" ? performance.now() : Date.now();
// search state: S.stop when the time's up
function chSearcher(P, ms, nodesMax){
  if (!chMem) chMem = {a:new Int32Array(CH_TT), b:new Int32Array(CH_TT), m:new Int32Array(CH_TT), s:new Int16Array(CH_TT), d:new Int8Array(CH_TT), f:new Uint8Array(CH_TT)};
  return {P, end:chNowMs() + ms, max:nodesMax || Infinity, n:0, stop:false, hist:new Int32Array(16 * 128), kill:Array.from({length:80}, () => [0, 0])};
}
const CH_WORTH = [0, 1, 3, 3, 5, 9, 20];
function chOrder(S, list, ply, tt){
  const b = S.P.b, k = S.kill[ply], sc = list.map(m => m === tt ? 1e9 : (m >> 20 & 15) ? 1e6 + CH_WORTH[m >> 20 & 7] * 100 - CH_WORTH[b[m & 127] & 7] + (m >> 14 & 7) * 50 : (m >> 14 & 7) === 5 ? 9e5 : m === k[0] ? 8e5 : m === k[1] ? 7e5 : S.hist[b[m & 127] << 7 | (m >> 7 & 127)]);
  return list.map((m, i) => i).sort((x, y) => sc[y] - sc[x]).map(i => list[i]);
}
function chQuiet(S, al, be, ply){
  const P = S.P; if ((++S.n & 1023) === 0 && (chNowMs() > S.end || S.n > S.max)) S.stop = true;
  if (S.stop) return 0;
  const inC = ply < 70 && chCheck(P); let best = -CH_MATE + ply;
  if (!inC){ best = chEval(P); if (best >= be) return best; if (best > al) al = best; }
  let any = false;
  for (const m of chOrder(S, chMoves(P, !inC), Math.min(ply, 79), 0)){
    if (!inC && best + CH_VAL[1][m >> 20 & 7] + 200 + (m >> 14 & 7 ? 800 : 0) < al) continue;
    const s = P.side; chMake(P, m); if (chHit(P, P.k[s >> 3], s ^ 8)){ chUndo(P); continue; }
    any = true; const v = -chQuiet(S, -be, -al, ply + 1); chUndo(P); if (S.stop) return 0;
    if (v > best){ best = v; if (v > al) al = v; if (v >= be) break; }
  }
  return inC && !any ? -CH_MATE + ply : best;
}
function chSeek(S, d, al, be, ply, nul){
  const P = S.P;
  if (ply && (P.half >= 100 || chTimes(P) > 1 || (P.ph < 3 && chBare(P)))) return 0;
  const inC = chCheck(P); if (inC && ply < 40) d++;
  if (d <= 0 || ply > 70) return chQuiet(S, al, be, ply);
  if ((++S.n & 1023) === 0 && (chNowMs() > S.end || S.n > S.max)) S.stop = true;
  if (S.stop) return 0;
  const T = chMem, i = P.h1 & (CH_TT - 1), hit = T.a[i] === P.h1 && T.b[i] === P.h2; let tt = hit ? T.m[i] : 0;
  if (hit && ply && T.d[i] >= d){ let v = T.s[i]; if (v > 29000) v -= ply; else if (v < -29000) v += ply; const f = T.f[i]; if (f === 1 || (f === 2 && v >= be) || (f === 3 && v <= al)) return v; }
  const pv = be - al > 1;
  if (!pv && !inC && Math.abs(be) < 29000){
    const e = chEval(P);
    if (d < 4 && e - 110 * d >= be) return e;
    if (nul && d > 2 && e >= be && P.ph > 2){                         // let them move twice: if it's still fine, it's fine
      const o = [P.ep, P.h1, P.h2, P.half]; if (P.ep >= 0){ P.h1 ^= CH_Z.e[P.ep & 7]; P.h2 ^= CH_Z.f[P.ep & 7]; } P.ep = -1; P.side ^= 8; P.h1 ^= CH_Z.s; P.h2 ^= CH_Z.t; P.half = 0;
      const v = -chSeek(S, d - 3 - (d > 6 ? 1 : 0), -be, -be + 1, ply + 1, false);
      P.side ^= 8; [P.ep, P.h1, P.h2, P.half] = o; if (S.stop) return 0; if (v >= be) return v > 29000 ? be : v;
    }
  }
  const al0 = al; let best = -CH_MATE, bm = 0, n = 0;
  for (const m of chOrder(S, chMoves(P), ply, tt)){
    const s = P.side, pc = P.b[m & 127]; chMake(P, m); if (chHit(P, P.k[s >> 3], s ^ 8)){ chUndo(P); continue; }
    n++; const quiet = !(m >> 20 & 15) && !(m >> 14 & 7); let v;
    if (n === 1) v = -chSeek(S, d - 1, -be, -al, ply + 1, true);
    else {
      let r = 0; if (d > 2 && n > 3 && quiet && !inC) r = 1 + (n > 10 ? 1 : 0) + (d > 6 ? 1 : 0) - (pv ? 1 : 0);
      v = -chSeek(S, d - 1 - r, -al - 1, -al, ply + 1, true);
      if (v > al && r > 0) v = -chSeek(S, d - 1, -al - 1, -al, ply + 1, true);
      if (v > al && v < be) v = -chSeek(S, d - 1, -be, -al, ply + 1, true);
    }
    chUndo(P); if (S.stop) return 0;
    if (v > best){ best = v; bm = m; if (v > al) al = v; if (v >= be){ if (quiet){ const k = S.kill[ply]; if (k[0] !== m){ k[1] = k[0]; k[0] = m; } S.hist[pc << 7 | (m >> 7 & 127)] += d * d; } break; } }
  }
  if (!n) return inC ? -CH_MATE + ply : 0;
  T.a[i] = P.h1; T.b[i] = P.h2; T.m[i] = bm; T.d[i] = d; T.f[i] = best >= be ? 2 : best > al0 ? 1 : 3; T.s[i] = best > 29000 ? best + ply : best < -29000 ? best - ply : best;
  return best;
}
// the best move: deeper and deeper until the time's up. {m, s: score for the side to move, d: how deep}
function chThink(P, {ms = 1000, depth = 40, nodes} = {}){
  const S = chSearcher(P, ms, nodes), legal = chLegal(P); if (!legal.length) return {m:0, s:0, d:0, n:0};
  let best = {m:legal[0], s:0, d:0}, list = legal;
  for (let d = 1; d <= depth; d++){
    let al = -CH_MATE, bm = 0; list = [best.m, ...list.filter(m => m !== best.m)];
    for (const m of list){
      chMake(P, m); let v = bm ? -chSeek(S, d - 1, -al - 1, -al, 1, true) : -chSeek(S, d - 1, -CH_MATE, CH_MATE, 1, true);
      if (bm && v > al && !S.stop) v = -chSeek(S, d - 1, -CH_MATE, -al, 1, true);
      chUndo(P); if (S.stop) break;
      if (v > al || !bm){ al = v; bm = m; }
    }
    if (bm && (!S.stop || bm !== list[0])) best = {m:bm, s:al, d};
    if (S.stop || Math.abs(best.s) > 29000 && d > 3 || (legal.length === 1 && d > 5)) break;
  }
  best.n = S.n; return best;
}
// every move with its score, all looked at equally deep (for the easier bots, who then pick less than perfectly)
function chScores(P, depth, ms = 1500){
  const S = chSearcher(P, ms); const out = [];
  for (const m of chLegal(P)){ chMake(P, m); const v = depth > 1 ? -chSeek(S, depth - 1, -CH_MATE, CH_MATE, 1, true) : -chEval(P); chUndo(P); out.push([m, S.stop ? -chEval(P) : v]); }
  return out.sort((a, b) => b[1] - a[1]);
}
/* ---------- the bots, easiest first. wild: how often they play the first thing they see; off: how far out their judgement is
   (hundredths of a pawn); d: moves they look ahead; ms: how long the strong ones think ---------- */
const CH_BOTS = [
  {id:"crab", n:"Crab", e:"🦀", t:"Just learnt the rules", d:1, off:130, wild:.28},
  {id:"gecko", n:"Gecko", e:"🦎", t:"Easy", d:2, off:85, wild:.1},
  {id:"monkey", n:"Monkey", e:"🐒", t:"Cheeky, slips up now and then", d:3, off:55, wild:.03},
  {id:"hornbill", n:"Hornbill", e:"🦜", t:"Decent club player", d:4, off:28, wild:0},
  {id:"buffalo", n:"Buffalo", e:"🐃", t:"Hard to push around", d:6, off:0, wild:0, ms:500},
  {id:"tiger", n:"Tiger", e:"🐅", t:"The strongest. Good luck", d:40, off:0, wild:0, ms:2200}];
// a few well-known ways to start, so the strong bots don't play the same game every time
const CH_BOOK = ["e2e4 e7e5 g1f3 b8c6 f1b5 a7a6", "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6", "e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3", "e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6", "e2e4 e7e6 d2d4 d7d5 b1c3 g8f6", "e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5",
  "d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7", "d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3", "d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6", "d2d4 g8f6 c2c4 e7e6 b1c3 f8b4", "c2c4 e7e5 b1c3 g8f6 g1f3 b8c6", "g1f3 d7d5 g2g3 g8f6 f1g2", "e2e4 d7d5 e4d5 d8d5 b1c3 d5a5", "e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4"];
function chBook(moves, rnd = Math.random){
  const s = moves.join(" "), next = CH_BOOK.filter(l => l.startsWith(s) && l.length > s.length && (!s || l[s.length] === " ")).map(l => l.slice(s ? s.length + 1 : 0).split(" ")[0]);
  return next.length ? next[Math.floor(rnd() * next.length)] : "";
}
function chBotMove(P, id, rnd = Math.random){
  const B = CH_BOTS.find(x => x.id === id) || CH_BOTS[2], moves = P.ms.map(chUci);
  if (B.d > 2 && moves.length < 9 && P.full <= 6){ const m = chBook(moves, rnd), x = m && chParse(P, m); if (x) return x; }
  if (B.ms) return chThink(P, {ms:B.ms, depth:B.d}).m;
  const list = chScores(P, B.d); if (!list.length) return 0;
  if (rnd() < B.wild) return list[Math.floor(rnd() * Math.min(list.length, 12))][0];
  const g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5 * 1.6;            // mostly small, now and then big
  return list.map(([m, v]) => [m, v + (Math.abs(v) > 29000 ? 0 : g() * B.off)]).sort((a, b) => b[1] - a[1])[0][0];
}
/* ---------- looking back over a finished game ---------- */
const chWinPct = s => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, s)))) - 1);
// how a move is marked, by how much it hurt the chance of winning (percent)
const chMark = (loss, best) => best || loss < 1 ? "best" : loss < 5 ? "good" : loss < 10 ? "ok" : loss < 18 ? "slip" : loss < 28 ? "mistake" : "blunder";
const chAcc = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669));

/* ---------- as a worker: {id, do: "bot" | "best", moves, bot, ms, depth} in, {id, u: the move, s, d} back ---------- */
if (typeof importScripts === "function" && typeof document === "undefined") self.onmessage = e => {
  const q = e.data, P = chReplay(q.moves || []);
  if (q.do === "bot"){ const m = chBotMove(P, q.bot); self.postMessage({id:q.id, u:m ? chUci(m) : ""}); return; }
  const r = chThink(P, {ms:q.ms || 600, depth:q.depth || 40}); self.postMessage({id:q.id, u:r.m ? chUci(r.m) : "", s:r.s, d:r.d});
};
