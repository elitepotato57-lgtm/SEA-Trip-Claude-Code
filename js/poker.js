/* ============================================================
   Poker (Texas Hold'em, no limit) in Friends › Play: the table on screen, talking to Firebase, play tokens, a beach table.
   The rules and the fair dealing are in js/poker-core.js (tested in tests/poker.js).
   Firebase (rules in firebase/database.rules.json):
     parties/{pid}.s  {p:[uid…], c:{host, cur:"TOK", sb: tokens a chip is worth (the small blind, a hundredth of the buy-in), dl: the host's country, buy, rb, seats, b0, t, pv}}   what the host picked (Play again: a new game k)
     poker/{pid}/{k}/h/{n}/{id}  hand n of game k: one entry for each thing a phone did, {u, a, t: the database's clock, …}.
                                 Each phone adds only its own entries and nothing is ever changed, so no phone can rewrite a hand.
     poker/{pid}/{k}/t/{uid}     {n, tab}: the table after the last hand this phone finished, so a phone that was away catches up fast.
   The chips are play tokens (Dylan, 19 Dec 2026; the blinds are a hundredth and a fiftieth of the buy-in since 21 Dec): nothing is paid or owed, and Split costs never sees it.
     pkboard/{uid}/{pid_k}       {n: tokens up or down in that game, t}: the running leaderboard (each phone writes its own).
   Hands are followed with the database's event stream; between events only entries newer than the last one seen are asked for (a hand's log is 10-45 KB, mostly the shuffles).
   ============================================================ */
