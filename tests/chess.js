// The chess rules and bots (js/chess-core.js): run by tests/unit.js, or by itself with `node tests/chess.js` (FULL=1 counts deeper)
module.exports = function(A, ok){
  const {chNew, chPerft, chFen, chReplay, chOver, chSan, chParse, chLegal, chUci, chMake, chUndo, chThink, chBotMove, chCheck, chEval, chBook, chAcc, chMark, chWinPct, chLone, CH_BOTS, CH_BOOK, CH_START} = A;
  // perft: every possible game from a position to a set depth, counted; the right numbers are the published ones
  const full = process.env.FULL;
  const P = [["the start", CH_START, [20, 400, 8902, 197281]], ["castling, pins and en passant", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862, 4085603]],
    ["a rook endgame", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812, 43238]], ["promotions", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467, 422333]],
    ["a messy middle game", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486, 62379, 2103487]]];
  for (const [n, fen, want] of P){ const p = chNew(fen), w = full ? want : want.slice(0, 3), got = w.map((_, i) => chPerft(p, i + 1)); ok(String(got) === String(w) && chFen(p) === fen, `chess: every legal move counted right from ${n} (${got.join(", ")})`); }
  // making and taking back leaves nothing changed; the running totals match a fresh count
  { let p = chNew(), good = true; let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 160; i++){ const l = chLegal(p); if (!l.length || p.half > 90) break; for (const m of l){ const f = chFen(p), k = [p.h1, p.h2, p.mg, p.eg, p.ph].join(); chMake(p, m); chUndo(p); if (chFen(p) !== f || [p.h1, p.h2, p.mg, p.eg, p.ph].join() !== k) good = false; } chMake(p, l[Math.floor(rnd() * l.length)]); const q = chNew(chFen(p)); if (q.h1 !== p.h1 || q.h2 !== p.h2 || q.mg !== p.mg || q.eg !== p.eg || q.ph !== p.ph) good = false; }
    ok(good, "chess: taking a move back puts everything back, and the totals match a fresh board"); }
  const over = (fen, mv = "") => chOver(chReplay(mv, fen));
  ok(JSON.stringify(over(CH_START, "f2f3 e7e5 g2g4 d8h4")) === '{"w":"b","why":"mate"}', "chess: fool’s mate is checkmate, black wins");
  ok(over("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").why === "stale" && over("8/8/4k3/8/8/3BK3/8/8 w - - 0 1").why === "bare" && over("8/8/4k3/8/8/3RK3/8/8 w - - 99 80", "d3d1").why === "fifty", "chess: stalemate, not enough pieces and the 50-move rule are draws");
  ok(over("8/8/4kb2/8/8/3BK3/8/8 w - - 0 1") === null && over("8/8/4k1b1/8/8/3BK3/8/8 w - - 0 1").why === "bare", "chess: bishops on different colours can still mate; on the same colour they can’t");
  ok(over(CH_START, "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1") === null && over(CH_START, "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8").why === "three", "chess: the same position three times is a draw");
  const san = (fen, u) => { const p = chNew(fen); return chSan(p, chParse(p, u)); };
  ok(san("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "e1g1") === "O-O" && san("r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1", "e8c8") === "O-O-O" && san("8/P6k/8/8/8/8/8/K7 w - - 0 1", "a7a8q") === "a8=Q" && san("4k3/8/8/8/8/8/8/R3K2R w - - 0 1", "a1d1") === "Rd1"
    && san("4k3/8/8/3N4/8/8/8/3NK3 w - - 0 1", "d1c3") === "N1c3" && san("7k/8/6K1/8/8/8/8/R7 w - - 0 1", "a1a8") === "Ra8#" && san("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "e5d6") === "exd6", "chess: moves are written the way players write them");
  ok(chReplay("e2e4 e7e6 e4e5 d7d5 e5d6").b[A.chSq("d5")] === 0 && chReplay("e2e4 e2e4").bad === "e2e4", "chess: en passant takes the pawn; an illegal move stops the replay");
  ok(chLone(chNew("8/8/4k3/8/8/3RK3/8/8 w - - 0 1"), 8) && !chLone(chNew("8/8/4k3/8/8/3RK3/8/8 w - - 0 1"), 0), "chess: a bare king is spotted (running out of time against one is a draw)");
  // thinking
  const best = (fen, o) => chUci(chThink(chNew(fen), o).m);
  ok(best("6k1/5ppp/8/8/8/8/8/R3K3 w Q - 0 1", {depth:3}) === "a1a8", "chess: the thinker finds mate in one");
  ok(best("r5rk/5p1p/5R2/4B3/8/8/7P/7K w - - 0 1", {depth:6, ms:4000}) === "f6a6", "chess: and mate in three (a quiet rook move first)");
  ok(best("4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1", {depth:4}) === "c3d5", "chess: and takes a free queen");
  { const a = chNew("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1"), b = chNew("rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 1"); ok(chEval(a) === chEval(b), "chess: it judges both colours the same"); }
  ok(CH_BOOK.every(l => !chReplay(l).bad) && chBook(["e2e4", "e7e5"], () => 0) === "g1f3" && chBook(["a2a3"]) === "", "chess: every opening the bots know is legal");
  ok(CH_BOTS.every(b => { const p = chReplay("d2d4 d7d5 c1f4 a7a6 a2a3"), m = chBotMove(p, b.id === "tiger" || b.id === "buffalo" ? "hornbill" : b.id); return chLegal(p).includes(m); }), "chess: the bots only play legal moves");
  ok(chMark(0, true) === "best" && chMark(3) === "good" && chMark(35) === "blunder" && Math.round(chAcc(0)) === 100 && chAcc(40) < 20 && chWinPct(0) === 50 && chWinPct(300) > 74, "chess: looking back marks moves by how much they hurt");
};
// the table (js/chess.js): where a finger lands, the clocks, taking back and writing the game out
module.exports.table = function(A, test, ok, eq){
  const {CH_VIEWS, chAt, chFind, chXY, chSqOf, chInit, chLeft, chPlay, chBack, chPgn, chReplay, chParse, chTime, chSq} = A;
  test("chess: every square on the picture is found again under a finger, both ways round and on the flat board", () => {
    for (const v of Object.values(CH_VIEWS)) for (const flip of [false, true]) for (let q = 0; q < 128; q++) if (!(q & 0x88)){
      const [x, y] = chXY(q, flip), p = chAt(v, x + .5, y + .5), f = chFind(v, p.X, p.Y);
      eq(chSqOf(f.x, f.y, flip), q); ok(p.X > 40 && p.X < 716 && p.s > 60, "on the screen");
    }
    eq(chSqOf(-0.1, 3, false), -1);
  });
  test("chess: clocks start after white's first move, only one runs, and the extra seconds are added", () => {
    const g0 = chInit(["me", "you"], {col:"w", clk:1}); eq([g0.p, g0.c, g0.r], [["me", "you"], [180000, 2000], [180000, 180000]]); eq(chInit(["me", "you"], {col:"b"}).p, ["you", "me"]);
    const mv = (g, u, t) => { const P = chReplay(g.mv); return Object.assign(chPlay(g, P, chParse(P, u), t), {at:t}); };
    eq(chLeft(g0, 9e9), [180000, 180000]);
    const g1 = mv(g0, "e2e4", 1000), g2 = mv(g1, "e7e5", 11000);
    eq(chLeft(g1, 6000), [180000, 175000]); eq(g2.r, [180000, 172000]); eq(chLeft(g2, 21000), [170000, 172000]); eq(chLeft(g2, 9e9)[0], 0);
    eq([chTime(180000), chTime(61000), chTime(9400), chTime(0)], ["3:00", "1:01", "0:09.4", "0:00.0"]);
  });
  test("chess: taking back goes to your own move; a mate ends the game and its record reads as players write it", () => {
    const g = {p:["a", "b"], mv:"e2e4 e7e5 d1h5 b8c6"};
    eq([chBack(g, 0).mv, chBack({p:g.p, mv:"e2e4 e7e5 d1h5"}, 0).mv, chBack({p:g.p, mv:""}, 0), chBack({p:g.p, mv:"e2e4"}, 1)], ["e2e4 e7e5", "e2e4 e7e5", null, null]);
    const h = {p:["a", "b"], mv:"e2e4 e7e5 d1h5 b8c6 f1c4 g8f6", dr:"a"}, P = chReplay(h.mv), e = chPlay(h, P, chParse(P, "h5f7"), 5);
    eq([e.end, e.dr], [{w:"w", why:"mate"}, undefined]);
    ok(/\[White "Dylan"\]/.test(chPgn(e, ["Dylan", "Sam"])) && /1\. e4 e5 2\. Qh5 Nc6 3\. Bc4 Nf6 4\. Qxf7# 1-0$/.test(chPgn(e, ["Dylan", "Sam"])), chPgn(e, ["Dylan", "Sam"]));
    eq(chSq("a1"), 0);
  });
};
if (require.main === module){
  const fs = require("fs"), src = fs.readFileSync(__dirname + "/../js/chess-core.js", "utf8"), names = [...src.matchAll(/^(?:function|const|let) (\w+)/gm)].map(m => m[1]);
  const A = new Function(src + `\nreturn {${[...new Set(names)].join()}, chFrom, chTo}`)(); let bad = 0, n = 0;
  module.exports(A, (c, t) => { n++; if (!c) bad++; console.log(c ? "PASS" : "FAIL", t); }); console.log(`${n - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
}
