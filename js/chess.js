/* ============================================================
   Chess (Dylan, 22 Dec 2026): Friends › Play › Chess. Against six bots, two of you on one phone, or live with a friend.
   The rules and the thinking are in js/chess-core.js (which also runs as a worker, so the bots never freeze the board).
   The look is poker's beach (.pk-beach) with its own table: the pieces, board, player planks, buttons, sign and badge are
   modelled and rendered by tools/chess-art.py and packed by tools/chess-sheet.py into img/chess/.
   One game, whoever it's against, is the same small record G:
     {p: [white, black], mv: "e2e4 e7e5 ...", c: [minutes in ms, extra per move in ms] or null, r: [white's ms left, black's],
      at: when the last move was made, end: {w: "w" | "b" | "" , why} once it's over, dr: who offers a draw, tb: who asks to take back}
   Live games keep it at parties/{pid}/s (only the player whose turn it is writes a move); the others in localStorage ("ch-game").
   ============================================================ */
GAMES.chess = {n:"Chess", ic:"♟️", min:2, max:2, d:"Friends, six bots, or two of you on one phone", who:"1–2 players",
  rules:["Tap a piece, then where it goes (the dots show where it can), or just drag it.", "Against a bot: Take back and Hint are under the board, and ◀ ▶ look back through the moves.",
    "While they’re thinking you can line up your next move: it’s played at once if it’s still allowed.", "Afterwards, Look back marks your best moves and your blunders.",
    "Checkmate wins. It’s a draw if someone can’t move but isn’t in check, if the same position comes up three times, or after 50 moves each with nothing taken and no pawn moved."],
  init:(p, o = {}) => chInit(p, o)};
GAME_ORDER.splice(GAME_ORDER.indexOf("poker") + 1, 0, "chess");

