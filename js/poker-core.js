/* ============================================================
   Poker (Texas Hold'em) for Friends › Play: everything that doesn't touch the screen or the database.
   The table and the database are in js/poker.js.

   Fair dealing ("mental poker"): nobody, not even a phone at the table or whoever runs the database, can see a card
   that isn't theirs, and no phone can stack the deck.
     - Each hand, every phone makes a secret key x (and shows x·G with a proof that it knows x), and a secret seed.
     - The deck starts as the 52 cards, each a point on the secp256k1 curve, "locked" with all the phones' keys at once
       (ElGamal with the joint key Y = sum of x·G). Each phone in turn re-locks every card with fresh randomness from its
       seed and shuffles the order with its seed. Nobody knows the order unless every phone tells.
     - To show you your two cards, every other phone sends its "share" of the key for those two places; only your phone
       adds its own share, so only you see them. Board cards need every phone's share, so they appear for everyone at once.
     - When the hand ends, every phone shows its key and seed. Every phone then redoes every shuffle and checks every
       share; if anything doesn't match, the hand is called off and the chips go back. The app never shows cards that
       were folded (a phone could work them out after the hand, from the keys).
   Points travel as 33 bytes (compressed); a deck is 52 × 2 points, about 4.6 KB of text.
   ============================================================ */

/* ---------- bytes ---------- */
const pkUtf8 = s => new TextEncoder().encode(String(s));
function pkCat(...a){ const n = a.reduce((t, x) => t + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a){ o.set(x, i); i += x.length; } return o; }
const pkBin = x => x instanceof Uint8Array ? x : typeof x === "bigint" ? pkB32(x) : typeof x === "number" ? pkUtf8("#" + x) : pkUtf8(x);
const pkHex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
function pkUnhex(h){ h = String(h || ""); if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error("bad hex"); const o = new Uint8Array(h.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; }
const pkBig = b => b.length ? BigInt("0x" + pkHex(b)) : 0n;
const pkB32 = k => pkUnhex(k.toString(16).padStart(64, "0"));
function pkB64(b){ let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function pkUnb64(t){ t = String(t || ""); if (/[^A-Za-z0-9_-]/.test(t)) throw new Error("bad base64"); const s = atob(t.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((t.length + 3) % 4)); const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; }

/* ---------- SHA-256 (FIPS 180-4), synchronous so the dealing maths can be plain functions ---------- */
const SHA_K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,
  0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,
  0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,
  0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,
  0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
const SHA_W = new Uint32Array(64);
function sha256(m){
  const l = m.length, nb = Math.ceil((l + 9) / 64) * 64, b = new Uint8Array(nb);
  b.set(m); b[l] = 0x80;
  const bits = l * 8, hi = Math.floor(bits / 4294967296), lo = bits >>> 0;
  b[nb - 8] = hi >>> 24; b[nb - 7] = hi >>> 16 & 255; b[nb - 6] = hi >>> 8 & 255; b[nb - 5] = hi & 255;
  b[nb - 4] = lo >>> 24; b[nb - 3] = lo >>> 16 & 255; b[nb - 2] = lo >>> 8 & 255; b[nb - 1] = lo & 255;
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a, h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = SHA_W, ror = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < nb; i += 64){
    for (let t = 0; t < 16; t++){ const j = i + t * 4; w[t] = (b[j] << 24 | b[j + 1] << 16 | b[j + 2] << 8 | b[j + 3]) >>> 0; }
    for (let t = 16; t < 64; t++){ const x = w[t - 15], y = w[t - 2]; w[t] = (w[t - 16] + (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) + w[t - 7] + (ror(y, 17) ^ ror(y, 19) ^ (y >>> 10))) >>> 0; }
    let a = h0, c1 = h1, c2 = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++){
      const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[t] + w[t]) >>> 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & c1) ^ (a & c2) ^ (c1 & c2))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c2; c2 = c1; c1 = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + c1) >>> 0; h2 = (h2 + c2) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const o = new Uint8Array(32);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => { o[i * 4] = v >>> 24; o[i * 4 + 1] = v >>> 16 & 255; o[i * 4 + 2] = v >>> 8 & 255; o[i * 4 + 3] = v & 255; });
  return o;
}

