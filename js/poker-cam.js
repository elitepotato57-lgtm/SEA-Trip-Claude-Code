/* ============================================================
   Faces at the poker table: the front camera and the microphone, phone to phone (WebRTC), so everyone at a game can see
   and hear each other. Nothing goes through a server but the hello: each phone's picture and sound go straight to the others.
   Firebase (rules in firebase/database.rules.json, members of the party only):
     rtc/{pid}/on/{uid}        {s: this go's id, t: the database's clock}   "my camera is on" (said again every 30 s)
     rtc/{pid}/x/{a_b}/{uid}   {y: "o" offer | "a" answer, d: the connection details, s: my go, to: their go, n: try}
   Of each two phones the one with the lower id asks (the offer) and the other answers. The connection details are sent
   whole, once gathered (no trickling), so a pair needs just two writes. Free STUN only (no relay server): on most Wi-Fi
   and 4G it connects; some mobile networks block phone-to-phone calls and then that face just doesn't appear.
   ============================================================ */
IC.video = '<path d="M3 7a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="m16 10 5-3v10l-5-3"/>';
IC.videooff = '<path d="M3 7a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="m16 10 5-3v10l-5-3"/><path d="M2 3l19 18"/>';
IC.micoff = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M3 3l18 18"/>';
const PKC_ICE = [{urls:["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]}];
const PKC_FRESH = 75e3, PKC_BEAT = 30e3, PKC_GATHER = 3000, PKC_STUCK = 25e3, PKC_TRIES = 3;
let PKC = null;
const pkcPair = (a, b) => a < b ? a + "_" + b : b + "_" + a;
const pkcCan = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof RTCPeerConnection !== "undefined");
// the table that's open: poker's, else the chess board's (js/chess.js), which has the same few things on it (pid, me, ctx, box)
const pkcT = () => PK || (typeof CH !== "undefined" ? CH : null);
const pkcDraw = () => PK ? pkRender() : typeof chRender === "function" && chRender();
const pkcNow = () => PK ? pkNow() : Date.now() + ((pkcT() || {}).off || 0);
const pkcOn = () => !!(PKC && pkcT() && PKC.pid === pkcT().pid);
// is someone's face coming through
const pkCamHas = u => !!(pkcOn() && (u === PKC.me ? PKC.stream : PKC.peers[u] && PKC.peers[u].stream));

// the camera button on the table's top bar (beside Hand, as in Dylan's mockups): Faces to start; once on, it mutes and unmutes
// the microphone, and the ••• menu turns the camera off
function pkCamBarHTML(){
  if (!pkcCan()) return "";
  if (!pkcOn()) return `<button class="pk-mb pk-cb" type="button" id="pkCam" aria-label="Faces: turn on your camera and microphone">${icon("video", "i s")}</button>`;
  return `<button class="pk-mb pk-cb on ${PKC.mic ? "" : "off"}" type="button" id="pkMic" aria-label="${PKC.mic ? "Mute your microphone" : "Unmute your microphone"}" aria-pressed="${!PKC.mic}">${icon(PKC.mic ? "mic" : "micoff", "i s")}</button>`;
}
function pkCamBind(box){
  const on = (id, f) => { const el = $("#" + id, box); if (el) el.onclick = e => { e.stopPropagation(); f(); }; };
  on("pkCam", pkCamAsk);
  on("pkMic", () => { PKC.mic = !PKC.mic; PKC.stream.getAudioTracks().forEach(t => t.enabled = PKC.mic); pkcT().viewKey = ""; pkcDraw(); });
  // (someone else's face opens what you can do for them, which has "See them big"; your own shows big)
  box.querySelectorAll(".pk-av.cam").forEach(el => el.onclick = e => { e.stopPropagation(); if (PKC && el.dataset.cu !== PKC.me && PK && typeof pkGiftOpen === "function") pkGiftOpen(el.dataset.cu); else pkCamBig(el.dataset.cu); });
}
function pkCamAsk(){
  if (lsGet("pkc-ok", false)) return pkCamStart();
  askConfirm("Turn on your front camera and microphone? Everyone at this table who has theirs on sees and hears you, phone to phone (not recorded, nothing saved). The ••• menu turns it off.", "Turn on").then(y => { if (y){ lsSet("pkc-ok", true); pkCamStart(); } });
}
async function pkCamStart(){
  if (PKC || !pkcT()) return;
  if (!pkcCan()){ toast("This phone’s browser can’t do video calls"); return; }
  const P = pkcT();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true},
      video:{facingMode:"user", width:{ideal:240}, height:{ideal:240}, frameRate:{ideal:15, max:20}}});
  } catch(e){
    toast(e && e.name === "NotAllowedError" ? "The camera or microphone wasn’t allowed. On iPhone: Settings › Safari › Camera and Microphone › Ask" : "The camera couldn’t start: " + ((e && e.message) || "try again"));
    return;
  }
  if (pkcT() !== P || PKC){ stream.getTracks().forEach(t => t.stop()); return; }
  const own = document.createElement("video");
  Object.assign(own, {muted:true, autoplay:true, playsInline:true, srcObject:stream}); own.setAttribute("playsinline", ""); own.className = "pk-vid me";
  PKC = {pid:P.pid, me:P.me, sess:pkHex(pkRandBytes(6)), stream, own, peers:{}, mic:true, data:{}, warned:{}};
  const C = PKC;
  const beat = () => frDb("PUT", `rtc/${C.pid}/on/${C.me}`, {s:C.sess, t:{".sv":"timestamp"}}).catch(e => { if (e.message === "permission" && !C.warnedRules){ C.warnedRules = true; toast("The database said no: the Firebase rules need publishing again (FIREBASE-SETUP.md)"); } });
  await beat();
  if (PKC !== C) return;
  C.beat = setInterval(beat, PKC_BEAT);
  C.tick = setInterval(pkCamSync, 4000);
  C.unlisten = frListen(`rtc/${C.pid}`, d => { if (PKC === C){ C.data = d || {}; pkCamSync(); } });
  P.viewKey = ""; pkcDraw();
}
// hang up: every connection closed, the camera light off, and "my camera is on" taken away
function pkCamStop(tidy){
  const C = PKC; if (!C) return;
  PKC = null;
  clearInterval(C.beat); clearInterval(C.tick); if (C.unlisten) C.unlisten();
  for (const v of Object.keys(C.peers)) pkcClose(C, v);
  C.stream.getTracks().forEach(t => t.stop());
  C.own.srcObject = null; C.own.remove();
  pkCamBigClose();
  if (tidy !== false){
    frDb("DELETE", `rtc/${C.pid}/on/${C.me}`).catch(() => {});
    for (const k of Object.keys((C.data && C.data.x) || {})) if (k.split("_").includes(C.me)) frDb("DELETE", `rtc/${C.pid}/x/${k}/${C.me}`).catch(() => {});
  }
  if (pkcT()) pkcT().viewKey = "";
}
function pkcClose(C, v){
  const p = C.peers[v]; if (!p) return;
  delete C.peers[v];
  try { p.pc.close(); } catch(e){}
  if (p.vid){ p.vid.srcObject = null; p.vid.remove(); }
  if (p.aud){ p.aud.srcObject = null; p.aud.remove(); }
  if (pkcT()) pkcT().viewKey = "";
}
// a new connection to v, with my camera and microphone on it
function pkcNew(C, v, their, role, n){
  const pc = new RTCPeerConnection({iceServers:PKC_ICE});
  const p = C.peers[v] = {pc, their, role, n, at:Date.now(), up:false, vid:null, aud:null, stream:null};
  C.stream.getTracks().forEach(t => pc.addTrack(t, C.stream));
  pc.ontrack = e => {
    if (C.peers[v] !== p) return;
    const st = (e.streams && e.streams[0]) || p.stream || new MediaStream();
    if (!e.streams || !e.streams[0]) st.addTrack(e.track);
    p.stream = st;
    if (!p.vid){
      p.vid = document.createElement("video");
      Object.assign(p.vid, {muted:true, autoplay:true, playsInline:true}); p.vid.setAttribute("playsinline", ""); p.vid.className = "pk-vid";
      // the sound plays from its own (hidden) element, so moving the picture round the table never stops it
      p.aud = document.createElement("audio"); p.aud.autoplay = true; p.aud.className = "pk-aud";
      document.body.appendChild(p.aud);
    }
    p.vid.srcObject = st; p.aud.srcObject = st;
    p.aud.play().catch(() => {});
    if (pkcT()) pkcT().viewKey = "";
    pkcDraw();
  };
  pc.onconnectionstatechange = () => {
    if (C.peers[v] !== p) return;
    const s = pc.connectionState;
    if (s === "connected"){ p.up = true; if (pkcT()) pkcT().viewKey = ""; pkcDraw(); }
    else if (s === "failed") pkcFail(C, v, p);
  };
  return p;
}
function pkcFail(C, v, p){
  pkcClose(C, v);
  C.fails = C.fails || {}; C.fails[v] = (C.fails[v] || 0) + 1;
  if (C.fails[v] >= PKC_TRIES && !C.warned[v]){
    C.warned[v] = true;
    toast(`Couldn’t connect to ${pkcT() ? gmName(pkcT().ctx, v) : "a friend"}’s camera: some mobile networks block phone-to-phone video. Wi-Fi usually works.`);
  }
  if (C.fails[v] < PKC_TRIES) setTimeout(pkCamSync, 2000);
}
// the connection details once the phone has found its ways in (or after 3 s, with what it has)
function pkcGathered(pc){
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise(res => {
    const t = setTimeout(res, PKC_GATHER);
    pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete"){ clearTimeout(t); res(); } });
  });
}
async function pkcSend(C, v, p, y){
  await pkcGathered(p.pc);
  if (C.peers[v] !== p || PKC !== C) return;
  await frDb("PUT", `rtc/${C.pid}/x/${pkcPair(C.me, v)}/${C.me}`, {y, d:p.pc.localDescription.sdp, s:C.sess, to:p.their, n:p.n});
}
// who's on, who needs asking, whose answer has come: run whenever the database changes (and every few seconds)
function pkCamSync(){
  const C = PKC; if (!C) return;
  if (!pkcT()) return;                                       // between two games at the same table (Play again)
  if (pkcT().pid !== C.pid){ pkCamStop(true); return; }
  const d = C.data || {}, on = d.on || {}, x = d.x || {}, now = pkcNow(), members = (pkcT().ctx && pkcT().ctx.party && pkcT().ctx.party.m) || {};
  const live = Object.keys(on).filter(v => v !== C.me && members[v] !== undefined && on[v] && typeof on[v].s === "string" && now - (+on[v].t || 0) < PKC_FRESH);
  for (const v of Object.keys(C.peers)) if (!live.includes(v) || C.peers[v].their !== on[v].s) pkcClose(C, v);
  for (const v of live){
    const their = on[v].s, pair = x[pkcPair(C.me, v)] || {}, theirs = pair[v];
    let p = C.peers[v];
    // a connection that never came up: start again
    if (p && !p.up && Date.now() - p.at > PKC_STUCK){ pkcFail(C, v, p); p = null; if ((C.fails[v] || 0) >= PKC_TRIES) continue; }
    if (C.me < v){
      if (!p){
        if (((C.fails || {})[v] || 0) >= PKC_TRIES) continue;
        const mineN = ((pair[C.me] || {}).n || 0) + 1;
        p = pkcNew(C, v, their, "o", mineN);
        p.pc.createOffer().then(o => p.pc.setLocalDescription(o)).then(() => pkcSend(C, v, p, "o")).catch(e => { console.warn("offer", e); pkcFail(C, v, p); });
      } else if (!p.answered && theirs && theirs.y === "a" && theirs.s === their && theirs.to === C.sess && theirs.n === p.n && p.pc.signalingState === "have-local-offer"){
        p.answered = true;
        p.pc.setRemoteDescription({type:"answer", sdp:theirs.d}).catch(e => { console.warn("answer", e); pkcFail(C, v, p); });
      }
    } else if (theirs && theirs.y === "o" && theirs.s === their && theirs.to === C.sess && (!p || p.n !== theirs.n)){
      if (p) pkcClose(C, v);
      p = pkcNew(C, v, their, "a", theirs.n);
      p.pc.setRemoteDescription({type:"offer", sdp:theirs.d}).then(() => p.pc.createAnswer()).then(a => p.pc.setLocalDescription(a))
        .then(() => pkcSend(C, v, p, "a")).catch(e => { console.warn("answer", e); pkcFail(C, v, p); });
    }
  }
}
// after the table is drawn: each face into its seat (the same video element moves, so nothing restarts)
function pkCamPlace(){
  const C = PKC, P = pkcT(); if (!P || !P.box) return;
  if (C) P.box.querySelectorAll(".pk-av[data-cu]").forEach(el => {
    const u = el.dataset.cu, v = u === C.me ? C.own : C.peers[u] && C.peers[u].stream ? C.peers[u].vid : null;
    if (!v) return;
    el.classList.add("cam");
    if (v.parentNode !== el) el.appendChild(v);
    if (v.paused) v.play().catch(() => {});
  });
  pkCamBind(P.box);
}
// tap a face to see it big; tap again to close
function pkCamBig(u){
  const C = PKC, P = pkcT(); if (!C || !P) return;
  const pk = P.box && $(".pk,.ch", P.box); if (!pk) return;
  const st = u === C.me ? C.stream : C.peers[u] && C.peers[u].stream;
  const old = $("#pkBig"); if (old){ const same = old.dataset.u === u; pkCamBigClose(); if (same) return; }
  if (!st) return;
  pk.insertAdjacentHTML("beforeend", `<button class="pk-big ${u === C.me ? "me" : ""}" type="button" id="pkBig" data-u="${esc(u)}" aria-label="Close"><video autoplay muted playsinline></video><b>${u === C.me ? "You" : gmName(P.ctx, u)}</b></button>`);
  const b = $("#pkBig"), vid = b.querySelector("video");
  vid.srcObject = st; vid.play().catch(() => {});
  b.onclick = pkCamBigClose;
}
function pkCamBigClose(){ const b = $("#pkBig"); if (b){ const v = b.querySelector("video"); if (v) v.srcObject = null; b.remove(); } }
