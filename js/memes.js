/* ============================================================
   Memes in Friends › Play (Dylan, 18 Dec 2026): famous old paintings (all public domain, from Wikimedia Commons and the
   Metropolitan Museum's open access, cropped square in img/memes/) with a caption, for what happens in a game: a bad
   beat, a bluff, a comeback, "hurry up". The 😂 button in a game's header opens the picker; the one you send pops up for
   a few seconds on the phone of everyone in that game, with your name. Firebase: parties/{pid}/mm/{uid} {m: the meme's id, t} under the party's own rules (its players only). Only what
   arrives after the game was opened pops up, so opening a game never replays old ones. The pictures are kept on the phone
   once seen (sw.js, cache sea-trip-media-v1) and fetched quietly when a game opens.
   ============================================================ */
const MEMES = [
  {id:"scream", n:"Bad beat", t:"When the river ruins everything", b:"", art:"The Scream · Edvard Munch, 1893"},
  {id:"desespere", n:"Shocked", t:"Wait", b:"what?!", art:"The Desperate Man · Gustave Courbet, about 1844"},
  {id:"yonker", n:"Too easy", t:"Too", b:"easy", art:"Young Man and Woman in an Inn · Frans Hals, 1623"},
  {id:"monalisa", n:"Poker face", t:"", b:"Poker face", art:"Mona Lisa · Leonardo da Vinci, about 1503"},
  {id:"napoleon", n:"All in", t:"All", b:"in", art:"Napoleon Crossing the Alps · Jacques-Louis David, 1801"},
  {id:"pearl", n:"Did someone say…", t:"Did someone", b:"say all in?", art:"Girl with a Pearl Earring · Johannes Vermeer, about 1665"},
  {id:"cheat", n:"I saw that", t:"I saw that", b:"", art:"The Cheat with the Ace of Diamonds · Georges de La Tour, about 1635"},
  {id:"cardsharps", n:"Not cheating", t:"We’re not cheating", b:"just lucky", art:"The Cardsharps · Caravaggio, about 1594"},
  {id:"fortune", n:"Look at me", t:"Look at me", b:"not at your chips", art:"The Fortune-Teller · Georges de La Tour, 1630s"},
  {id:"whistler", n:"Hurry up", t:"Still waiting", b:"for your move", art:"Whistler’s Mother · James McNeill Whistler, 1871"},
  {id:"gypsy", n:"Wake up", t:"Wake up", b:"it’s your turn", art:"The Sleeping Gypsy · Henri Rousseau, 1897"},
  {id:"aristotle", n:"Let me think", t:"Hmm", b:"let me think about it", art:"Aristotle with a Bust of Homer · Rembrandt, 1653"},
  {id:"mezzetin", n:"Please", t:"Please", b:"just one good card", art:"Mezzetin · Antoine Watteau, about 1719"},
  {id:"kiss", n:"Love it", t:"Me and", b:"my pocket aces", art:"The Kiss · Gustav Klimt, 1908"},
  {id:"madamex", n:"Unbothered", t:"Unbothered", b:"by your trash talk", art:"Madame X · John Singer Sargent, 1884"},
  {id:"gulf", n:"Sharks", t:"Short stack", b:"surrounded by sharks", art:"The Gulf Stream · Winslow Homer, 1899"},
  {id:"donmanuel", n:"Watching you", t:"Waiting for you", b:"to slip up", art:"Manuel Osorio Manrique de Zúñiga · Francisco de Goya, about 1788"},
  {id:"gleaners", n:"Scraps", t:"Picking up", b:"what’s left of my chips", art:"The Gleaners · Jean-François Millet, 1857"},
  {id:"delaware", n:"Comeback", t:"Comeback", b:"loading…", art:"Washington Crossing the Delaware · Emanuel Leutze, 1851"},
  {id:"wanderer", n:"On top", t:"The view from", b:"the top of the table", art:"Wanderer above the Sea of Fog · Caspar David Friedrich, about 1818"},
  {id:"wave", n:"Here it comes", t:"Here it", b:"comes", art:"The Great Wave off Kanagawa · Katsushika Hokusai, about 1831"},
  {id:"andrews", n:"Not impressed", t:"We are", b:"not impressed", art:"Mr and Mrs Andrews · Thomas Gainsborough, about 1750"},
  {id:"cardplayers", n:"Stare-down", t:"First to blink", b:"buys the beers", art:"The Card Players · Paul Cézanne, about 1894"},
  {id:"friend", n:"Partner in crime", t:"Me sliding you", b:"the winning card", art:"A Friend in Need · Cassius Marcellus Coolidge, 1903"},
  {id:"bacchus", n:"Loser drinks", t:"Loser", b:"drinks", art:"Bacchus · Caravaggio, about 1596"},
  {id:"ambassadors", n:"Split pot", t:"Same hand?", b:"split it", art:"The Ambassadors · Hans Holbein the Younger, 1533"},
  {id:"socrates", n:"The rules", t:"Explaining the rules", b:"again", art:"The Death of Socrates · Jacques-Louis David, 1787"},
  {id:"starry", n:"One more game", t:"3am", b:"one more game", art:"The Starry Night · Vincent van Gogh, 1889"},
  {id:"nightwatch", n:"The squad", t:"The lads", b:"turning up for game night", art:"The Night Watch · Rembrandt, 1642"},
  {id:"merry", n:"GG", t:"Good game", b:"lads", art:"Merry Company on a Terrace · Jan Steen, about 1670"},
  // just faces, no words (Dylan, 21 Dec 2026): from the Met's open access, cut by tools/meme-faces.py
  {id:"grimace", n:"Grimace", t:"", b:"", face:1, art:"A Hypocrite and a Slanderer · Franz Xaver Messerschmidt, about 1775"},
  {id:"smug", n:"Smug", t:"", b:"", face:1, art:"Laughter, Heads Representing the Passions · after Charles Le Brun, 1765"},
  {id:"fright", n:"Fright", t:"", b:"", face:1, art:"Terror or Fright, Heads Representing the Passions · after Charles Le Brun, 1765"},
  {id:"yawn", n:"Yawn", t:"", b:"", face:1, art:"A Peasant Yawning · Lucas Vorsterman, 1600s"},
  {id:"please", n:"Please", t:"", b:"", face:1, art:"A Man Grieving · Joris van Vliet, 1634"},
  {id:"cackle", n:"Cackle", t:"", b:"", face:1, art:"Laughing Man in a Gorget · Joris van Vliet, 1630s"},
  {id:"grin", n:"Grin", t:"", b:"", face:1, art:"Laughter · Thomas Rowlandson, 1800"},
  {id:"ouch", n:"Ouch", t:"", b:"", face:1, art:"Acute Pain · Thomas Rowlandson, 1800"},
  {id:"gutted", n:"Gutted", t:"", b:"", face:1, art:"Weeping · Thomas Rowlandson, 1800"},
  {id:"snooty", n:"Snooty", t:"", b:"", face:1, art:"Scorn · Thomas Rowlandson, 1800"},
  {id:"gasp", n:"Gasp", t:"", b:"", face:1, art:"Anger · Thomas Rowlandson, 1800"},
  {id:"despair", n:"Despair", t:"", b:"", face:1, art:"Despair · Thomas Rowlandson, 1800"},
  {id:"sly", n:"Sly", t:"", b:"", face:1, art:"Laughing Peasant · Adriaen van Ostade, 1600s"},
  {id:"fool", n:"Fool", t:"", b:"", face:1, art:"Laughing Fool · Werner van den Valckert, about 1612"},
  {id:"wow", n:"Wow", t:"", b:"", face:1, art:"Admiration with Astonishment · Thomas Rowlandson, 1800"},
  {id:"cheers", n:"Cheers", t:"", b:"", face:1, art:"The Smokers · Adriaen Brouwer, about 1636"}
];
// the quick lines after a poker hand (Dylan, 19 Dec 2026) go the same way as a meme, with ids q0 to q4
const MM_QUICK = ["Yikes lad", "Get fucked", "Shit", "gg", "Neil deal"];
// your own quick chats (Dylan, 20 Dec 2026: at most 5, each at most 15 letters) go as "t:" and the words; the emoji as e0 to e7
const MM_EMOJI = ["😬", "😎", "🤣", "😏", "🧐", "💀", "🤡", "😑"];
const MM_CHAT_MAX = 15;
const mmClean = t => Array.from(String(t || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim()).slice(0, MM_CHAT_MAX).join("").trim();
const mmById = id => typeof id !== "string" ? null : /^q\d$/.test(id) && MM_QUICK[+id[1]] ? {id, q:MM_QUICK[+id[1]]}
  : /^t:/.test(id) && mmClean(id.slice(2)) ? {id, q:mmClean(id.slice(2))} : /^e\d$/.test(id) && MM_EMOJI[+id[1]] ? {id, q:MM_EMOJI[+id[1]], emo:true} : MEMES.find(m => m.id === id);
const mmSrc = m => `img/memes/${m.id}.jpg`;
const memeHTML = (m, cls = "") => `<figure class="mm ${cls}"><img src="${mmSrc(m)}" alt="${esc(m.art)}" decoding="async">${m.t ? `<b class="t">${esc(m.t)}</b>` : ""}${m.b ? `<b class="b">${esc(m.b)}</b>` : ""}</figure>`;

/* ---------- arriving: what's newer than this phone has seen pops up ---------- */
let mmSeen = {pid:"", at:{}}, mmLast = 0, mmLoaded = false;
// a game was opened: what's there already doesn't pop up again
const mmReset = () => { mmSeen = {pid:"", at:{}}; };
// the memes newer than the ones seen ({uid: time}, updated): [{u, m}], not counting your own (it popped up when you sent it)
function mmFresh(seen, mm, me){
  const out = [];
  for (const [u, v] of Object.entries(mm || {})){
    if (!v || typeof v.t !== "number" || v.t <= (seen[u] || 0)) continue;
    seen[u] = v.t;
    const m = mmById(v.m);
    if (m && u !== me) out.push({u, m});
  }
  return out;
}
// called with every change to the party (js/games.js); the first look at a game only notes what's already there
function mmCheck(ctx){
  const mm = (ctx.party && ctx.party.mm) || {};
  if (mmSeen.pid !== ctx.pid){ mmSeen = {pid:ctx.pid, at:{}}; mmFresh(mmSeen.at, mm, ctx.me); mmPreload(); return; }
  for (const x of mmFresh(mmSeen.at, mm, ctx.me)) mmPop(x.m, gmName(ctx, x.u), x.u);
}
// the pictures, one after another in the background, so a meme pops up at once (and works with poor signal later)
function mmPreload(){
  if (mmLoaded) return; mmLoaded = true;
  const list = MEMES.slice();
  const next = () => { const m = list.shift(); if (!m) return; const im = new Image(); im.decoding = "async"; im.onload = im.onerror = () => setTimeout(next, 120); im.src = mmSrc(m); };
  setTimeout(next, 2500);
}
// a meme shows small, just above the picture of whoever sent it (their seat at the poker table, Dylan 19 Dec 2026), or
// small at the top of the game; one at a time per person, and several people's can show together
const mmBusy = {};
function mmPop(m, who, u){
  const k = u || "?", q = mmBusy[k] || (mmBusy[k] = {list:[], on:false});
  q.list.push({m, who, u});
  if (q.list.length > 3) q.list.shift();
  if (!q.on) mmNext(k);
}
// where it goes: over the sender's seat if it's on screen, else under the game's header
function mmSpot(u){
  const sel = u ? `.sheet [data-cu="${CSS.escape(u)}"]` : "";
  const av = sel ? document.querySelector(sel) : null, r = av && av.getBoundingClientRect();
  if (r && r.width && r.bottom > 0 && r.top < innerHeight) return {x:r.left + r.width / 2, y:r.top, seat:true};
  const h = document.querySelector(".sheet .gm-head, .sheet .sheet-head");
  return {x:innerWidth / 2, y:h ? h.getBoundingClientRect().bottom + 128 : 150, seat:false};
}
function mmNext(k){
  const q = mmBusy[k], x = q && q.list.shift(); if (!x){ if (q) q.on = false; return; }
  q.on = true;
  let root = document.getElementById("mmPop");
  if (!root){ root = document.createElement("div"); root.id = "mmPop"; document.body.appendChild(root); }
  const sp = mmSpot(x.u), half = x.m.q ? 70 : 64, left = Math.max(8 + half, Math.min(innerWidth - 8 - half, sp.x));
  const inner = x.m.q ? `<div class="mm-q">${esc(x.m.q)}</div>` : memeHTML(x.m, "small");
  root.insertAdjacentHTML("beforeend", `<div class="mm-pop ${x.m.q ? "quick" : ""}${x.m.emo ? " emo" : ""} ${sp.seat ? "seat" : ""}" role="status" aria-live="polite" style="left:${left}px;top:${Math.max(8, sp.y - 6)}px;--tail:${(sp.x - left).toFixed(0)}px">${inner}<div class="mm-who">${x.who === "You" ? "You" : x.who}</div></div>`);
  const el = root.lastElementChild; if (!el){ q.on = false; return; }
  if (x.u && typeof pkSnd === "function" && document.querySelector(".pk")) pkSnd(x.m.q ? "chip" : "turn");
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("on")));
  let done = false;
  const close = () => { if (done) return; done = true; el.classList.remove("on"); setTimeout(() => { el.remove(); mmNext(k); }, 260); };
  el.onclick = close;
  setTimeout(close, x.m.q ? 3500 : 4200);
}

