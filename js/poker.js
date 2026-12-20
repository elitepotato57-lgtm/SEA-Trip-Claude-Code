/* ============================================================
   Poker (Texas Hold'em, no limit) in Friends › Play: the table on screen, talking to Firebase, play tokens, a beach table.
   The rules and the fair dealing are in js/poker-core.js (tested in tests/poker.js).
   Firebase (rules in firebase/database.rules.json):
     parties/{pid}.s  {p:[uid…], c:{host, cur:"TOK", sb:5, dl: the host's country, buy, rb, seats, b0, t, pv}}   what the host picked (Play again: a new game k)
     poker/{pid}/{k}/h/{n}/{id}  hand n of game k: one entry for each thing a phone did, {u, a, t: the database's clock, …}.
                                 Each phone adds only its own entries and nothing is ever changed, so no phone can rewrite a hand.
     poker/{pid}/{k}/t/{uid}     {n, tab}: the table after the last hand this phone finished, so a phone that was away catches up fast.
   The chips are play tokens (blinds of 5 and 10; Dylan, 19 Dec 2026): nothing is paid or owed, and Split costs never sees it.
     pkboard/{uid}/{pid_k}       {n: tokens up or down in that game, t}: the running leaderboard (each phone writes its own).
   Hands are followed with the database's event stream; between events only entries newer than the last one seen are asked for (a hand's log is 10-45 KB, mostly the shuffles).
   ============================================================ */
