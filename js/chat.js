/* ============================================================
   68-chat: group chats (Tools › Friends › Group chats). Each chat is one of the live groups (the same groups as
   Split costs, so a group made in either place is in both): text, emojis, the stickers, and place cards.
   groups/{gid}/chat/{mid} {f: from uid, t: time, x: text | s: sticker id | p: place card}
   Only members can read or post (firebase/database.rules.json); you can delete your own messages, and the owner's phone
   can clear a whole chat when it deletes the group. A place card carries the place's details (p.snap) so it opens on a
   phone that hasn't loaded that area yet; researched places only send their id (every phone has them).
   ============================================================ */
const CHAT_SEEN_KEY = "chat-seen-v1", CHAT_MAX = 200, CHAT_TEXT_MAX = 1000;
const CHAT_EMOJI = ["😂","🤣","😍","🥲","😎","🤔","😴","🤢","🥵","🥶","🤯","🙏","👍","👎","👌","🙌","👏","💪","🔥","❤️","💯","🎉","🍻","🍺","🍹","🌴","🏝️","🌊","☀️","🌧️","🛵","🚕","✈️","🛶","🐘","🐒","🍜","🍛","🥭","🍌","💸","🤑","😭","🫠","👀","✅","❌","📍"];
const CHAT_PLACES = {};                       // places from cards you've seen, so they open even when their area isn't loaded
let chatSeen = (typeof lsGet === "function" && lsGet(CHAT_SEEN_KEY, {})) || {}, chatStop = null, chatGid = "", chatData = {}, chatLast = {};

const chatId = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const chatName = gid => (liveStore()[gid] || {}).n || "Group";
// a message's list, oldest first; Firebase may hand a list back as an object, so this always reads Object.entries
function chatList(v){
  return Object.entries(v && typeof v === "object" ? v : {}).filter(([, m]) => m && m.f && (m.x || m.s || m.p))
    .map(([id, m]) => ({id, ...m, t:+m.t || 0})).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)).slice(-CHAT_MAX);
}
// the small copy of a place that goes in a card: everything for the details sheet, nothing the phone works out itself
function chatPlaceCard(it){
  const card = {id:String(it.id), n:String(it.n || "Place").slice(0, 80), c:it.c || "ess", city:String(it.area || it.city || "").slice(0, 60), lat:+it.lat, lng:+it.lng};
  if (!it.cur_){
    const snap = Object.fromEntries(Object.entries(it).filter(([k, v]) => k[0] !== "_" && v != null && typeof v !== "function"));
    const s = JSON.stringify(snap);
    if (s.length < 6000) card.snap = s;
  }
  return card;
}
function chatPlaceOf(p){
  if (!p || !p.id) return null;
  const have = findPlace(p.id); if (have) return have;
  if (CHAT_PLACES[p.id]) return CHAT_PLACES[p.id];
  let it = null;
  try { if (p.snap) it = JSON.parse(p.snap); } catch(e){}
  if (!it || !it.id) it = {id:p.id, n:p.n, c:p.c, city:p.city, area:p.city, lat:p.lat, lng:p.lng, t:[], s:[], tips:[], cc:S.country};
  it.t = it.t || []; it.s = it.s || []; it.tips = it.tips || [];
  return CHAT_PLACES[p.id] = it;
}
function chatOpenPlace(p){
  const it = chatPlaceOf(p);
  if (!it){ toast("That place isn’t on this phone"); return; }
  openDetail(it.id);
}

/* ---------- sending ---------- */
async function chatSend(gid, msg){
  const me = await frMe(), id = chatId();
  const body = {f:me.uid, t:{".sv":"timestamp"}};
  if (msg.x != null){ const x = String(msg.x).trim().slice(0, CHAT_TEXT_MAX); if (!x) return null; body.x = x; }
  else if (msg.s) body.s = String(msg.s);
  else if (msg.p) body.p = msg.p;
  else return null;
  await frDb("PUT", `groups/${gid}/chat/${id}`, body);
  chatSeen[gid] = Date.now(); lsSet(CHAT_SEEN_KEY, chatSeen);
  return id;
}
async function chatDelete(gid, id){ await frDb("DELETE", `groups/${gid}/chat/${id}`); }
async function chatSendPlace(gid, it){ return chatSend(gid, {p:chatPlaceCard(it)}); }

