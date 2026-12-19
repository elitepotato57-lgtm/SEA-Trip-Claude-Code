/* ============================================================
   Poker (Texas Hold'em, no limit) in Friends › Play: the table on screen, talking to Firebase, play tokens, a beach table.
   The rules and the fair dealing are in js/poker-core.js (tested in tests/poker.js).
   Firebase (rules in firebase/database.rules.json):
     parties/{pid}.s  {p:[uid…], c:{host, cur:"TOK", sb:5, dl: country, buy, rb, seats, b0, t, pv}}   what the host picked (Play again: a new game k)
     poker/{pid}/{k}/h/{n}/{id}  hand n of game k: one entry for each thing a phone did, {u, a, t: the database's clock, …}.
                                 Each phone adds only its own entries and nothing is ever changed, so no phone can rewrite a hand.
     poker/{pid}/{k}/t/{uid}     {n, tab}: the table after the last hand this phone finished, so a phone that was away catches up fast.
   The chips are play tokens (🪙, blinds of 5 and 10; Dylan, 19 Dec 2026): nothing is paid or owed, and Split costs never sees it.
     pkboard/{uid}/{pid_k}       {n: tokens up or down in that game, t}: the running leaderboard (each phone writes its own).
   Hands are followed with the database's event stream; between events only entries newer than the last one seen are asked for (a hand's log is 10-45 KB, mostly the shuffles).
   ============================================================ */
// play tokens, not money (Dylan, 19 Dec 2026): blinds of 5 and 10 tokens; chips are counted in small blinds inside the game
const PK_TOKEN = "🪙", PK_SB = 5;
const PK_BUYS = [50, 100, 200];          // the buy-in, in big blinds: 500, 1,000 or 2,000 tokens
// the dealer: the national animal of the country the host is in
const PK_DEALERS = {
  TH:["🐘", "Chang", "elephant", "the elephant is Thailand’s national animal (chang is Thai for elephant)"],
  LA:["🐘", "Xang", "elephant", "Laos was the Land of a Million Elephants (xang is Lao for elephant)"],
  VN:["🐃", "Trâu", "water buffalo", "the water buffalo is Vietnam’s best-loved animal (trâu in Vietnamese)"],
  KH:["🐂", "Kou", "kouprey", "the kouprey, a wild ox, is Cambodia’s national animal"],
  MY:["🐅", "Harimau", "tiger", "the Malayan tiger is Malaysia’s national animal (harimau is Malay for tiger)"],
  SG:["🦁", "Singa", "lion", "Singapore is the Lion City (singa is Malay for lion)"],
  ID:["🦎", "Komo", "Komodo dragon", "the Komodo dragon is Indonesia’s national animal"]};
const pkDealer = cfg => PK_DEALERS[cfg && cfg.dl] || PK_DEALERS.TH;
// a buy-in typed in tokens: in chips (small blinds), from 10 to 1,000 big blinds; nothing typed yet is 100
const PK_BUY_MIN = 10, PK_BUY_MAX = 1000;
const pkNum = v => parseFloat(String(v == null ? "" : v).replace(/[, ]/g, ""));
function pkBuyChips(v, sb = PK_SB){
  const x = pkNum(v);
  if (!(x > 0)) return PK_BUYS[1] * PK_BB;
  return Math.max(PK_BUY_MIN * PK_BB, Math.min(PK_BUY_MAX * PK_BB, Math.round(x / sb)));
}
function pkBuyNote(v, sb = PK_SB){
  const x = pkNum(v), cfg = {sb}, chips = pkBuyChips(v, sb);
  if (!(x > 0)) return `Type any amount from ${pkAmt(PK_BUY_MIN * PK_BB, cfg)} to ${pkAmt(PK_BUY_MAX * PK_BB, cfg)}.`;
  if (x < PK_BUY_MIN * PK_BB * sb) return `The least is ${pkAmt(chips, cfg)}.`;
  if (x > PK_BUY_MAX * PK_BB * sb) return `The most is ${pkAmt(chips, cfg)}.`;
  return `${pkAmt(chips, cfg)}: that’s ${fmtNum(Math.round(chips / PK_BB * 10) / 10)} big blinds.`;
}
const pkTok = (cfg) => Math.round(cfg && cfg.sb || PK_SB);
const pkAmt = (chips, cfg) => PK_TOKEN + fmtNum(Math.round(chips * pkTok(cfg)));
// on the table itself (seats, bets, the pot, what people said) amounts are short, 🪙995k, 🪙1.25M, so they fit round the table;
// the buttons, your own stack and the results say them in full
function pkShortNum(v){
  const a = Math.abs(v); if (a < 1e4) return fmtNum(v);
  const three = x => { const d = Math.max(0, 3 - String(Math.floor(x)).length); return Math.round((x + 1e-9) * 10 ** d) / 10 ** d; };   // 3 figures
  let n = three(a / 1e3), u = "k";
  if (n >= 1000){ n = three(a / 1e6); u = "M"; }
  return (v < 0 ? "-" : "") + n + u;
}
const pkAmtS = (chips, cfg) => PK_TOKEN + pkShortNum(Math.round(chips * pkTok(cfg)));
const pkSigned = (t, cfg = {sb:1}) => (t > 0 ? "+" : t < 0 ? "−" : "") + PK_TOKEN + fmtNum(Math.abs(Math.round(t * pkTok(cfg))));

GAMES.poker = {n:"Poker", ic:"🃏♠️", min:2, max:PK_SEATS, d:"Texas Hold’em for play tokens, with a running leaderboard",
  rules:["Texas Hold’em. You get two cards only you can see, and five cards are dealt face up in the middle for everyone.",
    "Make the best five cards from your two and the five in the middle. Bet, call, raise or fold before the flop (the first three cards), then after the flop, the turn and the river.",
    "Win the tokens by having the best hand at the end, or by betting so that everyone else folds.",
    "It’s play tokens (blinds of 5 and 10): the host picks how many everyone starts with. The leaderboard keeps everyone’s running total over every game.",
    "You have 15 seconds a turn. Every phone shuffles the deck, so nobody, not even the app, can see or fix anyone else’s cards."],
  init:p => ({p}), result:() => null};
GAME_ORDER.unshift("poker");

/* ---------- following a hand's log: cb(entries, keys just added, live: they came after the first load) ---------- */
function pkListen(path, cb){
  // healthy: the stream has delivered since it last went wrong (until then, ask every second)
  let es = null, healthy = false, timer = null, stop = false, last = "", loaded = false, fullAt = 0, streamAt = 0, asking = false, again = false;
  const data = {};
  const merge = obj => {
    const added = [];
    if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) if (v && typeof v === "object" && !data[k]){ data[k] = v; added.push(k); if (k > last) last = k; }
    const live = loaded; loaded = true;
    if (added.length || !live) cb(data, added, live);
  };
  // only what's newer than the last entry ("-" sorts before every letter a key can have), and the whole log now and then
  const get = async whole => merge(await frDb("GET", path, undefined, !whole && last ? `orderBy=${enc('"$key"')}&startAt=${enc(JSON.stringify(last + "-"))}` : ""));
  const poll = async () => {
    if (stop) return;
    if (asking){ again = true; return; }
    asking = true; clearTimeout(timer);
    const whole = !loaded || Date.now() - fullAt > (healthy ? 120e3 : 45e3);
    try { await get(whole); if (whole) fullAt = Date.now(); } catch(e){}
    asking = false;
    if (stop) return;
    if (!es && Date.now() - streamAt > 20e3) open();
    timer = setTimeout(poll, again ? 0 : healthy ? 6000 : 1000); again = false;
  };
  const open = async () => {
    streamAt = Date.now();
    if (typeof EventSource === "undefined") return;
    try {
      const a = await frAuth(); if (stop) return;
      const src = es = new EventSource(`${frBase()}/${path}.json?auth=${enc(a.tok)}`);
      const drop = () => { src.close(); if (es === src){ es = null; healthy = false; } };
      const on = e => {
        if (es === src) healthy = true;
        let m; try { m = JSON.parse(e.data); } catch(er){ return; }
        if (!m) return;
        const p = String(m.path || "/").replace(/^\/+|\/+$/g, "");
        if (!p) merge(m.data); else if (!p.includes("/")) merge({[p]:m.data});
      };
      src.addEventListener("put", on); src.addEventListener("patch", on);
      src.addEventListener("auth_revoked", () => { drop(); streamAt = 0; });       // the sign-in ran out: open it again
      src.addEventListener("cancel", drop);
      src.onerror = () => { if (es === src) healthy = false; if (src.readyState === 2) drop(); };
    } catch(e){}
  };
  open(); poll();
  const off = () => { stop = true; if (es) es.close(); clearTimeout(timer); };
  // this phone just added something: ask for it straight away unless the stream is bringing things
  off.kick = () => { if (!healthy) poll(); };
  return off;
}

/* ---------- this phone's secrets for a hand: kept on the phone, so a reopened app carries on where it was ---------- */
const pkCtx = n => `${PK.pid}:${PK.k}:${n}`;
const pkLsKey = (what, n) => `pk-${what}:${PK.pid}:${PK.k}${n != null ? ":" + n : ""}`;
function pkSecrets(n, make, u){
  const P = PK;
  if (P.local){ const k = (u || P.me) + ":" + n; if (!P.secs[k] && make) P.secs[k] = pkKeygen(pkCtx(n) + ":" + (u || P.me)); return P.secs[k] || null; }
  const key = pkLsKey("sec", n), v = lsGet(key, null);
  if (v && v.x && v.sd && v.pub) try { return {x:pkScalarOf(v.x), sd:pkUnb64(v.sd), pub:v.pub}; } catch(e){}
  if (!make) return null;
  const k = pkKeygen(pkCtx(n) + ":" + PK.me);
  lsSet(key, {x:pkScalarHex(k.x), sd:pkB64(k.sd), pub:k.pub, at:Date.now()});
  for (let i = n - 2; i > n - 12 && i > 0; i--) try { localStorage.removeItem(pkLsKey("sec", i)); } catch(e){}
  return k;
}
// secrets and notes of games more than three days old
function pkTidy(){
  try {
    const old = Date.now() - 3 * 864e5;
    for (let i = localStorage.length - 1; i >= 0; i--){
      const k = localStorage.key(i);
      if (/^pk-(sec|at):/.test(k)){ const v = lsGet(k, null); if (!v || !(v.at > old)) localStorage.removeItem(k); }
    }
  } catch(e){}
}
const pkSort = entries => Object.entries(entries || {}).filter(([, e]) => e && typeof e === "object").sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
function pkSave(n, tab){
  const P = PK; if (P.local) return;
  const tx = JSON.stringify(tab);
  lsSet(pkLsKey("at"), {n, tab:tx, at:Date.now()});
  frDb("PUT", `poker/${P.pid}/${P.k}/t/${P.me}`, {n, tab:tx}).catch(() => {});
}

