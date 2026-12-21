// Tests for js/poker-core.js (poker in Friends › Play), run in Node by tests/unit.js:
//  - the maths: SHA-256 and the secp256k1 curve against Node's own crypto, the key proofs
//  - hand ranking: all 2,598,960 five-card hands (exactly 7,462 different ranks), seven cards against trying every five
//  - the betting: blinds and who acts when, minimum raises, all-ins that don't reopen the betting, side pots, split pots
//  - whole hands between pretend phones with the real maths: every card a phone saw is the real card, no card twice, chips never
//    made or lost, and nobody can see another player's cards from what's in the database
//  - cheating: a stacked deck, a wrong share, a fake key or secret, broken data; the cheat is named and loses what they put in
//  - phones that go quiet, run out of time or leave mid-hand
//  - the shuffles are fair: every card lands everywhere equally often, even when one player always uses the same seed
const {load} = require("./load");
const nc = require("crypto");

async function run(test, ok, eq){
  const A = load(["poker-core"]);
  const N = A.EC_N;
  const rnd = n => Math.floor(Math.random() * n);
  const C = t => "23456789TJQKA".indexOf(t[0]) * 4 + "cdhs".indexOf(t[1]);       // "As" → card number
  const hx = b => Buffer.from(b).toString("hex");

  /* ---------- the maths ---------- */
  test("poker: SHA-256 matches Node's for every length 0-200", () => {
    for (let len = 0; len <= 200; len++){ const b = nc.randomBytes(len); eq(A.pkHex(A.sha256(new Uint8Array(b))), nc.createHash("sha256").update(b).digest("hex"), "length " + len); }
  });
  test("poker: curve maths matches Node's secp256k1 (random keys, both ways of multiplying, packing)", () => {
    const o = new Uint8Array(33);
    for (let i = 0; i < 12; i++){
      const k = A.pkRandScalar(), e = nc.createECDH("secp256k1");
      e.setPrivateKey(Buffer.from(k.toString(16).padStart(64, "0"), "hex"));
      const want = e.getPublicKey(null, "compressed").toString("hex");
      A.ecPut(A.ecAff(A.ecMul(k, A.EC_G)), o, 0); eq(hx(o), want, "variable base");
      A.ecPut(A.ecAff(A.ecMulG(k)), o, 0); eq(hx(o), want, "fixed base");
      const back = A.ecGet(Buffer.from(want, "hex"), 0), p = A.ecAff(A.ecMulG(k)); ok(back[0] === p[0] && back[1] === p[1], "unpacking");
    }
    for (const k of [1n, 2n, 15n, 16n, 17n, 255n, 256n, N - 1n, N - 2n]) ok(A.ecEq(A.ecMul(k, A.EC_G), A.ecMulG(k)), "edge " + k);
    ok(A.ecMul(N, A.EC_G)[2] === 0n, "N·G is nothing");
    const a = A.pkRandScalar(), b = A.pkRandScalar();
    ok(A.ecEq(A.ecMul(a, A.ecMul(b, A.EC_G)), A.ecMulG(a * b % N)), "a·(b·G) = (ab)·G");
    const P = A.ecMulG(7n); ok(A.ecAdd(P, A.ecNeg(P))[2] === 0n, "P − P"); ok(A.ecEq(A.ecAdd(P, P), A.ecMulG(14n)), "P + P");
    const T = A.ecTable(P); ok(A.ecEq(A.ecMulT(a, T), A.ecMul(a, P)), "table for any point");
    let threw = 0; for (const bad of ["02" + "ff".repeat(32), "05" + "00".repeat(32), "00" + "00".repeat(31) + "01"]) try { A.ecGet(Buffer.from(bad, "hex"), 0); } catch(e){ threw++; }
    eq(threw, 3, "points off the curve are refused");
  });
  test("poker: the 52 cards are 52 different points and come back as themselves", () => {
    const pts = A.pkCards(); eq(new Set(pts.map(p => p[0].toString(16))).size, 52);
    for (let c = 0; c < 52; c++) eq(A.pkCardOf(pts[c]), c);
    eq(A.pkCardOf(A.ecAff(A.ecMulG(53n))), -1, "53·G isn't a card");
    eq(A.pkCardTxt(C("Ts")), "10♠"); eq(A.pkCardTxt(C("2c")), "2♣"); eq(A.pkCardName(C("Qh")), "Queen of hearts");
  });
  test("poker: key proofs: a real one passes; another table's, a changed one or a key made to cancel the others' fails", () => {
    const k = A.pkKeygen("t:1:1:a"), e = Object.assign({u:"a"}, k.pub);
    ok(A.pkKeyOk("t:1:1:a", e), "real proof");
    ok(!A.pkKeyOk("t:1:2:a", e), "proof from another hand");
    ok(!A.pkKeyOk("t:1:1:b", e), "proof for another player");
    const z = BigInt("0x" + k.pub.z), e2 = Object.assign({}, e, {z:((z + 1n) % N).toString(16).padStart(64, "0")}); ok(!A.pkKeyOk("t:1:1:a", e2), "changed answer");
    // a rogue key: Y' = (my key) − (the other's), so the joint key would be mine alone; without knowing log Y' no proof can be made
    const other = A.pkKeygen("t:1:1:b"), [Yo] = A.ecUnpack(other.pub.Y, 1), mine = A.ecMulG(5n);
    const rogue = A.ecAff(A.ecAdd(mine, A.ecNeg(A.ecJ(Yo)))), fake = Object.assign({}, k.pub, {Y:A.ecPack([rogue])});
    ok(!A.pkKeyOk("t:1:1:a", fake), "rogue key with someone else's proof");
    ok(A.pkSecretOk(A.pkScalarHex(k.x), A.ecUnpack(k.pub.Y, 1)[0]), "the secret fits the key");
    ok(!A.pkSecretOk(A.pkScalarHex(k.x + 1n), A.ecUnpack(k.pub.Y, 1)[0]), "a wrong secret doesn't");
  });
  test("poker: a seed always makes the same shuffle (so every phone, on any version, checks it the same way)", () => {
    const seed = new Uint8Array(32).map((_, i) => i);
    eq(A.pkPerm(seed, 52).slice(0, 12).join(","), A.pkPerm(seed, 52).slice(0, 12).join(","));
    eq(A.pkPerm(seed, 52).slice(0, 12).join(","), PK_PERM_KAT, "known answer (changing this breaks games between old and new phones)");
    eq(A.pkScalarHex(A.pkHs("pk-rand", seed, 0)).slice(0, 16), PK_HS_KAT, "known answer for the re-locking numbers");
    const p = A.pkPerm(seed, 52); eq([...p].sort((a, b) => a - b).join(), Array.from({length:52}, (_, i) => i).join(), "a permutation");
  });

  /* ---------- hand ranking ---------- */
  test("poker: all 2,598,960 five-card hands: the right count of each kind and exactly 7,462 different ranks", () => {
    const cats = new Array(9).fill(0), vals = new Set(), c = [0, 0, 0, 0, 0];
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let d = b + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) for (let f = e + 1; f < 52; f++){
      c[0] = a; c[1] = b; c[2] = d; c[3] = e; c[4] = f; const v = A.pkVal(c); cats[Math.floor(v / 371293)]++; vals.add(v);
    }
    eq(cats, [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]); eq(vals.size, 7462);
  });
  test("poker: seven cards rank as the best five of them (5,000 random hands)", () => {
    for (let i = 0; i < 5000; i++){
      const cs = []; while (cs.length < 7){ const c = rnd(52); if (!cs.includes(c)) cs.push(c); }
      let best = -1; for (let m = 0; m < 128; m++){ let k = 0; for (let j = 0; j < 7; j++) if (m >> j & 1) k++; if (k === 5) best = Math.max(best, A.pkVal(cs.filter((_, j) => m >> j & 1))); }
      const v = A.pkVal(cs); eq(v, best, cs.join()); eq(A.pkVal(A.pkBest(cs).five), v, "the five shown");
    }
  });
  test("poker: hands compare the way they should, with names", () => {
    const v = s => A.pkVal(s.split(" ").map(C)), n = s => A.pkBest(s.split(" ").map(C)).name;
    ok(v("Ah 2d 3c 4s 5h") < v("2h 3d 4c 5s 6h"), "the wheel is the lowest straight");
    ok(v("Ah Kh Qh Jh Th") > v("9s Ks Qs Js Ts"), "royal flush tops a king-high straight flush");
    ok(v("2h 2d 2c 3s 3h") > v("Ah Kh Qh Jh 9h"), "full house beats flush");
    ok(v("Ah Kh Qh Jh 9h") > v("Ts Jd Qc Ks Ah"), "flush beats straight");
    ok(v("Ks Kd 9c 9s 2h") > v("Ks Kd 8c 8s Ah"), "two pair: the second pair counts before the kicker");
    eq(v("As Ad 7c 7d Kh"), v("Ac Ah 7s 7h Kd"), "same ranks, different suits: a tie");
    ok(v("As Ad 7c 7d Kh") > v("As Ad 7c 7d Qh"), "the kicker counts");
    ok(v("Qs Qd Qc Ah Ad 2c Kd") > v("Qs Qd Qc 2s 2d Ah Kh"), "full house: the better pair counts");
    eq(n("Ah Kh Qh Jh Th 2c 3d"), "Royal flush"); eq(n("5h 4h 3h 2h Ah Kc Kd"), "Straight flush, five high");
    eq(n("9s 9d 9c 9h 2s 3d Ks"), "Four of a kind, nines"); eq(n("Js Jd Jc 4h 4s 2d 3c"), "Full house, jacks full of fours");
    eq(n("Kd Qd 7d 4d 2d Ac Ah"), "Flush, king high"); eq(n("6c 7d 8h 9s Td 2c 2h"), "Straight, ten high");
    eq(n("7c 7d 7h Ks 2d 4c 9h"), "Three of a kind, sevens"); eq(n("Ac Ad 3h 3s Kd Kc 2h"), "Two pair, aces and kings");
    eq(n("Tc Td 3h 4s 8d Kc 2h"), "Pair of tens"); eq(n("Ac Jd 3h 4s 8d 9c 2h"), "High card, ace");
  });

  /* ---------- the betting, with a stand-in for the maths (cards dealt from a list) ---------- */
  const fakeCk = deal => {
    const ck = {decks:[], res:null};
    ck.key = () => [1n, 2n]; ck.secret = () => true; ck.pass = (id, e, i) => (ck.decks[i] = []);
    ck.pts = (id, e, cnt) => e.v === "bad" ? null : new Array(cnt).fill([1n, 1n]);
    ck.board = (s, r) => A.pkBoardPos(s.parts.length, r).map(p => deal[p]);
    ck.hole = (s, u) => s.sec[u] ? A.pkHolePos(s.parts.indexOf(u), s.parts.length).map(p => deal[p]) : undefined;
    ck.audit = () => ({ok:true, truth:p => deal[p]});
    return ck;
  };
  // deal cards: holes in dealing order, then the board
  const dealOf = (holes, board) => { const n = holes.length, d = []; holes.forEach((h, i) => { d[i] = C(h[0]); d[n + i] = C(h[1]); }); board.forEach((b, k) => d[2 * n + k] = C(b)); return d; };
  const cfgOf = (seats, o = {}) => Object.assign({host:seats[0], buy:200, rb:false, seats, b0:0, t:1000, pv:1}, o);
  // play a hand from a script of [who, action, amount] for the betting; the rest is done by every phone at once
  function scripted(tab, cfg, deal, script, o = {}){
    const ck = fakeCk(deal), log = []; let t = (tab.t0 || 1000) + 100, seq = 0, i = 0;
    const post = (u, e) => { log.push([String(seq++).padStart(5, "0"), Object.assign({u, t}, e)]); t += 10; };
    (o.pre || []).forEach(([u, a]) => post(u, {a}));
    let s = A.pkReplay(tab, cfg, log, ck);
    for (let g = 0; g < 400 && !s.over; g++){
      const step = script[i];
      if (step && step[0] === "@" && s.stage === (step[2] || "bet")){ i++; step[1](s, post, d => t += d); }      // something odd happens here (by default when betting)
      else if (s.stage === "wait"){ if (!s.dealIn.length) break; post(s.dealIn[0], {a:"k"}); }
      else if (s.stage === "keys") post(s.waitFor[0], {a:"k"});
      else if (s.stage === "shuffle") post(s.waitFor[0], {a:"s", d:"x"});
      else if (s.stage === "deal") post(s.waitFor[0], {a:"d", v:"x"});
      else if (s.stage === "board") post(s.waitFor[0], {a:"b", r:s.street, v:"x"});
      else if (s.stage === "reveal") post(s.waitFor[0], {a:"z", x:"1", sd:"1"});
      else if (s.stage === "bet"){
        if (!step) throw new Error(`the script ran out with ${s.toAct} to act on street ${s.street}`);
        i++; if (step[0] !== s.toAct) throw new Error(`${s.toAct} should act, not ${step[0]} (${step[1]})`);
        post(step[0], {a:step[1], m:step[2]});
      }
      s = A.pkReplay(tab, cfg, log, ck);
    }
    s.log2 = log; s.post = post;
    return s;
  }
  const net = (s, u) => s.next.stacks[u] - s.tab.stacks[u];
  const sumStacks = t => Object.values(t.stacks).reduce((a, b) => a + b, 0);

  test("poker: heads-up: the button posts the small blind and acts first before the flop, last after it", () => {
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg);
    const d = dealOf([["Kc", "Kd"], ["2c", "7d"]], ["3h", "8s", "Jd", "4c", "9h"]);           // dealing order: b (big blind), a (button)
    const s = scripted(tab, cfg, d, [["a", "c"], ["b", "x"], ["b", "r", 4], ["a", "c"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "r", 10], ["b", "f"]]);
    eq(s.btn, "a"); eq(s.sbU, "a"); eq(s.bbU, "b"); eq(s.stage, "done");
    eq(net(s, "a"), 6); eq(net(s, "b"), -6); eq(s.next.btn, "a");
    eq(s.log.filter(x => x.a === "bet").map(x => x.u + x.v).join(), "b4,a10");
    eq(A.pkButton(s.next, ["a", "b"]), "b", "the button moves");
  });
  test("poker: three players: first after the big blind starts, the big blind may raise when everyone just calls", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);                // a button, b small blind, c big blind
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"]], ["4h", "8s", "Jd", "5c", "9h"]);   // order b, c, a
    const s = scripted(tab, cfg, d, [["a", "c"], ["b", "c"], ["c", "r", 8], ["a", "f"], ["b", "c"],
      ["b", "x"], ["c", "x"], ["b", "x"], ["c", "x"], ["b", "x"], ["c", "x"]]);
    eq(s.stage, "done"); ok(s.res.showdown); eq(s.res.pay.c, 18, "kings win 8 + 8 + 2");
    eq(net(s, "c"), 10); eq(net(s, "b"), -8); eq(net(s, "a"), -2);
  });
  test("poker: minimum raises: at least the last raise; less is only allowed all in, and then it doesn't reopen the betting", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg); tab.stacks.b = 13;      // b, the small blind, is short
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"]], ["4h", "8s", "Jd", "5c", "9h"]);
    let L1, L2, L3;
    const s = scripted(tab, cfg, d, [["@", s => { L1 = A.pkLegal(s, "a"); }], ["a", "r", 10],
      ["@", s => { L2 = A.pkLegal(s, "b"); }], ["b", "r", 13], ["c", "c"], ["@", s => { L3 = A.pkLegal(s, "a"); }], ["a", "c"],
      ["c", "x"], ["a", "x"], ["c", "x"], ["a", "x"], ["c", "x"], ["a", "x"]]);
    eq(L1.minTo, 4, "a raise to at least double the big blind"); eq(L2.minTo, 13, "b can only go all in for 13 (short of 18)"); ok(L2.raise);
    ok(!L3.raise, "a faces only 3 more (less than a full raise of 8) so can just call or fold"); eq(L3.call, 3);
    eq(s.stage, "done"); eq(sumStacks(s.next), 413);
  });
  test("poker: two short all-ins that add up to a full raise do reopen the betting", () => {
    const cfg = cfgOf(["a", "b", "c", "d"]), tab = A.pkTab0(cfg); tab.stacks.a = 15; tab.stacks.b = 20;   // order b c d a
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"], ["Jc", "Js"]], ["4h", "8s", "Jd", "5c", "9h"]);
    let L;
    const s = scripted(tab, cfg, d, [["d", "r", 10], ["a", "r", 15], ["b", "r", 20], ["c", "c"], ["@", s => { L = A.pkLegal(s, "d"); }], ["d", "c"],
      ["c", "x"], ["d", "x"], ["c", "x"], ["d", "x"], ["c", "x"], ["d", "x"]]);
    ok(L.raise, "d faces 10 more after raising 8, so may raise again"); eq(L.minTo, 28);
    eq(s.stage, "done");
  });
  test("poker: side pots: three all-ins for different amounts, paid out pot by pot", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg); tab.stacks = {a:50, b:100, c:150};   // order b c a
    const d = dealOf([["Qs", "Qd"], ["3s", "4d"], ["As", "Ad"]], ["2c", "7d", "9h", "Js", "Kc"]);
    const s = scripted(tab, cfg, d, [["a", "r", 50], ["b", "r", 100], ["c", "c"]]);
    eq(s.stage, "done"); eq(s.cards.length, 5, "the board was dealt out all in");
    eq(s.res.pots.map(p => p.amt + ":" + p.elig.join("") + ">" + p.win.join("")).join(" "), "150:bca>a 100:bc>b");
    eq(s.next.stacks, {a:150, b:100, c:50});
  });
  test("poker: a gift from your own stack: given when the hand ends, from what's left; between hands at once; nothing odd allowed", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);                // a button, b small blind, c big blind; order b c a
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"]], ["4h", "8s", "Jd", "5c", "9h"]);
    // a gives c 50 halfway through the hand, then folds: it comes off a's stack when the hand ends
    const s = scripted(tab, cfg, d, [["@", (s, post) => post("a", {a:"g", v:"c", m:50})], ["a", "f"], ["b", "c"], ["c", "x"],
      ["b", "x"], ["c", "x"], ["b", "x"], ["c", "x"], ["b", "x"], ["c", "x"]]);
    eq(s.stage, "done"); eq(s.gifts.map(g => g.u + ">" + g.to + g.v).join(), "a>c50");
    eq(s.stacks.a, 200, "nothing moves during the hand");
    eq(s.next.stacks, {a:150, b:198, c:252}, "c won the 4 and got the 50"); eq(sumStacks(s.next), 600);
    // between hands (before the first key) it moves straight away; at most what you have; never to yourself or someone not seated
    const t = s.next.t0 + 10, ck = fakeCk(d);
    const s2 = A.pkReplay(s.next, cfg, [["00000", {u:"b", a:"g", v:"a", m:30, t}], ["00001", {u:"a", a:"g", v:"a", m:10, t}],
      ["00002", {u:"a", a:"g", v:"zz", m:10, t}], ["00003", {u:"c", a:"g", v:"b", m:-5, t}], ["00004", {u:"c", a:"g", v:"b", m:9999, t}]], ck);
    eq(s2.tab.stacks, {a:180, b:420, c:0}, "b gave 30; c gave all 252, no more"); eq(sumStacks(s2.tab), 600);
    // after the hand is over, a gift in its log changes nothing (every phone agrees on what the next hand starts with)
    const late = s.log2.concat([["99999", {u:"b", a:"g", v:"a", m:20, t:s.tLast + 5e3}]]), s3 = A.pkReplay(tab, cfg, late, fakeCk(d));
    eq(s3.next.stacks, s.next.stacks);
  });
  test("poker: an uncalled bet comes back, and a fold wins without showing", () => {
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg);
    const d = dealOf([["2c", "7d"], ["Kc", "Kd"]], ["3h", "8s", "Jd", "4c", "9h"]);
    const s = scripted(tab, cfg, d, [["a", "c"], ["b", "x"], ["b", "r", 50], ["a", "f"]]);
    eq(s.stage, "done"); ok(!s.res.showdown); eq(s.next.stacks, {a:198, b:202}); eq(s.cards.length, 3, "only the flop was seen");
  });
  test("poker: split pots, with the odd chip to the first winner after the button", () => {
    let r = A.pkSplit(["x", "y", "z"], {x:5, y:5, z:5}, new Set(), {x:10, y:10, z:5}); eq(r.pay, {x:8, y:7, z:0});
    r = A.pkSplit(["x", "y", "z"], {x:4, y:4, z:4}, new Set(), {x:1, y:1, z:1}); eq(r.pay, {x:4, y:4, z:4});
    r = A.pkSplit(["y", "x"], {x:3, y:4}, new Set(["y"]), null); eq(r.pay, {y:0, x:7}, "a folder's chips");
    // the board plays for both: they split
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg);
    const d = dealOf([["2c", "3d"], ["2h", "3s"]], ["Th", "Js", "Qd", "Kc", "Ah"]);
    const s = scripted(tab, cfg, d, [["a", "c"], ["b", "x"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "x"]]);
    eq(s.next.stacks, {a:200, b:200}); eq(s.res.pots[0].win.length, 2);
  });
  test("poker: a big blind with less than the blind is all in, and others still owe the full blind", () => {
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg); tab.stacks.b = 1;
    const d = dealOf([["Kc", "Kd"], ["2c", "7d"]], ["3h", "8s", "Jd", "4c", "9h"]);      // b has the kings
    let L; const s = scripted(tab, cfg, d, [["@", s => { L = A.pkLegal(s, "a"); }], ["a", "c"]]);
    eq(L.call, 1, "a owes 1 more to make 2"); ok(!L.raise, "nobody left to raise against");
    eq(s.next.stacks, {a:199, b:2}, "b wins only what b could match");
  });
  test("poker: moves out of turn, raises below the minimum and checks when facing a bet are ignored", () => {
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg);
    const d = dealOf([["Kc", "Kd"], ["2c", "7d"]], ["3h", "8s", "Jd", "4c", "9h"]);
    const s = scripted(tab, cfg, d, [["@", (s, post) => { post("b", {a:"x"}); post("a", {a:"x"}); post("a", {a:"r", m:3}); post("a", {a:"r", m:9999}); }],
      ["a", "c"], ["b", "x"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "x"]]);
    eq(s.log.filter(x => x.st === 0).map(x => x.u + x.a).join(), "asb,bbb,ac,bx");
    eq(s.stage, "done");
  });
  test("poker: running out of time: checked if possible, else folded; a phone that has gone as well is away after the hand", () => {
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg);
    const d = dealOf([["Kc", "Kd"], ["2c", "7d"]], ["3h", "8s", "Jd", "4c", "9h"]);
    // too early: ignored; after a minute: a (facing the big blind) is folded
    const s = scripted(tab, cfg, d, [["@", (s, post, wait) => { wait(10e3); post("b", {a:"to"}); }], ["@", (s, post, wait) => { wait(6e3); post("b", {a:"to"}); }],
      ["@", (s, post, wait) => { eq(s.waitFor.join(), "b,a"); post("b", {a:"z", x:"1", sd:"1"}); }, "reveal"],
      ["@", (s, post, wait) => { eq(s.waitFor.join(), "a"); wait(5e3); post("b", {a:"v"}); }, "reveal"],
      ["@", (s, post, wait) => { ok(!s.over, "too soon to call it off"); wait(11e3); post("b", {a:"v"}); }, "reveal"]]);
    eq(s.log.map(x => x.u + x.a).join(), "asb,bbb,ato,af"); eq(s.why, "quiet");
    eq(s.next.stacks, {a:199, b:201}); ok(s.next.out.a, "a's phone went quiet too: away"); eq(A.pkIn(s.next, cfg).join(), "b");
  });
  test("poker: someone who ran out of time once has 15 seconds on their later turns that hand (a hand with someone away doesn't drag)", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);                // a button, b small blind, c big blind
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"]], ["4h", "8s", "Jd", "5c", "9h"]);
    const left = [];
    const s = scripted(tab, cfg, d, [["a", "c"], ["b", "c"], ["c", "x"],
      ["@", (s, post, wait) => { eq(s.toAct, "b"); left.push(A.pkTimeLeft(s, s.tLast)); wait(61e3); post("c", {a:"to"}); }],
      ["c", "x"], ["a", "x"],
      ["@", (s, post, wait) => { eq(s.toAct, "b"); left.push(A.pkTimeLeft(s, s.tLast)); eq(A.pkWatch(s, s.tLast + 10e3, "c"), null, "not yet"); wait(10e3); post("c", {a:"to"}); }],
      ["@", (s, post, wait) => { eq(s.toAct, "b", "10 seconds is too soon"); ok(A.pkWatch(s, s.tLast + 17e3, "c"), "after 15 seconds"); wait(7e3); post("a", {a:"to"}); }],
      ["c", "x"], ["a", "x"],
      ["@", (s, post, wait) => { eq(s.toAct, "b"); wait(16e3); post("a", {a:"to"}); }],
      ["c", "x"], ["a", "x"]]);
    eq(left.join(), [A.PK_TURN_MS, 15000].join(), "a turn is 15 s (Dylan, 19 Dec 2026), and 15 s again once timed out");
    eq(s.stage, "done"); ok(s.res.showdown, "b was checked each time, so still in at the end");
    eq(s.log.filter(x => x.a === "to").map(x => x.u + x.st).join(), "b1,b2,b3");
    ok(!s.next.out.b, "and is dealt in again next hand: there's no sitting out (Dylan, 20 Dec 2026)"); ok(s.next.slow.b, "but marked slow");
    eq(A.pkIn(s.next, cfg).join(), "a,b,c");
    // the next hand: if b's phone has really gone, the others wait only 15 seconds for its key (not 45), then it's away
    const t0 = s.next.t0 + 100, log = [["00000", {u:"a", a:"k", t:t0}], ["00001", {u:"c", a:"k", t:t0 + 10}]], ck = fakeCk(d);
    let s2 = A.pkReplay(s.next, cfg, log, ck);
    eq(s2.stage, "keys"); eq(s2.waitFor.join(), "b");
    eq(A.pkWatch(s2, t0 + 10 + 15e3, "a"), null, "not yet"); ok(A.pkWatch(s2, t0 + 10 + 17e3, "a"), "after 15 seconds");
    log.push(["00002", {u:"a", a:"v", t:t0 + 10 + 16e3}]);
    s2 = A.pkReplay(s.next, cfg, log, ck);
    eq(s2.why, "quiet"); ok(s2.next.out.b, "away until the phone is back"); ok(!s2.next.slow.b);
    // a phone that's back just sends "in" (pkAuto does it by itself)
    const s3 = A.pkReplay(s2.next, cfg, [["00000", {u:"b", a:"in", t:s2.next.t0 + 50}]], fakeCk(d));
    eq(A.pkIn(s3.tab, cfg).join(), "a,b,c", "back in");
    // and a slow player whose phone is still there plays the next hand as normal (its key comes straight away)
    const s4 = scripted(s.next, cfg, d, [["b", "c"], ["c", "c"], ["a", "x"], ["c", "x"], ["a", "x"], ["b", "x"], ["c", "x"], ["a", "x"], ["b", "x"], ["c", "x"], ["a", "x"], ["b", "x"]]);     // b button, c and a the blinds
    eq(s4.stage, "done"); eq(s4.parts.length, 3); ok(!s4.next.slow.b, "slow only lasts while they keep running out of time");
  });
  test("poker: a phone that goes quiet mid-hand loses what it put in; the rest share it equally if the cards can't be seen", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);         // order b c a
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"]], ["4h", "8s", "Jd", "5c", "9h"]);
    const s = scripted(tab, cfg, d, [["a", "r", 10], ["b", "c"], ["c", "c"],
      ["@", (s, post) => { post("a", {a:"b", r:1, v:"x"}); post("b", {a:"b", r:1, v:"x"}); }, "board"],
      ["@", (s, post, wait) => { eq(s.waitFor.join(), "c"); wait(60e3); post("a", {a:"v"}); }, "board"],
      ["@", (s, post, wait) => { ok(!s.over, "not yet"); post("c", {a:"v"}); wait(31e3); post("c", {a:"v"}); }, "board"],
      ["@", (s, post) => { ok(!s.over, "the quiet one can't call it off"); post("a", {a:"v"}); }, "board"]]);
    eq(s.why, "quiet"); eq(s.quiet.join(), "c"); ok(s.res.chop);
    eq(s.next.stacks, {a:205, b:205, c:190}); ok(s.next.out.c);
  });
  test("poker: holding back your key at the end to dodge a loss doesn't work: you lose, and the cards decide the rest", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);         // order b c a
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Ad"]], ["4h", "8s", "Jd", "5c", "9h"]);
    const s = scripted(tab, cfg, d, [["a", "r", 10], ["b", "c"], ["c", "c"], ["b", "x"], ["c", "x"], ["a", "x"], ["b", "x"], ["c", "x"], ["a", "x"], ["b", "x"], ["c", "x"], ["a", "x"],
      ["@", (s, post, wait) => { post("b", {a:"z", x:"1", sd:"1"}); post("c", {a:"z", x:"1", sd:"1"}); wait(91e3); post("b", {a:"v"}); }, "reveal"]]);
    eq(s.why, "quiet"); eq(s.quiet.join(), "a"); ok(!s.res.chop, "the cards were all known");
    eq(s.next.stacks, {a:190, b:190, c:220}, "a forfeits; c's kings beat b");
  });
  test("poker: leaving mid-hand folds you at once (even out of turn); leaving while it's being dealt calls the hand off", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"], ["Ah", "Qh"]], ["4h", "8s", "Jd", "5c", "9h"]);
    const s = scripted(tab, cfg, d, [["a", "c"], ["@", (s, post) => post("c", {a:"q", x:"1", sd:"1"})], ["b", "c"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "x"], ["b", "x"], ["a", "x"]]);
    eq(s.stage, "done"); ok(s.folded.c); ok(s.next.out.c); eq(s.next.stacks.c, 198, "c loses the big blind");
    const s2 = scripted(tab, cfg, d, [["@", (s, post) => post("b", {a:"q"}), "shuffle"]]);
    eq(s2.why, "left"); eq(s2.next.stacks, tab.stacks, "nothing moved"); ok(s2.next.out.b); eq(s2.next.btn, null, "the button didn't move");
  });
  test("poker: away (left the table) and back in, joining, the host ending the game, rebuys", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
    const d = dealOf([["2c", "3d"], ["Kc", "Kd"]], ["4h", "8s", "Jd", "5c", "9h"]);
    let s = scripted(tab, cfg, d, [["b", "f"]], {pre:[["a", "out"]]});
    eq(s.parts.join(), "c,b", "a is away: b is the button"); eq(s.next.stacks, {a:200, b:199, c:201});
    s = scripted(s.next, cfg, d, [["b", "f"], ["c", "f"], ["z", "f"]], {pre:[["a", "in"], ["z", "in"], ["b", "end"]]});
    eq(s.parts.length, 4, "a back in, z took a seat"); ok(!s.next.end, "only the host ends the game");
    s = scripted(tab, cfg, d, [], {pre:[["a", "end"]]}); eq(s.stage, "over"); ok(A.pkGameOver(s.next, cfg));
    // rebuys
    const cfgR = cfgOf(["a", "b"], {rb:true}), t2 = A.pkTab0(cfgR); t2.stacks = {a:0, b:400};
    s = scripted(t2, cfgR, dealOf([["Kc", "Kd"], ["2c", "7d"]], ["3h", "8s", "Jd", "4c", "9h"]), [["a", "f"]]);
    eq(s.next.buys.a, 2, "a bought back in"); eq(s.next.stacks.a, 199);
    ok(A.pkGameOver({seats:["a", "b"], stacks:{a:0, b:400}}, cfgOf(["a", "b"])), "no rebuys: one player left with chips is the end");
  });

  /* ---------- whole hands with the real maths ---------- */
  // every phone at the table, each with its own secrets and its own checker; hook(u, s, move, phone) can change what a phone sends
  function realHand(tab, cfg, h, o = {}){
    const ctx = "pk:1:" + h, phones = {}, log = [], seen = {};
    tab.seats.forEach(u => phones[u] = {mine:A.pkKeygen(ctx + ":" + u), ck:A.pkChecker(ctx)});
    let seq = 0, now = (tab.t0 || 1000) + 500, s;
    const post = (u, e) => { log.push([String(seq++).padStart(6, "0"), Object.assign({}, e, {u, t:now})]); now += 50; };
    const decide = o.decide || ((s, u, L) => L.check ? ["x"] : ["c"]);
    for (let step = 0; step < 3000; step++){
      let moved = false;
      for (const u of tab.seats){
        const ph = phones[u]; s = A.pkReplay(tab, cfg, log, ph.ck);
        if (s.over) break;
        if (o.gone && o.gone(u, s)) continue;
        if (["bet", "board", "reveal"].includes(s.stage) && s.parts.includes(u) && !seen[u]){ const c = ph.ck.mine(s, u, ph.mine.x); if (c) seen[u] = c; }
        let m = A.pkMyMove(s, u, ph.mine, ph.ck);
        if (!m && s.stage === "bet" && s.toAct === u){ const [a, v] = decide(s, u, A.pkLegal(s, u)); m = A.pkDecide(s, u, a, v, ph.mine); }
        if (m && o.hook) m = o.hook(u, s, m, ph, phones);
        if (m){ post(u, m); moved = true; break; }
      }
      if (s.over) break;
      if (!moved){
        now += 1000;
        for (const u of tab.seats){ const st = A.pkReplay(tab, cfg, log, phones[u].ck); if (o.gone && o.gone(u, st)) continue; const w = A.pkWatch(st, now, u); if (w){ post(u, w); moved = true; break; } }
        if (!moved && now > (tab.t0 || 1000) + 30 * 60e3) break;
      }
    }
    return {s, log, phones, seen};
  }
  test("poker: real dealing, 2, 3 and 5 players: each phone saw its real cards, nothing twice, chips kept, the shuffle is all the phones' together", () => {
    for (const n of [2, 3, 5]){
      const seats = "abcde".slice(0, n).split(""), cfg = cfgOf(seats, {rb:true});
      let tab = A.pkTab0(cfg);
      for (let h = 1; h <= 2; h++){
        const {s, phones, seen} = realHand(tab, cfg, h, {decide:(s, u, L) => Math.random() < 0.2 && L.raise ? ["r", L.minTo] : L.check ? ["x"] : ["c"]});
        eq(s.stage, "done", n + " players hand " + h + ": " + s.why);
        for (const u of Object.keys(s.hands)) eq(seen[u], s.hands[u], "what " + u + " saw");
        const all = Object.values(s.hands).flat().concat(s.cards); eq(new Set(all).size, all.length, "no card twice");
        eq(sumStacks(s.next), sumStacks(tab) + (Object.values(s.next.buys).reduce((a, b) => a + b, 0) - Object.values(tab.buys).reduce((a, b) => a + b, 0)) * cfg.buy, "chips kept");
        // the cards are where every phone's shuffles put them, one after another
        const perms = s.parts.map(u => A.pkPerm(phones[u].mine.sd, 52)), at = p => perms.reduceRight((q, perm) => perm[q], p);
        const a = Object.values(phones).map(p => p.ck.res).find(Boolean);
        for (let p = 0; p < 2 * n + 5; p++) eq(a.truth(p), at(p), "place " + p);
        tab = s.next;
      }
    }
  });
  test("poker: nobody can open another player's cards from what's in the database", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
    // play to the river, then every phone stops before showing its key
    const r = realHand(tab, cfg, 1, {gone:(u, s) => !!s && s.stage === "reveal"});
    const ck = A.pkChecker("pk:1:1"), s = A.pkReplay(tab, cfg, r.log, ck);
    eq(s.stage, "reveal");
    for (const u of s.parts) for (const p of A.pkHolePos(s.parts.indexOf(u), 3)) eq(ck.open(s, p), undefined, u + "'s card stays locked");
    eq(s.cards.length, 5, "the board was opened for everyone");
    ok(!r.log.some(([, e]) => e.a === "z" || e.x), "nobody's key was sent");
  });
  test("poker: a stacked deck (a shuffle that slips in an ace) is caught and the cheat loses what they put in", () => {
    // about one deal in fifty the real ace of spades is the cheat's own second card: their phone sees two of them and stops the hand
    // before they've bet anything (right, but then there's nothing to lose), so that deal is played again
    let s = null;
    for (let i = 0; i < 6 && !(s && s.put[s.parts[2]] > 0); i++){
      const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
      ({s} = realHand(tab, cfg, 1, {hook:(u, s, m, ph) => {
        if (m.a === "s" && s.parts.indexOf(u) === 2){
          const deck = A.pkDeckUnpack(m.d), Y = ph.ck.joint(s), r = A.pkRandScalar(), ace = A.pkCards()[C("As")];
          deck[2] = [A.ecAff(A.ecMulG(r)), A.ecAff(A.ecAddA(A.ecMul(r, A.ecJ(Y)), ace[0], ace[1]))];      // their own first card: the ace of spades
          return {a:"s", d:A.pkDeckPack(deck)};
        }
        return m;
      }, decide:(s, u, L) => u === "a" && L.raise ? ["r", Math.min(L.maxTo, 40)] : L.check ? ["x"] : ["c"]}));
      eq(s.stage, "void"); eq(s.why, "cheat"); eq(s.who, s.parts[2]);
    }
    const cheat = s.who; ok(s.put[cheat] > 0, "the cheat had bet something"); eq(s.next.stacks[cheat], s.tab.stacks[cheat] - s.put[cheat], "the cheat loses what they put in");
    eq(sumStacks(s.next), sumStacks(s.tab)); ok(s.next.out[cheat], "and sits out");
  });
  test("poker: a wrong share (to change someone's card) is caught, whether the card comes out wrong or broken", () => {
    for (const shift of [1n, 53n]){
      const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
      const {s} = realHand(tab, cfg, 1, {hook:(u, s, m) => {
        if (m.a === "d" && s.parts.indexOf(u) === 0){       // the first player changes the second's first card
          const pos = A.pkDealPos(0, 3), k = pos.indexOf(1), pts = A.ecUnpack(m.v, pos.length);
          pts[k] = A.ecAff(A.ecAdd(A.ecJ(pts[k]), A.ecMulG(shift)));
          return {a:"d", v:A.ecPack(pts)};
        }
        return m;
      }});
      eq(s.stage, "void", "shift " + shift); ok(s.why === "cheat", s.why); eq(s.who, s.parts[0]);
    }
  });
  test("poker: a wrong board share is caught", () => {
    const cfg = cfgOf(["a", "b"]), tab = A.pkTab0(cfg);
    const {s} = realHand(tab, cfg, 1, {hook:(u, s, m) => {
      if (m.a === "b" && m.r === 2 && u === "a"){ const [p] = A.ecUnpack(m.v, 1); return {a:"b", r:2, v:A.ecPack([A.ecAff(A.ecAdd(A.ecJ(p), A.ecMulG(4n)))])}; }
      return m;
    }});
    eq(s.stage, "void"); eq(s.who, "a");
  });
  test("poker: broken data, a key without a proof, or a secret that isn't theirs: the hand is called off and they're named", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
    let r = realHand(tab, cfg, 1, {hook:(u, s, m) => { if (m.a !== "s" || u !== "c") return m; const b = A.pkUnb64(m.d); b[0] = 5; return {a:"s", d:A.pkB64(b)}; }});
    eq(r.s.why, "bad"); eq(r.s.who, "c");
    r = realHand(tab, cfg, 2, {hook:(u, s, m) => m.a === "k" && u === "b" ? Object.assign({}, m, {z:"00".repeat(32)}) : m});
    eq(r.s.why, "bad"); eq(r.s.who, "b"); eq(r.s.next.stacks, tab.stacks, "nothing had moved");
    r = realHand(tab, cfg, 3, {hook:(u, s, m) => m.a === "z" && u === "a" ? Object.assign({}, m, {x:A.pkScalarHex(A.pkRandScalar())}) : m});
    eq(r.s.why, "bad"); eq(r.s.who, "a");
    r = realHand(tab, cfg, 4, {hook:(u, s, m) => m.a === "d" && u === "b" ? {a:"d", v:"!!"} : m});
    eq(r.s.why, "bad"); eq(r.s.who, "b");
  });
  test("poker: a phone that drops out mid-hand: timed out, then the hand is settled without it", () => {
    const cfg = cfgOf(["a", "b", "c"]), tab = A.pkTab0(cfg);
    let gone = false;
    const {s} = realHand(tab, cfg, 1, {gone:(u, s) => u === "c" && (gone = gone || !!(s && s.stage === "bet" && s.street === 1))});
    ok(s.over, "the hand finished"); eq(s.why, "quiet"); ok(s.quiet.includes("c")); ok(s.timed.c || s.quiet.includes("c"));
    eq(sumStacks(s.next), 600); ok(s.next.out.c);
  });

  /* ---------- the shuffles are fair ---------- */
  test("poker: every card lands in every place equally often (chi-squared), even if one player always uses the same seed", () => {
    const n = 15600, fixed = new Uint8Array(32);       // 300 per place
    const chi = counts => { const e = n / 52; return counts.reduce((a, c) => a + (c - e) * (c - e) / e, 0); };
    const first = new Array(52).fill(0), last = new Array(52).fill(0), both = new Array(52).fill(0), gap = new Array(51).fill(0);
    const pf = A.pkPerm(fixed, 52);
    for (let i = 0; i < n; i++){
      const p = A.pkPerm(new Uint8Array(nc.randomBytes(32)), 52);
      first[p.indexOf(0)]++; last[p.indexOf(51)]++;
      both[p.map(q => pf[q]).indexOf(0)]++;                      // a cheat's fixed shuffle after an honest one
      gap[(p[1] - p[0] + 51) % 52]++;                            // the first two cards have nothing to do with each other
    }
    // 51 degrees of freedom: 110 is far beyond chance (about 1 in 10 million)
    ok(chi(first) < 110, "card 0: " + chi(first).toFixed(1)); ok(chi(last) < 110, "card 51: " + chi(last).toFixed(1)); ok(chi(both) < 110, "with a fixed seed: " + chi(both).toFixed(1));
    const e = n / 51, chiGap = gap.reduce((a, c) => a + (c - e) * (c - e) / e, 0);
    ok(chiGap < 110, "neighbouring cards: " + chiGap.toFixed(1));
  });
}
// known answers (worked out once; they must never change, or phones on different versions would accuse each other of cheating)
const PK_PERM_KAT = "36,37,26,22,32,43,12,48,29,13,5,16", PK_HS_KAT = "57b2cd585e224d3d";
module.exports = {run};