/* ---------- unread: checked with the friends loop (every 20 s while the app is open) ---------- */
async function chatCheck(){
  if (!frCfg() || !frMyId()) return;
  const me = frMyId(), groups = liveGroupsCached();
  for (const g of groups){
    if (g.id === chatGid && chatOpenNow()) continue;            // that chat is on screen and follows itself
    const v = await frDb("GET", `groups/${g.id}/chat`).catch(() => undefined);
    if (v === undefined) continue;
    const list = chatList(v), last = list[list.length - 1];
    chatData[g.id] = list;
    const seen = chatSeen[g.id] || 0, fresh = list.filter(m => m.f !== me && m.t > seen);
    if (last && fresh.length && (chatLast[g.id] || 0) < last.t){
      chatLast[g.id] = last.t;
      if (!(typeof gmPlaying === "function" && gmPlaying())) chatNotify(g.id, fresh[fresh.length - 1], fresh.length);
    }
  }
  paintChatBadges();
}
const chatUnread = gid => { const me = frMyId(), seen = chatSeen[gid] || 0; return (chatData[gid] || []).filter(m => m.f !== me && m.t > seen).length; };
const chatUnreadAll = () => liveGroupsCached().reduce((n, g) => n + chatUnread(g.id), 0);
function chatPreview(m){
  if (!m) return "";
  if (m.x) return m.x;
  if (m.s) return "Sent a sticker" + (frStickers[m.s] ? `: ${frStickers[m.s].n}` : "");
  if (m.p) return "Shared a place: " + (m.p.n || "a place");
  return "";
}
// a small banner at the top on any screen: "Sam in Bali crew: …" with Open
function chatNotify(gid, m, n){
  if (typeof document === "undefined" || !document.body) return;
  let el = document.getElementById("chatNote");
  if (!el){ el = document.createElement("div"); el.id = "chatNote"; document.body.appendChild(el); }
  const who = m.f === frMyId() ? "You" : frNameOf(m.f);
  el.innerHTML = `<div class="chat-note" role="status"><span>${frAvatar(m.f, 32)}</span><div><b>${esc(who)} · ${esc(chatName(gid))}</b><div class="note">${esc(chatPreview(m).slice(0, 80))}${n > 1 ? ` (+${n - 1} more)` : ""}</div></div>
    <button class="btn small primary" type="button" data-chatgo>Open</button><button class="icon-btn" type="button" data-chatx aria-label="Dismiss">${icon("x","i s")}</button></div>`;
  const done = () => { el.innerHTML = ""; };
  el.querySelector("[data-chatgo]").onclick = () => { done(); go("#tools/friends-chat?g=" + gid); };
  el.querySelector("[data-chatx]").onclick = done;
  clearTimeout(chatNotify.t); chatNotify.t = setTimeout(done, 9000);
}
function paintChatBadges(){
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  document.querySelectorAll("[data-chatbadge]").forEach(el => {
    const n = el.dataset.chatbadge === "*" ? chatUnreadAll() : chatUnread(el.dataset.chatbadge);
    el.textContent = n ? (n > 99 ? "99+" : String(n)) : ""; el.hidden = !n;
  });
}
const chatOpenNow = () => typeof ui !== "undefined" && ui.view === "tools" && /^friends-chat\?/.test(ui.sub || "") && !!document.getElementById("chat-list");