// play tokens, not money (Dylan, 19 Dec 2026): the small blind is a hundredth of the buy-in; chips are counted in small blinds inside the game.
// Amounts are plain numbers: the wooden chips beside them say they're tokens (the old 🪙 went on 20 Dec 2026)
const PK_SB = 5;
// the buy-in in tokens, 500 up to 250,000 (Dylan, 20 Dec 2026); the blinds go up with it (Dylan, 21 Dec 2026: 1,000 plays
// 10/20, 10,000 plays 100/200): the big blind is a fiftieth of the buy-in, so everyone always starts with 50 big blinds
const PK_BUYS = [500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000];
// a buy-in typed in tokens: from 100 to 250,000; nothing typed yet is 1,000
const PK_BUY_MIN = 100, PK_BUY_MAX = 250000, PK_BUY_DEF = 1000;
const pkNum = v => parseFloat(String(v == null ? "" : v).replace(/[, ]/g, ""));
const pkBuyTok = v => { const x = pkNum(v); return x > 0 ? Math.max(PK_BUY_MIN, Math.min(PK_BUY_MAX, Math.round(x))) : PK_BUY_DEF; };
// the small blind (what one chip is worth, in tokens) for a buy-in
const pkBlindFor = tok => Math.max(1, Math.round(pkBuyTok(tok) / 100));
// the host's choice for a buy-in: {sb, buy in chips}
function pkBuyCfg(tok){
  const sb = pkBlindFor(tok);
  return {sb, buy:Math.round(pkBuyTok(tok) / sb)};
}
const pkBlindTxt = tok => { const cfg = pkBuyCfg(tok); return `blinds ${pkAmt(1, cfg)} and ${pkAmt(PK_BB, cfg)}`; };
function pkBuyNote(v){
  const x = pkNum(v), cfg = pkBuyCfg(v);
  if (!(x > 0)) return `Type any amount from ${fmtNum(PK_BUY_MIN)} to ${fmtNum(PK_BUY_MAX)} tokens.`;
  if (x < PK_BUY_MIN) return `The least is ${fmtNum(PK_BUY_MIN)} tokens.`;
  if (x > PK_BUY_MAX) return `The most is ${fmtNum(PK_BUY_MAX)} tokens.`;
  return `${pkAmt(cfg.buy, cfg)} tokens, ${pkBlindTxt(v)}.`;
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
    "It’s play tokens: the host picks how many everyone starts with, and the blinds go up with it (1,000 tokens plays 10 and 20, 10,000 plays 100 and 200). The leaderboard keeps everyone’s running total over every game.",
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
  if (P.crab && typeof pkCrabEnd === "function") pkCrabEnd(P);
  if (typeof pkCmStop === "function") pkCmStop(P);
  [P.live, P.prev].forEach(H => { if (H && H.stop) H.stop(); });
}
function pkBoot(ctx, k, cfg){
  pkStop();
  PK = {pid:ctx.pid, k, cfg:Object.assign({}, cfg, {seats:gmArr(cfg.seats)}), me:ctx.me, ctx, box:null, built:false, actSig:"",
    n:1, tab:null, live:null, prev:null, showUntil:0, sent:{}, pend:{}, clock:{off:0, rt:Infinity, at:0, seen:-Infinity},
    fx:new Map(), ui:{raise:false, v:0, menu:false, added:0}, busy:"", loading:true, msg:"", recorded:false, ticks:0, timer:0, warned:false,
    shufOff:Math.floor(Math.random() * PK_SHUFS.length), openAt:Date.now()};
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
// the showdown, slowly (Dylan, 20 Dec 2026): whoever bet or raised last shows first (else the first after the button), then round
// the table; each player's two cards are turned over one at a time and their hand named, and only once everyone's is up is the
// winner announced. at: when each player starts turning theirs over (seconds after the hand ended); win: when the winner is announced.
// skip: your own phone doesn't wait for your own cards, which it shows anyway
const PK_SD0 = 0.7;                 // the first hand starts turning over
const PK_SD_STEP = 2;               // then the next, every 2 seconds
const PK_SD_CARD = 0.65;            // the second card after the first
function pkSdPlan(s, skip){
  const i0 = s.parts.indexOf(s.btn), round = s.parts.slice(i0 + 1).concat(s.parts.slice(0, i0 + 1)), live = round.filter(u => !s.folded[u]);
  let i = 0;
  for (let j = s.log.length - 1; j >= 0; j--){ const e = s.log[j]; if (e.st === s.street && (e.a === "bet" || e.a === "r")){ i = Math.max(0, live.indexOf(e.u)); break; } }
  const order = live.slice(i).concat(live.slice(0, i)).filter(u => u !== skip);
  return {order, at:u => PK_SD0 + Math.max(0, order.indexOf(u)) * PK_SD_STEP, win:PK_SD0 + order.length * PK_SD_STEP};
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
    P.showUntil = Date.now() + (!shown ? 0 : s.res && s.res.showdown ? 8700 + pkSdPlan(s, P.me).win * 1000 : 4800);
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
  // the next hand waits for this phone to finish showing the last one (its key is sent once it's off the screen), so a slow
  // showdown never eats into your turn: before, a friends' hand dealt on and your 15 seconds ran out unseen (Dylan, 21 Dec 2026)
  if (s.stage === "keys" && s.parts.includes(me) && !s.keys[me] && P.prev && Date.now() < P.showUntil) return;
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
  const H = P.live;
  // the last hand goes when its time's up, or at once if it's somehow your turn in the next one
  const mineNow = H && H.s && H.s.stage === "bet" && H.s.toAct === P.me;
  if (P.prev && (Date.now() >= P.showUntil || mineNow)){ if (P.prev.stop) P.prev.stop(); P.prev = null; pkAuto(); pkRender(); }
  if (P.loading || !H || !H.s || !H.loaded) return;
  const s = H.s, w = pkWatch(s, pkNow(), P.me);
  if (w) pkSend(w, `watch:${s.stage}:${s.street}:${s.tLast}`);
  // practice: a bot keeps the time on you, as the others' phones would
  else if (P.local) for (const b of P.bots){ const wb = pkWatch(s, Date.now(), b); if (wb){ pkSend(wb, `watch:${s.stage}:${s.street}:${s.tLast}`, H.n, b); break; } }
  if (P.ticks % 3 === 0) pkRender();
  if (typeof pkCmThink === "function") pkCmThink();                                // the commentator (js/poker-extra.js)
  if (P.ticks % 4 === 0 && typeof pkCrabCheck === "function") pkCrabCheck();         // the crab, once a game (js/poker-extra.js)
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
  const c = Object.assign({bots:3, tok:PK_BUY_DEF}, lsGet("pk-bots", null) || {});
  const head = `<div class="sheet-head"><div><h2 id="gm-t">🤖 Poker practice</h2><div class="note" id="gm-sub">Against bots, on this phone only</div></div>
      <div class="row gm-headbtns"><button class="icon-btn gm-mmb" type="button" id="gmMeme" aria-label="Send a meme">😂</button><button class="icon-btn gm-help" type="button" id="gmHelp" aria-label="How to play">?</button><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div></div>`;
  gmEnd(); gmCache = {};
  const pid = "local" + Date.now().toString(36);
  openSheet(`${head}<div class="gm" id="gmBox" data-pid="${pid}"></div>`, "gm-t");
  const box = $("#gmBox");
  pkBeach(box);
  $("#gmHelp").onclick = () => gmShowRules("poker", $("#sheetRoot .sheet"));
  // memes work in practice too, on this phone only (nothing is sent)
  let lctx = {pid, me:(typeof frMyId === "function" && frMyId()) || "me", local:true, party:{m:{}}};
  $("#gmMeme").onclick = () => mmPicker(lctx);
  const setup = () => {
    pkLob(box, true); pkFit(box);
    box.innerHTML = `<div class="gm-lobby pk-lobby"><div class="pk-set pk-panel">
      <div class="field"><span>How many bots</span><div class="flags">${[1, 2, 3, 4, 5].map(b => `<button class="chip" type="button" data-pkn="${b}" aria-pressed="${b === c.bots}">${b}</button>`).join("")}</div></div>
      <div class="field"><span>Everyone starts with (tokens; ${esc(pkBlindTxt(c.tok))})</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${b === c.tok}">${PK_TK}${esc(fmtNum(b))}</button>`).join("")}</div></div>
      <p class="note">The bots bet with good hands, call when the price is right and bluff now and then. Practice games count on the practice tally below, not the leaderboard.</p></div>
      <button class="btn primary wide pk-wood go" type="button" id="pkDeal">Deal (${c.bots + 1} players)</button>
      <div class="pk-panel">${pkTallyLocalHTML()}</div></div>`;
    box.querySelectorAll("[data-pkn]").forEach(b => b.onclick = () => { c.bots = +b.dataset.pkn; setup(); });
    box.querySelectorAll("[data-pkb]").forEach(b => b.onclick = () => { c.tok = +b.dataset.pkb; setup(); });
    $("#pkDeal").onclick = () => { lsSet("pk-bots", c); deal(); };
  };
  const deal = () => {
    const me = (typeof frMyId === "function" && frMyId()) || "me", m = {[me]:frState().name || "Me"};
    PK_BOT_NAMES.slice(0, c.bots).forEach((n, i) => m["bot" + (i + 1)] = n);
    const seats = gmShuffle(Object.keys(m));
    let party = {g:"poker", h:me, m, k:1, s:{p:seats, c:{host:me, cur:"TOK", ...pkBuyCfg(c.tok), dl:S.country || "TH", rb:true, seats, b0:gmRand(seats.length), t:Date.now(), pv:PK_PV}}};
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
      // only the clock moved on (but an animation that's only now been given its start, such as the winning cards lighting up, is set)
      if (pkNoDelay(old) === pkNoDelay(at.value) && !(!/animation-delay/.test(old || "") && /animation-delay/.test(at.value))) continue;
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
   and up to 1.8% wider, as wide as it goes with its brass corners still on the screen (Dylan circled one cut off, 20 Dec 2026). PK_GROW is [wider, taller], worked out by pkFit from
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
  return [+(1 + 0.018 * grow / 65).toFixed(4), +(1 + grow / 654).toFixed(4)];        // (wider only so far that the brass corners stay on screen)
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
/* The holes are drawn in perspective: narrower at the top, the outer ones leaning out. Each hole's left and right edge where its top
   and bottom are (PK_HOLE_Y), measured on the table picture to a tenth of a pixel (20 Dec 2026, third round: Dylan wants the cards
   to fit "down to the pixel"). A card in a hole is as wide as the hole's bottom, leant like the hole (skewX) and cut to the hole's
   exact outline, rounded corners and all (a clip-path in percentages of the card, so it fits on every screen; a 3D tilt would do the
   same but phones draw it blurry). The table's growth (PK_GROW) is included. pkHoleFit gives the card's middle, size, lean and outline. */
const PK_HOLES = [[201.8, 262.9, 187.1, 253.7], [274.3, 335.4, 265.9, 331.9], [347.1, 408.1, 344.2, 411.0], [419.1, 480.8, 423.1, 489.1], [491.8, 552.6, 501.1, 567.2]];
const PK_HOLE_Y = [564.5, 640.5], PK_HOLE_R = 6.5;                                    // (the holes' corners are rounded this much)
function pkHoleFit(i){
  const [tl, tr, bl, br] = PK_HOLES[i].map(pkMx), yt = pkMy(PK_HOLE_Y[0]), yb = pkMy(PK_HOLE_Y[1]);
  const H = yb - yt, w = br - bl, ins = Math.max(0, (w - (tr - tl)) / 2), k = ((bl + br) - (tl + tr)) / 2 / H;
  const r2 = v => Math.round(v * 100) / 100;
  // the outline in the card's own (unleant) square: a trapezoid, each corner rounded by an arc touching both its sides
  const P = [[ins, 0], [w - ins, 0], [w, H], [0, H]], pts = [];
  P.forEach((c, j) => {
    const a = P[(j + 3) % 4], b = P[(j + 1) % 4];
    const u1 = [a[0] - c[0], a[1] - c[1]], u2 = [b[0] - c[0], b[1] - c[1]], n1 = Math.hypot(...u1), n2 = Math.hypot(...u2);
    const e1 = [u1[0] / n1, u1[1] / n1], e2 = [u2[0] / n2, u2[1] / n2], ang = Math.acos(e1[0] * e2[0] + e1[1] * e2[1]);
    const d = PK_HOLE_R / Math.tan(ang / 2), bis = [e1[0] + e2[0], e1[1] + e2[1]], nb = Math.hypot(...bis);
    const o = [c[0] + bis[0] / nb * PK_HOLE_R / Math.sin(ang / 2), c[1] + bis[1] / nb * PK_HOLE_R / Math.sin(ang / 2)];
    const s1 = [c[0] + e1[0] * d, c[1] + e1[1] * d], s2 = [c[0] + e2[0] * d, c[1] + e2[1] * d];
    let a1 = Math.atan2(s1[1] - o[1], s1[0] - o[0]), a2 = Math.atan2(s2[1] - o[1], s2[0] - o[0]);
    if (a2 < a1) a2 += 2 * Math.PI;
    if (a2 - a1 > Math.PI) a1 += 2 * Math.PI;                                         // (the short way round)
    for (let t = 0; t <= 4; t++){ const q = a1 + (a2 - a1) * t / 4; pts.push([o[0] + PK_HOLE_R * Math.cos(q), o[1] + PK_HOLE_R * Math.sin(q)]); }
  });
  return {x: r2(((tl + tr) / 2 + (bl + br) / 2) / 2), y: r2((yt + yb) / 2), w: r2(w), h: r2(H), sk: r2(Math.atan(k) * 180 / Math.PI),
    clip: `polygon(${pts.map(([x, y]) => `${r2(x / w * 100)}% ${r2(y / H * 100)}%`).join(",")})`};
}
// a card lying in hole i: where it goes and its shape
const pkHoleStyle = i => { const f = pkHoleFit(i); return `left:${pkU(f.x)};top:calc(${f.y} * var(--u) + var(--dy));width:${pkU(f.w)};height:${pkU(f.h)};--sk:${f.sk}deg;--clip:${f.clip}`; };
const PK_DEAL = [378, 352], PK_POT = [378, 468], PK_MYBET = [378, 838], PK_PLACE = [378, 690], PK_MSG = [378, 772];
const PK_TALLY = [668, 246];                                            // the running tally's sign, on the sand right of the dealer
const PK_MINE = [[189, 1104], [322, 1105]], PK_MYFACE = [453.5, 1116.5], PK_MYSTACK = [570, 1115];
// in the sand just above the tray: the chat button (right of the table's bottom corner) and the peek switch (where Dylan drew it)
const PK_CHATB = [548, 950], PK_PEEKT = [86, 952];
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
// carved suit in the middle (bigger on an ace). Crimson hearts, amber diamonds. The jacks, queens and kings are the twelve cards of
// Dylan's court-card sheet, whole, their corners as drawn (20 Dec 2026, third round), printed on the same linen paper.
// flip: the card is turned over as it lands (the animation-delay for it), from its back to its face
const pkSuitRed = c => (c & 3) === 1 || (c & 3) === 2;
const PK_SUITC = "cdhs";
function pkCardHTML(c, cls = "", st = "", flip = "", key = ""){
  const at = (key ? ` data-k="${key}"` : "") + (st ? ` style="${st}"` : "");
  if (c == null || c < 0) return `<span class="pk-c back ${cls}"${at} role="img" aria-label="A card, face down"></span>`;
  const r = c >> 2, su = PK_SUITC[c & 3], court = r >= 9 && r <= 11, ix = `<b class="pk-ix">${pkRankTxt(c)}<i class="pk-su ${su}"></i></b>`;
  const face = court ? `<span class="pk-cf ct" style="--ct:${(c & 3) * 3 + r - 9}"></span>`
    : `<span class="pk-cf${r === 12 ? " ace" : ""}">${ix}<em class="pk-pip ${su}"></em>${ix.replace("pk-ix", "pk-ix bt")}</span>`;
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
// (drop: for each chip, when it drops onto the stack, or "" for a chip that was already there)
const pkStackOf = (list, drop = () => "") => `<span class="pk-stk" style="height:${pkU(23.1 + (list.length - 1) * 2.81)}">${list.map((c, k) => (d => `<i data-k="c${k}"${d ? ` class="dr"` : ""} style="--c:${c};bottom:${pkU(k * 2.81)}${d ? ";" + d : ""}"></i>`)(drop(k))).join("")}</span>`;
// a bet: its chips in one stack, the biggest on top
const pkStackHTML = (tokens, drop) => { const l = pkChipList(tokens); return l.length ? `<span class="pk-stks" aria-hidden="true">${pkStackOf(l.reverse(), drop)}</span>` : ""; };
// the pot: up to three stacks, a kind of chip in each (the biggest in the middle), growing with the pot
function pkPotPile(tokens, drop = () => ""){
  const stacks = [];
  for (const c of pkChipList(tokens, 21)){
    const top = stacks[stacks.length - 1];
    if (top && top.length < 7 && (top[0] === c || stacks.length >= 3)) top.push(c);
    else if (stacks.length < 3) stacks.push([c]);
  }
  if (!stacks.length) return "";
  const order = stacks.length === 3 ? [stacks[1], stacks[0], stacks[2]] : stacks;
  return `<span class="pk-pile" aria-hidden="true">${order.map((st, i) => pkStackOf(st.reverse(), k => drop(i, k))).join("")}</span>`;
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
    pose = until(a, 0) ? "idle" : until(a, 0.9 * f) ? "count" : until(a, 2.1 * f) ? "collect" : until(a, 4 * f) ? "win" : until(a, 4.8 * f) ? "clear" : "shuffle"; }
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
  // who's who: wooden D, SB and BB buttons by the dealer and the blinds (Dylan, 20 Dec 2026)
  const btnU = s.parts.length ? s.btn : null, sbU = s.parts.length ? s.sbU : null, bbU = s.parts.length ? s.bbU : null;
  const dealer = u => { const t = [[btnU, 0, "Dealer"], [sbU, 1, "Small blind"], [bbU, 2, "Big blind"]].filter(([w]) => w === u);
    return t.length ? `<span class="pk-pos">${t.map(([, b, n]) => `<i style="--b:${b}" role="img" aria-label="${n}" title="${n}"></i>`).join("")}</span>` : ""; };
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
  const board = s.cards.slice(0, 5), shuffling = !over && (s.stage === "keys" || s.stage === "shuffle");
  // the showdown: once the last card on the board has landed, each hand is turned over in turn, then the winner (pkSdPlan)
  const sd = showdown ? pkSdPlan(s, me) : null;
  const sdOff = sd ? Math.max(0, ...board.map((c, i) => c == null ? 0 : boardK(i) + FLY + 0.6 - fxAge("b" + i) + fxAge("win"))) : 0;
  const sdAt = u => sd ? sdOff + sd.at(u) : 0, winAt = sd ? sdOff + sd.win : 0;
  const winNow = winners.size > 0 && (!sd || fxAge("win") >= winAt);
  // the five cards that won light up as the winner is announced
  const hlD = sd ? fx("win", winAt, 0.5) : "", hlOf = c => winFive.has(c) ? (hlD ? " hl hlw" : " hl") : "", hlSt = c => winFive.has(c) && hlD ? hlD : "";
  // (a card that lights up is drawn afresh, so its glow starts from now rather than from an old animation's start)
  const hlK = c => winFive.has(c) && hlD ? "h" : "";
  const seatHTML = (u, sp) => {
    const [x, y] = sp, folded = inHand(u) && s.folded[u], away = !!view.out[u] && !inHand(u), [say, si] = inHand(u) ? lastSay(u) : [null, -1], shown = shownOf(u);
    const allin = inHand(u) && s.allin[u] && !folded && !over, turn = betting && s.toAct === u;
    // their two cards land one at a time; at a showdown they're turned over
    const cards = shown ? `<div class="pk-hole open">${shown.map((c, k) => pkCardHTML(c, "sm" + (showdown ? " sd" : "") + hlOf(c), hlSt(c), showdown ? fx("show:" + u, sdAt(u) + k * PK_SD_CARD, 0.85) : "", "o" + k + hlK(c))).join("")}</div>`
      : inHand(u) && dealt && !folded ? `<div class="pk-hole">${[0, 1].map(k => { const d = fx("deal", holeIn(u, k), 0.15); return pkCardHTML(null, "sm" + (d ? " in" : ""), d); }).join("")}</div>` : "";
    const pop = si >= 0 ? fx("l" + si, 0, 0.45) : "", sayT = say ? pkSayTxt(say, cfg) : "";
    const label = showdown && best[u] ? (d => `<div data-k="hand" class="pk-say hand${d ? " pop" : ""}" title="${esc(best[u].name)}"${d ? ` style="${d}"` : ""}>${esc(pkShort(best[u]))}</div>`)(fx("hand:" + u, sdAt(u) + PK_SD_CARD + 0.8, 0.45))
      : say && !over && !folded && !((say.a === "sb" || say.a === "bb") && !say.all) ? `<div data-k="say${si}" class="pk-say ${pkSayKind(say)}${sayT.length > 6 ? " s" : ""}${pop ? " pop" : ""}"${pop ? ` style="${pop}"` : ""}>${esc(sayT)}</div>` : "";
    return `<div data-k="s:${esc(u)}" class="pk-seat${x > 378 ? " r" : ""}${turn ? " turn" : ""}${folded ? " fold" : ""}${away ? " out" : ""}${winNow && winners.has(u) ? " win" : ""}" style="${pkAt(x, y)};--ss:${ss}">
      ${cards}${turn ? `<i class="pk-glow" data-k="glow" aria-hidden="true"></i>` : ""}<div class="pk-av${pkPic(u) ? " ph" : ""}" data-cu="${esc(u)}">${pkFace(u, (ctx.party.m || {})[u])}${ring(u)}${dealer(u)}${folded ? `<i class="pk-folded" role="img" aria-label="Folded"></i>` : ""}</div>
      <div class="pk-plate${folded && !over ? " solo" : ""}"><div class="pk-nm">${nameOf(u)}</div>${folded && !over ? ""
        : `<div class="pk-st${away ? " out" : ""}">${away ? "Away" : allin ? "All in" : PK_TK + esc(pkAmtS(stackOf(u) || 0, cfg))}</div>`}</div>${turn && !over ? `<div data-k="think" class="pk-say think">Thinking…</div>` : label}</div>`;
  };
  // a bet on the felt: its chips and the amount, green once it matches the biggest bet, amber while it's short of it; it lands
  // with the chip that flies to it
  const chipIn = new Set(["sb", "bb", "c", "bet", "r"]);
  const lastIn = u => { for (let i = s.log.length - 1; i >= 0; i--){ const e = s.log[i]; if (e.u === u && e.st === s.street && chipIn.has(e.a) && e.v > 0) return i; } return -1; };
  const betHTML = u => {
    const b = betting && inHand(u) ? s.bets[u] : 0; if (!b) return "";
    const [cx, cy] = betSpot(u), even = b >= s.curBet || s.allin[u], li = lastIn(u), d = li >= 0 ? fx("l" + li, COIN - 0.05, 0.4) : "";
    const drop = k => fx(`bs${u}:${b}:${k}`, COIN - 0.08 + k * 0.035, 0.4);
    return `<div data-k="bet:${esc(u)}:${li}" class="pk-bet ${even ? "even" : "short"}${d ? " new" : ""}" style="${pkAt(cx, cy)}${u === me && seated ? "" : `;--bs:${ss}`}${d ? ";" + d : ""}">${pkStackHTML(b * tok, drop)}<span>${esc(pkShortNum(Math.round(b * tok)))}</span></div>`;
  };
  const pot = s.parts.reduce((a, u) => a + s.put[u] - (betting ? s.bets[u] : 0), 0) - (over ? pkUncalled(s)[1] : 0);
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
    for (let k = 0; k < 5; k++) flights += fly("fw" + k + w, "coin win", POT, posOf(w), fx("win", winAt + 1.1 + k * 0.12, 0.9), pkCoinHTML(c));
    flights += fly("fk" + w, "spark", posOf(w), posOf(w), fx("win", winAt + 2, 1.5), "✦✧✦");
  }
  // gifts: three chips from the giver to whoever gets them, and what was given floating up over each seat
  let gifts = "";
  (s.gifts || []).forEach((g, i) => {
    if (!(g.v > 0) || !seats.includes(g.u) || !seats.includes(g.to)) return;
    const d = fx("g" + i, 0, 1.2); if (!d) return;
    // (your own seat is in the tray, so yours floats up from just above it)
    const at = u => u === me && seated ? pt([453, 955]) : posOf(u), a = at(g.u), b = at(g.to), amt = esc(pkShortNum(Math.round(g.v * tok))), c = pkTopChip(g.v * tok);
    for (let k = 0; k < 3; k++) flights += fly(`fg${i}:${k}`, "coin", a, b, fx("g" + i, k * 0.12, COIN), pkCoinHTML(c));
    gifts += `<b class="pk-gift out" data-k="go${i}" style="left:${a[0]};top:${a[1]};${fx("g" + i, 0, 1.8)}">−${PK_TK}${amt}</b><b class="pk-gift" data-k="gi${i}" style="left:${b[0]};top:${b[1]};${fx("g" + i, COIN, 1.8)}">+${PK_TK}${amt}</b>`;
  });
  // the dealer's pose (her picture isn't part of the redraw: only which pose shows changes)
  const turnId = betting && s.toAct ? `t${s.street}:${s.log.length}` : "";
  // (a shuffle counts from when this phone first saw it, even on a table just opened: there's nothing it could have missed)
  if (shuffling && !P.fx.has(H.n + ":shuf")) P.fx.set(H.n + ":shuf", now);
  const dp = pkDlrPose({hi:P.dlrHi > now ? (P.dlrHi - now) / 1000 : 0, over, won:winners.size > 0, fast:!(s.res && s.res.showdown), shuffling, n:H.n, age:id => fxAge(id) - (id === "win" ? winAt : 0),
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
  pkSounds(H, s, over, winners, order, board, myTurn, fxAge, {shuffling, sweepSt, GAP, FLY, COIN, boardK, winAt, sd:sd ? sd.order.map(u => sdAt(u)) : [], swept:sweepSt >= 0 ? Object.keys(swept(sweepSt)).length : 0});
  if (typeof pkCmTick === "function") pkCmTick(H, s, {fxAge, dealt, board, over, winners, winAt, showdown, best, potNow, pot});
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
  const potGo = over && winners.size ? fx("win", winAt + 1.1, 0.45) : "", potTok = Math.round(pot * tok);
  const potHTML = pot && !(over && winners.size && !potGo) ? `<div class="pk-pot${potGo ? " gone" : ""}" style="${pkAt(...PK_POT)}${others.length > 4 ? `;--bs:${Math.max(ss, .9)}` : ""}${potGo ? ";" + potGo : ""}">${pkPotPile(potTok, (i, k) => fx(`pc${i}:${k}`, COIN - 0.05 + i * 0.06 + k * 0.03, 0.4))}<small>Pot</small>${esc(pkShortNum(potTok))}</div>` : "";
  const placeCls = place.length > 12 ? " xl" : place.length > 8 ? " long" : "";
  const html = `${bar}
    ${(t => `<button class="pk-tally" type="button" id="pkTally" data-k="tally" style="${pkAt(...PK_TALLY)}" aria-label="Running tally: ${t > 0 ? "up" : t < 0 ? "down" : "level at"} ${esc(fmtNum(Math.abs(t)))} tokens over all your ${P.local ? "practice " : ""}games. Tap for everyone’s"><small>Tally</small><b class="${t > 0 ? "up" : t < 0 ? "down" : ""}">${esc(pkSigned(t))}</b></button>`)(pkMyTally())}
    <div class="pk-place${placeCls}" style="${pkAt(...PK_PLACE)}"><b>${esc(place)}</b><small><i class="pk-orn" aria-hidden="true"></i>♠\uFE0E Hold’em <span>♥\uFE0E</span><i class="pk-orn r" aria-hidden="true"></i></small></div>
    ${potHTML}
    ${dp.pose === "shuffle" ? pkShufHTML(shufWay, pkAt(378, 404)) : ""}
    <div class="pk-board">${board.map((c, i) => c == null ? "" : pkCardHTML(c, hlOf(c).trim(), pkHoleStyle(i) + (hlSt(c) ? ";" + hlSt(c) : ""), fx("b" + i, boardK(i) + FLY - 0.02, 0.6), "b" + i + hlK(c))).join("")}</div>
    ${win ? `<div class="pk-msg pk-win${win.me ? " good" : ""}${(n => n > 22 ? " xl" : n > 15 ? " long" : "")(win.big.replace(/<[^>]*>|&\w+;/g, "x").length)}" style="${pkAt(378, winY)};${fx("win", winAt + 1.3, 0.6)}" aria-live="polite"><small>${win.t}</small><b>${win.big}</b>${win.hand ? `<span>${win.hand}</span>` : ""}${win.many ? `<em>${msg}</em>` : ""}</div>`
      : ""}${win ? (sd && !winNow ? `<div class="pk-msg" style="${pkAt(...PK_MSG)}" aria-live="polite">Showdown!</div>` : "")
      : myTurn ? `<i class="pk-turnf" data-k="turnf" aria-hidden="true"></i><div data-k="yt${s.street}:${s.log.length}" class="pk-msg pk-yt" style="${pkAt(...PK_MSG)};${fx("yt" + s.street + ":" + s.log.length, 0, 0.5)}" aria-live="polite">${did}Your turn</div>`
      : `<div class="pk-msg${over && winners.has(me) ? " good" : ""}" style="${pkAt(...PK_MSG)}" aria-live="polite">${did}${msg}${waiting}</div>`}
    ${others.map((u, i) => seatHTML(u, spots[i] || [378, 640])).join("")}
    ${others.map(betHTML).join("")}${seated ? betHTML(me) : ""}
    ${flights}${gifts}`;
  // the tray: your two cards (turned over as they land), your face in the medallion and your tokens on the plaque
  const big = myLine.length > 12 ? " long" : "", amt = myIn && s.allin[me] && !s.folded[me] && !over ? "All in" : seated ? pkAmt(stackOf(me) || 0, cfg) : "Watching";
  const num = /^[\d,]+$/.test(amt);
  const peek = pkPeekOn() && !!myCards && !over && !s.folded[me];
  const mine = `<div class="pk-my${myIn && s.folded[me] ? " fold" : ""}${winNow && winners.has(me) ? " win" : ""}${myTurn ? " turn" : ""}${peek ? " peek" : ""}${peek && P.peeking ? " peeking" : ""}">
      <button type="button" class="pk-chatb" id="pkChat" style="${pkTA(...PK_CHATB)}" aria-label="Say something: emoji and quick chats" aria-haspopup="dialog"></button>
      <button type="button" class="pk-peekt" id="pkPeek" role="switch" aria-checked="${pkPeekOn()}" style="${pkTA(...PK_PEEKT)}" aria-label="Hold to peek at your cards"><i aria-hidden="true"></i><span aria-hidden="true">Peek</span></button>
      <div class="pk-mycards">${myIn && dealt ? (myCards ? myCards.map((c, i) => pkCardHTML(c, "big" + hlOf(c), pkTA(...PK_MINE[i]) + (hlSt(c) ? ";" + hlSt(c) : ""), fx("deal", holeIn(me, i) - 0.02, 0.6), "m" + i + hlK(c))).join("")
        : PK_MINE.map((p, i) => (d => pkCardHTML(null, "big" + (d ? " in" : ""), pkTA(...p) + (d ? ";" + d : ""), "", "m" + i))(fx("deal", holeIn(me, i), 0.15))).join("")) : ""}</div>
      ${myTurn ? `<i class="pk-glow me" data-k="glow" style="${pkTA(...PK_MYFACE)}" aria-hidden="true"></i>` : ""}${seated ? `<div class="pk-av me${pkPic(me) ? " ph" : ""}" data-cu="${esc(me)}" style="${pkTA(...PK_MYFACE)}">${pkFace(me, (ctx.party.m || {})[me] || frState().name || "Me")}${ring(me)}${dealer(me)}</div>` : ""}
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
    else if (chipIn.has(e.a) && e.v > 0){ pkSnd("lift"); pkSnd(e.all ? "allin" : "chip", t.COIN - 0.06); }
  }));
  if (order.length) once("deal", () => { for (let j = 0; j < order.length * 2; j++) pkSnd("deal", j * t.GAP); });
  board.forEach((c, i) => { if (c != null) once("b" + i, () => { pkSnd("deal", t.boardK(i)); pkSnd("flip", t.boardK(i) + t.FLY + 0.15); }); });
  // each bet swept into the pot clacks onto it, then the pot settles; each chip to the winner lands on their stack
  if (t.sweepSt >= 0) once("sw" + t.sweepSt, () => { const n = t.swept || 1; for (let k = 0; k < n; k++){ pkSnd("lift", k * 0.09); pkSnd("chip", k * 0.09 + t.COIN - 0.08); } pkSnd("stack", n * 0.09 + t.COIN); });
  // at a showdown each card turned over flicks, one at a time, before the winner's chips
  if (over && winners.size) once("win", () => { const n = winners.size, w = t.winAt || 0;
    t.sd.forEach(a => { pkSnd("flip", a + 0.3); pkSnd("flip", a + PK_SD_CARD + 0.3); });
    for (let k = 0; k < 5 * n; k++) pkSnd("chip", w + 1.1 + (k % 5) * 0.12 + 0.85); pkSnd("stack", w + 2.6); if (winners.has(P.me)) pkSnd("win", w + 1.1); });
  if (myTurn) once(`turn:${s.street}:${s.log.length}`, () => { pkSnd("turn"); try { if (navigator.vibrate) navigator.vibrate([70, 50, 70]); } catch(e){} });     // and a buzz where phones can (not iPhones)
  (s.gifts || []).forEach((g, i) => once("g" + i, () => { for (let k = 0; k < 3; k++){ pkSnd("lift", k * 0.12); pkSnd("chip", k * 0.12 + t.COIN - 0.06); } }));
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
// the quick chats are only in the chat button now (Dylan, 21 Dec 2026: not popping up after every hand)
const pkQuickOn = () => false;
function pkActSig(s, H, view, over){
  const P = PK, me = P.me, L = !over && s.stage === "bet" && s.toAct === me ? pkLegal(s, me) : null;
  const pre = !over && pkPreOn(s);
  return JSON.stringify([H.n, over, pkGameOver(view, P.cfg), view.seats.includes(me), view.seats.length, !!view.out[me], !!view.end, s.stage, s.toAct === me,
    s.parts.includes(me), !!s.folded[me], !!s.allin[me], !!s.shown[me], L, L ? s.curBet : 0, L ? s.parts.reduce((a, u) => a + s.put[u], 0) : 0, L ? s.log.length : 0, !!H.mine,
    pre ? [P.pre && P.pre.k, s.curBet - (s.bets[me] || 0)] : 0, pkQuickOn(), P.ui.hid === H.n]);
}
const pkRaiseLabel = (s, L) => `${s.curBet ? "Raise to" : "Bet"} ${pkAmt(PK.ui.v, PK.cfg)}${PK.ui.v === L.maxTo ? " (all in)" : ""}`;
const pkGoLabel = (s, L) => PK.ui.v === L.maxTo ? "All in" : `${s.curBet ? "Raise" : "Bet"} ${pkAmtS(PK.ui.v, PK.cfg)}`;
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
const pkQuickHTML = () => `<div class="pk-qrow" role="group" aria-label="Say something">${pkChats().map((t, i) => `<button type="button" class="pk-q" data-q="${i}">${esc(t)}</button>`).join("")}</div>`;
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
  if (L.raise){
    // a new turn starts at the smallest raise
    const vk = `${H.n}:${s.street}:${s.log.length}`;
    if (P.ui.vKey !== vk){ P.ui.vKey = vk; P.ui.v = L.minTo; }
    if (!(P.ui.v >= L.minTo && P.ui.v <= L.maxTo)) P.ui.v = L.minTo;
    const q = pkRaiseQ(s.curBet, L, s.parts.reduce((a, u) => a + s.put[u], 0)), to = s.curBet ? "Raise to" : "Bet";
    // the mockups' raise board, open on your turn above your cards (Dylan, 21 Dec 2026: a raise is one tap): MIN, ½ POT, POT,
    // 3X and ALL IN on its tabs, how much, and the slider with − and + at its ends; the gold Raise sends it
    return `<div class="pk-raise" role="group" aria-label="How much to ${to.toLowerCase()}">
      ${q.map(([n, x], i) => `<button class="pk-rq q${i}" type="button" data-rq="${x}" aria-pressed="${q.findIndex(e => e[1] === P.ui.v) === i}" aria-label="${n.replace("½", "Half")}: ${esc(pkAmt(x, cfg))}">${n}</button>`).join("")}
      <div class="pk-rlab">${to}: <b id="pkRamt">${esc(pkAmt(P.ui.v, cfg))}</b></div>
      <button class="pk-vb less" type="button" id="pkLess" aria-label="Less">−</button>
      <div class="pk-rs" id="pkR" role="slider" tabindex="0" aria-label="How much to ${to.toLowerCase()}" aria-valuemin="${L.minTo}" aria-valuemax="${L.maxTo}" aria-valuenow="${P.ui.v}"><i class="pk-rf"></i><b class="pk-rk"></b></div>
      <button class="pk-vb more" type="button" id="pkMore" aria-label="More">+</button></div>
      ${pkBtn("pkFold", "l", "Fold")}${call}${pkBtn("pkGo", "g", pkGoLabel(s, L), ` aria-label="${esc(pkRaiseLabel(s, L))}"`)}`;
  }
  return `${pkBtn("pkFold", "l", "Fold")}${call}`;                       // no raise left: all in, or the betting isn't reopened
}
// the raise board's tabs: the smallest raise, half the pot and the pot (Dylan, 21 Dec 2026; a pot raise is the bet plus the pot
// once you've called), three times the bet (the big blind when nobody has bet), and all in. pot: everything put in so far
function pkRaiseQ(curBet, L, pot = 0){
  const base = Math.max(curBet, PK_BB), clamp = x => Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)));
  const after = pot + (L.owe || 0);
  return [["Min", L.minTo], ["½ Pot", clamp(curBet + after / 2)], ["Pot", clamp(curBet + after)], ["3x", clamp(base * 3)], ["All in", L.maxTo]];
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
    ${S.dev === true && typeof pkCmOn === "function" ? `<button type="button" role="menuitem" data-pkm="cm">🎙️ Commentator ${pkCmOn() ? "off" : "on"}${P.local ? "" : " (for everyone)"}</button>
      <button type="button" role="menuitem" data-pkm="crab">🦀 Send the crab now (this phone)</button>` : ""}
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
  box.querySelectorAll("#pkView .pk-av[data-cu]").forEach(el => el.onclick = e => { e.stopPropagation(); pkPress(); pkGiftOpen(el.dataset.cu); });
  const cb = $("#pkChat", box); if (cb){ pkUnbind([cb]); cb.onclick = e => { e.stopPropagation(); pkPress(); pkChatOpen(); }; }
  const pt = $("#pkPeek", box); if (pt){ pkUnbind([pt]); pt.onclick = e => { e.stopPropagation(); pkPress(); pkPeekSet(!pkPeekOn()); }; }
  const mc = $("#pkMine .pk-mycards", box);
  if (mc){
    pkUnbind([mc]);
    mc.onpointerdown = e => { if (!pkPeekOn()) return; e.preventDefault(); try { mc.setPointerCapture(e.pointerId); } catch(x){} pkPeekHold(true); };
    mc.onpointerup = mc.onpointercancel = () => pkPeekHold(false);
  }
}
function pkMenu(w){
  const P = PK; P.ui.menu = false;
  if (w === "invite") pkInvite(P.ctx);
  else if (w === "board") pkShowTally();
  else if (w === "snd"){ pkSndToggle(); return; }
  else if (w === "camoff" && typeof pkCamStop === "function"){ pkCamStop(true); P.viewKey = ""; }
  else if (w === "ranks") pkShowRanks();
  else if (w === "fair") pkShowFair();
  else if (w === "cm" && typeof pkCmToggle === "function") pkCmToggle();
  else if (w === "crab" && typeof pkCrabGo === "function"){ pkRender(); setTimeout(() => { if (PK === P) pkCrabGo(); }, 300); return; }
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
/* ---------- say something, peek, give (Dylan, 20 Dec 2026, third round) ----------
   The chat button in the sand: the eight emoji and your own five quick chats (each at most 15 letters, kept on this phone; the
   usual ones to start with), popping up above your seat on every phone (as memes do: js/memes.js). Hold to peek: with the switch
   in the sand on, your cards lie face down in the tray and lift while you hold them. Tap someone's seat to give them tokens from
   your own stack: the gift is an entry in the hand's log (a:"g", v: who, m: chips), given when the hand ends (pkApplyEv). */
const PK_CHAT_N = 5;
function pkChats(){
  const a = lsGet("pk-chats", null);
  return (Array.isArray(a) ? a : MM_QUICK).map(mmClean).filter(Boolean).slice(0, PK_CHAT_N);
}
const pkChatSave = list => lsSet("pk-chats", list.map(mmClean).filter(Boolean).slice(0, PK_CHAT_N));
const pkChatClose = () => { const el = $("#pkChatP"); if (el) el.remove(); };
function pkChatOpen(mode){
  const P = pkcT(); if (!P) return;
  const sh = P.box.closest(".sheet"); if (!sh) return;
  if (!mode && $("#pkChatP")){ pkChatClose(); return; }
  pkChatClose(); pkGiftClose();
  const list = pkChats(), edit = mode === "edit";
  sh.insertAdjacentHTML("beforeend", `<div class="pk-chatp" id="pkChatP" role="dialog" aria-label="${edit ? "Your quick chats" : "Say something"}">
    ${edit ? `<b>Your quick chats</b><p>Up to ${PK_CHAT_N}, each up to ${MM_CHAT_MAX} letters. They pop up above your seat for everyone at the table.</p>
      ${Array.from({length:PK_CHAT_N}, (_, i) => `<input type="text" maxlength="${MM_CHAT_MAX}" data-qi="${i}" value="${esc(list[i] || "")}" aria-label="Quick chat ${i + 1}" autocomplete="off" enterkeyhint="done">`).join("")}
      <div class="pk-chatbar"><button type="button" data-qa="reset">The usual ones</button><button type="button" class="go" data-qa="save">Save</button></div>`
    : `<div class="pk-emo" role="group" aria-label="Emoji">${MM_EMOJI.map((e, i) => `<button type="button" data-emo="${i}" aria-label="Send ${e}">${e}</button>`).join("")}</div>
      <div class="pk-qc" role="group" aria-label="Quick chats">${list.map((t, i) => `<button type="button" data-qc="${i}">${esc(t)}</button>`).join("")}</div>
      <div class="pk-chatbar"><button type="button" data-qa="edit">Make your own</button><button type="button" data-qa="close">Close</button></div>`}</div>`);
  const el = $("#pkChatP");
  el.onclick = e => e.stopPropagation();
  el.querySelectorAll("[data-emo]").forEach(b => b.onclick = () => pkChatSend("e" + b.dataset.emo));
  el.querySelectorAll("[data-qc]").forEach(b => b.onclick = () => pkChatSend("t:" + list[+b.dataset.qc]));
  el.querySelectorAll("[data-qa]").forEach(b => b.onclick = () => {
    const a = b.dataset.qa;
    if (a === "close") pkChatClose();
    else if (a === "edit") pkChatOpen("edit");
    else if (a === "reset"){ pkChatSave(MM_QUICK); pkChatOpen("edit"); }
    else if (a === "save"){ pkChatSave([...el.querySelectorAll("[data-qi]")].map(i => i.value)); pkChatOpen("list"); toast("Saved your quick chats"); }
  });
  el.querySelectorAll("[data-qi]").forEach(i => i.onkeydown = e => { if (e.key === "Enter"){ e.preventDefault(); const n = el.querySelector(`[data-qi="${+i.dataset.qi + 1}"]`); if (n) n.focus(); else i.blur(); } });
}
function pkChatSend(id){
  const P = pkcT(); if (!P) return;
  pkPress(); pkChatClose();
  if (P === PK) P.quickSent = P.quickN;
  mmSend(P.ctx, id);
  if (P === PK) pkRender();
}
// hold to peek: the switch, and holding your cards
const pkPeekOn = () => lsGet("pk-peek", false) === true;
function pkPeekSet(on){ lsSet("pk-peek", !!on); if (PK){ PK.peeking = false; PK.viewKey = ""; pkRender(); } }
function pkPeekHold(on){
  const P = PK; if (!P || P.peeking === on) return;
  P.peeking = on;
  const m = P.box.querySelector(".pk-my"); if (m) m.classList.toggle("peeking", on);
  if (on) pkSnd("flip");
}
// someone's seat, tapped: who they are, and give them tokens
const PK_GIFTS = [10, 50, 100, 500, 1000, 5000];
const pkGiftClose = () => { const el = $("#pkGiftP"); if (el) el.remove(); };
function pkGiftOpen(u){
  const P = PK; if (!P || u === P.me) return;
  const sh = P.box.closest(".sheet"); if (!sh) return;
  if ($("#pkGiftP") && $("#pkGiftP").dataset.u === u){ pkGiftClose(); return; }
  pkGiftClose(); pkChatClose();
  const view = (P.live && P.live.s && P.live.s.tab) || {}, seats = view.seats || [], cfg = P.cfg, tok = pkTok(cfg);
  const H = P.prev || P.live, s = H && H.s, mine = Math.max(0, (seats.includes(P.me) && (P.live && P.live.s && P.live.s.over ? P.live.s.next : view).stacks[P.me]) || 0) * tok;
  // (the plain name: esc() puts it on the page, the confirm box escapes it itself)
  const name = frState().list[u] ? frNameOf(u) : ((P.ctx.party.m || {})[u] || "Friend"), cam = typeof pkCamHas === "function" && pkCamHas(u);
  const opts = PK_GIFTS.filter(t => t <= mine);
  sh.insertAdjacentHTML("beforeend", `<div class="pk-chatp gift" id="pkGiftP" data-u="${esc(u)}" role="dialog" aria-label="${esc(name)}">
    <div class="pk-gh">${frAvatar(u, 40, (P.ctx.party.m || {})[u])}<div><b>${esc(name)}</b><small>${PK_TK}${esc(pkAmt(((s && (s.over ? s.next : s.tab).stacks[u]) || 0), cfg))} tokens</small></div></div>
    ${seats.includes(P.me) && seats.includes(u) && mine >= tok ? `<p>Give ${esc(name)} tokens from your own stack (you have ${esc(fmtNum(mine))}). They get them when this hand ends.</p>
      <div class="pk-qc">${opts.map(t => `<button type="button" data-gv="${t}">${PK_TK}${esc(fmtNum(t))}</button>`).join("")}</div>
      <div class="pk-gown"><input type="number" inputmode="numeric" min="${tok}" max="${mine}" step="${tok}" id="pkGv" placeholder="Other amount" aria-label="How many tokens to give"><button type="button" class="go" id="pkGgo">Give</button></div>`
      : `<p>${seats.includes(P.me) ? "You've no tokens to give right now." : "Take a seat to give tokens."}</p>`}
    <div class="pk-chatbar">${cam ? `<button type="button" data-ga="cam">See them big</button>` : ""}<button type="button" data-ga="close">Close</button></div></div>`);
  const el = $("#pkGiftP");
  el.onclick = e => e.stopPropagation();
  const give = t => {
    t = Math.floor(+t / tok) * tok;
    if (!(t >= tok)){ toast(`At least ${fmtNum(tok)} tokens`); return; }
    if (t > mine){ toast(`You've only ${fmtNum(mine)} tokens`); return; }
    askConfirm(`Give ${name} ${fmtNum(t)} tokens from your stack? You can't take them back.`, `Give ${fmtNum(t)}`).then(y => { if (y && PK === P){ pkGift(u, t / tok); pkGiftClose(); } });
  };
  el.querySelectorAll("[data-gv]").forEach(b => b.onclick = () => give(+b.dataset.gv));
  const go = $("#pkGgo", el); if (go) go.onclick = () => give(+($("#pkGv", el).value || 0));
  el.querySelectorAll("[data-ga]").forEach(b => b.onclick = () => { pkGiftClose(); if (b.dataset.ga === "cam" && typeof pkCamBig === "function") pkCamBig(u); });
}
// the gift goes in the hand being played (or the next one, if this one's over); it's given when that hand ends
function pkGift(to, chips){
  const P = PK; if (!P || !P.live) return;
  const L = P.live, n = L.s && L.s.over ? L.n + 1 : L.n;
  pkSend({a:"g", v:to, m:Math.floor(chips)}, `gift:${to}:${Date.now()}`, n);
  pkPress(); pkSnd("chip", 0.1);
  toast(`${fmtNum(Math.round(chips * pkTok(P.cfg)))} tokens to ${gmName(P.ctx, to)} at the end of this hand`);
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
  on("pkGo", () => pkDo("r", P.ui.v));
  on("pkAgain", pkAgain);
  on("pkTally", () => { closeDetail(); if (ui.view === "tools" && ui.sub === "friends-play") setTimeout(paintTally, 300); else location.hash = "#tools/friends-play"; });
  box.querySelectorAll("[data-pre]").forEach(b => b.onclick = () => {
    const s = P.live && P.live.s; if (!s || !pkPreOn(s)) return;
    const k = b.dataset.pre;
    P.pre = P.pre && P.pre.k === k ? null : {k, n:P.live.n, st:s.street, bet:s.curBet};
    pkRender();
  });
  box.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { const t = pkChats()[+b.dataset.q]; if (t) pkChatSend("t:" + t); });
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
  // a tab sets its own amount exactly (half the pot isn't rounded to the big blind)
  box.querySelectorAll("[data-rq]").forEach(b => b.onclick = () => { const L = lim(); if (!L) return; P.ui.v = Math.max(L.minTo, Math.min(L.maxTo, +b.dataset.rq)); show(L); });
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
    const m = ctx.party.m || {}, j = ctx.party.j || {}, list = Object.entries(f.list).filter(([u]) => !m[u] || !j[u] || sent.has(u)).sort((a, b) => String(a[1].n).localeCompare(String(b[1].n)));
    const seats = PK && PK.tab ? PK.tab.seats.length : Object.keys(m).length;
    const el = $("#pkInv"); if (!el) return;
    el.innerHTML = `<h3>Invite friends</h3>
      <p class="note">${seats >= PK_SEATS ? "The table is full (8), so they’ll watch until a seat comes free." : "They get a popup, and take a seat from the next hand."}</p>
      ${list.length ? `<div class="flags gm-pick">${list.map(([u, x]) => `<button class="chip" type="button" data-pkinv="${esc(u)}" aria-pressed="${sent.has(u)}"${sent.has(u) ? " disabled" : ""}>${frAvatar(u, 20)} ${esc(x.n)}${sent.has(u) ? " ✓" : ""}</button>`).join("")}</div>`
        : `<p class="note">Everyone on your friends list is at the table already. Add more friends in Friends › Add friend.</p>`}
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

/* ---------- rooms (Dylan, 20 Dec 2026, third round): Create a room, and every friend on your list can see it (a popup, Friends,
   Friends › Play and the Poker menu) and join it; the host deals when they want, and anyone can join later, mid-game (Take a
   seat). A room is a party with every friend in it (parties/{pid}/m, so they can open it; j is who's opened it), room:1, and an
   invite to each friend (invites/{uid}/{host}, r:1). Nothing new in the database rules. ---------- */
const PK_ROOM_MS = 864e5;                                                            // a room's invite shows for a day
const pkRoomInvites = () => Object.entries(typeof frInvites === "object" && frInvites || {})
  .filter(([u, v]) => v && v.p && v.g === "poker" && frState().list[u] && frNow() - (+v.t || 0) < PK_ROOM_MS).sort((a, b) => b[1].t - a[1].t);
async function pkRoomCreate(btn){
  const f = frState(); if (btn) btn.disabled = true;
  try {
    const me = await frMe(), pid = "p" + frNow().toString(36) + Math.random().toString(36).slice(2, 6);
    const m = {[me.uid]:f.name || "Me"}; Object.entries(f.list).forEach(([u, x]) => { m[u] = (x && x.n) || "Friend"; });
    await frDb("PUT", `parties/${pid}`, {g:"poker", h:me.uid, m, j:{[me.uid]:true}, k:1, room:1, at:{".sv":"timestamp"}});
    await Promise.all(Object.keys(m).filter(u => u !== me.uid).map(u => frDb("PUT", `invites/${u}/${me.uid}`, {g:"poker", n:f.name || "A friend", t:{".sv":"timestamp"}, p:pid, r:1}).catch(() => {})));
    gmRemember(pid, "poker", []);
    openParty(pid);
  } catch(e){ if (btn) btn.disabled = false; frFail(e); }
}
// the rooms friends have open, each with how it's going (it reads the party: you're in it, as one of their friends)
async function pkRoomsPaint(el, rooms = pkRoomInvites()){
  if (!el) return;
  if (!rooms.length){ el.innerHTML = `<p class="note">None right now. When a friend opens a room it pops up, and shows here.</p>`; return; }
  const rows = await Promise.all(rooms.map(async ([u, v]) => [u, v, await frDb("GET", `parties/${v.p}`).catch(() => undefined)]));
  if (!el.isConnected) return;
  const me = frMyId();
  const live = rows.filter(([u, v, p]) => p !== null);
  rows.filter(([u, v, p]) => p === null).forEach(([u]) => { if (me) frDb("DELETE", `invites/${me}/${u}`).catch(() => {}); });    // it's gone
  el.innerHTML = live.length ? live.map(([u, v, p]) => {
    const n = p ? Object.keys(p.j || {}).filter(x => (p.m || {})[x]).length : 0, on = !!(p && p.s && p.s.c);
    const st = p === undefined ? "No signal? Tap to try" : on ? `Playing · ${n} at the table · join for the next hand` : `Waiting to deal · ${n} in`;
    return `<div class="fr-row pk-room">${frAvatar(u, 36)}<div><b>${esc(frNameOf(u))}’s room</b><div class="note">${esc(st)}</div></div><button class="btn small" type="button" data-pkroom="${esc(v.p)}">Join</button></div>`;
  }).join("") : `<p class="note">None right now. When a friend opens a room it pops up, and shows here.</p>`;
  el.querySelectorAll("[data-pkroom]").forEach(b => b.onclick = () => openParty(b.dataset.pkroom));
}
// Friends › Play › Poker: rooms to join, or make your own
function pkRoomsOpen(){
  const g = GAMES.poker, friends = Object.keys(frState().list).length;
  openSheet(`<div class="sheet-head"><div><h2 id="pkr-t">${g.ic} Poker</h2><div class="note">Texas Hold’em for play tokens</div></div>
      <div class="row gm-headbtns"><button class="icon-btn gm-help" type="button" id="gmHelp" aria-label="How to play">?</button><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div></div>
    <div class="gm pk-rooms"><h3>Rooms open</h3><div id="pkRoomList"><p class="note">Looking…</p></div>
      <button class="btn primary wide" type="button" id="pkRoomNew"${friends ? "" : " disabled"}>Create a room</button>
      <p class="note">${friends ? "Everyone on your friends list can see your room and join it. You deal when you’re ready; anyone can join later, even mid-game." : "Add a friend first (Friends › Add friend): they’re who can see your room and join it."}</p>
      <button class="btn wide" type="button" id="pkRoomBots">🤖 Practise against bots</button></div>`, "pkr-t");
  $("#gmHelp").onclick = () => gmShowRules("poker", $("#sheetRoot .sheet"));
  if (!gmSeen("poker")) gmShowRules("poker", $("#sheetRoot .sheet"));
  $("#pkRoomNew").onclick = () => pkRoomCreate($("#pkRoomNew"));
  $("#pkRoomBots").onclick = () => openPokerBots();
  pkRoomsPaint($("#pkRoomList"));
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
   the buttons click, and the sea goes on quietly behind. ---------- */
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
  if (typeof pkCmPrime === "function") pkCmPrime();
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
  else if (kind === "lift"){ pkClack(a, t, 0.12); pkBurst(a, t + 0.01, 0.03, 2600, 1.5, 0.04, "bandpass", 1800); }
  else if (kind === "stack"){ pkBurst(a, t, 0.22, 1300, 0.9, 0.07, "bandpass", 2200); for (let i = 0; i < 6; i++) pkClack(a, t + 0.04 + i * 0.045 + Math.random() * 0.015, 0.2 - i * 0.015); }
  else if (kind === "allin"){ pkBurst(a, t, 0.4, 600, 0.6, 0.12, "lowpass", 300); for (let i = 0; i < 12; i++) pkClack(a, t + 0.03 + i * 0.035 + Math.random() * 0.02, 0.24); }
  else if (kind === "check"){ pkKnock(a, t, 0.5); pkKnock(a, t + 0.16, 0.42); }
  else if (kind === "fold"){ pkBurst(a, t, 0.17, 2400, 0.7, 0.13, "bandpass", 800); pkBurst(a, t + 0.14, 0.06, 420, 1, 0.16, "lowpass"); }
  else if (kind === "click"){ pkBurst(a, t, 0.012, 3000, 2.5, 0.35); pkTone(a, t, 320, 0.05, "triangle", 0.22, 190); pkBurst(a, t + 0.002, 0.03, 900, 3, 0.2); }
  else if (kind === "turn") [784, 1047].forEach((f, i) => { pkTone(a, t + i * 0.13, f, 0.35, "sine", 0.14); pkTone(a, t + i * 0.13, f * 4, 0.08, "sine", 0.03); });
  // the crab: a scurry of little feet on the sand or the felt, and clicks on the wooden rail
  else if (kind === "sand") for (let i = 0; i < 9; i++) pkBurst(a, t + i * 0.055 + Math.random() * 0.02, 0.02, 2600 + Math.random() * 1500, 1.2, 0.035);
  else if (kind === "scuttle") for (let i = 0; i < 8; i++) pkBurst(a, t + i * 0.07 + Math.random() * 0.025, 0.006, 5200 + Math.random() * 1800, 4, 0.06);
  else if (kind === "tick"){ pkTone(a, t, 1250, 0.03, "sine", 0.12); pkBurst(a, t, 0.01, 3500, 3, 0.08); }
  else if (kind === "win"){
    [523, 659, 784, 1047].forEach((f, i) => { pkTone(a, t + i * 0.1, f, 0.45, "sine", 0.13); pkTone(a, t + i * 0.1, f * 4, 0.1, "sine", 0.025); });
    for (let i = 0; i < 10; i++) pkClack(a, t + 0.35 + i * 0.05 + Math.random() * 0.02, 0.2);
  }
}
// the beach behind the table, very quietly, while it's open with the sound on: the sea coming in every eight seconds or so
function pkAmbience(on = !!pkcT() && pkSndOn()){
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
  // (no wind in the palms any more: Dylan, 20 Dec 2026)
  const src = [sea, seaL, seaL2], t0 = a.currentTime;
  sea.start(t0); [seaL, seaL2].forEach(o => o.start(t0));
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
  const c = gmCache.pk || (gmCache.pk = {tok:PK_BUY_DEF, rb:true, own:null});
  const tokNow = () => c.own != null ? c.own : c.tok, cfg = pkBuyCfg(tokNow()), buy = cfg.buy;
  pkBeach(box);
  const room = !!party.room, who = room ? joined : Object.keys(party.m);
  box.innerHTML = `<div class="gm-lobby pk-lobby"><div class="pk-panel">${room ? `<h3 class="pk-rh">${host ? "Your room" : `${gmName(ctx, party.h)}’s room`} · ${joined.length} in</h3>` : ""}${who.map(u => `<div class="fr-row">${frAvatar(u, 36, party.m[u])}<div><b>${gmName(ctx, u)}</b><div class="note">${joined.includes(u) ? "At the table" : "Invited, not opened it yet"}</div></div>${joined.includes(u) ? icon("check", "i s") : ""}</div>`).join("")}</div>
    ${host ? `<div class="pk-set pk-panel">
      <div class="field"><span>Everyone starts with (tokens; the blinds go up with it)</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${c.own == null && b === c.tok}">${PK_TK}${esc(fmtNum(b))}</button>`).join("")}<button class="chip" type="button" id="pkOwn" aria-pressed="${c.own != null}">Your own amount</button></div>
        ${c.own != null ? `<label class="pk-own">${PK_TK}<input type="number" inputmode="numeric" id="pkOwnV" min="0" step="any" value="${c.own || ""}" placeholder="${esc(fmtNum(PK_BUY_DEF))}" aria-label="How many tokens everyone starts with"></label>
        <p class="note" id="pkOwnN">${esc(pkBuyNote(c.own))}</p>` : ""}</div>
      <button class="switch" type="button" id="pkRb" aria-pressed="${c.rb}"><i></i>Buy back in when you run out</button>
      <p class="note" id="pkSum">${esc(pkAmt(buy, cfg))} tokens each, ${esc(pkBlindTxt(tokNow()))}. Play tokens: nobody pays anyone anything.</p></div>` : ""}
    <div class="pk-panel" id="pkBoard">${pkBoardHTML(Object.keys(party.m), ctx)}</div>
    <p class="note pk-wait">${room ? (host ? (joined.length >= 2 ? "Deal when you’re ready: anyone can still join, even mid-game." : "Your friends can see this room (a popup, and in Friends › Play). Deal once someone’s joined.") : `Waiting for ${gmName(ctx, party.h)} to deal…`)
      : host ? (joined.length >= 2 ? "Deal when everyone’s here (late arrivals can take a seat)." : "Waiting for someone to open their invite (a popup when their app is open).") : "Waiting for the host to deal…"}</p>
    ${host ? `<button class="btn primary wide pk-wood go" type="button" id="pkDeal" ${joined.length >= 2 ? "" : "disabled"}>Deal${joined.length >= 2 ? ` (${Math.min(joined.length, PK_SEATS)} players)` : ""}</button>` : ""}</div>`;
  pkBoardLoad(Object.keys(party.m), ctx);
  if (!host) return;
  box.querySelectorAll("[data-pkb]").forEach(b => b.onclick = () => { c.tok = +b.dataset.pkb; c.own = null; pkLobby(box, ctx); });
  $("#pkOwn").onclick = () => { if (c.own == null){ c.own = ""; pkLobby(box, ctx); const i = $("#pkOwnV"); if (i) i.focus(); } };
  const own = $("#pkOwnV");
  if (own) own.oninput = () => {
    c.own = own.value;
    const cf = pkBuyCfg(c.own), sum = $("#pkSum", box);
    $("#pkOwnN").textContent = pkBuyNote(c.own);
    if (sum) sum.textContent = `${pkAmt(cf.buy, cf)} tokens each, ${pkBlindTxt(c.own)}. Play tokens: nobody pays anyone anything.`;
  };
  $("#pkRb").onclick = () => { c.rb = !c.rb; $("#pkRb").setAttribute("aria-pressed", c.rb); };
  $("#pkDeal").onclick = () => {
    const seats = gmShuffle(joined).slice(0, PK_SEATS);
    const cf = pkBuyCfg(tokNow());                                          // what's typed now
    ctx.set("s", {p:seats, c:{host:me, cur:"TOK", sb:cf.sb, dl:S.country || "TH", buy:cf.buy, rb:c.rb, seats, b0:gmRand(seats.length), t:{".sv":"timestamp"}, pv:PK_PV}});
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
/* ---------- the Changs, the spliff and the cigarette (Dylan, 20 Dec 2026): tap one and you have it, seen through your own eyes
   (drawn on a canvas as the table draws them, third round), then a few seconds of feeling it: drunk (only the beer moves the
   screen: your head tips back to drink, then everything sways), stoned (a little red, heavy eyelids) or relaxed (warm). The smoke
   is drawn too: a wisp off the lit end, then the cloud you breathe out. On this phone only: nothing is sent to anyone. ---------- */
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
// a puff of smoke to draw with: soft, uneven, made once (so every puff is the same picture, turned and stretched differently)
let pkSmokeImg = null;
function pkSmoke(){
  if (pkSmokeImg) return pkSmokeImg;
  const c = document.createElement("canvas"); c.width = c.height = 160;
  const g = c.getContext("2d"); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++){
    const r = 18 + rnd() * 34, a = rnd() * Math.PI * 2, d = rnd() * 42, x = 80 + Math.cos(a) * d, y = 80 + Math.sin(a) * d;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(244,242,238,${0.16 + rnd() * 0.12})`); gr.addColorStop(0.6, "rgba(236,234,230,.06)"); gr.addColorStop(1, "rgba(230,228,224,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 160, 160);
  }
  return (pkSmokeImg = c);
}
// the Chang to drink from, drawn once at full size (the table's own bottle is too small a picture to hold up to your eyes): green
// glass full of beer, the gold neck band, the white oval label with its name, the light down the glass. Upright: cap at the top.
let pkBottleImg = null;
function pkBottleArt(){
  if (pkBottleImg) return pkBottleImg;
  const BW = 200, BH = 740, c = document.createElement("canvas"); c.width = BW; c.height = BH;
  const g = c.getContext("2d"), m = BW / 2, R = BW * 0.47;
  const half = v => v < 0.035 ? 0.31 : v < 0.3 ? 0.24 + 0.04 * (v - 0.035) / 0.265 : v < 0.45 ? 0.28 + 0.72 * (t => t * t * (3 - 2 * t))((v - 0.3) / 0.15) : v < 0.975 ? 1 : 1 - 0.08 * (v - 0.975) / 0.025;
  g.beginPath();
  for (let i = 0; i <= 200; i++){ const v = i / 200; g.lineTo(m + half(v) * R, v * BH); }
  for (let i = 200; i >= 0; i--){ const v = i / 200; g.lineTo(m - half(v) * R, v * BH); }
  g.closePath(); g.save(); g.clip();
  // the glass with beer behind it: dark olive at the sides, warmer in the middle
  const gl = g.createLinearGradient(m - R, 0, m + R, 0);
  [[0, "#062A08"], [0.16, "#0F4A12"], [0.42, "#2C6E1C"], [0.58, "#346F1D"], [0.84, "#124A12"], [1, "#052206"]].forEach(([o, k]) => gl.addColorStop(o, k));
  g.fillStyle = gl; g.fillRect(0, 0, BW, BH);
  // the cap: crimped gold
  const cap = g.createLinearGradient(m - R * 0.31, 0, m + R * 0.31, 0);
  [[0, "#6B4B12"], [0.35, "#F3D27A"], [0.6, "#C99A35"], [1, "#5A3D0C"]].forEach(([o, k]) => cap.addColorStop(o, k));
  g.fillStyle = cap; g.fillRect(0, 0, BW, BH * 0.037);
  g.fillStyle = "rgba(60,40,10,.5)"; for (let i = 0; i < 9; i++) g.fillRect(m - R * 0.31 + i * R * 0.0775, BH * 0.03, 2, BH * 0.007);
  // the neck band: gold with a green line
  const nb = (y0, y1, body) => { g.fillStyle = body; g.fillRect(0, y0 * BH, BW, (y1 - y0) * BH); };
  const gold = g.createLinearGradient(0, 0, BW, 0); [[0, "#8A6A22"], [0.4, "#F6E2A2"], [0.7, "#D8B35A"], [1, "#7A5A18"]].forEach(([o, k]) => gold.addColorStop(o, k));
  nb(0.12, 0.25, gold); nb(0.165, 0.2, "#1D6B2A"); nb(0.172, 0.193, "#E9D9A8");
  // the label: a white oval with a green rim and the name, and a gold band under it
  g.save(); g.translate(m + R * 0.22, BH * 0.66); g.scale(0.78, 1);
  g.fillStyle = "#1C6A2A"; g.beginPath(); g.ellipse(0, 0, R * 0.9, BH * 0.13, 0, 0, 7); g.fill();
  g.fillStyle = "#F3EEDC"; g.beginPath(); g.ellipse(0, 0, R * 0.82, BH * 0.118, 0, 0, 7); g.fill();
  g.strokeStyle = "#C9A24A"; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 0, R * 0.76, BH * 0.108, 0, 0, 7); g.stroke();
  g.fillStyle = "#17652A"; g.font = `italic bold ${Math.round(BW * 0.25)}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("Chang", 0, -BH * 0.012);
  g.fillStyle = "#B58A2E"; g.fillRect(-R * 0.45, BH * 0.045, R * 0.9, 3);
  g.restore();
  nb(0.835, 0.865, gold); nb(0.845, 0.855, "#1D6B2A");
  // round: shade the labels and the glass towards the sides, then the light down it
  const sh = g.createLinearGradient(m - R, 0, m + R, 0);
  [[0, "rgba(0,0,0,.55)"], [0.2, "rgba(0,0,0,.12)"], [0.45, "rgba(0,0,0,0)"], [0.75, "rgba(0,0,0,.1)"], [1, "rgba(0,0,0,.6)"]].forEach(([o, k]) => sh.addColorStop(o, k));
  g.fillStyle = sh; g.fillRect(0, 0, BW, BH);
  const hl = g.createLinearGradient(m - R, 0, m + R, 0);
  [[0.2, "rgba(255,255,255,0)"], [0.27, "rgba(255,255,255,.55)"], [0.31, "rgba(255,255,255,.12)"], [0.35, "rgba(255,255,255,0)"],
   [0.72, "rgba(255,255,255,0)"], [0.79, "rgba(255,255,255,.18)"], [0.85, "rgba(255,255,255,0)"]].forEach(([o, k]) => hl.addColorStop(o, k));
  g.fillStyle = hl; g.fillRect(0, 0, BW, BH);
  g.restore();
  return (pkBottleImg = c);
}
/* what you hold, drawn as the table's are (the ashtray's cigarette and spliff: white paper and a tan filter, a cream paper cone with
   a card crutch): seen from your own eyes, so its near end (at your mouth, the bottom middle)
   is big and its far end small. a, b: the near and far ends; wa, wb: how thick there; lit: how bright the end burns (0 to 1) */
function pkFxStick(g, kind, a, b, wa, wb, lit, t){
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const pt = (s, w) => [a[0] + dx * s + nx * w, a[1] + dy * s + ny * w], wAt = s => wa + (wb - wa) * s;
  const band = (s0, s1, fill) => {
    g.beginPath();
    const p0 = pt(s0, wAt(s0) / 2), p1 = pt(s1, wAt(s1) / 2), p2 = pt(s1, -wAt(s1) / 2), p3 = pt(s0, -wAt(s0) / 2);
    g.moveTo(...p0); g.lineTo(...p1); g.lineTo(...p2); g.lineTo(...p3); g.closePath();
    // round, so lit from the top left: light on one side, shade on the other
    const m = pt((s0 + s1) / 2, 0), w = wAt((s0 + s1) / 2) / 2, gr = g.createLinearGradient(m[0] + nx * w, m[1] + ny * w, m[0] - nx * w, m[1] - ny * w);
    fill.forEach(([o, c]) => gr.addColorStop(o, c)); g.fillStyle = gr; g.fill();
  };
  const spl = kind === "spliff";
  g.save();
  g.shadowColor = "rgba(20,10,4,.35)"; g.shadowBlur = wa * 0.5; g.shadowOffsetY = wa * 0.12;
  if (spl){
    band(0, 0.13, [[0, "#B49A72"], [0.35, "#E6D7B8"], [0.7, "#D8C6A2"], [1, "#8E7552"]]);                                // the card crutch
    band(0.12, 0.91, [[0, "#BFB194"], [0.3, "#F7F1E2"], [0.62, "#EFE6D1"], [1, "#A99A7C"]]);                              // the paper
  } else {
    band(0, 0.3, [[0, "#9A5C22"], [0.32, "#E7A45A"], [0.62, "#D48A3E"], [1, "#7C4517"]]);                                 // the filter
    band(0.3, 0.91, [[0, "#C9C6BF"], [0.3, "#FFFFFF"], [0.65, "#F2F0EA"], [1, "#B7B3AA"]]);                               // the paper
  }
  g.shadowColor = "transparent";
  // a little detail: the filter's cork flecks and its gold line; the spliff's twist of paper and its seam
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (!spl){
    g.fillStyle = "rgba(120,60,20,.35)";
    for (let i = 0; i < 46; i++){ const s = rnd() * 0.28, w = (rnd() - 0.5) * wAt(s) * 0.85, p = pt(s, w); g.beginPath(); g.arc(p[0], p[1], wAt(s) * (0.012 + rnd() * 0.02), 0, 7); g.fill(); }
    g.strokeStyle = "rgba(196,150,60,.85)"; g.lineWidth = Math.max(1, wAt(0.3) * 0.05);
    g.beginPath(); g.moveTo(...pt(0.3, wAt(0.3) / 2)); g.lineTo(...pt(0.3, -wAt(0.3) / 2)); g.stroke();
  } else {
    g.strokeStyle = "rgba(150,130,96,.35)"; g.lineWidth = Math.max(1, wa * 0.03);
    g.beginPath(); g.moveTo(...pt(0.13, -wAt(0.13) * 0.18)); g.lineTo(...pt(0.98, wAt(0.98) * 0.12)); g.stroke();
    g.fillStyle = "rgba(90,110,60,.18)";
    for (let i = 0; i < 30; i++){ const s = 0.2 + rnd() * 0.75, p = pt(s, (rnd() - 0.5) * wAt(s) * 0.7); g.beginPath(); g.arc(p[0], p[1], wAt(s) * 0.03, 0, 7); g.fill(); }
  }
  // the lit end: the paper browned and charred where it burns, a glowing ring (bright when you breathe in), then grey ash to the tip
  const fl = 0.85 + 0.15 * Math.sin(t * 37) * Math.sin(t * 13), hot = lit * fl;
  band(0.9, 0.918, [[0, "#6B4A2A"], [0.35, "#A27A50"], [1, "#3A2614"]]);
  band(0.912, 0.93, [[0, "#1C120C"], [0.4, "#3A2A20"], [1, "#120A06"]]);
  band(0.926, 0.948, [[0, `rgb(${120 + hot * 80},${30 + hot * 40},10)`], [0.35, `rgb(255,${110 + hot * 110},${30 + hot * 90})`], [0.7, `rgb(${230 + hot * 25},${80 + hot * 80},20)`], [1, `rgb(${110 + hot * 60},25,8)`]]);
  band(0.944, 1, [[0, "#6E6A64"], [0.3, "#C9C4BC"], [0.6, "#A8A39B"], [1, "#55514C"]]);
  g.fillStyle = "rgba(70,66,60,.4)";
  for (let i = 0; i < 26; i++){ const s = 0.95 + rnd() * 0.048, p = pt(s, (rnd() - 0.5) * wAt(s) * 0.8); g.beginPath(); g.arc(p[0], p[1], wAt(s) * (0.02 + rnd() * 0.03), 0, 7); g.fill(); }
  const e = pt(1, 0), we = wAt(1);
  g.save(); g.translate(e[0], e[1]); g.rotate(Math.atan2(uy, ux));
  const capG = g.createLinearGradient(0, -we / 2, 0, we / 2);
  capG.addColorStop(0, "#77736D"); capG.addColorStop(0.4, "#BDB8B0"); capG.addColorStop(1, "#4F4B46");
  g.fillStyle = capG; g.beginPath(); g.ellipse(0, 0, we * 0.16, we * 0.5, 0, -Math.PI / 2, Math.PI / 2); g.fill();
  g.restore();
  // its glow on the paper and in the air round it
  const em = pt(0.937, 0), wm = wAt(0.937), rr = wm * (1 + hot * 1.8);
  const glow = g.createRadialGradient(em[0], em[1], 0, em[0], em[1], rr);
  glow.addColorStop(0, `rgba(255,150,60,${0.15 + hot * 0.5})`); glow.addColorStop(1, "rgba(255,110,40,0)");
  g.globalCompositeOperation = "lighter"; g.fillStyle = glow; g.beginPath(); g.arc(em[0], em[1], rr, 0, 7); g.fill(); g.globalCompositeOperation = "source-over";
  g.restore();
  return e;
}
function pkFx(kind){
  const P = pkcT(), sh = P && P.box && P.box.closest(".sheet"); if (!sh) return;
  pkFxStop(); pkAudioWake();
  const W = sh.clientWidth, Hh = sh.clientHeight, calm = pkCalm(), spl = kind === "spliff", beer = kind === "chang";
  const layer = document.createElement("div");
  layer.className = "pk-fx k-" + kind; layer.setAttribute("aria-hidden", "true");
  layer.innerHTML = `<i class="fx-vig"></i>${spl ? `<i class="fx-eye"></i>` : ""}<canvas class="fx-cv"></canvas>${beer ? `<canvas class="fx-cv bt"></canvas>` : ""}`;
  // (the tint is on its own, straight on the sheet: it mixes its colour with the game under it, which it can't from inside the layer)
  const tint = document.createElement("i"); tint.className = "pk-fx-tint k-" + kind; tint.setAttribute("aria-hidden", "true");
  sh.appendChild(tint); sh.appendChild(layer);
  const dpr = Math.min(2, window.devicePixelRatio || 1), cvs = [...layer.querySelectorAll(".fx-cv")].map(cv => {
    cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); const x = cv.getContext("2d"); x.scale(dpr, dpr); return x;
  });
  // (the bottle has its own canvas: so close to your eyes it's a little out of focus, the smoke isn't)
  const g0 = cvs[0], gb = cvs[1] || cvs[0];
  let g = g0;
  const r = pkFxOn = {sheet:sh, layer, tint, anims:[], raf:0, t0:performance.now()};
  const an = (el, frames, o) => { if (!el || !el.animate) return; const x = el.animate(frames, Object.assign({fill:"both", easing:"ease-in-out"}, o)); r.anims.push(x); return x; };
  const $l = sel => layer.querySelector(sel);
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const lerp = (p, q, k) => p + (q - p) * k;
  // a path through key moments: [time, value...]; the value in between, eased
  const path = (keys, t) => { let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++; const [t0, ...v0] = keys[i], [t1, ...v1] = keys[i + 1]; const k = ease((t - t0) / ((t1 - t0) || 1)); return v0.map((v, j) => lerp(v, v1[j], k)); };
  const smoke = [], img = pkSmoke();
  const puff = (x, y, vx, vy, s0, s1, a0, life) => smoke.push({x, y, vx, vy, s0, s1, a0, life, age:0, rot:Math.random() * 6.3, spin:(Math.random() - 0.5) * 0.6});
  // how long having it takes, then how it feels
  const use = beer ? 4.2 : spl ? 5.2 : 4.6, feel = beer ? 9 : spl ? 11 : 8, start = use * (beer ? 0.8 : 0.85), total = start + feel;
  const ms = x => x * 1000, f = t => Math.min(1, Math.max(0, t / total));
  if (beer){
    [1.35, 1.75, 2.15, 2.55, 2.95].forEach(t => pkFxSnd("glug", t));
    [start + 2.6, start + 6.1].forEach(t => pkFxSnd("hic", t));
  } else { pkFxSnd("drag", 1.0, spl); pkFxSnd("exhale", 2.95); }
  // the feeling: a warm tint (the beer), a red one and heavy eyelids (the spliff), a warm calm (the cigarette)
  an(tint, [{opacity:0}, {opacity:0, offset:f(start)}, {opacity:1, offset:f(start + 1.5)}, {opacity:1, offset:f(total - 2.5)}, {opacity:0}], {duration:ms(total), easing:"linear"});
  if (spl){
    // (its height, not a squash, so the dark round it always reaches the edges of the screen)
    const e = (sz, t) => ({height:sz * 100 + "%", offset:f(t)});
    an($l(".fx-eye"), [e(1.5, 0), e(1.5, start - 0.4), e(0.84, start + 1.1), e(0.74, start + 3.5), e(0.06, start + 4), e(0.8, start + 4.6), e(0.7, start + 7.5), e(1.5, total)],
      {duration:ms(total), easing:"ease-in-out"});
  }
  an($l(".fx-vig"), [{opacity:0}, {opacity:0.9, offset:Math.min(0.3, f(use * 0.4))}, {opacity:0.55, offset:f(start + 1)}, {opacity:0.85, offset:f(start + 3)}, {opacity:0.5, offset:f(start + 5)}, {opacity:0.8, offset:f(start + 7)}, {opacity:0}],
    {duration:ms(total), easing:"ease-in-out"});
  // the bottle, drawn on a canvas of its own each moment (the beer moving inside it), then onto the screen in perspective: its neck
  // at your mouth is near and big, its bottom up in the sky far away and smaller
  const art = beer && pkBottleArt(), bc = document.createElement("canvas"); bc.width = 200; bc.height = 740; const bg = bc.getContext("2d");
  const bw = W * 0.78, bh = Hh * 0.66, K = 1.1;
  // (bottle: x, y of the neck at your mouth and its turn; stick: the lit end's x, y, then the end at your lips, off the bottom)
  const BOT = [[0, W * 1.3, Hh * 1.5, 235], [0.9, W * 0.54, Hh * 1.07, 205], [1.3, W * 0.5, Hh * 1.04, 196], [3.1, W * 0.49, Hh * 1.03, 190], [3.5, W * 0.58, Hh * 1.09, 208], [4.2, W * 1.35, Hh * 1.55, 238]];
  const STK = [[0, W * 1.16, Hh * 1.02, W * 1.08, Hh * 1.46], [0.9, W * 0.57, Hh * 0.77, W * 0.47, Hh * 1.22], [2.3, W * 0.565, Hh * 0.755, W * 0.47, Hh * 1.2],
    [2.9, W * 0.74, Hh * 0.86, W * 0.7, Hh * 1.3], [3.9, W * 0.74, Hh * 0.86, W * 0.7, Hh * 1.3], [use, W * 1.2, Hh * 1.05, W * 1.15, Hh * 1.5]];
  let last = 0;
  const draw = e => {
    const dt = Math.min(0.05, e - last); last = e;
    cvs.forEach(x => x.clearRect(0, 0, W, Hh)); g = g0;
    if (e < use){
      if (beer){
        g = gb;
        const [x, y, ang] = path(BOT, e), drank = ease((e - 1.3) / 1.8);
        {
          const BW = 200, BH = 740;
          bg.globalCompositeOperation = "source-over"; bg.clearRect(0, 0, BW, BH); bg.drawImage(art, 0, 0);
          bg.globalCompositeOperation = "source-atop";
          // tipped up, the beer runs down to the neck: the clear glass at the bottom of the bottle (now the top) grows as you drink
          const air = BH * (0.18 + 0.5 * drank), sy = BH - air + Math.sin(e * 9) * 3;
          const ag = bg.createLinearGradient(0, BH, 0, sy);
          ag.addColorStop(0, "rgba(110,190,100,.34)"); ag.addColorStop(0.9, "rgba(105,180,95,.28)"); ag.addColorStop(1, "rgba(200,255,190,.08)");
          bg.fillStyle = ag; bg.fillRect(0, sy, BW, air + 6);
          // its surface, a bright wobbling line, foam on it, and bubbles rising up through the beer to it
          bg.fillStyle = "rgba(250,255,225,.55)"; bg.fillRect(0, sy - 3, BW, 5);
          bg.fillStyle = "rgba(255,252,235,.35)"; for (let i = 0; i < 14; i++){ bg.beginPath(); bg.arc(20 + i * 12 + Math.sin(e * 5 + i) * 3, sy - 6 - (i % 3) * 3, 3 + (i % 4), 0, 7); bg.fill(); }
          bg.fillStyle = "rgba(255,250,215,.75)";
          for (let i = 0; i < 40; i++){
            const ph = (i * 0.137 + e * (0.35 + (i % 5) * 0.07)) % 1, bx = 40 + ((i * 37) % 60) / 60 * 120 + Math.sin(e * 6 + i) * 3, by = 120 + (sy - 130) * ph;
            bg.beginPath(); bg.arc(bx, by, 1.2 + (i % 3) * 0.9, 0, 7); bg.fill();
          }
          g.save(); g.translate(x, y); g.rotate(ang * Math.PI / 180);
          g.imageSmoothingQuality = "high";
          // in perspective: a strip at a time, each narrower and closer to the next the further it is from you
          const n = 120, Y = v => bh * v * (1 + K) / (1 + K * v);
          for (let j = 0; j < n; j++){
            const v0 = j / n, v1 = (j + 1) / n, sc = 1 / (1 + K * (v0 + v1) / 2), w = bw * sc;
            g.drawImage(bc, 0, v0 * 740, 200, 740 / n + 0.5, -w / 2, Y(v0), w, Y(v1) - Y(v0) + 0.8);
          }
          g.restore();
        }
        g = g0;
      } else {
        const [fx, fy, nx, ny] = path(STK, e);
        // (a real one at your lips is mostly below your eyes: you see its far half and the lit end, close and big)
        const wa = W * (spl ? 0.13 : 0.16), wb = W * (spl ? 0.095 : 0.068);
        const lit = e < 1.0 ? 0.25 : e < 2.3 ? 0.25 + 0.75 * ease((e - 1.0) / 0.7) : 0.25 + 0.75 * (1 - ease((e - 2.3) / 0.8));
        const tip = pkFxStick(g, kind, [nx, ny], [fx, fy], wa, wb, lit, e);
        // a thin wisp off the lit end, all the time
        if (Math.random() < dt * 22) puff(tip[0], tip[1], (Math.random() - 0.3) * 8, -26 - Math.random() * 18, W * 0.018, W * (spl ? 0.2 : 0.14), 0.42, 2.4);
      }
    }
    // breathing out: a cloud from your mouth, up and out across the view
    if (!beer && e > 2.95 && e < 4.2 && Math.random() < dt * (spl ? 34 : 24)){
      const k = (e - 2.95) / 1.25;
      puff(W * (0.5 + (Math.random() - 0.5) * 0.16), Hh * 1.02, (Math.random() - 0.5) * W * 0.45, -Hh * (0.26 + Math.random() * 0.22) * (1 - k * 0.4),
        W * 0.14, W * (spl ? 1.1 : 0.85) * (0.7 + Math.random() * 0.5), spl ? 0.62 : 0.5, 3.2 + Math.random() * 1.4);
    }
    for (let i = smoke.length - 1; i >= 0; i--){
      const p = smoke[i]; p.age += dt;
      if (p.age > p.life){ smoke.splice(i, 1); continue; }
      const k = p.age / p.life;
      p.vx += Math.sin(e * 1.7 + i) * 6 * dt; p.vy *= 1 - 0.55 * dt; p.vx *= 1 - 0.4 * dt;          // (it curls and slows)
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
      const sz = p.s0 + (p.s1 - p.s0) * (1 - (1 - k) * (1 - k));
      g.save(); g.globalAlpha = p.a0 * Math.min(1, p.age / 0.25) * (1 - k) * (1 - k * 0.3);
      g.translate(p.x, p.y); g.rotate(p.rot); g.drawImage(img, -sz / 2, -sz / 2, sz, sz); g.restore();
    }
  };
  // only the beer moves the screen (Dylan, 20 Dec 2026): your head tips back as you drink, then you sway
  const tick = now => {
    if (pkFxOn !== r) return;
    const e = (now - r.t0) / 1000;
    if (e > total + 0.2 && !smoke.length){ pkFxStop(); return; }
    if (!calm || !beer) draw(e);
    if (beer && !calm){
      const tilt = ease((e - 0.9) / 0.6) * (1 - ease((e - 3.1) / 0.6));                           // (head back while it's at your mouth)
      const k = Math.max(0, Math.min(1, (e - start) / 1.6, (total - e) / 2.5)), A = k * k * (3 - 2 * k), tau = Math.PI * 2;
      // (zoomed in just enough that the sheet's edges never come into view)
      const rot = A * (1.6 * Math.sin(tau * e / 3.2) + 0.5 * Math.sin(tau * e / 1.3)), tx = A * 10 * Math.sin(tau * e / 2.4 + 1);
      const ty = A * 6 * Math.sin(tau * e / 1.7) + tilt * Hh * 0.03, sc = 1 + 0.115 * A + 0.065 * tilt;
      if (A > 0 || tilt > 0) Object.assign(sh.style, {rotate:rot.toFixed(3) + "deg", translate:`${tx.toFixed(2)}px ${ty.toFixed(2)}px`, scale:sc.toFixed(4)});
      else Object.assign(sh.style, {rotate:"", translate:"", scale:""});
    }
    r.raf = requestAnimationFrame(tick);
  };
  r.raf = requestAnimationFrame(tick);
}