/* ---------- the table on this phone ---------- */
let PK = null;
function pkStop(){
  const P = PK; if (!P) return;
  PK = null;
  clearInterval(P.timer);
  [P.live, P.prev].forEach(H => { if (H && H.stop) H.stop(); });
}
function pkBoot(ctx, k, cfg){
  pkStop();
  PK = {pid:ctx.pid, k, cfg:Object.assign({}, cfg, {seats:gmArr(cfg.seats)}), me:ctx.me, ctx, box:null, built:false, actSig:"",
    n:1, tab:null, live:null, prev:null, showUntil:0, sent:{}, pend:{}, clock:{off:0, rt:Infinity, at:0, seen:-Infinity},
    fx:new Map(), ui:{raise:false, v:0, menu:false, added:0}, busy:"", loading:true, msg:"", recorded:false, ticks:0, timer:0, warned:false};
  const P = PK;
  P.timer = setInterval(pkTick, 1000);
  // practice against bots: the whole table is on this phone (no database), the bots are played by this phone
  if (ctx.local){
    Object.assign(P, {local:true, bots:Object.keys(ctx.party.m).filter(u => u !== ctx.me), secs:{}, logs:{}, subs:{}, seq:0, botAt:{}, boardAsked:true});
    P.n = 1; P.tab = pkTab0(P.cfg); P.loading = false; P.live = pkHand(1, P.tab);
    setTimeout(() => { if (PK === P) pkUpdate(); }, 0);
    return;
  }
  pkTidy();
  if (ctx.party.h === ctx.me && k > 1) frDb("DELETE", `poker/${ctx.pid}/${k - 1}`).catch(() => {});
  const go = () => pkCatchUp().catch(() => {
    if (P !== PK) return;
    P.msg = "No signal? The table loads when you’re back online."; pkRender();
    setTimeout(() => { if (P === PK && P.loading) go(); }, 5000);
  });
  go();
}
// where the game has got to: this phone's own note if it has one, else the furthest note the other phones left; then the
// finished hands after it are replayed (and checked) one by one
async function pkCatchUp(){
  const P = PK, base = `poker/${P.pid}/${P.k}`, cfg = P.cfg;
  const parse = v => { try { return v && v.n > 0 && typeof v.tab === "string" ? {n:v.n, tab:JSON.parse(v.tab)} : null; } catch(e){ return null; } };
  let start = parse(lsGet(pkLsKey("at"), null));
  const notes = await frDb("GET", base + "/t").catch(() => null) || {};
  if (P !== PK) return;
  const mine = parse(notes[P.me]);
  if (mine && (!start || mine.n > start.n)) start = mine;
  // if two phones' notes about the same hand differ, the one more phones agree on
  const votes = new Map();
  for (const v of Object.values(notes)){ const p = parse(v); if (!p) continue; const key = p.n + "|" + JSON.stringify(p.tab); const o = votes.get(key) || {p, c:0}; o.c++; votes.set(key, o); }
  const best = [...votes.values()].sort((a, b) => b.p.n - a.p.n || b.c - a.c)[0];
  // more than five hands behind: start where the others are (checking every hand would take a while on a phone)
  if (best && (!start || best.p.n > start.n + 5)) start = best.p;
  let n = start ? start.n : 1, tab = start ? start.tab : pkTab0(cfg);
  for (let guard = 0; guard < 500; guard++){
    const log = await frDb("GET", `${base}/h/${n}`);
    if (P !== PK) return;
    if (!log) break;
    const s = pkReplay(tab, cfg, pkSort(log), pkChecker(pkCtx(n)));
    if (!s.over || !s.next) break;
    tab = s.next; n++;
    P.msg = `Catching up: hand ${n}…`; pkRender();
    await new Promise(r => setTimeout(r, 0));
    if (P !== PK) return;
  }
  P.n = n; P.tab = tab; P.loading = false; P.msg = "";
  pkSave(n, tab);
  P.live = pkHand(n, tab);
  pkUpdate();
}
// one hand: its log, its checker (the audit runs a step at a time so the screen never freezes) and my secrets for it
function pkHand(n, tab){
  const P = PK, ck = pkChecker(pkCtx(n));
  const H = {n, tab, entries:{}, s:null, ck, mine:pkSecrets(n, false), stop:null, loaded:false};
  ck.sync = false;
  ck.onDone = () => { if (PK === P) pkUpdate(); };
  H.s = pkReplay(tab, P.cfg, [], ck);
  // a finished game never changes again, so there's nothing to follow
  if (!pkGameOver(tab, P.cfg)) H.stop = (P.local ? pkLocListen : pkListen)(`poker/${P.pid}/${P.k}/h/${n}`, (data, added, live) => {
    if (PK !== P) return;
    const now = Date.now();
    for (const k of added) pkClock(k, data[k], now, live);
    H.entries = data; H.loaded = true;
    pkUpdate();
  });
  else H.loaded = true;
  return H;
}
// the database's clock, as near as this phone can tell: from its own entries (sent at the middle of the round trip; the
// quickest round trip of the last ten minutes), else from others' arriving entries (a little behind)
function pkClock(k, e, now, live){
  const P = PK, m = P.pend[k];
  if (!e || typeof e.t !== "number") return;
  if (m){ if (m.rt < P.clock.rt || now - P.clock.at > 600e3){ P.clock.rt = m.rt; P.clock.off = e.t - m.mid; P.clock.at = now; } delete P.pend[k]; }
  else if (live) P.clock.seen = Math.max(P.clock.seen, e.t - now);
}
const pkNow = () => Date.now() + (PK.clock.rt < Infinity ? PK.clock.off : isFinite(PK.clock.seen) ? PK.clock.seen : 0);
function pkUpdate(){
  const P = PK; if (!P || P.loading || !P.live) return;
  const H = P.live;
  H.s = pkReplay(H.tab, P.cfg, pkSort(H.entries), H.ck);
  // a move I just tapped shows at once, before the database has it (only on the screen: nothing else goes on it)
  const o = H.opt, s0 = H.s;
  if (o && (s0.log.length !== o.len || s0.street !== o.street || s0.stage !== "bet" || s0.toAct !== P.me || Date.now() - o.at > 20e3)) H.opt = null;
  H.sv = null;
  if (H.opt){ const v = pkReplay(H.tab, P.cfg, pkSort(Object.assign({}, H.entries, {"~mine":H.opt.e})), H.ck); if (!v.over) H.sv = v; }
  if (P.prev) P.prev.s = pkReplay(P.prev.tab, P.cfg, pkSort(P.prev.entries), P.prev.ck);
  if (H.s.over && H.s.next){
    // the hand is over: it stays on screen a few seconds (Show my cards can still come in) while the next one is shuffled
    if (P.prev && P.prev.stop) P.prev.stop();
    const s = H.s, shown = s.stage === "done" || s.stage === "void";
    if (shown) P.prev = H; else { P.prev = null; if (H.stop) H.stop(); }
    P.showUntil = Date.now() + (!shown ? 0 : s.res && s.res.showdown ? 5500 : 3500);
    const n = H.n + 1, next = s.next;
    pkSave(n, next);
    if (!P.local){ if (pkGameOver(next, P.cfg)) pkRecord(next); pkBoardSave(next); }
    // a few seconds to say something to the table (Yikes lad, gg…)
    if (shown && s.parts.includes(P.me)){ P.quickUntil = Date.now() + 12e3; P.quickN = H.n; }
    P.n = n; P.tab = next; P.ui.raise = false; P.pre = null;
    P.live = pkHand(n, next);
    P.live.fxReady = true;
    pkUpdate();
    return;
  }
  pkAuto();
  if (P.local) pkBots();
  pkPre();
  pkRender();
}
// what this phone does by itself: its key, its shuffle, its shares of the cards, showing its key at the end
function pkAuto(){
  const P = PK, H = P.live, s = H.s, me = P.me;
  if (!H.loaded || !s || s.over || pkGameOver(H.tab, P.cfg)) return;
  // the secrets for this hand are made just before it starts (and kept, in case the app is closed mid-hand)
  if (!H.mine && ((s.stage === "wait" && s.dealIn.length >= 2 && s.dealIn.includes(me)) || (s.stage === "keys" && s.parts.includes(me) && !s.keys[me]))) H.mine = pkSecrets(H.n, true);
  // this phone lost its secrets for the hand (or another copy of the app made different ones): it can't play it, so it folds
  if (s.parts.includes(me) && s.keys[me] && !s.quit[me] && (!H.mine || ecPack([s.keys[me]]) !== H.mine.pub.Y)){
    const first = !P.sent[H.n + ":lost"];
    pkSend({a:"q"}, "lost");
    if (first) toast("This phone lost its cards for this hand, so it folded. Sit back in from the ••• menu.");
    return;
  }
  if ((s.stage === "shuffle" || s.stage === "deal") && (P.sent[`${H.n}:auto:${s.stage === "shuffle" ? "s" : "d"}`] || 0) > Date.now()) return;      // sent already: don't work it out again
  let m = null;
  try { m = pkMyMove(s, me, H.mine, H.ck); } catch(e){ console.error(e); }
  if (m) pkSend(m, "auto:" + m.a + (m.r || ""));
}
// add an entry to a hand's log (each kind once: again only if it didn't get through, or never turned up)
async function pkSend(e, key, n, u){
  const P = PK; if (!P) return;
  if (n == null) n = P.n;
  const k = n + ":" + (u ? u + ":" : "") + key, now = Date.now();
  if ((P.sent[k] || 0) > now) return;
  P.sent[k] = now + 60e3;
  if (P.local){ pkLocAdd(n, Object.assign({}, e, {u:u || P.me, t:now})); P.sent[k] = now + (/^watch/.test(key) ? 20e3 : 30e3); return; }
  try {
    const t0 = Date.now(), r = await frDb("POST", `poker/${P.pid}/${P.k}/h/${n}`, Object.assign({}, e, {u:P.me, t:{".sv":"timestamp"}})), t1 = Date.now();
    if (r && r.name){
      P.pend[r.name] = {mid:(t0 + t1) / 2, rt:t1 - t0};
      const H = [P.live, P.prev].find(h => h && h.n === n);
      if (H && H.entries[r.name]) pkClock(r.name, H.entries[r.name], t1, true);      // it came back before the reply did
      else if (H && H.stop && H.stop.kick) H.stop.kick();
    }
    P.sent[k] = Date.now() + (/^watch/.test(key) ? 20e3 : 30e3);
  } catch(err){
    P.sent[k] = Date.now() + 3000;
    if (err.message === "permission" && !P.warned){ P.warned = true; toast("The database said no: the Firebase rules need publishing again (FIREBASE-SETUP.md)"); }
    // a move I tapped didn't get through: the buttons come back
    else if (/^act/.test(key) && PK === P){ P.busy = ""; if (P.live) P.live.opt = null; pkUpdate(); toast("That didn’t go through: check your signal and tap again"); pkRender(); }
  }
}
// every second: the end of showing the last hand, a hand stuck on a phone that's gone, the "waiting for…" line
function pkTick(){
  const P = PK; if (!P) return;
  const box = $("#gmBox");
  if (!box || box.dataset.pid !== P.pid){ pkStop(); if (typeof pkCamStop === "function") pkCamStop(true); return; }      // left the table: the camera goes off too
  P.ticks++;
  pkSecs();
  if (P.prev && Date.now() >= P.showUntil){ if (P.prev.stop) P.prev.stop(); P.prev = null; pkRender(); }
  const H = P.live; if (P.loading || !H || !H.s || !H.loaded) return;
  const s = H.s, w = pkWatch(s, pkNow(), P.me);
  if (w) pkSend(w, `watch:${s.stage}:${s.street}:${s.tLast}`);
  // practice: a bot keeps the time on you, as the others' phones would
  else if (P.local) for (const b of P.bots){ const wb = pkWatch(s, Date.now(), b); if (wb){ pkSend(wb, `watch:${s.stage}:${s.street}:${s.tLast}`, H.n, b); break; } }
  if (P.ticks % 3 === 0) pkRender();
}
/* ---------- practice against bots (Dylan, 19 Dec 2026): the table, the shuffles and the bots all on this phone ---------- */
const PK_BOT_NAMES = ["Gecko", "Monkey", "Hornbill", "Turtle", "Parrot", "Crab", "Gibbon"];
// a hand's log kept in memory; whoever follows it hears about new entries a moment later (like the database would)
function pkLocListen(path, cb){
  const P = PK, n = +path.split("/").pop(), log = P.logs[n] || (P.logs[n] = {}), subs = P.subs[n] || (P.subs[n] = []);
  const sub = {cb, on:true}; subs.push(sub);
  setTimeout(() => { if (sub.on) cb(log, Object.keys(log), false); }, 0);
  const off = () => { sub.on = false; };
  off.kick = () => {};
  return off;
}
function pkLocAdd(n, e){
  const P = PK, log = P.logs[n] || (P.logs[n] = {}), key = "-L" + String(P.seq++).padStart(8, "0");
  log[key] = e;
  setTimeout(() => { if (PK !== P) return; for (const sub of P.subs[n] || []) if (sub.on) sub.cb(log, [key], true); }, 0);
}
// how good a bot's hand is, 0 to 1: before the flop from its two cards, after it from the best five (a hand that's all on the board counts for little)
function pkBotStrength(hole, board){
  if (board.length < 3){
    const [a, b] = hole.map(c => c >> 2).sort((x, y) => y - x), suited = (hole[0] & 3) === (hole[1] & 3);
    return a === b ? 0.5 + a / 24 : Math.min(0.95, (a + b) / 24 + (suited ? 0.05 : 0) + (a - b === 1 ? 0.03 : 0));
  }
  const cat = pkBest(hole.concat(board)).cat;
  if (board.length >= 5 && pkBest(board).cat >= cat) return 0.25;
  return [0.2, 0.5, 0.68, 0.78, 0.83, 0.87, 0.93, 0.97, 1][cat];
}
// what a bot does on its turn: [a, raise to]; bets with good hands, calls when the price is right, bluffs now and then
function pkBotPick(s, u, hole, rnd = Math.random){
  const L = pkLegal(s, u), str = pkBotStrength(hole, s.cards || []), r = rnd();
  const pot = s.pot || Object.values(s.put || {}).reduce((a, b) => a + b, 0);      // everything in the middle, this round's bets too
  if (L.raise && ((str > 0.75 && r < 0.6) || (str > 0.55 && r < 0.18) || r < 0.04)){
    if (str > 0.95 && rnd() < 0.3) return ["r", L.maxTo];
    const to = s.curBet + Math.max(s.minRaise || PK_BB, Math.round(pot * (0.5 + rnd() * 0.5) / PK_BB) * PK_BB);
    return ["r", Math.max(L.minTo, Math.min(L.maxTo, to))];
  }
  if (L.check) return ["x"];
  const odds = L.call / (pot + L.call);
  if (str >= odds + 0.15 || (L.call <= PK_BB && str > 0.3) || rnd() < 0.08) return ["c"];
  return ["f"];
}
// every update: each bot does what its phone would do by itself, and takes its turn after a second or so
function pkBots(){
  const P = PK, H = P.live, s = H.s, n = H.n;
  if (!H.loaded || !s || s.over || pkGameOver(H.tab, P.cfg)) return;
  for (const b of P.bots){
    if (!(s.dealIn.includes(b) || s.parts.includes(b))) continue;
    if ((s.stage === "shuffle" || s.stage === "deal") && (P.sent[`${n}:${b}:auto:${s.stage === "shuffle" ? "s" : "d"}`] || 0) > Date.now()) continue;
    const sec = pkSecrets(n, true, b);
    let m = null;
    try { m = pkMyMove(s, b, sec, H.ck); } catch(e){ console.error(e); }
    if (m){ pkSend(m, "auto:" + m.a + (m.r || ""), n, b); continue; }
    const at = `${n}:${s.street}:${s.log.length}`;
    if (s.stage === "bet" && s.toAct === b && P.botAt[b] !== at){
      P.botAt[b] = at;
      setTimeout(() => {
        const H2 = PK === P && P.live; if (!H2 || H2.n !== n) return;
        const s2 = H2.s; if (!s2 || s2.stage !== "bet" || s2.toAct !== b || `${n}:${s2.street}:${s2.log.length}` !== at) return;
        const hole = H2.ck.mine(s2, b, sec.x); if (!hole) return;
        const [a, v] = pkBotPick(s2, b, hole), e = pkDecide(s2, b, a, v, sec) || pkDecide(s2, b, pkLegal(s2, b).check ? "x" : "f", 0, sec);
        if (e) pkSend(e, `act:${s2.street}:${s2.log.length}`, n, b);
      }, 700 + Math.random() * 900);
    }
  }
}
// Friends › Play › Practise against bots: pick how many, then deal (no friends, no signal and no Firebase needed)
function openPokerBots(){
  const c = lsGet("pk-bots", null) || {bots:3, buy:100};
  const head = `<div class="sheet-head"><div><h2 id="gm-t">🤖 Poker practice</h2><div class="note" id="gm-sub">Against bots, on this phone only</div></div>
      <div class="row gm-headbtns"><button class="icon-btn gm-mmb" type="button" id="gmMeme" aria-label="Send a meme">😂</button><button class="icon-btn gm-help" type="button" id="gmHelp" aria-label="How to play">?</button><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div></div>`;
  gmEnd(); gmCache = {};
  const pid = "local" + Date.now().toString(36);
  openSheet(`${head}<div class="gm" id="gmBox" data-pid="${pid}"></div>`, "gm-t");
  const box = $("#gmBox"), cfg = {sb:PK_SB};
  pkBeach(box);
  $("#gmHelp").onclick = () => gmShowRules("poker", $("#sheetRoot .sheet"));
  // memes work in practice too, on this phone only (nothing is sent)
  let lctx = {pid, me:(typeof frMyId === "function" && frMyId()) || "me", local:true, party:{m:{}}};
  $("#gmMeme").onclick = () => mmPicker(lctx);
  const setup = () => {
    box.innerHTML = `<div class="gm-lobby pk-lobby"><div class="pk-set pk-panel">
      <div class="field"><span>How many bots</span><div class="flags">${[1, 2, 3, 4, 5].map(b => `<button class="chip" type="button" data-pkn="${b}" aria-pressed="${b === c.bots}">${b}</button>`).join("")}</div></div>
      <div class="field"><span>Everyone starts with (blinds ${esc(pkAmt(1, cfg))} and ${esc(pkAmt(2, cfg))})</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${b === c.buy}">${esc(pkAmt(b * PK_BB, cfg))}</button>`).join("")}</div></div>
      <p class="note">The bots bet with good hands, call when the price is right and bluff now and then. Practice games don’t count on the leaderboard.</p></div>
      <button class="btn primary wide pk-wood go" type="button" id="pkDeal">Deal (${c.bots + 1} players)</button></div>`;
    box.querySelectorAll("[data-pkn]").forEach(b => b.onclick = () => { c.bots = +b.dataset.pkn; setup(); });
    box.querySelectorAll("[data-pkb]").forEach(b => b.onclick = () => { c.buy = +b.dataset.pkb; setup(); });
    $("#pkDeal").onclick = () => { lsSet("pk-bots", c); deal(); };
  };
  const deal = () => {
    const me = (typeof frMyId === "function" && frMyId()) || "me", m = {[me]:frState().name || "Me"};
    PK_BOT_NAMES.slice(0, c.bots).forEach((n, i) => m["bot" + (i + 1)] = n);
    const seats = gmShuffle(Object.keys(m));
    let party = {g:"poker", h:me, m, k:1, s:{p:seats, c:{host:me, cur:"TOK", sb:PK_SB, dl:PK_DEALERS[S.country] ? S.country : "TH", buy:c.buy * PK_BB, rb:true, seats, b0:gmRand(seats.length), t:Date.now(), pv:PK_PV}}};
    const ctx = {pid, me, local:true, get party(){ return party; }, put:() => {}, set:() => {},
      patch:obj => { for (const [k, v] of Object.entries(obj)) party = frSetIn(party, k, v); paint(); }};
    lctx = ctx;
    const sub = $("#gm-sub"); if (sub) sub.textContent = `You vs ${PK_BOT_NAMES.slice(0, c.bots).join(", ")}`;
    const paint = () => { const b = $("#gmBox"); if (b && b.dataset.pid === pid) paintPoker(b, ctx, party.s); };
    gmLockSheet();
    paint();
  };
  setup();
}

// leaving the table (the X, then Leave): fold now if in a hand, and sit out
const pkPlaying = () => !!(PK && !PK.loading && PK.live && PK.live.s && PK.live.s.tab.seats.includes(PK.me) && !pkGameOver(PK.live.s.tab, PK.cfg));
function pkLeaving(){
  const P = PK; if (!pkPlaying()) return;
  const H = P.live, s = H.s, me = P.me;
  if (s.parts.includes(me) && !s.over && !s.quit[me]) pkSend(Object.assign({a:"q"}, H.mine ? {x:pkScalarHex(H.mine.x), sd:pkB64(H.mine.sd)} : {}), "quit");
  else if (!s.tab.out[me]) pkSend({a:"out"}, "quit");
}

/* ---------- drawing the table ---------- */
// The table is Dylan's three mockups (19 Dec 2026): pictures cut from them (img/poker/, made by tools/poker-art.py) are the
// background, and everything that changes goes on top in the same places. Places are the mockups' own pixels (756 across; the
// CSS makes --u one of them on this phone). The scene (beam, jungle, table) is fixed to the top of the screen and the tray (your
// cards and the buttons) to the bottom, with sand between them when the phone is taller than the mockups.
const pkU = v => `calc(${Math.round(v * 10) / 10} * var(--u))`;
const pkAt = (x, y) => `left:${pkU(x)};top:${pkU(y)}`;
const PK_TRAY_Y = 994;                                               // the mockups' row where the tray starts
const pkTA = (x, y) => pkAt(x, y - PK_TRAY_Y);                       // a place in the tray
// a place in the tray seen from the table above it (for cards flying to your seat): the CSS knows how far down the tray is
const pkTrayPt = (x, y) => [pkU(x), `calc(var(--tray) + ${Math.round(y - PK_TRAY_Y)} * var(--u))`];
const PK_SLOTS = [226, 302, 378, 453, 529], PK_BOARD_Y = 603;       // the five card slots carved in the felt
const PK_DEAL = [378, 935], PK_POT = [378, 541], PK_MYBET = [378, 838];
const PK_MINE = [[189, 1104], [322, 1105]], PK_MYFACE = [448, 1115], PK_MYSTACK = [570, 1115];
// where the others sit (the middle of the face), going round to my left (I'm at the bottom), then where their bet goes; with more
// people the seats are smaller (PK_SEAT_SCALE). Checked with every seat betting at once (the scratch geometry check, 19 Dec 2026).
// With 8 at the table and you watching, the eighth sits at the bottom.
const PK_SPOTS = [[],
  [[378, 322, 378, 490]],
  [[100, 588, 180, 766], [657, 588, 576, 766]],
  [[100, 588, 180, 766], [378, 322, 378, 490], [657, 588, 576, 766]],
  [[95, 620, 190, 788], [285, 342, 285, 490], [471, 342, 471, 490], [661, 620, 566, 788]],
  [[95, 640, 190, 775], [196, 410, 215, 545], [378, 322, 378, 462], [560, 410, 541, 545], [661, 640, 566, 775]],
  [[90, 660, 195, 785], [172, 430, 200, 550], [298, 338, 305, 486], [458, 338, 451, 486], [584, 430, 556, 550], [666, 660, 561, 785]],
  [[88, 745, 206, 804], [112, 545, 185, 672], [215, 390, 230, 515], [378, 322, 378, 445], [541, 390, 526, 515], [644, 545, 571, 672], [668, 745, 550, 804]],
  [[88, 745, 206, 804], [112, 545, 185, 672], [215, 390, 230, 515], [378, 322, 378, 445], [541, 390, 526, 515], [644, 545, 571, 672], [668, 745, 550, 804], [378, 845, 378, 765]]];
const PK_SEAT_SCALE = [1, 1, 1, 1, .88, .8, .74, .7, .7];
// where the WINNER ribbon hangs: at the top of the table as in the mockups, where it may cover only the winners' own seats;
// if it would cover anyone else's, lower down the felt (where "Your turn" goes), which no seat reaches with 7 others or fewer.
// The ribbon is its board (with the WINNER tab on top) and a tail each side; a seat is its circle, plate and label.
const PK_WIN_Y = [436, 790];
function pkWinRects(y, w){ return [[378 - w / 2, y - 68, 378 + w / 2, y + 48], [378 - w / 2 - 40, y - 18, 378 + w / 2 + 40, y + 42]]; }
function pkSeatHit([x, y], ss, rects){
  const a = [x - 66 * ss, y - 66 * ss, x + 66 * ss, y + 136 * ss];
  return rects.some(r => a[0] < r[2] && a[2] > r[0] && a[1] < r[3] && a[3] > r[1]);
}
function pkWinY(spots, ss, won){
  const top = pkWinRects(PK_WIN_Y[0], 420);
  return spots.every((p, i) => won(i) || !pkSeatHit(p, ss, top)) ? PK_WIN_Y[0] : PK_WIN_Y[1];
}
const pkSuitRed = c => (c & 3) === 1 || (c & 3) === 2;
const pkCardHTML = (c, cls = "", st = "") => c == null || c < 0 ? `<span class="pk-c back ${cls}"${st ? ` style="${st}"` : ""} role="img" aria-label="A card, face down"></span>`
  : `<span class="pk-c ${pkSuitRed(c) ? "red" : ""} ${cls}"${st ? ` style="${st}"` : ""} role="img" aria-label="${esc(pkCardName(c))}" data-r="${pkRankTxt(c)}" data-s="${PK_SUIT[c & 3]}\uFE0E"><b>${pkRankTxt(c)}</b><i>${PK_SUIT[c & 3]}\uFE0E</i></span>`;
const pkDeckAnim = () => `<div class="pk-shuf" aria-hidden="true">${pkCardHTML(null)}${pkCardHTML(null)}${pkCardHTML(null)}</div>`;
// a face: the photo in a wooden ring, or the first letter of the name on a wooden disc (as in the mockups)
const pkPic = u => (frState().list[u] || {}).pic || (typeof frPhotos === "object" && frPhotos ? frPhotos[u] : "") || "";
const pkInitial = n => (String(n || "?").trim()[0] || "?").toUpperCase();
const pkFace = (u, name) => { const p = pkPic(u); return p ? `<img class="pk-ph" src="${esc(p)}" alt="">` : `<b class="pk-in" aria-hidden="true">${esc(pkInitial(name))}</b>`; };
// chips flying about: a few of the mockups' chips, more for more
const pkChips = (chips, most = 3) => `<span class="pk-stack" aria-hidden="true">${"<i></i>".repeat(Math.max(1, Math.min(most, Math.round(Math.log10(chips / PK_BB + 1) * 2))))}</span>`;
const pkSayTxt = (e, cfg) => e.a === "f" ? "Fold" : e.a === "x" ? "Check" : e.a === "to" ? "Out of time" : e.a === "sb" ? (e.all ? "All in" : "Small blind")
  : e.a === "bb" ? (e.all ? "All in" : "Big blind") : e.all ? "All in" : e.a === "c" ? "Call" : e.a === "bet" ? "Bet" : e.a === "r" ? "Raise" : "";
// the colour of the label under a seat: teal for a check or a call (as in the mockups), orange for a bet or raise, red for all in
const pkSayKind = e => e.a === "to" ? "f" : e.a === "x" || e.a === "c" ? "x" : e.all ? "all" : e.a === "r" || e.a === "bet" ? "r" : "b";
const pkStreet = r => ["", "flop", "turn", "river"][r] || "";
// "Sam’s phone", "your phone", "Sam’s and Ben’s phones"
const pkPhones = (us, nameOf) => us.length === 1 ? (us[0] === PK.me ? "your phone" : `${nameOf(us[0])}’s phone`)
  : us.map(u => u === PK.me ? "your" : `${nameOf(u)}’s`).join(us.length > 2 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1") + " phones";
// a hand's name short enough for the label under a seat: "Three eights", "Full house", "King high"
function pkShort(b){
  if (b.cat === 0) return b.name.replace(/^High card, (\w)(\w*)$/, (m, a, z) => a.toUpperCase() + z + " high");
  if (b.cat === 3 || b.cat === 7) return b.name.replace(/ of a kind,/, "");
  return b.name.split(",")[0];
}
// a bet nobody called just goes back: who, and how much
function pkUncalled(s){
  const amts = s.parts.map(u => s.put[u]).sort((a, b) => b - a), top = s.parts.filter(u => s.put[u] === amts[0]);
  return top.length === 1 ? [top[0], amts[0] - (amts[1] || 0)] : [null, 0];
}
// "with a flush, king high"
const pkWith = b => b.cat === 0 ? b.name.replace(/^High card, (\w+)$/, "$1 high") : (["", "a ", "", "", "a ", "a ", "a ", "", "a "][b.cat] || "") + b.name.replace(/^./, c => c.toLowerCase());
// the pot: the mockups' pile of chips, bigger as the pot grows (one chip, then two sizes of pile, then the big one)
function pkPotPile(pot, most = 4){
  const bb = pot / PK_BB; if (!(bb > 0)) return "";
  return `<span class="pk-pile l${Math.min(most, bb <= 4 ? 1 : bb <= 20 ? 2 : bb <= 80 ? 3 : 4)}" aria-hidden="true"></span>`;
}
// the seconds left on the turn, counted down on the turn seat every second without redrawing the table
function pkSecs(){
  const P = PK; if (!P || !P.box) return;
  const el = P.box.querySelector(".pk-secs"); if (!el) return;
  const left = Math.max(0, Math.ceil((P.turnEnd - Date.now()) / 1000));
  if (el.textContent !== String(left)) el.textContent = left;
  el.classList.toggle("low", left <= 5);
  if (P.turnU === P.me && left <= 5 && left > 0 && P.tickAt !== left){ P.tickAt = left; pkSnd("tick"); }
}
// the five cards in the order you'd say them: the pair (or three, or four) first, then the rest high to low; a straight from the
// top, and 5 4 3 2 A for the lowest
function pkFiveOrder(five, cat){
  const n = {}; five.forEach(c => n[c >> 2] = (n[c >> 2] || 0) + 1);
  const o = five.slice().sort((a, b) => n[b >> 2] - n[a >> 2] || (b >> 2) - (a >> 2) || (a & 3) - (b & 3));
  if ((cat === 4 || cat === 8) && o[0] >> 2 === 12 && o[1] >> 2 === 3) o.push(o.shift());
  return o;
}
// the winner's banner (the mockups' wooden ribbon): who won how much, and with what
function pkWinInfo(s, cfg, nameOf){
  const r = s.res || {}; if (s.stage !== "done" || !r.pots) return null;
  const [top, ret] = pkUncalled(s);
  const pots = r.pots.map(p => ({amt:p.amt, win:p.win || [], elig:p.elig || []})), last = pots[pots.length - 1];
  if (ret && last && last.elig.length === 1 && last.elig[0] === top) last.amt -= ret;
  const list = pots.filter(p => p.amt > 0 && p.win.length); if (!list.length) return null;
  const tot = {}; list.forEach(p => p.win.forEach(w => tot[w] = (tot[w] || 0) + p.amt / p.win.length));
  const ws = Object.keys(tot).sort((a, b) => tot[b] - tot[a]), me = PK.me;
  const b = r.showdown && s.best && s.best[ws[0]];
  const five = b && b.five ? ` (${pkFiveOrder(b.five, b.cat).map(c => `${pkRankTxt(c)}<i class="${pkSuitRed(c) ? "red" : ""}">${PK_SUIT[c & 3]}\uFE0E</i>`).join(" ")})` : "";
  const hand = b ? `${esc(pkShort(b))}${five}` : ws.length === 1 ? "Everyone else folded" : "";
  if (ws.length === 1) return {t:"Winner", big:`${nameOf(ws[0])} win${ws[0] === me ? "" : "s"} ${esc(pkAmt(tot[ws[0]], cfg))}!`, hand, me:ws[0] === me, many:list.length > 1};
  if (list.length === 1) return {t:"Split pot", big:`${ws.map(nameOf).join(" and ")} split ${esc(pkAmt(list[0].amt, cfg))}`, hand, me:ws.includes(me)};
  return {t:"Winners", big:ws.map(w => `${nameOf(w)} ${esc(pkAmtS(tot[w], cfg))}`).join(" · "), hand, me:ws.includes(me), many:true};
}
function pkRender(){
  const P = PK; if (!P || !P.box || !P.box.isConnected) return;
  const box = P.box;
  if (P.loading || !P.live || !P.live.s){ box.innerHTML = `<div class="pk-load">${pkDeckAnim()}<p class="note">${esc(P.msg || "Sitting down at the table…")}</p></div>`; P.built = false; return; }
  if (!P.built || !box.querySelector("#pkView")){
    box.innerHTML = `<div class="pk"><div class="pk-stage" id="pkView"></div>
      <div class="pk-trayw"><div class="pk-props" aria-hidden="true"><i class="pk-chang"></i><i class="pk-ash"><b></b><b></b><b></b></i></div>
        <div class="pk-mine" id="pkMine"></div><div class="pk-act" id="pkAct"></div></div></div>`;
    P.built = true; P.actSig = ""; P.viewKey = "";
    box.addEventListener("pointerdown", pkAudioWake);
  }
  const H = P.prev || P.live, over = !!P.prev, s = !over && H.sv ? H.sv : H.s, cfg = P.cfg, me = P.me, ctx = P.ctx;
  const view = over ? s.next : s.tab, seats = view.seats, seated = seats.includes(me);
  const nameOf = u => gmName(ctx, u), inHand = u => s.parts.includes(u);
  const dealt = s.parts.length > 0 && s.passes.length === s.parts.length, betting = s.stage === "bet" && !over;
  const winners = new Set(over && s.res && s.res.pots ? s.res.pots.flatMap(p => p.win || []) : []);
  const showdown = over && s.stage === "done" && !!(s.res && s.res.showdown), best = showdown ? s.best || {} : {};
  const winFive = new Set(Object.keys(best).filter(u => winners.has(u)).flatMap(u => best[u].five));
  // the cards someone shows at the end: everyone still in at a showdown, and anyone who taps Show
  const shownOf = u => !over || !inHand(u) ? null : showdown && !s.folded[u] ? s.hands[u] : s.shown[u] && s.sec[u] ? H.ck.hole(s, u) || null : null;
  const stackOf = u => over ? view.stacks[u] : inHand(u) ? s.stacks[u] : view.stacks[u];
  const lastSay = u => { for (let i = s.log.length - 1; i >= 0; i--){ const e = s.log[i]; if (e.u === u && (e.a === "f" || e.a === "to" || e.st === s.street)) return [e, i]; } return [null, -1]; };
  const others = seated ? seats.slice(seats.indexOf(me) + 1).concat(seats.slice(0, seats.indexOf(me))) : seats.slice();
  const spots = PK_SPOTS[Math.min(others.length, PK_SPOTS.length - 1)], ss = PK_SEAT_SCALE[Math.min(others.length, PK_SEAT_SCALE.length - 1)];
  const tLeft = betting && s.toAct ? Math.max(0, pkTimeLeft(s, pkNow())) : 0;
  const lim = betting ? pkTurnMs(s) : PK_TURN_MS;
  P.turnEnd = betting && s.toAct ? Date.now() + tLeft : 0; P.turnU = betting ? s.toAct : null;
  // the turn: a ring running down from green through yellow to red round the face, and the seconds left
  const ring = u => betting && s.toAct === u ? `<svg class="pk-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" style="animation-duration:${lim / 1000}s;animation-delay:-${((lim - tLeft) / 1000).toFixed(1)}s"/></svg><b class="pk-secs" aria-hidden="true"></b>` : "";
  const btnU = s.parts.length ? s.btn : null, dealer = u => btnU === u ? `<span class="pk-dealer" title="Dealer">D</span>` : "";
  // animations are timed from when this phone first saw the thing happen, so a redraw carries on where it was
  // (what was already there when the table opened isn't animated)
  if (P.fx.size > 400) P.fx = new Map([...P.fx].filter(([k]) => +k.split(":")[0] >= H.n - 1));
  const now = Date.now();
  const fxAge = id => { const k = H.n + ":" + id; let t = P.fx.get(k); if (t == null){ t = H.fxReady ? now : -1e9; P.fx.set(k, t); } return (now - t) / 1000; };
  const fx = (id, delay, dur) => { const d = delay - fxAge(id); return d + dur <= 0 ? "" : `animation-delay:${d.toFixed(2)}s`; };
  const fly = (cls, from, to, d, inner = "") => d ? `<i class="pk-fly ${cls}" style="--x0:${from[0]};--y0:${from[1]};--x1:${to[0]};--y1:${to[1]};${d}">${inner}</i>` : "";
  const spotOf = u => spots[others.indexOf(u)] || [378, 640, 378, 700];
  const pt = p => [pkU(p[0]), pkU(p[1])];
  const betSpot = u => u === me && seated ? PK_MYBET : spotOf(u).slice(2, 4);
  const DL = pkDealer(cfg), DEALER = pt(PK_DEAL), GAP = 0.09, FLY = 0.32, POT = pt(PK_POT);
  const posOf = u => u === me && seated ? pkTrayPt(256, 1104) : pt(spotOf(u));
  const seatHTML = (u, sp) => {
    const [x, y] = sp, folded = inHand(u) && s.folded[u], sat = !!view.out[u] && !inHand(u), [say, si] = inHand(u) ? lastSay(u) : [null, -1], shown = shownOf(u);
    const allin = inHand(u) && s.allin[u] && !folded && !over, turn = betting && s.toAct === u;
    const hin = inHand(u) && dealt && !folded && !shown ? fx("deal", holeIn(u), 0.15) : "";
    const cards = shown ? `<div class="pk-hole open">${shown.map(c => pkCardHTML(c, "sm" + (winFive.has(c) ? " hl" : ""))).join("")}</div>`
      : inHand(u) && dealt && !folded ? `<div class="pk-hole${hin ? " in" : ""}"${hin ? ` style="${hin}"` : ""}>${pkCardHTML(null, "sm")}${pkCardHTML(null, "sm")}</div>` : "";
    const pop = si >= 0 ? fx("l" + si, 0, 0.45) : "";
    const label = showdown && best[u] ? `<div class="pk-say hand" title="${esc(best[u].name)}">${esc(pkShort(best[u]))}</div>`
      : say && !over && !folded ? `<div class="pk-say ${pkSayKind(say)}${pop ? " pop" : ""}"${pop ? ` style="${pop}"` : ""}>${esc(pkSayTxt(say, cfg))}</div>` : "";
    return `<div class="pk-seat${x > 378 ? " r" : ""}${turn ? " turn" : ""}${folded ? " fold" : ""}${sat ? " out" : ""}${winners.has(u) ? " win" : ""}" style="${pkAt(x, y)};--ss:${ss}">
      ${cards}<div class="pk-av${pkPic(u) ? " ph" : ""}" data-cu="${esc(u)}">${pkFace(u, (ctx.party.m || {})[u])}${ring(u)}${dealer(u)}${folded ? `<i class="pk-folded" role="img" aria-label="Folded"></i>` : ""}</div>
      <div class="pk-plate${folded && !over ? " solo" : ""}"><div class="pk-nm">${nameOf(u)}</div>${folded && !over ? ""
        : `<div class="pk-st${sat ? " out" : turn ? " think" : ""}">${sat ? "Sitting out" : turn ? "Thinking…" : allin ? "All in" : esc(pkAmtS(stackOf(u) || 0, cfg))}</div>`}</div>${label}</div>`;
  };
  // a bet on the felt: a chip and the amount, green once it matches the biggest bet, amber while it's short of it
  const betHTML = u => {
    const b = betting && inHand(u) ? s.bets[u] : 0; if (!b) return "";
    const [cx, cy] = betSpot(u), even = b >= s.curBet || s.allin[u];
    return `<div class="pk-bet ${even ? "even" : "short"}" style="${pkAt(cx, cy)}${u === me && seated ? "" : `;--bs:${ss}`}"><i class="pk-chip1"></i><span>${esc(pkAmtS(b, cfg))}</span></div>`;
  };
  const pot = s.parts.reduce((a, u) => a + s.put[u] - (betting ? s.bets[u] : 0), 0) - (over ? pkUncalled(s)[1] : 0);
  const board = s.cards.slice(0, 5), shuffling = !over && (s.stage === "keys" || s.stage === "shuffle");
  // the dealer (the national animal of the country the game was started in) deals from the medallion at the bottom of the table:
  // each card flies to its seat
  const order = dealt ? (i => s.parts.slice(i + 1).concat(s.parts.slice(0, i + 1)))(s.parts.indexOf(s.btn)) : [];
  const holeIn = (u, c = 1) => (order.indexOf(u) + c * order.length) * GAP + FLY;      // when u's first (0) or second (1) card lands
  const boardAt = i => pt([PK_SLOTS[i], PK_BOARD_Y]), boardK = i => i < 3 ? i * 0.12 : 0;
  let flights = "";
  if (dealt) for (let j = 0; j < order.length * 2; j++) flights += fly("card", DEALER, posOf(order[j % order.length]), fx("deal", j * GAP, FLY));
  board.forEach((c, i) => { if (c != null) flights += fly("card", DEALER, boardAt(i), fx("b" + i, boardK(i), FLY)); });
  // chips: from a seat to its bet as it's made, from the bets into the pot when a round of betting ends, and from the pot to the winner
  const chipIn = new Set(["sb", "bb", "c", "bet", "r"]);
  if (betting) s.log.forEach((e, i) => { if (e.st === s.street && chipIn.has(e.a) && e.v > 0 && inHand(e.u)) flights += fly("chips", posOf(e.u), pt(betSpot(e.u)), fx("l" + i, 0, 0.4), pkChips(e.v)); });
  const swept = st => { const last = {}; s.log.forEach(e => { if (e.st === st && e.v > 0 && chipIn.has(e.a)) last[e.u] = e.v; }); return last; };
  const sweepSt = over || s.stage === "reveal" ? s.street : (betting || s.stage === "board") && s.street > 0 ? s.street - 1 : -1;
  if (sweepSt >= 0) for (const [u, v] of Object.entries(swept(sweepSt))) flights += fly("chips", pt(betSpot(u)), POT, fx("sw" + sweepSt, 0, 0.45), pkChips(v));
  const potNow = s.parts.reduce((a, u) => a + s.put[u], 0) - (over ? pkUncalled(s)[1] : 0);
  if (over && winners.size && potNow) for (const w of winners){
    flights += fly("chips win", POT, posOf(w), fx("win", 0.55, 0.8), pkChips(potNow / winners.size, 5));
    flights += fly("spark", posOf(w), posOf(w), fx("win", 1.2, 1.1), "✦✧✦");
  }
  const pose = shuffling ? "shuf" : over && winners.size && fxAge("win") < 1.8 ? "cheer"
    : (dealt && fxAge("deal") < order.length * 2 * GAP + FLY) || board.some((c, i) => c != null && fxAge("b" + i) < 0.6) ? "dealing" : "";
  const dealerHTML = `<button class="pk-dl ${pose}" type="button" id="pkDealer" style="${pkAt(...PK_DEAL)}" aria-label="The dealer: ${esc(DL[1])} the ${esc(DL[2])}"><span class="pk-ani">${DL[0]}</span><i class="pk-tie"></i></button>`;
  const place = hereTown() || (D.countries[S.country] || {}).name || "South-East Asia";
  const waiting = !over && !betting && s.waitFor.length && !s.waitFor.includes(me) && pkNow() - s.tLast > 8000 ? `<small>Waiting for ${pkPhones(s.waitFor, nameOf)}…</small>` : "";
  const myIn = inHand(me), myCards = myIn && dealt && H.mine ? H.ck.mine(s, me, H.mine.x) : null;
  const myBest = myCards && board.length >= 3 && !s.folded[me] ? pkBest(myCards.concat(board)) : null;
  const myLine = myIn && s.folded[me] ? "Folded" : myBest ? esc(pkShort(myBest)) : myIn && !dealt ? "Shuffling…" : view.out[me] && !myIn ? "Sitting out" : "";
  const myTurn = betting && s.toAct === me;
  pkSounds(H, s, over, winners, order, board, myTurn, fxAge);
  // the top bar: blinds and the hand on the mockups' boards; the button beside Hand is the camera (with friends) or the sound
  const snd = `<button class="pk-mb pk-snd" type="button" id="pkSnd" aria-pressed="${pkSndOn()}" aria-label="Sounds ${pkSndOn() ? "on" : "off"}">${pkSndOn() ? "🔊" : "🔇"}</button>`;
  const cam = !P.local && typeof pkCamBarHTML === "function" ? pkCamBarHTML() : "";
  const bar = `<div class="pk-bar"><span class="pk-blinds">${esc(pkAmt(1, cfg))} / ${esc(pkAmt(2, cfg))} blinds · ${P.local ? "practice" : "play tokens"}</span><span class="pk-hand">Hand ${H.n}</span>
      <span class="pk-camslot">${cam || snd}</span><button class="pk-mb pk-more" type="button" id="pkMenu" aria-label="Table menu" aria-haspopup="menu" aria-expanded="${P.ui.menu}">•••</button>${P.ui.menu ? pkMenuHTML(view) : ""}</div>`;
  // the game is over: who's up and who's down instead of the table
  if (!over && pkGameOver(view, cfg)){
    $("#pkView", box).innerHTML = bar + pkFinalHTML(view); P.viewKey = "";
    $("#pkMine", box).innerHTML = "";
    pkBindTable();
    if (P.actSig !== "final"){ P.actSig = "final"; $("#pkAct", box).innerHTML = pkActHTML(s, H, view, over); pkBindAct(); }
    return;
  }
  const win = over ? pkWinInfo(s, cfg, nameOf) : null, msg = pkStatus(s, H, view, over);
  const winY = win ? pkWinY(others.map(spotOf), ss, i => winners.has(others[i])) : 0;
  const html = `${bar}
    <div class="pk-place${place.length > 11 ? " long" : ""}" style="${pkAt(378, 692)}"><b>${esc(place)}</b><small><i class="pk-orn" aria-hidden="true"></i>♠\uFE0E Hold’em <span>♥\uFE0E</span><i class="pk-orn r" aria-hidden="true"></i></small></div>
    ${pot ? `<div class="pk-pot" style="${pkAt(...PK_POT)}${others.length > 4 ? `;--bs:${ss}` : ""}">${pkPotPile(pot, others.length > 4 ? 2 : others.length === 2 ? 4 : 3)}<b>Pot: ${esc(pkAmtS(pot, cfg))}</b></div>` : ""}
    <div class="pk-board">${shuffling ? `<div class="pk-shufw" style="${pkAt(378, PK_BOARD_Y)}">${pkDeckAnim()}</div>` : board.map((c, i) => c == null ? "" : (st => pkCardHTML(c, (winFive.has(c) ? "hl" : "") + (st ? " new" : ""), `${pkAt(PK_SLOTS[i], PK_BOARD_Y)}${st ? ";" + st : ""}`))(fx("b" + i, boardK(i) + FLY - 0.08, 0.4))).join("")}</div>
    ${win ? `<div class="pk-msg pk-win${win.me ? " good" : ""}${winY === PK_WIN_Y[1] ? " low" : ""}${(n => n > 22 ? " xl" : n > 15 ? " long" : "")(win.big.replace(/<[^>]*>|&\w+;/g, "x").length)}" style="${pkAt(378, winY)};${fx("win", 0.7, 0.6)}" aria-live="polite"><small>${win.t}</small><b>${win.big}</b>${win.hand ? `<span>${win.hand}</span>` : ""}${win.many ? `<em>${msg}</em>` : ""}</div>`
      : myTurn ? `<div class="pk-msg pk-yt" style="${pkAt(378, 784)};${fx("yt" + s.street + ":" + s.log.length, 0, 0.5)}" aria-live="polite">Your turn</div>`
      : `<div class="pk-msg${over && winners.has(me) ? " good" : ""}" style="${pkAt(378, 784)}" aria-live="polite">${msg}${waiting}</div>`}
    ${others.map((u, i) => seatHTML(u, spots[i] || [378, 640])).join("")}
    ${others.map(betHTML).join("")}${seated ? betHTML(me) : ""}
    ${dealerHTML}${flights}`;
  // the tray: your two cards, your face in the medallion and your tokens on the plaque
  const big = myLine.length > 12 ? " long" : "", amt = myIn && s.allin[me] && !s.folded[me] && !over ? "All in" : seated ? pkAmt(stackOf(me) || 0, cfg) : "Watching";
  const mine = `<div class="pk-my${myIn && s.folded[me] ? " fold" : ""}${winners.has(me) ? " win" : ""}${myTurn ? " turn" : ""}">
      <div class="pk-mycards">${myIn && dealt ? (myCards ? myCards.map((c, i) => (st => pkCardHTML(c, "big" + (winFive.has(c) ? " hl" : "") + (st ? " new" : ""), `${pkTA(...PK_MINE[i])}${st ? ";" + st : ""}`))(fx("deal", holeIn(me, i), 0.4))).join("")
        : PK_MINE.map(p => pkCardHTML(null, "big", pkTA(...p))).join("")) : ""}</div>
      ${seated ? `<div class="pk-av me${pkPic(me) ? " ph" : ""}" data-cu="${esc(me)}" style="${pkTA(...PK_MYFACE)}">${pkFace(me, (ctx.party.m || {})[me] || frState().name || "Me")}${ring(me)}${dealer(me)}</div>` : ""}
      <div class="pk-mystack${amt.length > 8 ? " long" : amt.length > 6 ? " mid" : ""}" style="${pkTA(...PK_MYSTACK)}"><b>${esc(amt)}</b>${myLine ? `<span class="${big}">${myLine}</span>` : ""}</div></div>`;
  if (H.loaded) H.fxReady = true;
  // the table is only redrawn when something on it changed (not for the clock going round), so nothing flickers
  // and the animations, the timer and the faces on camera carry on undisturbed
  const vk = (html + mine).replace(/animation-delay:-?[\d.]+s/g, "");
  if (vk !== P.viewKey){
    P.viewKey = vk; $("#pkView", box).innerHTML = html; $("#pkMine", box).innerHTML = mine;
    $(".pk", box).classList.toggle("watch", !seated);
    pkBindTable();
    if (typeof pkCamPlace === "function") pkCamPlace();
  }
  pkSecs();
  // the buttons are only redrawn when what they offer changes (so the raise slider isn't snatched from under your finger)
  // after a tap the buttons wait (greyed) until the move comes back from the database
  let sig = pkActSig(s, H, view, over);
  if (P.busy && P.busy !== sig) P.busy = "";
  if (P.busy) sig += "busy";
  if (sig !== P.actSig){
    P.actSig = sig; $("#pkAct", box).innerHTML = pkActHTML(s, H, view, over); pkBindAct();
    if (P.busy) $$("#pkAct button", box).forEach(b => b.disabled = true);
  }
}
// the sounds for what just happened (each once, and nothing for what was already there when the table opened)
function pkSounds(H, s, over, winners, order, board, myTurn, fxAge){
  const P = PK, ready = !!H.fxReady, seen = P.snd || (P.snd = new Set());
  if (seen.size > 600) seen.clear();
  const once = (id, f) => { const k = H.n + ":" + id; if (seen.has(k)) return; seen.add(k); if (ready && fxAge(id) < 1.5) f(); };
  s.log.forEach((e, i) => once("l" + i, () => pkSnd(e.all ? "allin" : e.a === "f" || e.a === "to" ? "fold" : e.a === "x" ? "check" : "chip")));
  if (order.length) once("deal", () => { for (let j = 0; j < order.length * 2; j++) pkSnd("deal", j * 0.09 + 0.25); });
  board.forEach((c, i) => { if (c != null) once("b" + i, () => pkSnd("deal", (i < 3 ? i * 0.12 : 0) + 0.25)); });
  if (over && winners.size) once("win", () => pkSnd(winners.has(P.me) ? "win" : "chip", 0.5));
  if (myTurn) once(`turn:${s.street}:${s.log.length}`, () => pkSnd("turn"));
}
// the line in the middle of the table
function pkStatus(s, H, view, over){
  const P = PK, me = P.me, nameOf = u => gmName(P.ctx, u);
  if (over) return pkResultText(s, P.cfg, nameOf);
  if (pkGameOver(view, P.cfg)) return "Game over";
  const st = s.stage;
  if (st === "wait") return s.dealIn.length >= 2 ? "Shuffling…" : view.seats.includes(me) && view.out[me] ? "You’re sitting out" : "Waiting for another player…";
  if (st === "keys") return "Shuffling…";
  if (st === "shuffle") return s.waitFor[0] === me ? "Your phone is shuffling…" : `${nameOf(s.waitFor[0])}’s phone is shuffling…`;
  if (st === "deal") return "Dealing…";
  if (st === "board") return `Dealing the ${pkStreet(s.street)}…`;
  if (st === "reveal") return s.alarm ? "Something didn’t add up: checking the deal…" : s.parts.filter(u => !s.folded[u]).length > 1 ? "Showdown!" : "Checking the deal…";
  if (st === "audit") return "Checking the deal…";
  if (st === "bet") return s.toAct === me ? "Your turn" : `${nameOf(s.toAct)} to act`;
  return "";
}
function pkResultText(s, cfg, nameOf){
  const r = s.res || {}, me = PK.me, who = s.who ? nameOf(s.who) : "";
  if (s.stage === "over") return "Game over";
  if (s.stage === "void"){
    const lost = s.who && s.put[s.who] ? `, so ${s.who === me ? "you lose" : who + " loses"} the ${esc(pkAmt(s.put[s.who], cfg))} ${s.who === me ? "you" : "they"} put in` : "";
    if ((s.why === "cheat" || s.why === "bad") && !s.who) return "Hand called off: the deal couldn’t be checked, so everyone gets their chips back.";
    if (s.why === "cheat") return `Hand called off: ${pkPhones([s.who], nameOf)} didn’t play fair${lost}.`;
    if (s.why === "bad") return `Hand called off: ${pkPhones([s.who], nameOf)} sent something broken${lost}.`;
    if (s.why === "left") return `${who} left before the cards were dealt.`;
    if (s.why === "alarm") return "Hand called off: a card didn’t open properly, so everyone gets their chips back.";
    if (s.why === "quiet"){
      const q = s.quiet, any = q.some(u => s.put[u]);
      const lose = q.length > 1 ? "they lose what they" : q[0] === me ? "you lose what you" : `${nameOf(q[0])} loses what they`;
      return `Hand stopped: ${pkPhones(q, nameOf)} went quiet${any ? `, so ${lose} put in` : ""}.${r.chop ? " The pot is shared out equally." : ""}`;
    }
    return "Hand called off: everyone gets their chips back.";
  }
  // a bet nobody called just comes back: it isn't part of what was won
  const [top, ret] = pkUncalled(s);
  const pots = (r.pots || []).map(p => ({amt:p.amt, win:p.win || [], elig:p.elig || []}));
  const last = pots[pots.length - 1];
  if (ret && last && last.elig.length === 1 && last.elig[0] === top) last.amt -= ret;
  const list = pots.filter(p => p.amt > 0 && p.win.length);
  if (!list.length) return "";
  const line = (p, label) => {
    const w = p.win, b = r.showdown && s.best && s.best[w[0]], hand = b ? ` with ${esc(pkWith(b))}` : "", amt = esc(pkAmt(p.amt, cfg));
    if (w.length > 1) return `${label}${w.map(nameOf).join(" and ")} split ${amt}${hand}`;
    return `${label}${nameOf(w[0])} win${w[0] === PK.me ? "" : "s"} ${amt}${hand}`;
  };
  return list.length === 1 ? line(list[0], "") : list.map((p, i) => line(p, i ? "Side pot: " : "Main pot: ")).join("<br>");
}
// what decides the buttons (anything else changing doesn't redraw them)
const pkQuickOn = () => { const P = PK; return !!(P && !P.local && Date.now() < (P.quickUntil || 0) && P.quickSent !== P.quickN); };
function pkActSig(s, H, view, over){
  const P = PK, me = P.me, L = !over && s.stage === "bet" && s.toAct === me ? pkLegal(s, me) : null;
  const pre = !over && pkPreOn(s);
  return JSON.stringify([H.n, over, pkGameOver(view, P.cfg), view.seats.includes(me), view.seats.length, !!view.out[me], !!view.end, s.stage, s.toAct === me,
    s.parts.includes(me), !!s.folded[me], !!s.allin[me], !!s.shown[me], L, L ? s.curBet : 0, L ? s.parts.reduce((a, u) => a + s.put[u], 0) : 0, P.ui.raise, !!H.mine,
    pre ? [P.pre && P.pre.k, s.curBet - (s.bets[me] || 0)] : 0, pkQuickOn(), P.ui.hid === H.n]);
}
const pkRaiseLabel = (s, L) => `${s.curBet ? "Raise to" : "Bet"} ${pkAmt(PK.ui.v, PK.cfg)}${PK.ui.v === L.maxTo ? " (all in)" : ""}`;
const pkGoLabel = (s, L) => PK.ui.v === L.maxTo ? "All in" : s.curBet ? "Raise" : "Bet";
// moves picked before your turn (as in the poker apps): Check/Fold, Call this amount, Call any
const pkPreOn = s => { const me = PK.me; return s.stage === "bet" && s.toAct !== me && s.parts.includes(me) && !s.folded[me] && !s.allin[me]; };
function pkPre(){
  const P = PK, H = P && P.live, s = H && H.s, p = P && P.pre;
  if (!p || !s) return;
  if (p.n !== H.n || s.over || p.st !== s.street || s.folded[P.me] || (p.k === "c" && s.curBet !== p.bet)){ P.pre = null; return; }
  if (P.prev || s.stage !== "bet" || s.toAct !== P.me || H.opt) return;
  const L = pkLegal(s, P.me);
  P.pre = null;
  if (p.k === "cf") pkDo(L.check ? "x" : "f");
  else pkDo(L.check ? "x" : "c");
}
// a few words to the table after a hand, shown in a bubble over your seat on everyone's phone
const pkQuickHTML = () => `<div class="pk-qrow" role="group" aria-label="Say something">${MM_QUICK.map((t, i) => `<button type="button" class="pk-q" data-q="${i}">${esc(t)}</button>`).join("")}</div>`;
// a wooden button on the tray, where the mockups have them: l (red, Fold), m (orange, Check), r (teal, Raise), g (gold: Raise
// while the raise panel is open), w (a wide gold one in the middle); longer words get smaller letters
function pkBtn(id, at, label, more = ""){
  const n = label.replace(/<[^>]*>/g, "").replace(/&[^;]+;/g, "x").length;
  return `<button class="pk-btn ${at}${n > 10 ? " xl" : n > 7 ? " long" : ""}" type="button"${id ? ` id="${id}"` : ""}${more}>${label}</button>`;
}
const pkWaitHTML = t => t ? `<p class="pk-wait">${t}</p>` : "";
function pkActHTML(s, H, view, over){
  const P = PK, me = P.me, cfg = P.cfg, seated = view.seats.includes(me), quick = seated && pkQuickOn() ? pkQuickHTML() : "";
  if (!over && pkGameOver(view, cfg)) return P.local ? pkBtn("pkAgain", "w", "Play again") : pkBtn("pkTally", "m", "Trip tally") + pkBtn("pkAgain", "g", "Play again");
  if (over){
    const mine = s.stage === "done" && s.parts.includes(me) && !s.shown[me] && !(s.res && s.res.showdown && !s.folded[me]) && !!H.mine;
    const wonByFolds = mine && !(s.res && s.res.showdown) && !s.folded[me];
    const left = Math.max(0.5, (P.showUntil - Date.now()) / 1000);
    // everyone else folded: show your cards to the table, or keep them hidden (the bar runs down to the next hand)
    const btns = wonByFolds && P.ui.hid !== H.n ? pkBtn("pkHide", "m", "Hide") + pkBtn("pkShow", "g", `Show<i class="pk-cd" style="animation-duration:${left.toFixed(1)}s"></i>`)
      : mine && !wonByFolds ? pkBtn("pkShow", "g", "Show cards") : "";
    return `${quick}${btns || pkWaitHTML(pkGameOver(view, cfg) ? "That’s the game…" : "Next hand coming…")}`;
  }
  if (!seated) return view.seats.length < PK_SEATS && !view.end ? pkBtn("pkSit", "w", `Take a seat (${esc(pkAmtS(cfg.buy, cfg))})`) : pkWaitHTML("The table is full, so you’re watching.");
  if (view.out[me] && !s.parts.includes(me)) return pkBtn("pkIn", "w", "Sit back in");
  if (s.stage !== "bet" || s.toAct !== me){
    if (pkPreOn(s)){
      const owe = s.curBet - (s.bets[me] || 0), k = P.pre && P.pre.k;
      const b = (id, label, at) => pkBtn("", `${at} pre`, `<i class="pk-tick" aria-hidden="true"></i>${label}`, ` data-pre="${id}" aria-pressed="${k === id}"`);
      return `${quick}${b("cf", owe ? "Fold" : "Check / Fold", "l")}${b("c", owe ? `Call ${esc(pkAmtS(Math.min(owe, s.stacks[me]), cfg))}` : "Check", "m")}${b("ca", "Call any", "r")}`;
    }
    return quick + pkWaitHTML(!s.parts.includes(me) ? (s.stage === "wait" ? "" : "You’re in from the next hand") : s.folded[me] ? "You folded: the next hand is coming" : s.allin[me] ? "You’re all in" : s.stage === "bet" ? "Wait for your turn" : "");
  }
  const L = pkLegal(s, me), allInCall = L.call && L.call >= s.stacks[me];
  const call = pkBtn("pkCall", "m", L.check ? "Check" : allInCall ? `All in ${esc(pkAmtS(L.call, cfg))}` : `Call ${esc(pkAmtS(L.call, cfg))}`);
  if (P.ui.raise && L.raise){
    if (!(P.ui.v >= L.minTo && P.ui.v <= L.maxTo)) P.ui.v = L.minTo;
    const q = pkRaiseQ(s.curBet, L), to = s.curBet ? "Raise to" : "Bet";
    // the mockups' raise board: MIN, 2X, 3X and ALL IN on its tabs, how much, and the slider with − and + at its ends
    return `<button class="pk-back" type="button" id="pkBack" aria-label="Back: don’t raise"></button>
      <div class="pk-raise" role="group" aria-label="How much to ${to.toLowerCase()}">
      ${q.map(([n, x], i) => `<button class="pk-rq q${i}" type="button" data-rq="${x}" aria-pressed="${q.findIndex(e => e[1] === P.ui.v) === i}" aria-label="${n}: ${esc(pkAmt(x, cfg))}">${n}</button>`).join("")}
      <div class="pk-rlab">${to}: <b id="pkRamt">${esc(pkAmt(P.ui.v, cfg))}</b></div>
      <button class="pk-vb less" type="button" id="pkLess" aria-label="Less">−</button>
      <div class="pk-rs" id="pkR" role="slider" tabindex="0" aria-label="How much to ${to.toLowerCase()}" aria-valuemin="${L.minTo}" aria-valuemax="${L.maxTo}" aria-valuenow="${P.ui.v}"><i class="pk-rf"></i><b class="pk-rk"></b></div>
      <button class="pk-vb more" type="button" id="pkMore" aria-label="More">+</button></div>
      ${pkBtn("pkFold", "l", "Fold")}${call}${pkBtn("pkGo", "g", pkGoLabel(s, L), ` aria-label="${esc(pkRaiseLabel(s, L))}"`)}`;
  }
  return `${pkBtn("pkFold", "l", "Fold")}${call}${L.raise ? pkBtn("pkRaise", "r", s.curBet ? "Raise" : "Bet") : ""}`;
}
// the raise board's tabs: the smallest raise, twice or three times the bet (the big blind when nobody has bet), and all in
function pkRaiseQ(curBet, L){
  const base = Math.max(curBet, PK_BB), clamp = x => Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)));
  return [["Min", L.minTo], ["2x", clamp(base * 2)], ["3x", clamp(base * 3)], ["All in", L.maxTo]];
}
function pkMenuHTML(view){
  const P = PK, me = P.me, seated = view.seats.includes(me), host = P.cfg.host === me, cam = typeof pkcOn === "function" && pkcOn();
  return `<div class="pk-menu" role="menu">
    ${seated && !view.end ? (view.out[me] ? `<button type="button" role="menuitem" data-pkm="in">Sit back in</button>` : `<button type="button" role="menuitem" data-pkm="out">Sit out from the next hand</button>`) : ""}
    ${P.local ? "" : `<button type="button" role="menuitem" data-pkm="board">Leaderboard</button>`}
    <button type="button" role="menuitem" data-pkm="snd">${pkSndOn() ? "🔇 Sounds off" : "🔊 Sounds on"}</button>
    ${cam ? `<button type="button" role="menuitem" data-pkm="camoff">Turn your camera off</button>` : ""}
    <button type="button" role="menuitem" data-pkm="ranks">What beats what</button>
    <button type="button" role="menuitem" data-pkm="fair">How the dealing stays fair</button>
    ${host && !pkGameOver(view, P.cfg) ? `<button type="button" role="menuitem" data-pkm="end">End the game after this hand</button>` : ""}</div>`;
}
// the end of the game: who's up and who's down in tokens, then the running leaderboard
function pkFinalHTML(tab){
  const P = PK, cfg = P.cfg, rows = tab.seats.map(u => ({u, net:tab.stacks[u] - (tab.buys[u] || 1) * cfg.buy, buys:tab.buys[u] || 1})).sort((a, b) => b.net - a.net);
  const uids = Object.keys(P.ctx.party.m || {});
  if (!P.boardAsked){ P.boardAsked = true; setTimeout(() => pkBoardLoad(uids, P.ctx, true), 1500); }      // once, when everyone's last hand is in
  return `<div class="pk-over"><div class="pk-final"><div class="pk-trophy" aria-hidden="true">🏆</div><b>Game over</b>
    <p>${rows.length} players · started with ${esc(pkAmt(cfg.buy, cfg))} each</p>
    <ol>${rows.map((r, i) => `<li class="${r.net > 0 ? "up" : r.net < 0 ? "down" : ""}">${frAvatar(r.u, 28, (P.ctx.party.m || {})[r.u])}<span>${i === 0 && r.net > 0 ? "👑 " : ""}${gmName(P.ctx, r.u)}</span><span>${esc(pkSigned(r.net, cfg))}${r.buys > 1 ? ` <small>(${r.buys} buy-ins)</small>` : ""}</span></li>`).join("")}</ol>
    <p class="note">${P.local ? "Practice against bots: it doesn’t count on the leaderboard." : "Play tokens: nobody owes anybody anything."}</p></div>
    ${P.local ? "" : `<div class="pk-panel" id="pkBoard">${pkBoardHTML(uids, P.ctx)}</div>`}</div>`;
}
const pkTable = a => pkSend({a}, `table:${a}:${Date.now()}`);
const pkSndToggle = () => { lsSet("pk-snd", !pkSndOn()); pkAudioWake(); if (PK) PK.viewKey = ""; pkRender(); if (pkSndOn()) pkSnd("chip"); };
function pkBindTable(){
  const P = PK, box = P.box;
  const m = $("#pkMenu", box); if (m) m.onclick = e => { e.stopPropagation(); P.ui.menu = !P.ui.menu; pkRender(); };
  const sn = $("#pkSnd", box); if (sn) sn.onclick = e => { e.stopPropagation(); pkSndToggle(); };
  box.querySelectorAll("[data-pkm]").forEach(b => b.onclick = e => { e.stopPropagation(); pkMenu(b.dataset.pkm); });
  $("#pkView", box).onclick = P.ui.menu ? () => { P.ui.menu = false; pkRender(); } : null;        // a tap anywhere else closes the menu
  const dl = $("#pkDealer", box);
  if (dl) dl.onclick = e => {
    e.stopPropagation();
    const d = pkDealer(P.cfg);
    dl.classList.remove("hi"); void dl.offsetWidth; dl.classList.add("hi");
    toast(`${d[0]} ${d[1]} the ${d[2]} is dealing: ${d[3]}`);
  };
}
function pkMenu(w){
  const P = PK; P.ui.menu = false;
  if (w === "out"){ pkTable("out"); toast("You’ll sit out from the next hand"); }
  else if (w === "in") pkTable("in");
  else if (w === "board") pkShowBoard();
  else if (w === "snd"){ pkSndToggle(); return; }
  else if (w === "camoff" && typeof pkCamStop === "function"){ pkCamStop(true); P.viewKey = ""; }
  else if (w === "ranks") pkShowRanks();
  else if (w === "fair") pkShowFair();
  else if (w === "end") askConfirm("End the game after this hand? Everyone sees who’s up and who’s down.", "End the game").then(y => { if (y && PK) pkTable("end"); });
  pkRender();
}
// a move I tap, worked out from the hand as it is right now
function pkDo(a, x){
  const P = PK; if (!P || P.prev || !P.live) return;
  const H = P.live, s = H.s;
  if (!s || s.stage !== "bet" || s.toAct !== P.me || (a === "f" && !H.mine)) return;
  const e = pkDecide(s, P.me, a, x, H.mine); if (!e) return;
  P.ui.raise = false; P.pre = null;
  P.busy = pkActSig(s, H, s.tab, false);
  H.opt = {e:Object.assign({}, e, {u:P.me, t:pkNow()}), len:s.log.length, street:s.street, at:Date.now()};
  pkSend(e, `act:${s.street}:${s.log.length}`);
  pkUpdate();
}
function pkBindAct(){
  const P = PK, box = P.box, on = (id, f) => { const el = $("#" + id, box); if (el) el.onclick = f; };
  const mine = () => { const s = P.live && !P.prev ? P.live.s : null; return s && s.stage === "bet" && s.toAct === P.me ? s : null; };
  on("pkSit", () => pkTable("in"));
  on("pkIn", () => pkTable("in"));
  on("pkShow", () => { if (P.prev) pkSend({a:"sh"}, "show", P.prev.n); P.ui.hid = P.prev ? P.prev.n : 0; const b = $("#pkShow", box); if (b) b.disabled = true; pkRender(); });
  on("pkHide", () => { P.ui.hid = P.prev ? P.prev.n : 0; pkRender(); });
  on("pkFold", () => pkDo("f"));
  on("pkCall", () => { const s = mine(); if (s) pkDo(pkLegal(s, P.me).check ? "x" : "c"); });
  on("pkRaise", () => { const s = mine(); if (!s) return; P.ui.raise = true; P.ui.v = pkLegal(s, P.me).minTo; pkRender(); });
  on("pkBack", () => { P.ui.raise = false; pkRender(); });
  on("pkGo", () => pkDo("r", P.ui.v));
  on("pkAgain", pkAgain);
  on("pkTally", () => { closeDetail(); if (ui.view === "tools" && ui.sub === "friends-play") setTimeout(paintTally, 300); else location.hash = "#tools/friends-play"; });
  box.querySelectorAll("[data-pre]").forEach(b => b.onclick = () => {
    const s = P.live && P.live.s; if (!s || !pkPreOn(s)) return;
    const k = b.dataset.pre;
    P.pre = P.pre && P.pre.k === k ? null : {k, n:P.live.n, st:s.street, bet:s.curBet};
    pkRender();
  });
  box.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { P.quickSent = P.quickN; mmSend(P.ctx, "q" + b.dataset.q); pkRender(); });
  const r = $("#pkR", box); if (!r) return;
  // the slider lies along the raise board: the left end is the smallest raise, the right end is all in, and it moves slowly at
  // first (most raises are small) and quicker towards the end
  const lim = () => { const s = mine(); return s ? pkLegal(s, P.me) : null; };
  const frac = L => L.maxTo > L.minTo ? Math.sqrt((P.ui.v - L.minTo) / (L.maxTo - L.minTo)) : 1;
  const show = L => {
    const s = mine(); if (!s) return;
    r.style.setProperty("--f", frac(L).toFixed(4)); r.setAttribute("aria-valuenow", P.ui.v); r.setAttribute("aria-valuetext", pkAmt(P.ui.v, P.cfg));
    const a = $("#pkRamt", box); if (a) a.textContent = pkAmt(P.ui.v, P.cfg);
    const g = $("#pkGo", box); if (g){ g.textContent = pkGoLabel(s, L); g.setAttribute("aria-label", pkRaiseLabel(s, L)); }
    const rq = [...box.querySelectorAll("[data-rq]")], first = rq.findIndex(b => +b.dataset.rq === P.ui.v);
    rq.forEach((b, i) => b.setAttribute("aria-pressed", String(i === first)));
  };
  const setV = x => {
    const L = lim(); if (!L) return;
    let v = Math.round(x); if (v < L.maxTo) v = Math.round(v / PK_BB) * PK_BB;
    P.ui.v = Math.max(L.minTo, Math.min(L.maxTo, v));
    show(L);
  };
  // the knob runs 18 to 434 of the slider's 452 (the mockup's groove)
  const fromX = x => { const L = lim(), b = r.getBoundingClientRect(); if (!L) return 0; const pad = b.width * 18 / 452, f = Math.max(0, Math.min(1, (x - b.left - pad) / (b.width - 2 * pad))); return L.minTo + (L.maxTo - L.minTo) * f * f; };
  let last = 0;
  r.onpointerdown = e => { e.preventDefault(); try { r.setPointerCapture(e.pointerId); } catch(err){} setV(fromX(e.clientX)); };
  r.onpointermove = e => { if (!r.hasPointerCapture || !r.hasPointerCapture(e.pointerId)) return; setV(fromX(e.clientX)); const t = Date.now(); if (t - last > 70){ last = t; pkSnd("tick"); } };
  r.onkeydown = e => {
    const L = lim(); if (!L) return;
    const d = {ArrowUp:PK_BB, ArrowRight:PK_BB, ArrowDown:-PK_BB, ArrowLeft:-PK_BB, PageUp:PK_BB * 10, PageDown:-PK_BB * 10}[e.key];
    if (d){ e.preventDefault(); setV(P.ui.v + d); } else if (e.key === "Home"){ e.preventDefault(); setV(L.minTo); } else if (e.key === "End"){ e.preventDefault(); setV(L.maxTo); }
  };
  on("pkLess", () => { setV(P.ui.v - PK_BB); pkSnd("chip"); }); on("pkMore", () => { setV(P.ui.v + PK_BB); pkSnd("chip"); });
  box.querySelectorAll("[data-rq]").forEach(b => b.onclick = () => { setV(+b.dataset.rq); pkSnd("chip"); });
  const L0 = lim(); if (L0) show(L0);
}
// the Trip tally: a game played, won by whoever's furthest up at the end
function pkRecord(tab){
  const P = PK; if (!P || P.recorded || !tab.seats.includes(P.me)) return;
  P.recorded = true;
  const net = u => tab.stacks[u] - (tab.buys[u] || 1) * P.cfg.buy, top = Math.max(...tab.seats.map(net));
  gmRecord(P.ctx, GAMES.poker, {w:top > 0 ? tab.seats.filter(u => net(u) === top) : []});
}
// a new game with the same stakes, for whoever's still at the table (the host's phone clears the last game's hands)
function pkAgain(){
  const P = PK; if (!P) return;
  const ctx = P.ctx, cfg = P.cfg, k = P.k, tab = P.live ? P.live.s.tab : P.tab;
  let seats = tab.seats.filter(u => !tab.out[u]); if (seats.length < 2) seats = tab.seats.slice();
  seats = gmShuffle(seats).slice(0, PK_SEATS);
  pkStop(); gmCache = {};
  ctx.patch({k:k + 1, s:{p:seats, c:Object.assign({}, cfg, {seats, b0:gmRand(seats.length), t:ctx.local ? Date.now() : {".sv":"timestamp"}})}});
}

/* ---------- help: what beats what, and how the dealing stays fair ---------- */
function pkOverlay(html){
  const sh = $("#sheetRoot .sheet"); if (!sh) return;
  const old = $("#gmRules"); if (old) old.remove();
  sh.insertAdjacentHTML("beforeend", `<div class="gm-rules" id="gmRules"><div class="gm-rcard pk-help">${html}<button class="btn primary wide" type="button" id="gmRulesOk">Got it</button></div></div>`);
  $("#gmRulesOk").onclick = () => $("#gmRules").remove();
}
function pkShowRanks(){
  const ex = [["Royal flush", "Ah Kh Qh Jh Th"], ["Straight flush", "9s 8s 7s 6s 5s"], ["Four of a kind", "Qc Qd Qh Qs 4d"], ["Full house", "Kc Kd Ks 7h 7c"], ["Flush", "Ad Jd 8d 6d 2d"],
    ["Straight", "Tc 9d 8h 7s 6c"], ["Three of a kind", "7c 7d 7h Ks 2c"], ["Two pair", "Jc Jh 4s 4d Ac"], ["Pair", "Tc Ts Kd 8c 3h"], ["High card", "Ah Jd 8s 6c 3d"]];
  const card = t => pkCardHTML("23456789TJQKA".indexOf(t[0]) * 4 + "cdhs".indexOf(t[1]), "sm");
  pkOverlay(`<h3>What beats what</h3><p class="note">Best at the top. Your hand is the best five cards from your two and the five in the middle.</p>
    <ol class="pk-ranks">${ex.map(([n, cs]) => `<li><b>${n}</b><span>${cs.split(" ").map(card).join("")}</span></li>`).join("")}</ol>`);
}
function pkShowFair(){
  pkOverlay(`<h3>How the dealing stays fair</h3><ol>
    <li>Every phone at the table shuffles the deck in turn, with its own secret. Nobody knows the order unless every phone tells.</li>
    <li>The cards are locked with all your keys at once. Your two cards open only on your phone; the ones in the middle open for everyone at the same moment.</li>
    <li>Not the app, not the database, not even the developer can see a card that isn’t yours, or choose what anyone gets.</li>
    <li>After every hand, each phone checks every other phone’s shuffle and keys. A phone that cheated is named and loses what it put in.</li>
    <li>Run out of time and you’re checked or folded. A phone that goes quiet in the middle of a hand loses what it had put in, so going quiet never saves a losing hand.</li></ol>`);
}

/* ---------- the running leaderboard: everyone's tokens up or down over every game (pkboard/{uid}/{pid_k}) ---------- */
let pkBoardCache = {at:0, data:{}, busy:false};
const pkBoardTotals = data => Object.fromEntries(Object.entries(data || {}).map(([u, gs]) => {
  const list = Object.values(gs || {}).filter(g => g && typeof g.n === "number");
  return [u, {n:list.reduce((a, g) => a + g.n, 0), g:list.length}];
}));
// the people at this game, then any friends who've played
function pkBoardRows(uids, ctx, data){
  const tot = pkBoardTotals(data), friends = Object.keys(frState().list || {});
  const who = [...new Set(uids.concat(friends.filter(u => tot[u])))];
  return who.map(u => ({u, n:(tot[u] || {}).n || 0, g:(tot[u] || {}).g || 0, name:gmName(ctx, u), nm:(ctx.party.m || {})[u]})).sort((a, b) => b.n - a.n || b.g - a.g);
}
function pkBoardHTML(uids, ctx, data = pkBoardCache.data){
  const rows = pkBoardRows(uids, ctx, data), top = rows.length && rows[0].n > 0 ? rows[0].n : null;
  return `<div class="pk-lb"><b class="pk-lbh">🏆 Leaderboard <small>every game, all time</small></b><ol>${rows.map(r => `<li class="${r.n > 0 ? "up" : r.n < 0 ? "down" : ""}">${frAvatar(r.u, 28, r.nm)}<span>${r.n === top ? "👑 " : ""}${r.name}</span><small>${r.g} game${r.g === 1 ? "" : "s"}</small><b>${esc(pkSigned(r.n))}</b></li>`).join("")}</ol></div>`;
}
async function pkBoardLoad(uids, ctx, force){
  if (pkBoardCache.busy || (!force && Date.now() - pkBoardCache.at < 30e3)) return;
  pkBoardCache.busy = true;
  try { pkBoardCache.data = await frDb("GET", "pkboard") || {}; pkBoardCache.at = Date.now(); } catch(e){}
  pkBoardCache.busy = false;
  const el = document.getElementById("pkBoard"); if (el) el.innerHTML = pkBoardHTML(uids, ctx);
}
// after every hand, this phone's own line: tokens up or down in this game so far
function pkBoardSave(tab){
  const P = PK; if (!P || !tab.seats.includes(P.me)) return;
  const n = Math.round((tab.stacks[P.me] - (tab.buys[P.me] || 1) * P.cfg.buy) * pkTok(P.cfg)), g = `${P.pid}_${P.k}`;
  if (P.boardN === n) return;
  P.boardN = n;
  const mine = pkBoardCache.data[P.me] || (pkBoardCache.data[P.me] = {}); mine[g] = {n, t:Date.now()};
  frDb("PUT", `pkboard/${P.me}/${g}`, {n, t:{".sv":"timestamp"}}).catch(() => { P.boardN = null; });
}
function pkShowBoard(){
  const P = PK; if (!P) return;
  const uids = Object.keys(P.ctx.party.m || {});
  pkOverlay(`<div id="pkBoard">${pkBoardHTML(uids, P.ctx)}</div>`);
  pkBoardLoad(uids, P.ctx, true);
}

/* ---------- sounds: made on the phone (Web Audio), nothing to download; the speaker button turns them off ---------- */
let pkAC = null;
const pkSndOn = () => lsGet("pk-snd", true) !== false;
function pkAudio(){
  if (pkAC) return pkAC;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  try { pkAC = new AC(); } catch(e){ return null; }
  return pkAC;
}
// iPhones only allow sound after a tap: the first tap on the table wakes it up
function pkAudioWake(){ const a = pkAudio(); if (a && a.state === "suspended") a.resume().catch(() => {}); }
function pkTone(a, t, f, d, type = "sine", g = 0.18, f2){
  const o = a.createOscillator(), v = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(v).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
}
function pkNoise(a, t, d, hp = 2000, g = 0.25){
  const n = Math.max(1, Math.floor(a.sampleRate * d)), b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), v = a.createGain();
  src.buffer = b; f.type = "highpass"; f.frequency.value = hp; v.gain.value = g;
  src.connect(f).connect(v).connect(a.destination); src.start(t);
}
// kind: deal (a card flicked), chip, check (two knocks on the wood), fold (a swish), turn (your go), tick (time running out), win, allin
function pkSnd(kind, delay = 0){
  if (!pkSndOn()) return;
  const a = pkAudio(); if (!a || a.state !== "running") return;
  const t = a.currentTime + delay;
  if (kind === "deal") pkNoise(a, t, 0.06, 3500, 0.22);
  else if (kind === "chip"){ pkTone(a, t, 2400, 0.05, "triangle", 0.12); pkTone(a, t + 0.045, 3100, 0.05, "triangle", 0.09); pkNoise(a, t, 0.03, 5000, 0.1); }
  else if (kind === "check"){ pkTone(a, t, 180, 0.07, "sine", 0.35); pkTone(a, t + 0.13, 170, 0.07, "sine", 0.3); }
  else if (kind === "fold") pkNoise(a, t, 0.22, 900, 0.16);
  else if (kind === "turn"){ pkTone(a, t, 880, 0.14, "sine", 0.16); pkTone(a, t + 0.12, 1320, 0.2, "sine", 0.14); }
  else if (kind === "tick") pkTone(a, t, 1500, 0.04, "square", 0.05);
  else if (kind === "allin"){ pkTone(a, t, 220, 0.5, "sawtooth", 0.08, 440); pkTone(a, t + 0.05, 330, 0.5, "sawtooth", 0.06, 660); }
  else if (kind === "win"){ [523, 659, 784, 1047].forEach((f, i) => pkTone(a, t + i * 0.09, f, 0.25, "triangle", 0.15)); for (let i = 0; i < 6; i++) pkSnd("chip", delay + 0.4 + i * 0.06); }
}

/* ---------- the beach look: the whole game sheet becomes a jungle beach (only while poker is open) ---------- */
function pkBeach(box){
  const sh = box && box.closest(".sheet"); if (sh) sh.classList.add("pk-beach");
}

/* ---------- before the game: the host picks the buy-in ---------- */
function pkLobby(box, ctx){
  const party = ctx.party, me = ctx.me, host = party.h === me, joined = Object.keys(party.j || {}).filter(u => party.m[u]);
  const c = gmCache.pk || (gmCache.pk = {buy:100, rb:true, own:null});
  const sb = PK_SB, cfg = {sb}, buy = c.own != null ? pkBuyChips(c.own, sb) : c.buy * PK_BB, dl = pkDealer({dl:S.country});
  pkBeach(box);
  box.innerHTML = `<div class="gm-lobby pk-lobby"><div class="pk-panel">${Object.keys(party.m).map(u => `<div class="fr-row">${frAvatar(u, 36, party.m[u])}<div><b>${gmName(ctx, u)}</b><div class="note">${joined.includes(u) ? "At the table" : "Invited, not opened it yet"}</div></div>${joined.includes(u) ? icon("check", "i s") : ""}</div>`).join("")}</div>
    ${host ? `<div class="pk-set pk-panel">
      <p class="pk-dlnote"><span aria-hidden="true">${dl[0]}</span> Dealing: ${esc(dl[1])} the ${esc(dl[2])}</p>
      <div class="field"><span>Everyone starts with (blinds ${esc(pkAmt(1, cfg))} and ${esc(pkAmt(2, cfg))})</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${c.own == null && b === c.buy}">${esc(pkAmt(b * PK_BB, cfg))}</button>`).join("")}<button class="chip" type="button" id="pkOwn" aria-pressed="${c.own != null}">Your own amount</button></div>
        ${c.own != null ? `<label class="pk-own"><b>${PK_TOKEN}</b><input type="number" inputmode="numeric" id="pkOwnV" min="0" step="any" value="${c.own || ""}" placeholder="${esc(fmtNum(PK_BUYS[1] * PK_BB * sb))}" aria-label="How many tokens everyone starts with"></label>
        <p class="note" id="pkOwnN">${esc(pkBuyNote(c.own, sb))}</p>` : ""}</div>
      <button class="switch" type="button" id="pkRb" aria-pressed="${c.rb}"><i></i>Buy back in when you run out</button>
      <p class="note" id="pkSum">${esc(pkAmt(buy, cfg))} of tokens each. Play tokens: nobody pays anyone anything.</p></div>` : ""}
    <div class="pk-panel" id="pkBoard">${pkBoardHTML(Object.keys(party.m), ctx)}</div>
    <p class="note pk-wait">${host ? (joined.length >= 2 ? "Deal when everyone’s here (late arrivals can take a seat)." : "Waiting for someone to open their invite (a popup when their app is open).") : "Waiting for the host to deal…"}</p>
    ${host ? `<button class="btn primary wide pk-wood go" type="button" id="pkDeal" ${joined.length >= 2 ? "" : "disabled"}>Deal${joined.length >= 2 ? ` (${Math.min(joined.length, PK_SEATS)} players)` : ""}</button>` : ""}</div>`;
  pkBoardLoad(Object.keys(party.m), ctx);
  if (!host) return;
  box.querySelectorAll("[data-pkb]").forEach(b => b.onclick = () => { c.buy = +b.dataset.pkb; c.own = null; pkLobby(box, ctx); });
  $("#pkOwn").onclick = () => { if (c.own == null){ c.own = ""; pkLobby(box, ctx); const i = $("#pkOwnV"); if (i) i.focus(); } };
  const own = $("#pkOwnV");
  if (own) own.oninput = () => {
    c.own = own.value;
    const chips = pkBuyChips(c.own, sb), sum = $("#pkSum", box);
    $("#pkOwnN").textContent = pkBuyNote(c.own, sb);
    if (sum) sum.textContent = `${pkAmt(chips, cfg)} of tokens each. Play tokens: nobody pays anyone anything.`;
  };
  $("#pkRb").onclick = () => { c.rb = !c.rb; $("#pkRb").setAttribute("aria-pressed", c.rb); };
  $("#pkDeal").onclick = () => {
    const seats = gmShuffle(joined).slice(0, PK_SEATS);
    const buy = c.own != null ? pkBuyChips(c.own, sb) : c.buy * PK_BB;        // what's typed now
    ctx.set("s", {p:seats, c:{host:me, cur:"TOK", sb, dl:PK_DEALERS[S.country] ? S.country : "TH", buy, rb:c.rb, seats, b0:gmRand(seats.length), t:{".sv":"timestamp"}, pv:PK_PV}});
  };
}
// the game screen: the lobby until the host deals, then the table
function paintPoker(box, ctx, s){
  const k = ctx.party.k || 1, cfg = s && s.c;
  pkBeach(box);
  if (!cfg || typeof cfg !== "object"){ pkStop(); pkLobby(box, ctx); return; }
  if (cfg.pv !== PK_PV){ pkStop(); box.innerHTML = `<p class="note gm-c">This game was started on a different version of the app. Close the app and open it again (twice) on every phone, then start a new game.</p>`; return; }
  if (typeof cfg.t !== "number"){ box.innerHTML = `<div class="pk-load">${pkDeckAnim()}<p class="note">Setting up the table…</p></div>`; if (PK) PK.built = false; return; }
  const key = JSON.stringify(cfg);
  if (!PK || PK.pid !== ctx.pid || PK.k !== k || PK.cfgKey !== key){ pkBoot(ctx, k, cfg); PK.cfgKey = key; }
  PK.ctx = ctx;
  if (PK.box !== box){ PK.box = box; PK.built = false; }
  pkRender();
}