/* ---------- Friends › Group chats: the list, and making a new one ---------- */
TOOL_PAGES["friends-chats"] = root => {
  const back = ["#tools/friends", "Friends"];
  if (!frCfg()){ root.innerHTML = hero({title:"Group chats", back}) + `<div class="page">${friendsSetupHTML()}</div>`; return; }
  if (!frState().name){ root.innerHTML = hero({title:"Group chats", back}) + `<div class="page"><div class="block"><p class="note">Add your name in <a href="#tools/friends">Friends</a> first, so your mates know who’s talking.</p></div></div>`; return; }
  root.innerHTML = hero({title:"Group chats", sub:"Text, stickers and places with your mates", back}) + `<div class="page friends"><div id="chat-groups"><p class="note">Loading…</p></div></div>`;
  chatGroupsPaint();
  liveListGroups().then(chatGroupsPaint, () => {}).then(() => chatCheck()).then(chatGroupsPaint, () => {});
  frLoop();
};
let chatNewOpen = false;
function chatGroupsPaint(){
  const box = $("#chat-groups"); if (!box) return;
  const groups = liveGroupsCached(), fr = Object.entries(frState().list);
  box.innerHTML = `<div class="block">${groups.length ? groups.map(g => {
      const l = chatData[g.id] || [], last = l[l.length - 1];
      return `<a class="fr-row chat-grow" href="#tools/friends-chat?g=${esc(g.id)}"><span class="ti chat-gi">${icon("users","i s")}</span>
        <div><b>${esc(g.n)}</b><div class="note">${last ? esc((last.f === frMyId() ? "You: " : frNameOf(last.f) + ": ") + chatPreview(last).slice(0, 60)) : "No messages yet"}</div></div>
        <span class="chat-badge" data-chatbadge="${esc(g.id)}" hidden></span>${icon("chevr","i s")}</a>`;
    }).join("") : `<p class="note">No group chats yet. Start one with your mates below. Groups are shared with Split costs, so the same group can split the bills too.</p>`}</div>
    ${chatNewOpen ? `<div class="block"><h2>New group chat</h2>
      ${fr.length ? `<label class="field">Name<input id="chat-gname" type="text" maxlength="30" placeholder="Chiang Mai crew"></label>
        <div class="note" style="margin:8px 0 4px">Who’s in it (you’re in it too)</div>
        <div class="flags">${fr.map(([uid, f]) => `<button class="chip soft" type="button" data-cpick="${esc(uid)}" aria-pressed="true">${esc(f.n)}</button>`).join("")}</div>
        <button class="btn primary wide" type="button" id="chat-gmake" style="margin-top:12px">Start the chat</button>`
      : `<p class="note">Add your mates in <a href="#tools/friends">Friends</a> first (Add friend at the top).</p>`}</div>`
    : `<button class="btn ${groups.length ? "" : "primary"} wide" type="button" id="chat-new">${icon("plus","i s")}New group chat</button>`}`;
  paintChatBadges();
  const nb = $("#chat-new"); if (nb) nb.onclick = () => { chatNewOpen = true; chatGroupsPaint(); const n = $("#chat-gname"); if (n) n.focus(); };
  box.querySelectorAll("[data-cpick]").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
  const mk = $("#chat-gmake");
  if (mk) mk.onclick = async () => {
    const name = $("#chat-gname").value.trim().replace(/\s+/g, " ").slice(0, 30), who = [...box.querySelectorAll('[data-cpick][aria-pressed="true"]')].map(b => b.dataset.cpick);
    if (!name){ toast("Give the group a name"); $("#chat-gname").focus(); return; }
    if (!who.length){ toast("Pick at least one mate"); return; }
    mk.disabled = true;
    try { const gid = await liveCreateGroup(name, who); chatNewOpen = false; go("#tools/friends-chat?g=" + gid); }
    catch(e){ mk.disabled = false; frFail(e); }
  };
}

