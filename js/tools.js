/* ============================================================
   60-tools: the Tools hub (backpacker toolkit), currency, translator and phrasebook, settings
   Budget, weather, Wi-Fi, guide, emergency, assistant and deals are in 65-tools-more.
   ============================================================ */
const TOOLS = [
  {id:"currency", l:"Currency", d:"Baht and other rates, works offline", ic:"cash"},
  {id:"translate", l:"Translator", get d(){ return `${phrasebook().name} phrasebook and live translation`; }, ic:"lang", alt:1},
  // the camera translator needed Google Cloud Vision (a billing account), so it is hidden; the Translator page explains the free phone apps instead
  {id:"camera", l:"Camera translator", d:"Point at a menu or sign", ic:"camera", hidden:true},
  {id:"docs", l:"Documents", d:"Boarding passes, bookings, TDAC", ic:"folder"},
  // Budget is hidden for now: its page and everyone's saved spending are kept (js/tools-more.js), it just has no tile
  {id:"budget", l:"Budget", d:"Set a budget, log what you spend", ic:"wallet", alt:1, hidden:true},
  // Trip money (Dylan, 1 Dec 2026): the budgeting page made as a Claude artifact, now its own page in the app (money/index.html)
  {id:"money", l:"Trip money", d:"Daily budget, what you've spent, Monzo import", ic:"wallet"},
  {id:"split", l:"Split costs", d:"Who paid, who owes, settle up", ic:"cash", alt:1, hidden:true},   // now inside Friends
  {id:"friends", l:"Friends", d:"See mates on the map, choose who sees you", ic:"users"},
  {id:"weather", l:"Weather", d:"Now and the next 7 days", ic:"cloudsun"},
  {id:"transport", l:"Transport", d:"Buses, trains, ferries and flights", ic:"bus"},
  {id:"wifi", l:"Wi-Fi finder", d:"Opens the map on places with Wi-Fi", ic:"wifi", alt:1},
  {id:"guide", get l(){ return ((D.countries[S.country] && ["ID", "KH", "VN", "LA", "SG", "MY"].includes(S.country)) ? D.countries[S.country].name : "Thailand") + " guide"; }, d:"Entry rules, money, customs", ic:"book"},
  {id:"emergency", l:"Emergency", d:"Numbers, hospitals, embassy", ic:"siren", alt:1},
  {id:"assistant", l:"Trip assistant", d:"Ask about stays, food, journeys", ic:"spark"},
  {id:"deals", l:"Deals", d:"Where genuine offers are posted", ic:"tag", alt:1},
  {id:"developer", l:"Developer", d:"Stickers, developers, Design Lab", ic:"cog", get hidden(){ return S.dev !== true; }}
];
// the order of the tiles on Tools (anything not listed goes after, in the order above)
const TOOL_ORDER = ["friends", "translate", "currency", "money", "emergency", "docs", "trips", "wifi", "weather", "deals", "guide", "assistant", "transport", "developer"];
const toolsInOrder = () => TOOLS.filter(t => !t.hidden).sort((a, b) => ((TOOL_ORDER.indexOf(a.id) + 1) || 99) - ((TOOL_ORDER.indexOf(b.id) + 1) || 99));
const TOOL_PAGES = {};          // id -> {render(root), title}; filled in by each tool below
/* Experiment tools-groups: no tiles that repeat other buttons (Transport is a tab, Settings and Saved are in the header,
   Wi-Fi and the Essentials grid are on the map, Deals' free things are Activities' Free filter, the Trip assistant answers in the
   map search). What's left is grouped: Right now, Our trip, Read up. */