/* ---------- sending: the picker over the game ---------- */
function mmPicker(ctx){
  const sh = $("#sheetRoot .sheet"); if (!sh) return;
  const old = $("#mmPick"); if (old){ old.remove(); return; }
  sh.insertAdjacentHTML("beforeend", `<div class="mm-pick" id="mmPick" role="dialog" aria-modal="true" aria-labelledby="mm-pt">
    <div class="mm-card"><div class="mm-head"><div><b id="mm-pt">Send a meme</b><div class="note">It pops up for everyone in the game</div></div>
      <button class="icon-btn" type="button" id="mmX" aria-label="Close">${icon("x")}</button></div>
    <div class="mm-scroll">${[["", MEMES.filter(m => !m.face)], ["Just faces", MEMES.filter(m => m.face)]].map(([h, list]) => `${h ? `<h4 class="mm-h">${h}</h4>` : ""}<div class="mm-grid">${list.map(m => `<button type="button" class="mm-cell" data-mm="${m.id}" aria-label="${esc(m.n)}${m.t || m.b ? ": " + esc([m.t, m.b].filter(Boolean).join(" ")) : " (a face)"}">${memeHTML(m)}<span>${esc(m.n)}</span></button>`).join("")}</div>`).join("")}</div></div></div>`);
  const pick = $("#mmPick");
  $("#mmX").onclick = () => pick.remove();
  pick.onclick = e => { if (e.target === pick) pick.remove(); };
  pick.querySelectorAll("[data-mm]").forEach(b => b.onclick = () => mmSend(ctx, b.dataset.mm));
}
async function mmSend(ctx, id){
  const m = mmById(id); if (!m) return;
  const now = Date.now();
  if (now - mmLast < (m.q ? 1200 : 3000)){ if (!m.q) toast("Give it a few seconds between memes"); return; }
  mmLast = now;
  const p = $("#mmPick"); if (p) p.remove();
  mmPop(m, "You", ctx.me);
  if (ctx.local) return;                                                        // practice against bots: on this phone only
  try { await frDb("PUT", `parties/${ctx.pid}/mm/${ctx.me}`, {m:id, t:{".sv":"timestamp"}}); }
  catch(e){ toast("That meme didn’t send: check your signal"); }
}