const CH_CLOCKS = [[0, 0, "No clock"], [3, 2, "3 min + 2 s"], [5, 0, "5 min"], [10, 0, "10 min"], [15, 10, "15 min + 10 s"], [30, 0, "30 min"]];
const chClockTxt = c => c ? `${Math.round(c[0] / 6e3) / 10} min${c[1] ? ` + ${c[1] / 1e3} s a move` : ""}` : "No clock";
// a fresh game: p is [the host or you, the other]; o.col is what the first one plays (w, b, or r for either)
function chInit(p, o = {}){
  const first = o.col === "w" || o.col === "b" ? o.col : gmRand(2) ? "w" : "b", c = CH_CLOCKS[o.clk] && CH_CLOCKS[o.clk][0] ? [CH_CLOCKS[o.clk][0] * 6e4, CH_CLOCKS[o.clk][1] * 1e3] : null;
  return Object.assign({p:first === "w" ? [p[0], p[1]] : [p[1], p[0]], mv:""}, c ? {c, r:[c[0], c[0]]} : {});
}
const chList = g => String((g && g.mv) || "").split(" ").filter(Boolean);
// what the clocks say at time t: they start once white has moved, and only the side to move's runs
function chLeft(g, t){
  if (!g.c) return null;
  const n = chList(g).length, r = gmArr(g.r).map(Number), side = n % 2;
  if (n && !g.end && typeof g.at === "number") r[side] -= Math.max(0, t - g.at);
  return r.map(v => Math.max(0, v));
}
const chTime = ms => { const s = ms < 1e4 ? Math.max(0, Math.floor(ms / 100) / 10) : Math.ceil(ms / 1e3); return ms < 1e4 ? `0:0${s.toFixed(1)}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
// the game after one more move at time t (P: the position before it)
function chPlay(g, P, m, t){
  const n = chList(g), side = n.length % 2, o = Object.assign({}, g, {mv:n.concat(chUci(m)).join(" ")});
  if (g.c){ const r = chLeft(g, t); if (n.length) r[side] += g.c[1]; o.r = r.map(Math.round); }
  delete o.dr; delete o.tb;
  chMake(P, m); const e = chOver(P); if (e) o.end = e;
  return o;
}
// taking back until it's side s's move again (0 white, 1 black)
function chBack(g, s){
  const l = chList(g), n = l.length % 2 === s ? 2 : 1; if (l.length < n) return null;
  const o = Object.assign({}, g, {mv:l.slice(0, l.length - n).join(" ")}); delete o.end; delete o.tb; delete o.dr; return o;
}
const CH_WHY = {mate:"Checkmate", stale:"Stalemate", bare:"Not enough pieces left to win", fifty:"50 moves each with nothing taken", three:"The same position three times", time:"Out of time", quit:"Resigned", agree:"Draw agreed"};
// the whole game as players share it (PGN): paste it into any chess site
function chPgn(g, names, d = new Date()){
  const P = chNew(), res = !g.end ? "*" : g.end.w === "w" ? "1-0" : g.end.w === "b" ? "0-1" : "1/2-1/2"; let s = "";
  chList(g).forEach((u, i) => { const m = chParse(P, u); if (!m) return; s += (i % 2 ? "" : `${i / 2 + 1}. `) + chSan(P, m) + " "; chMake(P, m); });
  const q = t => String(t).replace(/["\\]/g, "");
  return `[Event "SE Asia trip"]\n[Date "${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}"]\n[White "${q(names[0])}"]\n[Black "${q(names[1])}"]\n[Result "${res}"]\n\n${s}${res}`;
}

/* ---------- where things are on the pictures (756 across, like poker's mockups) ---------- */
// the squares' top edge and bottom edge on each board picture: [y, left x, right x]
const CH_VIEWS = {deep:{h:700, a:[87.37, 94.58, 661.42], b:[635.27, 51.82, 704.18], top:58, bot:685}, flat:{h:756, a:[44.22, 44.22, 711.78], b:[711.78, 44.22, 711.78], top:0, bot:756}};
// a point on the board, x 0-8 from the left and y 0-8 from the top, on the picture; s: how wide a square is there
function chAt(v, x, y){
  const [y0, l0, r0] = v.a, [y1, l1, r1] = v.b, w0 = r0 - l0, w1 = r1 - l1, t = y / 8, w = 1 / ((1 - t) / w0 + t / w1);
  return {X:378 + (x - 4) / 8 * w, Y:w0 === w1 ? y0 + t * (y1 - y0) : y0 + (w - w0) / (w1 - w0) * (y1 - y0), s:w / 8};
}
// and back: which place on the board is under a point of the picture
function chFind(v, X, Y){
  const [y0, l0, r0] = v.a, [y1, l1, r1] = v.b, w0 = r0 - l0, w1 = r1 - l1, k = (Y - y0) / (y1 - y0), w = w0 + k * (w1 - w0);
  return {x:(X - 378) / w * 8 + 4, y:8 * (w0 === w1 ? k : (1 / w - 1 / w0) / (1 / w1 - 1 / w0))};
}
const chXY = (q, flip) => { const f = q & 7, r = q >> 4; return flip ? [7 - f, r] : [f, 7 - r]; };
const chSqOf = (x, y, flip) => x < 0 || y < 0 || x >= 8 || y >= 8 ? -1 : flip ? Math.floor(y) * 16 + 7 - Math.floor(x) : (7 - Math.floor(y)) * 16 + Math.floor(x);
const chQuad = (v, x, y, i = 0) => [[x + i, y + i], [x + 1 - i, y + i], [x + 1 - i, y + 1 - i], [x + i, y + 1 - i]].map(([a, b]) => { const p = chAt(v, a, b); return `${p.X.toFixed(1)},${p.Y.toFixed(1)}`; }).join(" ");

/* ---------- the game that's open ---------- */
let CH = null;
const chCalm = () => typeof pkCalm === "function" && pkCalm();
function chStop(){
  const C = CH; if (!C) return;
  CH = null; clearInterval(C.tick); clearTimeout(C.botT); clearTimeout(C.endT); if (C.ro) C.ro.disconnect();
  if (C.local) chKeep(C);
  if (typeof pkFxStop === "function") pkFxStop();
  if (typeof pkCamStop === "function") pkCamStop(true);
  if (typeof pkAmbience === "function") pkAmbience(false);
}
// a game on this phone is kept as it stands (its clock waits while it's closed)
function chKeep(C){
  if (C.over && C.G.end) lsSet("ch-game", null);
  else { const t = Date.now(), G = Object.assign({}, C.G); if (G.c){ G.r = chLeft(G, t); G.at = t; } lsSet("ch-game", {kind:C.kind, bot:C.bot, G, name:C.name || ""}); }
}
const chNow = () => Date.now() + (CH ? CH.off : 0);
const chMine = () => { const C = CH; return C.kind === "two" ? C.pos.side >> 3 : gmArr(C.G.p).indexOf(C.me); };      // 0 white, 1 black
const chMyTurn = () => !CH.G.end && CH.view == null && chMine() === CH.pos.side >> 3;
const chBotOf = id => CH_BOTS.find(b => b.id === id);
function chWho(side){
  const C = CH, u = gmArr(C.G.p)[side];
  if (C.kind === "two") return {u, n:side ? "Black" : "White", face:`<b class="ch-em">${side ? "♚" : "♔"}</b>`};
  if (C.kind === "bot" && u !== C.me){ const b = chBotOf(C.bot); return {u, n:b.n, face:`<b class="ch-em">${b.e}</b>`}; }
  const n = u === C.me ? (C.local ? frState().name || "You" : "You") : gmName(C.ctx, u);
  return {u, n:u === C.me ? esc(n) : n, face:C.local && u === C.me && !pkPic(u) ? `<b class="pk-in" aria-hidden="true">${esc(pkInitial(n))}</b>` : pkFace(u, u === C.me ? frState().name || "Me" : (C.ctx.party.m || {})[u] || "?")};
}

/* the thinking happens in a worker; if the phone can't start one, here, a moment later */
let chW = null, chWn = 0; const chWait = {};
function chAsk(q){
  return new Promise(res => {
    const id = ++chWn; q.id = id; chWait[id] = res;
    const here = () => setTimeout(() => { if (!chWait[id]) return; delete chWait[id]; const P = chReplay(q.moves); if (q.do === "bot"){ const m = chBotMove(P, q.bot); res({u:m ? chUci(m) : ""}); } else { const r = chThink(P, {ms:Math.min(q.ms, 400)}); res({u:r.m ? chUci(r.m) : "", s:r.s, d:r.d}); } }, 30);
    if (chW === false || typeof Worker === "undefined") return here();
    try {
      if (!chW){
        chW = new Worker("js/chess-core.js");
        chW.onmessage = e => { const f = chWait[e.data.id]; delete chWait[e.data.id]; if (f) f(e.data); };
        chW.onerror = () => { chW = false; for (const k of Object.keys(chWait)){ const f = chWait[k]; delete chWait[k]; f({u:"", lost:true}); } };
      }
      chW.postMessage(q);
    } catch(e){ chW = false; here(); }
  }).then(r => r.lost ? chAsk(Object.assign({}, q)) : r);
}

/* ---------- opening a game ---------- */
function chBoot(kind, ctx, G, more = {}){
  chStop();
  const C = CH = Object.assign({kind, ctx, pid:ctx.pid, me:ctx.me, local:kind !== "live", G, box:null, built:false, view:null, sel:-1, pre:null, ui:{}, off:0, sigN:0, ids:0, men:[], said:{}, flat:lsGet("ch-flat", false) === true, turnMe:lsGet("ch-turn", true) !== false}, more);
  C.pos = chReplay(chList(G)); C.over = false;
  C.flip = kind === "two" ? false : chMine() === 1;
  C.tick = setInterval(chTick, 200);
  if (G.c && kind !== "live") G.at = Date.now();
  // the database's clock, so both phones count the same seconds
  if (kind === "live"){ const t0 = Date.now(); frDb("PUT", `parties/${C.pid}/ck/${C.me}`, {".sv":"timestamp"}).then(v => { if (typeof v === "number" && CH === C) C.off = v - (t0 + Date.now()) / 2; }).catch(() => {}); }
  return C;
}
function paintChess(box, ctx, s){
  pkBeach(box); const sh = box.closest(".sheet"); if (sh) sh.classList.add("ch-beach");
  if (!s){ chStop(); chLobby(box, ctx); return; }
  const k = ctx.party.k || 1;
  if (!CH || CH.pid !== ctx.pid || CH.k !== k) chBoot("live", ctx, s, {k});
  CH.ctx = ctx; if (CH.box !== box){ CH.box = box; CH.built = false; }
  chSet(s);
}
// waiting for a friend: who's in, and the game that's coming
function chLobby(box, ctx){
  const party = ctx.party, me = ctx.me, o = party.o || {}, joined = Object.keys(party.j || {}).filter(u => party.m[u]), all = Object.keys(party.m), host = party.h === me;
  if (host && joined.length >= 2 && joined.length === all.length && !gmCache.starting){ gmCache.starting = 1; const o2 = all.find(u => u !== me); ctx.set("s", chInit([me, o2], o)); return; }
  const cl = CH_CLOCKS[o.clk] || CH_CLOCKS[0], col = o.col === "w" ? "White" : o.col === "b" ? "Black" : "Either colour";
  box.innerHTML = `<div class="gm-lobby ch-lobby"><div class="pk-panel">${all.map(u => `<div class="fr-row">${frAvatar(u, 36, party.m[u])}<div><b>${gmName(ctx, u)}</b><div class="note">${joined.includes(u) ? "At the board" : "Invited, not opened it yet"}</div></div>${joined.includes(u) ? icon("check", "i s") : ""}</div>`).join("")}</div>
    <div class="pk-panel ch-wait"><i class="ch-f" style="${chFlatBg(2, 0)}"></i><i class="ch-f" style="${chFlatBg(2, 8)}"></i><p>${esc(cl[2])}${o.col === "w" || o.col === "b" ? ` · ${host ? "you play" : `${gmName(ctx, party.h)} plays`} ${col.toLowerCase()}` : " · colours drawn at the start"}</p></div>
    <p class="note pk-wait">${host ? "It starts by itself once they open the invite (a popup when their app is open)." : "Starting…"}</p></div>`;
}
// a game on this phone: against a bot, or two of you
function chOpenLocal(kind, G, more = {}){
  gmEnd(); gmCache = {};
  const pid = "local" + Date.now().toString(36), me = (typeof frMyId === "function" && frMyId()) || "me", b = kind === "bot" ? chBotOf(more.bot) : null;
  if (!G.p.includes(me) && kind === "bot") G.p = G.p.map(u => u === "bot" ? u : me);
  openSheet(chHead(b ? `You vs ${b.n}` : "White vs Black, on this phone", true) + `<div class="gm" id="gmBox" data-pid="${pid}"></div>`, "gm-t");
  gmLockSheet();
  const box = $("#gmBox"), ctx = {pid, me, local:true, party:{m:{[me]:frState().name || "Me", bot:b ? b.n : "Black"}, k:1}};
  pkBeach(box); box.closest(".sheet").classList.add("ch-beach");
  mmReset(); $("#gmMeme").onclick = () => mmPicker(ctx);
  $("#gmHelp").onclick = () => gmShowRules("chess", $("#sheetRoot .sheet"));
  if (!gmSeen("chess")) gmShowRules("chess", $("#sheetRoot .sheet"));
  chBoot(kind, ctx, G, more); CH.box = box; chSet(CH.G);
}
const chHead = (sub, memes) => `<div class="sheet-head"><div><h2 id="gm-t">Chess</h2><div class="note" id="gm-sub">${esc(sub)}</div></div>
    <div class="row gm-headbtns">${memes ? `<button class="icon-btn gm-mmb" type="button" id="gmMeme" aria-label="Send a meme">😂</button>` : ""}<button class="icon-btn gm-help" type="button" id="gmHelp" aria-label="How to play">?</button><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div></div>`;

/* ---------- the first page: who to play, which colour, which clock ---------- */
function chHub(){
  const c = Object.assign({col:"r", clk:0}, lsGet("ch-opt", null) || {}), rec = lsGet("ch-rec", {}) || {}, kept = lsGet("ch-game", null);
  const live = !!(typeof frCfg === "function" && frCfg()), f = frState(), friends = live ? Object.entries(f.list).sort((a, b) => (a[1].at || 0) - (b[1].at || 0)) : [];
  gmEnd(); gmCache = {};
  openSheet(chHead("Pick who to play", false) + `<div class="gm" id="chHub"></div>`, "gm-t");
  const box = $("#chHub"), sh = box.closest(".sheet"); pkBeach(box); sh.classList.add("gm-sheet", "ch-beach", "ch-hubs");
  $("#gmHelp").onclick = () => gmShowRules("chess", sh);
  const keptOk = kept && kept.G && Array.isArray(kept.G.p) && !kept.G.end && chList(kept.G).length;
  const draw = () => {
    const top = $(".ch-hub", box) ? $(".ch-hub", box).scrollTop : 0;
    box.innerHTML = `<div class="gm-lobby ch-hub">
      ${keptOk ? `<button class="btn primary wide pk-wood go" type="button" id="chGoOn">Carry on: ${kept.kind === "bot" ? `you vs ${esc(chBotOf(kept.bot).n)}` : "two players"}, move ${Math.floor(chList(kept.G).length / 2) + 1}</button>` : ""}
      <div class="pk-panel pk-set"><div class="field"><span>You play</span><div class="flags">${[["r", "Either"], ["w", "White"], ["b", "Black"]].map(([k, n]) => `<button class="chip" type="button" data-chc="${k}" aria-pressed="${c.col === k}">${n}</button>`).join("")}</div></div>
        <div class="field"><span>Clock</span><div class="flags">${CH_CLOCKS.map((x, i) => `<button class="chip" type="button" data-cht="${i}" aria-pressed="${c.clk === i}">${x[2]}</button>`).join("")}</div></div></div>
      <div class="pk-panel"><h3>Against a bot</h3><p class="note">On this phone, works with no signal. Easiest first.</p><div class="ch-bots">${CH_BOTS.map(b => { const r = rec[b.id] || {}; return `<button type="button" class="ch-bot" data-chb="${b.id}"><b class="ch-em">${b.e}</b><span><b>${b.n}</b><small>${esc(b.t)}</small><small class="ch-rec">${r.w || r.d || r.l ? `Won ${r.w || 0} · drawn ${r.d || 0} · lost ${r.l || 0}` : "Not played yet"}</small></span>${r.w ? `<i class="ch-star" aria-label="Beaten">★</i>` : ""}</button>`; }).join("")}</div></div>
      <div class="pk-panel"><h3>With a friend</h3>${friends.length ? `<p class="note">Tap someone to invite them. It’s live, wherever they are.</p><div class="flags gm-pick">${friends.map(([u, x]) => `<button class="chip" type="button" data-chf="${esc(u)}">${frAvatar(u, 20)} ${esc(x.n)}</button>`).join("")}</div>`
        : `<p class="note">${live ? "Add a friend first (Friends › Add friend)." : "Live games need Friends set up (Tools › Friends)."}</p>`}</div>
      <div class="pk-panel"><h3>Two of you, one phone</h3><p class="note">Pass it across: the board turns round for whoever’s move it is.</p><button class="btn primary wide pk-wood" type="button" id="chTwo">Start</button></div></div>`;
    $(".ch-hub", box).scrollTop = top;
    const save = () => { lsSet("ch-opt", c); draw(); };
    box.querySelectorAll("[data-chc]").forEach(b => b.onclick = () => { c.col = b.dataset.chc; save(); });
    box.querySelectorAll("[data-cht]").forEach(b => b.onclick = () => { c.clk = +b.dataset.cht; save(); });
    // starting a new game drops the one that was kept: ask first
    const fresh = go => { if (!keptOk) return go(); askConfirm("Start a new game? The one you were playing is thrown away.", "New game").then(y => { if (y) go(); }); };
    const me = (typeof frMyId === "function" && frMyId()) || "me";
    box.querySelectorAll("[data-chb]").forEach(b => b.onclick = () => fresh(() => chOpenLocal("bot", chInit([me, "bot"], c), {bot:b.dataset.chb})));
    $("#chTwo").onclick = () => fresh(() => chOpenLocal("two", chInit(["pw", "pb"], {col:"w", clk:c.clk})));
    const on = $("#chGoOn"); if (on) on.onclick = () => chOpenLocal(kept.kind, kept.G, {bot:kept.bot});
    box.querySelectorAll("[data-chf]").forEach(b => b.onclick = () => { b.disabled = true; chInvite(b.dataset.chf, c).catch(e => { b.disabled = false; frFail(e); }); });
  };
  draw();
}
async function chInvite(u, c){
  const f = frState(), me = await frMe(), pid = "p" + frNow().toString(36) + Math.random().toString(36).slice(2, 6);
  await frDb("PUT", `parties/${pid}`, {g:"chess", h:me.uid, m:{[me.uid]:f.name || "Me", [u]:(f.list[u] || {}).n || "Friend"}, j:{[me.uid]:true}, k:1, o:{col:c.col, clk:c.clk}, at:{".sv":"timestamp"}});
  await frDb("PUT", `invites/${u}/${me.uid}`, {g:"chess", n:f.name || "A friend", t:{".sv":"timestamp"}, p:pid}).catch(() => {});
  gmRemember(pid, "chess", [u]);
  openParty(pid);
}

/* ---------- the game moves on ---------- */
// the record has changed (a move, a draw offer, the end): work out the position and what to do about it
function chSet(G){
  const C = CH; if (!C) return;
  const was = chList(C.G), now = chList(G), first = !C.built; C.G = G;
  if (was.join() !== now.join() || C.pos.ms.length !== now.length){
    C.pos = chReplay(now); C.view = null; C.sel = -1; C.hint = null; C.rev = null; C.ui.pick = null;
    const added = now.length > was.length;
    if (added && now.length > C.sigN) chMoveSnd();
  }
  C.sigN = now.length;
  if (C.kind === "two" && C.turnMe && !G.end){ const f = !!C.pos.side; if (first) C.flip = f; else if (f !== C.flip){ clearTimeout(C.flipT); C.flipT = setTimeout(() => { if (CH === C && !C.G.end && !!C.pos.side !== C.flip){ C.flip = !!C.pos.side; chRender(); } }, 650); } }
  if (!G.end) C.over = false;
  if (C.local) chKeep(C);
  // the move lined up while they were thinking
  if (C.pre && !G.end && chMyTurn()){ const m = chLegal(C.pos).find(x => chFrom(x) === C.pre[0] && chTo(x) === C.pre[1] && (!chPromo(x) || chPromo(x) === 5)); C.pre = null; if (m){ chRender(); setTimeout(() => { if (CH === C && chMyTurn()) chGo(m); }, 220); return; } }
  if (G.end) C.pre = null;
  chRender();
  if (G.end && !C.over){ C.over = true; chEnded(first); }
  if (C.kind === "bot" && !G.end && C.pos.side >> 3 !== chMine()) chBotGo();
  if (!G.end && chMyTurn() && !first && C.kind !== "two" && C.said.n !== now.length && now.length){ C.said.n = now.length; try { if (navigator.vibrate) navigator.vibrate(C.kind === "live" ? [60, 40, 60] : 20); } catch(e){} }
}
// my move (or whoever's it is on this phone)
function chGo(m){
  const C = CH; if (!C || C.G.end) return;
  const t = chNow(), G = chPlay(C.G, chReplay(chList(C.G)), m, t);
  G.at = t; C.sel = -1; C.ui.pick = null; C.view = null;
  if (C.local){ chSet(G); return; }
  // (the database stamps its own time on it; this phone's guess does until it comes back)
  const keep = G.at; G.at = {".sv":"timestamp"};
  C.ctx.set("s", G); if (CH === C && CH.G === G) CH.G = Object.assign({}, G, {at:keep});
}
function chSay(part, v){ const C = CH; if (C.local){ const G = Object.assign({}, C.G); if (v == null) delete G[part]; else G[part] = v; chSet(G); } else C.ctx.set("s/" + part, v); }
const chFinish = (w, why) => chSay("end", {w, why});
function chBotGo(){
  const C = CH, mv = C.G.mv, n = chList(C.G).length; if (C.think === mv) return; C.think = mv;
  const t0 = Date.now(), wait = 500 + Math.random() * 700 + (n < 2 ? 400 : 0);
  chAsk({do:"bot", bot:C.bot, moves:chList(C.G)}).then(r => {
    C.botT = setTimeout(() => {
      if (CH !== C || C.G.end || C.G.mv !== mv || C.think !== mv) return; C.think = null;     // (a move was taken back meanwhile)
      const m = chParse(chReplay(chList(C.G)), r.u) || chLegal(chReplay(chList(C.G)))[0]; if (!m) return;
      const tk = chTaken(m) & 7; chGo(m);
      if (tk === 5 || (tk === 4 && Math.random() < .5)) chFace("😎");
    }, Math.max(0, wait - (Date.now() - t0)));
  });
}
// a bot pulls a face now and then
const chFace = e => { const b = CH && CH.kind === "bot" && chBotOf(CH.bot); if (b) setTimeout(() => { if (CH) mmPop({id:"e", q:e, emo:true}, b.n, "bot"); }, 500); };
function chTick(){
  const C = CH; if (!C) return;
  if (!C.box || !document.contains(C.box)){ chStop(); return; }
  if (!C.G.c || C.G.end) return;
  const l = chLeft(C.G, chNow()), side = C.pos.side >> 3;
  [0, 1].forEach(s => { const e = C.box.querySelector(`[data-chk="${s}"]`); if (e){ const t = chTime(l[s]); if (e.textContent !== t) e.textContent = t; e.parentNode.classList.toggle("low", !C.G.end && l[s] < 2e4 && s === side && C.pos.ms.length > 0); } });
  if (l[side] < 1e4 && C.pos.ms.length && chMine() === side){ const s = Math.ceil(l[side] / 1e3); if (C.said.t !== s){ C.said.t = s; if (s > 0) pkSnd("tick"); } }
  if (l[side] > 0 || !C.pos.ms.length) return;
  // out of time: your own phone says so at once; if theirs has gone quiet, yours does three seconds later
  C.outAt = C.outAt || Date.now();
  if (C.local || chMine() === side || Date.now() - C.outAt > 3000){ C.outAt = 0; chFinish(chLone(C.pos, side ? 0 : 8) ? "" : side ? "w" : "b", "time"); }
}
function chEnded(quiet){
  const C = CH, e = C.G.end, me = chMine(), won = C.kind !== "two" && e.w && (e.w === "w" ? 0 : 1) === me;
  if (C.kind === "live") gmRecord(C.ctx, GAMES.chess, {w:e.w ? [gmArr(C.G.p)[e.w === "w" ? 0 : 1]] : []});
  if (C.kind === "bot" && !quiet){ const r = lsGet("ch-rec", {}) || {}, b = r[C.bot] = Object.assign({w:0, d:0, l:0}, r[C.bot]); b[e.w ? (won ? "w" : "l") : "d"]++; lsSet("ch-rec", r); chFace(e.w ? (won ? "🤡" : "😏") : "🧐"); }
  if (C.local) lsSet("ch-game", null);
  C.ui.end = false;
  C.endT = setTimeout(() => { if (CH !== C || !C.G.end) return; C.ui.end = true; if (!quiet) pkSnd(won || (C.kind === "two" && e.w) ? "win" : "fold"); chRender(); }, quiet ? 50 : 1500);
}
function chAgain(){
  const C = CH, p = gmArr(C.G.p), c = C.G.c, G = Object.assign({p:[p[1], p[0]], mv:""}, c ? {c, r:[c[0], c[0]]} : {});        // colours swap
  if (C.kind === "live"){ const ctx = C.ctx; gmEnd(); gmCache = {}; ctx.patch({k:(ctx.party.k || 1) + 1, s:G}); return; }
  if (C.kind === "two") G.p = p;
  chOpenLocal(C.kind, G, {bot:C.bot});
}

/* ---------- sounds: wood on wood (made on the phone, like poker's) ---------- */
function chSnd(kind){
  if (!pkSndOn()) return; const a = pkAudio(); if (!a || a.state !== "running") return; const t = a.currentTime;
  const tok = (d, g) => { pkTone(a, t + d, 265 + Math.random() * 30, 0.09, "sine", g, 170); pkBurst(a, t + d, 0.018, 1900 + Math.random() * 300, 2, g * 0.9); pkBurst(a, t + d + 0.004, 0.07, 520, 1.6, g * 0.7, "lowpass"); };
  if (kind === "lift") pkBurst(a, t, 0.05, 1500, 1.2, 0.05, "bandpass", 2400);
  else if (kind === "put") tok(0.2, 0.34);
  else if (kind === "take"){ pkClack(a, t + 0.17, 0.26); tok(0.23, 0.4); pkBurst(a, t + 0.3, 0.12, 1000, 1, 0.07, "bandpass", 500); }
  else if (kind === "castle"){ tok(0.2, 0.32); tok(0.36, 0.3); }
  else if (kind === "check"){ pkTone(a, t + 0.3, 660, 0.22, "triangle", 0.12); pkTone(a, t + 0.42, 880, 0.3, "triangle", 0.12); }
  else if (kind === "no") pkTone(a, t, 170, 0.09, "triangle", 0.16, 120);
}
function chMoveSnd(){
  const P = CH.pos, m = P.ms[P.ms.length - 1]; if (!m) return;
  chSnd(chKind(m) === 2 ? "castle" : chTaken(m) ? "take" : "put"); if (chCheck(P)) chSnd("check");
}

/* ---------- drawing ---------- */
const chBg = (t, s, cols) => `background-position:${(t - 1) * 100 / (cols - 1)}% ${s ? 100 : 0}%`;
const chFlatBg = (t, s) => chBg(t, s, 6);
const CH_IC = {undo:'<path d="M9 7 4 12l5 5"/><path d="M4.5 12H15a5 5 0 0 1 0 10h-3" transform="translate(0 -2)"/>', hint:'<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5.9 1.2.9 1.9h5.4c0-.7.3-1.4.9-1.9A6 6 0 0 0 12 3Z"/>',
  back:'<path d="m15 5-7 7 7 7"/>', on:'<path d="m9 5 7 7-7 7"/>', flat:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16M4 12h16"/>', deep:'<path d="M7 6h10l4 12H3Z"/><path d="M12 6v12M5 12h14"/>', turn:'<path d="M4 11a8 8 0 0 1 14-4l2 2M20 13a8 8 0 0 1-14 4l-2-2"/><path d="M20 4v5h-5M4 20v-5h5"/>',
  chat:'<path d="M4 5h16v11H10l-5 4v-4H4Z"/><path d="M8.500 10.500h.01M12 10.500h.01M15.500 10.500h.01"/>', draw:'<path d="M5 9h14M5 15h14"/>', look:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', again:'<path d="M4 12a8 8 0 1 0 2.500-5.800"/><path d="M4 3v5h5"/>'};
const chIcon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${CH_IC[k]}</svg>`;
// the position on show: the game's, or an earlier one while you look back
const chShown = () => CH.view == null ? CH.pos : (CH.vp && CH.vp.n === CH.view && CH.vp.l === CH.G.mv ? CH.vp.P : (CH.vp = {n:CH.view, l:CH.G.mv, P:chReplay(chList(CH.G).slice(0, CH.view))}).P);
// the pieces that were taken, dearest first, and how far ahead each side is
function chLost(P){
  const start = [0, 8, 2, 2, 2, 1, 1], n = chCount(P), out = [[], []], w = [0, 1, 3, 3, 5, 9, 0]; let lead = 0;
  for (let s = 0; s < 2; s++) for (const t of [5, 4, 3, 2, 1]){ const left = n[t + s * 8] || 0; lead += (s ? -1 : 1) * left * w[t]; for (let i = left; i < start[t]; i++) out[s].push(t); }
  return {lost:out, lead};                                             // (a promoted pawn counts as a pawn gone, and its queen counts for you)
}
function chBuild(){
  const C = CH, sh = C.box.closest(".sheet");
  C.box.innerHTML = `<div class="ch" id="chT"><div id="chBar"></div>
    <div class="ch-pl" id="chP1"></div><div class="ch-bd" id="chB"><i class="ch-pic"></i><div class="ch-co" id="chCo" aria-hidden="true"></div><svg class="ch-hl" id="chHl" aria-hidden="true"></svg><div class="ch-men" id="chMen" aria-hidden="true"></div><svg class="ch-hl ch-top" id="chTop" aria-hidden="true"></svg><div class="ch-grid" id="chGrid" role="grid" aria-label="Chess board"></div><div id="chOn"></div></div>
    <div class="ch-pl" id="chP2"></div><div class="ch-msg" id="chMsg" aria-live="polite"></div><div class="ch-dock" id="chDock"></div>
    <div class="ch-props" id="chProps"><button class="pk-changs" type="button" id="chChang" aria-label="Have a Chang"></button><div class="pk-ash"><b></b><b></b><b></b><button class="pk-cig" type="button" id="chCig" aria-label="Have a cigarette"></button><button class="pk-spl" type="button" id="chSpl" aria-label="Have a smoke of the spliff"></button></div></div></div>`;
  C.men = []; C.built = true; C.u = 0;
  const on = (id, f) => { const e = $("#" + id, C.box); if (e) e.onclick = f; };
  on("chChang", () => pkFx("chang")); on("chCig", () => pkFx("cig")); on("chSpl", () => pkFx("spliff"));
  chBindBoard($("#chB", C.box));
  sh.addEventListener("pointerdown", pkAudioWake, {passive:true});
  if (typeof ResizeObserver !== "undefined"){ if (C.ro) C.ro.disconnect(); C.ro = new ResizeObserver(() => { if (CH === C && C.built){ const u = C.u, h = C.H; chFit(); if (C.u !== u || C.H !== h){ C.jump = true; chRender(); } } }); C.ro.observe($("#chT", C.box)); }
}
// where each part sits: the players right above and below the board, what's left over shared out (with the beers and the ashtray
// at the bottom where there's room for them)
function chFit(){
  const C = CH, el = $("#chT", C.box), w = el.clientWidth || 393, u = w / 756, H = (el.clientHeight || 852) / u, v = CH_VIEWS[C.flat ? "flat" : "deep"], bh = v.bot - v.top;
  C.u = u; C.H = H; C.v = v;
  const fixed = 276 + 108 + (C.flat ? 12 : 26) + bh + 10 + 108 + 54 + 118 + 12, spare = Math.max(0, H - fixed), props = spare > 176, gap = Math.min(props ? (spare - 176) / 4 : spare / 4, 34);
  const y1 = 276 + gap * .6, yb = y1 + 108 + (C.flat ? 12 : 26) + gap * .5, y2 = yb + bh + 10 + gap * .4, ym = y2 + 108 + gap * .4, yd = ym + 54 + gap * .3;
  const put = (id, y) => { $("#" + id, C.box).style.top = (y * u).toFixed(2) + "px"; };
  put("chP1", y1); put("chB", yb - v.top); put("chP2", y2); put("chMsg", ym); put("chDock", yd);
  $("#chB", C.box).style.height = (v.h * u).toFixed(2) + "px"; $("#chB", C.box).classList.toggle("flat", C.flat);
  $("#chProps", C.box).hidden = !props;
}
function chRender(){
  const C = CH; if (!C || !C.box) return;
  if (!C.built || !$("#chT", C.box)) chBuild();
  chFit();
  const P = chShown(), G = C.G, live = C.view == null, bot = C.flip ? 1 : 0, L = chLost(P), left = chLeft(G, chNow());
  const plate = side => {
    const w = chWho(side), turn = !G.end && live && P.side >> 3 === side, lead = side ? -L.lead : L.lead, won = G.end && G.end.w === (side ? "b" : "w");
    const lost = L.lost[side ? 0 : 1], pic = typeof w.face === "string" && w.face.includes("<img") ? " ph" : "";
    return `<div class="pk-av ch-av${pic}" data-k="av" data-cu="${esc(w.u)}">${w.face}</div>${turn ? `<i class="ch-glow" data-k="gl"></i>` : ""}<b class="ch-nm" data-k="nm"><i class="ch-col ${side ? "b" : "w"}"></i>${w.n}${won ? " 👑" : ""}</b>
      <div class="ch-lost" data-k="lo" aria-label="Taken: ${lost.length}">${lost.map((t, i) => `<i data-k="l${i}" class="${i && lost[i - 1] !== t ? "gap" : ""}" style="${chFlatBg(t, side ? 0 : 8)}"></i>`).join("")}${lead > 0 ? `<em data-k="ld">+${lead}</em>` : ""}</div>
      <div class="ch-ck ${turn ? "on" : ""}" data-k="ck">${left ? `<b data-chk="${side}">${chTime(left[side])}</b>` : turn && C.kind !== "two" && side !== chMine() ? `<b class="ch-dots" data-k="d"><i></i><i></i><i></i></b>` : `<b class="sm" data-k="s">${turn ? "To move" : side ? "Black" : "White"}</b>`}</div>`;
  };
  pkPatch($("#chP1", C.box), plate(bot ^ 1)); pkPatch($("#chP2", C.box), plate(bot));
  pkPatch($("#chBar", C.box), chBarHTML()); pkPatch($("#chMsg", C.box), chMsgHTML(P)); pkPatch($("#chDock", C.box), chDockHTML()); pkPatch($("#chOn", C.box), chOnHTML(P));
  chMarks(P); chMen(P); chGridHTML(P); chBindAll();
  if (typeof pkCamPlace === "function" && C.kind === "live") pkCamPlace();
  C.jump = false;
}
function chBarHTML(){
  const C = CH, n = C.view == null ? C.pos.ms.length : C.view, cam = C.kind === "live" && typeof pkCamBarHTML === "function" ? pkCamBarHTML() : "";
  return `<div class="pk-bar" data-k="bar"><div class="pk-blinds">${C.G.c ? chClockTxt(C.G.c) : C.kind === "bot" ? esc(chBotOf(C.bot).t) : "No clock"}</div><div class="pk-hand">Move ${Math.floor(n / 2) + 1}</div>
    <div class="pk-camslot">${cam || `<button class="pk-mb" type="button" id="chSndB" aria-label="${pkSndOn() ? "Sounds off" : "Sounds on"}" aria-pressed="${pkSndOn()}">${pkSndOn() ? "🔊" : "🔇"}</button>`}</div>
    <button class="pk-mb pk-more" type="button" id="chMenu" aria-label="More" aria-expanded="${!!C.ui.menu}">•••</button>
    ${C.ui.menu ? `<div class="pk-menu" role="menu"><button type="button" role="menuitem" data-chm="moves">The moves so far</button><button type="button" role="menuitem" data-chm="view">${C.flat ? "Board you look across" : "Flat board, seen from above"}</button><button type="button" role="menuitem" data-chm="flip">Turn the board round</button>
      <button type="button" role="menuitem" data-chm="snd">${pkSndOn() ? "🔇 Sounds off" : "🔊 Sounds on"}</button>${cam && typeof pkcOn === "function" && pkcOn() ? `<button type="button" role="menuitem" data-chm="camoff">Turn your camera off</button>` : ""}
      ${C.G.end ? "" : `<button type="button" role="menuitem" data-chm="quit">${C.kind === "two" ? `${C.pos.side ? "Black" : "White"} resigns` : "Resign"}</button>${C.kind === "two" ? `<button type="button" role="menuitem" data-chm="agree">Call it a draw</button>` : ""}`}</div>` : ""}</div>`;
}
const chOther = () => { const C = CH; return C.kind === "two" ? (C.pos.side ? "Black" : "White") : chWho(chMine() ^ 1).n; };
function chLastTxt(P){ const m = P.ms[P.ms.length - 1]; if (!m) return ""; const Q = chReplay(P.ms.slice(0, -1).map(chUci)); return chSan(Q, m); }
function chMsgHTML(P){
  const C = CH, G = C.G, n = P.ms.length;
  if (C.view != null){ const r = C.rev && C.rev.list[C.view - 1], san = chLastTxt(P); return `<div class="ch-say" data-k="v"><b>${n ? `${Math.ceil(n / 2)}${n % 2 ? "." : "…"} ${esc(san)}` : "The start"}</b>${r ? `<span class="ch-mk ${r.mark}">${CH_MARKS[r.mark][0]}</span>${r.mark !== "best" && r.bestSan ? `<span>best was ${esc(r.bestSan)}</span>` : ""}` : `<span>looking back · ${n} of ${chList(G).length}</span>`}</div>`; }
  if (G.end) return `<div class="ch-say" data-k="e"><b>${CH_WHY[G.end.why] || "Finished"}</b><span>${chEndTxt()}</span></div>`;
  const last = n ? chLastTxt(P) : "", chk = chCheck(P);
  if (C.kind === "two") return `<div class="ch-say" data-k="t"><b class="ch-you">${chk ? "Check! " : ""}${P.side ? "Black" : "White"} to move</b>${last ? `<span>${P.side ? "White" : "Black"} played ${esc(last)}</span>` : ""}</div>`;
  if (chMyTurn()) return `<div class="ch-say" data-k="m"><b class="ch-you on">${chk ? "Check! Your move" : "Your move"}</b>${last ? `<span>${chOther()} played ${esc(last)}</span>` : `<span>You’re ${chMine() ? "black" : "white"}</span>`}</div>`;
  return `<div class="ch-say" data-k="o"><b>${chOther()} is thinking…</b>${C.pre ? `<span>next: ${chName(C.pre[0])} to ${chName(C.pre[1])}</span>` : last ? `<span>you played ${esc(last)}</span>` : ""}</div>`;
}
function chEndTxt(){
  const C = CH, e = C.G.end; if (!e.w) return "It’s a draw";
  const s = e.w === "w" ? 0 : 1; return C.kind === "two" ? `${s ? "Black" : "White"} wins` : s === chMine() ? "You win!" : `${chWho(s).n} wins`;
}
function chDockHTML(){
  const C = CH, G = C.G, n = chList(G).length, at = C.view == null ? n : C.view, b = (id, ic, t, dis, pr) => `<button type="button" id="${id}" data-k="${id}"${dis ? " disabled" : ""}${pr == null ? "" : ` aria-pressed="${pr}"`}>${chIcon(ic)}<span>${t}</span></button>`;
  const me = chMine(), can = n > (C.kind === "two" ? 0 : me === 1 ? 1 : 0);
  const two = G.end ? [b("chLook", "look", C.rev && !C.rev.done ? `${Math.round(C.rev.list.length / Math.max(1, n) * 100)}%` : "Look back", n < 2), b("chAgain", "again", "Play again")]
    : C.kind === "live" ? [b("chTb", "undo", "Ask back", !can || !!G.tb), b("chDr", "draw", "Draw?", n < 2 || !!G.dr)]
    : [b("chUndo", "undo", "Take back", !can), C.kind === "bot" ? b("chHint", "hint", C.hint === 1 ? "Thinking" : "Hint", !chMyTurn() || C.hint === 1) : b("chTurn", "turn", "Auto-turn", false, C.turnMe)];
  return two.join("") + b("chPrev", "back", "Back", at < 1) + b("chNext", "on", "On", C.view == null) + (C.kind === "live" ? b("chChat", "chat", "Chat") : b("chView", C.flat ? "deep" : "flat", C.flat ? "Across" : "Flat"));
}
// what's over the board: the promotion choice, a question from the other player, the result
function chOnHTML(P){
  const C = CH, G = C.G, me = C.me;
  if (C.ui.pick){ const s = C.pos.side; return `<div class="ch-pick" data-k="pick" role="dialog" aria-label="What should the pawn become?"><b>Your pawn made it! Swap it for a…</b><div>${[[5, "Queen"], [2, "Knight"], [4, "Rook"], [3, "Bishop"]].map(([t, n]) => `<button type="button" data-chq="${t}" aria-label="${n}"><i class="ch-f" style="${chFlatBg(t, s)}"></i></button>`).join("")}</div></div>`; }
  if (G.end){
    if (!C.ui.end || C.view != null) return "";
    const e = G.end, me2 = chMine(), good = e.w && (C.kind === "two" || (e.w === "w" ? 0 : 1) === me2), s = e.w === "b" ? 8 : 0;
    return `<div class="ch-end ${good ? "good" : ""}" data-k="end" role="dialog" aria-label="The result"><button type="button" class="ch-x" id="chEndX" aria-label="See the board">✕</button><div class="ch-kings">${e.w ? `<i class="ch-f" style="${chFlatBg(6, s)}"></i>` : `<i class="ch-f" style="${chFlatBg(6, 0)}"></i><i class="ch-f" style="${chFlatBg(6, 8)}"></i>`}</div>
      <b>${chEndTxt()}</b><span>${CH_WHY[e.why] || ""} · ${(n => `${n} move${n === 1 ? "" : "s"}`)(Math.ceil(chList(G).length / 2))}</span><div class="ch-endb">${chList(G).length > 1 ? `<button type="button" class="ch-btn" id="chLook2">Look back</button>` : ""}<button type="button" class="ch-btn go" id="chAgain2">Play again</button></div></div>`;
  }
  if (C.kind === "live" && ((G.dr && G.dr !== me) || (G.tb && G.tb !== me))){ const d = G.dr && G.dr !== me; return `<div class="ch-pick chask" data-k="ask" role="alertdialog"><b>${chOther()} ${d ? "offers a draw" : "wants to take their move back"}</b><div><button type="button" class="ch-btn" data-cha="no">No</button><button type="button" class="ch-btn go" data-cha="${d ? "dr" : "tb"}">${d ? "Draw" : "Let them"}</button></div></div>`; }
  return "";
}
// under and over the pieces: the last move, the square you picked, where it can go, check, and arrows for hints
function chMarks(P){
  const C = CH, v = C.v, hl = $("#chHl", C.box), top = $("#chTop", C.box), xy = q => chXY(q, C.flip), q = (s, c, i) => `<polygon class="${c}" points="${chQuad(v, ...xy(s), i)}"/>`; let a = "", b = "";
  const last = P.ms[P.ms.length - 1]; if (last) a += q(chFrom(last), "la") + q(chTo(last), "la");
  if (C.pre) a += q(C.pre[0], "pr") + q(C.pre[1], "pr");
  if (chCheck(P)){ const [x, y] = xy(P.k[P.side >> 3]), p = chAt(v, x + .5, y + .5); a += `<ellipse class="ck" cx="${p.X}" cy="${p.Y}" rx="${p.s * .56}" ry="${p.s * (C.flat ? .56 : .5)}"/>`; }
  if (C.sel >= 0 && C.view == null){
    a += q(C.sel, "se");
    if (chMyTurn()) for (const m of new Map(chLegal(C.pos).filter(m => chFrom(m) === C.sel).map(m => [chTo(m), m])).values()){
      const [x, y] = xy(chTo(m)), p = chAt(v, x + .5, y + .5), k = C.flat ? 1 : .88;
      if (chTaken(m)) a += `<ellipse class="tk" cx="${p.X.toFixed(1)}" cy="${p.Y.toFixed(1)}" rx="${(p.s * .43).toFixed(1)}" ry="${(p.s * .43 * k).toFixed(1)}"/>`; else a += `<ellipse class="to" cx="${p.X.toFixed(1)}" cy="${p.Y.toFixed(1)}" rx="${(p.s * .155).toFixed(1)}" ry="${(p.s * .155 * k).toFixed(1)}"/>`;
    }
  }
  if (C.over2 >= 0) a += q(C.over2, "ov", .02);
  const arrow = (u, c) => { const A = xy(chSq(u.slice(0, 2))), B = xy(chSq(u.slice(2, 4))), p = chAt(v, A[0] + .5, A[1] + .5), e = chAt(v, B[0] + .5, B[1] + .5), d = Math.hypot(e.X - p.X, e.Y - p.Y) || 1, ux = (e.X - p.X) / d, uy = (e.Y - p.Y) / d, w = 9, hd = 30, ex = e.X - ux * 6, ey = e.Y - uy * 6, sx = p.X + ux * 22, sy = p.Y + uy * 22, hx = ex - ux * hd, hy = ey - uy * hd;
    return `<polygon class="ar ${c}" points="${[[sx - uy * w, sy + ux * w], [hx - uy * w, hy + ux * w], [hx - uy * 24, hy + ux * 24], [ex, ey], [hx + uy * 24, hy - ux * 24], [hx + uy * w, hy - ux * w], [sx + uy * w, sy - ux * w]].map(z => z.map(n => n.toFixed(1)).join()).join(" ")}"/>`; };
  if (C.hint && C.hint.u && C.view == null) b += arrow(C.hint.u, "");
  const r = C.view != null && C.rev && C.rev.list[C.view - 1];
  if (r){ if (r.best && r.mark !== "best") b += arrow(r.best, "best"); const [x, y] = xy(chTo(last)), p = chAt(v, x + .86, y + .1); b += `<g class="bd ${r.mark}"><circle cx="${p.X}" cy="${p.Y}" r="17"/><text x="${p.X}" y="${p.Y + 7}">${CH_MARKS[r.mark][1]}</text></g>`; }
  const box = `0 0 756 ${v.h}`;
  for (const [el, h] of [[hl, a], [top, b]]){ if (el.getAttribute("viewBox") !== box) el.setAttribute("viewBox", box); if (el.dataset.h !== h){ el.dataset.h = h; el.innerHTML = h; } }
  // the letters and numbers on the frame
  const co = $("#chCo", C.box), k = `${C.flip}${C.flat}`; if (co.dataset.k !== k){ co.dataset.k = k; co.innerHTML = [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const f = chAt(v, i + .5, 8.27), r2 = chAt(v, -.27, i + .5); return `<i style="left:${f.X / 7.56}%;top:${f.Y / v.h * 100}%">${"abcdefgh"[C.flip ? 7 - i : i]}</i><i style="left:${r2.X / 7.56}%;top:${r2.Y / v.h * 100}%">${C.flip ? i + 1 : 8 - i}</i>`; }).join(""); }
}
// the pieces: each keeps its own element, so moves slide, whichever way the game goes (a move, taking back, looking back)
function chMen(P){
  const C = CH, box = $("#chMen", C.box), want = []; for (let q = 0; q < 120; q++) if (!(q & 0x88) && P.b[q]) want.push([q, P.b[q]]);
  const free = C.men.slice(), place = new Map();
  for (const w of want){ const i = free.findIndex(m => m.q === w[0] && m.p === w[1]); if (i >= 0) place.set(w, free.splice(i, 1)[0]); }
  const lm = P.ms[P.ms.length - 1], prev = C.lastM;                     // the piece that just moved goes to where it went, even if it's changed (a new queen)
  for (const w of want) if (!place.has(w)){
    let i = lm && chTo(lm) === w[0] ? free.findIndex(m => m.q === chFrom(lm) && (m.p & 8) === (w[1] & 8)) : -1;
    if (i < 0 && prev && chFrom(prev) === w[0]) i = free.findIndex(m => m.q === chTo(prev) && (m.p & 8) === (w[1] & 8));
    if (i < 0){ const near = free.map((m, j) => [m.p === w[1] ? Math.abs((m.q >> 4) - (w[0] >> 4)) + Math.abs((m.q & 7) - (w[0] & 7)) : 99, j]).sort((a, b) => a[0] - b[0])[0]; if (near && near[0] < 99) i = near[1]; }
    if (i >= 0) place.set(w, free.splice(i, 1)[0]);
  }
  C.lastM = lm;
  for (const m of free){ m.e.classList.add("gone"); m.sh.classList.add("gone"); const {e, sh} = m; setTimeout(() => { e.remove(); sh.remove(); }, C.jump ? 0 : 420); }
  C.men = want.map(w => {
    const [q, p] = w; let m = place.get(w), fresh = false;
    if (!m){ fresh = true; m = {q, p, e:document.createElement("i"), sh:document.createElement("i")}; m.sh.className = "ch-sh"; m.e.className = "ch-p"; m.e.innerHTML = "<b></b>"; box.appendChild(m.sh); box.appendChild(m.e); }
    const moved = !fresh && m.q !== q; m.q = q;
    const change = m.p !== p || fresh || m.flat !== C.flat; m.p = p;
    if (change){ const go = () => { m.e.firstChild.style.cssText = chBg(p & 7, p & 8, 6); m.sh.style.backgroundPosition = `${((p & 7) - 1) * 20}% 0`; }; if (moved && m.flat === C.flat) setTimeout(go, 300); else go(); m.flat = C.flat; }
    chPut2(m, null, moved && !C.jump && !C.dropped);
    const down = C.G.end && C.view == null && C.G.end.w && (p & 7) === 6 && (p & 8 ? "b" : "w") !== C.G.end.w; m.e.classList.toggle("down", !!down); m.sh.classList.toggle("down", !!down);
    return m;
  });
  C.dropped = false;
}
// put a piece on its square (or, while it's dragged, at a point on the picture)
function chPut2(m, at, hop){
  const C = CH, v = C.v, u = C.u, [x, y] = chXY(m.q, C.flip), p = at || chAt(v, x + .5, y + .5), s = p.s * u / 100, sh = C.flat ? 1.06 : 1;
  const set = (e, w, h, ox, oy, k) => { e.style.transform = `translate(${(p.X * u - w * ox * k).toFixed(2)}px,${(p.Y * u - h * oy * k).toFixed(2)}px) scale(${k.toFixed(4)})`; };
  if (C.flat){ set(m.e, 100, 100, .5, .5, s * sh); set(m.sh, 240, 180, .36, .62, s * .8); } else { set(m.e, 180, 240, .5, .75, s); set(m.sh, 240, 180, .36, .62, s); }
  const quick = C.jump || at; m.e.classList.toggle("jump", !!quick); m.sh.classList.toggle("jump", !!quick);
  m.e.style.zIndex = at ? 500 : hop ? 300 : 10 + y * 10 + x;
  if (hop && !chCalm()){ m.e.classList.remove("hop"); void m.e.offsetWidth; m.e.classList.add("hop"); setTimeout(() => { m.e.classList.remove("hop"); if (CH === C && C.men.includes(m)) m.e.style.zIndex = 10 + chXY(m.q, C.flip)[1] * 10 + chXY(m.q, C.flip)[0]; }, 400); }
}
// a button on every square for VoiceOver and keyboards (fingers go through chBindBoard)
function chGridHTML(P){
  const C = CH, g = $("#chGrid", C.box), v = C.v, nm = ["", "pawn", "knight", "bishop", "rook", "queen", "king"], k = `${C.flip}${C.flat}`;
  if (g.dataset.k !== k){ g.dataset.k = k; g.innerHTML = Array.from({length:64}, (_, i) => { const x = i % 8, y = i >> 3, a = chAt(v, x, y + .5), b = chAt(v, x, y), c = chAt(v, x, y + 1); return `<button type="button" tabindex="-1" data-sq="${chName(chSqOf(x, y, C.flip))}" style="left:${a.X / 7.56}%;top:${b.Y / v.h * 100}%;width:${a.s / 7.56}%;height:${(c.Y - b.Y) / v.h * 100}%"></button>`; }).join(""); }
  g.querySelectorAll("[data-sq]").forEach(b => { const p = P.b[chSq(b.dataset.sq)], t = `${b.dataset.sq}${p ? `, ${p & 8 ? "black" : "white"} ${nm[p & 7]}` : ""}`; if (b.getAttribute("aria-label") !== t) b.setAttribute("aria-label", t); });
}