EXPERIMENTS.push({id:"tools-groups", n:"Tools: fewer tiles, in groups", d:"Hides tiles that repeat other buttons (Transport, Settings, Saved, Wi-Fi, Essentials, Deals, assistant) and groups the rest."});
const TOOL_GROUPS = [["Right now", ["emergency", "friends", "translate", "currency", "weather"]], ["Our trip", ["money", "docs", "trips", "offline", "discover", "developer"]], ["Read up", ["guide"]]];
function toolsGroupedHTML(){
  const extra = {offline:{id:"offline", l:"Offline & backup", d:"Save cities for no signal, back up", ic:"download", href:"#tools/offline"},
    discover:{id:"discover", l:"Discover", d:"Destinations at a glance", ic:"compass", href:"#discover"}};
  const byId = id => extra[id] || TOOLS.find(t => t.id === id && !t.hidden);
  return TOOL_GROUPS.map(([g, ids]) => { const ts = ids.map(byId).filter(Boolean); return ts.length ? `<div class="sect"><h2>${g}</h2></div>
    <div class="tgrid tgroup">${ts.map((t, i) => `<a class="tool ${i % 2 ? "alt" : ""}" href="${t.href || "#tools/" + t.id}"><span class="ti">${icon(t.ic)}</span><span><b>${t.l}</b><small>${t.d}</small></span></a>`).join("")}</div>` : ""; }).join("");
}
function renderTools(){
  const root = $("#pageview"), sub = ui.sub;
  if (sub === "transport"){ root.innerHTML = transportPage(); bindTransport(); return; }
  if (sub === "settings"){ root.innerHTML = setupPage(); bindSetup(); return; }
  const [page, arg] = (sub || "").split("?");
  if (page && TOOL_PAGES[page]){ TOOL_PAGES[page](root, arg || ""); return; }
  const c = D.countries[S.country];
  if (exp("tools-groups")){ root.innerHTML = hero({title:"Tools", sub:`Backpacker toolkit for ${c.name}`, img:HERO_IMG.tools}) + `<div class="page tools-grouped">${toolsGroupedHTML()}</div>`; return; }
  root.innerHTML = hero({title:"Tools", sub:`Backpacker toolkit for ${c.name}`, img:HERO_IMG.tools}) + `<div class="page">
    <div class="tgrid">${toolsInOrder().map((t, i) => `<a class="tool ${i % 2 ? "alt" : ""}" href="${t.href || "#tools/" + t.id}"><span class="ti">${icon(t.ic)}</span><span><b>${t.l}</b><small>${t.d}</small></span></a>`).join("")}</div>
    <div class="sect"><h2>Essentials nearby</h2><a href="#map" id="t-essmap">View on map</a></div>
    <div class="egrid">${["laundry","atm","pharmacy","water","shop","supermarket","sim","hospital"].map(id => { const e = ESS_BY_ID[id]; return `<button class="ebtn" type="button" data-ess="${id}">${icon(e.ic)}${e.l.replace(" and minimarts", "")}</button>`; }).join("")}</div>
    ${explain("tools-ess", `<p class="note" style="margin-top:8px">Opens the map on that service around ${esc(focusPt().none ? c.name : focusLabel())}.</p>`)}
    <div class="sect"><h2>App</h2></div>
    <div class="tgrid"><a class="tool" href="#saved"><span class="ti">${icon("bookmark")}</span><span><b>Saved places</b><small>${Object.keys(S.saved).length} saved on this phone</small></span></a>
      <a class="tool alt" href="#tools/settings"><span class="ti">${icon("cog")}</span><span><b>Settings</b><small>Location, rates, data</small></span></a>
      <a class="tool" href="#discover"><span class="ti">${icon("compass")}</span><span><b>Discover Thailand</b><small>Destinations at a glance</small></span></a>
      <a class="tool alt" href="#tools/offline"><span class="ti">${icon("download")}</span><span><b>Offline & backup</b><small>${Object.keys(S.packs || {}).length ? Object.keys(S.packs).length + " cit" + (Object.keys(S.packs).length === 1 ? "y" : "ies") + " saved" : "Save cities, back up your trip"}</small></span></a></div>
  </div>`;
  root.querySelectorAll("[data-ess]").forEach(b => b.onclick = () => showEssentialOnMap(b.dataset.ess));
  $("#t-essmap").onclick = e => { e.preventDefault(); ui.essOpen = true; go("#map"); };
}
const toolHero = (title, sub) => hero({title, sub, back:["#tools", "Tools"]});
/* Trip money (money/index.html) inside the app like any other tool (Dylan, 2 Dec 2026): the Tools header and back arrow, the
   app's tab bar, and the page itself in a frame below (same phone storage, so nothing it saved is lost) */
// Trip money experiments (Dylan, 6 Dec 2026): each a switch in Tools › Developer › Experiments, off for everyone by default.
// The Trip money page reads the same switches (localStorage sea-exp-v1) inside its frame.
[["tm-forecast", "Trip money: how long the pot lasts", "Under the money pot: how many days it lasts at your usual spending, and how much a day keeps it going to the trip's end date."],
 ["tm-countries", "Trip money: a budget for each country", "A different daily budget for Thailand, Vietnam, Cambodia and the rest (set in Trip money › Settings). Each day is judged against the country you spent in, by its money."],
 ["tm-calendar", "Trip money: calendar", "A month calendar on Today: each day green when on budget, amber a little over, red well over. Tap a day to see what you spent."],
 ["tm-caps", "Trip money: weekly limits", "A weekly limit for any category, say £30 on alcohol (Trip money › Settings). Bars on Today, and a warning when adding a spend."],
 ["tm-memory", "Trip money: what you paid last time", "When adding something you've bought before, shows what you paid last time and the usual range. Handy for haggling."],
 ["tm-places", "Trip money: spending by place", "New spends are tagged with the town you're in (from the app's location), and Today shows what each place cost a day."],
 ["tm-tags", "Trip money: #tags", "Put #fullmoon or #pai in a spend's name or note; Activity gets a chip for each tag with its total."],
 ["tm-stats", "Trip money: trip stats", "Beers counted and their average price, the biggest spend, the priciest and cheapest days, and days in a row on budget."],
 ["tm-nights", "Trip money: nights out", "Spends between 7pm and 5am with a drink among them are grouped into nights out, with what each night cost."],
 ["tm-receipts", "Trip money: receipt photos", "Add a photo of the receipt to any spend (kept on the phone only). Useful for insurance claims or disputes."],
 ["tm-nudge", "Trip money: reminders", "A reminder on Today in the evening when nothing's been logged, and what a day gets you back on budget this week."],
 ["tm-split", "Trip money: send to Split costs", "A button on a spend that opens Split costs with what it was and the amount filled in."]
].forEach(([id, n, d]) => EXPERIMENTS.push({id, n, d}));
// the trip destination you're in (within 40 km of the phone's last position), for Trip money's spending by place
function hereTown(){
  const p = (typeof geoFresh === "function" && geoFresh()) || (userLoc && (locStatus === "ok" || locStatus === "test") ? userLoc : null);
  if (!p) return "";
  let best = "", bd = 40;
  for (const c of D.cities){ const k = dist({lat:p.lat, lng:p.lng}, {lat:c[1], lng:c[2]}); if (k < bd){ bd = k; best = c[0]; } }
  return best;
}
TOOL_PAGES.money = root => {
  root.innerHTML = `<div class="money-wrap">${toolHero("Trip money", "Daily budget, what you've spent, your money pot")}<iframe class="money-frame" src="money/index.html" title="Trip money"></iframe></div>`;
};

/* ---------- currency ---------- */
const HOME_CURS = ["GBP", "USD", "EUR", "AUD"];
let conv = {cur:null, home:"GBP", gbp:"10", loc:""};
async function refreshLiveRates(force){
  if (!force && S.live && Date.now() - S.live.at < 12 * 3600e3) return S.live;
  const urls = ["https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/gbp.json", "https://latest.currency-api.pages.dev/v1/currencies/gbp.json"];
  for (const u of urls){
    try {
      const j = await getJSON(u, {timeout:9000});
      const rates = {};
      Object.keys(D.rates).forEach(k => { const v = j.gbp && j.gbp[k.toLowerCase()]; if (k !== "GBP" && v > 0) rates[k] = v; });
      if (!rates.THB) continue;
      S.live = {at:Date.now(), date:j.date, rates}; persist();
      return S.live;
    } catch(e){}
  }
  return null;
}
function curOptions(sel, list){
  return list.map(k => `<option value="${k}" ${k === sel ? "selected" : ""}>${k} (${CUR_NAME[k]})</option>`).join("");
}
const cross = (v, from, to) => from === to ? v : v / rate(from) * rate(to);         // every rate is "per £1"
TOOL_PAGES.currency = root => {
  const c = D.countries[S.country];
  if (!conv.cur || conv.lastCountry !== S.country){ conv.cur = c.cur; conv.lastCountry = S.country; conv.loc = ""; }
  const locals = [c.cur, ...c.alt, ...Object.keys(D.rates).filter(k => k !== c.cur && !c.alt.includes(k) && k !== conv.home)];
  const r = cross(1, conv.home, conv.cur);
  const homeVal = conv.gbp !== "" ? +conv.gbp : null;
  const locVal = conv.loc !== "" ? conv.loc : (homeVal != null ? String(Math.round(homeVal * r * 100) / 100) : "");
  const quick = (NOTES[conv.cur] || []).map(n => `<div><span>${money(n, conv.cur)}</span><b>${money(cross(n, conv.cur, conv.home), conv.home)}</b></div>`).join("");
  const live = S.live && S.live.rates[conv.cur];
  root.innerHTML = toolHero("Currency", `Money for ${c.name}`) + `<div class="page">
  <section class="block" aria-labelledby="h-conv">
    <h2 id="h-conv">Money converter</h2>
    <div class="conv" style="margin-top:8px">
      <label class="field"><select id="cv-cur" aria-label="Local currency">${curOptions(conv.cur, locals)}</select><input class="big-in" inputmode="decimal" id="cv-loc" value="${esc(locVal)}" aria-label="Amount in local currency"></label>
      <span style="padding-bottom:12px;color:var(--muted)">${icon("swap")}</span>
      <label class="field"><select id="cv-home" aria-label="Your currency">${curOptions(conv.home, HOME_CURS)}</select><input class="big-in" inputmode="decimal" id="cv-gbp" value="${esc(conv.gbp)}" aria-label="Amount in your currency"></label>
    </div>
    <p class="note" style="margin-top:10px" id="cv-note">${money(r, conv.cur)} = ${money(1, conv.home)}. ${esc(S.rates[conv.cur] > 0 ? "Using your own rate." : live ? `Live mid-market rate, updated ${S.live.date}.` : `Built-in rate (${D.rates[conv.cur].note}).`)} Cash exchanges and cards give a little less.</p>
    <div class="row" style="margin-top:8px"><button class="btn small" type="button" id="cv-refresh">${icon("swap","i s")}Update rates now</button><a class="btn small ghost" href="#tools/settings">Set my own rate</a></div>
    <div class="quick" aria-label="Common notes">${quick}</div>
  </section>
  <p class="note">Rates come free from the open currency-api project (updated daily) and are saved on your phone, so the converter keeps working with no signal. Built-in fallback rates were checked on ${esc(D.checked)}.</p></div>`;
  const hIn = $("#cv-gbp"), lIn = $("#cv-loc");
  const num = s => { const v = parseFloat(String(s).replace(/,/g, "")); return isNaN(v) ? null : v; };
  hIn.oninput = () => { conv.gbp = hIn.value; conv.loc = ""; const v = num(hIn.value); lIn.value = v == null ? "" : String(Math.round(cross(v, conv.home, conv.cur) * 100) / 100); };
  lIn.oninput = () => { conv.loc = lIn.value; const v = num(lIn.value); const g = v == null ? "" : String(Math.round(cross(v, conv.cur, conv.home) * 100) / 100); hIn.value = g; conv.gbp = g; };
  $("#cv-cur").onchange = e => { conv.cur = e.target.value; conv.loc = ""; renderPage(); };
  $("#cv-home").onchange = e => { conv.home = e.target.value; if (conv.cur === conv.home) conv.cur = c.cur === conv.home ? "THB" : c.cur; conv.loc = ""; renderPage(); };
  $("#cv-refresh").onclick = async () => { toast("Checking rates…"); const l = await refreshLiveRates(true); toast(l ? `Rates updated (${l.date})` : "Couldn’t reach the rates service. Using saved rates."); if (ui.sub === "currency") renderPage(); };
  refreshLiveRates(false).then(l => { if (l && !live && ui.view === "tools" && ui.sub === "currency" && document.activeElement !== hIn && document.activeElement !== lIn) renderPage(); });
};

// the phones' own camera translators are free, work offline once the language is downloaded, and read Thai far better than
// anything that runs inside a web page (see progress.md: Tesseract's Thai model on real signs was mostly guesswork)
const CAMERA_TIP = `<details class="more" style="margin:2px 0 10px"><summary>${icon("camera", "i s")} Translate a menu or sign with the camera</summary>
  <ul class="known note" style="margin-top:6px"><li><b>iPhone:</b> open the Camera, point at the writing, tap the text icon in the corner, then <b>Translate</b>. Or use Apple’s Translate app › Camera.</li>
  <li><b>Android:</b> open Google Translate › Camera (or Google Lens). Download Thai or Indonesian in Translate first and it works with no signal.</li>
  <li><b>Khmer:</b> Apple’s Translate app doesn’t have it, so use Google Translate (free on iPhone too) and download Khmer in it before you go.</li></ul>
  <p class="note">Both are free. This app’s own camera translator is switched off: it needed a paid Google service.</p></details>`;
/* ---------- translator and phrasebook ---------- */
const TR_LANGS = [["th", "Thai"], ["km", "Khmer (Cambodia)"], ["vi", "Vietnamese"], ["lo", "Lao"], ["ms", "Malay"], ["id", "Indonesian"], ["zh-CN", "Chinese (Mandarin)"]];
const TR_VOICE = {th:"th-TH", km:"km-KH", vi:"vi-VN", lo:"lo-LA", ms:"ms-MY", id:"id-ID", "zh-CN":"zh-CN", en:"en-GB"};
const trState = {text:"", lang:null, out:"", outFor:"", status:"", via:"", rev:false};
const trLang = () => trState.lang || (S.country === "SG" ? "zh-CN" : (TR_LANGS.find(l => l[0] === D.countries[S.country].lang) || TR_LANGS[0])[0]);
let trCache = {}; try { trCache = JSON.parse(localStorage.getItem("tr-cache") || "{}"); } catch(e){}
function paintTranslation(){
  const el = $("#tr-out"); if (!el) return;
  if (trState.status === "error"){ const pk = lpFor(trLang()); el.innerHTML = `<p class="note">Couldn’t translate. Check your signal and try again. The phrasebook below works offline${pk && !lpHave[pk] ? `, and so does anything else once the ${esc(lpIndex.langs[pk].name)} pack below is downloaded` : ""}.</p>`; return; }
  if (trState.status === "limit"){ el.innerHTML = `<p class="note">The free translation service has reached today’s limit. The phrasebook below still works, or add a Google key in <a href="#tools/settings">Settings</a>.</p>`; return; }
  if (trState.status === "book"){ el.innerHTML = `<button class="btn" type="button" id="tr-mt">Machine translation too</button>`; $("#tr-mt").onclick = () => doTranslate(true); return; }
  if (!trState.out){ el.innerHTML = trState.status === "busy" ? `<p class="note">Translating…</p>` : ""; return; }
  const outLang = trState.rev ? "en" : trLang();
  const sayIt = outLang === "th" && thaiRom.has(trState.out) ? `<div class="tr-say">Say (approximate): ${esc(thaiRom.text(trState.out, "easy"))}</div><p class="note">Worked out on your phone from the Thai letters, so it’s only a rough guide. Tap the speaker to hear it.</p>`
    : !trState.rev && ["km", "lo", "zh-CN"].includes(outLang) ? `<p class="note">No pronunciation guide for this language yet. Tap the speaker to hear it.</p>` : "";
  el.innerHTML = `<div class="tr-res"><div class="tr-text" lang="${esc(outLang)}">${esc(trState.out)}${sayIt}</div><button class="icon-btn" id="tr-say" type="button" aria-label="Read it out loud">${icon("speaker")}</button></div>
    <p class="note" style="margin-top:6px">${trState.book && trState.book.best ? "Machine translation, for comparison: the phrasebook’s is the one to trust. " : ""}${trState.via === "google" ? "Translated by Google." : trState.via === "offline" ? "Translated on your phone by Mozilla’s offline pack (works with no signal). Machine translation can be wrong, so keep it simple." : "Translated by MyMemory (free service). Machine translation can be wrong, so keep it simple."}</p>`;
  $("#tr-say").onclick = () => speak(trState.out, outLang);
}
// how to say a phrase: the phrasebook's own guide, else (Thai) worked out from the letters
function pfGuide(e, built, lang){
  const r = built ? built.rom : (e.easy || e.rom || "");
  if (r) return r;
  const say = (built ? built.say : e.say).replace(PF_GAP_ALL, " … ");
  return lang === "th" && thaiRom.has(say) ? thaiRom.text(say, "easy") : "";
}
const pfSource = (e, lang) => e.src === "wv" ? `Wikivoyage’s ${WV_LANGS[lang] || ""} phrasebook` : "this app’s checked phrasebook";
// the checked phrases for what's typed (findPhrases), above the machine translation
function paintBook(){
  const el = $("#tr-book"); if (!el) return;
  const f = trState.book || {best:null, close:[]}, lang = trLang(), rev = trState.rev;
  if (!f.best && !f.close.length){ el.innerHTML = ""; return; }
  let h = "";
  if (f.best){
    const b = f.best, e = b.e, say = b.built ? b.built.say : e.say, en = b.built ? b.built.en : e.en, guide = pfGuide(e, b.built, lang);
    const meMe = lang === "th" && /ผม\/(ดิ)?ฉัน/.test(say) ? " ผม/ดิฉัน: a man says ผม (pŏm), a woman ดิฉัน (dì-chăn) or ฉัน (chăn); say just one." : "";
    h += `<div class="pf-best"><div class="pf-tag">${icon("check", "i s")} ${b.built ? "Put together from the phrasebook" : "From the phrasebook"}</div>
      <div class="tr-res"><div class="tr-text" lang="${rev ? "en" : esc(lang)}">${esc(rev ? en : say)}${!rev && guide ? `<div class="tr-say">Say: ${esc(guide)}</div>` : ""}${rev ? `<div class="pf-orig" lang="${esc(lang)}">${esc(say)}</div>` : ""}</div>
      <button class="icon-btn" type="button" data-pfsay="best" aria-label="Read it out loud">${icon("speaker")}</button></div>
      <p class="note" style="margin-top:6px">${rev ? "" : `“${esc(en)}”${e.note ? ` (${esc(e.note)})` : ""}. `}From ${pfSource(e, lang)}${b.built && b.built.word && b.built.word.name ? ", with the name as you typed it" : ""}. Works with no signal.${meMe}</p></div>`;
  }
  if (f.close.length) h += `<div class="pf-close"><div class="pf-h">${f.best ? "Also close" : "Close phrases from the phrasebook"}</div>${f.close.map((c, i) => {
    const g = pfGuide(c.e, null, lang);
    return `<div class="phrase"><span class="en">${esc(c.e.en)}${c.e.note ? ` (${esc(c.e.note)})` : ""}</span><button class="icon-btn" type="button" data-pfsay="${i}" aria-label="Hear it">${icon("speaker")}</button><span class="th" lang="${esc(lang)}">${esc(c.e.say)}</span>${g ? `<span class="say">Say: ${esc(g)}</span>` : ""}</div>`;
  }).join("")}</div>`;
  el.innerHTML = h;
  el.querySelectorAll("[data-pfsay]").forEach(btn => btn.onclick = () => {
    const best = btn.dataset.pfsay === "best", r = best ? f.best : f.close[+btn.dataset.pfsay];
    if (rev && best) speak(r.built ? r.built.en : r.e.en, "en");
    else speak((r.built ? r.built.say : r.e.say).replace(PF_GAP_ALL, " "), lang);
  });
}
// Google when there's a key and signal (the best), else the offline pack if it's downloaded, else the free MyMemory service
async function translateVia(text, from, to){
  if (googleKey() && navigator.onLine !== false){
    try {
      const r = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${enc(googleKey())}`, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({q:text, source:from, target:to, format:"text"})});
      const j = await r.json();
      if (r.ok && j.data) return {out:j.data.translations[0].translatedText, via:"google"};
    } catch(e){}
  }
  try { await lpLoadIndex(); } catch(e){}
  const pk = lpLangOf(from, to);
  if (pk && await lpUsable(pk)){
    let t = null;
    try { return {out:await Promise.race([lpTranslate(text, from, to), new Promise((_, rej) => { t = setTimeout(() => rej(new Error("slow")), 30000); })]), via:"offline"}; }
    catch(e){ lpReset("failed"); paintPack(); }
    finally { clearTimeout(t); }
  }
  // free fallback, no key: MyMemory allows about 5,000 characters a day from one connection
  const j = await getJSON(`https://api.mymemory.translated.net/get?q=${enc(text)}&langpair=${enc(from.slice(0, 2))}|${enc(to === "zh-CN" ? "zh-CN" : to)}`, {timeout:10000});
  if (j.quotaFinished || /MYMEMORY WARNING/i.test((j.responseData && j.responseData.translatedText) || "")) { const e = new Error("limit"); e.limit = true; throw e; }
  if (!j.responseData || !j.responseData.translatedText) throw new Error("failed");
  return {out:j.responseData.translatedText, via:"mymemory"};
}
// force: machine-translate even when the phrasebook already has it
async function doTranslate(force){
  const text = trState.text.trim(), lang = trLang(), rev = trState.rev;
  trState.book = text ? findPhrases(text, lang, rev) : null; paintBook();
  if (!text){ trState.out = ""; trState.status = ""; paintTranslation(); return; }
  const k = (rev ? "<" : "") + lang + "|" + text;
  // a checked phrase says it: no need to ask a machine (it saves the free service's daily allowance too)
  if (trState.book && trState.book.best && force !== true && !trCache[k]){ trState.out = ""; trState.status = "book"; paintTranslation(); return; }
  if (trCache[k]){ trState.out = trCache[k].o || trCache[k]; trState.via = trCache[k].v || "google"; trState.status = ""; paintTranslation(); return; }
  trState.status = "busy"; if (trState.outFor !== k) trState.out = ""; paintTranslation();
  try {
    const res = await translateVia(text, rev ? lang : "en", rev ? "en" : lang);
    if (trState.text.trim() !== text || trLang() !== lang || trState.rev !== rev) return;
    trState.out = res.out; trState.via = res.via; trState.outFor = k; trState.status = "";
    trCache[k] = {o:res.out, v:res.via};
    const keys = Object.keys(trCache); if (keys.length > 300) delete trCache[keys[0]];
    try { localStorage.setItem("tr-cache", JSON.stringify(trCache)); } catch(e){}
  } catch(e){ trState.status = e.limit ? "limit" : "error"; }
  paintTranslation();
}
function speak(text, lang){
  if (!("speechSynthesis" in window)){ toast("This phone can’t read text out"); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = TR_VOICE[lang] || lang; u.rate = .85;
  const voices = speechSynthesis.getVoices();
  const v = voices.find(x => x.lang.replace("_", "-").toLowerCase() === u.lang.toLowerCase()) || voices.find(x => x.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
  if (v) u.voice = v; else if (voices.length) toast("No voice for this language yet. On iPhone add one in Settings > Accessibility > Spoken Content > Voices.");
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
/* Thai phrasebook: works with no signal. Romanisation is a pronunciation guide, not an official spelling. */
/* Thai phrasebook: works with no signal. Each phrase: English, Thai, the tone-marked romanisation, and an easy say-it-like-it-looks version
   written by hand for English speakers (krap if you're a man, ka if you're a woman). Neither is an official spelling. */
const PHRASES = [
  {t:"Basics", p:[
    ["Hello", "สวัสดี", "sà-wàt-dee", "sa-wat-dee krap / ka"], ["Thank you", "ขอบคุณ", "khàwp khun", "kop-koon krap / ka"], ["Yes", "ใช่", "châi", "chai"], ["No", "ไม่ใช่", "mâi châi", "mai chai"],
    ["Sorry / excuse me", "ขอโทษ", "khǎw thôht", "kor-toht"], ["No problem", "ไม่เป็นไร", "mâi pen rai", "mai pen rai"], ["I don’t understand", "ไม่เข้าใจ", "mâi khâo jai", "mai kao jai"],
    ["Do you speak English?", "พูดภาษาอังกฤษได้ไหม", "phûut phaa-sǎa ang-grìt dâi mái", "poot paa-saa ang-grit dai mai"], ["How are you?", "สบายดีไหม", "sà-baai dee mái", "sa-bai dee mai"]]},
  {t:"Money and shopping", p:[
    ["How much is this?", "อันนี้เท่าไหร่", "an née thâo rài", "an nee tao-rai"], ["Too expensive", "แพงไป", "phaeng pai", "paeng pai"], ["Can you lower the price?", "ลดหน่อยได้ไหม", "lót nòi dâi mái", "lot noi dai mai"],
    ["I’ll take this one", "เอาอันนี้", "ao an née", "ow an nee"], ["Do you take cards?", "รับบัตรไหม", "ráp bàt mái", "rap bat mai"], ["Where is an ATM?", "ตู้เอทีเอ็มอยู่ที่ไหน", "tûu ay-thee-em yùu thêe nǎi", "too ay-tee-em yoo tee-nai"]]},
  {t:"Food", p:[
    ["Not spicy", "ไม่เผ็ด", "mâi phèt", "mai pet"], ["A little spicy", "เผ็ดนิดหน่อย", "phèt nít nòi", "pet nit-noy"], ["I don’t eat meat", "ไม่กินเนื้อสัตว์", "mâi gin néua sàt", "mai gin neua sat"],
    ["No fish sauce", "ไม่ใส่น้ำปลา", "mâi sài nám plaa", "mai sai nam plaa"], ["I’m allergic to peanuts", "แพ้ถั่วลิสง", "pháe thùa lí-sǒng", "pae tua li-song"], ["Water, please", "ขอน้ำเปล่า", "khǎw nám plào", "kor nam plao"],
    ["The bill, please", "เช็คบิลด้วย", "chék bin dûai", "check bin duay"], ["Delicious", "อร่อย", "à-ròi", "a-roy"], ["Takeaway", "ใส่ถุงกลับบ้าน", "sài thǔng glàp bâan", "sai toong glap baan"]]},
  {t:"Getting around", p:[
    ["Where is …?", "…อยู่ที่ไหน", "… yùu thêe nǎi", "… yoo tee-nai"], ["How much to go to …?", "ไป…เท่าไหร่", "pai … thâo rài", "pai … tao-rai"], ["Please use the meter", "เปิดมิเตอร์ด้วย", "pèrt mí-têr dûai", "perd mee-ter duay"],
    ["Stop here", "จอดตรงนี้", "jàwt trong née", "jot trong nee"], ["Turn left", "เลี้ยวซ้าย", "líao sáai", "lee-ow sai"], ["Turn right", "เลี้ยวขวา", "líao khwǎa", "lee-ow kwaa"], ["Straight on", "ตรงไป", "trong pai", "trong pai"],
    ["Bus station", "สถานีขนส่ง", "sà-thǎa-nee khǒn sòng", "sa-taa-nee kon-song"], ["Train station", "สถานีรถไฟ", "sà-thǎa-nee rót fai", "sa-taa-nee rot fai"], ["Pier", "ท่าเรือ", "thâa reua", "taa reua"], ["Airport", "สนามบิน", "sà-nǎam bin", "sa-naam bin"],
    ["What time does it leave?", "ออกกี่โมง", "àwk gèe mohng", "ork gee mong"], ["One ticket to …", "ตั๋วไป…หนึ่งใบ", "tǔa pai … nèung bai", "tua pai … neung bai"]]},
  {t:"Staying", p:[
    ["Do you have a room?", "มีห้องว่างไหม", "mee hâwng wâang mái", "mee hong waang mai"], ["How much per night?", "คืนละเท่าไหร่", "kheun lá thâo rài", "keun la tao-rai"], ["Can I see the room?", "ขอดูห้องได้ไหม", "khǎw duu hâwng dâi mái", "kor doo hong dai mai"],
    ["Is there Wi-Fi?", "มีไวไฟไหม", "mee wai-fai mái", "mee wai-fai mai"], ["Where is the toilet?", "ห้องน้ำอยู่ที่ไหน", "hâwng nám yùu thêe nǎi", "hong naam yoo tee-nai"], ["Where can I do laundry?", "ซักผ้าได้ที่ไหน", "sák phâa dâi thêe nǎi", "sak paa dai tee-nai"]]},
  {t:"Help and health", p:[
    ["Help!", "ช่วยด้วย", "chûai dûai", "chuay duay"], ["Call the police", "เรียกตำรวจ", "rîak tam-rùat", "riak tam-ruat"], ["I need a doctor", "ต้องการหมอ", "tâwng gaan mǎw", "tong-gaan mor"],
    ["Take me to a hospital", "พาไปโรงพยาบาล", "phaa pai rohng phá-yaa-baan", "paa pai rong pa-yaa-baan"], ["I’m lost", "หลงทาง", "lǒng thaang", "long taang"], ["I lost my passport", "หนังสือเดินทางหาย", "nǎng-sěu dern thaang hǎai", "nang-seu dern taang hai"],
    ["It hurts here", "เจ็บตรงนี้", "jèp trong née", "jep trong nee"], ["Pharmacy", "ร้านขายยา", "ráan khǎai yaa", "raan kai yaa"]]},
  {t:"Numbers", p:[
    ["1", "หนึ่ง", "nèung", "neung"], ["2", "สอง", "sǎwng", "song"], ["3", "สาม", "sǎam", "saam"], ["4", "สี่", "sèe", "see"], ["5", "ห้า", "hâa", "haa"], ["6", "หก", "hòk", "hok"], ["7", "เจ็ด", "jèt", "jet"],
    ["8", "แปด", "pàet", "paet"], ["9", "เก้า", "gâo", "gao"], ["10", "สิบ", "sìp", "sip"], ["20", "ยี่สิบ", "yêe sìp", "yee-sip"], ["100", "หนึ่งร้อย", "nèung rói", "neung roy"], ["1,000", "หนึ่งพัน", "nèung phan", "neung pan"]]}
];
/* Indonesian phrasebook: same shape, no tone marks (Indonesian has none). The "Say" line is a guide for English speakers:
   capitals show the stressed part, "uh" is the quiet e, and c always sounds like the ch in "church". */
const PHRASES_ID = [
  {t:"Basics", p:[
    ["Hello / good morning", "Selamat pagi", "", "suh-LAH-mat PAH-gee"], ["Good afternoon", "Selamat siang", "", "suh-LAH-mat SEE-ang"], ["Good evening", "Selamat malam", "", "suh-LAH-mat MAH-lam"],
    ["Thank you", "Terima kasih", "", "tuh-REE-ma KA-see"], ["You’re welcome", "Sama-sama", "", "SA-ma SA-ma"], ["Yes", "Ya", "", "yah"], ["No", "Tidak", "", "TEE-dak"],
    ["Sorry", "Maaf", "", "MA-af"], ["Excuse me (to get past)", "Permisi", "", "per-MEE-see"], ["I don’t understand", "Saya tidak mengerti", "", "SAI-ya TEE-dak muh-NGER-tee"],
    ["Do you speak English?", "Bisa bahasa Inggris?", "", "BEE-sa ba-HA-sa ING-gris"], ["How are you?", "Apa kabar?", "", "A-pa KA-bar"]]},
  {t:"Money and shopping", p:[
    ["How much is this?", "Berapa harganya?", "", "buh-RA-pa har-GA-nya"], ["Too expensive", "Terlalu mahal", "", "ter-LA-loo MA-hal"], ["Can it be cheaper?", "Bisa kurang?", "", "BEE-sa KOO-rang"],
    ["I’ll take this one", "Saya ambil yang ini", "", "SAI-ya AM-bil yang EE-nee"], ["Can I pay by card?", "Bisa bayar pakai kartu?", "", "BEE-sa BAI-yar PA-kai KAR-too"], ["Where is an ATM?", "Di mana ATM?", "", "dee MA-na ah-teh-em"]]},
  {t:"Food", p:[
    ["Not spicy", "Tidak pedas", "", "TEE-dak puh-DAS"], ["A little spicy", "Sedikit pedas", "", "suh-DEE-kit puh-DAS"], ["I don’t eat meat", "Saya tidak makan daging", "", "SAI-ya TEE-dak MA-kan DA-ging"],
    ["I’m allergic to peanuts", "Saya alergi kacang", "", "SAI-ya a-LER-gee KA-chang"], ["Water, please", "Minta air putih", "", "MIN-ta A-eer POO-tee"], ["No ice", "Tanpa es", "", "TAN-pa es"],
    ["The bill, please", "Minta bon", "", "MIN-ta bon"], ["Delicious", "Enak", "", "EH-nak"], ["Takeaway", "Dibungkus", "", "dee-BOONG-koos"]]},
  {t:"Getting around", p:[
    ["Where is …?", "Di mana …?", "", "dee MA-na …"], ["How much to go to …?", "Berapa ke …?", "", "buh-RA-pa kuh …"], ["Stop here", "Berhenti di sini", "", "ber-HEN-tee dee SEE-nee"],
    ["Turn left", "Belok kiri", "", "BEH-lok KEE-ree"], ["Turn right", "Belok kanan", "", "BEH-lok KA-nan"], ["Straight on", "Lurus", "", "LOO-roos"],
    ["Bus station", "Terminal bus", "", "TER-mee-nal boos"], ["Train station", "Stasiun kereta", "", "STA-see-oon kuh-REH-ta"], ["Harbour / ferry port", "Pelabuhan", "", "puh-la-BOO-han"],
    ["Airport", "Bandara", "", "ban-DA-ra"], ["What time does it leave?", "Jam berapa berangkat?", "", "jam buh-RA-pa buh-RANG-kat"], ["One ticket to …", "Satu tiket ke …", "", "SA-too TEE-ket kuh …"]]},
  {t:"Staying", p:[
    ["Do you have a room?", "Ada kamar kosong?", "", "A-da KA-mar KO-song"], ["How much per night?", "Berapa semalam?", "", "buh-RA-pa suh-MA-lam"], ["Can I see the room?", "Boleh lihat kamarnya?", "", "BO-leh LEE-hat ka-MAR-nya"],
    ["Is there Wi-Fi?", "Ada Wi-Fi?", "", "A-da WAI-fai"], ["Where is the toilet?", "Di mana toilet?", "", "dee MA-na toy-LET"], ["Where can I do laundry?", "Di mana tempat laundry?", "", "dee MA-na TEM-pat LON-dree"]]},
  {t:"Help and health", p:[
    ["Help!", "Tolong!", "", "TO-long"], ["Call the police", "Panggil polisi", "", "PANG-gil po-LEE-see"], ["I need a doctor", "Saya perlu dokter", "", "SAI-ya PER-loo DOK-ter"],
    ["Take me to a hospital", "Tolong antar ke rumah sakit", "", "TO-long AN-tar kuh ROO-mah SA-kit"], ["I’m lost", "Saya tersesat", "", "SAI-ya ter-SUH-sat"],
    ["I lost my passport", "Paspor saya hilang", "", "PAS-por SAI-ya HEE-lang"], ["It hurts here", "Sakit di sini", "", "SA-kit dee SEE-nee"], ["Pharmacy", "Apotek", "", "a-PO-tek"]]},
  {t:"Numbers", p:[
    ["1", "satu", "", "SA-too"], ["2", "dua", "", "DOO-a"], ["3", "tiga", "", "TEE-ga"], ["4", "empat", "", "UM-pat"], ["5", "lima", "", "LEE-ma"], ["6", "enam", "", "UH-nam"], ["7", "tujuh", "", "TOO-jooh"],
    ["8", "delapan", "", "duh-LA-pan"], ["9", "sembilan", "", "sum-BEE-lan"], ["10", "sepuluh", "", "suh-POO-looh"], ["20", "dua puluh", "", "DOO-a POO-looh"], ["100", "seratus", "", "suh-RA-toos"],
    ["1,000", "seribu", "", "suh-REE-boo"], ["10,000", "sepuluh ribu", "", "suh-POO-looh REE-boo"], ["100,000", "seratus ribu", "", "suh-RA-toos REE-boo"]]}
];
// the phrasebook for the country you're in: Indonesian in Indonesia, Thai everywhere else
/* Khmer: words and spellings from Wikivoyage's Khmer phrasebook where it has them (checked Nov 2026); the "Say" lines are an
   approximate English spelling. Khmer has no tones, but the vowels are hard: tap the speaker if the phone has a Khmer voice. */
const PHRASES_KH = [
  {t:"Basics", p:[
    ["Hello (polite)", "ជម្រាបសួរ", "", "chum-REAP SUOR"], ["Hello (casual)", "សួស្តី", "", "suos-DEI"], ["Thank you", "អរគុណ", "", "AW-kun"],
    ["Yes (said by a man)", "បាទ", "", "baht"], ["Yes (said by a woman)", "ច៎ា", "", "jaah"], ["No", "អត់ទេ", "", "ot TAY"],
    ["Sorry / excuse me", "សូមទោស", "", "som TOH"], ["I don’t understand", "ខ្ញុំមិនយល់ទេ", "", "k’nyom min YUL tay"], ["Goodbye (polite)", "ជម្រាបលា", "", "chum-REAP LEA"]]},
  {t:"Money and numbers", p:[
    ["How much is it?", "ថ្លៃប៉ុន្មាន?", "", "t’lai pon-MAAN"], ["Too expensive", "ថ្លៃពេក", "", "t’lai PEK"], ["Can you lower the price?", "ចុះថ្លៃបានទេ?", "", "choh t’lai baan TAY"],
    ["One", "មួយ", "", "muay"], ["Two", "ពីរ", "", "pee"], ["Three", "បី", "", "bei"], ["Four", "បួន", "", "buan"], ["Five", "ប្រាំ", "", "pram"], ["Ten", "ដប់", "", "dop"],
    ["One hundred", "មួយរយ", "", "muay ROY"], ["One thousand", "មួយពាន់", "", "muay POAN"]]},
  {t:"Food and drink", p:[
    ["Water", "ទឹក", "", "tuk"], ["Rice", "បាយ", "", "bai"], ["Delicious", "ឆ្ងាញ់", "", "ch’NGANH"], ["Not spicy, please", "សូមកុំហឹរ", "", "som kom HUR"],
    ["The bill, please", "សូមគិតលុយ", "", "som kit LUY"]]},
  {t:"Getting around", p:[
    ["Where is the toilet?", "បង្គន់នៅឯណា?", "", "bong-KUN nov ae NAA"], ["Stop here", "ឈប់នៅទីនេះ", "", "chhup nov tee NIH"],
    ["Left", "ឆ្វេង", "", "ch’veng"], ["Right", "ស្តាំ", "", "sdam"], ["Straight on", "ត្រង់", "", "trong"]]},
  {t:"Help", p:[
    ["Help!", "ជួយផង!", "", "CHUAY phong"], ["Hospital", "មន្ទីរពេទ្យ", "", "mon-TEE pet"], ["Police", "ប៉ូលិស", "", "po-LEES"],
    ["I need a doctor", "ខ្ញុំត្រូវការគ្រូពេទ្យ", "", "k’nyom trov-KAA kru-PET"]]}
];
/* Vietnamese: the written column has its accents (they mark the tones); the "Say" line is a rough English spelling,
   in northern (Hanoi) pronunciation. Words checked against Wikivoyage's Vietnamese phrasebook, Nov 2026. */
const PHRASES_VN = [
  {t:"Basics", p:[
    ["Hello", "Xin chào", "", "sin CHOW"], ["Thank you", "Cảm ơn", "", "gahm UHN"], ["Yes", "Vâng", "", "vung"], ["No", "Không", "", "khohm"],
    ["Sorry / excuse me", "Xin lỗi", "", "sin LOY"], ["I don’t understand", "Tôi không hiểu", "", "toy khohm HYEW"], ["Do you speak English?", "Bạn có nói tiếng Anh không?", "", "bahn gaw noy tyeng ANH khohm"],
    ["Goodbye", "Tạm biệt", "", "tahm BYET"]]},
  {t:"Money and shopping", p:[
    ["How much is it?", "Bao nhiêu tiền?", "", "bow nyew TYEN"], ["Too expensive", "Đắt quá", "", "dat KWAH"], ["Can you make it cheaper?", "Bớt được không?", "", "but duhk KHOHM"],
    ["I’ll take it", "Tôi lấy cái này", "", "toy lay gai NAI"], ["Where is an ATM?", "Cây ATM ở đâu?", "", "kay ay-tee-em uh DOH"]]},
  {t:"Food", p:[
    ["Not spicy", "Không cay", "", "khohm KAI"], ["No ice", "Không đá", "", "khohm DAH"], ["Water", "Nước", "", "nuhk"], ["I’m vegetarian", "Tôi ăn chay", "", "toy an CHAI"],
    ["I’m allergic to peanuts", "Tôi bị dị ứng đậu phộng", "", "toy bee zee ung doh FOHNG"], ["Delicious!", "Ngon quá!", "", "ngon KWAH"], ["The bill, please", "Tính tiền", "", "tinh TYEN"],
    ["One beer", "Một bia", "", "mote BEE-ah"], ["Cheers!", "Một, hai, ba, dô!", "", "mote, hai, bah, YO"]]},
  {t:"Getting around", p:[
    ["Where is …?", "… ở đâu?", "", "… uh DOH"], ["Stop here", "Dừng ở đây", "", "zung uh DAY"], ["Turn left", "Rẽ trái", "", "zeh CHAI"], ["Turn right", "Rẽ phải", "", "zeh FAI"],
    ["Straight on", "Đi thẳng", "", "dee TAHNG"], ["Bus station", "Bến xe", "", "ben SEH"], ["Train station", "Ga tàu", "", "gah TOW"], ["Airport", "Sân bay", "", "sun BAY"]]},
  {t:"Staying", p:[
    ["Do you have a room?", "Còn phòng không?", "", "kon fong KHOHM"], ["Where is the toilet?", "Nhà vệ sinh ở đâu?", "", "nyah veh sing uh DOH"], ["Is there Wi-Fi?", "Có Wi-Fi không?", "", "gaw wai-fai KHOHM"]]},
  {t:"Help and health", p:[
    ["Help!", "Cứu tôi!", "", "KOO toy"], ["Call the police", "Gọi công an", "", "goy kohng AN"], ["I need a doctor", "Tôi cần bác sĩ", "", "toy kun bak SEE"],
    ["Hospital", "Bệnh viện", "", "ben VYEN"], ["Pharmacy", "Nhà thuốc", "", "nyah TWOHK"]]},
  {t:"Numbers", p:[
    ["1", "một", "", "mote"], ["2", "hai", "", "hai"], ["3", "ba", "", "bah"], ["4", "bốn", "", "bohn"], ["5", "năm", "", "nahm"], ["10", "mười", "", "MUH-ee"],
    ["100", "một trăm", "", "mote CHAHM"], ["1,000", "một nghìn", "", "mote NGYIN"], ["10,000", "mười nghìn", "", "muh-ee NGYIN"], ["100,000", "một trăm nghìn", "", "mote chahm NGYIN"]]}
];
/* Lao: words from Wikivoyage's Lao phrasebook (checked Nov 2026). Lao is close to Thai (Isaan): many Thai words work too. */
const PHRASES_LA = [
  {t:"Basics", p:[
    ["Hello", "ສະບາຍດີ", "", "sa-bai-DEE"], ["Thank you", "ຂອບໃຈ", "", "khop JAI"], ["Thank you very much", "ຂອບໃຈຫຼາຍໆ", "", "khop jai LAI lai"], ["Yes", "ແມ່ນ", "", "maen"],
    ["No", "ບໍ່", "", "bor"], ["Sorry / excuse me", "ຂໍໂທດ", "", "kho THOT"], ["I don’t understand", "ບໍ່ເຂົ້າໃຈ", "", "bor khao JAI"], ["Goodbye (good luck)", "ໂຊກດີ", "", "sok DEE"]]},
  {t:"Money and numbers", p:[
    ["How much?", "ເທົ່າໃດ?", "", "thao DAI"], ["Too expensive", "ແພງໂພດ", "", "phaeng PHOT"], ["Can you lower the price?", "ຫຼຸດລາຄາໄດ້ບໍ່?", "", "lut la-kha dai BOR"],
    ["One", "ໜຶ່ງ", "", "nueng"], ["Two", "ສອງ", "", "song"], ["Three", "ສາມ", "", "sam"], ["Four", "ສີ່", "", "see"], ["Five", "ຫ້າ", "", "ha"], ["Ten", "ສິບ", "", "sip"],
    ["One hundred", "ໜຶ່ງຮ້ອຍ", "", "nueng HOY"], ["One thousand", "ໜຶ່ງພັນ", "", "nueng PHAN"]]},
  {t:"Food and drink", p:[
    ["Water", "ນ້ຳ", "", "nam"], ["Sticky rice", "ເຂົ້າໜຽວ", "", "khao NIAO"], ["Delicious", "ແຊບ", "", "saep"], ["Not spicy", "ບໍ່ເຜັດ", "", "bor PHET"],
    ["No ice", "ບໍ່ໃສ່ນ້ຳກ້ອນ", "", "bor sai nam KON"], ["Beer", "ເບຍ", "", "bia"], ["The bill, please", "ໄລ່ເງິນແດ່", "", "lai ngoen DAE"]]},
  {t:"Getting around", p:[
    ["Where is the toilet?", "ຫ້ອງນ້ຳຢູ່ໃສ?", "", "hong nam yu SAI"], ["Stop here", "ຈອດຢູ່ນີ້", "", "jot yu NEE"], ["Left", "ຊ້າຍ", "", "sai"], ["Right", "ຂວາ", "", "khwa"],
    ["Straight on", "ໄປຊື່ໆ", "", "pai sue SUE"]]},
  {t:"Help", p:[
    ["Help!", "ຊ່ວຍແດ່!", "", "suay DAE"], ["Hospital", "ໂຮງໝໍ", "", "hong MOR"], ["Police", "ຕຳຫຼວດ", "", "tam-LUAT"], ["Pharmacy", "ຮ້ານຂາຍຢາ", "", "han khai YA"],
    ["I need a doctor", "ຂ້ອຍຕ້ອງການໝໍ", "", "khoy tong kan MOR"]]}
];
/* Singapore: English is spoken everywhere, so this is the hawker-centre and Singlish words you'll hear, and a little Malay. */
const PHRASES_SG = [
  {t:"Ordering a drink", p:[
    ["Coffee with condensed milk", "Kopi", "", "KOH-pee"], ["Black coffee with sugar", "Kopi-O", "", "KOH-pee OH"], ["Coffee with evaporated milk and sugar", "Kopi-C", "", "KOH-pee SEE"],
    ["No sugar", "… kosong", "", "KOH-song"], ["Iced", "… peng", "", "peng"], ["Tea with condensed milk", "Teh", "", "teh"], ["Pulled milk tea", "Teh tarik", "", "teh TAH-rick"]]},
  {t:"At the hawker centre", p:[
    ["Takeaway", "Tapau / dabao", "", "tah-POW / dah-BOW"], ["Eat here", "Have here", "", "have here"], ["Reserving a seat (a tissue packet on the table)", "Chope", "", "chope"],
    ["To eat", "Makan", "", "MAH-kahn"], ["Delicious, brilliant", "Shiok", "", "shee-OAK"]]},
  {t:"Singlish", p:[
    ["Is that OK? / Can you?", "Can or not?", "", "can or not"], ["Yes, it can be done", "Can", "", "can"], ["Softens a sentence", "… lah", "", "lah"],
    ["Very tired", "Damn shag", "", "damn shag"]]},
  {t:"Malay basics", p:[
    ["Thank you", "Terima kasih", "", "tuh-REE-ma KA-see"], ["Hello", "Selamat pagi", "", "suh-LAH-mat PAH-gee"], ["How much?", "Berapa?", "", "buh-RA-pa"]]}
];
/* Malay (Bahasa Malaysia): words and the "Say" spellings from Wikivoyage's Malay phrasebook (checked 22 Nov 2026). Malay is
   written in Latin letters and close to Indonesian. English is widely spoken in towns. */
const PHRASES_MY = [
  {t:"Basics", p:[
    ["Hello", "Helo", "", "HEH-loh"], ["Hello (to a Muslim; reply: Alaikum wassalam)", "Assalamu alaikum", "", "ah-sah-LAH-moo ah-LAY-koom"], ["Good morning", "Selamat pagi", "", "SLAH-mah(t) PAH-gee"],
    ["How are you?", "Apa khabar?", "", "AH-puh KAH-bar"], ["Thank you", "Terima kasih", "", "TREE-muh KAH-seh"], ["You’re welcome", "Sama-sama", "", "SAH-muh SAH-muh"],
    ["Yes", "Ya", "", "yuh"], ["No", "Tidak / tak", "", "TEE-dah’ / tah’"], ["Excuse me / sorry", "Maaf", "", "mah-AHF"],
    ["I don’t understand", "Saya tak faham", "", "SAH-yuh tah’ fah-HAHM"], ["Do you speak English?", "Cakap Bahasa Inggeris?", "", "CHAH-kah(p) ba-HAH-suh ING-grees"],
    ["Goodbye (you’re leaving)", "Selamat tinggal", "", "SLAH-mah(t) ting-GAHL"], ["Goodbye (they’re leaving)", "Selamat jalan", "", "SLAH-mah(t) JAH-lahn"]]},
  {t:"Money and shopping", p:[
    ["How much is this?", "Berapa harga ini?", "", "buh-RAH-puh HAHR-guh EE-nee"], ["How much is a ticket to …?", "Berapa harga tiket ke …?", "", "buh-RAH-puh HAHR-guh TEE-ke(t) kuh …"]]},
  {t:"Food and drink", p:[
    ["Water", "Air", "", "ah-EER (like “eye-ear”)"], ["Rice (cooked)", "Nasi", "", "NAH-see"], ["Spicy", "Pedas", "", "puh-DAHS"], ["Coffee", "Kopi", "", "KOH-pee"], ["Tea", "Teh", "", "teh"],
    ["Beer", "Bir", "", "beer"], ["Takeaway, please", "Saya nak bungkuskan makanan", "", "SAH-yuh nah’ BOONG-koos-kahn mah-KAHN-ahn"],
    ["I’m vegetarian (I don’t eat meat)", "Saya tidak makan daging", "", "SAH-yuh TEE-dah’ MAH-kahn DAH-ging"], ["The bill, please", "Boleh saya dapatkan bil sekarang?", "", "BOH-leh SAH-yuh dah-PAHT-kahn bil suh-KAH-rahng"]]},
  {t:"Getting around", p:[
    ["Where is the toilet?", "Di mana tandas?", "", "dee-MAH-nuh TAHN-dahs"], ["Turn left", "Belok kiri", "", "BEH-lo’ KEE-ree"], ["Turn right", "Belok kanan", "", "BEH-lo’ KAH-nahn"],
    ["Straight ahead", "Terus", "", "tuh-ROOS"], ["Here", "Di sini", "", "dee SEE-nee"], ["Train station", "Stesen keretapi", "", "STEH-shen kuh-reh-TAH-pee"], ["Airport", "Lapangan terbang", "", "LAH-pah-ngahn TUHR-bahng"],
    ["Do you have a room?", "Ada bilik kosong?", "", "AH-duh BEE-leh’ KOH-sohng"]]},
  {t:"Help", p:[
    ["Help!", "Tolong!", "", "TOH-lohng"], ["Police!", "Polis!", "", "po-LEES"], ["It’s an emergency", "Ini kecemasan", "", "ee-nee kuh-chuh-MAH-sahn"], ["I’m lost", "Saya tersesat", "", "SAH-yuh tuhr-SEH-sah(t)"],
    ["I’m sick", "Saya sakit", "", "SAH-yuh SAH-kee(t)"], ["I need a doctor", "Saya perlu doktor", "", "SAH-yuh per-LOO DOH’-tohr"]]},
  {t:"Numbers", p:[
    ["1", "satu", "", "SAH-too"], ["2", "dua", "", "DOO-uh"], ["3", "tiga", "", "TEE-guh"], ["4", "empat", "", "UM-pah(t)"], ["5", "lima", "", "LEE-muh"], ["10", "sepuluh", "", "suh-POO-looh"],
    ["20", "dua puluh", "", "DOO-uh POO-looh"], ["100", "seratus", "", "suh-RAH-toos"], ["1,000", "seribu", "", "suh-REE-boo"]]}
];
const PHRASEBOOKS = {MY:{list:PHRASES_MY, name:"Malay", lang:"ms", voice:"ms"}, ID:{list:PHRASES_ID, name:"Indonesian", lang:"id", voice:"id"}, KH:{list:PHRASES_KH, name:"Khmer", lang:"km", voice:"km"},
  VN:{list:PHRASES_VN, name:"Vietnamese", lang:"vi", voice:"vi"}, LA:{list:PHRASES_LA, name:"Lao", lang:"lo", voice:"lo"},
  SG:{list:PHRASES_SG, name:"Singapore", lang:"en", voice:"en"}, TH:{list:PHRASES, name:"Thai", lang:"th", voice:"th"}};
const phrasebook = () => PHRASEBOOKS[S.country] || PHRASEBOOKS.TH;
let phraseTab = 0;
/* ---------- phrase finder (Dylan, 14 Dec 2026: "translate phrases much better") ----------
   What you type is matched against checked phrases first: the hand-checked essentials above, then every phrase on Wikivoyage's
   phrasebook for the language (places/phrases/<lang>.json, built by node tools/phrasebooks.js and saved for offline; Khmer has only
   the hand-checked list, as Wikivoyage's Khmer page has misspellings). A phrase with a blank ("How much is a ticket to ___?") is filled
   in from the same lists, or with a place name as typed. Machine translation is only needed when nothing checked fits. */
const PB_BY_LANG = {th:PHRASES, km:PHRASES_KH, vi:PHRASES_VN, lo:PHRASES_LA, id:PHRASES_ID, ms:PHRASES_MY};
const WV_LANGS = {th:"Thai", vi:"Vietnamese", id:"Indonesian", ms:"Malay", lo:"Lao"};
const wvBooks = {}, wvLoading = {};
function loadWvBook(lang){
  if (!WV_LANGS[lang]) return Promise.resolve(null);
  if (wvBooks[lang]) return Promise.resolve(wvBooks[lang]);
  return wvLoading[lang] || (wvLoading[lang] = getJSON(`places/phrases/${lang}.json`, {timeout:15000})
    .then(j => { wvBooks[lang] = j; pfCache[lang] = null; return j; })
    .catch(() => null).finally(() => { delete wvLoading[lang]; }));
}
const EN_SAME = [[/\bwhat's\b/g, "what is"], [/\bwhere's\b/g, "where is"], [/\bhow's\b/g, "how is"], [/\bit's\b/g, "it is"], [/\bthat's\b/g, "that is"],
  [/\bi'm\b/g, "i am"], [/\bi've\b/g, "i have"], [/\bi'll\b/g, "i will"], [/\bi'd like\b/g, "i want"], [/\bi would like\b/g, "i want"], [/\byou're\b/g, "you are"],
  [/\bcan't\b|\bcannot\b/g, "can not"], [/\bwon't\b/g, "will not"], [/\bdon't\b/g, "do not"], [/\bdoesn't\b/g, "does not"], [/\bisn't\b/g, "is not"],
  [/\b(bathroom|restroom|loo|wc|washroom|toilets)\b/g, "toilet"], [/\b(thanks|thx|ta)\b/g, "thank you"], [/\b(hi|hey|hiya)\b/g, "hello"], [/\b(may|could)\b/g, "can"],
  [/\bcab\b/g, "taxi"], [/\bcheque\b/g, "bill"], [/\bwi[ -]?fi\b/g, "wifi"], [/\bhow much does it cost\b/g, "how much is it"], [/\bhow much is this\b/g, "how much is it"]];
// English to the words that matter: lower case, the usual shortenings written out, optional bits ([well], (s)) left out
function enNorm(s, keepOptional){
  s = String(s || "").toLowerCase().replace(/[’‘`]/g, "'").replace(/…|\.\.\./g, " ___ ");
  for (const [re, to] of EN_SAME) s = s.replace(re, to);
  s = s.replace(/\(s\)/g, "");
  s = keepOptional ? s.replace(/[[\]()]/g, " ") : s.replace(/\[[^\]]*\]|\([^)]*\)/g, " ");
  return s.replace(/_{2,}/g, " ___ ").replace(/[^a-z0-9_ ]+/g, " ").replace(/\s+/g, " ").trim();
}
const stemAll = n => n.split(" ").map(pfStem).join(" ");
// "can I have the bill", "could I get a beer", "I'd like water" ask for the thing: "the bill, please"
const REQUEST = /^(can|will) (i|we) (have|get|please have|order)\s+|^(i|we) want\s+|^give me\s+|^(i|we) will have\s+|^(i|we) will take\s+/;
const PF_STOP = new Set("a an the is are am to of i you me my your it this that in at on for do does can will be please some any".split(" "));
const pfStem = w => w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) + "y" : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w;
const pfTokens = n => [...new Set(n.split(" ").filter(w => w && w !== "___").map(pfStem))];
// the phrase written for matching: Thai, Lao and Khmer without spaces or polite endings; Latin letters without accents
function nativeNorm(s, lang){
  let t = String(s || "").normalize("NFC").toLowerCase();
  if (["th", "lo", "km"].includes(lang)) return t.replace(/ครับ|ค่ะ|คะ|นะ|จ้ะ|ຂໍ|ເດີ|ແດ່/g, "").replace(/[\s\p{P}\p{S}]+/gu, "");
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}
// with its accents (Vietnamese "cảm ơn" and "làm ơn" differ only by them)
const accentNorm = s => String(s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
const bigrams = t => { const out = new Set(); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; };
function dice(a, b){
  if (!a || !b) return 0; if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b); let n = 0; A.forEach(x => { if (B.has(x)) n++; });
  return A.size + B.size ? 2 * n / (A.size + B.size) : 0;
}
function wJaccard(q, e){
  const w = t => PF_STOP.has(t) ? .25 : 1, E = new Set(e);
  let both = 0, all = 0; const seen = new Set([...q, ...e]);
  seen.forEach(t => { all += w(t); if (q.includes(t) && E.has(t)) both += w(t); });
  return all ? both / all : 0;
}
// every phrase for a language, with its matching forms worked out once
const pfCache = {};
const PF_GAP = /___|…|\.\.\./, PF_GAP_ALL = /___|…|\.\.\./g;
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function phraseEntries(lang){
  if (pfCache[lang]) return pfCache[lang];
  const out = [];
  (PB_BY_LANG[lang] || []).forEach(g => g.p.forEach(p => out.push({en:p[0], say:p[1], easy:p[3] || "", tones:p[2] || "", sect:g.t, src:"app"})));
  const wv = wvBooks[lang];
  if (wv) wv.s.forEach(g => g.p.forEach(p => out.push({en:p[0], say:p[1], rom:p[2] || "", note:p[3] || "", sect:g.t, src:"wv"})));
  out.forEach(e => { e.n = enNorm(e.en); e.t = pfTokens(e.n); e.tf = pfTokens(enNorm(e.en, true)); e.nn = nativeNorm(e.say.replace(PF_GAP_ALL, ""), lang); e.na = accentNorm(e.say.replace(PF_GAP_ALL, ""));
    e.slot = (e.en.match(PF_GAP_ALL) || []).length === 1 && (e.say.match(PF_GAP_ALL) || []).length === 1; });
  return (pfCache[lang] = out);
}
const noPlease = n => n.replace(/\bplease\b/g, " ").replace(/\s+/g, " ").trim();
// a word or name to put in a blank: a phrase that is just that word ("train station"), a number, or a name as you typed it
function pfWord(lang, slot, typed){
  const bare = slot.replace(/^(the|a|an|some|my)\s+/, "");
  const list = phraseEntries(lang).filter(e => !e.slot && !PF_GAP.test(e.say) && !PF_GAP.test(e.en) && e.t.length <= 4);
  const key = e => stemAll(noPlease(e.n)), sb = stemAll(bare);
  const hit = list.find(e => key(e) === stemAll(slot)) || list.find(e => key(e) === sb) || list.find(e => key(e).replace(/^(the|a|an)\s+/, "") === sb);
  // the words as you typed them (the lookups use plain forms: "peanuts" looks for "peanut")
  const m = typed.match(new RegExp(slot.split(" ").map(w => w.replace(/[^a-z0-9]/g, "")).filter(Boolean).join("[a-z]*[^A-Za-z0-9]+") + "[a-z]*", "i"));
  const asTyped = m ? m[0] : "";
  if (hit) return {say:hit.say.split(" / ")[0].split("/")[0].replace(/[\s,.;:!?]+$/, "").trim(), rom:(hit.easy || hit.rom || "").split(" / ")[0].replace(/[\s,.;:!?]+$/, ""), from:hit, typed:asTyped};
  if (/^[0-9]+([.,:][0-9]+)?$/.test(bare)) return {say:bare, rom:bare, typed:bare};
  // a name: written with a capital where you typed it, or one of the trip's towns
  const town = (typeof D !== "undefined" && D.cities || []).find(c => foldText(c[0]) === foldText(bare));
  if (town) return {say:town[0], rom:town[0], name:true, typed:town[0]};
  if (asTyped && /[A-Z]/.test(asTyped)) return {say:asTyped, rom:asTyped, name:true, typed:asTyped};
  return null;
}
// two pieces side by side: a space between words (and around a name in Latin letters inside Thai), none inside Thai or Lao
function pfJoin(a, b){
  const x = a.slice(-1), y = b.slice(0, 1), letter = /[\p{L}\p{N}]/u, latin = /[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]/;
  return letter.test(x) && letter.test(y) && (latin.test(x) || latin.test(y)) ? a + " " + b : a + b;
}
function pfFill(text, word){
  const m = String(text || "").match(PF_GAP); if (!m) return text;
  return pfJoin(pfJoin(text.slice(0, m.index), word), text.slice(m.index + m[0].length)).replace(/\s{2,}/g, " ").trim();
}
// Best checked phrases for what was typed: {best (when it says the same thing), close (others worth a look)}.
// rev = typed in the other language, looking for the English.
function findPhrases(text, lang, rev){
  const list = phraseEntries(lang);
  const res = [];
  if (!String(text || "").trim() || !list.length) return {best:null, close:[]};
  if (rev){
    const accents = lang === "vi" && /[\u00C0-\u024F\u1E00-\u1EFF]/.test(text);
    const q = accents ? accentNorm(text) : nativeNorm(text, lang);
    if (!q) return {best:null, close:[]};
    // Thai, Lao and Khmer have no spaces between words: compare letter pairs; the others word by word
    const words = !["th", "lo", "km"].includes(lang), qw = q.split(" ");
    list.forEach(e => {
      const t = accents ? e.na : e.nn; if (!t) return;
      const s = t === q ? 1 : words ? wJaccard(qw, t.split(" ")) : dice(q, t) * (Math.min(q.length, t.length) / Math.max(q.length, t.length)) ** .35;
      res.push({e, s});
    });
  } else {
    const n = enNorm(text), qn = noPlease(n), qt = pfTokens(n), qs = stemAll(qn);
    if (!qt.length) return {best:null, close:[]};
    const ask = REQUEST.test(qn) ? qn.replace(REQUEST, "").replace(/^(some|a|an|the|one)\s+/, "") : "", askT = ask ? pfTokens(ask) : null;
    const qw = qt.reduce((a, t) => a + (PF_STOP.has(t) ? .25 : 1), 0);
    list.forEach(e => {
      if (e.slot){
        // "how much is a ticket to ___" against "how much is a ticket to chiang mai"
        const [pre, post] = stemAll(noPlease(e.n)).split("___").map(x => x.trim());
        const m = qs.match(new RegExp(`^${reEsc(pre)}\\s*(.+?)\\s*${reEsc(post)}$`));
        if (m && pre.length >= 3 && m[1].split(" ").length <= 5){
          const w = pfWord(lang, m[1], text), tmplRom = e.easy || e.rom || "";
          if (w) res.push({e, s:.97, built:{say:pfFill(e.say, w.say).replace(/\s+([,.!?])/g, "$1").replace(/,([.!?])/g, "$1"), en:pfFill(e.en, w.typed || m[1]).replace(/\(s\)/g, /^(1|one|a)\b/i.test(w.typed || m[1]) ? "" : "s"), rom:w.rom && PF_GAP.test(tmplRom) ? pfFill(tmplRom, w.rom) : "", word:w}});
        }
        return;
      }
      const en = noPlease(e.n);
      // asked for ("can I have water"): the phrase for it, a little behind a phrase with a blank filled in ("I want ___")
      let s = en === qn ? 1 : ask && (en === ask || en.replace(/^(the|a|an|some)\s+/, "") === ask) ? .95 + (/please/i.test(e.en) ? .01 : 0) : Math.max(wJaccard(qt, e.t), wJaccard(qt, e.tf), askT ? wJaccard(askT, e.t) : 0);
      // a short phrase inside a longer one ("thank you" in "thank you very much"): worth a look, never the answer
      if (s < .9 && e.t.length && e.t.every(t => qt.includes(t))){ const ew = e.t.reduce((a, t) => a + (PF_STOP.has(t) ? .25 : 1), 0); if (ew >= 1 && ew / qw >= .3) s = Math.max(s, .5 + .35 * ew / qw); }
      if (s > .3) res.push({e, s});
    });
  }
  res.sort((a, b) => b.s - a.s || (a.e.src === "app" ? -1 : 1));
  // the same phrase from both lists (or written with spaces in one) shows once
  const seen = new Set(), uniq = res.filter(r => { const k = r.built ? nativeNorm(r.built.say, lang) : r.e.nn || r.e.say; if (seen.has(k)) return false; seen.add(k); return true; });
  const best = uniq[0] && uniq[0].s >= .9 ? uniq[0] : null;
  return {best, close:uniq.filter(r => r !== best && r.s >= (rev || best ? .6 : .5)).slice(0, best ? 3 : 4)};
}
let phraseAll = false, phraseTabAll = 0;
// the phrasebook part of the page: the hand-checked essentials, or every phrase on Wikivoyage's phrasebook for the language
function phrasebookHTML(){
  const PB = phrasebook(), wv = wvBooks[PB.lang], all = phraseAll && !!wv;
  const groups = all ? wv.s : PB.list;
  let tab = all ? phraseTabAll : phraseTab; if (tab >= groups.length) tab = 0;
  const g = groups[tab];
  const rows = all ? g.p.map((p, i) => {
    const guide = p[2] || (PB.lang === "th" && thaiRom.has(p[1]) ? thaiRom.text(p[1].replace(/___/g, " … "), "easy") : "");
    return `<div class="phrase"><span class="en">${esc(p[0].replace(/___/g, "…"))}${p[3] ? ` (${esc(p[3])})` : ""}</span><button class="icon-btn" type="button" data-say="${i}" aria-label="Hear ${esc(p[0])}">${icon("speaker")}</button><span class="th" lang="${PB.lang}">${esc(p[1].replace(/___/g, "…"))}</span>${guide ? `<span class="say">Say: ${esc(guide.replace(/___/g, "…"))}</span>` : ""}</div>`;
  }).join("") : g.p.map((p, i) => `<div class="phrase"><span class="en">${esc(p[0])}</span><button class="icon-btn" type="button" data-say="${i}" aria-label="Hear ${esc(p[0])} in ${PB.name}">${icon("speaker")}</button><span class="th" lang="${PB.lang}">${esc(p[1])}</span><span class="say">Say: ${esc(p[3])}</span>${p[2] ? `<span class="ro">With tone marks: ${esc(p[2])}</span>` : ""}</div>`).join("");
  const count = wv ? wv.s.reduce((a, x) => a + x.p.length, 0) : 0;
  return `<h2 id="h-pb">${PB.name} phrasebook</h2>
    <p class="note">Works offline. ${PB.lang === "vi" ? "Vietnamese has six tones, shown by the accents: the “Say” line can’t show them, so tap the speaker. In the south some words differ (expensive is <b>mắc</b>). "
      : PB.lang === "lo" ? "Lao is close to Thai, and Lao people understand Thai well. Add <b>dae</b> to the end of a request to make it polite. "
      : PB.lang === "en" ? "Everyone speaks English in Singapore; these are the words you’ll hear at hawker stalls. "
      : PB.lang === "km" ? "Men say <b>baht</b> for yes and women <b>jaah</b>. Words from Wikivoyage’s Khmer phrasebook; the “Say” line is only a rough guide. " : PB.lang === "th" ? "To be polite, end a sentence with <b>krap</b> if you’re a man or <b>ka</b> if you’re a woman. " : "Capitals show the part to stress. Adding <b>Pak</b> (to a man) or <b>Bu</b> (to a woman) after a phrase is polite. "}The “Say” line is a rough guide for English speakers; tap the speaker to hear it properly.</p>
    ${wv ? `<div class="seg" role="group" aria-label="Which phrases" style="margin-top:8px"><button type="button" data-pall="0" aria-pressed="${!all}">Essentials</button><button type="button" data-pall="1" aria-pressed="${all}">Every phrase (${count})</button></div>` : ""}
    <div class="scroller" style="margin-top:8px">${groups.map((x, i) => `<button class="chip" type="button" data-pt="${i}" aria-pressed="${i === tab}">${esc(x.t)}</button>`).join("")}</div>
    <div style="margin-top:6px">${rows}</div>
    ${all ? `<p class="note" style="margin-top:8px">From <a href="${esc(wv.src)}" target="_blank" rel="noopener">Wikivoyage’s ${esc(WV_LANGS[PB.lang])} phrasebook</a> (CC BY-SA), page as edited on ${esc(wv.edited)}: written and checked by Wikivoyage’s volunteers. “…” is where a word of your own goes. ${PB.lang === "th" ? "ผม/ดิฉัน: a man says ผม, a woman ดิฉัน; ครับ/ค่ะ: a man says ครับ, a woman ค่ะ." : ""}</p>` : ""}`;
}
function bindPhrasebook(root){
  const sec = $("#pb-sec"); if (!sec) return;
  const PB = phrasebook(), wv = wvBooks[PB.lang], all = phraseAll && !!wv;
  const redraw = () => { const y = root.scrollTop; sec.innerHTML = phrasebookHTML(); bindPhrasebook(root); root.scrollTop = y; };
  sec.querySelectorAll("[data-pall]").forEach(b => b.onclick = () => { phraseAll = b.dataset.pall === "1"; redraw(); });
  sec.querySelectorAll("[data-pt]").forEach(b => b.onclick = () => { if (all) phraseTabAll = +b.dataset.pt; else phraseTab = +b.dataset.pt; redraw(); });
  const groups = all ? wv.s : PB.list, g = groups[(all ? phraseTabAll : phraseTab)] || groups[0];
  sec.querySelectorAll("[data-say]").forEach(b => b.onclick = () => speak(g.p[+b.dataset.say][1].replace(/…|___/g, " "), PB.voice));
}
// what the Translator uses, under the box
function trNote(lang){
  const langName = (TR_LANGS.find(l => l[0] === lang) || TR_LANGS[0])[1], pk = lpFor(lang);
  const book = PB_BY_LANG[lang] ? `A phrase from the ${WV_LANGS[lang] || langName.split(" ")[0]} phrasebook${WV_LANGS[lang] ? "s (this app’s and Wikivoyage’s)" : ""} comes first and works with no signal. ` : "";
  const mt = pk && lpHave[pk] ? (googleKey() ? "Anything else: Google (your key) when there’s signal, otherwise the offline pack on your phone." : "Anything else is translated on your phone by the offline pack, with or without signal.")
    : `Anything else is machine translation, which needs signal: ${googleKey() ? "your Google key, with a free service as the fallback." : "the free MyMemory service (about 5,000 characters a day)."}`;
  return book + mt + " Short, simple sentences come out best.";
}
// the offline pack for the chosen language: Download (with progress and Stop), or saved with Remove
function paintPack(){
  const el = $("#lp-box"); if (!el) return;
  const lang = trLang(), note = $("#tr-note");
  if (note) note.textContent = trNote(lang);
  if (LP_NONE[lang]){ el.innerHTML = `<p class="note">There’s no offline translation pack for ${LP_NONE[lang]}: Mozilla hasn’t made one. The phrasebook works offline; anything else needs signal.</p>`; return; }
  if (!lpIndex){ el.innerHTML = ""; lpLoadIndex().then(paintPack, () => {}); return; }
  const L = lpIndex.langs[lang];
  if (!L){ el.innerHTML = ""; return; }
  if (lpHave[lang] === undefined && !lpBusy[lang]){ lpCheck(lang).then(paintPack); return; }
  const busy = lpBusy[lang], size = lpMB(lpSize(lang));
  let h;
  if (busy) h = `<div class="pack"><div><b>Downloading the ${esc(L.name)} pack</b><small>${busy.total ? `${lpMB(busy.done)} of ${lpMB(busy.total)}` : "Starting"}. Keep the app open.</small>
      <div class="bar"><i style="width:${busy.total ? Math.round(busy.done / busy.total * 100) : 0}%"></i></div></div><button class="btn small" type="button" id="lp-stop">Stop</button></div>`;
  else if (lpHave[lang]) h = `<div class="pack"><div><b>${icon("check", "i s")} ${esc(L.name)} pack saved</b><small>Translates anything, both ways, on your phone with no signal (${size}).${lpStale[lang] ? " A newer pack is out." : ""}</small></div>
      <div class="lp-btns">${lpStale[lang] ? `<button class="btn small" type="button" id="lp-get">Update</button>` : ""}<button class="btn small ghost" type="button" id="lp-del">Remove</button></div></div>`;
  else h = `<div class="pack"><div><b>Translate anything with no signal</b><small>Download Mozilla’s free ${esc(L.name)} pack once (${size}, best on Wi-Fi). It works both ways, from English and into English.</small></div>
      <button class="btn small" type="button" id="lp-get">Download</button></div>`;
  if (lpBroken) h += `<p class="note">This phone couldn’t run the offline pack (${esc(lpBroken)}), so translations use the internet.</p>`;
  el.innerHTML = h;
  const stop = $("#lp-stop"), get = $("#lp-get"), del = $("#lp-del");
  if (stop) stop.onclick = () => busy.ctl.abort();
  if (get) get.onclick = async () => {
    if (navigator.onLine === false){ toast("Downloading needs signal"); return; }
    let last = -1;
    const run = lpDownload(lang, (d, t) => { const pc = Math.floor(d / t * 100); if (pc !== last){ last = pc; paintPack(); } });
    paintPack();
    try {
      await run;
      toast(`${L.name} saved: translations now work with no signal`);
      if (trLang() === lang && trState.text.trim() && trState.status !== "book") doTranslate();
    } catch(e){ toast(e.name === "AbortError" ? "Download stopped. Press Download to carry on from where it got to" : (e.message || "The download didn’t work")); }
    paintPack();
  };
  if (del) del.onclick = async () => {
    if (!confirm(`Remove the ${L.name} offline pack from this phone? You can download it again later.`)) return;
    try { await lpRemove(lang); toast(`${L.name} pack removed`); } catch(e){ toast("Couldn’t remove it"); }
    paintPack();
  };
}
TOOL_PAGES.translate = root => {
  const lang = trLang(), langName = (TR_LANGS.find(l => l[0] === lang) || TR_LANGS[0])[1];
  const PB = phrasebook();
  if (phraseTab >= PB.list.length) phraseTab = 0;
  root.innerHTML = toolHero("Translator", `Checked phrases, live translation and an offline ${PB.name} phrasebook`) + `<div class="page">
    ${CAMERA_TIP}
  <section class="block" aria-labelledby="h-tr">
    <h2 id="h-tr">Translator</h2>
    <div class="row" style="margin-top:8px"><label class="field">Language<select id="tr-lang">${TR_LANGS.map(([code, name]) => `<option value="${code}" ${code === lang ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label>
      <div class="seg" role="group" aria-label="Direction" style="align-self:end"><button type="button" data-rev="0" aria-pressed="${!trState.rev}">English → ${esc(langName.split(" ")[0])}</button><button type="button" data-rev="1" aria-pressed="${trState.rev}">→ English</button></div></div>
    <label class="field" style="margin-top:8px">${trState.rev ? `Type or paste the ${esc(langName.split(" ")[0])} text` : "What do you want to say?"}<textarea id="tr-text" placeholder="${trState.rev ? "" : "How much is a ticket to Chiang Mai?"}">${esc(trState.text)}</textarea></label>
    <div class="tr-book" id="tr-book" aria-live="polite"></div>
    <div class="tr-out" id="tr-out" aria-live="polite"></div>
    <p class="note" id="tr-note" style="margin-top:8px">${esc(trNote(lang))}</p>
    <div class="lp-box" id="lp-box"></div>
  </section>
  <section class="block" aria-labelledby="h-pb" id="pb-sec">${phrasebookHTML()}</section></div>`;
  const tt = $("#tr-text"), tl = $("#tr-lang");
  let timer = null;
  tt.oninput = () => { clearTimeout(timer); trState.text = tt.value; trState.lang = tl.value; trState.book = tt.value.trim() ? findPhrases(tt.value, tl.value, trState.rev) : null; paintBook(); timer = setTimeout(doTranslate, 600); };
  tl.onchange = () => { trState.lang = tl.value; renderPage(); doTranslate(); };
  root.querySelectorAll("[data-rev]").forEach(b => b.onclick = () => { trState.rev = b.dataset.rev === "1"; trState.out = ""; renderPage(); doTranslate(); });
  bindPhrasebook(root);
  if (trState.text.trim()) trState.book = findPhrases(trState.text, lang, trState.rev);
  paintBook(); paintTranslation(); paintPack();
  // the phrase lists load in a moment (saved on the phone after the first time); then look again
  const need = [lang, PB.lang].filter(l => WV_LANGS[l] && !wvBooks[l]);
  if (need.length) Promise.all(need.map(loadWvBook)).then(got => {
    if (!got.some(Boolean) || ui.view !== "tools" || ui.sub !== "translate" || !$("#pb-sec")) return;
    const sec = $("#pb-sec"); sec.innerHTML = phrasebookHTML(); bindPhrasebook(root);
    if (trState.text.trim()){ trState.book = findPhrases(trState.text, trLang(), trState.rev); paintBook(); if (trState.book.best && trState.status !== "busy" && !trState.out){ trState.status = "book"; paintTranslation(); } }
  });
};

/* ---------- settings ---------- */
function setupPage(){
  const domains = [...new Set([...D.places, ...D.routes, ...D.net.edges].flatMap(x => x.src || []).map(s => s[0]))].sort();
  const gk = googleKey(), m = Places.meta;
  return toolHero("Settings", "Location, photos, exchange rates and data") + `<div class="page">
  <section class="block"><h2>Country</h2>
    <p class="note">Sets the money converter, translator, guide and ride tips.</p>
    <div class="seg" role="group" aria-label="How to choose the country" style="margin:6px 0 10px">
      <button data-cmode="auto" aria-pressed="${S.countryMode === "auto"}">Automatic</button>
      <button data-cmode="manual" aria-pressed="${S.countryMode === "manual"}">Pick it myself</button></div>
    <p class="note" style="color:var(--ink)">${S.countryMode === "auto" ? `Automatic: ${esc(D.countries[S.country].name)}${locStatus === "ok" ? ", from your phone’s location" : locStatus === "test" ? ", from the test location" : " until your location is known"}.` : `Picked by you: ${esc(D.countries[S.country].name)}. It stays until you choose Automatic.`}</p>
    <p class="note">${esc(LOC_LINE())}</p>
    <button class="btn small" id="relocate" type="button" style="margin:8px 0 10px">${icon("locate","i s")}Check my location again</button>
    <div class="cgrid">${Object.entries(D.countries).map(([k, x]) => `<button data-country="${k}" aria-pressed="${S.country === k}"><span class="f" aria-hidden="true">${x.flag}</span>${esc(x.name)}</button>`).join("")}</div>
  </section>
  <details class="block more"${S.testLoc !== "off" ? " open" : ""}><summary><b>Testing: pretend location</b>${S.testLoc !== "off" ? ` <span class="tag warn">On: ${esc(S.testLoc)}</span>` : ""}</summary>
    <p class="note" style="margin-top:6px">For trying the app at home: it pretends you’re somewhere on the trip instead of using GPS. Leave it Off on the trip.</p>
    <label class="field" style="margin-top:8px">Pretend I’m in<select id="testLoc"><option value="off" ${S.testLoc === "off" ? "selected" : ""}>Off (use my real location)</option>${TEST_SPOTS.map(c => `<option value="${esc(c[0])}" ${S.testLoc === c[0] ? "selected" : ""}>${esc(c[0])}${c[0] === "Bangkok" ? " (Siam, city centre)" : ""}</option>`).join("")}</select></label>
  </details>
  <section class="block"><h2>Photos from Google</h2>
    <p class="note">With a Google key, the researched places show Google photos, their Google rating and exact location. Other places only load Google photos when you ask, to keep Google’s costs at zero.</p>
    <p class="note" style="color:var(--ink)">${gk ? (S.gkey ? "Key saved on this phone." : realKey(window.SEA_GOOGLE_KEY) || realKey(GOOGLE_KEY_IN_FILE) ? "Key set in config.js, so everyone gets photos." : "Using the key the developer shared with you.") : "No key yet."}</p>
    ${!gk && typeof frCfg === "function" && frCfg() && frState().name ? `<button class="btn small" type="button" id="gkask" style="margin-bottom:8px">${icon("users","i s")}Ask the developer to share theirs</button>` : ""}
    <label class="field">Google Maps API key<input type="text" id="gkey" autocomplete="off" spellcheck="false" placeholder="Paste your key here" value="${esc(S.gkey)}"></label>
    <div class="row" style="margin-top:10px"><button class="btn small primary" id="gkeySave" type="button">Save key</button><button class="btn small" id="gkeyTest" type="button">Test it</button></div>
    <p class="note" style="margin-top:10px">Photos only load with signal; Google doesn’t allow saving them for offline use.</p>
  </section>
  <section class="block"><h2>Friends and location sharing</h2>
    <p class="note">${frCfg() ? (frState().on ? `Sharing your location with ${Object.values(frState().list).filter(x => x.share).length} of ${Object.keys(frState().list).length} friends.` : "You aren’t sharing your location.") + " Choose who sees you, one by one." : "Not switched on yet (needs a free Firebase project, see FIREBASE-SETUP.md)."}</p>
    <a class="btn small" href="#tools/friends" style="margin-top:8px">${icon("users","i s")}Friends and sharing</a>
  </section>
  ${exp("detail-buttons") ? `<section class="block"><h2>Directions open in</h2>
    <div class="seg" role="group" aria-label="Maps app for directions" style="margin-top:6px"><button type="button" data-mapsapp="google" aria-pressed="${S.mapsApp !== "apple"}">Google Maps</button><button type="button" data-mapsapp="apple" aria-pressed="${S.mapsApp === "apple"}">Apple Maps</button></div></section>` : ""}
  <section class="block"><h2>Light look in the daytime</h2>
    <p class="note">Easier to read in bright sun: the light look from 7am to 6pm, the dark one in the evening. Changes when the app next opens.</p>
    <button class="switch" type="button" id="dayLook" aria-pressed="${S.dayLook === true}" style="margin-top:6px"><i></i>Light look during the day</button></section>
  <section class="block"><h2>Stop the phone asking again</h2>
    <p class="note">The iPhone decides how often to ask about your location and microphone, not the app. To make it remember: open the iPhone’s <b>Settings › Apps › Safari</b>, scroll to <b>Settings for Websites</b>, and set <b>Location</b>, <b>Microphone</b> and <b>Camera</b> to <b>Allow</b>. Then in <b>Settings › Privacy & Security › Location Services › Safari Websites</b>, choose <b>While Using the App</b>.</p>
  </section>
  <section class="block"><h2>Bottom bar</h2>
    <p class="note">If the bar with Map, Gaffs, Munch… is hidden or cut off at the bottom of your screen, slide this to move it up. Too high? Slide it left, below 0.</p>
    <label class="field">Move the bar: <b id="navLiftV">${+S.navLift || 0} px</b><input type="range" id="navLift" min="-40" max="120" step="2" value="${+S.navLift || 0}"></label>
    <button class="btn small" type="button" id="navLift0" style="margin-top:6px">Put it back</button></section>
  <section class="block"><h2>Funny mode</h2>
    <p class="note">For the lads: Tommy says hello when the app opens, China talks back when you tap it on the map, and Ben waves when you open Friends.</p>
    <button class="switch" type="button" id="funnyOn" aria-pressed="${S.funny === true}" style="margin-top:6px"><i></i>Funny mode</button>
  </section>
  <section class="block"><h2>Exchange rates</h2>
    <p class="note">How much £1 gets you. ${S.live ? `Live rates were last updated ${esc(S.live.date)}.` : "Live rates load when you open the Currency tool with signal."} Type your own rate to override one.</p>
    ${Object.keys(D.rates).filter(k => k !== "GBP").map(k => `<div class="rate-row"><label for="rate-${k}">£1 in ${k}</label><input type="number" step="any" min="0" id="rate-${k}" data-rate="${k}" value="${rate(k)}"><small>${S.rates[k] > 0 ? `Your own rate. Built-in: ${fmtNum(D.rates[k].v)} (${esc(D.rates[k].note)})` : liveRate(k) ? `Live rate. Built-in: ${fmtNum(D.rates[k].v)}` : `Built-in, ${esc(D.rates[k].note)}`}</small></div>`).join("")}
    <button class="btn small" id="resetRates" type="button" style="margin-top:10px">Clear my own rates</button>
    <p class="note" style="margin-top:10px">Built-in rates checked on: ${D.rateSources.map(s => `<a href="${esc(s[1])}" target="_blank" rel="noopener">${esc(s[0])}</a>`).join(", ")}.</p>
  </section>
  <section class="block" id="appUpdate"><h2>Update</h2>
    <p>This phone has version <b>${VERSION}</b>. On slow signal the app can keep using the copy saved on the phone; this fetches the newest one now (your saved cities, documents, trips and everything you've saved stay).</p>
    <button class="btn" type="button" id="updNow">${icon("download","i s")}Update now</button></section>
  <section class="block" id="aboutData"><h2>About the data</h2>
    <p>Version ${VERSION}: ${D.places.filter(p => p.c === "gaff").length} researched gaffs, ${D.places.filter(p => p.c === "munch").length} food spots, ${D.places.filter(p => p.c === "cool").length} activities, and a transport network across all seven countries of ${D.net.hubs.length} places and ${D.net.edges.length} connections. Prices and ratings were checked in ${esc(D.checked)}.</p>
    <p>${m ? `On top of that, ${Object.values(m.groups).reduce((a, g) => a + g.n, 0).toLocaleString("en-GB")} places in ${esc(listAnd(PLACE_DBS.map(db => (D.countries[db.cc] || {name:db.cc}).name)))} from OpenStreetMap (data as of ${esc((m.osm || "").slice(0, 10))}).` : "The wider places list loads from OpenStreetMap data when you have signal."} © OpenStreetMap contributors, Open Database Licence. Street map tiles by OpenFreeMap, © OpenMapTiles.</p>
    <p>Anything marked “not checked yet” uses typical prices, not ones we looked up. Taxi prices are estimates from Bangkok’s meter rates. OpenStreetMap doesn’t record prices or ratings, so its places never show a rating, and any price on one is a typical-price estimate marked “est.”.</p>
    <p class="note">Sources for the researched places: ${domains.map(esc).join(", ")}. Country outlines from Natural Earth. Weather by Open-Meteo. Exchange rates by the open currency-api project.</p>
    <details class="more"><summary>Photo credits</summary>
      <p class="note" style="margin-top:6px">Photos from Wikimedia Commons, cropped for the app and shared under the same licences:</p>
      <ul class="known note">${PHOTO_CREDITS.map(([what, by, lic, url]) => `<li>${esc(what)}: <a href="${esc(url)}" target="_blank" rel="noopener">${esc(by)}</a>, ${esc(lic)}</li>`).join("")}</ul>
    </details>
  </section></div>`;
}
// Settings › Update now: forget the app's saved copy (never the saved cities, photos packs or funny-mode media) and load the newest
async function updateNow(){
  if (navigator.onLine === false){ toast("Needs signal"); return; }
  toast("Getting the newest version…");
  try {
    const keep = /packs|media|tiles|places/;
    if (window.caches) for (const k of await caches.keys()) if (!keep.test(k)) await caches.delete(k);
    if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.update().catch(() => {});
  } catch(e){}
  location.reload();
}
function bindSetup(){
  const up = $("#updNow"); if (up) up.onclick = updateNow;
  const root = $("#pageview");
  $("#testLoc").onchange = e => {
    S.testLoc = e.target.value; persist();
    if (S.testLoc === "off"){ userLoc = null; locStatus = "idle"; updateMe(); locate(true); }
    else { applyTestLocation(); updateMe(); if (map) flyTo(userLoc, 12); toast(`Test location: ${S.testLoc}`); }
    rerender();
  };
  root.querySelectorAll("[data-cmode]").forEach(b => b.onclick = () => { S.countryMode = b.dataset.cmode; persist(); if (S.countryMode === "auto") locate(true); renderPage(); });
  root.querySelectorAll("[data-country]").forEach(b => b.onclick = () => setCountry(b.dataset.country, true));
  $("#relocate").onclick = () => locate(true);
  const dl = $("#dayLook"); if (dl) dl.onclick = () => { S.dayLook = S.dayLook !== true; persist(); renderPage(); toast(S.dayLook ? "Light look in the daytime: from the next time the app opens" : "Off"); };
  root.querySelectorAll("[data-mapsapp]").forEach(b => b.onclick = () => { S.mapsApp = b.dataset.mapsapp; persist(); renderPage(); toast(`Directions open in ${S.mapsApp === "apple" ? "Apple" : "Google"} Maps`); });
  const nl = $("#navLift"); if (nl){ nl.oninput = () => { S.navLift = +nl.value; $("#navLiftV").textContent = nl.value + " px"; navFit(); }; nl.onchange = () => persist(); }
  const nl0 = $("#navLift0"); if (nl0) nl0.onclick = () => { S.navLift = 0; persist(); navFit(); renderPage(); };
  $("#funnyOn").onclick = () => { if (typeof funnySet === "function") funnySet(S.funny !== true); else { S.funny = S.funny !== true; persist(); } toast(S.funny ? "Funny mode on. Close and reopen the app for Tommy." : "Funny mode off"); renderPage(); };
  const ga = $("#gkask"); if (ga) ga.onclick = () => gkAsk().then(() => toast("Asked: you’ll get Google photos once they say yes"), e => toast(e.message === "permission" ? "Firebase refused it: the developer needs to re-publish the rules" : "No signal? Try again"));
  $("#gkeySave").onclick = () => { S.gkey = $("#gkey").value.trim(); persist(); gReady = null; toast(S.gkey ? "Key saved on this phone" : "Key removed"); renderPage(); };
  $("#gkeyTest").onclick = async () => {
    const k = $("#gkey").value.trim(); if (k && k !== S.gkey){ S.gkey = k; persist(); gReady = null; }
    if (!googleKey()){ toast("Paste a key first"); return; }
    toast("Testing…");
    const pl = await googlePlace(D.places.find(p => p.id === "c-grandpalace"), ["photos"]);
    toast(pl && pl.photos && pl.photos.length ? "Working: Google found the Grand Palace with photos" : "Didn’t work here. Check the key and its website restriction, and test on your own web address.");
  };
  root.querySelectorAll("[data-rate]").forEach(inp => inp.onchange = () => { const v = parseFloat(inp.value); const k = inp.dataset.rate; if (v > 0 && Math.abs(v - (liveRate(k) || D.rates[k].v)) > 1e-9) S.rates[k] = v; else delete S.rates[k]; persist(); renderPage(); toast("Rate saved"); });
  $("#resetRates").onclick = () => { const old = S.rates; S.rates = {}; persist(); renderPage(); toast("Your own rates cleared", () => { S.rates = old; persist(); renderPage(); }); };
  if (!Places.meta) Places.ready().then(m => { if (m && ui.view === "tools" && ui.sub === "settings") renderPage(); });
}
