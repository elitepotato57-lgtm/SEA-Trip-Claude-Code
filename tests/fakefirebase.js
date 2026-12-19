// A pretend Firebase for tests: anonymous sign-up, token refresh, and a Realtime Database over REST that keeps data in memory
// and applies the same rules as firebase/database.rules.json (who may read and write what), checked by hand below.
const DB_URL = "https://sea-trip-test-default-rtdb.asia-southeast1.firebasedatabase.app";
const API_KEY = "test-key";
function makeFake(){
  const root = {}, tokens = {}, refresh = {};
  let n = 0, now = 1_800_000_000_000;
  const get = parts => parts.reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), root);
  const put = (parts, v) => {
    let o = root; for (let i = 0; i < parts.length - 1; i++){ if (!o[parts[i]] || typeof o[parts[i]] !== "object") o[parts[i]] = {}; o = o[parts[i]]; }
    const k = parts[parts.length - 1];
    if (v === null || v === undefined) delete o[k]; else o[k] = v;
  };
  const resolve = v => v && typeof v === "object" && v[".sv"] === "timestamp" ? now : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)])) : v;
  // the rules, as in firebase/database.rules.json
  function canRead(uid, p){
    if (!uid) return false;
    const [top, a] = p;
    if (top === "users" || top === "codes") return p.length >= 2;
    if (top === "requests" || top === "share") return a === uid;
    if (top === "loc") return a === uid || get(["share", a, uid]) === true;
    if (top === "groups") return p.length >= 2 && !!get(["groups", a, "members", uid]);
    if (top === "mygroups") return a === uid;
    if (top === "admins") return p.length === 2;
    if (top === "owner") return p.length === 1;
    if (top === "stickerIndex") return true;
    if (top === "stickers") return p.length >= 2;
    if (top === "msgs") return a === uid;
    if (top === "phones") return p.length === 2 && (a === uid || get(["pallow", a, uid]) === true);
    if (top === "pallow" || top === "sos") return a === uid;
    if (top === "push") return p.length === 2 && (a === uid || get(["pushok", a, uid]) === true);
    if (top === "pushok" || top === "tripok") return a === uid;
    if (top === "tripl") return p.length >= 2 && (a === uid || get(["tripok", a, uid]) === true);
    if (top === "gkey") return get(["gkeyok", uid]) === true || get(["admins", uid]) === true;
    if (top === "gkeyok") return get(["admins", uid]) === true || (p.length === 2 && a === uid);
    if (top === "gkeyask" || top === "stats") return get(["admins", uid]) === true;
    if (top === "photos") return true;
    if (top === "invites") return a === uid;
    if (top === "parties") return p.length >= 2 && get(["parties", a, "m", uid]) !== undefined;
    if (top === "tally") return p.length >= 2;
    if (top === "pkboard") return true;
    if (top === "poker" || top === "rtc") return p.length >= 2 && get(["parties", a, "m", uid]) !== undefined;
    return false;
  }
  // a poker hand's entry: written once, as yourself, with the database's clock, only the fields the game uses (and not too long)
  const PK_FIELDS = {u:"s", a:4, t:"n", d:4700, v:700, Y:50, R:50, z:64, x:64, sd:50, r:"n", m:"n"};
  function pokerEntryOk(uid, val){
    if (!val || typeof val !== "object" || val.u !== uid || val.t !== now || typeof val.a !== "string") return false;
    return Object.entries(val).every(([k, v]) => { const f = PK_FIELDS[k]; return f === "n" ? typeof v === "number" : f === "s" ? typeof v === "string" : typeof f === "number" && typeof v === "string" && v.length <= f; });
  }
  function canWrite(uid, p, val){
    if (!uid) return false;
    const [top, a, b] = p;
    if (top === "users" || top === "share" || top === "loc") return a === uid && (top !== "loc" || p.length === 2);
    if (top === "codes") { if (!/^[A-Z2-9]{6}$/.test(a)) return false; const cur = get(p); return (cur === undefined && val === uid) || (cur === uid && val == null); }
    if (top === "requests") return p.length === 3 && (uid === b || uid === a);
    if (top === "groups"){
      const isMember = !!get(["groups", a, "members", uid]);
      // members add people; only the owner (owner/, Dylan's phone) takes people out or deletes the group's name
      const isAdmin = get(["owner"]) === uid;
      if (p[2] === "members" && p.length === 4) return (isMember && isAdmin) || (isMember && get(p) === undefined && val != null) || (get(["groups", a]) === undefined && p[3] === uid);
      if (p[2] === "n" && p.length === 3) return isMember && (val != null || isAdmin);
      if (p[2] === "items" && p.length === 4) return isMember;
      // group chats: members post as themselves; you delete your own messages; the owner can clear the whole chat
      if (p[2] === "chat" && p.length === 3) return isMember && isAdmin && val == null;
      if (p[2] === "chat" && p.length === 4){
        if (!isMember) return false;
        const cur = get(p);
        if (cur === undefined) return !!val && val.f === uid && val.t <= now && !!(val.x || val.s || val.p) && (!val.x || (typeof val.x === "string" && val.x.length <= 1000)) && (!val.p || (val.p.id && val.p.n && (!val.p.snap || (typeof val.p.snap === "string" && val.p.snap.length < 6000))));
        return val == null && (cur.f === uid || isAdmin);
      }
      if (p[2] === "ff" && p.length === 3) return isMember && (val == null || (typeof val === "string" && val.length <= 80));      // the Trip tally's shared forfeit
      return false;
    }
    if (top === "mygroups") return p.length === 3 && (a === uid || !!get(["groups", b, "members", uid]));
    if (top === "owner") return p.length === 1 && get(["owner"]) === undefined && val === uid && get(["admins", uid]) === true;
    if (top === "admins") return p.length === 2 && (get(["admins", uid]) === true || (a === uid && get(["admins"]) === undefined));
    if (top === "stickerIndex" || top === "stickers") return p.length === 2 && get(["admins", uid]) === true && (val == null || top === "stickerIndex" || (val.d && val.d.length < 300000 && val.d.startsWith("data:image/")));
    if (top === "msgs") return p.length === 3 && (uid === a || (get(p) === undefined && val && val.f === uid));
    if (top === "phones") return p.length === 2 && a === uid && (val == null || (typeof val === "string" && /^\+[0-9]{7,15}$/.test(val)));
    if (top === "pallow") return a === uid;
    if (top === "push") return p.length === 2 && a === uid && (val == null || (typeof val.endpoint === "string" && val.endpoint.startsWith("https://") && val.endpoint.length < 600 && typeof val.p256dh === "string" && typeof val.auth === "string"));
    if (top === "pushok") return a === uid && p.length <= 3;
    if (top === "tripok") return a === uid && p.length <= 3;
    if (top === "tripl") return p.length === 2 && a === uid && (val == null || (typeof val.n === "string" && val.n.length <= 60 && val.s != null && val.p != null && typeof val.p === "object"));
    if (top === "gkey" || top === "gkeyok") return get(["admins", uid]) === true && (top === "gkey" ? p.length === 1 : p.length === 2);
    if (top === "gkeyask") return p.length === 2 && (a === uid || get(["admins", uid]) === true);
    if (top === "stats") return p.length >= 2 && a === uid;
    if (top === "sos") return p.length === 3 && (uid === b || uid === a) && (val == null || (val.t <= now && !!val.n && (!val.cl || String(val.cl).startsWith("https://"))));
    if (top === "photos") return p.length === 2 && get(["admins", uid]) === true && (val == null || (typeof val === "string" && val.length < 40000 && val.startsWith("data:image/jpeg;base64,")));
    if (top === "invites") return p.length === 3 && (uid === b || uid === a);
    if (top === "parties"){
      // a member of the game (in m) can change any of it; anyone can start a new one with themselves in m
      if (p.length < 2) return false;
      if (get(["parties", a, "m", uid]) !== undefined) return true;
      return p.length === 2 && get(["parties", a]) === undefined && !!val && !!val.m && val.m[uid] !== undefined && !!val.g && !!val.h;
    }
    // pkboard/{uid}/{pid_k}: the poker leaderboard, each phone's own tokens up or down in each game
    if (top === "pkboard") return a === uid && p.length === 3 && p[2].length <= 60 && (val == null || (typeof val === "object" && Object.keys(val).sort().join() === "n,t" && typeof val.n === "number" && Math.abs(val.n) <= 1e9 && val.t === now));
    if (top === "tally") return a === uid && p.length >= 2 && (p.length !== 3 || val == null || (typeof val.w === "number" && typeof val.p === "number"));
    if (top === "poker"){
      // poker/{pid}/{k}: only the game's host may clear a finished game; hands are added to, never changed; t/{uid} is each phone's own note
      if (get(["parties", a, "m", uid]) === undefined) return false;
      if (p.length === 3) return val == null && get(["parties", a, "h"]) === uid;
      if (p[3] === "h" && p.length === 6) return get(p) === undefined && pokerEntryOk(uid, val);
      if (p[3] === "t" && p.length === 5) return p[4] === uid && (val == null || (typeof val.n === "number" && typeof val.tab === "string" && val.tab.length < 20000));
      return false;
    }
    if (top === "rtc"){
      // rtc/{pid}: the camera's hello at a game. on/{uid} "my camera is on"; x/{a_b}/{uid} my half of a pair's connection details
      if (get(["parties", a, "m", uid]) === undefined) return false;
      const sh = (v, n) => typeof v === "string" && v.length <= n;
      if (p[2] === "on" && p.length === 4) return p[3] === uid && (val == null || (Object.keys(val).every(k => ["s", "t"].includes(k)) && sh(val.s, 24) && val.t === now));
      if (p[2] === "x" && p.length === 5) return p[4] === uid && p[3].includes(uid) && (val == null || (Object.keys(val).every(k => ["y", "d", "s", "to", "n"].includes(k))
        && (val.y === "o" || val.y === "a") && sh(val.d, 16000) && sh(val.s, 24) && sh(val.to, 24) && typeof val.n === "number"));
      return false;
    }
    return false;
  }
  // keys for POST like Firebase's push ids: they sort in the order they were made
  const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
  let pushN = 0;
  const pushId = () => { let t = now, a = "", c = ++pushN, b = ""; for (let i = 0; i < 8; i++){ a = PUSH[t % 64] + a; t = Math.floor(t / 64); } for (let i = 0; i < 12; i++){ b = PUSH[c % 64] + b; c = Math.floor(c / 64); } return a + b; };
  // orderBy="$key" with startAt / endAt / limitToLast, as Firebase's REST queries do it (keys compared as text)
  function query(v, sp){
    if (!sp.has("orderBy") || !v || typeof v !== "object") return v;
    if (JSON.parse(sp.get("orderBy")) !== "$key") throw new Error("only $key ordering is pretended");
    let keys = Object.keys(v).sort();
    if (sp.has("startAt")){ const s = JSON.parse(sp.get("startAt")); keys = keys.filter(k => k >= s); }
    if (sp.has("endAt")){ const e = JSON.parse(sp.get("endAt")); keys = keys.filter(k => k <= e); }
    if (sp.has("limitToLast")) keys = keys.slice(-+sp.get("limitToLast"));
    return Object.fromEntries(keys.map(k => [k, v[k]]));
  }
  const json = (status, body) => ({ok:status >= 200 && status < 300, status, json:async () => body, text:async () => JSON.stringify(body)});
  async function fetchFake(url, opts = {}){
    const u = new URL(url), method = (opts.method || "GET").toUpperCase();
    if (u.hostname === "identitytoolkit.googleapis.com"){
      if (u.searchParams.get("key") !== API_KEY) return json(400, {error:{message:"API key not valid"}});
      // tokens look like Firebase's (three dot-separated parts, the middle one saying who), so the push worker can read them
      const uid = "u" + (++n), tok = "h." + Buffer.from(JSON.stringify({user_id:uid})).toString("base64url") + ".s" + n, ref = "r" + uid; tokens[tok] = uid; refresh[ref] = uid;
      return json(200, {localId:uid, idToken:tok, refreshToken:ref, expiresIn:"3600"});
    }
    if (u.hostname === "securetoken.googleapis.com"){
      const ref = new URLSearchParams(opts.body).get("refresh_token"), uid = refresh[ref];
      if (!uid) return json(400, {error:{message:"INVALID_REFRESH_TOKEN"}});
      const tok = "t" + uid + "-" + (++n); tokens[tok] = uid;
      return json(200, {user_id:uid, id_token:tok, refresh_token:ref, expires_in:"3600"});
    }
    if (url.startsWith(DB_URL)){
      const uid = tokens[u.searchParams.get("auth")];
      const parts = decodeURIComponent(u.pathname.replace(/\.json$/, "")).split("/").filter(Boolean);
      if (method === "GET"){ if (!canRead(uid, parts)) return json(401, {error:"Permission denied"}); const v = query(get(parts), u.searchParams); return json(200, v === undefined ? null : v); }
      const body = opts.body != null ? JSON.parse(opts.body) : null;
      if (method === "DELETE"){ if (!canWrite(uid, parts, null)) return json(401, {error:"Permission denied"}); put(parts, null); return json(200, null); }
      if (method === "PUT"){ const v = resolve(body); if (!canWrite(uid, parts, v)) return json(401, {error:"Permission denied"}); put(parts, v); return json(200, v); }
      if (method === "POST"){ const k = pushId(), v = resolve(body), at = parts.concat(k); if (!canWrite(uid, at, v)) return json(401, {error:"Permission denied"}); put(at, v); return json(200, {name:k}); }
      if (method === "PATCH"){ if (!canWrite(uid, parts, body)) return json(401, {error:"Permission denied"}); for (const [k, v] of Object.entries(body)) put(parts.concat(k), resolve(v)); return json(200, body); }
    }
    return json(404, {error:"not handled: " + url});
  }
  return {fetch:fetchFake, root, tick:ms => { now += ms; }, get now(){ return now; }};
}
module.exports = {makeFake, DB_URL, API_KEY};
