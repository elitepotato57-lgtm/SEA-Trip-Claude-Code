/* ============================================================
   Poker (Texas Hold'em, no limit) in Friends › Play: the table on screen, talking to Firebase, the stakes in the local money.
   The rules and the fair dealing are in js/poker-core.js (tested in tests/poker.js).
   Firebase (rules in firebase/database.rules.json):
     parties/{pid}.s  {p:[uid…], c:{host, cur, sb, buy, rb, seats, b0, t, pv}}   what the host picked (Play again: a new game k)
     poker/{pid}/{k}/h/{n}/{id}  hand n of game k: one entry for each thing a phone did, {u, a, t: the database's clock, …}.
                                 Each phone adds only its own entries and nothing is ever changed, so no phone can rewrite a hand.
     poker/{pid}/{k}/t/{uid}     {n, tab}: the table after the last hand this phone finished, so a phone that was away catches up fast.
   The chips are play money counted in the local currency (baht in Thailand, dong in Vietnam…): nothing is paid or owed through
   the app, and Split costs never sees it. Hands are followed with the database's event stream; between events only entries newer
   than the last one seen are asked for (a hand's log is 10-45 KB, mostly the shuffles).
   ============================================================ */
const PK_CURS = ["THB", "VND", "KHR", "LAK", "MYR", "SGD", "IDR", "USD", "GBP"];
// three stakes in each money: the small blind (the big blind is twice it)
const PK_STAKES = {THB:[1, 5, 25], VND:[1000, 5000, 25000], KHR:[100, 500, 2500], LAK:[500, 2500, 10000], MYR:[0.1, 0.5, 2.5],
  SGD:[0.1, 0.25, 1], IDR:[500, 2500, 10000], USD:[0.1, 0.25, 1], GBP:[0.05, 0.1, 0.5]};
const PK_STAKE_NAMES = ["Pocket change", "Beer money", "High rollers"];
const PK_BUYS = [50, 100, 200];          // the buy-in, in big blinds
// a buy-in typed in the money ("2500" baht): in chips (small blinds), from 10 to 1,000 big blinds; nothing typed yet is 100
// the dealer: the national animal of the country whose money is on the table
const PK_DEALERS = {
  THB:["🐘", "Chang", "elephant", "the elephant is Thailand’s national animal (chang is Thai for elephant)"],
  LAK:["🐘", "Xang", "elephant", "Laos was the Land of a Million Elephants (xang is Lao for elephant)"],
  VND:["🐃", "Trâu", "water buffalo", "the water buffalo is Vietnam’s best-loved animal (trâu in Vietnamese)"],
  KHR:["🐂", "Kou", "kouprey", "the kouprey, a wild ox, is Cambodia’s national animal"],
  MYR:["🐅", "Harimau", "tiger", "the Malayan tiger is Malaysia’s national animal (harimau is Malay for tiger)"],
  SGD:["🦁", "Singa", "lion", "Singapore is the Lion City (singa is Malay for lion)"],
  IDR:["🦎", "Komo", "Komodo dragon", "the Komodo dragon is Indonesia’s national animal"],
  USD:["🦅", "Sam", "bald eagle", "the bald eagle is the USA’s national bird"],
  GBP:["🦁", "Leo", "lion", "the lion is England’s national animal"]};
const PK_BUY_MIN = 10, PK_BUY_MAX = 1000;
function pkBuyChips(v, sb){
  const x = parseFloat(String(v == null ? "" : v).replace(/[, ]/g, ""));
  if (!(x > 0)) return PK_BUYS[1] * PK_BB;
  return Math.max(PK_BUY_MIN * PK_BB, Math.min(PK_BUY_MAX * PK_BB, Math.round(x / sb)));
}
function pkBuyNote(v, sb, cur){
  const x = parseFloat(String(v == null ? "" : v).replace(/[, ]/g, "")), cfg = {sb, cur}, chips = pkBuyChips(v, sb);
  if (!(x > 0)) return `Type any amount from ${pkAmt(PK_BUY_MIN * PK_BB, cfg)} to ${pkAmt(PK_BUY_MAX * PK_BB, cfg)}.`;
  if (x < PK_BUY_MIN * PK_BB * sb) return `The least at these stakes is ${pkAmt(chips, cfg)}.`;
  if (x > PK_BUY_MAX * PK_BB * sb) return `The most at these stakes is ${pkAmt(chips, cfg)}.`;
  return `${pkAmt(chips, cfg)}: that’s ${fmtNum(Math.round(chips / PK_BB * 10) / 10)} big blinds.`;
}
const pkCurHere = () => { const c = (D.countries[S.country] || {}).cur; return PK_STAKES[c] ? c : "THB"; };
const pkAmt = (chips, cfg) => money(Math.round(chips * cfg.sb * 100) / 100, cfg.cur);
// on the table itself (seats, bets, the pot, what people said) amounts are short, ₫995k, ₫1.25M, RM103, so they fit round
// the table; the buttons, your own stack and the results say them in full
function pkShortNum(v){
  const a = Math.abs(v); if (a < 1e4) return fmtNum(v);
  const three = x => { const d = Math.max(0, 3 - String(Math.floor(x)).length); return Math.round((x + 1e-9) * 10 ** d) / 10 ** d; };   // 3 figures
  let n = three(a / 1e3), u = "k";
  if (n >= 1000){ n = three(a / 1e6); u = "M"; }
  return (v < 0 ? "-" : "") + n + u;
}
const pkAmtS = (chips, cfg) => (SYM[cfg.cur] || cfg.cur).trim() + pkShortNum(Math.round(chips * cfg.sb * 100) / 100);