// play tokens, not money (Dylan, 19 Dec 2026): blinds of 5 and 10 tokens; chips are counted in small blinds inside the game.
// Amounts are plain numbers: the wooden chips beside them say they're tokens (the old 🪙 went on 20 Dec 2026)
const PK_SB = 5;
// the buy-in, in big blinds: 500 up to 250,000 tokens (Dylan, 20 Dec 2026)
const PK_BUYS = [50, 100, 200, 500, 1000, 2500, 5000, 10000, 25000];
// a buy-in typed in tokens: in chips (small blinds), from 10 to 25,000 big blinds (100 to 250,000 tokens); nothing typed yet is 100
const PK_BUY_MIN = 10, PK_BUY_MAX = 25000;
const pkNum = v => parseFloat(String(v == null ? "" : v).replace(/[, ]/g, ""));
function pkBuyChips(v, sb = PK_SB){
  const x = pkNum(v);
  if (!(x > 0)) return PK_BUYS[1] * PK_BB;
  return Math.max(PK_BUY_MIN * PK_BB, Math.min(PK_BUY_MAX * PK_BB, Math.round(x / sb)));
}
function pkBuyNote(v, sb = PK_SB){
  const x = pkNum(v), cfg = {sb}, chips = pkBuyChips(v, sb);
  if (!(x > 0)) return `Type any amount from ${pkAmt(PK_BUY_MIN * PK_BB, cfg)} to ${pkAmt(PK_BUY_MAX * PK_BB, cfg)} tokens.`;
  if (x < PK_BUY_MIN * PK_BB * sb) return `The least is ${pkAmt(chips, cfg)} tokens.`;
  if (x > PK_BUY_MAX * PK_BB * sb) return `The most is ${pkAmt(chips, cfg)} tokens.`;
  return `${pkAmt(chips, cfg)} tokens: that’s ${fmtNum(Math.round(chips / PK_BB * 10) / 10)} big blinds.`;
}
const pkTok = (cfg) => Math.round(cfg && cfg.sb || PK_SB);
const pkAmt = (chips, cfg) => fmtNum(Math.round(chips * pkTok(cfg)));
// on the table itself (seats, bets, the pot) amounts are short, 995k, 1.25M, so they fit round the table;
// the buttons, your own stack and the results say them in full
function pkShortNum(v){
  const a = Math.abs(v); if (a < 1e4) return fmtNum(v);
  const three = x => { const d = Math.max(0, 3 - String(Math.floor(x)).length); return Math.round((x + 1e-9) * 10 ** d) / 10 ** d; };   // 3 figures
  let n = three(a / 1e3), u = "k";
  if (n >= 1000){ n = three(a / 1e6); u = "M"; }
  return (v < 0 ? "-" : "") + n + u;
}
const pkAmtS = (chips, cfg) => pkShortNum(Math.round(chips * pkTok(cfg)));
const pkSigned = (t, cfg = {sb:1}) => (t > 0 ? "+" : t < 0 ? "−" : "") + fmtNum(Math.abs(Math.round(t * pkTok(cfg))));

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
  clearInterval(P.timer); clearTimeout(P.poseT); clearTimeout(P.botWake);
  pkAmbience(false); pkFxStop();
  [P.live, P.prev].forEach(H => { if (H && H.stop) H.stop(); });
}
function pkBoot(ctx, k, cfg){
  pkStop();
  PK = {pid:ctx.pid, k, cfg:Object.assign({}, cfg, {seats:gmArr(cfg.seats)}), me:ctx.me, ctx, box:null, built:false, actSig:"",
    n:1, tab:null, live:null, prev:null, showUntil:0, sent:{}, pend:{}, clock:{off:0, rt:Infinity, at:0, seen:-Infinity},
    fx:new Map(), ui:{raise:false, v:0, menu:false, added:0}, busy:"", loading:true, msg:"", recorded:false, ticks:0, timer:0, warned:false,
    shufOff:Math.floor(Math.random() * PK_SHUFS.length)};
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
    P.showUntil = Date.now() + (!shown ? 0 : s.res && s.res.showdown ? 7500 : 4800);
    const n = H.n + 1, next = s.next;
    pkSave(n, next);
    if (!P.local){ if (pkGameOver(next, P.cfg)) pkRecord(next); pkBoardSave(next); } else pkTallySave(next);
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
  if (P.left || !H.loaded || !s || s.over || pkGameOver(H.tab, P.cfg)) return;
  // the secrets for this hand are made just before it starts (and kept, in case the app is closed mid-hand)
  if (!H.mine && ((s.stage === "wait" && s.dealIn.length >= 2 && s.dealIn.includes(me)) || (s.stage === "keys" && s.parts.includes(me) && !s.keys[me]))) H.mine = pkSecrets(H.n, true);
  // this phone lost its secrets for the hand (or another copy of the app made different ones): it can't play it, so it folds
  if (s.parts.includes(me) && s.keys[me] && !s.quit[me] && (!H.mine || ecPack([s.keys[me]]) !== H.mine.pub.Y)){
    const first = !P.sent[H.n + ":lost"];
    pkSend({a:"q"}, "lost");
    if (first) toast("This phone lost its cards for this hand, so it folded. You’re dealt back in next hand.");
    return;
  }
  // there's no sitting out (Dylan, 20 Dec 2026): a phone that was away (it left the table, or went quiet) is back in by itself
  if (s.tab.seats.includes(me) && !s.tab.end && pkAway(H, me)) pkSend({a:"in"}, "back");
  if ((s.stage === "shuffle" || s.stage === "deal") && (P.sent[`${H.n}:auto:${s.stage === "shuffle" ? "s" : "d"}`] || 0) > Date.now()) return;      // sent already: don't work it out again
  let m = null;
  try { m = pkMyMove(s, me, H.mine, H.ck); } catch(e){ console.error(e); }
  if (m) pkSend(m, "auto:" + m.a + (m.r || ""));
}
// this phone is away from the next hand (the table says so, or it left mid-hand) and hasn't said it's back since
function pkAway(H, me){
  let last = H.s.tab.out[me] ? "out" : "";
  for (const [, e] of pkSort(H.entries)) if (e.u === me && (e.a === "in" || e.a === "out" || e.a === "q")) last = e.a;
  return last === "out" || last === "q";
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
  // the bots would shuffle in a blink, so they wait until she's been seen shuffling: on the first hand after her good luck, on
  // the others once the last hand has been on screen (she clears up and starts shuffling then) and a moment more
  const hold = P.botHold || (P.botHold = {});
  if (!hold[n] && (s.stage === "keys" || s.stage === "shuffle")) hold[n] = n === 1 ? Date.now() + 3600 : Math.max(Date.now(), P.showUntil || 0) + 1500;
  for (const b of P.bots){
    if (!(s.dealIn.includes(b) || s.parts.includes(b))) continue;
    if (s.stage === "shuffle" && s.waitFor[0] === b && Date.now() < (hold[n] || 0)){
      if (!P.botWake) P.botWake = setTimeout(() => { P.botWake = 0; if (PK === P) pkBots(); }, hold[n] - Date.now() + 30);
      continue;
    }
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
      }, 1300 + Math.random() * 1200);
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
    pkLob(box, true); pkFit(box);
    box.innerHTML = `<div class="gm-lobby pk-lobby"><div class="pk-set pk-panel">
      <div class="field"><span>How many bots</span><div class="flags">${[1, 2, 3, 4, 5].map(b => `<button class="chip" type="button" data-pkn="${b}" aria-pressed="${b === c.bots}">${b}</button>`).join("")}</div></div>
      <div class="field"><span>Everyone starts with (tokens; blinds ${esc(pkAmt(1, cfg))} and ${esc(pkAmt(2, cfg))})</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${b === c.buy}">${PK_TK}${esc(pkAmt(b * PK_BB, cfg))}</button>`).join("")}</div></div>
      <p class="note">The bots bet with good hands, call when the price is right and bluff now and then. Practice games count on the practice tally below, not the leaderboard.</p></div>
      <button class="btn primary wide pk-wood go" type="button" id="pkDeal">Deal (${c.bots + 1} players)</button>
      <div class="pk-panel">${pkTallyLocalHTML()}</div></div>`;
    box.querySelectorAll("[data-pkn]").forEach(b => b.onclick = () => { c.bots = +b.dataset.pkn; setup(); });
    box.querySelectorAll("[data-pkb]").forEach(b => b.onclick = () => { c.buy = +b.dataset.pkb; setup(); });
    $("#pkDeal").onclick = () => { lsSet("pk-bots", c); deal(); };
  };
  const deal = () => {
    const me = (typeof frMyId === "function" && frMyId()) || "me", m = {[me]:frState().name || "Me"};
    PK_BOT_NAMES.slice(0, c.bots).forEach((n, i) => m["bot" + (i + 1)] = n);
    const seats = gmShuffle(Object.keys(m));
    let party = {g:"poker", h:me, m, k:1, s:{p:seats, c:{host:me, cur:"TOK", sb:PK_SB, dl:S.country || "TH", buy:c.buy * PK_BB, rb:true, seats, b0:gmRand(seats.length), t:Date.now(), pv:PK_PV}}};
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

// leaving the table (the X, then Leave): fold now if in a hand; you're away until you open the table again
const pkPlaying = () => !!(PK && !PK.loading && PK.live && PK.live.s && PK.live.s.tab.seats.includes(PK.me) && !pkGameOver(PK.live.s.tab, PK.cfg));
function pkLeaving(){
  const P = PK; if (!pkPlaying()) return;
  const H = P.live, s = H.s, me = P.me;
  P.left = true;                // nothing more goes out from this phone (not even "back in") while the table closes
  if (s.parts.includes(me) && !s.over && !s.quit[me]) pkSend(Object.assign({a:"q"}, H.mine ? {x:pkScalarHex(H.mine.x), sd:pkB64(H.mine.sd)} : {}), "quit");
  else if (!s.tab.out[me]) pkSend({a:"out"}, "quit");
}

/* ---------- drawing the table ---------- */
// The table is Dylan's three mockups (19 Dec 2026), moved further down with the dealer girl opposite you (20 Dec 2026). The
// pictures (img/poker/, made by tools/poker-art.py, poker-dealer.py, poker-chips.py, poker-deck.py and poker-changs.py) are the background,
// and everything that changes goes on top in the mockups' own pixels (756 across; the CSS makes --u one of them on this phone).
// The jungle and the bar are fixed to the top of the screen and the tray (your cards and the buttons) to the bottom; the table
// sits just above the tray, --dy further down than the mockups have it (at least 150), with sand between.
/* The table is updated in place (Dylan, 20 Dec 2026: "when a play is made the whole screen jitters"): rebuilding it all after every
   move made the phone repaint every picture on the screen at once. pkPatch keeps every element that's still there (its pictures,
   its running animations, a face on camera) and only changes what's different. Elements are matched by data-k where given, else
   by tag and first class, in order; something with a new data-k is a new element (so its animation plays from the start). An
   element that's kept keeps its own animation-delay, as its animation is already running from when it was made. */
const pkKey = n => n.nodeType === 1 ? n.tagName + "|" + (n.getAttribute("data-k") || n.classList[0] || "") : "#" + n.nodeType;
const pkNoDelay = st => (st || "").replace(/;?\s*animation-delay:\s*-?[\d.]+s/g, "");
function pkPatch(root, html){
  const t = document.createElement("template"); t.innerHTML = html;
  pkPatchKids(root, t.content);
}
function pkPatchKids(a, b){
  let o = a.firstChild;
  for (let n = b.firstChild; n;){
    const next = n.nextSibling, k = pkKey(n);
    let m = o; while (m && pkKey(m) !== k) m = m.nextSibling;
    if (m){
      while (o !== m){ const gone = o; o = o.nextSibling; pkGone(gone); }       // what's no longer there
      pkPatchNode(m, n); o = m.nextSibling;
    } else a.insertBefore(n, o);                                                 // something new
    n = next;
  }
  while (o){ const gone = o; o = o.nextSibling; pkGone(gone); }
}
// a face on camera (put in its seat by pkCamPlace) stays
const pkGone = n => { if (n.tagName !== "VIDEO") n.remove(); };
function pkPatchNode(a, b){
  if (a.nodeType !== 1){ if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  for (const at of [...b.attributes]){
    const old = a.getAttribute(at.name);
    if (old === at.value) continue;
    if (at.name === "style"){
      if (pkNoDelay(old) === pkNoDelay(at.value)) continue;                     // only the clock moved on
      const d = (old || "").match(/animation-delay:\s*-?[\d.]+s/);
      a.setAttribute("style", d && /animation-delay/.test(at.value) ? pkNoDelay(at.value) + ";" + d[0] : at.value);
    } else a.setAttribute(at.name, at.value);
  }
  pkPatchKids(a, b);
}
const pkU = v => `calc(${Math.round(v * 10) / 10} * var(--u))`;
const PK_TRAY_Y = 994;                                                                // the mockups' row where the tray starts
/* The table is a little bigger where the phone has room (Dylan, 20 Dec 2026: "make the table slightly bigger to have more room"):
   up to 10% taller, growing upwards from its bottom edge at the tray (the dealer, who leans on the far rail, moves up with it),
   and up to 4% wider, as wide as it goes without its rim leaving the screen. PK_GROW is [wider, taller], worked out by pkFit from
   the size of the screen; everything on the table goes through pkMx / pkMy (the tray doesn't grow). */
let PK_GROW = [1, 1];
const PK_TK_BASE = 995;                                                               // the table's bottom edge, which stays put
const pkMx = x => 378 + (x - 378) * PK_GROW[0];
const pkMy = y => y >= PK_TRAY_Y ? y : PK_TK_BASE + (y - PK_TK_BASE) * PK_GROW[1];
function pkTkFor(w, h, lift = 0){
  const u = Math.min(w / 756, (h - lift) / 1494); if (!(u > 0)) return [1, 1];
  const dyU = Math.max(150, (h - lift) / u - 1344);                                  // the table's drop below the mockups
  // her hair is 75 mockup pixels below the top of her box; it stays at least 15 under the bar (264)
  const grow = Math.max(0, Math.min(65, dyU + 75 - 279));
  return [+(1 + 0.04 * grow / 65).toFixed(4), +(1 + grow / 654).toFixed(4)];
}
function pkFit(box){
  const sh = box && box.closest(".sheet"); if (!sh) return;
  PK_GROW = pkTkFor(sh.clientWidth, sh.clientHeight);                                 // (the home line's few pixels don't matter here)
  sh.style.setProperty("--tkx", PK_GROW[0]); sh.style.setProperty("--tky", PK_GROW[1]);
}
const pkY = v => `calc(${Math.round(pkMy(v) * 10) / 10} * var(--u) + var(--dy))`;    // a place on the table (or in the tray, seen from it)
const pkXY = (x, y) => [pkU(y >= PK_TRAY_Y ? x : pkMx(x)), pkY(y)];
const pkAt = (x, y) => { const [l, t] = pkXY(x, y); return `left:${l};top:${t}`; };
const pkTA = (x, y) => `left:${pkU(x)};top:${pkU(y - PK_TRAY_Y)}`;                   // a place in the tray
const PK_SLOTS = [226, 302, 378, 454, 530], PK_BOARD_Y = 602.5;                      // the five holes in the sand for the cards
// the holes are drawn in perspective, so the outer ones lean out: a card in hole i leans by this much (degrees; measured)
const PK_SLOT_K = 0.00104;                                                                   // how far the holes lean out, per mockup pixel from the middle
const pkSlotSkew = i => +(Math.atan((PK_SLOTS[i] - 378) * PK_SLOT_K * PK_GROW[0] / PK_GROW[1]) * 180 / Math.PI).toFixed(2);
const PK_DEAL = [378, 352], PK_POT = [378, 468], PK_MYBET = [378, 838], PK_PLACE = [378, 690], PK_MSG = [378, 772];
const PK_TALLY = [668, 246];                                            // the running tally's sign, on the sand right of the dealer
const PK_MINE = [[189, 1104], [322, 1105]], PK_MYFACE = [448, 1115], PK_MYSTACK = [570, 1115];
// where the others sit (the middle of the face), going round to my left (I'm at the bottom, the dealer at the top), then where
// their bet goes; with more people the seats and bets are smaller (PK_SEAT_SCALE). Found by laying out every seat with its cards,
// plate, label and a bet of 9,999 and moving them until nothing covers anything (20 Dec 2026); from 5 others the bets may cover
// the town's name. With 8 at the table and you watching, the eighth sits at the bottom right.
const PK_SPOTS = [[],
  [[92, 640, 215, 535]],
  [[92, 640, 215, 535], [664, 640, 540, 535]],
  [[92, 640, 225, 820], [160, 405, 320, 525], [664, 640, 540, 535]],
  [[92, 660, 215, 820], [160, 405, 305, 525], [596, 405, 450, 525], [664, 660, 540, 820]],
  [[88, 800, 240, 725], [95, 620, 250, 665], [160, 405, 305, 525], [596, 405, 455, 525], [661, 620, 615, 775]],
  [[88, 800, 240, 725], [95, 620, 250, 665], [160, 405, 305, 525], [596, 405, 455, 525], [661, 620, 505, 665], [668, 800, 520, 725]],
  [[230, 905, 235, 830], [88, 790, 230, 725], [95, 615, 240, 665], [160, 405, 295, 525], [596, 405, 460, 525], [661, 615, 515, 665], [668, 790, 525, 725]],
  [[230, 905, 235, 830], [88, 790, 230, 725], [95, 615, 240, 665], [160, 405, 295, 525], [596, 405, 460, 525], [661, 615, 515, 665], [668, 790, 525, 725], [526, 905, 521, 830]]];
const PK_SEAT_SCALE = [1, 1, 1, 1, .92, .9, .9, .86, .8];
// where the WINNER ribbon hangs: under the dealer's hands if it covers nobody there but the winners, else lower down the felt,
// else over the rail at the bottom; if every place covers someone, the one that covers fewest. The ribbon is its board (with
// the WINNER tab on top) and a tail each side; a seat is its face, plate and label.
const PK_WIN_Y = [474, 772, 900];
function pkWinRects(y, w){ return [[378 - w / 2, y - 68, 378 + w / 2, y + 48], [378 - w / 2 - 30, y - 18, 378 + w / 2 + 30, y + 42]]; }
function pkSeatHit([x, y], ss, rects){
  const a = [x - 78 * ss, y - 66 * ss, x + 78 * ss, y + 144 * ss];
  return rects.some(r => a[0] < r[2] && a[2] > r[0] && a[1] < r[3] && a[3] > r[1]);
}
function pkWinY(spots, ss, won){
  const hits = PK_WIN_Y.map(y => spots.filter((p, i) => !won(i) && pkSeatHit(p, ss, pkWinRects(y, 400))).length);
  const free = hits.indexOf(0);
  return PK_WIN_Y[free >= 0 ? free : hits.indexOf(Math.min(...hits))];
}
// cards: Dylan's "Tropical Driftwood & Tattoo" set (tools/poker-deck.py: img/poker/card.webp, card-wear.webp over the ink, suits.webp,
// courts.webp, back.webp), the rank in Cinzel and a small suit in the top corner, the same upside down at the bottom, the sheet's
// carved suit in the middle (bigger on an ace); the jack, queen and king are its figures. Crimson hearts, amber diamonds.
// flip: the card is turned over as it lands (the animation-delay for it), from its back to its face
const pkSuitRed = c => (c & 3) === 1 || (c & 3) === 2;
const PK_SUITC = "cdhs";
function pkCardHTML(c, cls = "", st = "", flip = "", key = ""){
  const at = (key ? ` data-k="${key}"` : "") + (st ? ` style="${st}"` : "");
  if (c == null || c < 0) return `<span class="pk-c back ${cls}"${at} role="img" aria-label="A card, face down"></span>`;
  const r = c >> 2, su = PK_SUITC[c & 3], court = r >= 9 && r <= 11, ix = `<b class="pk-ix">${pkRankTxt(c)}<i class="pk-su ${su}"></i></b>`;
  const face = `<span class="pk-cf${court ? " ct" : r === 12 ? " ace" : ""}"${court ? ` style="--ct:${r - 9}"` : ""}>${ix}${court ? "" : `<em class="pk-pip ${su}"></em>`}${ix.replace("pk-ix", "pk-ix bt")}</span>`;
  return `<span class="pk-c${pkSuitRed(c) ? " red" : ""}${su === "d" ? " di" : ""}${flip ? " flip" : ""} ${cls}"${at} role="img" aria-label="${esc(pkCardName(c))}"><span class="pk-cw"${flip ? ` style="${flip}"` : ""}>${face}${flip ? `<span class="pk-cbk"></span>` : ""}</span></span>`;
}
const pkDeckAnim = () => `<div class="pk-shuf" aria-hidden="true">${pkCardHTML(null)}${pkCardHTML(null)}${pkCardHTML(null)}</div>`;
// a face: the photo in a wooden ring, or the first letter of the name on a wooden disc (as in the mockups)
const pkPic = u => (frState().list[u] || {}).pic || (typeof frPhotos === "object" && frPhotos ? frPhotos[u] : "") || "";
const pkInitial = n => (String(n || "?").trim()[0] || "?").toUpperCase();
const pkFace = (u, name) => { const p = pkPic(u); return p ? `<img class="pk-ph" src="${esc(p)}" alt="">` : `<b class="pk-in" aria-hidden="true">${esc(pkInitial(name))}</b>`; };
/* ---------- the chips: Dylan's wooden chips with gold ornament (20 Dec 2026; img/poker/chips.webp face on, chips-lie.webp lying
   down, made by tools/poker-chips.py). Picture 0 is the blank one (the token sign), 1 to 14 are worth these many tokens. ---------- */
const PK_DENOMS = [5, 10, 25, 50, 100, 250, 500, 1e3, 5e3, 1e4, 25e3, 1e5, 25e4, 1e6];
// tokens as chips, the biggest first (at most `most`: what's left over is too small to see)
function pkChipList(tokens, most = 7){
  const out = []; let left = Math.round(tokens);
  for (let i = PK_DENOMS.length - 1; i >= 0 && out.length < most; i--) while (left >= PK_DENOMS[i] && out.length < most){ out.push(i + 1); left -= PK_DENOMS[i]; }
  return out;
}
// a stack of chips lying on the table (the list from the bottom up)
const pkStackOf = list => `<span class="pk-stk" style="height:${pkU(23.1 + (list.length - 1) * 2.81)}">${list.map((c, k) => `<i style="--c:${c};bottom:${pkU(k * 2.81)}"></i>`).join("")}</span>`;
// a bet: its chips in one stack, the biggest on top
const pkStackHTML = tokens => { const l = pkChipList(tokens); return l.length ? `<span class="pk-stks" aria-hidden="true">${pkStackOf(l.reverse())}</span>` : ""; };
// the pot: up to three stacks, a kind of chip in each (the biggest in the middle), growing with the pot
function pkPotPile(tokens){
  const stacks = [];
  for (const c of pkChipList(tokens, 21)){
    const top = stacks[stacks.length - 1];
    if (top && top.length < 7 && (top[0] === c || stacks.length >= 3)) top.push(c);
    else if (stacks.length < 3) stacks.push([c]);
  }
  if (!stacks.length) return "";
  const order = stacks.length === 3 ? [stacks[1], stacks[0], stacks[2]] : stacks;
  return `<span class="pk-pile" aria-hidden="true">${order.map(st => pkStackOf(st.reverse())).join("")}</span>`;
}
// a chip flying (on its own, turning over as it goes): its face both sides and its edge
const pkCoinHTML = c => `<b class="pk-coin" style="--c:${c}"><s></s><s></s></b>`;
const pkTopChip = tokens => pkChipList(tokens, 1)[0] || 1;
const PK_TK = `<i class="pk-tk" aria-hidden="true"></i>`;                            // the blank chip, as a token sign
const pkSayTxt = (e, cfg) => e.a === "f" ? "Fold" : e.a === "x" ? "Check" : e.a === "to" ? "Out of time" : e.a === "sb" ? (e.all ? "All in" : "Small blind")
  : e.a === "bb" ? (e.all ? "All in" : "Big blind") : e.all ? "All in" : e.a === "c" ? "Call" : e.a === "bet" ? "Bet" : e.a === "r" ? "Raise" : "";
// the colour of the label under a seat: teal for a check or a call (as in the mockups), orange for a bet or raise, red for all in
const pkSayKind = e => e.a === "to" ? "f" : e.a === "x" || e.a === "c" ? "x" : e.all ? "all" : e.a === "r" || e.a === "bet" ? "r" : "b";
const pkStreet = r => ["", "flop", "turn", "river"][r] || "";
// what someone just did, in words, over whose turn it is (Dylan, 20 Dec 2026: "easier to comprehend what's happening")
function pkDidTxt(e, nameOf, cfg){
  const me = e.u === PK.me, who = me ? "You" : nameOf(e.u), amt = v => PK_TK + esc(pkAmtS(v, cfg));
  if (e.a === "f") return `${who} folded`;
  if (e.a === "x") return `${who} checked`;
  if (e.a === "to") return `${who} ran out of time`;
  if (e.all) return `${who} ${me ? "are" : "is"} all in: ${amt(e.v)}`;
  if (e.a === "c") return `${who} called ${amt(e.v)}`;
  if (e.a === "bet") return `${who} bet ${amt(e.v)}`;
  if (e.a === "r") return `${who} raised to ${amt(e.v)}`;
  return "";
}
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
  if (ws.length === 1) return {t:"Winner", big:`${nameOf(ws[0])} win${ws[0] === me ? "" : "s"} ${PK_TK}${esc(pkAmt(tot[ws[0]], cfg))}!`, hand, me:ws[0] === me, many:list.length > 1};
  if (list.length === 1) return {t:"Split pot", big:`${ws.map(nameOf).join(" and ")} split ${PK_TK}${esc(pkAmt(list[0].amt, cfg))}`, hand, me:ws.includes(me)};
  return {t:"Winners", big:ws.map(w => `${nameOf(w)} ${PK_TK}${esc(pkAmtS(tot[w], cfg))}`).join(" · "), hand, me:ws.includes(me), many:true};
}
/* ---------- the dealer: a girl at the far end of the table, opposite you (Dylan's picture, 20 Dec 2026), in ten poses cut out by
   tools/poker-dealer.py: idle (hands folded), shuffle, deal, flop (hands flat after a card), win (arms wide), collect (pushing
   the chips), count (stacking them), think, clear (gathering the cards) and luck (palms together). Each pose's box is in her
   picture's own units (0.46 of a mockup pixel) from the middle of her hands on the table's far edge (377.5, 340.5); they're all
   on the page at once, and the one for what she's doing now shows. ---------- */
const PK_DLR_BOX = {idle:[-297, -586, 597, 651], shuffle:[-288, -583, 595, 617], deal:[-292, -585, 595, 715], flop:[-286, -581, 596, 666], win:[-489, -588, 980, 593],
  collect:[-289, -586, 602, 714], count:[-304, -581, 635, 692], think:[-213, -581, 522, 626], clear:[-284, -582, 585, 697], luck:[-249, -593, 527, 598]};
const PK_DLR_AT = [152, 66];                                                         // the top left of the box round every pose
const pkDlrHTML = () => `<button class="pk-dlr" type="button" id="pkDealer" data-pose="idle" aria-label="The dealer">${Object.entries(PK_DLR_BOX).map(([p, [x, y, w, h]]) =>
  `<img class="p-${p}" src="img/poker/dealer/${p}.webp" alt="" draggable="false" style="left:${pkU(377.5 + x * .46 - PK_DLR_AT[0])};top:${pkU(340.5 + y * .46 - PK_DLR_AT[1])};width:${pkU(w * .46)};height:${pkU(h * .46)}">`).join("")}</button>`;
// what she's doing: from the stage of the hand and how long ago this phone saw each thing happen; wake: when that changes next.
// At the end of a hand she counts the pot, pushes it over, cheers, clears the cards and then shuffles while the next hand is
// shuffled (quicker when everyone else folded: fast, as that hand is on screen for less time); the first hand starts with good luck
// how she shuffles: a different way each hand (riffle, bridge, overhand, fan and gather, three-pile cut, spring), with its own sound
const PK_SHUFS = ["riffle", "bridge", "overhand", "fan", "cut", "spring"];
const PK_SHUF_SND = {riffle:[["riffle", 0.05], ["riffle", 0.85]], bridge:[["riffle", 0.5], ["riffle", 1.6]], overhand:[0.1, 0.3, 0.5, 0.7, 0.9, 1.1].map(t => ["flip", t]),
  fan:[["deal", 0.15], ["deal", 0.3], ["riffle", 1.05]], cut:[["deal", 0.1], ["deal", 0.35], ["flip", 1.2], ["flip", 1.45]], spring:[["riffle", 0.1], ["riffle", 0.7]]};
const pkShufOf = n => PK_SHUFS[((n % PK_SHUFS.length) + PK_SHUFS.length) % PK_SHUFS.length];
const pkShufHTML = (way, at) => `<div class="pk-riffle s-${way}" style="${at}" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<i style="--i:${i};--j:${i % 4};--g:${Math.min(2, Math.floor(i / 3))}"></i>`).join("")}<b></b><b class="r"></b></div>`;
function pkDlrPose(o){
  let wake = Infinity;
  const until = (age, end) => { if (age < end) wake = Math.min(wake, end - age); return age < end; };
  let pose = "idle";
  if (o.hi > 0){ pose = "luck"; wake = o.hi; }
  else if (o.over && o.won){ const a = o.age("win"), f = o.fast ? 0.75 : 1;
    pose = until(a, 0.9 * f) ? "count" : until(a, 2.1 * f) ? "collect" : until(a, 4 * f) ? "win" : until(a, 4.8 * f) ? "clear" : "shuffle"; }
  else if (o.over) pose = until(o.age("end"), 0.6) ? "clear" : "shuffle";
  else if (o.shuffling) pose = o.n === 1 && until(o.age("shuf"), 1.4) ? "luck" : "shuffle";
  else if (o.dealing >= 0 && until(o.age("deal"), o.dealing)) pose = "deal";
  else if (o.boardEnds.some(([id, end]) => until(o.age(id), end))) pose = "flop";
  else if (o.sweep && until(o.age(o.sweep), 1.1)) pose = "collect";
  else if (o.turnId) pose = until(o.age(o.turnId), 5) ? "idle" : "think";
  return {pose, wake};
}
function pkRender(){
  const P = PK; if (!P || !P.box || !P.box.isConnected) return;
  const box = P.box;
  pkLob(box, !!(P.loading || !P.live || !P.live.s)); pkFit(box);
  if (P.loading || !P.live || !P.live.s){ box.innerHTML = `<div class="pk-load">${pkDeckAnim()}<p class="note">${esc(P.msg || "Sitting down at the table…")}</p></div>`; P.built = false; return; }
  if (!P.built || !box.querySelector("#pkView")){
    // the pictures behind (the tray, the table, the Changs in the sand and the ashtray, the dealer) stay put; only the stage and
    // the tray's contents are redrawn. The Changs, the cigarette and the spliff can be tapped (pkFx)
    box.innerHTML = `<div class="pk"><div class="pk-tray0" aria-hidden="true"></div><div class="pk-table" aria-hidden="true"></div>
      <div class="pk-props"><i class="pk-ash"><b aria-hidden="true"></b><b aria-hidden="true"></b><b aria-hidden="true"></b>
        <button class="pk-cig" type="button" data-pkfx="cig" aria-label="Have a cigarette"></button><button class="pk-spl" type="button" data-pkfx="spliff" aria-label="Have a go on the spliff"></button></i></div>
      ${pkDlrHTML()}<button class="pk-changs" type="button" data-pkfx="chang" aria-label="Have a Chang"></button><div class="pk-stage" id="pkView"></div>
      <div class="pk-trayw"><div class="pk-mine" id="pkMine"></div><div class="pk-act" id="pkAct"></div></div></div>`;
    P.built = true; P.actSig = ""; P.viewKey = "";
    if (!box.dataset.pkw){ box.dataset.pkw = "1"; box.addEventListener("pointerdown", pkAudioWake); }
    // tap the dealer: she wishes you luck
    $("#pkDealer", box).onclick = e => { e.stopPropagation(); if (!PK) return; PK.dlrHi = Date.now() + 1600; pkSnd("click"); toast("Good luck!"); pkRender(); };
    box.querySelectorAll("[data-pkfx]").forEach(b => b.onclick = e => { e.stopPropagation(); pkFx(b.dataset.pkfx); });
    $(".pk", box).onclick = () => { if (PK && PK.ui.menu){ PK.ui.menu = false; pkRender(); } };        // a tap anywhere else closes the menu
  }
  const H = P.prev || P.live, over = !!P.prev, s = !over && H.sv ? H.sv : H.s, cfg = P.cfg, me = P.me, ctx = P.ctx, tok = pkTok(cfg);
  const view = over ? s.next : s.tab, seats = view.seats, seated = seats.includes(me);
  P.tallyView = view;                                                  // the running tally counts this game as it stands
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
  // something flying across the table (only transform and opacity move, so it stays smooth): from, to, the start
  const fly = (key, cls, from, to, d, inner = "", more = "") => d ? `<i class="pk-fly ${cls}" data-k="${key}" style="--fx0:${from[0]};--fy0:${from[1]};--fx1:${to[0]};--fy1:${to[1]};${more ? more + ";" : ""}${d}">${inner}</i>` : "";
  const spotOf = u => spots[others.indexOf(u)] || [378, 640, 378, 700];
  const pt = p => pkXY(p[0], p[1]);
  const betSpot = u => u === me && seated ? PK_MYBET : spotOf(u).slice(2, 4);
  // cards fly from the dealer's hands one at a time; chips from a seat to its bet, into the pot, and from the pot to the winner
  // (slowed down on 20 Dec 2026, Dylan: "less rushed so you can tell what's happening"; the CSS durations match)
  const GAP = 0.22, FLY = 0.62, COIN = 0.7, DEALER = pt(PK_DEAL), POT = pt(PK_POT);
  const posOf = u => u === me && seated ? pt([448, 1060]) : pt(spotOf(u));
  const holeAt = (u, k) => { if (u === me && seated) return pt(PK_MINE[k]); const [x, y] = spotOf(u); return pt([x + (x > 378 ? -54 : 54) * ss, y + 28 * ss]); };
  const order = dealt ? (i => s.parts.slice(i + 1).concat(s.parts.slice(0, i + 1)))(s.parts.indexOf(s.btn)) : [];
  const holeIn = (u, k) => (order.indexOf(u) + k * order.length) * GAP + FLY;      // when u's first (0) or second (1) card lands
  const boardK = i => i < 3 ? i * 0.35 : 0;
  const seatHTML = (u, sp) => {
    const [x, y] = sp, folded = inHand(u) && s.folded[u], away = !!view.out[u] && !inHand(u), [say, si] = inHand(u) ? lastSay(u) : [null, -1], shown = shownOf(u);
    const allin = inHand(u) && s.allin[u] && !folded && !over, turn = betting && s.toAct === u;
    // their two cards land one at a time; at a showdown they're turned over
    const cards = shown ? `<div class="pk-hole open">${shown.map((c, k) => pkCardHTML(c, "sm" + (winFive.has(c) ? " hl" : ""), "", showdown ? fx("show:" + u, 0.3 + k * 0.25, 0.6) : "")).join("")}</div>`
      : inHand(u) && dealt && !folded ? `<div class="pk-hole">${[0, 1].map(k => { const d = fx("deal", holeIn(u, k), 0.15); return pkCardHTML(null, "sm" + (d ? " in" : ""), d); }).join("")}</div>` : "";
    const pop = si >= 0 ? fx("l" + si, 0, 0.45) : "", sayT = say ? pkSayTxt(say, cfg) : "";
    const label = showdown && best[u] ? `<div class="pk-say hand" title="${esc(best[u].name)}">${esc(pkShort(best[u]))}</div>`
      : say && !over && !folded ? `<div data-k="say${si}" class="pk-say ${pkSayKind(say)}${sayT.length > 6 ? " s" : ""}${pop ? " pop" : ""}"${pop ? ` style="${pop}"` : ""}>${esc(sayT)}</div>` : "";
    return `<div data-k="s:${esc(u)}" class="pk-seat${x > 378 ? " r" : ""}${turn ? " turn" : ""}${folded ? " fold" : ""}${away ? " out" : ""}${winners.has(u) ? " win" : ""}" style="${pkAt(x, y)};--ss:${ss}">
      ${cards}<div class="pk-av${pkPic(u) ? " ph" : ""}" data-cu="${esc(u)}">${pkFace(u, (ctx.party.m || {})[u])}${ring(u)}${dealer(u)}${folded ? `<i class="pk-folded" role="img" aria-label="Folded"></i>` : ""}</div>
      <div class="pk-plate${folded && !over ? " solo" : ""}"><div class="pk-nm">${nameOf(u)}</div>${folded && !over ? ""
        : `<div class="pk-st${away ? " out" : turn ? " think" : ""}">${away ? "Away" : turn ? "Thinking…" : allin ? "All in" : PK_TK + esc(pkAmtS(stackOf(u) || 0, cfg))}</div>`}</div>${label}</div>`;
  };
  // a bet on the felt: its chips and the amount, green once it matches the biggest bet, amber while it's short of it; it lands
  // with the chip that flies to it
  const chipIn = new Set(["sb", "bb", "c", "bet", "r"]);
  const lastIn = u => { for (let i = s.log.length - 1; i >= 0; i--){ const e = s.log[i]; if (e.u === u && e.st === s.street && chipIn.has(e.a) && e.v > 0) return i; } return -1; };
  const betHTML = u => {
    const b = betting && inHand(u) ? s.bets[u] : 0; if (!b) return "";
    const [cx, cy] = betSpot(u), even = b >= s.curBet || s.allin[u], li = lastIn(u), d = li >= 0 ? fx("l" + li, COIN - 0.05, 0.4) : "";
    return `<div data-k="bet:${esc(u)}:${li}" class="pk-bet ${even ? "even" : "short"}${d ? " new" : ""}" style="${pkAt(cx, cy)}${u === me && seated ? "" : `;--bs:${ss}`}${d ? ";" + d : ""}">${pkStackHTML(b * tok)}<span>${esc(pkShortNum(Math.round(b * tok)))}</span></div>`;
  };
  const pot = s.parts.reduce((a, u) => a + s.put[u] - (betting ? s.bets[u] : 0), 0) - (over ? pkUncalled(s)[1] : 0);
  const board = s.cards.slice(0, 5), shuffling = !over && (s.stage === "keys" || s.stage === "shuffle");
  let flights = "";
  if (dealt) for (let j = 0; j < order.length * 2; j++){
    const u = order[j % order.length], k = j < order.length ? 0 : 1, mine = u === me && seated;
    flights += fly("fd" + j, "card", DEALER, holeAt(u, k), fx("deal", j * GAP, FLY), "", mine ? `--s1:2.4;--r1:${k ? 2 : -3}deg` : `--s1:.95;--r1:${spotOf(u)[0] > 378 ? -10 : 10}deg`);
  }
  board.forEach((c, i) => { if (c != null) flights += fly("fb" + i, "card", DEALER, pt([PK_SLOTS[i], PK_BOARD_Y]), fx("b" + i, boardK(i), FLY), "", "--s1:1.22;--r1:0deg"); });
  // a chip from the seat as the bet is made, each bet into the pot when a round of betting ends, and the pot to the winner
  if (betting) s.log.forEach((e, i) => { if (e.st === s.street && chipIn.has(e.a) && e.v > 0 && inHand(e.u)) flights += fly("fc" + i, "coin", posOf(e.u), pt(betSpot(e.u)), fx("l" + i, 0, COIN), pkCoinHTML(pkTopChip(e.v * tok))); });
  const swept = st => { const last = {}; s.log.forEach(e => { if (e.st === st && e.v > 0 && chipIn.has(e.a)) last[e.u] = e.v; }); return last; };
  const sweepSt = over || s.stage === "reveal" ? s.street : (betting || s.stage === "board") && s.street > 0 ? s.street - 1 : -1;
  if (sweepSt >= 0) Object.entries(swept(sweepSt)).forEach(([u, v], k) => { flights += fly("fs" + sweepSt + u, "coin", pt(betSpot(u)), POT, fx("sw" + sweepSt, k * 0.09, COIN), pkCoinHTML(pkTopChip(v * tok))); });
  const potNow = s.parts.reduce((a, u) => a + s.put[u], 0) - (over ? pkUncalled(s)[1] : 0);
  if (over && winners.size && potNow) for (const w of winners){
    const c = pkTopChip(potNow * tok / winners.size);
    for (let k = 0; k < 5; k++) flights += fly("fw" + k + w, "coin win", POT, posOf(w), fx("win", 1.1 + k * 0.12, 0.9), pkCoinHTML(c));
    flights += fly("fk" + w, "spark", posOf(w), posOf(w), fx("win", 2, 1.5), "✦✧✦");
  }
  // the dealer's pose (her picture isn't part of the redraw: only which pose shows changes)
  const turnId = betting && s.toAct ? `t${s.street}:${s.log.length}` : "";
  // (a shuffle counts from when this phone first saw it, even on a table just opened: there's nothing it could have missed)
  if (shuffling && !P.fx.has(H.n + ":shuf")) P.fx.set(H.n + ":shuf", now);
  const dp = pkDlrPose({hi:P.dlrHi > now ? (P.dlrHi - now) / 1000 : 0, over, won:winners.size > 0, fast:!(s.res && s.res.showdown), shuffling, n:H.n, age:fxAge,
    dealing:dealt ? order.length * 2 * GAP + FLY : -1, boardEnds:board.map((c, i) => c == null ? null : ["b" + i, boardK(i) + FLY + 0.7]).filter(Boolean),
    sweep:sweepSt >= 0 && !over ? "sw" + sweepSt : "", turnId});
  const dlr = $("#pkDealer", box);
  // the way she shuffles is the next hand's while this one's over
  const shufWay = pkShufOf((over ? H.n + 1 : H.n) + (P.shufOff || 0));
  if (dlr && dlr.dataset.pose !== dp.pose){
    // each pose is held at least half a second, so she never flicks between two
    const held = now - (P.poseAt || 0);
    if (P.poseAt && held < 500 && dp.pose !== "luck"){ dp.pose = dlr.dataset.pose; dp.wake = Math.min(dp.wake, (520 - held) / 1000); }
    else {
      if (dp.pose === "shuffle" && H.fxReady) PK_SHUF_SND[shufWay].forEach(([k, t]) => pkSnd(k, t));     // the sound of the shuffle, as she starts
      dlr.dataset.pose = dp.pose; P.poseAt = now;
    }
  }
  clearTimeout(P.poseT);
  if (dp.wake < 30) P.poseT = setTimeout(() => { if (PK === P) pkRender(); }, Math.ceil(dp.wake * 1000) + 30);
  const place = hereTown() || (D.countries[S.country] || {}).name || "South-East Asia";
  const waiting = !over && !betting && s.waitFor.length && !s.waitFor.includes(me) && pkNow() - s.tLast > 8000 ? `<small>Waiting for ${pkPhones(s.waitFor, nameOf)}…</small>` : "";
  const myIn = inHand(me), myCards = myIn && dealt && H.mine ? H.ck.mine(s, me, H.mine.x) : null;
  const myBest = myCards && board.length >= 3 && !s.folded[me] ? pkBest(myCards.concat(board)) : null;
  const myLine = myIn && s.folded[me] ? "Folded" : myBest ? esc(pkShort(myBest)) : myIn && !dealt ? "Shuffling…" : view.out[me] && !myIn ? "Back next hand" : "";
  const myTurn = betting && s.toAct === me;
  pkSounds(H, s, over, winners, order, board, myTurn, fxAge, {shuffling, sweepSt, GAP, FLY, COIN, boardK});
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
  // the last move of this round of betting (or which round it is, before anyone has moved)
  let didTxt = "", didK = "";
  if (betting){
    const e = s.log[s.log.length - 1];
    if (e && e.st === s.street && e.a !== "sb" && e.a !== "bb"){ didTxt = pkDidTxt(e, nameOf, cfg); didK = "d" + s.log.length; }
    else if (s.street > 0){ didTxt = `The ${pkStreet(s.street)}`; didK = "st" + s.street; }
  }
  const did = didTxt ? `<b class="pk-did" data-k="${didK}">${didTxt}</b>` : "";
  const winY = win ? pkWinY(others.map(spotOf), ss, i => winners.has(others[i])) : 0;
  // the pot goes to the winner as the hand ends
  const potGo = over && winners.size ? fx("win", 1.1, 0.45) : "", potTok = Math.round(pot * tok);
  const potHTML = pot && !(over && winners.size && !potGo) ? `<div class="pk-pot${potGo ? " gone" : ""}" style="${pkAt(...PK_POT)}${others.length > 4 ? `;--bs:${Math.max(ss, .9)}` : ""}${potGo ? ";" + potGo : ""}">${pkPotPile(potTok)}<small>Pot</small>${esc(pkShortNum(potTok))}</div>` : "";
  const placeCls = place.length > 12 ? " xl" : place.length > 8 ? " long" : "";
  const html = `${bar}
    ${(t => `<button class="pk-tally" type="button" id="pkTally" data-k="tally" style="${pkAt(...PK_TALLY)}" aria-label="Running tally: ${t > 0 ? "up" : t < 0 ? "down" : "level at"} ${esc(fmtNum(Math.abs(t)))} tokens over all your ${P.local ? "practice " : ""}games. Tap for everyone’s"><small>Tally</small><b class="${t > 0 ? "up" : t < 0 ? "down" : ""}">${esc(pkSigned(t))}</b></button>`)(pkMyTally())}
    <div class="pk-place${placeCls}" style="${pkAt(...PK_PLACE)}"><b>${esc(place)}</b><small><i class="pk-orn" aria-hidden="true"></i>♠\uFE0E Hold’em <span>♥\uFE0E</span><i class="pk-orn r" aria-hidden="true"></i></small></div>
    ${potHTML}
    ${dp.pose === "shuffle" ? pkShufHTML(shufWay, pkAt(378, 404)) : ""}
    <div class="pk-board">${board.map((c, i) => c == null ? "" : pkCardHTML(c, winFive.has(c) ? "hl" : "", `${pkAt(PK_SLOTS[i], PK_BOARD_Y)};--sk:${pkSlotSkew(i)}deg`, fx("b" + i, boardK(i) + FLY - 0.02, 0.6), "b" + i)).join("")}</div>
    ${win ? `<div class="pk-msg pk-win${win.me ? " good" : ""}${(n => n > 22 ? " xl" : n > 15 ? " long" : "")(win.big.replace(/<[^>]*>|&\w+;/g, "x").length)}" style="${pkAt(378, winY)};${fx("win", 1.3, 0.6)}" aria-live="polite"><small>${win.t}</small><b>${win.big}</b>${win.hand ? `<span>${win.hand}</span>` : ""}${win.many ? `<em>${msg}</em>` : ""}</div>`
      : myTurn ? `<div data-k="yt${s.street}:${s.log.length}" class="pk-msg pk-yt" style="${pkAt(...PK_MSG)};${fx("yt" + s.street + ":" + s.log.length, 0, 0.5)}" aria-live="polite">${did}Your turn</div>`
      : `<div class="pk-msg${over && winners.has(me) ? " good" : ""}" style="${pkAt(...PK_MSG)}" aria-live="polite">${did}${msg}${waiting}</div>`}
    ${others.map((u, i) => seatHTML(u, spots[i] || [378, 640])).join("")}
    ${others.map(betHTML).join("")}${seated ? betHTML(me) : ""}
    ${flights}`;
  // the tray: your two cards (turned over as they land), your face in the medallion and your tokens on the plaque
  const big = myLine.length > 12 ? " long" : "", amt = myIn && s.allin[me] && !s.folded[me] && !over ? "All in" : seated ? pkAmt(stackOf(me) || 0, cfg) : "Watching";
  const num = /^[\d,]+$/.test(amt);
  const mine = `<div class="pk-my${myIn && s.folded[me] ? " fold" : ""}${winners.has(me) ? " win" : ""}${myTurn ? " turn" : ""}">
      <div class="pk-mycards">${myIn && dealt ? (myCards ? myCards.map((c, i) => pkCardHTML(c, "big" + (winFive.has(c) ? " hl" : ""), pkTA(...PK_MINE[i]), fx("deal", holeIn(me, i) - 0.02, 0.6), "m" + i)).join("")
        : PK_MINE.map((p, i) => (d => pkCardHTML(null, "big" + (d ? " in" : ""), pkTA(...p) + (d ? ";" + d : ""), "", "m" + i))(fx("deal", holeIn(me, i), 0.15))).join("")) : ""}</div>
      ${seated ? `<div class="pk-av me${pkPic(me) ? " ph" : ""}" data-cu="${esc(me)}" style="${pkTA(...PK_MYFACE)}">${pkFace(me, (ctx.party.m || {})[me] || frState().name || "Me")}${ring(me)}${dealer(me)}</div>` : ""}
      <div class="pk-mystack${amt.length > 7 ? " long" : amt.length > 5 ? " mid" : ""}" style="${pkTA(...PK_MYSTACK)}"><b>${num ? PK_TK : ""}${esc(amt)}</b>${myLine ? `<span class="${big}">${myLine}</span>` : ""}</div></div>`;
  if (H.loaded) H.fxReady = true;
  // the table is only redrawn when something on it changed (not for the clock going round), so nothing flickers
  // and the animations, the timer and the faces on camera carry on undisturbed
  const vk = (html + mine).replace(/animation-delay:-?[\d.]+s/g, "");
  if (vk !== P.viewKey){
    P.viewKey = vk; pkPatch($("#pkView", box), html); pkPatch($("#pkMine", box), mine);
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
    P.actSig = sig; pkPatch($("#pkAct", box), pkActHTML(s, H, view, over)); pkBindAct();
    if (P.busy) $$("#pkAct button", box).forEach(b => b.disabled = true);
  }
}
// the sounds for what just happened (each once, and nothing for what was already there when the table opened): a wooden table on
// the sand, so cards slide and flick, chips clack, a check is a knock on the wood
function pkSounds(H, s, over, winners, order, board, myTurn, fxAge, t){
  const P = PK, ready = !!H.fxReady, seen = P.snd || (P.snd = new Set());
  if (seen.size > 600) seen.clear();
  const once = (id, f) => { const k = H.n + ":" + id; if (seen.has(k)) return; seen.add(k); if (ready && fxAge(id) < 1.5) f(); };
  const chipIn = new Set(["sb", "bb", "c", "bet", "r"]);
  s.log.forEach((e, i) => once("l" + i, () => {
    if (e.a === "f" || e.a === "to") pkSnd("fold");
    else if (e.a === "x") pkSnd("check");
    else if (chipIn.has(e.a) && e.v > 0) pkSnd(e.all ? "allin" : "chip", t.COIN - 0.06);
  }));
  if (order.length) once("deal", () => { for (let j = 0; j < order.length * 2; j++) pkSnd("deal", j * t.GAP); });
  board.forEach((c, i) => { if (c != null) once("b" + i, () => { pkSnd("deal", t.boardK(i)); pkSnd("flip", t.boardK(i) + t.FLY + 0.15); }); });
  if (t.sweepSt >= 0) once("sw" + t.sweepSt, () => pkSnd("stack", t.COIN - 0.1));
  if (over && winners.size) once("win", () => { pkSnd("stack", 1.6); if (winners.has(P.me)) pkSnd("win", 1.1); });
  if (myTurn) once(`turn:${s.street}:${s.log.length}`, () => pkSnd("turn"));
}
// the line in the middle of the table
function pkStatus(s, H, view, over){
  const P = PK, me = P.me, nameOf = u => gmName(P.ctx, u);
  if (over) return pkResultText(s, P.cfg, nameOf);
  if (pkGameOver(view, P.cfg)) return "Game over";
  const st = s.stage;
  if (st === "wait") return s.dealIn.length >= 2 ? "Shuffling…" : "Waiting for another player…";
  if (st === "keys") return "Shuffling…";
  if (st === "shuffle") return PK.local ? "Shuffling…" : s.waitFor[0] === me ? "Your phone is shuffling…" : `${nameOf(s.waitFor[0])}’s phone is shuffling…`;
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
    const lost = s.who && s.put[s.who] ? `, so ${s.who === me ? "you lose" : who + " loses"} the ${esc(pkAmt(s.put[s.who], cfg))} tokens ${s.who === me ? "you" : "they"} put in` : "";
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
    const w = p.win, b = r.showdown && s.best && s.best[w[0]], hand = b ? ` with ${esc(pkWith(b))}` : "", amt = esc(pkAmt(p.amt, cfg)) + " tokens";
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
// a wooden button on the tray, where the mockups have them: l (walnut, Fold), m (teak, Check or Call), r (light oak, Raise), g (gold:
// Raise while the raise board is open), w (a wide gold one in the middle). It's a board on a darker base: pressed, the board goes
// down onto it with a click (pkPress). Longer words get smaller letters
function pkBtn(id, at, label, more = ""){
  const n = label.replace(/<[^>]*>/g, "").replace(/&[^;]+;/g, "x").length;
  return `<button class="pk-btn ${at}${n > 10 ? " xl" : n > 7 ? " long" : ""}" type="button"${id ? ` id="${id}"` : ""}${more}><span class="pk-bf">${label}</span></button>`;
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
    ${P.local || view.end || !frCfg() ? "" : `<button type="button" role="menuitem" data-pkm="invite">Invite friends</button>`}
    <button type="button" role="menuitem" data-pkm="board">${P.local ? "Practice tally" : "Leaderboard"}</button>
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
    <p>${rows.length} players · started with ${esc(pkAmt(cfg.buy, cfg))} tokens each</p>
    <ol>${rows.map((r, i) => `<li class="${r.net > 0 ? "up" : r.net < 0 ? "down" : ""}">${frAvatar(r.u, 28, (P.ctx.party.m || {})[r.u])}<span>${i === 0 && r.net > 0 ? "👑 " : ""}${gmName(P.ctx, r.u)}</span><span>${PK_TK}${esc(pkSigned(r.net, cfg))}${r.buys > 1 ? ` <small>(${r.buys} buy-ins)</small>` : ""}</span></li>`).join("")}</ol>
    <p class="note">${P.local ? "Practice against bots: it counts on the practice tally, not the leaderboard." : "Play tokens: nobody owes anybody anything."}</p></div>
    <div class="pk-panel" id="pkBoard">${P.local ? pkTallyLocalHTML() : pkBoardHTML(uids, P.ctx)}</div></div>`;
}
const pkTable = a => pkSend({a}, `table:${a}:${Date.now()}`);
const pkSndToggle = () => { lsSet("pk-snd", !pkSndOn()); pkAudioWake(); pkAmbience(); if (PK) PK.viewKey = ""; pkRender(); if (pkSndOn()) pkSnd("chip"); };
// the table and the buttons are updated in place (pkPatch), so a button may be one that did something else before: its old
// handlers go first
const pkUnbind = els => els.forEach(el => { el.onclick = el.onpointerdown = el.onpointermove = el.onpointerup = el.onpointercancel = el.onkeydown = null; });
function pkBindTable(){
  const P = PK, box = P.box;
  pkUnbind(box.querySelectorAll("#pkView button,#pkView .pk-av,#pkMine .pk-av"));
  const m = $("#pkMenu", box); if (m) m.onclick = e => { e.stopPropagation(); P.ui.menu = !P.ui.menu; pkRender(); };
  const sn = $("#pkSnd", box); if (sn) sn.onclick = e => { e.stopPropagation(); pkSndToggle(); };
  box.querySelectorAll("[data-pkm]").forEach(b => b.onclick = e => { e.stopPropagation(); pkMenu(b.dataset.pkm); });
  const tl = $("#pkTally", box); if (tl) tl.onclick = e => { e.stopPropagation(); pkPress(); pkShowTally(); };
}
function pkMenu(w){
  const P = PK; P.ui.menu = false;
  if (w === "invite") pkInvite(P.ctx);
  else if (w === "board") pkShowTally();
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
// a wooden button going down: a click, and a buzz on phones that can (not iPhones)
function pkPress(){ pkAudioWake(); pkSnd("click"); try { if (navigator.vibrate) navigator.vibrate(8); } catch(e){} }
function pkBindAct(){
  const P = PK, box = P.box, on = (id, f) => { const el = $("#" + id, box); if (el) el.onclick = f; };
  pkUnbind(box.querySelectorAll("#pkAct *"));
  box.querySelectorAll("#pkAct .pk-btn,#pkAct .pk-rq,#pkAct .pk-vb").forEach(b => b.onpointerdown = pkPress);
  const mine = () => { const s = P.live && !P.prev ? P.live.s : null; return s && s.stage === "bet" && s.toAct === P.me ? s : null; };
  on("pkSit", () => pkTable("in"));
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
    const g = $("#pkGo", box); if (g){ const f = $(".pk-bf", g) || g; f.textContent = pkGoLabel(s, L); g.setAttribute("aria-label", pkRaiseLabel(s, L)); }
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
  on("pkLess", () => setV(P.ui.v - PK_BB)); on("pkMore", () => setV(P.ui.v + PK_BB));
  box.querySelectorAll("[data-rq]").forEach(b => b.onclick = () => setV(+b.dataset.rq));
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

/* ---------- inviting friends to a game that's already going (Dylan, 20 Dec 2026) ----------
   Anyone at the table can: the friend is added to the party (parties/{pid}/m) and gets the usual invite (invites/{uid}/{me}); when
   they open it they're at the table, and Take a seat deals them in from the next hand (there's room for 8; after that they watch). */
async function pkInviteSend(ctx, uid){
  const f = frState(), name = (f.list[uid] || {}).n || "Friend";
  await frDb("PATCH", `parties/${ctx.pid}/m`, {[uid]:name});
  await frDb("PUT", `invites/${uid}/${ctx.me}`, {g:"poker", n:f.name || "A friend", t:{".sv":"timestamp"}, p:ctx.pid});
}
function pkInvite(ctx){
  const sh = $("#sheetRoot .sheet"); if (!sh || !ctx || ctx.local) return;
  const old = $("#gmRules"); if (old) old.remove();
  const f = frState(), sent = new Set();
  const paint = () => {
    const m = ctx.party.m || {}, list = Object.entries(f.list).filter(([u]) => !m[u] || sent.has(u)).sort((a, b) => String(a[1].n).localeCompare(String(b[1].n)));
    const seats = PK && PK.tab ? PK.tab.seats.length : Object.keys(m).length;
    const el = $("#pkInv"); if (!el) return;
    el.innerHTML = `<h3>Invite friends</h3>
      <p class="note">${seats >= PK_SEATS ? "The table is full (8), so they’ll watch until a seat comes free." : "They get a popup, and take a seat from the next hand."}</p>
      ${list.length ? `<div class="flags gm-pick">${list.map(([u, x]) => `<button class="chip" type="button" data-pkinv="${esc(u)}" aria-pressed="${sent.has(u)}"${sent.has(u) ? " disabled" : ""}>${frAvatar(u, 20)} ${esc(x.n)}${sent.has(u) ? " ✓" : ""}</button>`).join("")}</div>`
        : `<p class="note">Everyone on your friends list is in this game already. Add more friends in Friends › Add friend.</p>`}
      <button class="btn primary wide" type="button" id="gmRulesOk">Done</button>`;
    el.querySelectorAll("[data-pkinv]").forEach(b => b.onclick = async () => {
      const u = b.dataset.pkinv; b.disabled = true;
      try { await pkInviteSend(ctx, u); sent.add(u); toast(`Invited ${(f.list[u] || {}).n || "them"}`); } catch(e){ b.disabled = false; frFail(e); }
      paint();
    });
    $("#gmRulesOk").onclick = () => { const r = $("#gmRules"); if (r) r.remove(); };
  };
  sh.insertAdjacentHTML("beforeend", `<div class="gm-rules" id="gmRules"><div class="gm-rcard pk-help" id="pkInv"></div></div>`);
  paint();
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
    <li>Run out of time and you’re checked or folded (you stay at the table). A phone that goes quiet in the middle of a hand loses what it had put in, so going quiet never saves a losing hand.</li></ol>`);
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
  const rows = pkBoardRows(uids, ctx, pkWithLive(data, ctx)), top = rows.length && rows[0].n > 0 ? rows[0].n : null;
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
/* ---------- the running tally (Dylan, 20 Dec 2026: "a running tally of people's +/- overall poker tokens to compare over multiple
   games"): the leaderboard with this game counted as it stands after every hand, on a wooden sign on the sand (your own) and
   whole when it's tapped. Against bots it's kept on this phone (pk-tally: each game's tokens up or down by name; the bots keep
   their names from game to game, you're "me"). ---------- */
const PK_TALLY_MAX = 300;
// this game's tokens up or down for everyone at the table, as it stands
const pkLiveNets = (tab, cfg) => Object.fromEntries(tab.seats.map(u => [u, Math.round((tab.stacks[u] - (tab.buys[u] || 1) * cfg.buy) * pkTok(cfg))]));
// the leaderboard's numbers with the game on this table put in as it stands (other phones only write theirs after each hand)
function pkWithLive(data, ctx){
  const P = PK, view = P && P.tallyView;
  if (!P || P.local || !view || !ctx || ctx.pid !== P.pid) return data;
  const out = {}, g = `${P.pid}_${P.k}`;
  for (const [u, gs] of Object.entries(data || {})) out[u] = Object.assign({}, gs);
  for (const [u, n] of Object.entries(pkLiveNets(view, P.cfg))) (out[u] || (out[u] = {}))[g] = {n};
  return out;
}
function pkTallyLocal(){ const t = lsGet("pk-tally", null); return t && typeof t === "object" && t.games && typeof t.games === "object" ? t : {games:{}}; }
const pkTallyRow = (nets, me, names) => Object.fromEntries(Object.entries(nets).map(([u, n]) => [u === me ? "me" : names[u] || u, n]));
// after every hand of a practice game: the whole table's line for this game
function pkTallySave(tab){
  const P = PK; if (!P || !P.local) return;
  const t = pkTallyLocal();
  t.games[`${P.pid}_${P.k}`] = pkTallyRow(pkLiveNets(tab, P.cfg), P.me, P.ctx.party.m || {});
  const keys = Object.keys(t.games);
  if (keys.length > PK_TALLY_MAX) keys.slice(0, keys.length - PK_TALLY_MAX).forEach(k => delete t.games[k]);
  lsSet("pk-tally", t);
}
// practice: everyone's totals by name, best first (with the game on the table as it stands)
function pkTallyLocalRows(){
  const P = PK, games = Object.assign({}, pkTallyLocal().games);
  if (P && P.local && P.tallyView) games[`${P.pid}_${P.k}`] = pkTallyRow(pkLiveNets(P.tallyView, P.cfg), P.me, P.ctx.party.m || {});
  const tot = {};
  for (const row of Object.values(games)) for (const [k, n] of Object.entries(row || {})) if (typeof n === "number"){ const x = tot[k] || (tot[k] = {n:0, g:0}); x.n += n; x.g++; }
  return Object.entries(tot).map(([k, x]) => ({k, name:k === "me" ? "You" : k, n:x.n, g:x.g})).sort((a, b) => b.n - a.n || b.g - a.g);
}
function pkTallyLocalHTML(){
  const rows = pkTallyLocalRows(), top = rows.length && rows[0].n > 0 ? rows[0].n : null;
  if (!rows.length) return `<div class="pk-lb"><b class="pk-lbh">🧮 Practice tally</b><p class="note">Your tokens up or down against the bots, game after game, show here once you've played a hand.</p></div>`;
  return `<div class="pk-lb"><b class="pk-lbh">🧮 Practice tally <small>every game against the bots</small></b><ol>${rows.map(r => `<li class="${r.n > 0 ? "up" : r.n < 0 ? "down" : ""}${r.k === "me" ? " me" : ""}"><span>${r.n === top ? "👑 " : ""}${esc(r.name)}</span><small>${r.g} game${r.g === 1 ? "" : "s"}</small><b>${esc(pkSigned(r.n))}</b></li>`).join("")}</ol></div>`;
}
// your own total, for the sign
function pkMyTally(){
  const P = PK; if (!P) return 0;
  if (P.local) return (pkTallyLocalRows().find(r => r.k === "me") || {n:0}).n;
  return (pkBoardTotals(pkWithLive(pkBoardCache.data, P.ctx))[P.me] || {n:0}).n;
}
function pkShowTally(){
  const P = PK; if (!P) return;
  if (P.local){ pkOverlay(`<div id="pkBoard">${pkTallyLocalHTML()}</div>`); return; }
  pkShowBoard();
}
function pkShowBoard(){
  const P = PK; if (!P) return;
  const uids = Object.keys(P.ctx.party.m || {});
  pkOverlay(`<div id="pkBoard">${pkBoardHTML(uids, P.ctx)}</div>`);
  pkBoardLoad(uids, P.ctx, true);
}

/* ---------- sounds: made on the phone (Web Audio), nothing to download; the speaker button turns them off. A wooden table on the
   sand (Dylan, 20 Dec 2026): cards slide and flick on the felt, wooden chips clack and stack, a check is two knocks on the wood,
   the buttons click, and the sea and a little wind go on quietly behind. ---------- */
let pkAC = null, pkNB = null, pkAmb = null;
const pkSndOn = () => lsGet("pk-snd", true) !== false;
function pkAudio(){
  if (pkAC) return pkAC;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  try { pkAC = new AC(); } catch(e){ return null; }
  return pkAC;
}
// iPhones only allow sound after a tap: the first tap on the table wakes it up (and starts the sea)
function pkAudioWake(){
  const a = pkAudio(); if (!a) return;
  if (a.state === "suspended") a.resume().then(() => pkAmbience()).catch(() => {}); else pkAmbience();
}
// two seconds of noise, made once, for everything that isn't a tone
function pkNoiseBuf(a){
  if (pkNB && pkNB.sampleRate === a.sampleRate) return pkNB;
  const n = a.sampleRate * 2, b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1;
  return pkNB = b;
}
function pkTone(a, t, f, d, type = "sine", g = 0.18, f2){
  const o = a.createOscillator(), v = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 0.004); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(v).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
}
// a burst of noise through a filter: wood, felt and cards
function pkBurst(a, t, d, f, q = 1, g = 0.3, type = "bandpass", f2){
  const src = a.createBufferSource(), fl = a.createBiquadFilter(), v = a.createGain();
  src.buffer = pkNoiseBuf(a); fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + d); fl.Q.value = q;
  v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + Math.min(0.004, d / 4)); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
  src.connect(fl).connect(v).connect(a.destination); src.start(t, Math.random() * 1.6); src.stop(t + d + 0.03);
}
// one wooden chip dropped on another: a hard click with a short woody ring
function pkClack(a, t, g = 0.3){ pkBurst(a, t, 0.022, 2400 + Math.random() * 900, 7, g); pkBurst(a, t + 0.003, 0.06, 900 + Math.random() * 200, 5, g * 0.55); pkTone(a, t, 1700 + Math.random() * 300, 0.035, "sine", g * 0.18); }
// a knuckle on the wooden rail
function pkKnock(a, t, g = 0.5){ pkTone(a, t, 210, 0.11, "sine", g, 150); pkBurst(a, t, 0.05, 650, 2.5, g * 0.6); pkBurst(a, t, 0.012, 2000, 1.5, g * 0.25); }
// kind: deal (a card slid across the felt), flip (turned over), riffle (the shuffle), chip (a bet), stack (chips swept together),
// allin, check (two knocks), fold (a card tossed down), click (a wooden button), turn (your go), tick (time running out), win
function pkSnd(kind, delay = 0){
  if (!pkSndOn()) return;
  const a = pkAudio(); if (!a || a.state !== "running") return;
  const t = a.currentTime + Math.max(0, delay);
  if (kind === "deal"){ pkBurst(a, t, 0.13, 4200, 0.8, 0.16, "bandpass", 1600); pkBurst(a, t + 0.11, 0.018, 3200, 2.5, 0.2); }
  else if (kind === "flip"){ pkBurst(a, t, 0.03, 2800, 1.5, 0.2); pkBurst(a, t + 0.02, 0.06, 1200, 1, 0.08, "bandpass", 700); }
  else if (kind === "riffle"){
    let x = t;
    for (let i = 0; i < 30; i++){ pkBurst(a, x, 0.012, 3500 + Math.random() * 2500, 3, 0.07 + Math.random() * 0.05); x += 0.024 - i * 0.0004; }
    pkBurst(a, x + 0.02, 0.22, 1600, 0.7, 0.1, "bandpass", 600); pkKnock(a, x + 0.3, 0.12);
  }
  else if (kind === "chip"){ pkClack(a, t, 0.3); pkClack(a, t + 0.05 + Math.random() * 0.02, 0.18); }
  else if (kind === "stack"){ pkBurst(a, t, 0.22, 1300, 0.9, 0.07, "bandpass", 2200); for (let i = 0; i < 6; i++) pkClack(a, t + 0.04 + i * 0.045 + Math.random() * 0.015, 0.2 - i * 0.015); }
  else if (kind === "allin"){ pkBurst(a, t, 0.4, 600, 0.6, 0.12, "lowpass", 300); for (let i = 0; i < 12; i++) pkClack(a, t + 0.03 + i * 0.035 + Math.random() * 0.02, 0.24); }
  else if (kind === "check"){ pkKnock(a, t, 0.5); pkKnock(a, t + 0.16, 0.42); }
  else if (kind === "fold"){ pkBurst(a, t, 0.17, 2400, 0.7, 0.13, "bandpass", 800); pkBurst(a, t + 0.14, 0.06, 420, 1, 0.16, "lowpass"); }
  else if (kind === "click"){ pkBurst(a, t, 0.012, 3000, 2.5, 0.35); pkTone(a, t, 320, 0.05, "triangle", 0.22, 190); pkBurst(a, t + 0.002, 0.03, 900, 3, 0.2); }
  else if (kind === "turn") [784, 1047].forEach((f, i) => { pkTone(a, t + i * 0.13, f, 0.35, "sine", 0.14); pkTone(a, t + i * 0.13, f * 4, 0.08, "sine", 0.03); });
  else if (kind === "tick"){ pkTone(a, t, 1250, 0.03, "sine", 0.12); pkBurst(a, t, 0.01, 3500, 3, 0.08); }
  else if (kind === "win"){
    [523, 659, 784, 1047].forEach((f, i) => { pkTone(a, t + i * 0.1, f, 0.45, "sine", 0.13); pkTone(a, t + i * 0.1, f * 4, 0.1, "sine", 0.025); });
    for (let i = 0; i < 10; i++) pkClack(a, t + 0.35 + i * 0.05 + Math.random() * 0.02, 0.2);
  }
}
// the beach behind the table, very quietly, while it's open with the sound on: the sea coming in every eight seconds or so, and wind
function pkAmbience(on = !!PK && pkSndOn()){
  const a = pkAC;
  if (!on || !a || a.state !== "running"){
    if (pkAmb && a){ const m = pkAmb; pkAmb = null; m.out.gain.setTargetAtTime(0, a.currentTime, 0.3); setTimeout(() => m.src.forEach(n => { try { n.stop(); } catch(e){} }), 1500); }
    return;
  }
  if (pkAmb) return;
  // six seconds of brown noise whose ends meet without a click
  const sr = a.sampleRate, n = sr * 6, f = Math.floor(sr * 0.25), b = a.createBuffer(1, n, sr), x = b.getChannelData(0);
  let br = 0; for (let i = 0; i < n; i++){ br = (br + 0.02 * (Math.random() * 2 - 1)) / 1.02; x[i] = br * 3.5; }
  for (let i = 0; i < f; i++){ const w = i / f; x[i] = x[i] * w + x[n - f + i] * (1 - w); }
  const out = a.createGain(); out.gain.value = 0; out.connect(a.destination); out.gain.setTargetAtTime(1, a.currentTime, 0.8);
  const loop = () => { const s = a.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = 0; s.loopEnd = (n - f) / sr; return s; };
  const lfo = (hz, depth, param) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(param); return o; };
  // the sea: low noise that swells and falls
  const sea = loop(), seaF = a.createBiquadFilter(), seaG = a.createGain();
  seaF.type = "lowpass"; seaF.frequency.value = 650; seaG.gain.value = 0.03;
  sea.connect(seaF).connect(seaG).connect(out);
  const seaL = lfo(0.12, 0.024, seaG.gain), seaL2 = lfo(0.12, 300, seaF.frequency);
  // the wind in the palms: a band of noise that wanders
  const wind = loop(), windF = a.createBiquadFilter(), windG = a.createGain();
  windF.type = "bandpass"; windF.frequency.value = 520; windF.Q.value = 0.6; windG.gain.value = 0.012;
  wind.connect(windF).connect(windG).connect(out);
  const windL = lfo(0.07, 260, windF.frequency);
  const src = [sea, wind, seaL, seaL2, windL], t0 = a.currentTime;
  sea.start(t0); wind.start(t0, 2.7); [seaL, seaL2, windL].forEach(o => o.start(t0));
  pkAmb = {out, src};
}