/* ---------- one chat ---------- */
TOOL_PAGES["friends-chat"] = (root, arg) => {
  const gid = new URLSearchParams(arg || "").get("g") || "";
  const back = ["#tools/friends-chats", "Chats"];
  if (!frCfg() || !gid){ go("#tools/friends-chats"); return; }
  root.innerHTML = hero({title:chatName(gid), back, action:`<button class="crumb" type="button" id="chat-people">${icon("users","i s")}People</button>`}) +
    `<div class="page chat-page"><div id="chat-list" class="chat-list" aria-live="polite"><p class="note">Loading…</p></div></div>
    <div class="chat-bar" id="chat-bar">
      <div class="chat-tray" id="chat-tray" hidden></div>
      <div class="chat-row">
        <button class="icon-btn" type="button" id="chat-emo" aria-label="Emojis" aria-expanded="false"><span class="chat-emobtn">🙂</span></button>
        <button class="icon-btn" type="button" id="chat-stk" aria-label="Stickers" aria-expanded="false">${icon("spark","i s")}</button>
        <button class="icon-btn" type="button" id="chat-plc" aria-label="Send a place">${icon("pin","i s")}</button>
        <textarea id="chat-in" rows="1" maxlength="${CHAT_TEXT_MAX}" placeholder="Message" aria-label="Message"></textarea>
        <button class="icon-btn chat-send" type="button" id="chat-go" aria-label="Send">${icon("send","i s")}</button>
      </div></div>`;
  const list = $("#chat-list"), input = $("#chat-in"), tray = $("#chat-tray");
  chatGid = gid;
  const paint = l => { if (!list.isConnected) return; chatPaint(gid, l); };
  if (chatData[gid]) paint(chatData[gid]);
  // follow it live; stops by itself once you leave the page
  if (chatStop) chatStop();
  chatStop = frListen(`groups/${gid}/chat`, v => {
    if (!list.isConnected){ if (chatStop){ chatStop(); chatStop = null; } chatGid = ""; return; }
    const l = chatList(v); chatData[gid] = l; paint(l);
  });
  liveFetch(gid).then(g => {
    if (!list.isConnected) return;
    if (!g){ list.innerHTML = `<p class="note">You’re not in this group any more.</p>`; return; }
    const h = root.querySelector(".hero h1"); if (h) h.textContent = g.n || "Group";
  }, e => { if (list.isConnected && (e.status === 401 || e.status === 403)) list.innerHTML = `<p class="note">You’re not in this group any more.</p>`; });
  frLoadStickers().catch(() => {}).then(() => { if (list.isConnected && chatData[gid]) paint(chatData[gid]); });
  const send = async () => {
    const x = input.value.trim(); if (!x) return;
    input.value = ""; chatGrow(input);
    try { await chatSend(gid, {x}); } catch(e){ input.value = x; frFail(e); }
  };
  $("#chat-go").onclick = send;
  input.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !("ontouchstart" in window)){ e.preventDefault(); send(); } };
  input.oninput = () => chatGrow(input);
  const openTray = (kind, btn) => {
    const was = tray.dataset.kind === kind && !tray.hidden;
    root.querySelectorAll("#chat-emo, #chat-stk").forEach(b => b.setAttribute("aria-expanded", "false"));
    if (was){ tray.hidden = true; tray.dataset.kind = ""; return; }
    tray.hidden = false; tray.dataset.kind = kind; btn.setAttribute("aria-expanded", "true");
    if (kind === "emo"){
      tray.innerHTML = `<div class="chat-emos">${CHAT_EMOJI.map(e => `<button type="button" data-emo="${e}" aria-label="${e}">${e}</button>`).join("")}</div>`;
      tray.querySelectorAll("[data-emo]").forEach(b => b.onclick = () => {
        const s = input.selectionStart ?? input.value.length, en = input.selectionEnd ?? s;
        input.value = input.value.slice(0, s) + b.dataset.emo + input.value.slice(en);
        const p = s + b.dataset.emo.length; try { input.setSelectionRange(p, p); } catch(e){}
        chatGrow(input);
      });
    } else {
      const all = Object.entries(frStickers);
      tray.innerHTML = all.length ? `<div class="chat-stks">${all.map(([id, st]) => `<button type="button" data-stk="${esc(id)}" aria-label="Send ${esc(st.n)}"><img src="${esc(st.d)}" alt=""><span>${esc(st.n)}</span></button>`).join("")}</div>`
        : `<p class="note">No stickers yet. A developer adds them in Tools › Developer.</p>`;
      tray.querySelectorAll("[data-stk]").forEach(b => b.onclick = () => { tray.hidden = true; btn.setAttribute("aria-expanded", "false"); chatSend(gid, {s:b.dataset.stk}).catch(frFail); });
      if (!all.length) frLoadStickers(true).then(() => { if (tray.dataset.kind === "stk" && !tray.hidden && Object.keys(frStickers).length){ tray.hidden = true; openTray("stk", btn); } }, () => {});
    }
  };
  $("#chat-emo").onclick = e => openTray("emo", e.currentTarget);
  $("#chat-stk").onclick = e => openTray("stk", e.currentTarget);
  $("#chat-plc").onclick = () => chatPlacePicker(gid);
  $("#chat-people").onclick = () => chatPeople(gid);
  $("#chat-bar").addEventListener("click", () => setTimeout(chatFit, 0));
  chatFit();
  frLoop();
};
// the message box sits at the bottom of the screen, even when there are only a few messages
function chatFit(){
  const pv = $("#pageview"), bar = $("#chat-bar"), page = document.querySelector(".chat-page");
  if (!pv || !bar || !page) return;
  page.style.minHeight = Math.max(0, pv.clientHeight - bar.offsetHeight - page.offsetTop) + "px";
}
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("resize", () => chatFit());
function chatGrow(el){ el.style.height = "auto"; el.style.height = Math.min(120, el.scrollHeight) + "px"; chatFit(); }
const chatTime = t => t ? new Date(t).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"}) : "";
const chatDay = t => { const d = new Date(t), k = todayISO ? todayISO() : ""; const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return iso === k ? "Today" : d.toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"}); };
function chatMsgHTML(m, me, prev){
  const mine = m.f === me, firstOfRun = !prev || prev.f !== m.f || m.t - prev.t > 10 * 60e3;
  let body;
  if (m.x) body = `<div class="chat-txt${/^\p{Extended_Pictographic}{1,3}$/u.test(m.x.replace(/\s|️|‍/g, "")) ? " big" : ""}">${esc(m.x)}</div>`;
  else if (m.s){ const st = frStickers[m.s]; body = st ? `<img class="chat-stk" src="${esc(st.d)}" alt="${esc(st.n)}">` : `<div class="chat-txt note">A sticker that’s been deleted</div>`; }
  else {
    const p = m.p, c = CAT[p.c] || CAT.ess;
    body = `<button type="button" class="chat-place" data-cplace="${esc(m.id)}" style="--c:${cssv(c.v)}"><span class="dot"></span><span><b>${esc(p.n)}</b><small>${esc(c.one)}${p.city ? " · " + esc(p.city) : ""}</small><em>Open</em></span>${icon("chevr","i s")}</button>`;
  }
  return `<div class="chat-msg ${mine ? "me" : ""} ${firstOfRun ? "first" : ""}" data-mid="${esc(m.id)}">
    ${!mine ? `<span class="chat-av">${firstOfRun ? frAvatar(m.f, 28) : ""}</span>` : ""}
    <div class="chat-b">${!mine && firstOfRun ? `<div class="chat-who">${esc(frNameOf(m.f))}</div>` : ""}${body}<div class="chat-t">${esc(chatTime(m.t))}</div></div></div>`;
}
function chatPaint(gid, l){
  const list = $("#chat-list"); if (!list) return;
  const me = frMyId(), nearBottom = list.dataset.ready !== "1" || (window.innerHeight + ($("#pageview").scrollTop || 0) >= $("#pageview").scrollHeight - 160);
  let html = "", day = "";
  l.forEach((m, i) => { const d = chatDay(m.t); if (d !== day){ day = d; html += `<div class="chat-day">${esc(d)}</div>`; } html += chatMsgHTML(m, me, l[i - 1]); });
  list.innerHTML = html || `<p class="note chat-empty">No messages yet. Say hello, send a sticker, or share a place with the pin button.</p>`;
  list.dataset.ready = "1"; chatFit();
  const byId = Object.fromEntries(l.map(m => [m.id, m]));
  list.querySelectorAll("[data-cplace]").forEach(b => b.onclick = () => chatOpenPlace(byId[b.dataset.cplace].p));
  list.querySelectorAll(".chat-msg.me .chat-b").forEach(b => b.oncontextmenu = b.ondblclick = async e => {
    e.preventDefault(); const id = b.parentElement.dataset.mid;
    if (await askConfirm("Delete this message for everyone?", "Delete", true)) chatDelete(gid, id).catch(frFail);
  });
  if (l.length){ chatSeen[gid] = Math.max(chatSeen[gid] || 0, l[l.length - 1].t); lsSet(CHAT_SEEN_KEY, chatSeen); }
  if (nearBottom) requestAnimationFrame(() => { const pv = $("#pageview"); if (pv) pv.scrollTop = pv.scrollHeight; });
  paintChatBadges();
}
// who's in the chat, and adding a friend to it
async function chatPeople(gid){
  const g = await liveFetch(gid).catch(() => liveStore()[gid]) || {members:{}};
  const mem = g.members || {}, add = Object.entries(frState().list).filter(([uid]) => !mem[uid]);
  openSheet(`<div class="sheet-head"><div><h2 id="chp-t">${esc(g.n || "Group")}</h2><div class="note">${Object.keys(mem).length} in this chat</div></div><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="friends"><div class="block">${Object.entries(mem).map(([uid, n]) => `<div class="fr-row"><span>${frAvatar(uid, 32, n)}</span><div><b>${esc(uid === frMyId() ? "You" : frState().list[uid] ? frNameOf(uid) : n)}</b></div></div>`).join("")}</div>
    ${add.length ? `<div class="block"><h2>Add someone</h2>${add.map(([uid, f]) => `<div class="fr-row"><span>${frAvatar(uid, 32)}</span><div><b>${esc(f.n)}</b></div><button class="btn small" type="button" data-chadd="${esc(uid)}">Add</button></div>`).join("")}</div>` : ""}
    <p class="note">It’s the same group as in Split costs. Only the developer’s phone can take someone out or delete the group.</p></div>`, "chp-t");
  $$("#sheetRoot [data-chadd]").forEach(b => b.onclick = () => { b.disabled = true; liveAddMember(gid, b.dataset.chadd, g.n).then(() => { toast(`Added ${frNameOf(b.dataset.chadd)}`); chatPeople(gid); }, e => { b.disabled = false; frFail(e); }); });
}
// the pin button: your saved places, newest first
function chatPlacePicker(gid){
  const saved = savedPlaces();
  openSheet(`<div class="sheet-head"><div><h2 id="chpl-t">Send a place</h2><div class="note">Your saved places. Or open any place and tap <b>Send to a chat</b>.</div></div><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="friends"><div class="block">${saved.length ? saved.map(it => { const c = CAT[it.c] || CAT.ess; return `<button type="button" class="chat-place pick" data-sendp="${esc(it.id)}" style="--c:${cssv(c.v)}"><span class="dot"></span><span><b>${esc(it.n)}</b><small>${esc(typeof kindLabel === "function" ? kindLabel(it) : c.one)}${it.area || it.city ? " · " + esc(it.area || it.city) : ""}</small></span>${icon("send","i s")}</button>`; }).join("")
      : `<p class="note">No saved places yet. Tap Save on any place and it shows here.</p>`}</div></div>`, "chpl-t");
  $$("#sheetRoot [data-sendp]").forEach(b => b.onclick = () => {
    const it = saved.find(x => x.id === b.dataset.sendp); if (!it) return;
    b.disabled = true;
    chatSendPlace(gid, it).then(() => { closeDetail(); toast(`Sent ${it.n}`); }, e => { b.disabled = false; frFail(e); });
  });
}
// from a place's details: pick which chat to send it to
async function chatShareSheet(it){
  if (!frCfg()){ toast("Group chats need Friends switched on (Tools › Friends)"); return; }
  if (!frState().name){ toast("Add your name in Tools › Friends first"); return; }
  await liveListGroups().catch(() => {});
  const groups = liveGroupsCached();
  openSheet(`<div class="sheet-head"><div><h2 id="chs-t">Send to a chat</h2><div class="note">${esc(it.n)}</div></div><button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="friends"><div class="block">${groups.length ? groups.map(g => `<button type="button" class="fr-row chat-grow wide-btn" data-chsend="${esc(g.id)}"><span class="ti chat-gi">${icon("users","i s")}</span><div><b>${esc(g.n)}</b></div>${icon("send","i s")}</button>`).join("")
      : `<p class="note">No group chats yet. Start one in <a href="#tools/friends-chats" data-close>Tools › Friends › Group chats</a>.</p>`}</div>
    <button class="btn wide" type="button" id="chs-back">${icon("back","i s")}Back to ${esc(it.n)}</button></div>`, "chs-t");
  $("#chs-back").onclick = () => openDetail(it.id);
  $$("#sheetRoot a[data-close]").forEach(a => a.onclick = () => closeDetail());
  $$("#sheetRoot [data-chsend]").forEach(b => b.onclick = () => {
    const gid = b.dataset.chsend; b.disabled = true;
    chatSendPlace(gid, it).then(() => {
      closeDetail(); toast(`Sent to ${chatName(gid)}`);
      if (ui.view === "tools" && ui.sub === "friends-chat?g=" + gid) return;
      go("#tools/friends-chat?g=" + gid);
    }, e => { b.disabled = false; frFail(e); });
  });
}