/* ---------- fingers ---------- */
// what a tap on the picture means: pieces stand up, so the one you see under your finger may be on the square in front
function chHitSq(X, Y, ok){
  const C = CH, f = chFind(C.v, X, Y), q = chSqOf(f.x, f.y, C.flip); if (q >= 0 && ok(q)) return q;
  if (!C.flat){ const d = chSqOf(f.x, f.y + 1, C.flip), t = d >= 0 ? C.pos.b[d] & 7 : 0; if (t && ok(d) && (f.y < 0 || f.y - Math.floor(f.y) > [0, .75, .45, .4, .55, .3, .15][t])) return d; }
  return q;
}
const chOwn = q => { const C = CH, p = q >= 0 ? C.pos.b[q] : 0; return !!p && p >> 3 === chMine(); };
const chCanTouch = () => { const C = CH; return !!C && !C.G.end && !C.ui.pick && (chMine() >= 0); };
function chTry(a, z){                                                  // from a to z, if it's allowed
  const C = CH, ms = chLegal(C.pos).filter(m => chFrom(m) === a && chTo(m) === z); if (!ms.length) return false;
  if (ms.length > 1){ C.ui.pick = [a, z]; chRender(); return true; }
  chGo(ms[0]); return true;
}
function chBindBoard(bd){
  let d = null;
  const pt = e => { const r = bd.getBoundingClientRect(), k = 756 / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
  bd.addEventListener("pointerdown", e => {
    const C = CH; if (!C || e.target.closest(".ch-pick,.ch-end") || e.button) return;
    pkAudioWake();
    if (C.ui.menu){ C.ui.menu = false; chRender(); return; }
    if (C.view != null){ if (!C.G.end){ C.view = null; chRender(); } return; }
    if (!chCanTouch()) return;
    const [X, Y] = pt(e), mine = chMyTurn();
    if (C.sel >= 0){                                                    // a piece is picked: is this where it goes
      const to = mine ? new Set(chLegal(C.pos).filter(m => chFrom(m) === C.sel).map(chTo)) : null, q = chHitSq(X, Y, z => mine ? to.has(z) : z !== C.sel && !chOwn(z));
      if (mine && to.has(q)){ chTry(C.sel, q); e.preventDefault(); return; }
      if (!mine && q >= 0 && q !== C.sel && !chOwn(chHitSq(X, Y, chOwn))){ C.pre = [C.sel, q]; C.sel = -1; chSnd("lift"); chRender(); return; }
    }
    const q = chHitSq(X, Y, chOwn);
    if (q < 0 || !chOwn(q)){ if (C.sel >= 0 || C.pre){ C.sel = -1; C.pre = null; chRender(); } return; }
    d = {q, was:C.sel === q, x:e.clientX, y:e.clientY, m:C.men.find(m => m.q === q), on:false, id:e.pointerId};
    try { bd.setPointerCapture(e.pointerId); } catch(x){}
    C.sel = q; C.pre = null; C.hint = C.hint === 1 ? 1 : null; chSnd("lift"); chRender(); e.preventDefault();
  });
  bd.addEventListener("pointermove", e => {
    const C = CH; if (!d || e.pointerId !== d.id || !C) return;
    if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return;
    d.on = true; if (!d.m || !C.men.includes(d.m)) return;
    const [X, Y] = pt(e), f = chFind(C.v, X, Y), q = chSqOf(f.x, f.y, C.flip), s = chAt(C.v, 4, Math.max(0, Math.min(8, f.y))).s;
    d.m.e.classList.add("held"); d.m.sh.classList.add("held"); chPut2(d.m, {X, Y:Y + (C.flat ? 0 : s * .1), s});
    const ov = q >= 0 && q !== d.q ? q : -1; if (C.over2 !== ov){ C.over2 = ov; chMarks(C.pos); }
  });
  const up = e => {
    const C = CH, D = d; if (!D || e.pointerId !== D.id) return; d = null; if (!C) return;
    C.over2 = -1; if (D.m){ D.m.e.classList.remove("held"); D.m.sh.classList.remove("held"); }
    if (!D.on){ if (D.was) C.sel = -1; chRender(); return; }
    const [X, Y] = pt(e), f = chFind(C.v, X, Y), q = e.type === "pointercancel" ? -1 : chSqOf(f.x, f.y, C.flip);
    if (q >= 0 && q !== D.q && C.sel === D.q){
      if (chMyTurn()){ C.dropped = true; if (chTry(D.q, q)) return; C.dropped = false; chSnd("no"); }
      else if (!chOwn(q)){ C.pre = [D.q, q]; C.sel = -1; }
    }
    if (D.m && C.men.includes(D.m)) chPut2(D.m, null, false);
    chRender();
  };
  bd.addEventListener("pointerup", up); bd.addEventListener("pointercancel", up);
  // (a tap that didn't come from a finger: VoiceOver or a keyboard)
  bd.addEventListener("click", e => { const b = e.target.closest("[data-sq]"), C = CH; if (!b || !C || e.detail || !chCanTouch() || !chMyTurn()) return; const q = chSq(b.dataset.sq); if (C.sel >= 0 && chTry(C.sel, q)) return; C.sel = chOwn(q) ? q : -1; chRender(); });
}
function chBindAll(){
  const C = CH, box = C.box, on = (id, f) => { const e = $("#" + id, box); if (e) e.onclick = x => { x.stopPropagation(); f(); }; };
  box.querySelectorAll("#chDock button").forEach(b => b.onpointerdown = pkPress);
  on("chMenu", () => { C.ui.menu = !C.ui.menu; chRender(); }); on("chSndB", chSndToggle);
  on("chUndo", () => { const s = C.kind === "two" ? C.pos.side >> 3 ^ 1 : chMine(), G = chBack(C.G, s); if (G){ if (G.c) G.at = Date.now(); C.think = null; C.sigN = 99999; chSet(G); } });
  on("chHint", () => { const l = chList(C.G); C.hint = 1; chRender(); chAsk({do:"best", moves:l, ms:900}).then(r => { if (CH === C && C.G.mv === l.join(" ")){ C.hint = {u:r.u}; chSnd("lift"); chRender(); } }); });
  on("chTurn", () => { C.turnMe = !C.turnMe; lsSet("ch-turn", C.turnMe); if (C.turnMe) C.flip = !!C.pos.side; chRender(); });
  on("chPrev", () => chStep(-1)); on("chNext", () => chStep(1));
  on("chView", chFlat); on("chChat", () => pkChatOpen());
  on("chTb", () => { chSay("tb", C.me); toast("Asked them to let you take it back"); });
  on("chDr", () => { chSay("dr", C.me); toast("Draw offered"); });
  on("chLook", chReview); on("chLook2", chReview); on("chAgain", chAgain); on("chAgain2", chAgain);
  on("chEndX", () => { C.ui.end = false; chRender(); });
  box.querySelectorAll("[data-chq]").forEach(b => b.onclick = e => { e.stopPropagation(); const [a, z] = C.ui.pick || [], m = chLegal(C.pos).find(x => chFrom(x) === a && chTo(x) === z && chPromo(x) === +b.dataset.chq); C.ui.pick = null; if (m) chGo(m); });
  box.querySelectorAll("[data-cha]").forEach(b => b.onclick = e => {
    e.stopPropagation(); const k = b.dataset.cha, G = C.G;
    if (k === "dr"){ chFinish("", "agree"); return; }
    if (k === "no"){ chSay(G.dr && G.dr !== C.me ? "dr" : "tb", null); return; }
    const o = chBack(G, gmArr(G.p).indexOf(G.tb)); if (!o) return chSay("tb", null);
    if (o.c) o.at = {".sv":"timestamp"}; C.ctx.set("s", o);
  });
  box.querySelectorAll("[data-chm]").forEach(b => b.onclick = e => {
    e.stopPropagation(); C.ui.menu = false; const k = b.dataset.chm;
    if (k === "moves") chMovesSheet(); else if (k === "view") return chFlat(); else if (k === "flip"){ C.flip = !C.flip; } else if (k === "snd") return chSndToggle(); else if (k === "camoff") pkCamStop(true);
    else if (k === "agree") askConfirm("Call it a draw?", "Draw").then(y => { if (y && CH === C) chFinish("", "agree"); });
    else if (k === "quit") askConfirm(C.kind === "two" ? `${C.pos.side ? "Black" : "White"} gives up?` : "Resign this game?", "Resign").then(y => { if (y && CH === C && !C.G.end) chFinish(chMine() ? "w" : "b", "quit"); });
    chRender();
  });
}
function chSndToggle(){ lsSet("pk-snd", !pkSndOn()); pkAudioWake(); pkAmbience(); chRender(); if (pkSndOn()) chSnd("put"); }
function chFlat(){ const C = CH; C.flat = !C.flat; lsSet("ch-flat", C.flat); C.jump = true; chRender(); }
// back and on through the moves
function chStep(d, to){
  const C = CH, n = chList(C.G).length, at = to != null ? to : (C.view == null ? n : C.view) + d; if (at < 0) return;
  C.sel = -1; C.hint = null; C.ui.end = false; C.view = at >= n && !(C.rev && at === n) ? null : Math.min(n, at); chSnd("put"); chRender(); if (C.rev) chRevPaint();
}
/* ---------- the moves so far, and copying the game ---------- */
function chMovesSheet(){
  const C = CH, P = chNew(), rows = []; chList(C.G).forEach((u, i) => { const m = chParse(P, u), s = chSan(P, m); if (i % 2) rows[rows.length - 1].push(s); else rows.push([s]); chMake(P, m); });
  pkOverlay(`<h3>The moves so far</h3>${rows.length ? `<ol class="ch-moves">${rows.map(r => `<li><b>${esc(r[0])}</b><b>${esc(r[1] || "")}</b></li>`).join("")}</ol><button class="btn wide" type="button" id="chCopy">Copy the game</button><p class="note">Paste it into any chess site or app to go through it there.</p>` : `<p class="note">None yet.</p>`}`);
  const b = $("#chCopy"); if (b) b.onclick = () => { const t = chPgn(C.G, [0, 1].map(s => chWho(s).n)); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Copied")).catch(() => toast("Couldn’t copy on this phone")); };
}
/* ---------- Look back: every move marked, how the game swung, and what was better ---------- */
const CH_MARKS = {best:["Best move", "★"], good:["Good", "✓"], ok:["Fine", "·"], slip:["Slip", "?!"], mistake:["Mistake", "?"], blunder:["Blunder", "??"]};
async function chReview(){
  const C = CH; if (!C.G.end) return; C.ui.end = false;
  if (C.rev){ chRevPaint(true); chStep(0, C.view == null ? 1 : C.view); return; }
  const l = chList(C.G), R = C.rev = {list:[], ev:[], done:false}; chRender();
  // each position gets a moment's thought; white's chance of winning before and after says how good the move was
  const ms = Math.max(90, Math.min(220, 14e3 / l.length)), P = chNew(); let was = await chAsk({do:"best", moves:[], ms});
  const pct = (r, side) => side ? 100 - chWinPct(r.s) : chWinPct(r.s);
  R.ev.push(pct(was, 0));
  for (let i = 0; i < l.length; i++){
    const side = i % 2, m = chParse(P, l[i]), bm = was.u && chParse(P, was.u), bestSan = bm ? chSan(P, bm) : ""; chMake(P, m); const o = chOver(P);
    const now = o ? {u:"", s:0} : await chAsk({do:"best", moves:l.slice(0, i + 1), ms}); if (CH !== C || C.rev !== R) return;
    const w = o ? (o.w === "w" ? 100 : o.w === "b" ? 0 : 50) : pct(now, side ^ 1), loss = Math.max(0, side ? w - R.ev[i] : R.ev[i] - w), same = l[i] === was.u;
    R.list.push({mark:chMark(loss, same || (o && o.w)), loss:same ? 0 : loss, best:was.u, bestSan, side}); R.ev.push(w); was = now;
    if (i % 3 === 0) chRender();
  }
  R.done = true; C.view = 1; chRender(); chRevPaint(true);
}
function chRevPaint(){
  const C = CH, R = C && C.rev; if (!R || !R.done) return; const t = $("#chT", C.box); let el = $("#chRev", C.box);
  if (!el){ t.insertAdjacentHTML("beforeend", `<div class="ch-rev" id="chRev"></div>`); el = $("#chRev", C.box); }
  const n = R.ev.length - 1, X = i => 8 + i / n * 684, Y = p => 96 - p * .88, acc = s => { const a = R.list.filter(r => r.side === s).map(r => chAcc(r.loss)); return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0; }, cnt = (s, k) => R.list.filter(r => r.side === s && r.mark === k).length;
  const row = s => `<div><i class="ch-col ${s ? "b" : "w"}"></i><b>${chWho(s).n}</b><em>${acc(s)}%</em><span>${["best", "slip", "mistake", "blunder"].map(k => `<u class="ch-mk ${k}">${CH_MARKS[k][1]} ${cnt(s, k)}</u>`).join("")}</span></div>`;
  el.innerHTML = `<button type="button" class="ch-x" id="chRevX" aria-label="Close">✕</button>${row(C.flip ? 0 : 1)}${row(C.flip ? 1 : 0)}
    <svg viewBox="0 0 700 100" id="chGraph" role="img" aria-label="Who was winning, move by move"><rect width="700" height="100" rx="8" fill="#2B1A10"/><path d="M8 96 ${R.ev.map((p, i) => `L${X(i).toFixed(1)} ${Y(p).toFixed(1)}`).join(" ")} L692 96Z" fill="#F3DFB4"/><path d="M8 52H692" stroke="#B9841F" stroke-width="1.500" stroke-dasharray="5 5"/>${R.list.map((r, i) => /mistake|blunder/.test(r.mark) ? `<circle cx="${X(i + 1).toFixed(1)}" cy="${Y(R.ev[i + 1]).toFixed(1)}" r="6" class="${r.mark}"/>` : "").join("")}${C.view != null ? `<path d="M${X(C.view)} 2V98" stroke="#E5484D" stroke-width="3"/>` : ""}</svg>`;
  $("#chRevX", C.box).onclick = () => { el.remove(); C.view = null; C.ui.end = false; chRender(); };
  const g = $("#chGraph", C.box), at = e => { const r = g.getBoundingClientRect(), i = Math.round(((e.clientX - r.left) / r.width * 700 - 8) / 684 * n); chStep(0, Math.max(0, Math.min(n, i))); };
  g.onpointerdown = e => { e.preventDefault(); at(e); };
}