/* ---------- the beach look: the whole game sheet becomes a jungle beach (only while poker is open) ---------- */
function pkBeach(box){
  const sh = box && box.closest(".sheet"); if (sh) sh.classList.add("pk-beach");
}
// the lobby and the loading screen show the empty table behind them (a class, not :has(), which made iPhones restyle the whole
// screen on every change at the table)
function pkLob(box, on){ const sh = box && box.closest(".sheet"); if (sh) sh.classList.toggle("pk-lob", on); }

/* ---------- before the game: the host picks the buy-in ---------- */
function pkLobby(box, ctx){
  pkFit(box);
  pkLob(box, true);
  const party = ctx.party, me = ctx.me, host = party.h === me, joined = Object.keys(party.j || {}).filter(u => party.m[u]);
  const c = gmCache.pk || (gmCache.pk = {buy:100, rb:true, own:null});
  const sb = PK_SB, cfg = {sb}, buy = c.own != null ? pkBuyChips(c.own, sb) : c.buy * PK_BB;
  pkBeach(box);
  box.innerHTML = `<div class="gm-lobby pk-lobby"><div class="pk-panel">${Object.keys(party.m).map(u => `<div class="fr-row">${frAvatar(u, 36, party.m[u])}<div><b>${gmName(ctx, u)}</b><div class="note">${joined.includes(u) ? "At the table" : "Invited, not opened it yet"}</div></div>${joined.includes(u) ? icon("check", "i s") : ""}</div>`).join("")}</div>
    ${host ? `<div class="pk-set pk-panel">
      <div class="field"><span>Everyone starts with (tokens; blinds ${esc(pkAmt(1, cfg))} and ${esc(pkAmt(2, cfg))})</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${c.own == null && b === c.buy}">${PK_TK}${esc(pkAmt(b * PK_BB, cfg))}</button>`).join("")}<button class="chip" type="button" id="pkOwn" aria-pressed="${c.own != null}">Your own amount</button></div>
        ${c.own != null ? `<label class="pk-own">${PK_TK}<input type="number" inputmode="numeric" id="pkOwnV" min="0" step="any" value="${c.own || ""}" placeholder="${esc(fmtNum(PK_BUYS[1] * PK_BB * sb))}" aria-label="How many tokens everyone starts with"></label>
        <p class="note" id="pkOwnN">${esc(pkBuyNote(c.own, sb))}</p>` : ""}</div>
      <button class="switch" type="button" id="pkRb" aria-pressed="${c.rb}"><i></i>Buy back in when you run out</button>
      <p class="note" id="pkSum">${esc(pkAmt(buy, cfg))} tokens each. Play tokens: nobody pays anyone anything.</p></div>` : ""}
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
    if (sum) sum.textContent = `${pkAmt(chips, cfg)} tokens each. Play tokens: nobody pays anyone anything.`;
  };
  $("#pkRb").onclick = () => { c.rb = !c.rb; $("#pkRb").setAttribute("aria-pressed", c.rb); };
  $("#pkDeal").onclick = () => {
    const seats = gmShuffle(joined).slice(0, PK_SEATS);
    const buy = c.own != null ? pkBuyChips(c.own, sb) : c.buy * PK_BB;        // what's typed now
    ctx.set("s", {p:seats, c:{host:me, cur:"TOK", sb, dl:S.country || "TH", buy, rb:c.rb, seats, b0:gmRand(seats.length), t:{".sv":"timestamp"}, pv:PK_PV}});
  };
}
// the game screen: the lobby until the host deals, then the table
function paintPoker(box, ctx, s){
  const k = ctx.party.k || 1, cfg = s && s.c;
  pkBeach(box);
  if (!cfg || typeof cfg !== "object"){ pkStop(); pkLobby(box, ctx); return; }
  if (cfg.pv !== PK_PV){ pkStop(); box.innerHTML = `<p class="note gm-c">This game was started on a different version of the app. Close the app and open it again (twice) on every phone, then start a new game.</p>`; return; }
  if (typeof cfg.t !== "number"){ pkLob(box, true); box.innerHTML = `<div class="pk-load">${pkDeckAnim()}<p class="note">Setting up the table…</p></div>`; if (PK) PK.built = false; return; }
  const key = JSON.stringify(cfg);
  if (!PK || PK.pid !== ctx.pid || PK.k !== k || PK.cfgKey !== key){ pkBoot(ctx, k, cfg); PK.cfgKey = key; }
  PK.ctx = ctx;
  if (PK.box !== box){ PK.box = box; PK.built = false; }
  pkRender();
}
/* ---------- the Changs, the spliff and the cigarette (Dylan, 20 Dec 2026): tap one and you have it, seen through your own eyes,
   then a few seconds of feeling it: drunk (everything sways), stoned (a little red, your eyelids heavy at the top and bottom of
   the screen) or relaxed (warm, slow breathing). On this phone only: nothing is sent to anyone. ---------- */
let pkFxOn = null;
function pkFxStop(){
  const r = pkFxOn; if (!r) return;
  pkFxOn = null; cancelAnimationFrame(r.raf);
  r.anims.forEach(a => { try { a.cancel(); } catch(e){} });
  r.layer.remove(); r.tint.remove(); Object.assign(r.sheet.style, {rotate:"", translate:"", scale:""});
}
const pkCalm = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch(e){ return false; } };
// a breath: noise through a filter that swells and fades (in: rising, out: falling)
function pkBreathSnd(a, t, d, f, f2, g){
  const src = a.createBufferSource(), fl = a.createBiquadFilter(), v = a.createGain();
  src.buffer = pkNoiseBuf(a); src.loop = true; fl.type = "bandpass"; fl.Q.value = 0.7;
  fl.frequency.setValueAtTime(f, t); fl.frequency.linearRampToValueAtTime(f2, t + d);
  v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(g, t + d * 0.35); v.gain.linearRampToValueAtTime(0.0001, t + d);
  src.connect(fl).connect(v).connect(a.destination); src.start(t, Math.random()); src.stop(t + d + 0.05);
}
// glug (a mouthful of beer), drag (breathing in, with the paper crackling for the spliff), exhale, hic
function pkFxSnd(kind, delay = 0, crackle = false){
  if (!pkSndOn()) return;
  const a = pkAudio(); if (!a || a.state !== "running") return;
  const t = a.currentTime + Math.max(0, delay);
  if (kind === "glug"){ pkTone(a, t, 150 + Math.random() * 40, 0.16, "sine", 0.3, 75); pkBurst(a, t + 0.02, 0.1, 420, 1.2, 0.12, "lowpass"); pkTone(a, t + 0.07, 320, 0.05, "sine", 0.08, 180); }
  else if (kind === "drag"){
    pkBreathSnd(a, t, 1.3, 900, 1700, 0.09);
    if (crackle) for (let i = 0; i < 14; i++) pkBurst(a, t + 0.1 + Math.random() * 1.1, 0.008, 2500 + Math.random() * 3000, 4, 0.05 + Math.random() * 0.06);
  }
  else if (kind === "exhale") pkBreathSnd(a, t, 1.8, 1300, 500, 0.08);
  else if (kind === "hic"){ pkTone(a, t, 520, 0.09, "triangle", 0.12, 900); pkBurst(a, t, 0.05, 1500, 2, 0.08); }
}
function pkFx(kind){
  const P = PK, sh = P && P.box && P.box.closest(".sheet"); if (!sh) return;
  pkFxStop(); pkAudioWake();
  const W = sh.clientWidth, Hh = sh.clientHeight, calm = pkCalm();
  const layer = document.createElement("div");
  layer.className = "pk-fx k-" + kind; layer.setAttribute("aria-hidden", "true");
  const held = kind === "chang" ? `<i class="fx-bottle"></i>` : `<i class="fx-stick"><b class="fx-paper"></b><b class="fx-end"></b><b class="fx-em"></b></i>`;
  const puffs = kind === "chang" ? 0 : kind === "spliff" ? 8 : 4;
  layer.innerHTML = `<i class="fx-vig"></i>${kind === "spliff" ? `<i class="fx-eye"></i>` : ""}${held}${"<s class=\"fx-puff\"></s>".repeat(puffs)}`;
  // (the tint is on its own, straight on the sheet: it mixes its colour with the game under it, which it can't from inside the layer)
  const tint = document.createElement("i"); tint.className = "pk-fx-tint k-" + kind; tint.setAttribute("aria-hidden", "true");
  sh.appendChild(tint); sh.appendChild(layer);
  const r = pkFxOn = {sheet:sh, layer, tint, anims:[], raf:0, t0:performance.now()};
  const an = (el, frames, o) => { if (!el || !el.animate) return; const x = el.animate(frames, Object.assign({fill:"both", easing:"ease-in-out"}, o)); r.anims.push(x); return x; };
  const $l = s => layer.querySelector(s);
  // what's in your hand: it comes up from the bottom right to your mouth (the bottom middle of the screen), then goes again
  let use = 0;                                                                                 // how long having it takes, in seconds
  if (kind === "chang"){
    const bh = Math.min(Hh * 0.82, W * 1.9), bw = bh * 58 / 132, b = $l(".fx-bottle");
    Object.assign(b.style, {width:bw + "px", height:bh + "px"});
    const at = (x, y, a) => `translate(${x - bw / 2}px,${y}px) rotate(${a}deg)`;
    use = 3.2;
    an(b, [{transform:at(W * 1.25, Hh * 1.3, 245)}, {transform:at(W * 0.55, Hh * 1.03, 202), offset:0.2}, {transform:at(W * 0.5, Hh * 1.02, 189), offset:0.34},
      {transform:at(W * 0.5, Hh * 1.01, 181), offset:0.55}, {transform:at(W * 0.5, Hh * 1.0, 176), offset:0.7}, {transform:at(W * 0.56, Hh * 1.04, 200), offset:0.84},
      {transform:at(W * 1.25, Hh * 1.35, 248)}], {duration:use * 1000});
    [1.05, 1.4, 1.75, 2.1].forEach(t => pkFxSnd("glug", t));
  } else {
    const spl = kind === "spliff", L = W * (spl ? 0.6 : 0.56), T = W * (spl ? 0.09 : 0.08), s = $l(".fx-stick");
    Object.assign(s.style, {width:L + "px", height:T + "px"});
    const at = (x, y, a) => `translate(${x}px,${y - T / 2}px) rotate(${a}deg)`;
    use = spl ? 3.4 : 2.8;
    an(s, [{transform:at(W * 1.1, Hh * 1.1, -14)}, {transform:at(W * 0.4, Hh + T * 0.1, -32), offset:0.24}, {transform:at(W * 0.4, Hh, -30), offset:0.62},
      {transform:at(W * 0.58, Hh * 1.02, -24), offset:0.8}, {transform:at(W * 1.15, Hh * 1.18, -10)}], {duration:use * 1000});
    // the end glows as you breathe in
    an($l(".fx-em"), [{opacity:0.35, transform:"scale(.85)"}, {opacity:0.35, transform:"scale(.85)", offset:0.25}, {opacity:1, transform:"scale(1.25)", offset:0.58},
      {opacity:0.45, transform:"scale(.9)", offset:0.75}, {opacity:0.35, transform:"scale(.85)"}], {duration:use * 1000});
    pkFxSnd("drag", use * 0.27, spl); pkFxSnd("exhale", use * 0.82);
    // then you breathe the smoke out, up across the screen
    layer.querySelectorAll(".fx-puff").forEach((p, i) => {
      const sz = W * (spl ? 0.55 + Math.random() * 0.45 : 0.35 + Math.random() * 0.25), dx = (Math.random() - 0.5) * W * 0.7;
      Object.assign(p.style, {width:sz + "px", height:sz + "px", left:(W - sz) / 2 + "px", top:(Hh * 0.95 - sz / 2) + "px"});
      an(p, [{opacity:0, transform:"translate(0,0) scale(.25)"}, {opacity:spl ? 0.62 : 0.45, transform:`translate(${dx * 0.3}px,${-Hh * 0.12}px) scale(.8)`, offset:0.18},
        {opacity:0, transform:`translate(${dx}px,${-Hh * (0.55 + Math.random() * 0.25)}px) scale(${spl ? 2.4 : 1.8})`}],
        {duration:(spl ? 3600 : 2800) + Math.random() * 600, delay:(use * 0.84 + i * 0.16) * 1000, easing:"cubic-bezier(.2,.6,.4,1)"});
    });
  }
  // then how it feels, for this many seconds after
  const feel = kind === "chang" ? 9 : kind === "spliff" ? 11 : 8, start = use * (kind === "chang" ? 0.75 : 0.85), total = start + feel;
  const ms = s => s * 1000, f = t => Math.min(1, Math.max(0, t / total));
  if (kind === "spliff"){
    an(tint, [{opacity:0}, {opacity:0, offset:f(start)}, {opacity:1, offset:f(start + 1.5)}, {opacity:1, offset:f(total - 2)}, {opacity:0}], {duration:ms(total), easing:"linear"});
    // heavy eyelids: the opening narrows, droops, blinks once, and opens again at the end
    // (its height, not a squash, so the dark round it always reaches the edges of the screen)
    const e = (s, t) => ({height:s * 100 + "%", offset:f(t)});
    an($l(".fx-eye"), [e(1.5, 0), e(1.5, start - 0.4), e(0.84, start + 1.1), e(0.74, start + 3.5), e(0.06, start + 4), e(0.8, start + 4.6), e(0.7, start + 7.5), e(1.5, total)],
      {duration:ms(total), easing:"ease-in-out"});
  } else {
    an(tint, [{opacity:0}, {opacity:0, offset:f(start)}, {opacity:1, offset:f(start + 1.5)}, {opacity:1, offset:f(total - 2.5)}, {opacity:0}], {duration:ms(total), easing:"linear"});
  }
  // the edges darken as it comes on, and breathe (slowly for the cigarette)
  an($l(".fx-vig"), [{opacity:0}, {opacity:0.9, offset:Math.min(0.3, f(use * 0.4))}, {opacity:0.55, offset:f(start + 1)}, {opacity:0.85, offset:f(start + 3)}, {opacity:0.5, offset:f(start + 5)}, {opacity:0.8, offset:f(start + 7)}, {opacity:0}],
    {duration:ms(total), easing:"ease-in-out"});
  if (kind === "chang") [start + 2.6, start + 6.1].forEach(t => pkFxSnd("hic", t));
  // the screen itself: swaying when drunk, drifting when stoned, a slow breath when relaxed
  const tick = now => {
    if (pkFxOn !== r) return;
    const e = (now - r.t0) / 1000;
    if (e > total + 0.2){ pkFxStop(); return; }
    const k = Math.max(0, Math.min(1, (e - start) / 1.6, (total - e) / 2.5));
    const A = k * k * (3 - 2 * k), tau = Math.PI * 2;
    if (!calm && A > 0){
      let rot = 0, tx = 0, ty = 0, sc = 1;
      if (kind === "chang"){ rot = 2.6 * Math.sin(tau * e / 3.2) + 0.8 * Math.sin(tau * e / 1.3); tx = 16 * Math.sin(tau * e / 2.4 + 1); ty = 7 * Math.sin(tau * e / 1.7); sc = 1.06; }
      else if (kind === "spliff"){ rot = 1.1 * Math.sin(tau * e / 5.5); tx = 7 * Math.sin(tau * e / 4.1 + 0.5); ty = 4 * Math.sin(tau * e / 3.3); sc = 1.03; }
      else { sc = 1.012 - 0.012 * Math.cos(tau * e / 4.4); ty = 3 * Math.sin(tau * e / 4.4); }
      Object.assign(sh.style, {rotate:(rot * A).toFixed(3) + "deg", translate:`${(tx * A).toFixed(2)}px ${(ty * A).toFixed(2)}px`, scale:(1 + (sc - 1) * A).toFixed(4)});
    } else Object.assign(sh.style, {rotate:"", translate:"", scale:""});
    r.raf = requestAnimationFrame(tick);
  };
  r.raf = requestAnimationFrame(tick);
}