/* ---------- secp256k1 (y² = x³ + 7), points in Jacobian coordinates [X, Y, Z]; Z = 0 is the point at infinity ---------- */
const EC_P = (1n << 256n) - 0x1000003D1n;
const EC_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const EC_G = [0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n, 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n, 1n];
const EC_INF = [0n, 1n, 0n], EC_C = 0x1000003D1n, EC_MASK = (1n << 256n) - 1n, EC_SQ = (EC_P + 1n) / 4n;
// a mod p for 0 <= a < 2^512, using p = 2^256 - c
const fR = a => { a = (a >> 256n) * EC_C + (a & EC_MASK); a = (a >> 256n) * EC_C + (a & EC_MASK); return a >= EC_P ? a - EC_P : a; };
const fM = (a, b) => fR(a * b);
const fA = (a, b) => { a += b; return a >= EC_P ? a - EC_P : a; };
const fS = (a, b) => { a -= b; return a < 0n ? a + EC_P : a; };
function fPow(b, e){ let r = 1n; while (e > 0n){ if (e & 1n) r = fM(r, b); b = fM(b, b); e >>= 1n; } return r; }
const fInv = a => fPow(a, EC_P - 2n);
function ecDbl(p){
  const [X, Y, Z] = p; if (Z === 0n || Y === 0n) return EC_INF;
  const A = fM(X, X), B = fM(Y, Y), C = fM(B, B), XB = fA(X, B);
  let D = fS(fM(XB, XB), fA(A, C)); D = fA(D, D);
  const E = fA(fA(A, A), A), F = fM(E, E), X3 = fS(F, fA(D, D));
  let C8 = fA(C, C); C8 = fA(C8, C8); C8 = fA(C8, C8);
  return [X3, fS(fM(E, fS(D, X3)), C8), fM(fA(Y, Y), Z)];
}
function ecAdd(p, q){
  if (p[2] === 0n) return q; if (q[2] === 0n) return p;
  const [X1, Y1, Z1] = p, [X2, Y2, Z2] = q, Z1Z1 = fM(Z1, Z1), Z2Z2 = fM(Z2, Z2), U1 = fM(X1, Z2Z2), U2 = fM(X2, Z1Z1);
  const S1 = fM(fM(Y1, Z2), Z2Z2), S2 = fM(fM(Y2, Z1), Z1Z1), H = fS(U2, U1);
  let r = fS(S2, S1);
  if (H === 0n) return r === 0n ? ecDbl(p) : EC_INF;
  const H2 = fA(H, H), I = fM(H2, H2), J = fM(H, I); r = fA(r, r);
  const V = fM(U1, I), X3 = fS(fS(fM(r, r), J), fA(V, V)), S1J = fM(S1, J), Z12 = fA(Z1, Z2);
  return [X3, fS(fM(r, fS(V, X3)), fA(S1J, S1J)), fM(fS(fM(Z12, Z12), fA(Z1Z1, Z2Z2)), H)];
}
// p + (x2, y2) where the second point is affine (Z = 1): fewer multiplications
function ecAddA(p, x2, y2){
  if (p[2] === 0n) return [x2, y2, 1n];
  const [X1, Y1, Z1] = p, Z1Z1 = fM(Z1, Z1), U2 = fM(x2, Z1Z1), S2 = fM(fM(y2, Z1), Z1Z1), H = fS(U2, X1);
  let r = fS(S2, Y1);
  if (H === 0n) return r === 0n ? ecDbl(p) : EC_INF;
  const HH = fM(H, H); let I = fA(HH, HH); I = fA(I, I);
  const J = fM(H, I); r = fA(r, r);
  const V = fM(X1, I), X3 = fS(fS(fM(r, r), J), fA(V, V)), Y1J = fM(Y1, J), ZH = fA(Z1, H);
  return [X3, fS(fM(r, fS(V, X3)), fA(Y1J, Y1J)), fS(fS(fM(ZH, ZH), Z1Z1), HH)];
}
const ecNeg = p => p[2] === 0n ? p : [p[0], p[1] === 0n ? 0n : EC_P - p[1], p[2]];
// many points to affine [x, y] (null for infinity) with one inversion (Montgomery's trick)
function ecAffMany(pts){
  const n = pts.length, acc = new Array(n); let a = 1n;
  for (let i = 0; i < n; i++){ acc[i] = a; if (pts[i][2] !== 0n) a = fM(a, pts[i][2]); }
  let inv = fInv(a); const out = new Array(n);
  for (let i = n - 1; i >= 0; i--){
    const Z = pts[i][2]; if (Z === 0n){ out[i] = null; continue; }
    const zi = fM(inv, acc[i]); inv = fM(inv, Z);
    const z2 = fM(zi, zi); out[i] = [fM(pts[i][0], z2), fM(fM(pts[i][1], z2), zi)];
  }
  return out;
}
const ecAff = p => ecAffMany([p])[0];
const ecJ = a => a ? [a[0], a[1], 1n] : EC_INF;
// k·p for any point (4-bit windows)
function ecMul(k, p){
  k %= EC_N; if (k < 0n) k += EC_N;
  if (k === 0n || p[2] === 0n) return EC_INF;
  const t = [EC_INF, p]; for (let i = 2; i < 16; i++) t.push(ecAdd(t[i - 1], p));
  const ta = ecAffMany(t.slice(1));
  let r = EC_INF;
  for (let i = 63; i >= 0; i--){
    if (r[2] !== 0n) r = ecDbl(ecDbl(ecDbl(ecDbl(r))));
    const w = Number((k >> BigInt(i * 4)) & 15n);
    if (w){ const q = ta[w - 1]; r = q ? ecAddA(r, q[0], q[1]) : r; }
  }
  return r;
}
// a table for one point used many times (G, the joint key): 64 rows of 1..15 × 16^i × p, affine
function ecTable(p){
  const all = []; let b = p;
  for (let i = 0; i < 64; i++){ let q = b; all.push(q); for (let j = 2; j < 16; j++){ q = ecAdd(q, b); all.push(q); } b = ecDbl(ecDbl(ecDbl(ecDbl(b)))); }
  const aff = ecAffMany(all), T = [];
  for (let i = 0; i < 64; i++) T.push(aff.slice(i * 15, i * 15 + 15));
  return T;
}
function ecMulT(k, T){
  k %= EC_N; if (k < 0n) k += EC_N;
  let r = EC_INF;
  for (let i = 0; i < 64; i++){ const w = Number((k >> BigInt(i * 4)) & 15n); if (w){ const q = T[i][w - 1]; if (q) r = ecAddA(r, q[0], q[1]); } }
  return r;
}
let ecGT = null;
const ecGTable = () => ecGT || (ecGT = ecTable(EC_G));
const ecMulG = k => ecMulT(k, ecGTable());
// 33 bytes: 02/03 and x; all zeros for infinity
function ecPut(a, out, off){
  if (!a){ out.fill(0, off, off + 33); return; }
  out[off] = 2 + Number(a[1] & 1n); out.set(pkB32(a[0]), off + 1);
}
function ecGet(b, off){
  const pre = b[off];
  if (pre === 0){ for (let i = 1; i < 33; i++) if (b[off + i]) throw new Error("bad point"); return null; }
  if (pre !== 2 && pre !== 3) throw new Error("bad point");
  const x = pkBig(b.subarray(off + 1, off + 33)); if (x >= EC_P) throw new Error("bad point");
  const rhs = fA(fM(fM(x, x), x), 7n); let y = fPow(rhs, EC_SQ);
  if (fM(y, y) !== rhs) throw new Error("not on the curve");
  if (Number(y & 1n) !== pre - 2) y = EC_P - y;
  return [x, y];
}
// many points (affine or null) to text, and back
function ecPack(aff){ const o = new Uint8Array(aff.length * 33); aff.forEach((a, i) => ecPut(a, o, i * 33)); return pkB64(o); }
function ecUnpack(t, n){ const b = pkUnb64(t); if (b.length !== n * 33) throw new Error("wrong length"); const o = []; for (let i = 0; i < n; i++) o.push(ecGet(b, i * 33)); return o; }