GAMES.poker = {n:"Poker", ic:"🃏♠️", min:2, max:PK_SEATS, d:"Texas Hold’em in the local money",
  rules:["Texas Hold’em. You get two cards only you can see, and five cards are dealt face up in the middle for everyone.",
    "Make the best five cards from your two and the five in the middle. Bet, call, raise or fold before the flop (the first three cards), then after the flop, the turn and the river.",
    "Win the chips by having the best hand at the end, or by betting so that everyone else folds.",
    "The host picks the money (baht, dong…), the stakes and the buy-in. It’s play money: nobody pays anyone through the app.",
    "You have a minute to act. Every phone shuffles the deck, so nobody, not even the app, can see or fix anyone else’s cards."],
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
function pkSecrets(n, make){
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
  const P = PK, tx = JSON.stringify(tab);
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
  if (!pkGameOver(tab, P.cfg)) H.stop = pkListen(`poker/${P.pid}/${P.k}/h/${n}`, (data, added, live) => {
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
    if (pkGameOver(next, P.cfg)) pkRecord(next);
    P.n = n; P.tab = next; P.ui.raise = false;
    P.live = pkHand(n, next);
    pkUpdate();
    return;
  }
  pkAuto();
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
async function pkSend(e, key, n){
  const P = PK; if (!P) return;
  if (n == null) n = P.n;
  const k = n + ":" + key, now = Date.now();
  if ((P.sent[k] || 0) > now) return;
  P.sent[k] = now + 60e3;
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
  if (P.prev && Date.now() >= P.showUntil){ if (P.prev.stop) P.prev.stop(); P.prev = null; pkRender(); }
  const H = P.live; if (P.loading || !H || !H.s || !H.loaded) return;
  const s = H.s, w = pkWatch(s, pkNow(), P.me);
  if (w) pkSend(w, `watch:${s.stage}:${s.street}:${s.tLast}`);
  if (P.ticks % 3 === 0) pkRender();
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
// where the others sit, going round to my left (I'm at the bottom): the middle of each picture, x, y in % of the table, then
// where that seat's bet goes (measured with the widest amounts, every seat betting and talking at once, so nothing covers anything)
const PK_SPOTS = [[], [[50, 11, 50, 30]], [[10, 24, 35.5, 30], [90, 24, 64.5, 30]],
  [[10, 42, 35.5, 37], [50, 10, 50, 28.5], [90, 42, 64.5, 37]],
  [[10, 56, 35.5, 67.5], [23, 14, 25, 32], [77, 14, 75, 32], [90, 56, 64.5, 67.5]],
  [[10, 61, 35.5, 69], [11, 28, 36.5, 37], [50, 10, 50, 28.5], [89, 28, 63.5, 37], [90, 61, 64.5, 69]],
  [[10, 64, 35.5, 69], [10, 37, 35.5, 38.5], [30, 11, 30, 30], [70, 11, 70, 30], [90, 37, 64.5, 38.5], [90, 64, 64.5, 69]],
  [[10, 66, 35.5, 69], [10, 41, 35.5, 38.5], [23, 15, 25, 33], [50, 10, 50, 28.5], [77, 15, 75, 33], [90, 41, 64.5, 38.5], [90, 66, 64.5, 69]]];
// watching (not at the table): everyone evenly round it, starting at the bottom
const pkRing = n => Array.from({length:n}, (_, i) => { const a = (i + 0.5) / n * 2 * Math.PI; return [Math.round(50 - 40 * Math.sin(a)), Math.round(Math.min(78, Math.max(10, 46 + 38 * Math.cos(a))))]; });
const pkCardHTML = (c, cls = "", st = "") => c == null || c < 0 ? `<span class="pk-c back ${cls}"${st ? ` style="${st}"` : ""} role="img" aria-label="A card, face down"></span>`
  : `<span class="pk-c ${(c & 3) === 1 || (c & 3) === 2 ? "red" : ""} ${cls}"${st ? ` style="${st}"` : ""} role="img" aria-label="${esc(pkCardName(c))}"><b>${pkRankTxt(c)}</b><i>${PK_SUIT[c & 3]}\uFE0E</i></span>`;
const pkDeckAnim = () => `<div class="pk-shuf" aria-hidden="true">${pkCardHTML(null)}${pkCardHTML(null)}${pkCardHTML(null)}</div>`;
// chips by size like a casino's: white 1, red 5, green 25, black 100 and purple 500 big blinds
const PK_CHIP = [[500, "#8E4EC6"], [100, "#26282C"], [25, "#2F9E5B"], [5, "#D13B3B"], [1, "#F1F1F1"]];
function pkChips(chips, most = 5){
  let bb = chips / PK_BB; const out = [];
  for (const [d, c] of PK_CHIP) while (bb >= d - 1e-9 && out.length < most){ out.push(c); bb -= d; }
  if (!out.length) out.push(PK_CHIP[4][1]);
  return `<span class="pk-stack" aria-hidden="true">${out.map(c => `<i class="pk-chip" style="--cc:${c}${c === "#F1F1F1" ? ";--ce:#3F6FB0" : ""}"></i>`).join("")}</span>`;
}
// the raise tray: one chip of each size (1, 5, 25, 100 and 500 big blinds) with its value in the table's money on it,
// like the chips at a casino (no money really has a ฿250 or a ₫5M coin); a tap adds it to the raise
function pkTrayHTML(L, cfg){
  const room = L.maxTo - L.minTo;
  return PK_CHIP.slice().reverse().filter(([d], i) => i === 0 || d * PK_BB <= room).map(([d, c]) => {
    const t = pkAmtS(d * PK_BB, cfg);
    return `<button class="pk-tok ${t.length > 5 ? "long" : ""}" type="button" data-rc="${d * PK_BB}" style="--cc:${c}${c === "#F1F1F1" ? ";--ce:#3F6FB0;--ct:#1B1D21" : ""}" aria-label="Add ${esc(pkAmt(d * PK_BB, cfg))}"><span>${esc(t)}</span></button>`;
  }).join("");
}
const pkSayTxt = (e, cfg) => e.a === "f" ? "Fold" : e.a === "x" ? "Check" : e.a === "to" ? "Out of time" : e.a === "sb" ? (e.all ? "All in" : "Small blind")
  : e.a === "bb" ? (e.all ? "All in" : "Big blind") : e.all ? "All in" : e.a === "c" ? "Call" : e.a === "bet" ? `Bet ${pkAmtS(e.v, cfg)}` : e.a === "r" ? `Raise ${pkAmtS(e.v, cfg)}` : "";
const pkStreet = r => ["", "flop", "turn", "river"][r] || "";
// "Sam’s phone", "your phone", "Sam’s and Ben’s phones"
const pkPhones = (us, nameOf) => us.length === 1 ? (us[0] === PK.me ? "your phone" : `${nameOf(us[0])}’s phone`)
  : us.map(u => u === PK.me ? "your" : `${nameOf(u)}’s`).join(us.length > 2 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1") + " phones";
// a hand's name short enough for the bubble at a seat: "Three eights", "Full house", "King high"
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
function pkRender(){
  const P = PK; if (!P || !P.box || !P.box.isConnected) return;
  const box = P.box;
  if (P.loading || !P.live || !P.live.s){ box.innerHTML = `<div class="pk-load">${pkDeckAnim()}<p class="note">${esc(P.msg || "Sitting down at the table…")}</p></div>`; P.built = false; return; }
  if (!P.built || !box.querySelector("#pkView")){ box.innerHTML = `<div class="pk"><div id="pkView"></div><div class="pk-act" id="pkAct"></div></div>`; P.built = true; P.actSig = ""; P.viewKey = ""; }
  const H = P.prev || P.live, over = !!P.prev, s = !over && H.sv ? H.sv : H.s, cfg = P.cfg, me = P.me, ctx = P.ctx;
  const view = over ? s.next : s.tab, seats = view.seats, seated = seats.includes(me);
  const nameOf = u => gmName(ctx, u), inHand = u => s.parts.includes(u);
  const dealt = s.parts.length > 0 && s.passes.length === s.parts.length, betting = s.stage === "bet" && !over;
  const winners = new Set(over && s.res && s.res.pots ? s.res.pots.flatMap(p => p.win || []) : []);
  const showdown = over && s.stage === "done" && !!(s.res && s.res.showdown), best = showdown ? s.best || {} : {};
  const winFive = new Set(Object.keys(best).filter(u => winners.has(u)).flatMap(u => best[u].five));
  // the cards someone shows at the end: everyone still in at a showdown, and anyone who taps Show my cards
  const shownOf = u => !over || !inHand(u) ? null : showdown && !s.folded[u] ? s.hands[u] : s.shown[u] && s.sec[u] ? H.ck.hole(s, u) || null : null;
  const stackOf = u => over ? view.stacks[u] : inHand(u) ? s.stacks[u] : view.stacks[u];
  const lastSay = u => { for (let i = s.log.length - 1; i >= 0; i--){ const e = s.log[i]; if (e.u === u && (e.a === "f" || e.a === "to" || e.st === s.street)) return e; } return null; };
  const others = seated ? seats.slice(seats.indexOf(me) + 1).concat(seats.slice(0, seats.indexOf(me))) : seats.slice();
  const spots = seated && PK_SPOTS[others.length] ? PK_SPOTS[others.length] : pkRing(others.length);
  const tLeft = betting && s.toAct ? Math.max(0, pkTimeLeft(s, pkNow())) : 0;
  const lim = betting ? pkTurnMs(s) : PK_TURN_MS;
  const ring = u => betting && s.toAct === u ? `<svg class="pk-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" style="animation-duration:${lim / 1000}s;animation-delay:-${((lim - tLeft) / 1000).toFixed(1)}s"/></svg>` : "";
  const btnU = s.parts.length ? s.btn : null, dealer = u => btnU === u ? `<span class="pk-dealer" title="Dealer">D</span>` : "";
  // animations are timed from when this phone first saw the thing happen, so a redraw carries on where it was
  // (what was already there when the table opened isn't animated)
  if (P.fx.size > 300) P.fx = new Map([...P.fx].filter(([k]) => +k.split(":")[0] >= H.n - 1));
  const now = Date.now();
  const fxAge = id => { const k = H.n + ":" + id; let t = P.fx.get(k); if (t == null){ t = H.fxReady ? now : -1e9; P.fx.set(k, t); } return (now - t) / 1000; };
  const fx = (id, delay, dur) => { const d = delay - fxAge(id); return d + dur <= 0 ? "" : `animation-delay:${d.toFixed(2)}s`; };
  const fly = (cls, from, to, d, inner = "") => d ? `<i class="pk-fly ${cls}" style="--x0:${from[0]};--y0:${from[1]};--x1:${to[0]};--y1:${to[1]};${d}">${inner}</i>` : "";
  const seatHTML = (u, [x, y]) => {
    const folded = inHand(u) && s.folded[u], sat = !!view.out[u] && !inHand(u), say = inHand(u) ? lastSay(u) : null, shown = shownOf(u);
    const allin = inHand(u) && s.allin[u] && !folded && !over;
    const hin = inHand(u) && dealt && !folded && !shown ? fx("deal", holeIn(u), 0.15) : "";
    const cards = shown ? `<div class="pk-hole open">${shown.map(c => pkCardHTML(c, "sm" + (winFive.has(c) ? " hl" : ""))).join("")}</div>`
      : inHand(u) && dealt && !folded ? `<div class="pk-hole${hin ? " in" : ""}"${hin ? ` style="${hin}"` : ""}>${pkCardHTML(null, "sm")}${pkCardHTML(null, "sm")}</div>` : "";
    const bubble = showdown && best[u] ? `<div class="pk-say hand" title="${esc(best[u].name)}">${esc(pkShort(best[u]))}</div>`
      : say && (!over || say.a === "f") ? `<div class="pk-say ${say.a === "f" || say.a === "to" ? "f" : ""}">${esc(pkSayTxt(say, cfg))}</div>` : "";
    return `<div class="pk-seat ${x > 50 ? "r" : ""} ${betting && s.toAct === u ? "turn" : ""} ${folded ? "fold" : ""} ${sat ? "out" : ""} ${winners.has(u) ? "win" : ""}" style="left:${x}%;top:${y}%">
      <div class="pk-av" data-cu="${esc(u)}">${frAvatar(u, 38, (ctx.party.m || {})[u])}${ring(u)}${dealer(u)}${cards}</div>
      <div class="pk-plate"><div class="pk-nm">${nameOf(u)}</div><div class="pk-st">${sat ? "Sitting out" : allin ? "All in" : esc(pkAmtS(stackOf(u) || 0, cfg))}</div></div>${bubble}</div>`;
  };
  const betHTML = (u, [x, y, cx = 50 + (x - 50) * 0.56, cy = 50 + (y - 50) * 0.58]) => {
    const b = betting && inHand(u) ? s.bets[u] : 0; if (!b) return "";
    return `<div class="pk-bet" style="left:${cx.toFixed(1)}%;top:${cy.toFixed(1)}%">${pkChips(b, 2)}<span>${esc(pkAmtS(b, cfg))}</span></div>`;
  };
  const pot = s.parts.reduce((a, u) => a + s.put[u] - (betting ? s.bets[u] : 0), 0) - (over ? pkUncalled(s)[1] : 0);
  const board = s.cards.slice(0, 5), shuffling = !over && (s.stage === "keys" || s.stage === "shuffle");
  // the dealer (the national animal of the table's money) deals from the bottom of the table: each card flies to its seat
  const DL = PK_DEALERS[cfg.cur] || PK_DEALERS.THB, DEALER = ["50%", "86%"], GAP = 0.09, FLY = 0.32, many = others.length >= 3;
  const posOf = u => u === me && seated ? ["50%", "100%"] : (sp => [sp[0] + "%", sp[1] + "%"])(spots[others.indexOf(u)] || [50, 50]);
  const order = dealt ? (i => s.parts.slice(i + 1).concat(s.parts.slice(0, i + 1)))(s.parts.indexOf(s.btn)) : [];
  const holeIn = (u, c = 1) => (order.indexOf(u) + c * order.length) * GAP + FLY;      // when u's first (0) or second (1) card lands
  const boardAt = i => [`calc(50% + ${(i - 2) * (many ? 39 : 48)}px)`, "calc(53% - 30px)"], boardK = i => i < 3 ? i * 0.12 : 0;
  let flights = "";
  if (dealt) for (let j = 0; j < order.length * 2; j++) flights += fly("card", DEALER, posOf(order[j % order.length]), fx("deal", j * GAP, FLY));
  board.forEach((c, i) => { if (c != null) flights += fly("card", DEALER, boardAt(i), fx("b" + i, boardK(i), FLY)); });
  const potNow = s.parts.reduce((a, u) => a + s.put[u], 0);
  if (over && winners.size && potNow) for (const w of winners) flights += fly("chips", ["50%", "calc(53% + 24px)"], posOf(w), fx("win", 0.6, 0.7), pkChips(potNow / winners.size, 3));
  const pose = shuffling ? "shuf" : over && winners.size && fxAge("win") < 1.8 ? "cheer"
    : (dealt && fxAge("deal") < order.length * 2 * GAP + FLY) || board.some((c, i) => c != null && fxAge("b" + i) < 0.6) ? "dealing" : "";
  const dealerHTML = `<button class="pk-dl ${pose}" type="button" id="pkDealer" style="left:${DEALER[0]};top:${DEALER[1]};animation-delay:-${((now % 3200) / 1000).toFixed(2)}s" aria-label="The dealer: ${esc(DL[1])} the ${esc(DL[2])}"><span class="pk-ani">${DL[0]}</span><i class="pk-tie"></i></button>`;
  const place = hereTown() || (D.countries[S.country] || {}).name || "South-East Asia";
  const waiting = !over && !betting && s.waitFor.length && !s.waitFor.includes(me) && pkNow() - s.tLast > 8000 ? `<small>Waiting for ${pkPhones(s.waitFor, nameOf)}…</small>` : "";
  const myIn = inHand(me), myCards = myIn && dealt && H.mine ? H.ck.mine(s, me, H.mine.x) : null;
  const myBest = myCards && board.length >= 3 && !s.folded[me] ? pkBest(myCards.concat(board)) : null;
  const myLine = myIn && s.folded[me] ? "Folded" : myBest ? esc(myBest.name) : myIn && !dealt ? "Shuffling…" : view.out[me] && !myIn ? "Sitting out" : "";
  const bar = `<div class="pk-bar"><span>${esc(pkAmt(1, cfg))} / ${esc(pkAmt(2, cfg))} blinds · play money</span><span>Hand ${H.n}</span>
      ${typeof pkCamBarHTML === "function" ? pkCamBarHTML() : ""}<button class="pk-mb" type="button" id="pkMenu" aria-label="Table menu" aria-haspopup="menu" aria-expanded="${P.ui.menu}">•••</button>${P.ui.menu ? pkMenuHTML(view) : ""}</div>`;
  // the game is over: who's up and who's down instead of the table
  if (!over && pkGameOver(view, cfg)){
    $("#pkView", box).innerHTML = bar + pkFinalHTML(view); P.viewKey = "";
    pkBindTable();
    if (P.actSig !== "final"){ P.actSig = "final"; $("#pkAct", box).innerHTML = pkActHTML(s, H, view, over); pkBindAct(); }
    return;
  }
  const html = `${bar}
    <div class="pk-table ${others.length >= 3 ? "many" : ""}">
      <div class="pk-rail"><div class="pk-felt"><div class="pk-logo"><b>${esc(place)}</b><small>♠ Hold’em ♥\uFE0E</small></div></div></div>
      <div class="pk-mid">
        <div class="pk-board">${shuffling ? pkDeckAnim() : [0, 1, 2, 3, 4].map(i => board[i] != null ? (st => pkCardHTML(board[i], (winFive.has(board[i]) ? "hl" : "") + (st ? " new" : ""), st))(fx("b" + i, boardK(i) + FLY - 0.08, 0.4)) : `<span class="pk-c slot"></span>`).join("")}</div>
        <div class="pk-pot ${pot ? "" : "empty"}">${pot ? `${pkChips(pot)}<span>Pot ${esc(pkAmtS(pot, cfg))}</span>` : ""}</div>
        <div class="pk-msg ${over && winners.has(me) ? "good" : ""}" aria-live="polite">${pkStatus(s, H, view, over)}${waiting}</div>
      </div>
      ${others.map((u, i) => seatHTML(u, spots[i] || [50, 50]) + betHTML(u, spots[i] || [50, 50])).join("")}
      ${seated ? betHTML(me, [50, 100]) : ""}
      ${dealerHTML}${flights}
    </div>
    ${seated ? `<div class="pk-mine ${myIn && s.folded[me] ? "fold" : ""} ${winners.has(me) ? "win" : ""} ${betting && s.toAct === me ? "turn" : ""}">
      <div class="pk-mycards">${myIn && dealt ? (myCards ? myCards.map((c, i) => (st => pkCardHTML(c, "big" + (winFive.has(c) ? " hl" : "") + (st ? " new" : ""), st))(fx("deal", holeIn(me, i), 0.4))).join("") : pkCardHTML(null, "big") + pkCardHTML(null, "big")) : `<span class="pk-c slot big"></span><span class="pk-c slot big"></span>`}</div>
      <div class="pk-me"><div class="pk-av" data-cu="${esc(me)}">${frAvatar(me, 40)}${ring(me)}${dealer(me)}</div>
        <div class="pk-me-t"><b>${myIn && s.allin[me] && !s.folded[me] && !over ? "All in" : esc(pkAmt(stackOf(me) || 0, cfg))}</b><span>${myLine}</span></div></div></div>` : ""}`;
  if (H.loaded) H.fxReady = true;
  // the table is only redrawn when something on it changed (not for the clock going round), so nothing flickers
  // and the animations, the timer and the faces on camera carry on undisturbed
  const vk = html.replace(/animation-delay:-?[\d.]+s/g, "");
  if (vk !== P.viewKey){
    P.viewKey = vk; $("#pkView", box).innerHTML = html;
    pkBindTable();
    if (typeof pkCamPlace === "function") pkCamPlace();
  }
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
function pkActSig(s, H, view, over){
  const P = PK, me = P.me, L = !over && s.stage === "bet" && s.toAct === me ? pkLegal(s, me) : null;
  return JSON.stringify([H.n, over, pkGameOver(view, P.cfg), view.seats.includes(me), view.seats.length, !!view.out[me], !!view.end, s.stage, s.toAct === me,
    s.parts.includes(me), !!s.folded[me], !!s.allin[me], !!s.shown[me], L, L ? s.curBet : 0, L ? s.parts.reduce((a, u) => a + s.put[u], 0) : 0, P.ui.raise, !!H.mine]);
}
const pkRaiseLabel = (s, L) => `${s.curBet ? "Raise to" : "Bet"} ${pkAmt(PK.ui.v, PK.cfg)}${PK.ui.v === L.maxTo ? " (all in)" : ""}`;
function pkActHTML(s, H, view, over){
  const P = PK, me = P.me, cfg = P.cfg, seated = view.seats.includes(me);
  if (!over && pkGameOver(view, cfg)) return `<div class="row pk-row pk-btns"><button class="btn primary" type="button" id="pkAgain">Play again</button><a class="btn" href="#tools/friends-play" id="pkTally">Trip tally</a></div>`;
  if (over){
    const canShow = s.stage === "done" && s.parts.includes(me) && !s.shown[me] && !(s.res && s.res.showdown && !s.folded[me]) && !!H.mine;
    return `<div class="row pk-row">${canShow ? `<button class="btn" type="button" id="pkShow">Show my cards</button>` : ""}<span class="note">${pkGameOver(view, cfg) ? "That’s the game…" : "Next hand coming…"}</span></div>`;
  }
  if (!seated) return view.seats.length < PK_SEATS && !view.end ? `<button class="btn primary wide" type="button" id="pkSit">Take a seat (${esc(pkAmt(cfg.buy, cfg))} of chips)</button>` : `<p class="note gm-c pk-wait">The table is full, so you’re watching.</p>`;
  if (view.out[me] && !s.parts.includes(me)) return `<button class="btn primary wide" type="button" id="pkIn">Sit back in</button>`;
  if (s.stage !== "bet" || s.toAct !== me){
    const t = !s.parts.includes(me) ? (s.stage === "wait" ? "" : "You’re in from the next hand") : s.folded[me] ? "You folded: the next hand is coming" : s.allin[me] ? "You’re all in" : s.stage === "bet" ? "Wait for your turn" : "";
    return `<p class="note gm-c pk-wait">${t}</p>`;
  }
  const L = pkLegal(s, me);
  if (P.ui.raise && L.raise){
    const pot = s.parts.reduce((a, u) => a + s.put[u], 0), clamp = x => Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)));
    if (!(P.ui.v >= L.minTo && P.ui.v <= L.maxTo)) P.ui.v = L.minTo;
    // a pot-sized raise: call, then raise by everything in the pot
    const q = [["Min", L.minTo], ["½ pot", clamp(s.curBet + (pot + L.owe) / 2)], ["Pot", clamp(s.curBet + pot + L.owe)], ["All in", L.maxTo]];
    return `<div class="pk-raise">
      <div class="pk-tray" role="group" aria-label="Add chips">${pkTrayHTML(L, cfg)}</div>
      <div class="pk-quick">${q.map(([n, x]) => `<button class="chip" type="button" data-rq="${x}" aria-pressed="${P.ui.v === x}">${n}</button>`).join("")}</div>
      <div class="pk-slide"><button class="icon-btn" type="button" id="pkLess" aria-label="Less">${icon("minus", "i s")}</button>
        <input type="range" id="pkR" min="${L.minTo}" max="${L.maxTo}" step="1" value="${P.ui.v}" aria-label="How much to ${s.curBet ? "raise to" : "bet"}">
        <button class="icon-btn" type="button" id="pkMore" aria-label="More">${icon("plus", "i s")}</button></div>
      <div class="row pk-row pk-btns"><button class="btn" type="button" id="pkBack">Back</button><button class="btn primary" type="button" id="pkGo">${esc(pkRaiseLabel(s, L))}</button></div></div>`;
  }
  const allInCall = L.call && L.call >= s.stacks[me];
  return `<div class="row pk-row pk-btns">${L.check ? "" : `<button class="btn" type="button" id="pkFold">Fold</button>`}
    <button class="btn primary" type="button" id="pkCall">${L.check ? "Check" : allInCall ? `Call all in ${esc(pkAmt(L.call, cfg))}` : `Call ${esc(pkAmt(L.call, cfg))}`}</button>
    ${L.raise ? `<button class="btn" type="button" id="pkRaise">${s.curBet ? "Raise" : "Bet"}</button>` : ""}</div>`;
}
function pkMenuHTML(view){
  const P = PK, me = P.me, seated = view.seats.includes(me), host = P.cfg.host === me;
  return `<div class="pk-menu" role="menu">
    ${seated && !view.end ? (view.out[me] ? `<button type="button" role="menuitem" data-pkm="in">Sit back in</button>` : `<button type="button" role="menuitem" data-pkm="out">Sit out from the next hand</button>`) : ""}
    <button type="button" role="menuitem" data-pkm="ranks">What beats what</button>
    <button type="button" role="menuitem" data-pkm="fair">How the dealing stays fair</button>
    ${host && !pkGameOver(view, P.cfg) ? `<button type="button" role="menuitem" data-pkm="end">End the game after this hand</button>` : ""}</div>`;
}
// the end of the game: who's up and who's down, in the table's money
function pkFinalHTML(tab){
  const P = PK, cfg = P.cfg, rows = tab.seats.map(u => ({u, net:tab.stacks[u] - (tab.buys[u] || 1) * cfg.buy, buys:tab.buys[u] || 1})).sort((a, b) => b.net - a.net);
  return `<div class="pk-final"><div class="pk-trophy" aria-hidden="true">🏆</div><b>Game over</b>
    <p>${rows.length} players · started with ${esc(pkAmt(cfg.buy, cfg))} each</p>
    <ol>${rows.map((r, i) => `<li class="${r.net > 0 ? "up" : r.net < 0 ? "down" : ""}">${frAvatar(r.u, 28, (P.ctx.party.m || {})[r.u])}<span>${i === 0 && r.net > 0 ? "👑 " : ""}${gmName(P.ctx, r.u)}</span><span>${r.net > 0 ? "+" : r.net < 0 ? "−" : ""}${esc(pkAmt(Math.abs(r.net), cfg))}${r.buys > 1 ? ` <small>(${r.buys} buy-ins)</small>` : ""}</span></li>`).join("")}</ol>
    <p class="note">Play money: nobody owes anybody anything.</p></div>`;
}
const pkTable = a => pkSend({a}, `table:${a}:${Date.now()}`);
function pkBindTable(){
  const P = PK, box = P.box;
  const m = $("#pkMenu", box); if (m) m.onclick = e => { e.stopPropagation(); P.ui.menu = !P.ui.menu; pkRender(); };
  box.querySelectorAll("[data-pkm]").forEach(b => b.onclick = e => { e.stopPropagation(); pkMenu(b.dataset.pkm); });
  $("#pkView", box).onclick = P.ui.menu ? () => { P.ui.menu = false; pkRender(); } : null;        // a tap anywhere else closes the menu
  const dl = $("#pkDealer", box);
  if (dl) dl.onclick = e => {
    e.stopPropagation();
    const d = PK_DEALERS[P.cfg.cur] || PK_DEALERS.THB;
    dl.classList.remove("hi"); void dl.offsetWidth; dl.classList.add("hi");
    toast(`${d[0]} ${d[1]} the ${d[2]} is dealing: ${d[3]}`);
  };
}
function pkMenu(w){
  const P = PK; P.ui.menu = false;
  if (w === "out"){ pkTable("out"); toast("You’ll sit out from the next hand"); }
  else if (w === "in") pkTable("in");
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
  P.ui.raise = false;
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
  on("pkShow", () => { if (P.prev) pkSend({a:"sh"}, "show", P.prev.n); const b = $("#pkShow", box); if (b) b.disabled = true; });
  on("pkFold", () => pkDo("f"));
  on("pkCall", () => { const s = mine(); if (s) pkDo(pkLegal(s, P.me).check ? "x" : "c"); });
  on("pkRaise", () => { const s = mine(); if (!s) return; P.ui.raise = true; P.ui.added = 0; P.ui.v = pkLegal(s, P.me).minTo; pkRender(); });
  on("pkBack", () => { P.ui.raise = false; pkRender(); });
  on("pkGo", () => pkDo("r", P.ui.v));
  on("pkAgain", pkAgain);
  on("pkTally", () => { closeDetail(); if (ui.view === "tools" && ui.sub === "friends-play") setTimeout(paintTally, 300); });
  const r = $("#pkR", box); if (!r) return;
  const setV = x => {
    const s = mine(); if (!s) return;
    const L = pkLegal(s, P.me); P.ui.v = Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)));
    r.value = P.ui.v;
    const g = $("#pkGo", box); if (g) g.textContent = pkRaiseLabel(s, L);
    box.querySelectorAll("[data-rq]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.rq === P.ui.v)));
  };
  r.oninput = () => { setV(+r.value); P.ui.added = 1; };
  on("pkLess", () => setV(P.ui.v - PK_BB)); on("pkMore", () => setV(P.ui.v + PK_BB));
  box.querySelectorAll("[data-rq]").forEach((b, i) => b.onclick = () => { setV(+b.dataset.rq); P.ui.added = i ? 1 : 0; });
  // a chip from the tray goes on top of what's there (the first one on top of the smallest raise)
  box.querySelectorAll("[data-rc]").forEach(b => b.onclick = () => {
    const s = mine(); if (!s) return;
    const L = pkLegal(s, P.me), add = +b.dataset.rc;
    P.ui.added = P.ui.added || 0;
    setV(P.ui.added ? P.ui.v + add : Math.max(L.minTo, s.curBet + add));
    P.ui.added++;
    b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
  });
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
  ctx.patch({k:k + 1, s:{p:seats, c:Object.assign({}, cfg, {seats, b0:gmRand(seats.length), t:{".sv":"timestamp"}})}});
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

/* ---------- before the game: the host picks the money and the stakes ---------- */
function pkLobby(box, ctx){
  const party = ctx.party, me = ctx.me, host = party.h === me, joined = Object.keys(party.j || {}).filter(u => party.m[u]);
  const c = gmCache.pk || (gmCache.pk = {cur:pkCurHere(), lvl:1, buy:100, rb:true, own:null});
  const sb = PK_STAKES[c.cur][c.lvl], cfg = {sb, cur:c.cur}, buy = c.own != null ? pkBuyChips(c.own, sb) : c.buy * PK_BB;
  const gbp = c.cur === "GBP" ? "" : ` (about £${fmtNum(toGBP(buy * sb, c.cur))})`;
  box.innerHTML = `<div class="gm-lobby pk-lobby">${Object.keys(party.m).map(u => `<div class="fr-row">${frAvatar(u, 36, party.m[u])}<div><b>${gmName(ctx, u)}</b><div class="note">${joined.includes(u) ? "At the table" : "Invited, not opened it yet"}</div></div>${joined.includes(u) ? icon("check", "i s") : ""}</div>`).join("")}
    ${host ? `<div class="pk-set">
      <label class="field">Play in<select id="pkCur">${PK_CURS.map(k => `<option value="${k}" ${k === c.cur ? "selected" : ""}>${esc(CUR_NAME[k] || k)}</option>`).join("")}</select></label>
      <p class="note pk-dlnote"><span aria-hidden="true">${(PK_DEALERS[c.cur] || PK_DEALERS.THB)[0]}</span> Dealing: ${esc((PK_DEALERS[c.cur] || PK_DEALERS.THB)[1])} the ${esc((PK_DEALERS[c.cur] || PK_DEALERS.THB)[2])}</p>
      <div class="field"><span>Stakes (small and big blind)</span><div class="flags">${PK_STAKES[c.cur].map((x, i) => `<button class="chip" type="button" data-pkl="${i}" aria-pressed="${i === c.lvl}">${PK_STAKE_NAMES[i]} <small>${esc(money(x, c.cur))}/${esc(fmtNum(x * 2))}</small></button>`).join("")}</div></div>
      <div class="field"><span>Everyone starts with</span><div class="flags">${PK_BUYS.map(b => `<button class="chip" type="button" data-pkb="${b}" aria-pressed="${c.own == null && b === c.buy}">${esc(pkAmt(b * PK_BB, cfg))}</button>`).join("")}<button class="chip" type="button" id="pkOwn" aria-pressed="${c.own != null}">Your own amount</button></div>
        ${c.own != null ? `<label class="pk-own"><b>${esc((SYM[c.cur] || c.cur).trim())}</b><input type="number" inputmode="decimal" id="pkOwnV" min="0" step="any" value="${c.own || ""}" placeholder="${esc(fmtNum(PK_BUYS[1] * PK_BB * sb))}" aria-label="How much everyone starts with, in ${esc(CUR_NAME[c.cur] || c.cur)}"></label>
        <p class="note" id="pkOwnN">${esc(pkBuyNote(c.own, sb, c.cur))}</p>` : ""}</div>
      <button class="switch" type="button" id="pkRb" aria-pressed="${c.rb}"><i></i>Buy back in when you run out</button>
      <p class="note" id="pkSum">${esc(pkAmt(buy, cfg))} of chips each${esc(gbp)}. Play money: nobody pays anyone through the app.</p></div>` : ""}
    <p class="note">${host ? (joined.length >= 2 ? "Deal when everyone’s here (late arrivals can take a seat)." : "Waiting for someone to open their invite (a popup when their app is open).") : "Waiting for the host to pick the stakes and deal…"}</p>
    ${host ? `<button class="btn primary wide" type="button" id="pkDeal" ${joined.length >= 2 ? "" : "disabled"}>Deal${joined.length >= 2 ? ` (${Math.min(joined.length, PK_SEATS)} players)` : ""}</button>` : ""}</div>`;
  if (!host) return;
  $("#pkCur").onchange = e => { c.cur = e.target.value; pkLobby(box, ctx); };
  box.querySelectorAll("[data-pkl]").forEach(b => b.onclick = () => { c.lvl = +b.dataset.pkl; pkLobby(box, ctx); });
  box.querySelectorAll("[data-pkb]").forEach(b => b.onclick = () => { c.buy = +b.dataset.pkb; c.own = null; pkLobby(box, ctx); });
  $("#pkOwn").onclick = () => { if (c.own == null){ c.own = ""; pkLobby(box, ctx); const i = $("#pkOwnV"); if (i) i.focus(); } };
  const own = $("#pkOwnV");
  if (own) own.oninput = () => {
    c.own = own.value;
    const chips = pkBuyChips(c.own, sb), sum = $("#pkSum", box);
    $("#pkOwnN").textContent = pkBuyNote(c.own, sb, c.cur);
    if (sum) sum.textContent = `${pkAmt(chips, cfg)} of chips each${c.cur === "GBP" ? "" : ` (about £${fmtNum(toGBP(chips * sb, c.cur))})`}. Play money: nobody pays anyone through the app.`;
  };
  $("#pkRb").onclick = () => { c.rb = !c.rb; $("#pkRb").setAttribute("aria-pressed", c.rb); };
  $("#pkDeal").onclick = () => {
    const seats = gmShuffle(joined).slice(0, PK_SEATS);
    const buy = c.own != null ? pkBuyChips(c.own, sb) : c.buy * PK_BB;        // what's typed now
    ctx.set("s", {p:seats, c:{host:me, cur:c.cur, sb, buy, rb:c.rb, seats, b0:gmRand(seats.length), t:{".sv":"timestamp"}, pv:PK_PV}});
  };
}
// the game screen: the lobby until the host deals, then the table
function paintPoker(box, ctx, s){
  const k = ctx.party.k || 1, cfg = s && s.c;
  if (!cfg || typeof cfg !== "object"){ pkStop(); pkLobby(box, ctx); return; }
  if (cfg.pv !== PK_PV){ pkStop(); box.innerHTML = `<p class="note gm-c">This game was started on a different version of the app. Close the app and open it again (twice) on every phone, then start a new game.</p>`; return; }
  if (typeof cfg.t !== "number"){ box.innerHTML = `<div class="pk-load">${pkDeckAnim()}<p class="note">Setting up the table…</p></div>`; if (PK) PK.built = false; return; }
  const key = JSON.stringify(cfg);
  if (!PK || PK.pid !== ctx.pid || PK.k !== k || PK.cfgKey !== key){ pkBoot(ctx, k, cfg); PK.cfgKey = key; }
  PK.ctx = ctx;
  if (PK.box !== box){ PK.box = box; PK.built = false; }
  pkRender();
}