/* ---------- scalars ---------- */
// a hash to a number below N (512 bits reduced, so evenly spread)
function pkHs(...parts){
  const m = pkCat(...parts.map(pkBin));
  return pkBig(pkCat(sha256(pkCat(new Uint8Array([1]), m)), sha256(pkCat(new Uint8Array([2]), m)))) % EC_N;
}
function pkRandBytes(n){ const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
function pkRandScalar(){ for (;;){ const k = pkBig(pkRandBytes(64)) % EC_N; if (k) return k; } }
const pkScalarHex = k => k.toString(16).padStart(64, "0");
function pkScalarOf(h){ const k = pkBig(pkUnhex(h)); if (!(k > 0n && k < EC_N) || String(h).length !== 64) throw new Error("bad scalar"); return k; }

/* ---------- the cards: card c (0-51) is the point (c+1)·G; rank = c >> 2 (0 = two … 12 = ace), suit = c & 3 (♣ ♦ ♥ ♠) ---------- */
let pkCardPts = null, pkCardIdx = null;
function pkCards(){
  if (pkCardPts) return pkCardPts;
  pkCardPts = ecAffMany(Array.from({length:52}, (_, c) => ecMulG(BigInt(c + 1))));
  pkCardIdx = new Map(pkCardPts.map((a, c) => [a[0].toString(16) + ":" + (a[1] & 1n), c]));
  return pkCardPts;
}
// which card a point is (-1 if it isn't one: a wrong share, or tampering)
function pkCardOf(p){ pkCards(); const a = p && p[2] !== undefined ? ecAff(p) : p; if (!a) return -1; const c = pkCardIdx.get(a[0].toString(16) + ":" + (a[1] & 1n)); return c === undefined ? -1 : c; }
// the deck before anyone has touched it: (infinity, card point)
const pkDeck0 = () => pkCards().map(a => [null, a]);

/* ---------- each hand: keys with a proof (Schnorr), so no phone can pick a key that cancels the others ---------- */
// ctx ties the proof to this table, game, hand and player
function pkKeygen(ctx){
  const x = pkRandScalar(), Y = ecAff(ecMulG(x)), r = pkRandScalar(), R = ecAff(ecMulG(r));
  const c = pkHs("pk-key", ctx, ecPack([Y]), ecPack([R])), z = (r + c * x) % EC_N;
  return {x, sd:pkRandBytes(32), pub:{Y:ecPack([Y]), R:ecPack([R]), z:pkScalarHex(z)}};
}
// the key itself (affine) if the proof is right, else null
function pkKeyOk(ctx, pub){
  try {
    const [Y] = ecUnpack(pub.Y, 1), [R] = ecUnpack(pub.R, 1), z = pkBig(pkUnhex(pub.z));
    if (!Y || !R || !(z < EC_N) || String(pub.z).length !== 64) return null;
    const c = pkHs("pk-key", ctx, pub.Y, pub.R);
    const lhs = ecAff(ecMulG(z)), rhs = ecAff(ecAddA(ecMul(c, ecJ(Y)), R[0], R[1]));
    return lhs && rhs && lhs[0] === rhs[0] && lhs[1] === rhs[1] ? Y : null;
  } catch(e){ return null; }
}
// the shared key: the sum of everyone's
const pkJoint = Ys => ecAff(Ys.reduce((a, Y) => ecAddA(a, Y[0], Y[1]), EC_INF));
// does secret x belong to public key Y?
function pkSecretOk(xh, Y){ try { const a = ecAff(ecMulG(pkScalarOf(xh))); return !!a && a[0] === Y[0] && a[1] === Y[1]; } catch(e){ return false; } }

/* ---------- a shuffle, worked out from a seed (so it can be checked after the hand) ---------- */
// a stream of 32-bit numbers from the seed: SHA-256(seed, "perm", block)
function pkStream(seed, tag){ let blk = 0, buf = null, i = 8; return () => { if (i >= 8){ buf = sha256(pkCat(seed, pkUtf8(tag), pkUtf8(":" + blk++))); i = 0; } const j = i++ * 4; return (buf[j] << 24 | buf[j + 1] << 16 | buf[j + 2] << 8 | buf[j + 3]) >>> 0; }; }
// a whole number below m with no bias (numbers in the uneven top end are thrown away)
function pkBelow(next, m){ const lim = 4294967296 - (4294967296 % m); for (;;){ const u = next(); if (u < lim) return u % m; } }
// Fisher-Yates: out place j gets the card from place perm[j]
function pkPerm(seed, n){ const next = pkStream(seed, "perm"), a = Array.from({length:n}, (_, i) => i); for (let i = n - 1; i > 0; i--){ const j = pkBelow(next, i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
// one phone's turn: shuffle the deck and re-lock every card with fresh randomness. deck: [[A, B]] affine (null = infinity)
function pkPass(deck, seed, YT){
  const perm = pkPerm(seed, deck.length), pts = [];
  for (let j = 0; j < deck.length; j++){
    const s = pkHs("pk-rand", seed, j), [A, B] = deck[perm[j]];
    const sG = ecMulG(s), sY = ecMulT(s, YT);
    pts.push(A ? ecAddA(sG, A[0], A[1]) : sG, B ? ecAddA(sY, B[0], B[1]) : sY);
  }
  const aff = ecAffMany(pts), out = [];
  for (let j = 0; j < deck.length; j++) out.push([aff[2 * j], aff[2 * j + 1]]);
  return out;
}
const pkDeckPack = deck => ecPack(deck.flat());
function pkDeckUnpack(t){ const a = ecUnpack(t, 104), d = []; for (let i = 0; i < 52; i++){ if (!a[2 * i] || !a[2 * i + 1]) throw new Error("bad card"); d.push([a[2 * i], a[2 * i + 1]]); } return d; }

/* ---------- where the cards go: player i (in dealing order) gets places i and n + i; the board is 2n … 2n + 4 ---------- */
const pkHolePos = (i, n) => [i, n + i];
const pkBoardPos = (n, street) => street === 1 ? [2 * n, 2 * n + 1, 2 * n + 2] : street === 2 ? [2 * n + 3] : street === 3 ? [2 * n + 4] : [];
// the places player j sends shares for when the cards are dealt: everyone's hole cards but their own
const pkDealPos = (j, n) => Array.from({length:2 * n}, (_, c) => c).filter(c => c !== j && c !== n + j);
// a share: x·A for each place
const pkShares = (x, deck, pos) => ecPack(ecAffMany(pos.map(c => ecMul(x, ecJ(deck[c][0])))));
// open a card: B minus the sum of all the shares (Jacobian points)
function pkOpen(deck, c, shares){ let S = EC_INF; for (const p of shares) S = p && p[2] !== undefined ? ecAdd(S, p) : p ? ecAddA(S, p[0], p[1]) : S; const B = deck[c][1]; return pkCardOf(ecAddA(ecNeg(S), B[0], B[1])); }

/* ---------- hand ranking: a number, higher is better (category × 13^5 + the ranks that break ties) ---------- */
const PK_B = [1, 13, 169, 2197, 28561, 371293];
const PK_CNT = new Uint8Array(13), PK_SM = new Uint16Array(4), PK_SC = new Uint8Array(4);
function pkStraightHi(m){ for (let h = 12; h >= 4; h--) if (((m >> (h - 4)) & 31) === 31) return h; return (m & 0x100F) === 0x100F ? 3 : -1; }
function pkTop(m, k, x1 = -1, x2 = -1){ const o = []; for (let r = 12; r >= 0 && o.length < k; r--) if ((m >> r) & 1 && r !== x1 && r !== x2) o.push(r); return o; }
function pkVal(cards){
  PK_CNT.fill(0); PK_SM.fill(0); PK_SC.fill(0);
  let m = 0;
  for (let i = 0; i < cards.length; i++){ const c = cards[i], r = c >> 2, s = c & 3; PK_CNT[r]++; PK_SM[s] |= 1 << r; PK_SC[s]++; m |= 1 << r; }
  let fs = -1; for (let s = 0; s < 4; s++) if (PK_SC[s] >= 5) fs = s;
  if (fs >= 0){ const h = pkStraightHi(PK_SM[fs]); if (h >= 0) return 8 * PK_B[5] + h * PK_B[4]; }
  let q = -1, t1 = -1, t2 = -1, p1 = -1, p2 = -1;
  for (let r = 12; r >= 0; r--){ const n = PK_CNT[r]; if (n === 4) q = r; else if (n === 3){ if (t1 < 0) t1 = r; else if (t2 < 0) t2 = r; } else if (n === 2){ if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; } }
  if (q >= 0) return 7 * PK_B[5] + q * PK_B[4] + pkTop(m, 1, q)[0] * PK_B[3];
  if (t1 >= 0 && (t2 >= 0 || p1 >= 0)) return 6 * PK_B[5] + t1 * PK_B[4] + Math.max(t2, p1) * PK_B[3];
  if (fs >= 0){ const t = pkTop(PK_SM[fs], 5); return 5 * PK_B[5] + t[0] * PK_B[4] + t[1] * PK_B[3] + t[2] * PK_B[2] + t[3] * PK_B[1] + t[4]; }
  const h = pkStraightHi(m); if (h >= 0) return 4 * PK_B[5] + h * PK_B[4];
  if (t1 >= 0){ const k = pkTop(m, 2, t1); return 3 * PK_B[5] + t1 * PK_B[4] + k[0] * PK_B[3] + k[1] * PK_B[2]; }
  if (p2 >= 0){ const k = pkTop(m, 1, p1, p2); return 2 * PK_B[5] + p1 * PK_B[4] + p2 * PK_B[3] + k[0] * PK_B[2]; }
  if (p1 >= 0){ const k = pkTop(m, 3, p1); return PK_B[5] + p1 * PK_B[4] + k[0] * PK_B[3] + k[1] * PK_B[2] + k[2] * PK_B[1]; }
  const t = pkTop(m, 5); return t[0] * PK_B[4] + t[1] * PK_B[3] + t[2] * PK_B[2] + t[3] * PK_B[1] + t[4];
}
const PK_RANK1 = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "jack", "queen", "king", "ace"];
const PK_RANKS = ["twos", "threes", "fours", "fives", "sixes", "sevens", "eights", "nines", "tens", "jacks", "queens", "kings", "aces"];
const PK_CATS = ["High card", "Pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush"];
// the name of a hand value: "Two pair, kings and fives"
function pkName(v){
  const cat = Math.floor(v / PK_B[5]), r = i => Math.floor(v / PK_B[4 - i]) % 13;
  if (cat === 8) return r(0) === 12 ? "Royal flush" : `Straight flush, ${PK_RANK1[r(0)]} high`;
  if (cat === 7) return `Four of a kind, ${PK_RANKS[r(0)]}`;
  if (cat === 6) return `Full house, ${PK_RANKS[r(0)]} full of ${PK_RANKS[r(1)]}`;
  if (cat === 5) return `Flush, ${PK_RANK1[r(0)]} high`;
  if (cat === 4) return `Straight, ${PK_RANK1[r(0)]} high`;
  if (cat === 3) return `Three of a kind, ${PK_RANKS[r(0)]}`;
  if (cat === 2) return `Two pair, ${PK_RANKS[r(0)]} and ${PK_RANKS[r(1)]}`;
  if (cat === 1) return `Pair of ${PK_RANKS[r(0)]}`;
  return `High card, ${PK_RANK1[r(0)]}`;
}
// the best five cards of up to seven, with the value and its name
function pkBest(cards){
  const v = pkVal(cards), res = {v, cat:Math.floor(v / PK_B[5]), name:pkName(v), five:cards.slice(0, 5)}, n = cards.length;
  if (n > 5) for (let m = 0; m < 1 << n; m++){
    let k = 0; for (let i = 0; i < n; i++) if (m >> i & 1) k++;
    if (k !== 5) continue;
    const five = cards.filter((_, i) => m >> i & 1);
    if (pkVal(five) === v){ res.five = five; break; }
  }
  return res;
}
const PK_SUIT = ["♣", "♦", "♥", "♠"], PK_SUITN = ["clubs", "diamonds", "hearts", "spades"], PK_RCH = "23456789TJQKA";
const pkRankTxt = c => c >> 2 === 8 ? "10" : PK_RCH[c >> 2];
const pkCardTxt = c => pkRankTxt(c) + PK_SUIT[c & 3];
const pkCardName = c => `${PK_RANK1[c >> 2].replace(/^./, x => x.toUpperCase())} of ${PK_SUITN[c & 3]}`;
const ecEq = (p, q) => { const [a, b] = ecAffMany([p, q]); return !a || !b ? a === b : a[0] === b[0] && a[1] === b[1]; };

/* ---------- one hand's checker: decodes what the phones sent (once each) and opens cards ---------- */
// ctx names the table, game and hand (it goes into every key proof). Every phone makes its own for each hand.
function pkChecker(ctx){
  const memo = new Map(), M = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  const ck = {ctx, decks:[], res:null, sync:true, job:null, onDone:null};
  ck.key = (id, e) => M("k" + id, () => pkKeyOk(ctx + ":" + e.u, e));
  ck.secret = (id, e, Y) => M("z" + id, () => { try { return pkSecretOk(e.x, Y) && pkUnb64(e.sd).length === 32; } catch(er){ return false; } });
  ck.pass = (id, e, i) => M("s" + id, () => { try { return ck.decks[i] = pkDeckUnpack(e.d); } catch(er){ return null; } });
  ck.pts = (id, e, cnt) => M("v" + id, () => { try { const p = ecUnpack(e.v, cnt); return p.every(Boolean) ? p : null; } catch(er){ return null; } });
  ck.joint = s => M("Y", () => pkJoint(s.parts.map(u => s.keys[u])));
  ck.YT = s => M("YT", () => ecTable(ecJ(ck.joint(s))));
  ck.deck = s => ck.decks[s.parts.length - 1];
  const sx = (s, u) => M("x" + u, () => pkScalarOf(s.sec[u].x));
  // player j's part of the key for place p: their share if they sent one, else worked out from their key once it's shown
  ck.part = (s, j, p) => {
    const n = s.parts.length, i = s.parts.indexOf(j);
    if (p < 2 * n){ const d = s.deal[j]; if (d){ const pos = pkDealPos(i, n), k = pos.indexOf(p); if (k >= 0) return ck.pts(d.id, d.e, pos.length)[k]; } }
    else { const r = p < 2 * n + 3 ? 1 : p === 2 * n + 3 ? 2 : 3, b = s.board[r][j]; if (b){ const pos = pkBoardPos(n, r); return ck.pts(b.id, b.e, pos.length)[pos.indexOf(p)]; } }
    if (s.sec[j]) return M("p" + j + ":" + p, () => ecAff(ecMul(sx(s, j), ecJ(ck.deck(s)[p][0]))));
    return undefined;
  };
  // the card at place p (undefined: not everyone's part is in yet; -1: it isn't a card, so someone cheated)
  ck.open = (s, p, mine) => {
    const parts = [];
    for (const j of s.parts){
      let q = ck.part(s, j, p);
      if (q === undefined && mine && mine.u === j) q = M("m" + j + ":" + p, () => ecAff(ecMul(mine.x, ecJ(ck.deck(s)[p][0]))));
      if (q === undefined) return undefined;
      parts.push(q);
    }
    return pkOpen(ck.deck(s), p, parts);
  };
  // cards at some places: undefined while a part is missing (and not kept, so it's worked out again later), null if broken
  const cards = (key, pos, mine) => {
    if (memo.has(key)) return memo.get(key);
    const cs = pos.map(p => ck.open(s0, p, mine));
    if (cs.some(c => c === undefined)) return undefined;
    const r = cs.some(c => c < 0) || new Set(cs).size !== cs.length ? null : cs;
    memo.set(key, r); return r;
  };
  let s0 = null;
  ck.board = (s, r) => { s0 = s; return cards("B" + r, pkBoardPos(s.parts.length, r)); };
  ck.hole = (s, u) => { s0 = s; return cards("H" + u, pkHolePos(s.parts.indexOf(u), s.parts.length)); };
  ck.mine = (s, me, x) => { s0 = s; return cards("my" + me, pkHolePos(s.parts.indexOf(me), s.parts.length), {u:me, x}); };
  // the check at the end of the hand, a step at a time (so the screen doesn't freeze); in tests all at once
  ck.audit = s => {
    if (ck.res) return ck.res;
    if (ck.sync){ const g = pkAuditGen(s, ck); let r; do r = g.next(); while (!r.done); return ck.res = r.value; }
    if (!ck.job){
      ck.job = pkAuditGen(s, ck);
      const step = () => { let r; try { r = ck.job.next(); } catch(er){ r = {done:true, value:{ok:false, who:null, why:"error"}}; } if (r.done){ ck.res = r.value; ck.onDone && ck.onDone(); } else setTimeout(step, 0); };
      setTimeout(step, 0);
    }
    return null;
  };
  return ck;
}
// redo every shuffle from the seeds, then check that the shares sent add up to the right keys (place by place, and if one
// doesn't, player by player to find who). Gives {ok, truth: (place → card)} or {ok:false, who, why}.
function* pkAuditGen(s, ck){
  const n = s.parts.length, YT = ck.YT(s), xs = {};
  for (const u of s.parts) xs[u] = pkScalarOf(s.sec[u].x);
  let deck = pkDeck0();
  for (let i = 0; i < n; i++){
    yield i;
    const u = s.parts[i];
    deck = pkPass(deck, pkUnb64(s.sec[u].sd), YT);
    if (pkDeckPack(deck) !== s.passes[i].e.d) return {ok:false, who:u, why:"shuffle"};
  }
  yield n;
  const posted = new Map(), add = (u, pos, pts) => pos.forEach((p, k) => { if (!posted.has(p)) posted.set(p, []); posted.get(p).push([u, pts[k]]); });
  for (const u of s.parts){
    const i = s.parts.indexOf(u), d = s.deal[u];
    if (d){ const pos = pkDealPos(i, n); add(u, pos, ck.pts(d.id, d.e, pos.length)); }
    for (const r of [1, 2, 3]){ const b = s.board[r][u]; if (b){ const pos = pkBoardPos(n, r); add(u, pos, ck.pts(b.id, b.e, pos.length)); } }
  }
  for (const [p, list] of posted){
    let S = EC_INF, xsum = 0n;
    for (const [u, q] of list){ S = ecAddA(S, q[0], q[1]); xsum = (xsum + xs[u]) % EC_N; }
    if (!ecEq(S, ecMul(xsum, ecJ(deck[p][0])))){
      for (const [u, q] of list){ const w = ecAff(ecMul(xs[u], ecJ(deck[p][0]))); if (!w || w[0] !== q[0] || w[1] !== q[1]) return {ok:false, who:u, why:"share"}; }
    }
  }
  const x = Object.values(xs).reduce((a, b) => (a + b) % EC_N, 0n);
  return {ok:true, truth:p => pkTruth(deck, x, p)};
}
const pkTruth = (deck, x, c) => { const B = deck[c][1]; return pkCardOf(ecAddA(ecNeg(ecMul(x, ecJ(deck[c][0]))), B[0], B[1])); };

/* ---------- a hand of poker, replayed from its log (every phone works out the same from the same log) ----------
   The table between hands (tab): {seats:[uid…] round the table, stacks:{uid: chips}, buys:{uid: buy-ins}, out:{uid: true} away (their
   phone left the table or went quiet: it sends "in" by itself when it's back), slow:{uid: true} ran out of time last hand,
   btn: the last button (null before the first hand), end: true once the host has ended the game, t0: when the last hand finished,
   b0: the first button's seat}. Chips are counted in small blinds: the small blind is 1 chip, the big blind 2.
   Log entries {u: who, a: what, t: the database's clock}:
     k my key (Y, R, z)   s my shuffle (d)   d my shares of everyone else's cards (v)   b my shares of the board (r: 1 flop, 2 turn, 3 river; v)
     z my key and seed, shown (x, sd)   f fold (x, sd)   x check   c call   r raise to m   q leave the table: fold now (x, sd)
     to the player to act ran out of time   v the hand is stuck on someone who's gone   sh show my cards (after the hand)
     out away (left the table)   in back (or take a seat)   end end the game (the host only)
   Table entries (out, in, end) before the hand's first key count for this hand, later ones for the next.
   Stalls: a player who runs out of time on their turn is checked or folded, and stays in (there's no sitting out: Dylan, 20 Dec
   2026); if their phone has gone, the next hand waits only 15 s for it (slow). A hand stuck on phones that went quiet is called off, and the quiet players lose what they'd put in (so going quiet never saves a losing hand); the rest share it out by
   their cards if every card is known, else equally. A phone caught cheating (or sending broken data) loses what it put in. */
const PK_PV = 3;              // the dealing protocol's version: phones only play with the same one
const PK_BB = 2;
const PK_TURN_MS = 15e3;              // 15 s a turn, as in the poker apps Dylan sent (19 Dec 2026)
const PK_QUIET_MS = 90e3;
const PK_KEYS_MS = 45e3;
const PK_GONE_MS = 15e3;
const PK_SEATS = 8;
// the time to act: 15 seconds (PK_GONE_MS for someone who has already run out of time this hand: the same, for now)
const pkTurnMs = s => s.toAct && s.timed[s.toAct] ? PK_GONE_MS : PK_TURN_MS;
// everyone the hand is waiting on looks gone: they ran out of time (this hand or the last) or left, so it waits only PK_GONE_MS
const pkAllGone = s => s.waitFor.every(w => s.timed[w] || s.quit[w] || !!(s.tab.slow || {})[w]);
function pkTab0(cfg){
  const t = {seats:cfg.seats.slice(0, PK_SEATS), stacks:{}, buys:{}, out:{}, slow:{}, btn:null, end:false, t0:+cfg.t || 0, b0:+cfg.b0 || 0};
  t.seats.forEach(u => { t.stacks[u] = cfg.buy; t.buys[u] = 1; });
  return t;
}
// who gets dealt in (busted players buy back in when rebuys are on)
const pkIn = (tab, cfg) => tab.end ? [] : tab.seats.filter(u => !tab.out[u] && (tab.stacks[u] > 0 || cfg.rb));
const pkGameOver = (tab, cfg) => !!tab.end || (!cfg.rb && tab.seats.filter(u => tab.stacks[u] > 0).length < 2);
// the button: the next player dealt in after the last button (the first hand: from seat b0)
function pkButton(tab, parts){
  const seats = tab.seats, n = seats.length, from = tab.btn == null ? (tab.b0 % n) - 1 : seats.indexOf(tab.btn);
  for (let k = 1; k <= n; k++){ const u = seats[((from + k) % n + n) % n]; if (parts.includes(u)) return u; }
  return parts[0];
}
// dealing order: from the player after the button round to the button
function pkOrder(tab, parts, btn){ const seats = tab.seats, i = seats.indexOf(btn), o = []; for (let k = 1; k <= seats.length; k++){ const u = seats[(i + k) % seats.length]; if (parts.includes(u)) o.push(u); } return o; }
function pkApplyEv(tab, cfg, e){
  if (e.a === "out") tab.out[e.u] = true;
  else if (e.a === "in"){
    if (!tab.seats.includes(e.u)){ if (tab.seats.length >= PK_SEATS || tab.end) return; tab.seats.push(e.u); tab.stacks[e.u] = cfg.buy; tab.buys[e.u] = 1; }
    delete tab.out[e.u];
  } else if (e.a === "end" && e.u === cfg.host) tab.end = true;
  // a gift (Dylan, 20 Dec 2026): tokens from your own stack to someone else's at the table, at most what you have
  else if (e.a === "g"){
    const to = e.v, v = Math.floor(+e.m);
    if (typeof to !== "string" || to === e.u || !tab.seats.includes(e.u) || !tab.seats.includes(to) || !(v > 0) || tab.end) return;
    const g = Math.min(v, Math.max(0, tab.stacks[e.u] || 0)); tab.stacks[e.u] -= g; tab.stacks[to] = (tab.stacks[to] || 0) + g;
  }
}
const pkClone = o => JSON.parse(JSON.stringify(o));
// the pots: one per level of what was put in, for the players still in at that level (out: folded or forfeited)
function pkPots(order, put, out){
  const levels = [...new Set(order.map(u => put[u]).filter(v => v > 0))].sort((a, b) => a - b), pots = [];
  let prev = 0;
  for (const L of levels){
    const con = order.filter(u => put[u] >= L), elig = con.filter(u => !out.has(u)), amt = (L - prev) * con.length, last = pots[pots.length - 1];
    prev = L;
    if (!elig.length){ if (last) last.amt += amt; else pots.push({amt, elig}); continue; }
    if (last && (!last.elig.length || last.elig.join() === elig.join())){ last.amt += amt; last.elig = elig; }
    else pots.push({amt, elig});
  }
  return pots;
}
// who gets what. val: {uid: hand value} to share by the cards (null: equally). Odd chips go to the first winner after the button.
function pkSplit(order, put, out, val){
  const pay = {}; order.forEach(u => pay[u] = 0);
  if (order.every(u => out.has(u))){ order.forEach(u => pay[u] = put[u]); return {pay, pots:[], refund:true}; }
  const pots = pkPots(order, put, out);
  for (const p of pots){
    let w = p.elig;
    if (val && w.length > 1){ const best = Math.max(...w.map(u => val[u])); w = w.filter(u => val[u] === best); }
    const each = Math.floor(p.amt / w.length); let rem = p.amt - each * w.length;
    w.forEach(u => pay[u] += each);
    for (const u of order) if (rem > 0 && w.includes(u)){ pay[u]++; rem--; }
    p.win = w;
  }
  return {pay, pots};
}
// what the player to act may do
function pkLegal(s, u){
  const st = s.stacks[u], owe = Math.max(0, s.curBet - s.bets[u]), maxTo = s.bets[u] + st;
  const others = s.parts.some(v => v !== u && !s.folded[v] && !s.allin[v]);
  const reopened = s.acted[u] === undefined || s.curBet - s.acted[u] >= s.minRaise;
  return {check:owe === 0, call:owe > 0 ? Math.min(owe, st) : 0, raise:st > owe && others && reopened, minTo:Math.min(maxTo, s.curBet + s.minRaise), maxTo, owe};
}
// the whole hand from its log: list = [[key, entry]] in key order; ck = pkChecker(...) for this hand
function pkReplay(tab0, cfg, list, ck){
  const tab = pkClone(tab0), nextEv = [];
  const s = {stage:"wait", parts:[], btn:null, sbU:null, bbU:null, street:0, stacks:{}, put:{}, bets:{}, folded:{}, allin:{}, acted:{}, curBet:0,
    minRaise:PK_BB, toAct:null, keys:{}, passes:[], deal:{}, board:{1:{}, 2:{}, 3:{}}, cards:[], sec:{}, shown:{}, timed:{}, quit:{}, tLast:tab.t0 || 0,
    log:[], waitFor:[], why:"", who:null, quiet:[], alarm:false, blinds:false, over:false, endedAt:0, tab, next:null, res:null, pay:null, hands:{}, gifts:[]};
  const live = () => s.parts.filter(u => !s.folded[u]);
  const pay = (u, a) => { a = Math.max(0, Math.min(a, s.stacks[u])); s.stacks[u] -= a; s.bets[u] += a; s.put[u] += a; if (s.stacks[u] === 0) s.allin[u] = true; return a; };
  const needs = u => !s.folded[u] && !s.allin[u] && (s.bets[u] < s.curBet || (s.acted[u] === undefined && s.parts.some(v => v !== u && !s.folded[v] && !s.allin[v])));
  const nextFrom = i => { const n = s.parts.length; for (let k = 0; k < n; k++){ const u = s.parts[(i + k) % n]; if (needs(u)) return u; } return null; };
  function start(){
    const parts = pkIn(tab, cfg); if (parts.length < 2) return false;
    s.btn = pkButton(tab, parts); s.parts = pkOrder(tab, parts, s.btn);
    s.parts.forEach(u => { if (!(tab.stacks[u] > 0)){ tab.stacks[u] = cfg.buy; tab.buys[u] = (tab.buys[u] || 0) + 1; } s.stacks[u] = tab.stacks[u]; s.put[u] = 0; s.bets[u] = 0; });
    const P = s.parts; if (P.length === 2){ s.sbU = P[1]; s.bbU = P[0]; } else { s.sbU = P[0]; s.bbU = P[1]; }
    s.stage = "keys"; return true;
  }
  function betRound(street){
    s.street = street; s.stage = "bet"; s.curBet = 0; s.minRaise = PK_BB; s.acted = {}; s.parts.forEach(u => s.bets[u] = 0);
    if (street === 0){
      s.blinds = true;
      const a = pay(s.sbU, 1), b = pay(s.bbU, PK_BB);
      s.log.push({u:s.sbU, a:"sb", v:a, all:!!s.allin[s.sbU], st:0}, {u:s.bbU, a:"bb", v:b, all:!!s.allin[s.bbU], st:0});
      s.curBet = PK_BB;
    }
    if (live().length <= 1){ s.toAct = null; s.stage = "reveal"; return; }
    s.toAct = nextFrom(street === 0 ? (s.parts.length === 2 ? 1 : 2) : 0);
    if (!s.toAct) roundOver();
  }
  function roundOver(){
    s.toAct = null;
    if (live().length <= 1 || s.street === 3){ s.stage = "reveal"; return; }
    s.street++; s.stage = "board";
  }
  function afterMove(u){
    if (live().length <= 1){ s.toAct = null; s.stage = "reveal"; return; }
    s.toAct = nextFrom(s.parts.indexOf(u) + 1);
    if (!s.toAct) roundOver();
  }
  function act(u, a, v){
    const L = pkLegal(s, u);
    if (a === "f"){ s.folded[u] = true; s.log.push({u, a:"f", st:s.street}); }
    else if (a === "x"){ if (!L.check) return false; s.log.push({u, a:"x", st:s.street}); }
    else if (a === "c"){ if (L.check) return false; pay(u, L.call); s.log.push({u, a:"c", v:s.bets[u], all:!!s.allin[u], st:s.street}); }
    else if (a === "r"){
      if (!L.raise || !Number.isInteger(v) || v < L.minTo || v > L.maxTo) return false;
      const inc = v - s.curBet, open = s.curBet === 0;
      if (inc >= s.minRaise) s.minRaise = inc;
      pay(u, v - s.bets[u]); s.curBet = v; s.log.push({u, a:open ? "bet" : "r", v, all:!!s.allin[u], st:s.street});
    } else return false;
    s.acted[u] = s.curBet;
    afterMove(u);
    return true;
  }
  // a fold out of turn (leaving the table)
  function foldNow(u){
    if (s.folded[u]) return;
    s.folded[u] = true; s.log.push({u, a:"f", st:s.street});
    if (s.stage === "bet"){ if (live().length <= 1){ s.toAct = null; s.stage = "reveal"; } else if (s.toAct === u) afterMove(u); }
    else if (s.stage === "board" && live().length <= 1) s.stage = "reveal";
  }
  function end(stage, why, who, t){ s.stage = stage; s.why = why; s.who = who; s.over = true; s.endedAt = t; s.toAct = null; s.waitFor = []; }
  // the protocol moves on as far as the facts allow
  function advance(){
    for (let g = 0; g < 40 && !s.over; g++){
      const st = s.stage;
      if (st === "keys"){ s.waitFor = s.parts.filter(u => !s.keys[u]); if (s.waitFor.length) return; s.stage = "shuffle"; continue; }
      if (st === "shuffle"){ const i = s.passes.length; if (i < s.parts.length){ s.waitFor = [s.parts[i]]; return; } s.stage = "deal"; continue; }
      if (st === "deal"){ s.waitFor = s.parts.filter(u => !s.deal[u] && !s.sec[u]); if (s.waitFor.length) return; betRound(0); continue; }
      if (st === "bet"){ s.waitFor = s.toAct ? [s.toAct] : []; return; }
      if (st === "board"){
        s.waitFor = s.parts.filter(u => !s.sec[u] && !s.board[s.street][u]); if (s.waitFor.length) return;
        const c = ck.board(s, s.street);
        if (!c || c.some(x => s.cards.includes(x))){ s.alarm = true; s.stage = "reveal"; continue; }
        s.cards.push(...c); betRound(s.street); continue;
      }
      if (st === "reveal"){ s.waitFor = s.parts.filter(u => !s.sec[u]); if (s.waitFor.length) return; s.stage = "audit"; continue; }
      if (st === "audit"){
        s.waitFor = []; const a = ck.audit(s); if (!a) return;
        if (!a.ok){ end("void", "cheat", a.who, s.tLast); if (a.who) nextEv.push({u:a.who, a:"out"}); return; }
        if (s.alarm){ end("void", "alarm", null, s.tLast); return; }
        live().forEach(u => s.hands[u] = pkHolePos(s.parts.indexOf(u), s.parts.length).map(a.truth));
        if (live().length > 1) s.cards = pkBoardPos(s.parts.length, 1).concat(pkBoardPos(s.parts.length, 2), pkBoardPos(s.parts.length, 3)).map(a.truth);
        end("done", "", null, s.tLast); return;
      }
      return;
    }
  }
  const prog = t => { s.tLast = Math.max(s.tLast, t); advance(); };
  const fault = (u, t) => { end("void", "bad", u, t); nextEv.push({u, a:"out"}); };
  // a finished game stays finished: nothing in a later hand's log changes it (so a phone that catches up later agrees)
  const frozen = pkGameOver(tab, cfg);
  for (const [id, e] of list){
    if (frozen) break;
    if (!e || typeof e !== "object" || typeof e.u !== "string" || typeof e.a !== "string") continue;
    const t = +e.t || 0, u = e.u;
    if (s.over){ if (e.a === "sh" && s.parts.includes(u)) s.shown[u] = true; continue; }
    if (e.a === "out" || e.a === "in" || e.a === "end" || e.a === "g"){
      // (a gift made during a hand is given when the hand ends, from what's left of the giver's stack then)
      if (e.a === "g") s.gifts.push({u, to:e.v, v:Math.floor(+e.m) || 0, id, t});
      if (s.stage === "wait"){ pkApplyEv(tab, cfg, e); if (tab.end) end("over", "end", null, t); }
      else nextEv.push(e);
      continue;
    }
    if (s.stage === "wait" && (e.a !== "k" || !pkIn(tab, cfg).includes(u) || !start())) continue;
    const isP = s.parts.includes(u), Y = s.keys[u];
    if (e.a === "k"){ if (isP && !Y && s.stage === "keys"){ if (ck.key(id, e)){ s.keys[u] = ck.key(id, e); prog(t); } else fault(u, t); } }
    else if (e.a === "s"){ if (s.stage === "shuffle" && s.parts[s.passes.length] === u){ if (ck.pass(id, e, s.passes.length)){ s.passes.push({u, id, e}); prog(t); } else fault(u, t); } }
    else if (e.a === "d"){ if (s.stage === "deal" && isP && !s.deal[u] && !s.sec[u]){ if (ck.pts(id, e, 2 * s.parts.length - 2)){ s.deal[u] = {id, e}; prog(t); } else fault(u, t); } }
    else if (e.a === "b"){
      const r = +e.r;
      if (s.stage === "board" && r === s.street && isP && !s.board[r][u] && !s.sec[u]){ if (ck.pts(id, e, r === 1 ? 3 : 1)){ s.board[r][u] = {id, e}; prog(t); } else fault(u, t); }
    }
    else if (e.a === "z"){
      if (isP && Y && !s.sec[u]){
        if (!ck.secret(id, e, Y)){ fault(u, t); continue; }
        s.sec[u] = {x:e.x, sd:e.sd};
        // a player still in the hand shows their key early only when their own cards didn't open: check, and if so stop the hand
        if (!s.folded[u] && ["bet", "board"].includes(s.stage) && ck.hole(s, u) === null){ s.alarm = true; s.toAct = null; s.stage = "reveal"; }
        prog(t);
      }
    }
    else if (e.a === "f" || e.a === "x" || e.a === "c" || e.a === "r"){
      if (s.stage === "bet" && s.toAct === u){
        if (e.a === "f" && e.x !== undefined){ if (!Y || !ck.secret(id, e, Y)){ fault(u, t); continue; } s.sec[u] = {x:e.x, sd:e.sd}; }
        if (act(u, e.a, +e.m)) prog(t);
      }
    }
    else if (e.a === "q"){
      if (!isP || s.quit[u]) continue;
      s.quit[u] = true; nextEv.push({u, a:"out"});
      if (s.stage === "keys" || s.stage === "shuffle"){ s.quiet = [u]; end("void", "left", u, t); continue; }   // no chips have moved yet
      if (e.x !== undefined && !s.sec[u]){ if (!Y || !ck.secret(id, e, Y)){ fault(u, t); continue; } s.sec[u] = {x:e.x, sd:e.sd}; }
      if (!["reveal", "audit"].includes(s.stage)) foldNow(u);
      prog(t);
    }
    else if (e.a === "to"){
      if (s.stage === "bet" && s.toAct && t - s.tLast >= pkTurnMs(s)){
        const w = s.toAct; s.timed[w] = true; s.log.push({u:w, a:"to", st:s.street});
        act(w, s.bets[w] >= s.curBet ? "x" : "f"); prog(t);
      }
    }
    else if (e.a === "v"){
      if (["keys", "shuffle", "deal", "board", "reveal"].includes(s.stage) && s.waitFor.length && !s.waitFor.includes(u)){
        const lim = pkAllGone(s) ? PK_GONE_MS : s.stage === "keys" ? PK_KEYS_MS : PK_QUIET_MS;
        if (t - s.tLast >= lim){ s.quiet = s.waitFor.slice(); s.quiet.forEach(w => nextEv.push({u:w, a:"out"})); end("void", "quiet", null, t); }
      }
    }
  }
  if (s.parts.length && !s.over) advance();
  s.dealIn = s.stage === "wait" ? pkIn(tab, cfg) : s.parts.slice();
  s.pot = s.parts.reduce((a, u) => a + s.put[u], 0);
  if (s.over){
    const P = s.parts, out = new Set(P.filter(u => s.folded[u]));
    let r = null;
    if (!P.length) r = null;
    else if (s.stage === "done"){
      const val = {}; s.best = {};
      if (live().length > 1) live().forEach(u => { s.best[u] = pkBest(s.hands[u].concat(s.cards)); val[u] = s.best[u].v; });
      r = pkSplit(P, s.put, out, live().length > 1 ? val : null); r.showdown = live().length > 1;
    } else if (s.why === "quiet" || s.why === "left"){
      s.quiet.forEach(u => out.add(u));
      const rest = P.filter(u => !out.has(u));
      let val = null;
      if (s.cards.length === 5 && rest.length > 1 && rest.every(u => s.sec[u])){
        const hs = {}; if (rest.every(u => (hs[u] = ck.hole(s, u)))){ val = {}; s.best = {}; rest.forEach(u => { s.hands[u] = hs[u]; s.best[u] = pkBest(hs[u].concat(s.cards)); val[u] = s.best[u].v; }); }
      }
      r = pkSplit(P, s.put, out, val); r.chop = !val && rest.length > 1;
    } else if ((s.why === "cheat" || s.why === "bad") && s.who){
      // the cheat's chips are shared out equally; everyone else gets theirs back
      const pay = {}, rest = P.filter(u => u !== s.who), lost = s.put[s.who] || 0, each = Math.floor(lost / rest.length); let rem = lost - each * rest.length;
      P.forEach(u => pay[u] = u === s.who ? 0 : s.put[u] + each);
      for (const u of P) if (rem > 0 && u !== s.who){ pay[u]++; rem--; }
      r = {pay, pots:[], forfeit:s.who};
    } else { const pay = {}; P.forEach(u => pay[u] = s.put[u]); r = {pay, pots:[], refund:true}; }
    s.res = r; s.pay = r ? r.pay : null;
    const nt = pkClone(tab);
    if (P.length){ if (s.blinds) nt.btn = s.btn; P.forEach(u => nt.stacks[u] = s.stacks[u] + (s.pay ? s.pay[u] : 0)); }
    nextEv.forEach(e => pkApplyEv(nt, cfg, e));
    nt.slow = Object.assign({}, s.timed);
    nt.t0 = s.endedAt || s.tLast;
    s.next = nt;
  }
  return s;
}

/* ---------- what my phone sends next, by itself (keys, shuffling, shares, showing its key at the end) ----------
   mine: this hand's secrets {x, sd, pub} (made by pkKeygen, kept on the phone). Gives an entry to send, or null. */
function pkMyMove(s, me, mine, ck){
  if (s && s.stage === "wait" && mine && s.dealIn.length >= 2 && s.dealIn.includes(me)) return {a:"k", Y:mine.pub.Y, R:mine.pub.R, z:mine.pub.z};
  if (!s || s.over || !mine || !s.parts.includes(me)) return null;
  const n = s.parts.length, i = s.parts.indexOf(me), z = () => ({a:"z", x:pkScalarHex(mine.x), sd:pkB64(mine.sd)});
  if (s.stage === "keys") return s.keys[me] ? null : {a:"k", Y:mine.pub.Y, R:mine.pub.R, z:mine.pub.z};
  if (s.stage === "shuffle") return s.passes.length !== i ? null : {a:"s", d:pkDeckPack(pkPass(i ? ck.decks[i - 1] : pkDeck0(), mine.sd, ck.YT(s)))};
  if (s.sec[me] || s.stage === "audit") return null;
  if (s.folded[me] || s.stage === "reveal") return z();
  if (s.stage === "deal") return s.deal[me] ? null : {a:"d", v:pkShares(mine.x, ck.deck(s), pkDealPos(i, n))};
  if (s.stage === "board" && !s.board[s.street][me]) return {a:"b", r:s.street, v:pkShares(mine.x, ck.deck(s), pkBoardPos(n, s.street))};
  if ((s.stage === "bet" || s.stage === "board") && ck.mine(s, me, mine.x) === null) return z();     // my own cards don't open: something's wrong
  return null;
}
// what I send for my decision (f fold, x check, c call, r raise to m)
function pkDecide(s, me, a, v, mine){
  if (!s || s.stage !== "bet" || s.toAct !== me) return null;
  const L = pkLegal(s, me);
  if (a === "f") return {a:"f", x:pkScalarHex(mine.x), sd:pkB64(mine.sd)};
  if (a === "x") return L.check ? {a:"x"} : null;
  if (a === "c") return L.call ? {a:"c"} : null;
  if (a === "r"){ v = Math.round(v); if (!L.raise) return null; v = Math.max(L.minTo, Math.min(L.maxTo, v)); return {a:"r", m:v}; }
  return null;
}
// what any phone sends when the table is waiting on someone who's gone (now: the database's clock, as near as this phone knows it)
function pkWatch(s, now, me){
  if (!s || s.over || !s.parts.length) return null;
  if (s.stage === "bet") return s.toAct && s.toAct !== me && now - s.tLast >= pkTurnMs(s) + 1500 ? {a:"to"} : null;
  if (!["keys", "shuffle", "deal", "board", "reveal"].includes(s.stage) || !s.waitFor.length || s.waitFor.includes(me)) return null;
  const lim = pkAllGone(s) ? PK_GONE_MS : s.stage === "keys" ? PK_KEYS_MS : PK_QUIET_MS;
  return now - s.tLast >= lim + 1500 ? {a:"v"} : null;
}
// how long the one we're waiting on has left (ms), for the timer on the table
const pkTimeLeft = (s, now) => s.stage === "bet" ? pkTurnMs(s) - (now - s.tLast) : (s.stage === "keys" ? PK_KEYS_MS : PK_QUIET_MS) - (now - s.tLast);
