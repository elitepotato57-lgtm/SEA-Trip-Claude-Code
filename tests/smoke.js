// Quick check of the whole app in a phone-sized headless browser.
// Run from the repo root:   npm test   (or node tests/smoke.js). It starts its own little web server.
// Uses Playwright if it is installed (Claude Code's cloud machines have it), otherwise playwright-core
// (npm install) driving the Edge or Chrome already on the computer.
// It fails (exit code 1) if any page throws a JavaScript error, a tab scrolls sideways at 393 px,
// the map or its clusters don't appear, a place won't open, the look switch breaks, or the app won't load offline.
const { start } = require("./serve");
const fs = require("fs"), os = require("os"), path = require("path");

// a small real PDF (a pretend boarding pass) for the Documents check
function makePdf(lines){
  const NL = "\n";
  const esc = t => t.replace(/[\\()]/g, m => "\\" + m);
  const content = "BT /F1 16 Tf 50 790 Td " + lines.map((l, i) => (i ? "0 -26 Td " : "") + "(" + esc(l) + ") Tj").join(" ") + " ET";
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    ["<< /Length " + content.length + " >>", "stream", content, "endstream"].join(NL), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4" + NL;
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += [`${i + 1} 0 obj`, o, "endobj", ""].join(NL); });
  const x = out.length;
  out += ["xref", `0 ${objs.length + 1}`, "0000000000 65535 f "].join(NL) + NL
    + offs.map(n => String(n).padStart(10, "0") + " 00000 n " + NL).join("")
    + ["trailer", `<< /Size ${objs.length + 1} /Root 1 0 R >>`, "startxref", String(x), "%%EOF", ""].join(NL);
  const f = path.join(os.tmpdir(), "sea-trip-boarding-pass.pdf"); fs.writeFileSync(f, out, "latin1"); return f;
}
let chromium, launchOpts = {};
try { ({ chromium } = require("playwright")); }
catch (e) { ({ chromium } = require("playwright-core")); launchOpts = {channel: process.env.BROWSER || (process.platform === "win32" ? "msedge" : "chrome")}; }
const PORT = +process.env.PORT || 8765;
const BASE = process.env.BASE || `http://localhost:${PORT}/`;
const IGNORE = /config\.js|ERR_TUNNEL|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_PROXY|Failed to load resource|^Access to fetch at 'https:\/\/(?!localhost)[^']*' from origin [^ ]+ has been blocked by CORS policy/;
let failed = 0;
// SEA_EXP=all: every experiment switched on (npm test runs the whole check both ways); a few checks of the old layout skip then
const EXPON = process.env.SEA_EXP === "all";
if (EXPON) console.log("Experiments: ALL ON");
const ok = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) failed++; };

// chess: a square's place on the screen, and a tap on it
const chPt = (pg, q) => pg.evaluate(s => { const r = document.querySelector("#chB").getBoundingClientRect(), [x, y] = chXY(chSq(s), CH.flip), p = chAt(CH.v, x + .5, y + .5), k = r.width / 756; return [r.left + p.X * k, r.top + p.Y * k]; }, q);
const chTap = async (pg, q) => pg.mouse.click(...await chPt(pg, q));
(async () => {
  const server = process.env.BASE ? null : await start(PORT);
  // a pretend camera and microphone (poker's faces), allowed without asking
  const browser = await chromium.launch(Object.assign({args:["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--disable-features=WebRtcHideLocalIpsWithMdns"]}, launchOpts));
  // the real config.js holds Dylan's keys: tests never use it (no real Google or Firebase calls)
  const newCtx = browser.newContext.bind(browser);
  browser.newContext = async (...args) => { const c = await newCtx(...args); if (EXPON) await c.addInitScript(() => { try { localStorage.setItem("sea-exp-v1", JSON.stringify({"*":true})); } catch(e){} }); await c.route(/\/config\.js(\?|$)/, r => r.fulfill({status:200, contentType:"text/javascript", body:"/* config.js is blocked in tests */"})); return c; };
  // a phone in central Bangkok that allows location (the app no longer pretends: it uses the real position)
  const ctx = await browser.newContext({viewport:{width:393, height:852}, geolocation:{latitude:13.7466, longitude:100.5393}, permissions:["geolocation"]});
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !IGNORE.test(m.text())) errors.push(m.text()); });
  const sumHits = {};
  page.on("request", r => { const m = r.url().match(/places\/\w+\/sum-\w+\.json/); if (m) sumHits[m[0]] = (sumHits[m[0]] || 0) + 1; });

  await page.goto(BASE + "#map"); await page.waitForTimeout(6000);
  ok(await page.evaluate(() => !!document.querySelector("#map canvas")), "map canvas is drawn");
  ok(await page.evaluate(() => ui.mapCats.size === 0 && !ui.essKinds.size && !document.querySelector('#mapChips .chip[aria-pressed="true"]')), "the app opens on the map with nothing selected");
  await page.click("#mapChips [data-all]"); await page.waitForTimeout(4000);
  const dbs = await page.evaluate(() => PLACE_DBS.length);
  ok(Object.values(sumHits).every(n => n === 1) && Object.keys(sumHits).length === 3 * dbs, `each place summary downloads once, for all ${dbs} countries ` + JSON.stringify(sumHits));
  const cl = await page.evaluate(() => ["stay","food","do","ess","move"].filter(g => map.getLayer("cl-circle-" + g)).length);
  ok(cl === 5, "a cluster layer for each of the 5 categories");
  ok(await page.evaluate(() => map.queryRenderedFeatures().some(f => /^cl-circle-/.test(f.layer.id))), "clusters are visible on screen");
  ok(await page.evaluate(() => S.funny === false && !document.querySelector("#funnyIntro") && ui.mapFriends === false), "a new phone: funny mode is off (no intro) and friends aren't on the map");
  ok(await page.evaluate(() => { const c = doChip("boozer"); return c.l === "Boozas" && !c.note; }), "the Activities section is spelt Boozas, with no explainer when you pick it");

  for (const tab of ["gaffs", "munch", "activities", "tools", "tools/settings", "tools/transport", "tools/translate", "tools/emergency", "tools/split", "tools/friends", "tools/friends-play", "saved"]){
    await page.goto(BASE + "#" + tab); await page.waitForTimeout(1500);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 393, `${tab}: no sideways scroll (width ${w})`);
    if (tab === "tools/friends") ok(await page.evaluate(() => !document.querySelector("#funnyBen")), "funny mode off: nobody waves on Friends");
    if (tab === "tools/transport"){
      await page.waitForTimeout(1500);
      // (the names themselves need the map's font server, which some test machines can't reach, so this checks the layer and its data)
      const tm = await page.evaluate(() => { const d = tmap && tmap.getSource("cities") ? tmap.getSource("cities").serialize().data.features.map(f => f.properties.n) : [];
        return {layer:!!(tmap && tmap.getLayer("city-name")), hubMin:tmap && tmap.getLayer("hub-name").minzoom, n:d.length, hubsLeftOut:!d.some(n => Object.values(HUB).some(h => h.n === n)), some:d.slice(0, 4)}; });
      ok(tm.layer && tm.hubMin < 5 && tm.n > 10 && tm.hubsLeftOut, "the Transport map names the trip's towns and islands (stops keep their own names) " + JSON.stringify(tm));
    }
  }

  // a card whose photo won't load (a broken link remembered on the phone) tries the free photo, then keeps the drawing: never a typical photo
  await page.goto(BASE + "#gaffs"); await page.waitForTimeout(2500);
  const brokeId = await page.evaluate(() => { const sl = document.querySelector('#pageview [data-ph^="g-"]'); cph[sl.dataset.ph] = {src:"https://lh3.googleusercontent.com/broken-photo-for-test", at:Date.now(), g:true, gTried:true}; lsSet("card-photos-v3", cph); return sl.dataset.ph; });
  await page.reload(); await page.waitForTimeout(3000);
  await page.evaluate(id => document.querySelector(`#pageview [data-ph="${id}"]`).scrollIntoView(), brokeId); await page.waitForTimeout(3000);
  const broke = await page.evaluate(id => { const sl = document.querySelector(`#pageview [data-ph="${id}"]`), im = sl && sl.querySelector("img"); return {src:im ? im.getAttribute("src") : null, typ:!!(sl && sl.querySelector(".typ"))}; }, brokeId);
  ok(!broke.src && !broke.typ, "a card photo that won't load leaves the drawing, never a typical photo " + JSON.stringify(broke));
  ok(await page.evaluate(() => ![...document.querySelectorAll("#pageview .card img")].some(i => /img\/kind\//.test(i.getAttribute("src") || "")) && !document.querySelector("#pageview .card .typ")), "no typical photos on any card: a real photo or the drawing");
  await page.goto(BASE + "#munch"); await page.waitForTimeout(2000);
  await page.click(".card[data-open]");
  await page.waitForTimeout(1000);
  ok(await page.evaluate(() => !!document.querySelector("#sheetRoot .sheet")), "tapping a place opens its details");
  await page.click("#sheetRoot button[data-close]"); await page.waitForTimeout(600);

  // Design Lab: hidden on a new phone; Settings has no look controls; switching the Lab on brings it back, with the look inside it
  await page.goto(BASE + "#tools/settings"); await page.waitForTimeout(1000);
  ok(await page.evaluate(() => !document.querySelector("#labBtn") && !document.querySelector('#pageview [data-look]') && !document.querySelector('#pageview [data-labtoggle]') && S.design.on === false), "Design Lab is hidden by default and only a developer can switch it on");
  ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim().toUpperCase() === "#121417" && getComputedStyle(document.documentElement).getPropertyValue("--stay").trim().toUpperCase() === "#FF7A59"), "Dylan's look is the default (dark #121417, tropical section colours)");
  await page.goto(BASE + "#tools"); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !document.querySelector('#pageview a[href="#tools/developer"]')), "no Developer tool until ELITE POTATO is typed");
  await page.evaluate(() => { S.dev = true; persist(); renderPage(); }); await page.waitForTimeout(600);
  // (grouped Tools, an experiment: Developer is the last tile of its group, Our trip)
  ok(await page.evaluate(ex => { const g = ex ? [...document.querySelectorAll("#pageview .tgroup")].find(x => x.previousElementSibling && /Our trip/.test(x.previousElementSibling.textContent)) : document.querySelector("#pageview .tgrid"); const t = g ? [...g.querySelectorAll("a.tool")] : []; return t.length && t[t.length - 1].getAttribute("href") === "#tools/developer"; }, EXPON), "a developer phone gets Developer as the last tool");
  await page.goto(BASE + "#tools/developer"); await page.waitForTimeout(800);
  // Experiments: every switch is listed with its description; all off on a normal phone (all on in the experiments test run)
  const ex = await page.evaluate(() => ({n:expList().length, rows:document.querySelectorAll("#dev-exp [data-exp]").length, on:[...document.querySelectorAll("#dev-exp [data-exp]")].map(b => b.getAttribute("aria-pressed")), w:document.documentElement.scrollWidth}));
  ok(ex.n >= 1 && ex.rows === ex.n && ex.on.every(v => v === String(EXPON)) && ex.w <= 393, `Tools › Developer lists all ${ex.n} experiments, ${EXPON ? "all on" : "all off"} ` + JSON.stringify(ex));
  if (!EXPON){
    await page.click('#dev-exp [data-exp="tools-groups"]'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => exp("tools-groups") && document.documentElement.classList.contains("x-tools-groups") && JSON.parse(localStorage.getItem("sea-exp-v1"))["tools-groups"] === true), "a switch turns its experiment on, on this phone");
    await page.click('#dev-exp [data-exp="tools-groups"]'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => !exp("tools-groups") && !document.documentElement.classList.contains("x-tools-groups")), "and off again");
  }
  await page.click("#dev-lab"); await page.waitForTimeout(500);
  ok(await page.evaluate(() => !!document.querySelector("#labBtn") && S.design.on === true), "the Design Lab switches on from Tools › Developer");
  await page.click("#labBtn"); await page.waitForTimeout(400);
  await page.click('#lab [data-labtab="look"]'); await page.waitForTimeout(300);
  await page.click('#lab [data-look="paper"]'); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => document.documentElement.dataset.look === "paper"), "Paper Atlas look switches on from the Design Lab");
  await page.goto(BASE + "#map"); await page.waitForTimeout(3000);
  ok(await page.evaluate(() => map.getStyle().name.includes("Paper")), "map uses the Paper Atlas style");
  await page.click("#labBtn"); await page.waitForTimeout(400);
  await page.click('#lab [data-labtab="look"]'); await page.waitForTimeout(300);
  await page.click('#lab [data-look="night"]'); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => !document.documentElement.dataset.look), "back to the night look");

  // Currency: local money on the left, pounds on the right, and it works both ways
  await page.goto(BASE + "#tools/currency"); await page.waitForTimeout(800);
  const conv = await page.evaluate(() => { const ins = [...document.querySelectorAll(".conv input")]; return {left:ins[0] && ins[0].id, right:ins[1] && ins[1].id, leftCur:document.querySelector(".conv select").value}; });
  ok(conv.left === "cv-loc" && conv.right === "cv-gbp" && conv.leftCur === "THB", "the converter shows baht on the left and pounds on the right " + JSON.stringify(conv));
  await page.fill("#cv-loc", "1000"); await page.waitForTimeout(200);
  ok(await page.evaluate(() => Math.abs(parseFloat(document.querySelector("#cv-gbp").value) - 1000 / rate("THB")) < 0.02), "typing baht gives pounds");
  await page.fill("#cv-gbp", "10"); await page.waitForTimeout(200);
  ok(await page.evaluate(() => Math.abs(parseFloat(document.querySelector("#cv-loc").value) - 10 * rate("THB")) < 0.02), "typing pounds gives baht");

  // Budget is hidden (no tile, no Discover card) but its saved data is kept
  await page.evaluate(() => { S.budget.items.push({amt:100, cur:"THB", what:"test", at:Date.now()}); persist(); });
  await page.goto(BASE + "#tools"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => !document.querySelector('#pageview a[href="#tools/budget"]')), "Budget has no tile in Tools");
  await page.goto(BASE + "#discover"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => !document.querySelector('#pageview a[href="#tools/budget"]') && S.budget.items.some(x => x.what === "test")), "Discover shows no Budget card, and the spending is still saved");
  await page.evaluate(() => { S.budget.items = S.budget.items.filter(x => x.what !== "test"); persist(); });

  // Wi-Fi finder: straight to the main map with only Wi-Fi showing
  await page.goto(BASE + "#tools"); await page.waitForTimeout(800);
  // (with grouped Tools, an experiment, there's no Wi-Fi tile: Wi-Fi is on the map; its page still opens the same way)
  if (EXPON) await page.evaluate(() => go("#tools/wifi")); else await page.click('#pageview a[href="#tools/wifi"]');
  await page.waitForTimeout(5000);
  const wf = await page.evaluate(() => ({view:ui.view, ess:[...ui.essKinds], cats:ui.mapCats.size, n:mapRun.items.length, onlyWifi:mapRun.items.every(p => p.k === "wifi")}));
  ok(wf.view === "map" && wf.ess.join() === "wifi" && wf.cats === 0 && wf.onlyWifi, "Wi-Fi finder opens the map with only Wi-Fi places " + JSON.stringify(wf));
  await page.evaluate(() => { ui.essKinds.clear(); ui.essOpen = false; ui.mapCats = new Set(["gaff", "munch", "cool"]); mapRun.stash = null; renderMapUI(); });

  // map filters: picking Munch (from All) shows only food, with a price row; tapping Munch again clears the map
  await page.goto(BASE + "#map"); await page.waitForTimeout(2500);
  await page.evaluate(() => map.jumpTo({center:[100.5018, 13.7563], zoom:14.5})); await page.waitForTimeout(3500);
  await page.click('#mapChips [data-cat="munch"]'); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => [...ui.mapCats].join() === "munch" && !document.querySelector("#mapFilt").hidden), "tapping Munch shows only food, with the filter row");
  const before = await page.evaluate(() => mapRun.items.length);
  // price presets: every place left has a known or estimated price at or under the maximum, none with an unknown price
  await page.click('#mapFilt [data-pfp="2"]'); await page.waitForTimeout(1500);
  const cheap = await page.evaluate(() => ({n:mapRun.items.length, ok:mapRun.items.every(p => { const pr = pfPrice(p, "munch"); return pr && pr.gbp <= 2; })}));
  ok(cheap.ok && cheap.n > 0 && cheap.n < before, `£2 a dish keeps only places at or under £2 (${cheap.n} of ${before})`);
  // the same filter, the same answer in the Munch list
  await page.goto(BASE + "#munch"); await page.waitForTimeout(3000);
  // (Dylan, 24 Nov 2026) places with no saved price aren't hidden by a maximum: they come after the ones that fit, under their own heading
  const lst = await page.evaluate(() => { const it = listItems("munch"), fit = listItems.fit; return {max:ui.pf.munch.max, fitOk:it.slice(0, fit).every(p => passPF(p, "munch")),
    restUnknown:it.slice(fit).every(p => pfReason(p, "munch") === "unknown"), head:!it.slice(fit).length || !!document.querySelector(".pf-unk"), note:!!document.querySelector(".pf-note")}; });
  ok(lst.max === 2 && lst.fitOk && lst.restUnknown && lst.head && !lst.note, "the Munch list keeps the £2 maximum from the map: what fits first, then the places with no saved price under their own heading " + JSON.stringify(lst));
  // list polish: the distance slider (1 to 50 km, then 50+), a photo card first, stars under the name, no long price note
  await page.goto(BASE + "#activities"); await page.waitForTimeout(3500);
  await page.click("#l-filters"); await page.waitForTimeout(400);
  const sl = await page.evaluate(() => { const d = document.querySelector("#l-dist"); return {min:d.min, max:d.max, val:d.value, lab:document.querySelector("#l-distlab").textContent, chips:document.querySelectorAll("[data-radius]").length, note:/A maximum price uses/.test(document.querySelector("#fpanel").textContent)}; });
  ok(sl.min === "1" && sl.max === "51" && sl.val === "51" && /50\+/.test(sl.lab) && !sl.chips && !sl.note, "Filters has a distance slider up to 50+ km and no long price note " + JSON.stringify(sl));
  await page.evaluate(() => { const d = document.querySelector("#l-dist"); d.value = "7"; d.dispatchEvent(new Event("input", {bubbles:true})); d.dispatchEvent(new Event("change", {bubbles:true})); }); await page.waitForTimeout(2500);
  const sl2 = await page.evaluate(() => { const pt = focusPt(); return {r:ui.lists.cool.radius, lab:document.querySelector("#l-distlab").textContent, far:listItems("cool").filter(p => dist(pt, p) > 7).length}; });
  ok(sl2.r === 7 && /Within 7 km/.test(sl2.lab) && sl2.far === 0, "sliding to 7 km keeps only places within 7 km " + JSON.stringify(sl2));
  await page.evaluate(() => { ui.lists.cool.radius = 0; ui.lists.cool.filters = false; renderPage(); }); await page.waitForTimeout(2500);
  const top = await page.evaluate(() => { const it = listItems("cool"); const c = document.querySelector("#pageview .card"); const r = c.querySelector(".rate"), h = c.querySelector("h3");
    return {first:likelyPhoto(it[0]), anyRate:!!document.querySelector("#pageview .card .rate"), under:!r || h.nextElementSibling === r}; });
  ok(top.first && top.under, "the first Activities card is one with a photo, and stars sit right under the name " + JSON.stringify(top));
  await page.goto(BASE + "#gaffs"); await page.waitForTimeout(3000);
  ok(await page.evaluate(() => { const r = document.querySelector("#pageview .card .rate"); return !!r && r.previousElementSibling.tagName === "H3" && !!r.querySelector(".stars"); }), "researched hostels show their stars directly under the name");
  ok(await page.evaluate(() => /user-scalable=no/.test(document.querySelector('meta[name="viewport"]').content) && getComputedStyle(document.documentElement).touchAction === "manipulation"), "the page can't be double-tapped or pinched to zoom like a website");
  await page.goto(BASE + "#map"); await page.waitForTimeout(1500);
  // your own amount: one box the size of the preset buttons, in pounds; a nonsense amount is refused
  const box = await page.evaluate(() => { const b = document.querySelector("#mapFilt .pf-in"), c = document.querySelector('#mapFilt [data-pfp="2"]'); return {h:b.offsetHeight, ch:c.offsetHeight, w:b.offsetWidth, old:!!document.querySelector("#mapFilt [data-pfset], #mapFilt [data-pfcur]")}; });
  ok(box.h === box.ch && box.w < 80 && !box.old, "the own-amount box is the size of a price button, with no Set button or currency menu " + JSON.stringify(box));
  await page.fill('#mapFilt [data-pfamt]', "3.5"); await page.press('#mapFilt [data-pfamt]', "Enter"); await page.waitForTimeout(1200);
  ok(await page.evaluate(() => ui.pf.munch.max === 3.5 && ui.pf.munch.cur === "GBP" && document.querySelector("#mapFilt .pf-in").classList.contains("on") && mapRun.items.every(p => passPF(p, "munch"))), "typing 3.5 sets a £3.50 maximum");
  await page.fill('#mapFilt [data-pfamt]', "-3"); await page.press('#mapFilt [data-pfamt]', "Enter"); await page.waitForTimeout(500);
  ok(await page.evaluate(() => ui.pf.munch.max > 0 && document.querySelector('#mapFilt [data-pfamt]').getAttribute("aria-invalid") === "true"), "a negative custom amount is refused");
  ok(await page.evaluate(() => document.querySelectorAll("#mapFilt [data-mr]").length === 6), "star chips on the map: any, 1 to 5 stars (Dylan, 24 Nov 2026)");
  await page.click('#mapFilt [data-pfp=""]'); await page.waitForTimeout(600);
  ok(await page.evaluate(() => ui.pf.munch.max === null), "Any clears the maximum");
  await page.click('#mapChips [data-cat="munch"]'); await page.waitForTimeout(1500);
  ok(await page.evaluate(() => ui.mapCats.size === 0 && mapRun.items.length === 0), "tapping the only section again switches everything off");
  await page.click('#mapChips [data-all]'); await page.waitForTimeout(800);
  ok(await page.evaluate(() => document.querySelector("#mapFilt").hidden && ui.mapCats.size === 3), "All brings everything back, without the filter row");
  await page.click('#mapChips [data-all]'); await page.waitForTimeout(800);
  ok(await page.evaluate(() => ui.mapCats.size === 0 && !ui.essKinds.size && document.querySelector('#mapChips [data-all]').getAttribute("aria-pressed") === "false"), "tapping All when everything shows clears it (just the map)");
  await page.click('#mapChips [data-all]'); await page.waitForTimeout(800);
  // the bottom bar has Transport, and it opens the journey planner
  ok(await page.evaluate(() => [...document.querySelectorAll("#tabs a")].map(a => a.textContent.trim()).join(",") === "Map,Gaffs,Munch,Activities,Transport,Tools"), "six tabs: Map, Gaffs, Munch, Activities, Transport, Tools");
  await page.click('#tabs a[href="#tools/transport"]'); await page.waitForTimeout(1000);
  ok(await page.evaluate(() => ui.sub === "transport" && document.querySelector('#tabs a[aria-current="page"]').textContent.trim() === "Transport"), "the Transport tab opens the journey planner and lights up");
  // new questions in the map search: what a tuk-tuk should cost, and "I'm hungover"
  await page.goto(BASE + "#map"); await page.waitForTimeout(1500);
  await page.evaluate(() => map.jumpTo({center:[100.5300, 13.7445], zoom:14}));
  await page.fill("#m-q", "how much should a tuk-tuk cost to Siam Paragon?"); await page.waitForTimeout(600);
  await page.click("#mapSugs [data-ask]"); await page.waitForTimeout(4000);
  const fare = await page.evaluate(() => [...document.querySelectorAll("#askBody .fare")].map(f => f.innerText.replace(/\s+/g, " ")));
  ok(fare.length >= 3 && /Tuk-tuk/.test(fare[0]) && /est\./.test(fare[0]), "tuk-tuk question: estimated fares, the tuk-tuk first, marked est. " + JSON.stringify(fare));
  await page.evaluate(() => closeDetail()); await page.waitForTimeout(500);
  await page.fill("#m-q", "I'm hungover, what would cure me?"); await page.waitForTimeout(600);
  await page.click("#mapSugs [data-ask]"); await page.waitForTimeout(1200);
  const rx = await page.evaluate(() => [...document.querySelectorAll("#askBody .rx b")].map(b => b.textContent));
  ok(rx.length >= 3 && /ORS/.test(rx[0]) && await page.evaluate(() => !!document.querySelector("#askBody [data-rxnear]")), "hangover question: what to buy, ORS first, and the nearest pharmacy button " + JSON.stringify(rx));
  await page.evaluate(() => closeDetail()); await page.waitForTimeout(500);
  await page.goto(BASE + "#tools/guide"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => /Hangover and the shits/.test(document.querySelector("#g-rx h2").textContent) && document.querySelectorAll("#g-rx .rx").length >= 5), "the guide has a Hangover and the shits section");
  // Munch: gluten-free; Essentials: luggage lockers
  await page.goto(BASE + "#munch"); await page.waitForTimeout(1500);
  ok(await page.evaluate(() => [...document.querySelectorAll("#pageview .chip")].some(c => /Gluten-free/.test(c.textContent))), "Munch has a Gluten-free button");
  ok(await page.evaluate(() => ESS.some(e => e.id === "luggage")), "Essentials has luggage lockers");

  // Indonesia: the map, lists, search and Tools work in Sumatra, Bali and Lombok too
  await page.evaluate(() => { setFocus({n:"Palembang", lat:-2.9888, lng:104.7569}); setCountry("ID", true); });
  await page.goto(BASE + "#map"); await page.waitForTimeout(1500);
  await page.evaluate(() => { ui.mapCats = new Set(["munch"]); renderMapUI(); map.jumpTo({center:[104.7569, -2.9888], zoom:14.5}); }); await page.waitForTimeout(4000);
  const idMap = await page.evaluate(() => ({n:mapRun.items.length, id:mapRun.items.filter(p => p.cc === "ID").length, box:!!document.querySelector('#mapFilt [data-pfamt]')}));
  ok(idMap.id > 20 && idMap.box, "Palembang food shows on the map, with the price filter " + JSON.stringify(idMap));
  // Surf: the Activities chip goes straight to the map with only researched surf spots; a spot shows its photo, waves and Surfline
  await page.evaluate(() => { setFocus({n:"Kuta Lombok", lat:-8.8853, lng:116.2757}); });
  await page.goto(BASE + "#activities"); await page.waitForTimeout(2500);
  await page.click('[data-chip="surf"]'); await page.waitForTimeout(5000);
  const surf = await page.evaluate(() => ({view:ui.view, surf:ui.mapSurf, n:mapRun.items.length, all:mapRun.items.every(p => p.k === "surf"), chip:document.querySelector("#mapChips [data-surf]").getAttribute("aria-pressed")}));
  ok(surf.view === "map" && surf.surf && surf.n >= 5 && surf.all && surf.chip === "true", "Surf in Activities opens the map with only surf spots " + JSON.stringify(surf));
  await page.evaluate(() => selectPlace("s-gerupukinside", true)); await page.waitForTimeout(4000);
  const pv = await page.evaluate(() => ({img:(document.querySelector("#preview .ph img") || {}).src || "", wave:(document.querySelector("#preview [data-surf]") || {}).textContent || ""}));
  ok(/img\/surf\/gerupuk\.jpg$/.test(pv.img), "a surf spot's preview shows its photo, straight from the app " + JSON.stringify(pv));
  ok(/ft/.test(pv.wave) || pv.wave === "", "and the wave height when the forecast answers " + JSON.stringify(pv.wave));
  await page.click('#preview [data-open]'); await page.waitForTimeout(3000);
  const sb = await page.evaluate(() => ({box:!!document.querySelector("#surfBox"), link:(document.querySelector('#surfBox a[href*="surfline.com"]') || {}).href || "", src:/Wikivoyage/.test(document.querySelector(".srcs").textContent)}));
  ok(sb.box && /surfline\.com\/search\//.test(sb.link) && sb.src, "its details show Surf now, Open on Surfline and the sources " + JSON.stringify(sb));
  await page.click("#sheetRoot button[data-close]"); await page.waitForTimeout(500);
  await page.click("#mapChips [data-cat=\"cool\"]"); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => !ui.mapSurf && !mapRun.items.some(p => p.k === "surf")), "tapping Activities on the map leaves surf mode");
  ok(await page.evaluate(() => !document.querySelector("#near, .near-title") && !document.querySelector("#mapChips [data-filters]")), "no Closest to you strip at the bottom of the map");
  await page.evaluate(() => { ui.mapCats = new Set(["munch"]); renderMapUI(); });
  const pem = await page.evaluate(async () => (await Places.search("pempek", {lat:-2.9888, lng:104.7569})).map(s => s.n));
  ok(pem.length > 0 && pem.every(n => /pempek|empek/i.test(n)), "search finds pempek places in Palembang " + JSON.stringify(pem.slice(0, 3)));
  await page.evaluate(() => { setFocus({n:"Ubud", lat:-8.5069, lng:115.2625}); });
  await page.goto(BASE + "#gaffs"); await page.waitForTimeout(4000);
  const ubud = await page.evaluate(() => ({cards:document.querySelectorAll("#pageview .card[data-open]").length, rp:/Rp/.test(document.querySelector("#pageview .cards") ? document.querySelector("#pageview .cards").textContent : "")}));
  ok(ubud.cards > 5 && ubud.rp, "Ubud stays list with rupiah estimates " + JSON.stringify(ubud));
  await page.goto(BASE + "#tools/guide"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => /Indonesia guide/.test(document.querySelector("#pageview h1").textContent) && /500,000 rupiah/.test(document.querySelector("#pageview").textContent)), "the guide switches to Indonesia");
  await page.goto(BASE + "#tools/emergency"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => !!document.querySelector('#pageview a[href="tel:118"]') && /Jakarta/.test(document.querySelector("#pageview").textContent)), "Indonesia's emergency numbers and the embassy in Jakarta");
  await page.goto(BASE + "#tools/translate"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => /Indonesian phrasebook/.test(document.querySelector("#h-pb").textContent) && /Terima kasih/.test(document.querySelector("#pageview").textContent)), "the phrasebook switches to Indonesian");
  const w3 = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(w3 <= 393, `no sideways scroll on the Indonesian pages (width ${w3})`);
  await page.evaluate(() => { setFocus(null); setCountry("TH", true); });
  await page.goto(BASE + "#map"); await page.waitForTimeout(1500);
  await page.evaluate(() => { ui.mapCats = new Set(["gaff", "munch", "cool"]); renderMapUI(); map.jumpTo({center:[100.5018, 13.7563], zoom:14.5}); }); await page.waitForTimeout(2500);

  // Transport on the map: Airports counts only airports, zoomed out and in, and a selected airport stays selected through zooming
  await page.evaluate(() => { ui.mapCats = new Set(["move"]); ui.mf.move.t = "airport"; renderMapUI(); map.jumpTo({center:[100.6, 13.8], zoom:8}); }); await page.waitForTimeout(3500);
  const air = await page.evaluate(() => ({mode:mapRun.mode, total:mapRun.total, status:document.querySelector("#mapStatusTxt").textContent}));
  ok(air.total > 0 && air.total < 20 && !/\d/.test(air.status), "zoomed out, Transport › Airports counts only airports, and no place count is shown beside Map / List " + JSON.stringify(air));
  await page.evaluate(() => map.jumpTo({center:[100.65, 13.8], zoom:10})); await page.waitForTimeout(3500);
  const airIn = await page.evaluate(() => ({mode:mapRun.mode, n:mapRun.items.length, kinds:[...new Set(mapRun.items.map(p => p.k))]}));
  ok(airIn.mode === "detail" && airIn.n >= 2 && airIn.kinds.every(k => k === "airport"), "zoomed in, only airport pins " + JSON.stringify(airIn));
  const pick = await page.evaluate(() => { const p = mapRun.items.find(x => x.k === "airport"); selectPlace(p.id); return {id:p.id, c:[p.lng, p.lat]}; });
  await page.evaluate(c => map.jumpTo({center:c, zoom:7}), pick.c); await page.waitForTimeout(2500);
  const outSel = await page.evaluate(id => ({sel:ui.mapSel === id, hl:mapRun.hl === id, prev:!!document.querySelector("#preview"), mode:mapRun.mode}), pick.id);
  await page.evaluate(c => map.jumpTo({center:c, zoom:11}), pick.c); await page.waitForTimeout(3000);
  const inSel = await page.evaluate(id => ({sel:ui.mapSel === id, hl:mapRun.hl === id, prev:!!document.querySelector("#preview"), pin:mapRun.items.some(p => p.id === id)}), pick.id);
  ok(outSel.sel && outSel.hl && outSel.prev && inSel.sel && inSel.hl && inSel.prev && inSel.pin, "the selected airport stays selected after zooming out and back in " + JSON.stringify({outSel, inSel}));
  await page.evaluate(() => { selectPlace(null); ui.mf.move.t = "all"; ui.mapCats = new Set(["gaff", "munch", "cool"]); renderMapUI(); map.jumpTo({center:[100.5018, 13.7563], zoom:14.5}); }); await page.waitForTimeout(2500);

  // Journey planner: every leg's 12Go button matches that leg (mode and direction), with the date and group
  await page.goto(BASE + "#tools/transport"); await page.waitForTimeout(1200);
  await page.evaluate(() => { ui.tp.from = hubNode("bkk"); ui.tp.to = hubNode("gilit"); ui.tp.date = addDays(todayISO(), 20); ui.tp.people = 2; ui.tp.go = false; renderPage(); }); await page.waitForTimeout(800);
  const tripsBefore = await page.evaluate(() => document.querySelectorAll(".trip").length);
  await page.click("#tp-go"); await page.waitForTimeout(1500);
  const tripsAfter = await page.evaluate(() => document.querySelectorAll(".trip.compact").length);
  ok(tripsBefore === 0 && tripsAfter > 0, `journeys show only after Search is pressed (${tripsBefore} before, ${tripsAfter} after)`);
  // tapping a 3-leg journey opens every leg, with its own map
  await page.evaluate(() => { const i = ui._trips.findIndex(t => t.legs.length === 3); document.querySelector(`[data-trip="${i}"]`).click(); }); await page.waitForTimeout(1500);
  const book = await page.evaluate(() => { const legs = [...document.querySelectorAll("#sheetRoot .leg")]; return legs.length === 3 ? legs.map(l => { const a = l.querySelector("a[data-book]"); return a ? a.getAttribute("href") : ""; }) : null; });
  ok(await page.evaluate(() => !!document.querySelector("#sheetRoot #legMap")), "the journey sheet has its own map");
  const d20 = await page.evaluate(() => addDays(todayISO(), 20));
  ok(book && /\/flights\/bangkok\/denpasar-airport\?date=/.test(book[0]) && /\/padang-bai\?/.test(book[1]) && /\/ferry\/padang-bai\/gili-trawangan\?/.test(book[2]) && book.every(h => h.includes("date=" + d20) && h.includes("people=2")), "Bangkok to Gili T: flight, transfer and ferry each link to their own 12Go page " + JSON.stringify(book));
  ok(await page.evaluate(() => /12Go shows the real departures/.test(document.querySelector("#sheetRoot").textContent)), "the planner says 12Go confirms the service, price and seats");
  ok(await page.evaluate(() => /google\.com\/travel\/flights/.test(document.querySelector("#sheetRoot").innerHTML)), "a flight leg links to Google Flights for the date");
  await page.evaluate(() => closeDetail());
  await page.evaluate(() => { ui.tp.from = null; ui.tp.to = null; ui.tp.date = ""; ui.tp.people = 1; });
  await page.goto(BASE + "#map"); await page.waitForTimeout(1500);

  // questions in the search box: typed questions get an answer row; answers list nearby places
  await page.fill("#m-q", "toilets near me"); await page.waitForTimeout(600);
  ok(await page.evaluate(() => { const b = document.querySelector("#mapSugs button"); return !!b && b.hasAttribute("data-ask"); }), "a typed question offers an answer first");
  await page.click("#mapSugs [data-ask]"); await page.waitForTimeout(4000);
  const toil = await page.evaluate(() => ({rows:document.querySelectorAll("#sheetRoot .ask-row").length, title:(document.querySelector("#askBody h3") || {}).textContent}));
  ok(toil.rows > 0 && /Toilets/.test(toil.title), "nearest toilets are listed " + JSON.stringify(toil));
  await page.click("#sheetRoot button[data-close]"); await page.waitForTimeout(300);
  const ans = await page.evaluate(async () => { const r = await answerAsk("best cheap restaurant near me"); return r.items.map(x => ({c:x.p.c, band:priceBand(x.p), km:x.km})); });
  ok(ans.length > 0 && ans.every(x => x.c === "munch" && x.band === 1 && x.km <= 5), "best cheap restaurant near me: cheap food within 5 km " + ans.length);
  await page.fill("#m-q", ""); await page.waitForTimeout(300);

  // "take me to the nearest ATM", typed: the map moves to the single nearest ATM, selects its pin and opens the preview with directions
  const pagesBefore = ctx.pages().length;
  await page.fill("#m-q", "Take me to the nearest ATM"); await page.waitForTimeout(700);
  ok(await page.evaluate(() => /nearest ATM/.test((document.querySelector("#mapSugs [data-ask]") || {}).textContent || "")), "a nearest-place request offers to go there");
  await page.press("#m-q", "Enter"); await page.waitForTimeout(5000);
  const near = await page.evaluate(() => { const p = ui.mapSel && findPlace(ui.mapSel); return p && {k:p.k, km:dist(userLoc, p), ess:[...ui.essKinds], prev:!!document.querySelector("#preview"), dir:!!document.querySelector('#preview a[href*="maps/dir"]'), ring:mapRun.hl === ui.mapSel ? 1 : 0, z:map.getZoom()}; });
  ok(near && ["atm", "bank"].includes(near.k) && near.km < 2 && near.prev && near.dir && near.ring === 1 && near.z > 14 && near.ess.join() === "atm", "the nearest ATM is selected on the map with its preview and directions " + JSON.stringify(near));
  // check it really is the nearest: nothing loaded nearby is closer
  ok(await page.evaluate(async () => { const p = findPlace(ui.mapSel), d = dist(userLoc, p); const all = await Places.near("ess", userLoc, {maxKm:d + 0.05, want:400, test:x => ["atm", "bank"].includes(x.k)}); return all.items.every(x => dist(userLoc, x) >= d - 1e-6); }), "no ATM in the data is closer than the one chosen");
  ok(ctx.pages().length === pagesBefore, "directions are offered, not launched");
  await page.evaluate(() => selectPlace(null));
  // with location blocked it says so and uses the middle of the map, rather than pretending
  await page.evaluate(() => { window.__toasts = []; const t = window.toast; window.toast = (m, u) => { __toasts.push(m); return t(m, u); }; S.testLoc = "off"; userLoc = null; locStatus = "idle"; navigator.geolocation.getCurrentPosition = (ok, err) => setTimeout(() => err({code:1}), 50); });
  await page.evaluate(() => goNearest("where's the closest pharmacy")); await page.waitForTimeout(4000);
  const den = await page.evaluate(() => { const p = ui.mapSel && findPlace(ui.mapSel); return {k:p && p.k, status:locStatus, toast:__toasts.join(" | ")}; });
  ok(den.k === "pharmacy" && den.status === "denied" && /location is off/.test(den.toast), "with location blocked, the nearest pharmacy to the map is shown and labelled honestly " + JSON.stringify(den));
  await page.evaluate(() => { selectPlace(null); delete navigator.geolocation.getCurrentPosition; ui.essKinds.clear(); ui.mapCats = new Set(["gaff", "munch", "cool"]); renderMapUI(); });
  await page.evaluate(() => new Promise(r => locate(false, r)));

  // Documents: a PDF boarding pass and a picture of a TDAC are read on the phone, named and sorted
  await page.goto(BASE + "#tools/docs"); await page.waitForTimeout(1200);
  await page.setInputFiles("#docAdd", makePdf(["AirAsia BOARDING PASS", "Passenger MR SMITH/JOHN", "Flight FD 3436   Gate 12   Seat 14A",
    "DMK Bangkok Don Mueang to CNX Chiang Mai", "Departure 02 Dec 2026 07:15"]));
  await page.waitForFunction(() => document.querySelector('#docList [data-doc]'), null, {timeout:30000}).catch(() => {});
  ok(await page.evaluate(() => { const t = document.querySelector("#docList").innerText.replace(/\s+/g, " "); return /DMK → CNX, 2 Dec/.test(t) && /Boarding pass · John Smith/.test(t); }), "a PDF boarding pass is read, named (type and passenger) and filed under its journey in Flights");
  const ocr = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 1100; c.height = 420; const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#111"; g.font = "bold 44px Arial";
    ["THAILAND DIGITAL ARRIVAL CARD", "TDAC No. A12345678", "Arrival date 27/11/2026"].forEach((t, i) => g.fillText(t, 40, 90 + i * 110));
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    try { const d = await addDocFile(new File([blob], "IMG_2041.png", {type:"image/png"})); return {section:d.section, name:d.name}; } catch(e){ return {err:String(e)}; }
  });
  ok(ocr.section === "entry" && /TDAC/.test(ocr.name), "a picture of a TDAC is read on the phone and filed under TDAC and visas " + JSON.stringify(ocr));
  // a TDAC PDF that also lists a flight, an airport and a hotel goes in TDAC and visas, named for its person (Dylan, 25 Nov 2026)
  await page.setInputFiles("#docAdd", makePdf(["THAILAND DIGITAL ARRIVAL CARD", "Arrival Card No. TDAC2611ABCD", "Family Name MURPHY", "First Name DYLAN",
    "Arrival Date 27/11/2026", "Mode of Transport COMMERCIAL FLIGHT", "Flight No./Vehicle No. TG917", "Departure Date 26/11/2026", "BKK Suvarnabhumi Airport", "Accommodation HOTEL"]));
  await page.waitForFunction(() => /TDAC arrival card · Dylan Murphy/.test(document.querySelector("#docList").textContent), null, {timeout:30000}).catch(() => {});
  const td = await page.evaluate(async () => (await Docs.all()).find(d => /MURPHY/.test(d.text || "")) || {});
  ok(td.section === "entry" && /TDAC arrival card · Dylan Murphy, 27 Nov/.test(td.name), "a TDAC PDF that mentions a flight goes in TDAC and visas, with the person's name " + JSON.stringify({s:td.section, n:td.name}));
  // Sort all documents again: one put in the wrong section (as before the fix) goes back where it belongs
  await page.evaluate(async () => { const d = (await Docs.all()).find(x => /MURPHY/.test(x.text || "")); d.section = "flight"; d.name = "Flight, 27 Nov"; d.v = 3; await Docs.put(d); });
  await page.goto(BASE + "#tools/docs"); await page.waitForTimeout(1200);
  await page.click("#docResort"); await page.waitForFunction(() => !document.querySelector("#docResort").disabled, null, {timeout:60000}).catch(() => {});
  const rs = await page.evaluate(async () => (await Docs.all()).map(d => [d.section, d.name]));
  ok(rs.some(([s, n]) => s === "entry" && /TDAC arrival card · Dylan Murphy/.test(n)) && !rs.some(([s, n]) => s === "flight" && /^Flight, 27 Nov/.test(n)), "Sort all documents again puts a misfiled TDAC back in TDAC and visas " + JSON.stringify(rs));
  const bk = await page.evaluate(async () => (await makeBackup()).docs.length);
  ok(bk >= 2, `documents go into the backup file (${bk})`);
  await page.goto(BASE + "#tools/docs"); await page.waitForTimeout(1200);
  await page.click("#docList [data-doc]"); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => !!document.querySelector("#docView canvas.doc-page, #docView img")), "a document opens to view");
  // renaming: typed, then closed with the X (no Save pressed), and still there after the app restarts
  await page.fill("#docName", "Dylan's return flight"); await page.waitForTimeout(900);
  await page.click("#sheetRoot button[data-close]"); await page.waitForTimeout(400);
  {                                                     // the app opened again (a second window on the same phone storage)
    const p2 = await page.context().newPage(); await p2.goto(BASE + "#tools/docs"); await p2.waitForTimeout(2500);
    ok(await p2.evaluate(() => /Dylan's return flight/.test(document.querySelector("#docList").textContent)), "a renamed document keeps its new name after the app restarts, without pressing Save");
    await p2.close();
  }

  // Settings › Bottom bar: the slider raises the tab bar, and it's kept; the bar is always on screen
  await page.goto(BASE + "#tools/settings"); await page.waitForTimeout(900);
  const nb0 = await page.evaluate(() => document.getElementById("tabs").getBoundingClientRect().bottom);
  await page.evaluate(() => { const r = document.getElementById("navLift"); r.value = 40; r.dispatchEvent(new Event("input")); r.dispatchEvent(new Event("change")); });
  await page.waitForTimeout(300);
  const nb = await page.evaluate(() => ({b:document.getElementById("tabs").getBoundingClientRect().bottom, h:innerHeight, kept:S.navLift}));
  ok(Math.round(nb0 - nb.b) === 40 && nb.kept === 40 && nb.b <= nb.h, "Settings › Bottom bar moves the tab bar up and keeps it " + JSON.stringify({nb0, nb}));
  await page.click("#navLift0"); await page.waitForTimeout(300);
  ok(await page.evaluate(() => S.navLift === 0 && document.getElementById("tabs").getBoundingClientRect().bottom <= innerHeight), "Put it back returns the bar to the bottom");

  // Tools › Trip money: the budgeting page opens inside the app, works without Claude, and links back
  await page.goto(BASE + "#tools"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => !!document.querySelector('#pageview a[href="#tools/money"]')), "Tools has the Trip money tile");
  // it opens inside the app like the other tools: Tools header with a back arrow, the tab bar, the page in a frame
  await page.click('#pageview a[href="#tools/money"]'); await page.waitForTimeout(2000);
  const tmIn = await page.evaluate(() => { const f = document.querySelector("#pageview iframe.money-frame"), d = f && f.contentDocument;
    return {back:!!document.querySelector('#pageview a[href="#tools"]'), tabs:getComputedStyle(document.getElementById("tabs")).display === "none", title:d && d.querySelector(".top h1") ? (d.querySelector(".top h1").getClientRects().length ? "shown" : "none") : "", fb:f ? Math.round(f.getBoundingClientRect().bottom) : 0, ih:innerHeight, h:f ? f.getBoundingClientRect().height : 0,
      left:!!(d && d.querySelector("#left")), appBtn:d && d.querySelector("#backApp") ? (d.querySelector("#backApp").getClientRects().length ? "shown" : "none") : "", w:document.documentElement.scrollWidth}; });
  ok(tmIn.back && tmIn.tabs && tmIn.title === "none" && tmIn.fb >= tmIn.ih - 40 && tmIn.h > 300 && tmIn.left && tmIn.appBtn === "none" && tmIn.w <= 393, "Trip money opens full screen inside the app: no tab bar, no second title, ‹ Tools at the top " + JSON.stringify(tmIn));
  await page.click('#pageview a[href="#tools"]'); await page.waitForTimeout(700);
  ok(await page.evaluate(() => location.hash === "#tools" && !!document.querySelector('#pageview a[href="#tools/money"]') && getComputedStyle(document.getElementById("tabs")).display !== "none"), "back from Trip money goes to the Tools menu, with the tab bar back");
  {
    const p2 = await page.context().newPage(); const errs = []; p2.on("pageerror", e => errs.push(e.message));
    await p2.setViewportSize({width:393, height:852}); await p2.goto(BASE + "money/"); await p2.waitForTimeout(1500);
    const tm = await p2.evaluate(() => ({left:!!document.querySelector("#left"), back:!!document.querySelector('a[href="../#tools"]'), sync:document.querySelector("#sync").textContent, w:document.documentElement.scrollWidth}));
    await p2.click("#addTab"); await p2.fill("#qa", "80 pad thai"); await p2.waitForTimeout(200); await p2.click("#aGo"); await p2.waitForTimeout(400);
    // a whole day typed on one line becomes one spend per amount; a money pot goes down as you spend
    await p2.click("#addTab"); await p2.fill("#qa", "Chang Mai 1 December 30 baht taxi 65 baht washing 200 massage 219 chicken stir fry + Chang 2 December 100 baht food and drink 7/11283 baht taxi to waterfalls");
    await p2.waitForTimeout(200); const many = await p2.textContent("#aGo"); await p2.click("#aGo"); await p2.waitForTimeout(300);
    await p2.evaluate(() => { window.__tm.S.set.pot = {a:1000, cur:"THB", since:Date.now()}; });
    const pot = await p2.evaluate(() => window.__tm.potLeft());
    ok(/Add 6 spends/.test(many) && pot && pot.a === 1000 && pot.left < 1000, "Trip money: a day typed on one line splits into a spend per amount, and the money pot goes down " + JSON.stringify({many, pot}));
    // a stay: "400 baht per night 3 nights guesthouse" becomes 3 nights, one spend each, on the days after check-in
    await p2.click("#addTab"); await p2.fill("#qa", "400 baht per night 3 nights guesthouse"); await p2.waitForTimeout(200);
    const stayBtn = await p2.textContent("#aGo"); await p2.click("#aGo"); await p2.waitForTimeout(300);
    const nights = await p2.evaluate(() => [...window.__tm.S.tx.values()].filter(t => /^Guesthouse · night/.test(t.name)).map(t => -t.local));
    ok(/Add 3 nights, ฿1,200/.test(stayBtn) && nights.join() === "400,400,400", "Trip money: a stay is added night by night, from a total or a price per night " + JSON.stringify({stayBtn, nights}));
    const n = await p2.evaluate(() => window.__tm.S.tx.size - 9);
    const day = await p2.evaluate(() => window.__tm.parseNotes("0 baht taxi 65 baht washing 75 baht food 300 grab 200 massage 219 chicken stir fry + Chang", {cur:"THB"}));
    ok(day.list.map(t => -t.local).join() === "65,75,300,200,219" && day.skipped.join() === "0 baht taxi", "Trip money: a whole day pasted on one line splits at each new number " + JSON.stringify(day.list.map(t => [t.local, t.name])));
    // Trip money experiments (tm-*): all on in the experiments run, and with them off nothing of theirs shows
    await p2.evaluate(() => { const T = window.__tm, S = T.S, d = new Date(); d.setDate(d.getDate() - 2);
      S.set = {...S.set, start:d.toISOString().slice(0, 10), daily:30, cb:{THB:25}, caps:{alcohol:10}, pot:{a:20000, cur:"THB", since:Date.now()}};
      const ev = new Date(d); ev.setHours(21, 0, 0, 0);
      [["Chang #beach", 100, "alcohol", ev.getTime()], ["Pad thai", 80, "food", ev.getTime() - 36e5]].forEach(([name, v, cat, ts], i) => T.putTx({id:"x" + i, ts, name, sub:"", cat, kind:"spend", method:"cash", gbp:-v / 44, local:-v, cur:"THB", split:1, oneoff:false, settled:false, note:"", person:"", src:"manual", key:name.toLowerCase(), edited:true}));
      T.changed(); });
    await p2.waitForTimeout(400);
    const xm = await p2.evaluate(() => ({panels:["capP", "nightP", "calP", "placeP", "statP"].filter(id => document.getElementById(id)), fcast:!!document.querySelector(".fcast"),
      beer:/Beers\s*1\b/.test((document.getElementById("statP") || {}).innerText || ""), sub:document.querySelector("#leftSub").textContent, w:document.documentElement.scrollWidth}));
    await p2.click("#addTab"); await p2.fill("#qa", "90 pad thai"); await p2.waitForTimeout(200);
    const mem = await p2.evaluate(() => (document.querySelector("#aX") || {}).innerText || ""); await p2.click("#addS [data-close]");
    await p2.click('.tab[data-go="activity"]'); await p2.waitForTimeout(200);
    const tags = await p2.evaluate(() => [...document.querySelectorAll("#xRow [data-tagf]")].map(x => x.textContent));
    await p2.click('.tab[data-go="today"]'); await p2.waitForTimeout(200);
    if (EXPON) ok(xm.panels.length === 5 && xm.fcast && xm.beer && /in Thailand/.test(xm.sub) && /Last time ฿80/.test(mem) && tags.length === 1 && /#beach/.test(tags[0]) && xm.w <= 393,
      "Trip money experiments: limits, nights out, calendar, places, stats, pot forecast, country budgets, last price paid and #tags " + JSON.stringify({xm, mem, tags}));
    else ok(!xm.panels.length && !xm.fcast && !/in Thailand/.test(xm.sub) && !mem && !tags.length, "Trip money experiments off: nothing of theirs shows " + JSON.stringify({xm, mem, tags}));
    // Day by day (Dylan chose it, 17 Dec 2026): a bar per day of the trip coloured by category, the budget line, £ a day per stop; a bar opens that day
    const tl = await p2.evaluate(() => { const el = document.getElementById("tlP"), c = el && el.querySelectorAll(".tlc");
      return el ? {bars:c.length, head:el.querySelector("h2").textContent, segs:el.querySelectorAll(".tlc i").length, line:!!el.querySelector(".bline"), stops:el.querySelectorAll(".tlstops > div").length,
        today:!!el.querySelector(".tlc.td"), first:el.parentElement.querySelector(".panel") === el, w:document.documentElement.scrollWidth} : null; });
    await p2.click("#tlP .tlc.td"); await p2.waitForTimeout(300);
    const tlDay = await p2.evaluate(() => ({day:window.__tm.S.f.day, act:document.getElementById("v-activity").classList.contains("on")}));
    await p2.evaluate(() => { window.__tm.S.f.day = ""; }); await p2.click('.tab[data-go="today"]'); await p2.waitForTimeout(200);
    ok(tl && tl.bars === 3 && /^3 days/.test(tl.head) && tl.segs >= 2 && tl.line && tl.stops >= 1 && tl.today && tl.first && tl.w <= 393 && tlDay.day && tlDay.act,
      "Trip money shows the trip day by day: a bar a day by category, the budget line, a day a stop, and a bar opens that day " + JSON.stringify({tl, tlDay}));
    // importing your own spreadsheet (Dylan, 14 Dec 2026): Excel with a title row, a day's date only on its first row, Cost (THB), Type,
    // Paid with, Split and a TOTAL row; Excel with the spends on its second sheet; a CSV with Item/Category/Currency/Notes; the same file twice; a bank file unchanged
    const imp = async f => { await p2.setInputFiles("#file", path.join(__dirname, "fixtures", f)); await p2.waitForTimeout(1200); return (await p2.textContent("#impRes")).replace(/\s+/g, " "); };
    await p2.click('.tab[data-go="bank"]'); await p2.waitForTimeout(200);
    const sh1 = await imp("sheet-days.xlsx"), sh1b = await imp("sheet-days.xlsx"), sh2 = await imp("sheet-twosheets.xlsx"), sh3 = await imp("sheet-spends.csv"), bk = await imp("bank-paidout.csv");
    const sx = await p2.evaluate(() => { const all = [...window.__tm.S.tx.values()], g = n => all.find(t => t.name === n) || {};
      return {beers:[g("Beers").local, g("Beers").cur, g("Beers").split, g("Beers").cat, g("Beers").kind], songthaew:new Date(g("Songthaew").ts).getDate(), guest:[g("Guesthouse").method, g("Guesthouse").split],
        total:all.some(t => /^total$/i.test(t.name)), pho:[g("Pho").local, g("Pho").cur, new Date(g("Pho").ts).getHours()], padthai:all.some(t => t.name === "Pad thai" && t.note === "street stall" && t.cat === "food"), hostel:g("Hostel").cat,
        nero:[g("Cafe Nero").local, g("Cafe Nero").kind]}; });
    ok(/Spreadsheet: 6 new/.test(sh1) && /0 new\s*6 already here/.test(sh1b) && /Spreadsheet: 3 new/.test(sh2) && /Spreadsheet: 7 new/.test(sh3) && /Bank file: 2 new/.test(bk)
      && sx.beers.join() === "-300,THB,3,alcohol,spend" && sx.songthaew === 4 && sx.guest.join() === "card,2" && !sx.total && sx.pho.join() === "-50000,VND,19"
      && sx.padthai && sx.hostel === "accom" && sx.nero.join() === "-3.4,spend",
      "Trip money imports your own spreadsheet (Excel or CSV, any sheet, dates carried down, totals skipped) and bank files as before " + JSON.stringify({sh1, sh1b, sh2, sh3, bk, sx}));
    // a mate's "Travel Spending Tracker" (a row per day, a column per category, Activities (excluded) with Notes): the file, then a screenshot of it
    const tr1 = await imp("tracker-days.csv");
    const trx = await p2.evaluate(() => { const w = [...window.__tm.S.tx.values()].filter(t => /^w_/.test(t.id)); return {n:w.length, tot:+w.reduce((a, t) => a - t.local, 0).toFixed(2), act:w.filter(t => t.oneoff).map(t => t.name).join("|"), meta:!!document.querySelector("#impMeta")}; });
    await p2.setInputFiles("#file", path.join(__dirname, "fixtures", "tracker-screenshot.png")); await p2.waitForSelector("#ocrAdd, #impRes .err", {timeout:120000});
    const ocr = await p2.evaluate(() => ({rows:document.querySelectorAll(".ocrt tbody tr").length, bad:document.querySelectorAll(".ocrt tr.bad").length, w:document.documentElement.scrollWidth,
      first:[...document.querySelectorAll(".ocrt tbody tr:first-child input")].map(i => i.value).join(",")}));
    await p2.click("#ocrAdd"); await p2.waitForTimeout(500); const tr2 = (await p2.textContent("#impRes")).replace(/\s+/g, " ");
    const trx2 = await p2.evaluate(() => { const w = [...window.__tm.S.tx.values()].filter(t => /^w_/.test(t.id)); return {n:w.length, tot:+w.reduce((a, t) => a - t.local, 0).toFixed(2)}; });
    ok(/a row per day: 54 new/.test(tr1) && trx.n === 54 && trx.tot === 518.09 && trx.act === "Grand Canyon water park|Cooking class|Mountin excursion|Mountin excursion" && trx.meta
      && ocr.rows === 20 && !ocr.bad && ocr.first === "3.4,10.52,6.41,2.71," && ocr.w <= 393 && /Screenshot: 0 new/.test(tr2) && trx2.n === 54 && trx2.tot === 518.09,
      "Trip money reads a row-per-day tracker from its file and from a screenshot (checked before adding, nothing counted twice) " + JSON.stringify({tr1, trx, ocr, tr2, trx2}));
    ok(tm.left && tm.back && /This device only/.test(tm.sync) && tm.w <= 393 && n === 1 && !errs.length, "Trip money works inside the app, saved on the phone " + JSON.stringify({tm, n, errs}));
    await p2.close();
  }

  // Camera translator: switched off (it needed a paid Google service); Tools has no tile, an old link asks for nothing and explains the free phone apps
  await page.goto(BASE + "#tools"); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !document.querySelector('#pageview a[href="#tools/camera"]')), "no camera translator tile in Tools");
  await page.goto(BASE + "#tools/camera"); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !document.querySelector('#pageview input[type="file"]') && /Google Translate/.test(document.querySelector("#pageview").textContent)), "the old camera link shows the free phone apps and no camera input");
  await page.goto(BASE + "#tools/translate"); await page.waitForTimeout(600);
  ok(await page.evaluate(() => /Live Text|text icon/.test(document.querySelector("#pageview").textContent) && !document.querySelector('#pageview a[href="#tools/camera"]')), "the translator explains camera translation on the phone instead");
  // Translator: a checked phrase comes first (with no machine translation asked for), blanks are filled in, and every
  // phrase on Wikivoyage's Thai phrasebook can be browsed
  await page.route(/mymemory/, r => r.fulfill({status:200, contentType:"application/json", body:JSON.stringify({responseData:{translatedText:"MACHINE"}})}));
  const trType = async t => { await page.fill("#tr-text", ""); await page.type("#tr-text", t, {delay:5}); await page.waitForTimeout(1200); };
  await page.waitForFunction(() => document.querySelector('[data-pall="1"]'), null, {timeout:8000}).catch(() => {});
  await trType("where's the bathroom");
  ok(await page.evaluate(() => /ห้องน้ำอยู่ที่ไหน/.test(document.querySelector("#tr-book .pf-best").textContent) && !!document.querySelector("#tr-mt") && !/MACHINE/.test(document.querySelector("#tr-out").textContent)), "the translator answers from the phrasebook first");
  await page.click("#tr-mt"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => /MACHINE/.test(document.querySelector("#tr-out").textContent) && /for comparison/.test(document.querySelector("#tr-out").textContent)), "machine translation too, when asked");
  await trType("how much is a ticket to Chiang Mai");
  ok(await page.evaluate(() => /ค่าตั๋วไป Chiang Mai ราคาเท่าไร/.test(document.querySelector("#tr-book").textContent) && /Put together/.test(document.querySelector("#tr-book").textContent)), "a phrase with a blank is filled in with the place");
  await trType("my friend has lost his phone");
  ok(await page.evaluate(() => !document.querySelector("#tr-book .pf-best") && /MACHINE/.test(document.querySelector("#tr-out").textContent)), "anything else goes to machine translation");
  await page.click('[data-pall="1"]'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => document.querySelectorAll("#pb-sec [data-pt]").length > 10 && document.querySelectorAll("#pb-sec .phrase").length > 5 && /Wikivoyage/.test(document.querySelector("#pb-sec").textContent) && document.documentElement.scrollWidth <= 393), "every phrase on Wikivoyage's Thai phrasebook can be browsed");
  await page.click('[data-pall="0"]'); await page.fill("#tr-text", ""); await page.unroute(/mymemory/);

  // Design Lab: a colour preset recolours the chips and the map circles; text size and reset work
  await page.goto(BASE + "#map"); await page.waitForTimeout(2500);
  await page.click("#labBtn"); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !!document.querySelector("#lab .lab-body")), "Design Lab opens");
  await page.click('#lab [data-labpreset="cols"][data-name="Bold"]'); await page.waitForTimeout(900);
  ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--stay").trim().toUpperCase() === "#FF6B57"), "colour preset changes the Gaffs colour");
  ok(await page.evaluate(() => String(map.getPaintProperty("cl-circle-stay", "circle-color")).toUpperCase() === "#FF6B57"), "map circles follow the new colour");
  await page.click('#lab [data-labtab="text"]'); await page.waitForTimeout(300);
  await page.evaluate(() => { const r = document.querySelector('#lab [data-labnum="ts"]'); r.value = "1.2"; r.dispatchEvent(new Event("input", {bubbles:true})); });
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.documentElement.style.getPropertyValue("--ts") === "1.2"), "text size knob works");
  await page.click('#lab [data-labtab="save"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => /^SEALOOK:\{/.test(document.querySelector("#labCode").value)), "look code is shown for copying");
  await page.click("#lab [data-labreset]"); await page.waitForTimeout(900);
  ok(await page.evaluate(() => !document.documentElement.style.getPropertyValue("--stay") && !document.documentElement.style.getPropertyValue("--ts")), "reset goes back to standard");
  await page.click("#lab [data-labclose]"); await page.waitForTimeout(300);
  const w2 = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(w2 <= 393, `no sideways scroll after the Lab (width ${w2})`);

  // Split costs: a group of three, one taxi, the tally and a settle-up; the shared link adds the payments on another phone
  await page.goto(BASE + "#tools/split"); await page.waitForTimeout(800);
  for (const n of ["Dylan", "Sam", "Jo"]){ await page.fill("#sp-name", n); await page.click("#sp-addp"); await page.waitForTimeout(200); }
  ok(await page.evaluate(() => !document.querySelector("#sp-what") && !!document.querySelector("#sp-open")), "the payment form waits behind Add a payment, so the tally is near the top");
  await page.click("#sp-open"); await page.waitForTimeout(300);
  await page.fill("#sp-what", "Taxi"); await page.fill("#sp-amt", "300"); await page.selectOption("#sp-cur", "THB"); await page.selectOption("#sp-by", "Dylan");
  await page.click("#sp-add"); await page.waitForTimeout(500);
  const sp = await page.evaluate(() => ({rows:[...document.querySelectorAll(".sp-bal .sp-row")].map(r => r.textContent.replace(/\s+/g, " ").trim()), plan:document.querySelectorAll("[data-paid]").length, w:document.documentElement.scrollWidth}));
  ok(sp.rows.length === 3 && /Dylans*gets back ฿200/.test(sp.rows[0]) && /Sams*owes ฿100/.test(sp.rows[1]) && sp.plan === 2 && sp.w <= 393, "Split costs: a ฿300 taxi for three leaves Dylan owed ฿200 " + JSON.stringify(sp));
  const link = await page.evaluate(async () => `#tools/split?g=${await splitEncode()}`);
  {
    const c2 = await browser.newContext({viewport:{width:393, height:852}}); const p2 = await c2.newPage(); p2.on("pageerror", e => errors.push(e.message));
    await p2.goto(BASE + link); await p2.waitForTimeout(2000);
    ok(await p2.evaluate(() => S.split.items.length === 1 && S.split.people.length === 3 && location.hash === "#tools/split" && /Sam\s*owes/.test(document.querySelector("#pageview").innerText)), "opening the shared link on another phone adds the payment");
    await c2.close();
  }
  await page.evaluate(() => { S.split = {people:[], items:[], del:[]}; persist(); });

  // Friends: not set up, the page explains; with a (pretend) Firebase, two phones add each other and one appears on the other's map
  await page.goto(BASE + "#tools/friends"); await page.waitForTimeout(800);
  ok(await page.evaluate(() => /needs switching on once/.test(document.querySelector("#pageview").textContent)), "Friends explains how to switch it on when Firebase isn't set up");
  {
    // Chess (Dylan, 22 Dec 2026) without Firebase: a bot on this phone. A tap picks a piece up, its dots show, a tap puts it down; a drag works too
    await page.goto(BASE + "#tools/friends-play"); await page.waitForTimeout(800);
    await page.click("#gmChess"); await page.waitForTimeout(500);
    if (await page.$("#gmRules")) await page.click("#gmRulesOk");
    const hub = await page.evaluate(() => ({bots:document.querySelectorAll("[data-chb]").length, w:document.documentElement.scrollWidth}));
    await page.click('[data-chc="w"]'); await page.click('[data-chb="crab"]'); await page.waitForTimeout(700);
    if (await page.$("#gmRules")) await page.click("#gmRulesOk");
    await chTap(page, "e2"); await page.waitForTimeout(150);
    const dots = await page.evaluate(() => document.querySelectorAll("#chHl .to").length);
    await chTap(page, "e4"); await page.waitForFunction(() => chList(CH.G).length === 2, null, {timeout:10000}).catch(() => {}); await page.waitForTimeout(600);
    const from = await chPt(page, "g1"), to = await chPt(page, "f3");
    await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, {steps:3}); await page.mouse.move(...to, {steps:3}); await page.mouse.up();
    await page.waitForFunction(() => chList(CH.G).length === 4, null, {timeout:10000}).catch(() => {}); await page.waitForTimeout(500);
    const cg = await page.evaluate(() => ({mv:chList(CH.G), men:document.querySelectorAll("#chMen .ch-p:not(.gone)").length, b:document.querySelector("#chB").getBoundingClientRect(), dock:document.querySelector("#chDock").getBoundingClientRect().bottom, w:document.documentElement.scrollWidth, worker:!!chW}));
    ok(hub.bots === 6 && hub.w <= 393 && dots === 2 && cg.mv.length === 4 && cg.mv[0] === "e2e4" && cg.mv[2] === "g1f3" && cg.men >= 31 && cg.b.left >= 0 && cg.b.right <= 393.5 && cg.dock <= 852 && cg.w <= 393 && cg.worker, "Chess against a bot: six to pick from, a tap shows where a piece can go, a tap and a drag both move it, and the bot answers " + JSON.stringify(Object.assign({hub, dots}, cg)));
    await page.click("#chUndo"); await page.waitForTimeout(400); await page.click("#chHint"); await page.waitForSelector("#chTop .ar", {timeout:10000, state:"attached"}).catch(() => {});
    const un = await page.evaluate(() => ({n:chList(CH.G).length, hint:!!document.querySelector("#chTop .ar")}));
    await page.click("#chView"); await page.waitForTimeout(300); const flat = await page.evaluate(() => document.querySelector("#chB").classList.contains("flat")); await page.click("#chView");
    // checkmate: the result, then Look back marks the moves
    await page.evaluate(() => chSet(Object.assign({}, CH.G, {mv:"e2e4 e7e5 d1h5 b8c6 f1c4 g8f6"}))); await page.waitForTimeout(500);
    await chTap(page, "h5"); await chTap(page, "f7"); await page.waitForSelector(".ch-end", {timeout:8000}).catch(() => {});
    const won = await page.evaluate(() => (document.querySelector(".ch-end") || {}).innerText || "");
    await page.click("#chLook2"); await page.waitForSelector("#chRev", {timeout:20000}).catch(() => {});
    const rev = await page.evaluate(() => ({marks:CH.rev.list.map(r => r.mark), rec:(lsGet("ch-rec", {}).crab || {}).w}));
    ok(un.n === 2 && un.hint && flat && /You win!/.test(won) && rev.marks.length === 7 && rev.marks[5] === "blunder" && rev.marks[6] === "best" && rev.rec === 1, "Chess: take back, a hint, the flat board, checkmate, and Look back finds the blunder " + JSON.stringify({un, flat, won, rev}));
    await page.click("#sheetRoot .sheet-head .icon-btn:last-child"); await page.waitForTimeout(300); if (await page.$("#gmLeave")) await page.click("#gmLeave"); await page.waitForTimeout(300);
  }
  {
    const {makeFake, DB_URL, API_KEY} = require("./fakefirebase"), fb = makeFake();
    const phone = async (geo, saved) => {
      const c = await browser.newContext({viewport:{width:393, height:852}, geolocation:geo, permissions:["geolocation", "camera", "microphone"]});
      if (saved) await c.addInitScript(st => { if (!localStorage.getItem("sea-trip-app-v1")) localStorage.setItem("sea-trip-app-v1", JSON.stringify(st)); }, saved);
      await c.addInitScript(([k, u]) => { window.SEA_FIREBASE = {apiKey:k, databaseURL:u}; }, [API_KEY, DB_URL]);
      await c.route(/identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebasedatabase\.app/, async route => {
        const r = route.request(), res = await fb.fetch(r.url(), {method:r.method(), body:r.postData()});
        await route.fulfill({status:res.status, contentType:"application/json", body:await res.text(), headers:{"access-control-allow-origin":"*"}});
      });
      const pg = await c.newPage(); pg.on("pageerror", e => errors.push(e.message));
      return {c, pg};
    };
    // Dylan's phone has the pretend Bangkok test location switched on: sharing must still send his real GPS (Ubud)
    const A = await phone({latitude:-8.5069, longitude:115.2625}, {v:2, testLoc:"Bangkok", countryMode:"auto", country:"TH", saved:{}});
    const B = await phone({latitude:-8.52, longitude:115.27});
    const sheetName = async (P, n) => { await P.pg.fill("#fr-firstname", n); await P.pg.click("#fr-firstgo"); await P.pg.waitForTimeout(1500); await P.pg.click("#fr-open"); await P.pg.waitForTimeout(1200); };
    await B.pg.goto(BASE + "#tools/friends"); await B.pg.waitForTimeout(1500);
    const gate = await B.pg.evaluate(() => ({name:!!document.querySelector("#fr-firstname"), add:!!document.querySelector("#fr-open"), list:/Your friends/.test(document.querySelector("#pageview").textContent)}));
    ok(gate.name && !gate.add && !gate.list, "Friends asks for your name first, before codes or friends " + JSON.stringify(gate));
    await B.pg.fill("#fr-firstname", "Sam"); await B.pg.click("#fr-firstgo"); await B.pg.waitForTimeout(1500);
    const top = await B.pg.evaluate(() => { const b = document.querySelector("#fr-open"), c = document.querySelector(".hero .crumb:not(#fr-open)"); return {h1:document.querySelector("#pageview h1").textContent, sub:document.querySelector("#pageview .sub").textContent, add:b ? b.textContent.trim() : "", same:b && c ? b.offsetHeight === c.offsetHeight : false, green:b ? getComputedStyle(b).backgroundColor : "", youOnPage:!!document.querySelector("#pageview #fr-name")}; });
    ok(top.h1 === "Friends" && /See your mates on the map and choose who sees you/.test(top.sub) && /Add friend/.test(top.add) && top.same && !top.youOnPage, "Friends page: title, a green Add friend button the size of Tools, and You / adding kept off the main page " + JSON.stringify(top));
    await B.pg.click("#fr-open"); await B.pg.waitForTimeout(1200);
    ok(await B.pg.evaluate(() => S.friends.name === "Sam" && /^[A-Z2-9]{6}$/.test(document.querySelector("#sheetRoot #fr-code").textContent)), "after the name, the friend code is there (and the name is never asked again)");
    const codeB = await B.pg.evaluate(() => document.querySelector("#sheetRoot #fr-code").textContent);
    await A.pg.goto(BASE + "#map"); await A.pg.waitForTimeout(2500);
    await A.pg.goto(BASE + "#tools/friends"); await A.pg.waitForTimeout(1500);
    await sheetName(A, "Dylan");
    await A.pg.fill("#sheetRoot #fr-add", codeB); await A.pg.click("#sheetRoot #fr-addb"); await A.pg.waitForTimeout(2200);
    await A.pg.click("#sheetRoot .sheet-head [data-close]"); await A.pg.waitForTimeout(300);
    ok(await A.pg.evaluate(() => !!document.querySelector('#pageview [data-fron][aria-pressed="false"]')), "the Friends page itself has the Share my location switch (off to start)");
    await A.pg.click("#pageview [data-fron]"); await A.pg.waitForTimeout(3000);
    const a = await A.pg.evaluate(() => ({list:Object.values(S.friends.list).map(x => [x.n, x.share]), on:S.friends.on, test:locStatus, st:frSendStatus(), w:document.documentElement.scrollWidth}));
    const sentLoc = fb.root.loc && Object.values(fb.root.loc)[0];
    ok(JSON.stringify(a.list) === '[["Sam",true]]' && a.on && a.st.ok && a.w <= 393, "Friends: Dylan adds Sam by code, shares, and the page says it's working " + JSON.stringify(a));
    const testSpot = await A.pg.evaluate(() => userLoc);
    ok(a.test === "test" && sentLoc && Math.abs(sentLoc.lat - testSpot.lat) < 0.001 && Math.abs(sentLoc.lng - testSpot.lng) < 0.001 && /pretend test location/.test(a.st.t), "while testing, friends see the pretend location (Settings › Testing) " + JSON.stringify(sentLoc));
    await B.pg.click("#sheetRoot .sheet-head [data-close]"); await B.pg.reload(); await B.pg.waitForTimeout(2500);
    ok(await B.pg.evaluate(() => /Dylan/.test(document.querySelector("#fr-alerts").textContent) && /added you/.test(document.querySelector("#fr-alerts").textContent)), "Sam sees that Dylan added him, at the top of Friends");
    await B.pg.click("#fr-alerts [data-frback]"); await B.pg.waitForTimeout(2500);
    await B.pg.evaluate(() => frPoll()); await B.pg.waitForTimeout(1500);
    const uidA = await A.pg.evaluate(() => frMyId()), uidB = await B.pg.evaluate(() => frMyId());
    const fb1 = await B.pg.evaluate(uid => ({row:(document.querySelector(`[data-frloc="${uid}"]`) || {}).textContent || "", col:getComputedStyle(document.querySelector(`[data-frav="${uid}"] .fr-av`)).getPropertyValue("--c").trim(), tiles:[...document.querySelectorAll(".fr-tiles .tool b")].map(b => b.textContent)}), uidA);
    ok(/Seen just now/.test(fb1.row) && /^#/.test(fb1.col) && fb1.tiles.join() === "Map,Group chats,Split costs,Play", "Sam's Friends page: Dylan in the list in his own colour, and Map / Group chats / Split costs / Play as separate screens " + JSON.stringify(fb1));
    await B.pg.click(`[data-frgo="${uidA}"]`); await B.pg.waitForTimeout(1500);
    // the glide takes longer on a busy machine: wait for the map to stop moving (up to 10 s) before checking what it shows
    await B.pg.waitForFunction(() => typeof map !== "undefined" && map && !map.isMoving(), null, {timeout:10000}).catch(() => {}); await B.pg.waitForTimeout(500);
    const mp = await B.pg.evaluate(uid => { const b = map.getBounds(), d = frLocs[uid], me = frMeHere(); const chips = [...document.querySelectorAll("#mapEss .chip")].map(c => c.textContent.trim());
      return {view:ui.view, both:b.contains([d.lng, d.lat]) && b.contains([me.lng, me.lat]), pin:[...document.querySelectorAll("#map .fr-pin")].some(p => /Dylan/.test(p.getAttribute("aria-label")) && p.offsetWidth <= 32), first:chips[0], pressed:document.querySelector("#mapEss [data-essfr]").getAttribute("aria-pressed")}; }, uidA);
    ok(mp.view === "map" && mp.both && mp.pin && mp.first === "Friends" && mp.pressed === "true", "tapping Dylan opens the normal map with Friends (first Essential) on, gliding to show both of them " + JSON.stringify(mp));
    await B.pg.click("#mapEss [data-essfr]"); await B.pg.waitForTimeout(500);
    ok(await B.pg.evaluate(() => !document.querySelector("#map .fr-pin")), "switching the Friends essential off hides them");
    await B.pg.click("#mapEss [data-essfr]"); await B.pg.waitForTimeout(800);
    await B.pg.reload(); await B.pg.waitForTimeout(3000);
    const fresh = await B.pg.evaluate(() => ({on:ui.mapFriends, chip:(document.querySelector("#mapEss [data-essfr]") || {getAttribute:() => null}).getAttribute("aria-pressed"), pins:document.querySelectorAll("#map .fr-pin").length}));
    ok(fresh.on === false && fresh.chip === "false" && fresh.pins === 0, "opening the map again: friends are hidden until the Friends chip is switched on " + JSON.stringify(fresh));
    // renaming: Dylan's friend "Sam" becomes "PC", only on Dylan's phone
    await A.pg.click(`#pageview [data-fredit="${uidB}"]`); await A.pg.waitForTimeout(500);
    await A.pg.setInputFiles("#sheetRoot #fre-pic", path.join(__dirname, "..", "img", "surf", "kata.jpg")); await A.pg.waitForTimeout(1200);
    // the cropper: zoom in a little, then use it
    ok(await A.pg.evaluate(() => !!document.querySelector("#cropRoot .crop-box img")), "choosing a photo opens the cropper");
    await A.pg.evaluate(() => { const z = document.querySelector("#crop-z"); z.value = "2"; z.dispatchEvent(new Event("input")); });
    await A.pg.click('#cropRoot [data-crop="1"]'); await A.pg.waitForTimeout(600);
    await A.pg.fill("#sheetRoot #fre-name", "PC"); await A.pg.click("#sheetRoot #fre-save"); await A.pg.waitForTimeout(1200);
    ok(await A.pg.evaluate(uid => S.friends.list[uid].n === "PC" && /^data:image\/jpeg/.test(S.friends.list[uid].pic) && /PC/.test(document.querySelector("#pageview").textContent) && !!document.querySelector(`[data-frav="${uid}"] img`), uidB), "the pencil: Dylan renames Sam to PC and gives him a photo, on his phone only");
    // developer mode: type ELITE POTATO in the map search (only Dylan's phone), and only a developer phone can set faces
    await A.pg.goto(BASE + "#map"); await A.pg.waitForTimeout(1500);
    await A.pg.fill("#m-q", "ELITE POTATO"); await A.pg.waitForTimeout(500);
    ok(await A.pg.evaluate(() => S.dev === true && document.querySelector("#m-q").value === ""), "typing ELITE POTATO in the map search switches developer mode on");
    await A.pg.goto(BASE + "#tools/developer"); await A.pg.waitForTimeout(1500);
    await A.pg.click("#fr-dev #fr-claim"); await A.pg.waitForTimeout(2500);
    await A.pg.setInputFiles(`#fr-dev [data-frphoto="${uidB}"]`, path.join(__dirname, "..", "img", "surf", "kata.jpg")); await A.pg.waitForTimeout(1200);
    await A.pg.click('#cropRoot [data-crop="1"]'); await A.pg.waitForTimeout(2000);
    ok(typeof (fb.root.photos || {})[uidB] === "string" && fb.root.photos[uidB].startsWith("data:image/jpeg") && fb.root.photos[uidB].length < 40000, "the developer phone sets Sam's photo (a small square JPEG)");
    await A.pg.setInputFiles("#fr-dev #stk-add", path.join(__dirname, "..", "img", "surf", "kata.jpg")); await A.pg.waitForTimeout(3000);
    const stk = await A.pg.evaluate(() => Object.values(frStickers).map(x => x.n));
    ok(stk.includes("kata") && Object.keys(fb.root.stickerIndex || {}).length === 1, "the developer adds a message sticker, named after its file " + JSON.stringify(stk));
    await A.pg.goto(BASE + "#map"); await A.pg.waitForTimeout(1500);                // Dylan is on the map, not on Friends
    await B.pg.goto(BASE + "#tools/friends"); await B.pg.waitForTimeout(1500);
    await B.pg.click(`[data-frmsg="${uidA}"]`); await B.pg.waitForTimeout(2500);
    const pick = await B.pg.evaluate(() => [...document.querySelectorAll("#stk-pick [data-stksend] span")].map(x => x.textContent));
    ok(pick.includes("Send kata"), "Send a message under a friend shows the stickers, each saying Send and its name " + JSON.stringify(pick));
    await B.pg.click("#stk-pick [data-stksend]"); await B.pg.waitForTimeout(1500);
    await A.pg.evaluate(() => frPoll()); await A.pg.waitForTimeout(1500);
    const got = await A.pg.evaluate(() => { const m = document.querySelector("#msgRoot .msg-pop"); return m ? {t:m.innerText.replace(/\s+/g, " "), img:!!m.querySelector(".msg-stk"), face:!!m.querySelector(".msg-av .fr-av"), view:ui.view, w:Math.round(m.getBoundingClientRect().right)} : null; });
    ok(got && /PC sent you a message/.test(got.t) && !got.img && got.face && got.view === "map" && got.w <= 393, "a message pops up on whatever screen Dylan is on (here the map), without giving away what it is " + JSON.stringify(got));
    await A.pg.click('#msgRoot [data-msg="open"]'); await A.pg.waitForTimeout(1500);
    const opened = await A.pg.evaluate(() => { const m = document.querySelector("#msgRoot .msg-pop"); return m ? {name:(m.querySelector(".msg-name") || {}).textContent, img:!!(m.querySelector("img.msg-stk") || {}).src} : null; });
    ok(opened && opened.name === "kata" && opened.img && !Object.keys((fb.root.msgs || {})[uidA] || {}).length, "Open shows the sticker and its name, and the message is deleted " + JSON.stringify(opened));
    await A.pg.click('#msgRoot [data-msg="done"]'); await A.pg.waitForTimeout(600);
    ok(!(await A.pg.$("#msgRoot")), "Close puts the popup away");
    // group chats: Dylan starts one with Sam, sends text, an emoji and a sticker; Sam gets a banner, reads it and sends a place card back
    await A.pg.goto(BASE + "#tools/friends"); await A.pg.waitForTimeout(1200);
    ok(await A.pg.evaluate(() => !!document.querySelector('#pageview a[href="#tools/friends-chats"]')), "Friends has a Group chats tile");
    await A.pg.goto(BASE + "#tools/friends-chats"); await A.pg.waitForTimeout(1500);
    await A.pg.click("#chat-new"); await A.pg.fill("#chat-gname", "Chiang Mai crew"); await A.pg.click("#chat-gmake"); await A.pg.waitForTimeout(2500);
    ok(await A.pg.evaluate(() => /^friends-chat\?g=/.test(ui.sub) && !!document.querySelector("#chat-in")), "a new group chat opens straight away");
    await A.pg.fill("#chat-in", "Sticky waterfall tomorrow?"); await A.pg.click("#chat-go"); await A.pg.waitForTimeout(1500);
    await A.pg.click("#chat-emo"); await A.pg.click('#chat-tray [data-emo="🔥"]'); await A.pg.click("#chat-go"); await A.pg.waitForTimeout(1500);
    await A.pg.click("#chat-stk"); await A.pg.waitForTimeout(300); await A.pg.click("#chat-tray [data-stk]"); await A.pg.waitForTimeout(1800);
    const ca = await A.pg.evaluate(() => ({n:document.querySelectorAll("#chat-list .chat-msg.me").length, big:!!document.querySelector("#chat-list .chat-txt.big"), stk:!!document.querySelector("#chat-list img.chat-stk"), w:document.documentElement.scrollWidth, bar:Math.round(document.querySelector("#chat-bar").getBoundingClientRect().bottom), tabs:Math.round(document.querySelector("nav.tabs").getBoundingClientRect().top)}));
    if (process.env.SHOTS) await A.pg.screenshot({path:"/tmp/chatA.png"});
    ok(ca.n === 3 && ca.big && ca.stk && ca.w <= 393 && ca.bar <= ca.tabs + 1 && ca.bar >= ca.tabs - 30, "Dylan's text, emoji (shown big) and sticker are in the chat, and the message box sits above the tab bar " + JSON.stringify(ca));
    await B.pg.goto(BASE + "#map"); await B.pg.waitForTimeout(800);
    await B.pg.evaluate(() => liveListGroups().then(() => frPoll())); await B.pg.waitForTimeout(2500);
    const note = await B.pg.evaluate(() => { const n = document.querySelector("#chatNote .chat-note"); return n ? n.innerText.replace(/\s+/g, " ") : ""; });
    ok(/Chiang Mai crew/.test(note), "Sam gets a banner on whatever screen he's on: " + JSON.stringify(note));
    await B.pg.click("#chatNote [data-chatgo]"); await B.pg.waitForTimeout(2500);
    const cb = await B.pg.evaluate(() => ({txt:[...document.querySelectorAll("#chat-list .chat-txt")].map(x => x.textContent), stk:!!document.querySelector("#chat-list img.chat-stk"), who:(document.querySelector("#chat-list .chat-who") || {}).textContent}));
    ok(cb.txt.includes("Sticky waterfall tomorrow?") && cb.txt.includes("🔥") && cb.stk && cb.who, "Open takes Sam to the chat, with all three " + JSON.stringify(cb));
    await B.pg.evaluate(() => openDetail(SURF[0].id)); await B.pg.waitForTimeout(800);
    await B.pg.click("#sheetRoot #dtChat"); await B.pg.waitForTimeout(1500);
    await B.pg.click("#sheetRoot [data-chsend]"); await B.pg.waitForTimeout(2500);
    const surfName = await B.pg.evaluate(() => SURF[0].n);
    await A.pg.waitForTimeout(2500);
    ok(await A.pg.evaluate(n => [...document.querySelectorAll("#chat-list .chat-place b")].some(b => b.textContent === n), surfName), "a place Sam sends from its details turns up on Dylan's open chat as a card");
    if (process.env.SHOTS){ await A.pg.screenshot({path:"/tmp/chatA2.png"}); await B.pg.screenshot({path:"/tmp/chatB.png"}); }
    await A.pg.click("#chat-list .chat-place"); await A.pg.waitForTimeout(1000);
    ok(await A.pg.evaluate(n => (document.querySelector("#sheetRoot #sheet-title") || {}).textContent === n, surfName), "tapping the card opens the place");
    await A.pg.evaluate(() => closeDetail());
    await A.pg.goto(BASE + "#tools/developer"); await A.pg.waitForTimeout(2500);
    await A.pg.fill("#fr-dev [data-stkname]", "Cooked"); await A.pg.press("#fr-dev [data-stkname]", "Enter"); await A.pg.waitForTimeout(2000);
    ok(Object.values(fb.root.stickerIndex || {}).includes("Cooked"), "a developer renames a sticker by typing over its name in Tools › Developer");
    await A.pg.goto(BASE + "#tools/friends"); await A.pg.waitForTimeout(1200);
    await A.pg.click("#fr-open"); await A.pg.waitForTimeout(800);
    await B.pg.evaluate(() => { S.dev = true; }); await B.pg.goto(BASE + "#tools/friends"); await B.pg.waitForTimeout(1200);
    const bClaim = await B.pg.evaluate(async () => { try { await frClaimAdmin(); return "claimed"; } catch(e){ return e.message; } });
    await B.pg.evaluate(() => frLoadPhotos(true).then(paintFriendsLive)); await B.pg.waitForTimeout(800);
    ok(bClaim === "permission" && await B.pg.evaluate(uid => !!document.querySelector(`[data-frav="${uid}"] img`) || !!frPhotos[uid], uidB), "no other phone can become the developer, and everyone sees the photo " + bClaim);
    // live split inside Friends: Dylan starts a group and adds a taxi; Sam's Friends page shows it straight away, with history
    await A.pg.click("#sheetRoot .sheet-head [data-close]"); await A.pg.waitForTimeout(300);
    // Dylan (the developer) switches Sam on as a developer: Sam's phone gets Tools › Developer by itself, no ELITE POTATO
    await B.pg.evaluate(() => { S.dev = false; S.devGranted = false; persist(); });
    await A.pg.goto(BASE + "#tools/developer"); await A.pg.waitForTimeout(3000);
    await A.pg.click(`#fr-dev [data-mkdev="${uidB}"]`); await A.pg.waitForTimeout(400);
    await A.pg.click('#confirmRoot [data-cfm="1"]'); await A.pg.waitForTimeout(1500);
    await B.pg.goto(BASE + "#tools"); await B.pg.evaluate(() => frPoll()); await B.pg.waitForTimeout(1500);
    const bDev = await B.pg.evaluate(() => ({dev:S.dev, tile:!!document.querySelector('#pageview a[href="#tools/developer"]'), toast:(document.querySelector("#toastRoot") || {}).textContent || ""}));
    ok(fb.root.admins[uidB] === true && bDev.dev === true && bDev.tile && /developer now/.test(bDev.toast), "making Sam a developer works: his phone shows Tools › Developer by itself " + JSON.stringify(bDev));
    await B.pg.goto(BASE + "#tools/developer"); await B.pg.waitForTimeout(3000);
    ok(await B.pg.evaluate(() => !!document.querySelector("#fr-dev [data-mkdev], #fr-dev [data-stkname], #fr-dev .fr-stickers")), "and Sam's Developer page has the developer tools, not “Make this phone the developer”");
    await A.pg.click(`#fr-dev [data-mkdev="${uidB}"]`); await A.pg.waitForTimeout(1500);
    await B.pg.goto(BASE + "#tools"); await B.pg.evaluate(() => frPoll()); await B.pg.waitForTimeout(1500);
    ok(await B.pg.evaluate(() => S.dev === false && !document.querySelector('#pageview a[href="#tools/developer"]')), "switching him off again takes the Developer tool away");
    await A.pg.goto(BASE + "#tools/friends-split"); await A.pg.waitForTimeout(1500);
    await B.pg.goto(BASE + "#tools/friends-split"); await B.pg.waitForTimeout(1500);
    await A.pg.click("#fr-split #sp-newg"); await A.pg.waitForTimeout(500);
    await A.pg.fill("#fr-split #sp-gname", "Bali crew"); await A.pg.click("#fr-split #sp-gcreate"); await A.pg.waitForTimeout(2500);
    await A.pg.click("#fr-split #sp-open"); await A.pg.waitForTimeout(400);
    const meChip = await A.pg.evaluate(() => { const b = document.querySelector("#fr-split .chip.locked"); return b ? {text:b.textContent.trim(), pressed:b.getAttribute("aria-pressed"), disabled:b.disabled} : null; });
    ok(meChip && meChip.text === "You" && meChip.pressed === "true" && meChip.disabled, "Split between: You is always ticked and can't be taken off " + JSON.stringify(meChip));
    await A.pg.click(`#fr-split [data-to="${uidB}"]`); await A.pg.waitForTimeout(200);
    await A.pg.fill("#fr-split #sp-what", "Nothing"); await A.pg.fill("#fr-split #sp-amt", "5"); await A.pg.click("#fr-split #sp-add"); await A.pg.waitForTimeout(600);
    ok(await A.pg.evaluate(() => !/Nothing/.test(document.querySelector("#fr-split").textContent) && /at least one person/.test(document.querySelector("#toastRoot").textContent)), "a split with only yourself is refused");
    await A.pg.click(`#fr-split [data-to="${uidB}"]`); await A.pg.waitForTimeout(200);
    await A.pg.fill("#fr-split #sp-what", "Taxi"); await A.pg.fill("#fr-split #sp-amt", "300"); await A.pg.selectOption("#fr-split #sp-cur", "THB");
    await A.pg.click("#fr-split #sp-add");
    await A.pg.waitForTimeout(2000);
    const la = await A.pg.evaluate(() => ({rows:[...document.querySelectorAll("#fr-split .sp-bal .sp-row")].map(r => r.innerText.replace(/\s+/g, " ")), cls:(document.querySelector("#fr-split .sp-v") || {}).className, sum:document.querySelector("#fr-split .sp-sum").innerText, w:document.documentElement.scrollWidth}));
    ok(la.rows.length === 1 && /PC owes you ฿150 £3\.3\d/.test(la.rows[0]) && /good/.test(la.cls) && /You’re owed ฿150/.test(la.sum) && la.w <= 393, "Dylan's tally: just PC, who owes him ฿150 (in green) " + JSON.stringify(la));
    await B.pg.evaluate(() => frPoll()); await B.pg.waitForTimeout(2500);         // what the page does every 20 seconds
    const lb = await B.pg.evaluate(() => ({rows:[...document.querySelectorAll("#fr-split .sp-bal .sp-row")].map(r => r.innerText.replace(/\s+/g, " ")), cls:(document.querySelector("#fr-split .sp-v") || {}).className}));
    ok(lb.rows.length === 1 && /Dylan you owe Rp [\d,]+ £3\.3\d/.test(lb.rows[0]) && /bad/.test(lb.cls), "Sam's tally: he owes Dylan, in red " + JSON.stringify(lb));
    await B.pg.click('#fr-split [data-sptab="history"]'); await B.pg.waitForTimeout(600);
    const hist = await B.pg.evaluate(() => [...document.querySelectorAll("#fr-split .sp-hist")].map(r => ({who:r.querySelector(".who b").textContent, face:!!r.querySelector(".who .fr-av"), amt:r.querySelector(".amt b").textContent, detail:r.innerText.replace(/\s+/g, " ")})));
    ok(hist.length === 1 && hist[0].who === "Dylan" && hist[0].face && hist[0].amt === "฿300" && /Total ฿300 · ฿150 each for everyone/.test(hist[0].detail), "History: who paid (face and name) on the left, the amount on the right, and how it was split " + JSON.stringify(hist));
    ok(/\d{2}:\d{2}/.test(hist[0].detail), "History shows the time as well as the date " + hist[0].detail);
    await A.pg.click("#fr-split #sp-open"); await A.pg.waitForTimeout(400);
    await A.pg.click('#fr-split [data-spmode="custom"]'); await A.pg.waitForTimeout(400);
    const modeW = await A.pg.evaluate(() => { const s = document.querySelector("#fr-split .sp-mode"), box = document.querySelector("#fr-split .sp-add"); return Math.round(100 * s.offsetWidth / box.offsetWidth); });
    ok(modeW >= 80 && modeW <= 90, "Equal split / Custom split sit side by side across about 85% of the width " + modeW + "%");
    await A.pg.fill("#fr-split #sp-what", "Beers"); await A.pg.fill("#fr-split #sp-amt", "200");
    await A.pg.fill(`#fr-split [data-cust="${uidA}"]`, "50"); await A.pg.fill(`#fr-split [data-cust="${uidB}"]`, "100"); await A.pg.waitForTimeout(200);
    ok(await A.pg.evaluate(() => /50 still to share out/.test(document.querySelector("#sp-left").textContent)), "custom split says what's still to share out");
    await A.pg.click("#fr-split #sp-add"); await A.pg.waitForTimeout(800);
    ok(await A.pg.evaluate(() => /add up to 150/.test(document.querySelector("#toastRoot").textContent)), "a custom split that doesn't add up is refused");
    await A.pg.fill(`#fr-split [data-cust="${uidB}"]`, "150"); await A.pg.click("#fr-split #sp-add"); await A.pg.waitForTimeout(3500);
    ok(await A.pg.evaluate(() => /PC owes you ฿300/.test(document.querySelector("#fr-split .sp-bal").innerText.replace(/\s+/g, " "))), "a ฿200 custom split (you ฿50, PC ฿150) on top of the taxi: PC owes you ฿300");
    ok(await B.pg.evaluate(() => /Beers/.test(document.querySelector("#fr-split").textContent)), "a payment Dylan adds appears on Sam's open page by itself");
    await A.pg.click('#fr-split [data-sptab="tally"]').catch(() => {}); await A.pg.waitForTimeout(400);
    await A.pg.click(`#fr-split [data-pair="${uidB}"]`); await A.pg.waitForTimeout(400);
    await A.pg.click('#confirmRoot [data-cfm="1"]'); await A.pg.waitForTimeout(1500);
    ok(await A.pg.evaluate(() => /all square/.test(document.querySelector("#fr-split .sp-bal").textContent)), "They paid me settles it");
    // only the owner's phone (Dylan's, claimed once in Tools › Developer) sees Delete on a split group
    await A.pg.goto(BASE + "#tools/developer"); await A.pg.waitForTimeout(2500);
    const ownBtn = !!(await A.pg.$("#fr-dev #fr-owner"));
    if (ownBtn){ await A.pg.click("#fr-dev #fr-owner"); await A.pg.waitForTimeout(300); await A.pg.click('#confirmRoot [data-cfm="1"]'); await A.pg.waitForTimeout(1500); }
    await A.pg.goto(BASE + "#tools/friends-split"); await A.pg.waitForTimeout(2500);
    await B.pg.goto(BASE + "#tools/friends-split"); await B.pg.waitForTimeout(2500);
    const del = {owner:fb.root.owner === uidA, a:!!(await A.pg.$("#sp-gdel")), b:!!(await B.pg.$("#sp-gdel"))};
    ok(ownBtn && del.owner && del.a && !del.b, "split groups: Dylan claims owner once; only his phone shows Delete " + JSON.stringify(del));
    // Games (Friends › Play): Dylan starts Four in a row with Sam; Sam gets the invite on whatever screen he's on; both phones agree
    await A.pg.goto(BASE + "#tools/friends-play"); await A.pg.waitForTimeout(1500);
    const pl = await A.pg.evaluate(() => ({games:[...document.querySelectorAll(".gm-tile b")].map(b => b.textContent), tally:!!document.querySelector("#gm-tally"), w:document.documentElement.scrollWidth}));
    ok(pl.games.join() === "Poker,Chess,Four in a row,Sink the fleet,Liar’s dice,Guess the price,Where in SEA,Poker against bots" && pl.tally && pl.w <= 393, "Friends › Play: seven games, poker against bots and the Trip tally " + JSON.stringify(pl));
    // start a game with Sam from Dylan's phone; Sam says yes to the popup; both get past the rules card
    const startWith = async (id, title) => {
      fb.tick(1000);                                                         // a new invite is newer than the last
      await A.pg.click(`#pageview [data-game="${id}"]`); await A.pg.waitForTimeout(600);
      const rules = await A.pg.$("#gmRules"); if (rules) await A.pg.click("#gmRulesOk");
      // poker is played in rooms (Dylan, 20 Dec 2026): Create a room, and every friend gets the popup
      if (id === "poker"){ await A.pg.click("#pkRoomNew"); await A.pg.waitForTimeout(1000); }
      else { await A.pg.click(`[data-gmpick="${uidB}"]`); await A.pg.click("#gmGo"); await A.pg.waitForTimeout(1000); }
      await B.pg.waitForSelector('#confirmRoot [data-cfm="1"]', {timeout:10000}).catch(() => {});
      const ask = await B.pg.evaluate(() => (document.querySelector("#cfm-t") || {}).textContent || "");
      await B.pg.click('#confirmRoot [data-cfm="1"]').catch(() => {}); await B.pg.waitForTimeout(1200);
      const r2 = await B.pg.$("#gmRules"); if (r2) await B.pg.click("#gmRulesOk");
      await A.pg.waitForTimeout(3000);
      return ask;
    };
    // leaving a game: the X asks first (Dylan, 24 Nov 2026), then Leave
    const leave = async P => { await P.pg.click("#sheetRoot .sheet-head .icon-btn:not(.gm-help):not(.gm-mmb)"); await P.pg.waitForTimeout(250); const l = await P.pg.$("#gmLeave"); if (l) await l.click(); await P.pg.waitForTimeout(250); };
    await B.pg.goto(BASE + "#gaffs"); await B.pg.waitForTimeout(1200);
    await A.pg.click('#pageview [data-game="c4"]'); await A.pg.waitForTimeout(600);
    ok(await A.pg.evaluate(() => !!document.querySelector("#gmRules") && /Four in a row/.test(document.querySelector("#gmRules").textContent)), "the first time you open a game, its rules come up");
    await A.pg.click("#gmRulesOk"); await A.pg.click("#sheetRoot .sheet-head [data-close]"); await A.pg.waitForTimeout(300);
    const ask = await startWith("c4");
    ok(/Dylan wants to play Four in a row/.test(ask), "Sam, on the Gaffs page, gets “Dylan wants to play Four in a row” " + ask);
    const myTurn = P => P.pg.evaluate(() => !!document.querySelector("#gmBox .c4.go"));
    const [X, Y] = (await myTurn(A)) ? [A, B] : [B, A];
    ok((await myTurn(X)) && !(await myTurn(Y)), "the game starts by itself once Sam opens it, and it's one player's turn");
    const drop = async (P, col, next) => { await P.pg.click(`#gmBox .c4.go [data-col="${col}"]`); await next.pg.waitForSelector(next === P ? "#gmBox .gm-end" : "#gmBox .c4.go", {timeout:10000}).catch(() => {}); };
    for (let k = 0; k < 3; k++){ await drop(X, 0, Y); await drop(Y, 1, X); }
    await X.pg.click('#gmBox .c4.go [data-col="0"]'); await Y.pg.waitForSelector("#gmBox .gm-end", {timeout:10000}).catch(() => {}); await X.pg.waitForTimeout(1500);
    const endX = await X.pg.evaluate(() => (document.querySelector("#gmBox .gm-end b") || {}).textContent || "");
    const endY = await Y.pg.evaluate(() => (document.querySelector("#gmBox .gm-end b") || {}).textContent || "");
    const fit = await A.pg.evaluate(() => { const b = document.querySelector("#gmBox .c4").getBoundingClientRect(); return {right:Math.round(b.right), w:document.documentElement.scrollWidth}; });
    ok(/You win/.test(endX) && /(Dylan|PC) wins/.test(endY) && fit.right <= 393 && fit.w <= 393, "four in a column wins, on both phones, and the board fits the screen " + JSON.stringify({endX, endY, fit}));
    const uidX = X === A ? uidA : uidB, uidY = X === A ? uidB : uidA;
    const t1 = JSON.stringify([fb.root.tally && fb.root.tally[uidX], fb.root.tally && fb.root.tally[uidY]]);
    ok(t1 === JSON.stringify([{c4:{w:1, p:1}}, {c4:{w:0, p:1}}]), "the Trip tally: a win for the winner, a game played for both " + t1);
    await Y.pg.click("#gmAgain"); await Y.pg.waitForTimeout(3500);
    const again = await X.pg.evaluate(() => ({end:!!document.querySelector("#gmBox .gm-end"), counters:document.querySelectorAll("#gmBox .c4-c.a, #gmBox .c4-c.b").length}));
    ok(!again.end && again.counters === 0 && JSON.stringify([fb.root.tally[uidX], fb.root.tally[uidY]]) === t1, "Play again: a fresh board on both phones, and the last game isn't counted twice " + JSON.stringify(again));
    // a game holds the screen: the X only asks, tapping outside does nothing; Leave closes it
    await A.pg.click("#sheetRoot .sheet-head .icon-btn:not(.gm-help):not(.gm-mmb)"); await A.pg.waitForTimeout(300);
    await A.pg.mouse.click(196, 20); await A.pg.waitForTimeout(200);
    const lv = await A.pg.evaluate(() => ({ask:!!document.querySelector(".gm-leave"), open:!!document.querySelector("#gmBox"), full:document.querySelector("#sheetRoot .sheet").classList.contains("gm-sheet")}));
    ok(lv.ask && lv.open && lv.full, "a game fills the screen and leaving takes two taps (the X asks first) " + JSON.stringify(lv));
    await A.pg.click("#gmLeave"); await A.pg.waitForTimeout(300); await leave(B); await A.pg.waitForTimeout(500);
    // Liar's dice: a guess, then Liar!, and both phones show the same reveal and dice left
    await startWith("dice");
    const turnP = async () => (await A.pg.$("#ldBid")) ? A : (await B.pg.$("#ldBid")) ? B : null;
    const bidder = await turnP();
    ok(!!bidder && await A.pg.evaluate(() => document.querySelectorAll("#gmBox .ld-mine span").length === 5), "everyone rolls five dice and sees only their own; one player's turn to guess");
    if (bidder){
      const other = bidder === A ? B : A;
      await bidder.pg.click("#ldBid"); await other.pg.waitForSelector("#ldLiar", {timeout:10000}).catch(() => {});
      await other.pg.click("#ldLiar"); await bidder.pg.waitForTimeout(3000);
      const rd = P => P.pg.evaluate(() => ({reveal:((document.querySelector("#gmBox .gm-reveal") || {}).textContent || "").replace(/\s+/g, " ").replace(/^(\S+) called Liar/, "X called Liar"), dice:[...document.querySelectorAll("#gmBox .gm-pl small")].map(s => [...s.textContent].length).reduce((a, b) => a + b, 0)}));
      const ra = await rd(A), rb = await rd(B);
      ok(/called Liar/.test(ra.reveal) && /loses? a die/.test(ra.reveal) && /called Liar/.test(rb.reveal) && Object.values(fb.root.parties).some(p => p.g === "dice" && p.s && Object.values(p.s.n).reduce((a, b) => a + b, 0) === 9), "Liar! reveals everyone's dice on both phones and the loser drops to four " + JSON.stringify({ra, rb}));
    }
    await leave(A); await leave(B); await A.pg.waitForTimeout(500);
    // Sink the fleet: both hide their boats, then the first shot
    await startWith("fleet");
    const sea = await A.pg.evaluate(() => { const g = document.querySelector("#gmBox .sf-grid.big"); return g ? {right:Math.round(g.getBoundingClientRect().right), cells:g.children.length, ships:g.querySelectorAll(".ship").length} : null; });
    ok(sea && sea.cells === 64 && sea.ships === 12 && sea.right <= 393, "Sink the fleet: an 8×8 sea with your 4 boats, fitting the screen " + JSON.stringify(sea));
    // placing: tap a boat to turn it, drag one to a new spot (the fleet still has 4 boats that never touch)
    // a boat with room to turn round (the fleet is random; one with no room stays put and says so)
    const placeA = await A.pg.evaluate(() => { const g = gmCache.fleet, b = sfBoats(g), x = b.slice().reverse().find(x => sfRotate(g, x.si, x.cells[0])) || b[3]; return {before:g, si:x.si, cell:x.cells[0], across:x.across, can:!!sfRotate(g, x.si, x.cells[0])}; });
    const box = async i => (await A.pg.$(`#sfPlace [data-i="${i}"]`)).boundingBox();
    const c0 = await box(placeA.cell); await A.pg.mouse.click(c0.x + c0.width / 2, c0.y + c0.height / 2); await A.pg.waitForTimeout(300);
    const turned = await A.pg.evaluate(si => sfBoats(gmCache.fleet)[si].across, placeA.si);
    const free = await A.pg.evaluate(si => { const g = gmCache.fleet; for (let i = 0; i < 64; i++) if (sfMove(g, si, sfBoats(g)[si].cells[0], i) && !sfBoats(g)[si].cells.includes(i)) return i; return -1; }, placeA.si);
    const from = await A.pg.evaluate(si => sfBoats(gmCache.fleet)[si].cells[0], placeA.si);
    if (free >= 0){ const a = await box(from), b = await box(free); await A.pg.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await A.pg.mouse.down(); await A.pg.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps:6}); await A.pg.mouse.up(); await A.pg.waitForTimeout(300); }
    const placed = await A.pg.evaluate(([si, free]) => ({moved:sfBoats(gmCache.fleet)[si].cells[0] === free, boats:sfBoats(gmCache.fleet).every(x => x.cells.length === SF_SHIPS[x.si]), emoji:/[\u{1F300}-\u{1FAFF}]/u.test(document.querySelector("#gmBox .sf-grid").textContent)}), [placeA.si, free]);
    ok((turned !== placeA.across || !placeA.can) && (free < 0 || placed.moved) && placed.boats && !placed.emoji, "Sink the fleet: tap a boat to turn it, drag it to move it; drawn squares, no emojis " + JSON.stringify({turned, free, placed}));
    await A.pg.click("#sfReady"); await B.pg.click("#sfReady"); await A.pg.waitForTimeout(3000);
    const shooter = (await A.pg.$("#gmBox .sf-grid.go")) ? A : B, target = shooter === A ? B : A;
    await shooter.pg.click("#gmBox .sf-grid.go button.sf-c:not([disabled])"); await target.pg.waitForTimeout(3000);
    const shot = await target.pg.evaluate(() => ({mine:document.querySelectorAll("#gmBox .sf-grid.small .hit, #gmBox .sf-grid.small .miss").length, myTurn:!!document.querySelector("#gmBox .sf-grid.go")}));
    ok(shot.mine === 1 && shot.myTurn, "the shot lands on the other phone's fleet, and it's their turn " + JSON.stringify(shot));
    await leave(A); await leave(B); await A.pg.waitForTimeout(500);
    // Poker: Dylan picks the buy-in in play tokens and deals; each phone sees only its own two cards; they check it down; both phones agree
    const roomAsk = await startWith("poker");
    const lobby = await A.pg.evaluate(() => ({beach:!!document.querySelector(".sheet.pk-beach"), board:/Leaderboard/.test((document.querySelector("#pkBoard") || {}).textContent || ""), deal:!!document.querySelector("#pkDeal:not([disabled])"), sam:/Waiting for the host/.test(document.querySelector("#gmBox").textContent)}));
    const lobbyB = await B.pg.evaluate(() => /Waiting for Dylan to deal/.test((document.querySelector("#gmBox") || {}).textContent || ""));
    const room = await A.pg.evaluate(() => (document.querySelector(".pk-rh") || {}).textContent || "");
    ok(lobby.beach && lobby.board && lobby.deal && lobbyB && /opened a poker room/.test(roomAsk) && /^Your room · 2 in/.test(room),
      "Poker: Dylan creates a room, Sam gets the popup and joins; on the beach; the host deals, the others wait; the leaderboard is in the lobby " + JSON.stringify({lobby, lobbyB, roomAsk, room}));
    // the host types their own buy-in: 1,500 tokens plays 15/30 (the blinds go up with it); the lobby goes up to 250,000
    await A.pg.click("#pkOwn"); await A.pg.fill("#pkOwnV", "1500");
    const own = await A.pg.evaluate(() => ({note:document.querySelector("#pkOwnN").textContent, sum:document.querySelector("#pkSum").textContent,
      buys:[...document.querySelectorAll("[data-pkb]")].map(b => b.textContent.trim()).pop(), font:getComputedStyle(document.querySelector("#pkSum")).fontFamily}));
    ok(/blinds 15 and 30/.test(own.note) && /^1,500 tokens each, blinds 15 and 30/.test(own.sum) && own.buys === "250,000" && /Cinzel/.test(own.font), "Poker: your own buy-in in tokens, up to 250,000, all in Cinzel " + JSON.stringify(own));
    await A.pg.click("#pkDeal");
    const pkState = P => P.pg.evaluate(() => { const H = PK && PK.live, s = H && H.s; if (!s) return null;
      const other = s.parts.find(u => u !== PK.me);
      return {n:H.n, stage:s.stage, toAct:s.toAct === PK.me, prev:!!PK.prev, busy:!!PK.busy, mine:document.querySelectorAll(".pk-mycards .pk-c:not(.back):not(.slot)").length,
        backs:document.querySelectorAll(".pk-seat .pk-hole .pk-c.back").length, theirs:other && s.passes.length === s.parts.length ? !!H.ck.hole(s, other) : null,
        stacks:(PK.prev ? PK.prev.s.next : s.tab).stacks, msg:(document.querySelector(".pk-msg") || {}).textContent || "", w:document.documentElement.scrollWidth}; });
    let dealt = null;
    for (let i = 0; i < 60 && !dealt; i++){ await A.pg.waitForTimeout(500); const a = await pkState(A), b = await pkState(B); if (a && b && a.stage === "bet" && b.stage === "bet" && a.mine === 2 && b.mine === 2) dealt = {a, b}; }
    ok(dealt && dealt.a.backs === 2 && dealt.b.backs === 2 && dealt.a.theirs === false && dealt.b.theirs === false && dealt.a.w <= 393,
      "Poker: both phones shuffle and deal; each sees its own two cards and only the backs of the other's, and can't open them " + JSON.stringify(dealt));
    // whoever's turn it is can fold (even on a blind), sees the timer, opens Raise and adds chips from the tray; the other has moves to pick ahead
    const turn = (await pkState(A)).toAct ? A : B, waiter = turn === A ? B : A;
    const turnUI = await turn.pg.evaluate(() => ({fold:!!document.querySelector("#pkFold"), call:(document.querySelector("#pkCall") || {}).textContent || "", secs:+((document.querySelector(".pk-mine .pk-secs") || {}).textContent || 0), ring:!!document.querySelector(".pk-mine .pk-ring")}));
    const preUI = await waiter.pg.evaluate(() => [...document.querySelectorAll("#pkAct [data-pre]")].map(b => b.dataset.pre).join());
    ok(turnUI.fold && /Call 15|Check/.test(turnUI.call) && turnUI.secs > 0 && turnUI.secs <= 15 && turnUI.ring && preUI === "cf,c,ca",
      "Poker: your turn has Fold, Check or Call and a 15-second timer; waiting, you can pick Check/Fold, Call or Call any ahead " + JSON.stringify({turnUI, preUI}));
    // the cards turn over as they land, a moment before the dealer finishes dealing: let her finish
    for (let i = 0; i < 20 && !/^(idle|think)$/.test(await turn.pg.evaluate(() => document.querySelector("#pkDealer").dataset.pose)); i++) await turn.pg.waitForTimeout(200);
    // the raise board is open on your turn (one tap to raise, Dylan 21 Dec 2026)
    const rz0 =await turn.pg.evaluate(() => { const s = PK.live.s, L = pkLegal(s, PK.me); return {tabs:[...document.querySelectorAll("#pkAct [data-rq]")].map(b => b.textContent).join(), v:PK.ui.v, min:L.minTo,
      q3:pkRaiseQ(s.curBet, L, s.parts.reduce((a, u) => a + s.put[u], 0))[2][1], amt:document.querySelector("#pkRamt").textContent, want:pkAmt(L.minTo, PK.cfg), dealer:document.querySelectorAll("#pkDealer img").length, pose:document.querySelector("#pkDealer").dataset.pose}; });
    await turn.pg.click("#pkAct .pk-rq.q2");
    const rz1 = await turn.pg.evaluate(() => ({v:PK.ui.v, amt:document.querySelector("#pkRamt").textContent, want:pkAmt(PK.ui.v, PK.cfg), go:document.querySelector("#pkGo").getAttribute("aria-label"),
      pressed:[...document.querySelectorAll("#pkAct [data-rq]")].map(b => b.getAttribute("aria-pressed")).join()}));
    await turn.pg.click("#pkMore");
    const rz2 = await turn.pg.evaluate(() => PK.ui.v);
    // the slider lies along the raise board: dragged to the right end it's all in
    const hz = await (await turn.pg.$("#pkR")).boundingBox();
    await turn.pg.mouse.move(hz.x + 4, hz.y + hz.height / 2); await turn.pg.mouse.down(); await turn.pg.mouse.move(hz.x + hz.width + 20, hz.y + hz.height / 2, {steps:6}); await turn.pg.mouse.up();
    const rz3 = await turn.pg.evaluate(() => ({v:PK.ui.v, max:pkLegal(PK.live.s, PK.me).maxTo, go:document.querySelector("#pkGo").textContent,
      wide:(r => r.width / r.height)(document.querySelector("#pkR").getBoundingClientRect()), w:document.documentElement.scrollWidth}));
    ok(rz0.tabs === "Min,½ Pot,Pot,3x,All in" && rz0.v === rz0.min && rz0.amt === rz0.want && rz0.dealer === 10 && /^(idle|think)$/.test(rz0.pose)
      && rz1.v === rz0.q3 && rz1.amt === rz1.want && /^Raise to \d/.test(rz1.go) && rz1.pressed === "false,false,true,false,false"
      && rz2 === rz1.v + 2 && rz3.v === rz3.max && rz3.go === "All in" && rz3.wide > 4 && rz3.w <= 393,
      "Poker: the dealer waits (10 poses); the raise board is open, with Min, ½ Pot, Pot, 3x and All in, + adds a big blind, and the slider goes to all in at the right end " + JSON.stringify({rz0, rz1, rz2, rz3}));
    // inviting someone to a game that's going: the ••• menu has Invite friends (Sam, the only friend, is at the table already)
    await A.pg.click("#pkMenu"); await A.pg.click('[data-pkm="invite"]'); await A.pg.waitForTimeout(200);
    const inv = await A.pg.evaluate(() => (document.querySelector("#pkInv") || {}).textContent || "");
    ok(/Invite friends/.test(inv) && /at the table already/.test(inv), "Poker: anyone at the table can invite friends from the ••• menu mid-game " + JSON.stringify(inv.slice(0, 120)));
    await A.pg.click("#gmRulesOk");
    // faces: both turn on the (pretend) camera and microphone; each sees the other's face in their seat and hears them
    for (const P of [A, B]) await P.pg.evaluate(() => pkCamStart());
    let faces = null;
    for (let i = 0; i < 40 && !faces; i++){
      await A.pg.waitForTimeout(500);
      const f = await Promise.all([A, B].map(P => P.pg.evaluate(() => ({vids:[...document.querySelectorAll(".pk-av.cam video")].filter(v => v.videoWidth > 0 && !v.paused).length,
        up:Object.values(PKC ? PKC.peers : {}).map(p => p.pc.connectionState), sound:[...document.querySelectorAll("audio.pk-aud")].filter(a => a.srcObject && a.srcObject.getAudioTracks().length).length}))));
      if (f.every(x => x.vids === 2 && x.up.join() === "connected" && x.sound === 1)) faces = f;
    }
    ok(!!faces, "Poker: camera and microphone on both phones: each sees both faces at the table and gets the other's sound");
    for (const P of [A, B]) await P.pg.evaluate(() => { pkCamStop(true); pkRender(); });
    await A.pg.waitForTimeout(600);
    ok(!Object.keys(((fb.root.rtc || {})[Object.keys(fb.root.rtc || {})[0]] || {}).on || {}).length && !(await A.pg.$(".pk-av.cam video")), "Poker: turning the camera off takes the faces away and tells the database");
    // the database holds only the entries the rules allow: no cards, only locked points and numbers
    const pkFields = new Set(["u", "a", "t", "d", "v", "Y", "R", "z", "x", "sd", "r", "m"]), hands = Object.values(fb.root.poker || {}).flatMap(g => Object.values(g)).flatMap(k => Object.values(k.h || {}));
    ok(hands.length && hands.every(h => Object.values(h).every(e => Object.keys(e).every(k => pkFields.has(k)))), "Poker: every entry in the database is one the rules allow");
    let res = null;
    for (let i = 0; i < 120 && !res; i++){
      for (const P of [A, B]){ const st = await pkState(P); if (st && !st.prev && !st.busy && st.stage === "bet" && st.toAct) await P.pg.evaluate(() => { const b = document.querySelector("#pkCall"); if (b && !b.disabled) b.click(); }); }
      await A.pg.waitForTimeout(400);
      const a = await pkState(A), b = await pkState(B);
      if (a && b && a.prev && b.prev) res = {a, b};
    }
    const sum = st => Object.values(st.stacks).reduce((x, y) => x + y, 0);
    ok(res && /\bwins?\b|split/.test(res.a.msg) && /\bwins?\b|split/.test(res.b.msg) && sum(res.a) === 200 && JSON.stringify(res.a.stacks) === JSON.stringify(res.b.stacks),
      "Poker: checked down to a showdown, both phones show who won and the same chips, none made or lost " + JSON.stringify(res && {a:res.a.msg, b:res.b.msg, sa:res.a.stacks, sb:res.b.stacks}));
    // the leaderboard: each phone has written its own line for this game, and they add up to nothing
    await A.pg.waitForTimeout(800);
    const pkLb = Object.values(fb.root.pkboard || {}).map(g => Object.values(g)[0].n);
    ok(pkLb.length === 2 && pkLb[0] + pkLb[1] === 0 && pkLb.every(n => n % 5 === 0), "Poker: both phones' lines on the leaderboard, in tokens, adding up to nothing " + JSON.stringify(fb.root.pkboard));
    // after the hand: a quick line from Dylan pops up over his seat on Sam's phone
    // (no row of them after every hand any more: they're in the chat button, Dylan 21 Dec 2026)
    const qa = await A.pg.evaluate(async () => { if (document.querySelector("#pkAct [data-q]")) return false; document.querySelector("#pkChat").click(); await new Promise(r => setTimeout(r, 300));
      const b = document.querySelector('#pkChatP [data-qc="3"]'); if (!b) return false; b.click(); return true; });
    let qB = null;
    for (let i = 0; i < 20 && !qB; i++){ await B.pg.waitForTimeout(300); qB = await B.pg.evaluate(() => { const e = document.querySelector("#mmPop .mm-pop.quick"); return e ? {t:e.textContent, seat:e.classList.contains("seat")} : null; }); }
    ok(qa && qB && /^gg/.test(qB.t) && /Dylan/.test(qB.t) && qB.seat, "Poker: a quick chat (gg) from the chat button, not a row after each hand, shows over the sender's seat on the other phone " + JSON.stringify({qa, qB}));
    await B.pg.waitForTimeout(3200);
    fb.tick(4000);                                                             // the database's clock moves on: the meme is newer than the quick line
    // memes: one sent from a game pops up on the other phone with the sender's name
    await A.pg.click("#gmMeme"); await A.pg.waitForTimeout(500);
    const picker = await A.pg.evaluate(() => ({n:document.querySelectorAll("#mmPick [data-mm]").length, w:document.documentElement.scrollWidth}));
    await A.pg.click("#mmPick [data-mm]");
    const mmToast = await A.pg.evaluate(() => [...document.querySelectorAll(".toast, #toast")].map(e => e.textContent).join("|"));
    let mmB = "";
    for (let i = 0; i < 20 && !mmB; i++){ await B.pg.waitForTimeout(300); mmB = await B.pg.evaluate(() => (document.querySelector("#mmPop .mm-pop") || {}).textContent || ""); }
    const mmAt = await B.pg.evaluate(() => { const e = document.querySelector("#mmPop .mm-pop"); return e ? {seat:e.classList.contains("seat"), w:Math.round(e.getBoundingClientRect().width)} : null; });
    ok(picker.n === 46 && picker.w <= 393 && /Dylan$/.test(mmB.trim()) && mmAt && mmAt.seat && mmAt.w <= 140, "Memes: all 46 (16 just faces) to pick from in any game; one Dylan sends pops up small over his seat on Sam's phone " + JSON.stringify({picker, mmB:mmB.trim().slice(0, 60), mmAt, db:Object.values(fb.root.parties || {}).map(p => p.mm), toast:mmToast}));
    await leave(A); await leave(B); await A.pg.waitForTimeout(500);
    // Chess with a friend: an invite, a move each way, the clock, a take-back asked for, checkmate on both phones, and the tally
    fb.tick(1000);
    await A.pg.click('#pageview [data-game="chess"]'); await A.pg.waitForTimeout(500);
    if (await A.pg.$("#gmRules")) await A.pg.click("#gmRulesOk");
    await A.pg.click('[data-chc="w"]'); await A.pg.click('[data-cht="3"]'); await A.pg.click(`[data-chf="${uidB}"]`);
    await B.pg.waitForSelector('#confirmRoot [data-cfm="1"]', {timeout:12000}).catch(() => {});
    const chAskT = await B.pg.evaluate(() => (document.querySelector("#cfm-t") || {}).textContent || "");
    await B.pg.click('#confirmRoot [data-cfm="1"]').catch(() => {});
    for (const P of [A, B]) await P.pg.waitForFunction(() => typeof CH !== "undefined" && CH && CH.built, null, {timeout:12000}).catch(() => {});
    for (const P of [A, B]) if (await P.pg.$("#gmRules")) await P.pg.click("#gmRulesOk");
    const chMv = async (P, Q, a, z, n) => { await chTap(P.pg, a); await chTap(P.pg, z); await Q.pg.waitForFunction(k => CH && chList(CH.G).length === k, n, {timeout:9000}).catch(() => {}); fb.tick(2000); };
    await chMv(A, B, "e2", "e4", 1); await chMv(B, A, "e7", "e5", 2); await chMv(A, B, "d1", "h5", 3); await chMv(B, A, "a7", "a6", 4);
    await B.pg.click("#chTb"); await A.pg.click('[data-cha="tb"]', {timeout:9000}).catch(() => {});
    await B.pg.waitForFunction(() => chList(CH.G).length === 3, null, {timeout:9000}).catch(() => {});
    const chMid = await B.pg.evaluate(() => ({mv:CH.G.mv, flip:CH.flip, clock:chLeft(CH.G, chNow()).every(x => x > 5e5 && x <= 6e5)}));
    await chMv(B, A, "b8", "c6", 4); await chMv(A, B, "f1", "c4", 5); await chMv(B, A, "g8", "f6", 6); await chMv(A, B, "h5", "f7", 7);
    for (const P of [A, B]) await P.pg.waitForSelector(".ch-end", {timeout:9000}).catch(() => {});
    const chE = await Promise.all([A, B].map(P => P.pg.evaluate(() => ((document.querySelector(".ch-end>b") || {}).textContent || "") + "|" + document.documentElement.scrollWidth)));
    const chT = [uidA, uidB].map(u => ((fb.root.tally || {})[u] || {}).chess);
    ok(/wants to play Chess/.test(chAskT) && chMid.mv === "e2e4 e7e5 d1h5" && chMid.flip && chMid.clock && chE[0] === "You win!|393" && /wins\|393/.test(chE[1]) && chT[0] && chT[0].w === 1 && chT[1] && chT[1].w === 0 && chT[1].p === 1,
      "Chess with a friend: live moves, clocks, taking back when they agree, checkmate on both phones and the Trip tally " + JSON.stringify({chAskT, chMid, chE, chT}));
    await leave(A); await leave(B); await A.pg.waitForTimeout(400);
    // Poker against bots: all on the phone, a hand plays through to the next one, nothing goes to the database
    await A.pg.click("#gmBots"); await A.pg.waitForTimeout(400);
    await A.pg.click("[data-pkn='1']"); await A.pg.click("#pkDeal");
    let pkb = 0;
    for (let i = 0; i < 120 && pkb < 2; i++){
      await A.pg.waitForTimeout(400);
      if (await A.pg.$("#gmRules")) await A.pg.click("#gmRulesOk");
      const c = await A.pg.$("#pkCall:not([disabled])"); if (c) await c.click().catch(() => {});
      pkb = await A.pg.evaluate(() => PK && PK.local ? PK.n : 0);
    }
    const pkBot = await A.pg.evaluate(() => ({n:PK.n, sum:Object.values(PK.tab.stacks).reduce((a, b) => a + b, 0), seats:PK.tab.seats.length, w:document.documentElement.scrollWidth,
      seen:document.querySelectorAll("#gmBox .pk-seat").length, title:document.querySelector("#gm-t").textContent}));
    const pkDb = Object.keys((fb.root.poker || {})).filter(k => /^local/.test(k)).length;
    ok(pkBot.n >= 2 && pkBot.sum === 200 && pkBot.seats === 2 && pkBot.w <= 393 && /practice/.test(pkBot.title) && pkDb === 0, "Poker against bots: a hand plays through on the phone alone, tokens kept, nothing sent to the database " + JSON.stringify({pkBot, pkDb}));
    // round 4 (Dylan, 20 Dec 2026): the chat button (8 emoji, quick chats), the peek switch, tokens for another player from their face,
    // and on a developer phone the commentator and the crab
    await A.pg.click("#pkChat"); await A.pg.waitForTimeout(300);
    const pkChat = await A.pg.evaluate(() => ({emo:document.querySelectorAll("#pkChatP [data-emo]").length, quick:document.querySelectorAll("#pkChatP [data-qc]").length,
      w:Math.round((document.querySelector("#pkChatP") || {getBoundingClientRect:() => ({right:999})}).getBoundingClientRect().right)}));
    await A.pg.click("#pkChatP [data-emo='1']"); await A.pg.waitForTimeout(400);
    const pkEmo = await A.pg.evaluate(() => (document.querySelector("#mmPop .mm-pop") || {}).textContent || "");
    const peek0 = await A.pg.getAttribute("#pkPeek", "aria-checked");
    await A.pg.click("#pkPeek"); await A.pg.waitForTimeout(200);
    const peek1 = await A.pg.getAttribute("#pkPeek", "aria-checked");
    await A.pg.click("#pkPeek");
    await A.pg.click("#pkView .pk-av[data-cu]"); await A.pg.waitForTimeout(300);
    const pkGift = await A.pg.evaluate(() => ({open:!!document.querySelector("#pkGiftP"), amts:document.querySelectorAll("#pkGiftP [data-gv]").length}));
    await A.pg.evaluate(() => { if (typeof pkGiftClose === "function") pkGiftClose(); S.dev = true; });
    await A.pg.click("#pkMenu"); await A.pg.waitForTimeout(200);
    const cmItem = await A.pg.evaluate(() => !!document.querySelector('[data-pkm="cm"]') && !!document.querySelector('[data-pkm="crab"]'));
    await A.pg.click('[data-pkm="cm"]'); await A.pg.waitForTimeout(700);
    const pkCm = await A.pg.evaluate(() => (document.querySelector(".pk-cm.on") || {}).textContent || "");
    await A.pg.click("#pkMenu"); await A.pg.waitForTimeout(200); await A.pg.click('[data-pkm="crab"]'); await A.pg.waitForTimeout(1800);
    const pkCrab = await A.pg.evaluate(() => { const c = document.querySelector(".pk-crab"); return c ? {w:c.width, z:getComputedStyle(c).zIndex, pe:getComputedStyle(c).pointerEvents} : null; });
    await A.pg.evaluate(() => { S.dev = false; lsSet("pk-cm", false); if (typeof pkCmStop === "function") pkCmStop(); });
    ok(pkChat.emo === 8 && pkChat.quick >= 1 && pkChat.w <= 393 && /😎/.test(pkEmo) && peek0 !== peek1 && pkGift.open && pkGift.amts >= 1 && cmItem && pkCm.length > 10 && pkCrab && pkCrab.w > 0 && pkCrab.pe === "none",
      "Poker: emoji and quick chats, the peek switch, giving tokens from a face, and (developers) the commentator and the crab " + JSON.stringify({pkChat, pkEmo, peek0, peek1, pkGift, cmItem, pkCm:pkCm.slice(0, 50), pkCrab}));
    await leave(A); await A.pg.waitForTimeout(500);
    // Guess the price, on your own: a researched price, your guess, the real one
    await A.pg.click('#pageview [data-game="price"]'); await A.pg.waitForTimeout(500);
    if (await A.pg.$("#gmRules")) await A.pg.click("#gmRulesOk");
    ok(await A.pg.evaluate(() => /Play on my own/.test(document.querySelector("#gmGo").textContent)), "the quiz games can be played on your own");
    await A.pg.click("#gmGo"); await A.pg.waitForTimeout(2000);
    await A.pg.fill("#gpG", "100"); await A.pg.click("#gpGo"); await A.pg.waitForTimeout(800);
    const gp = await A.pg.evaluate(() => ({real:((document.querySelector("#gmBox .gm-reveal b") || {}).textContent || ""), right:Math.round(document.querySelector("#gmBox .gp-card").getBoundingClientRect().right),
      photo:!!document.querySelector("#gmBox .gp-photo img")}));
    ok(/Real price: \S/.test(gp.real) && gp.right <= 393 && gp.photo, "Guess the price: a photo, lock in a guess and the real price shows " + JSON.stringify(gp));
    await leave(A);
    // Where in SEA: a destination photo and a map to drop a pin on
    await A.pg.click('#pageview [data-game="where"]'); await A.pg.waitForTimeout(500);
    if (await A.pg.$("#gmRules")) await A.pg.click("#gmRulesOk");
    await A.pg.click("#gmGo"); await A.pg.waitForTimeout(3500);
    const wm = await A.pg.$("#wwMap canvas");
    if (wm){ const bb = await wm.boundingBox(); await A.pg.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await A.pg.waitForTimeout(400); }
    await A.pg.click("#wwGo").catch(() => {}); await A.pg.waitForTimeout(1500);
    const ww = await A.pg.evaluate(() => ({photo:(document.querySelector("#gmBox .ww-photo") || {}).naturalWidth || 0, it:((document.querySelector("#gmBox .gm-reveal b") || {}).textContent || ""), right:Math.round(document.querySelector("#wwMap").getBoundingClientRect().right)}));
    ok(!!wm && ww.photo > 0 && /^It’s \S/.test(ww.it) && ww.right <= 393, "Where in SEA: a photo, a map to tap, and the answer " + JSON.stringify(ww));
    await leave(A);
    await A.pg.goto(BASE + "#tools"); await A.pg.goto(BASE + "#tools/friends-play"); await A.pg.waitForTimeout(2500);
    const tl = await A.pg.evaluate(() => ({rows:[...document.querySelectorAll("#gm-tally .gm-tr")].map(r => r.innerText.replace(/\s+/g, " ")), recent:document.querySelectorAll("#gm-recent [data-party]").length, w:document.documentElement.scrollWidth}));
    ok(tl.rows.length === 2 && tl.rows.some(r => /👑/.test(r)) && tl.recent >= 3 && tl.w <= 393, "Friends › Play: the Trip tally with a crown for the leader, and games to carry on " + JSON.stringify(tl));
    await B.pg.goto(BASE + "#tools/settings"); await B.pg.waitForTimeout(800);
    ok(await B.pg.evaluate(() => /Friends and location sharing/.test(document.querySelector("#pageview").textContent) && !!document.querySelector('#pageview a[href="#tools/friends"]')), "Settings has Friends and location sharing");
    await A.c.close(); await B.c.close();
  }

  // Location on a new phone, anywhere the app covers: here, a friend in Ubud (Bali)
  const ubudGeo = {latitude:-8.5069, longitude:115.2625};
  const phoneIn = async (geo, opts = {}) => {
    const c = await browser.newContext({viewport:{width:393, height:852}, geolocation:geo, permissions:opts.deny ? [] : ["geolocation"]});
    if (opts.saved) await c.addInitScript(st => { if (!sessionStorage.getItem("seeded")){ localStorage.setItem("sea-trip-app-v1", JSON.stringify(st)); sessionStorage.setItem("seeded", "1"); } }, opts.saved);
    const pg = await c.newPage(); pg.on("pageerror", e => errors.push(e.message));
    await pg.goto(BASE + "#map"); await pg.waitForTimeout(7000);
    return {c, pg};
  };
  const where = pg => pg.evaluate(() => ({cc:S.country, mode:S.countryMode, st:locStatus, test:S.testLoc, km:map ? dist({lat:map.getCenter().lat, lng:map.getCenter().lng}, {lat:-8.5069, lng:115.2625}) : null, near:(document.querySelector(".near-title") || {}).textContent || ""}));
  {
    const {c, pg} = await phoneIn(ubudGeo);
    const w = await where(pg);
    ok(w.cc === "ID" && w.st === "ok" && w.test === "off" && w.km < 3, "a fresh install in Ubud uses the real location: Indonesia, map on Ubud " + JSON.stringify(w));
    await pg.goto(BASE + "#tools/currency"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => document.querySelector("#cv-cur").value === "IDR"), "the money converter starts on rupiah in Indonesia");
    await c.close();
  }
  {
    // someone who used an older version: the pretend Bangkok default and a map left on Bangkok
    const {c, pg} = await phoneIn(ubudGeo, {saved:{countryMode:"auto", country:"TH", testLoc:"Bangkok", mapView:{c:[100.5393, 13.7466], z:13}, saved:{}}});
    const w = await where(pg);
    ok(w.cc === "ID" && w.st === "ok" && w.test === "off" && w.km < 3, "a returning user's old Bangkok test default no longer overrides the real GPS " + JSON.stringify(w));
    await c.close();
  }
  {
    // a country picked by hand stays picked; the dot still shows; Automatic follows the phone again
    const {c, pg} = await phoneIn(ubudGeo, {saved:{v:2, countryMode:"manual", country:"TH", testLoc:"off", saved:{}}});
    const w = await where(pg);
    ok(w.cc === "TH" && w.mode === "manual" && w.st === "ok", "a manual country choice is respected " + JSON.stringify(w));
    await pg.goto(BASE + "#tools/settings"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => /Picked by you: Thailand/.test(document.querySelector("#pageview").textContent)), "Settings says the country was picked by hand");
    await pg.click('#pageview [data-cmode="auto"]'); await pg.waitForTimeout(2500);
    ok(await pg.evaluate(() => S.country === "ID" && S.countryMode === "auto"), "choosing Automatic follows the phone to Indonesia");
    await c.close();
  }
  {
    // location refused: the map stays on the country, and nothing claims to be "closest to you"
    const {c, pg} = await phoneIn(ubudGeo, {deny:true});
    const w = await where(pg);
    ok(w.st === "denied" && !/Closest to you/.test(w.near), "with location refused the app says so and doesn't pretend " + JSON.stringify(w));
    await c.close();
  }

  // Cambodia: a new phone in Phnom Penh follows the real location; the map, lists, guide, emergency numbers and phrasebook switch
  {
    const {c, pg} = await phoneIn({latitude:11.5683, longitude:104.9224});
    const k = await pg.evaluate(() => ({cc:S.country, st:locStatus, km:map ? dist({lat:map.getCenter().lat, lng:map.getCenter().lng}, {lat:11.5683, lng:104.9224}) : null}));
    ok(k.cc === "KH" && k.st === "ok" && k.km < 3, "a fresh install in Phnom Penh picks Cambodia and centres on it " + JSON.stringify(k));
    await pg.evaluate(() => { ui.mapCats = new Set(["munch"]); renderMapUI(); map.jumpTo({center:[104.9224, 11.5683], zoom:14.5}); }); await pg.waitForTimeout(4000);
    const km = await pg.evaluate(() => ({n:mapRun.items.length, kh:mapRun.items.filter(p => p.cc === "KH").length, box:!!document.querySelector("#mapFilt [data-pfamt]")}));
    ok(km.kh > 20 && km.box, "Phnom Penh food shows on the map, with the price filter " + JSON.stringify(km));
    await pg.goto(BASE + "#munch"); await pg.waitForTimeout(3500);
    const ml = await pg.evaluate(() => { const t = (document.querySelector("#pageview .cards") || {}).textContent || ""; return {cards:document.querySelectorAll("#pageview .card[data-open]").length, usd:/\$\d/.test(t), baht:/฿/.test(t)}; });
    ok(ml.cards > 5 && ml.usd && !ml.baht, "the Munch list in Phnom Penh shows dollar estimates, never baht " + JSON.stringify(ml));
    await pg.goto(BASE + "#tools/guide"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => /Cambodia guide/.test(document.querySelector("#pageview h1").textContent) && /landmine/i.test(document.querySelector("#pageview").textContent)), "the guide switches to Cambodia");
    await pg.goto(BASE + "#tools/emergency"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => ["117", "118", "119"].every(n => document.querySelector(`#pageview a[href="tel:${n}"]`)) && /Phnom Penh/.test(document.querySelector("#pageview").textContent)), "Cambodia's emergency numbers (117, 118, 119) and the embassy in Phnom Penh");
    await pg.goto(BASE + "#tools/translate"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => /Khmer phrasebook/.test(document.querySelector("#h-pb").textContent) && /អរគុណ/.test(document.querySelector("#pageview").textContent)), "the phrasebook switches to Khmer");
    const w4 = await pg.evaluate(() => document.documentElement.scrollWidth);
    ok(w4 <= 393, `no sideways scroll on the Cambodian pages (width ${w4})`);
    // somewhere to stay, eat and visit near each destination the brief names, islands included
    const near = await pg.evaluate(async () => {
      const out = {};
      for (const name of ["Phnom Penh", "Siem Reap", "Kampot", "Kep", "Battambang", "Sihanoukville", "Koh Rong", "Koh Rong Sanloem"]){
        const d = KH_DESTS.find(x => x[0] === name), pt = {lat:d[1], lng:d[2]}, r = {};
        for (const g of ["stay", "food", "do"]){ const f = await Places.nearest(g, pt, {maxKm:10}); r[g] = f && f.p ? +f.km.toFixed(1) : null; }
        out[name] = r;
      }
      return out;
    });
    ok(Object.values(near).every(r => r.stay != null && r.food != null && r.do != null), "a stay, food and something to do within 10 km of all 8 Cambodian destinations " + JSON.stringify(near));
    await c.close();
  }

  // "top 5 temples" in the map search: only those on the map, numbered; details have Back / next; the list's distance from another destination
  {
    const {c, pg} = await phoneIn({latitude:13.7466, longitude:100.5393});
    await pg.goto(BASE + "#map"); await pg.waitForTimeout(3000);
    await pg.fill("#m-q", "top 5 temples"); await pg.waitForTimeout(600);
    await pg.click("#mapSugs [data-ask]"); await pg.waitForTimeout(6000);
    const t = await pg.evaluate(() => ({title:ui.mapPick && ui.mapPick.title, n:ui.mapPick ? ui.mapPick.ids.length : 0, chips:document.querySelectorAll("#pickbar [data-pk]").length, others:mapRun.items.length, lit:document.querySelectorAll('#mapChips [data-cat][aria-pressed="true"]').length}));
    ok(t.title === "Top 5 temples" && t.n === 5 && t.chips === 5 && t.others === 0 && t.lit === 0, "“top 5 temples” shows only those five on the map, numbered " + JSON.stringify(t));
    await pg.click("#pickbar [data-pk]:nth-child(2)"); await pg.waitForTimeout(800);
    await pg.click("#preview [data-open]"); await pg.waitForTimeout(800);
    const second = await pg.evaluate(() => ui.mapPick.ids[1]);
    ok(await pg.evaluate(() => /2 of 5/.test((document.querySelector(".pick-nav") || {}).textContent || "")), "its details say 2 of 5, with Back and next");
    await pg.click('[data-pn="next"]'); await pg.waitForTimeout(600);
    ok(await pg.evaluate(() => /3 of 5/.test(document.querySelector(".pick-nav").textContent) && ui.mapSel === ui.mapPick.ids[2]), "next opens the third");
    await pg.click('[data-pn="back"]'); await pg.waitForTimeout(1000);
    const back = await pg.evaluate(() => ({bar:!!document.querySelector("#pickbar"), sheet:!!document.querySelector("#sheetRoot .sheet"), w:document.documentElement.scrollWidth}));
    ok(back.bar && !back.sheet && back.w <= 393 && second, "Back returns to the five on the map without asking again " + JSON.stringify(back));
    await pg.click("#mapChips [data-all]"); await pg.waitForTimeout(500);
    ok(await pg.evaluate(() => !ui.mapPick && !document.querySelector("#pickbar")), "tapping a map chip clears the answer");
    await pg.goto(BASE + "#activities"); await pg.waitForTimeout(2500);
    await pg.click("#l-filters"); await pg.waitForTimeout(400);
    await pg.selectOption("#l-from", "Chiang Mai"); await pg.waitForTimeout(2500);
    const f = await pg.evaluate(() => ({focus:S.focus && S.focus.n, note:(document.querySelector("#listBody .note") || {}).textContent || "", oy:getComputedStyle(document.querySelector(".pf-row")).overflowY}));
    ok(f.focus === "Chiang Mai" && /Chiang Mai/.test(f.note) && f.oy === "hidden", "Activities can measure the distance from Chiang Mai; the price row only scrolls sideways " + JSON.stringify(f));
    await c.close();
  }

  // Malaysia: a new phone in Kuala Lumpur gets Malaysia, ringgit estimates, the Malaysia guide (with the Sabah warning),
  // 999 and the Malay phrasebook; and every Malaysian destination has somewhere to stay, eat and visit nearby
  {
    const {c, pg} = await phoneIn({latitude:3.1517, longitude:101.6942});
    const k = await pg.evaluate(() => ({cc:S.country, st:locStatus}));
    ok(k.cc === "MY" && k.st === "ok", "a fresh install in Kuala Lumpur picks Malaysia " + JSON.stringify(k));
    await pg.goto(BASE + "#munch"); await pg.waitForTimeout(3500);
    const ml = await pg.evaluate(() => { const t = (document.querySelector("#pageview .cards") || {}).textContent || ""; return {cards:document.querySelectorAll("#pageview .card[data-open]").length, rm:/RM ?\d/.test(t), baht:/฿/.test(t)}; });
    ok(ml.cards > 5 && ml.rm && !ml.baht, "the Munch list in Kuala Lumpur shows ringgit estimates, never baht " + JSON.stringify(ml));
    await pg.goto(BASE + "#tools/guide"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => /Malaysia guide/.test(document.querySelector("#pageview h1").textContent) && /eastern Sabah/.test(document.querySelector("#pageview").textContent)), "the guide switches to Malaysia, with the Sabah islands warning");
    await pg.goto(BASE + "#tools/emergency"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => ["999", "994"].every(n => document.querySelector(`#pageview a[href="tel:${n}"]`))), "Malaysia's emergency numbers (999, 994)");
    await pg.goto(BASE + "#tools/translate"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => /Malay phrasebook/.test(document.querySelector("#h-pb").textContent) && /Terima kasih/.test(document.querySelector("#pageview").textContent)), "the phrasebook switches to Malay");
    await pg.goto(BASE + "#discover"); await pg.waitForTimeout(1500);
    const dsc = await pg.evaluate(() => ({t:document.querySelector("#pageview").textContent, w:document.documentElement.scrollWidth}));
    ok(/Explore Malaysia/.test(dsc.t) && /Explore Malaysian Borneo/.test(dsc.t) && /Explore Java/.test(dsc.t) && dsc.w <= 393, "Discover has the Malaysia, Borneo and Java sections, no sideways scroll " + JSON.stringify({w:dsc.w}));
    const near = await pg.evaluate(async () => {
      const out = {};
      for (const d of MY_DESTS.concat(MY_BORNEO_DESTS)){
        const pt = {lat:d[1], lng:d[2]}, r = {};
        for (const g of ["stay", "food", "do"]){ const f = await Places.nearest(g, pt, {maxKm:12}); r[g] = f && f.p ? +f.km.toFixed(1) : null; }
        out[d[0]] = r;
      }
      return out;
    });
    ok(Object.keys(near).length >= 14 && Object.values(near).every(r => r.stay != null && r.food != null && r.do != null), "a stay, food and something to do near every Malaysian destination " + JSON.stringify(near));
    await c.close();
  }

  // Funny mode (Settings): Tommy's intro when the app opens, China talks back on the map, Ben waves on Friends
  {
    const c = await browser.newContext({viewport:{width:393, height:852}, geolocation:{latitude:13.7466, longitude:100.5393}, permissions:["geolocation"]});
    await c.addInitScript(st => { if (!localStorage.getItem("sea-trip-app-v1")) localStorage.setItem("sea-trip-app-v1", JSON.stringify(st)); }, {v:2, funny:true, testLoc:"off", countryMode:"auto", country:"TH", saved:{}});
    await c.addInitScript(() => {
      const f = window.__fun = {played:[]}, t0 = Date.now();
      const look = () => {
        const i = document.getElementById("funnyIntro");
        if (i && f.seen == null){ f.seen = Date.now() - t0; f.fit = getComputedStyle(i.querySelector("video")).objectFit; f.inline = i.querySelector("video").playsInline; const r = i.getBoundingClientRect(); f.size = [Math.round(r.width), Math.round(r.height)]; }
        const v = document.querySelector("#funnyIntro video"); if (v && v.src) f.src = v.src;
        if (f.seen != null && !i && f.gone == null) f.gone = Date.now() - t0;
      };
      new MutationObserver(look).observe(document, {childList:true, subtree:true, attributes:true, attributeFilter:["src"]});
      setInterval(look, 25);
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function(){ f.played.push({src:this.currentSrc || this.src, tag:this.tagName, muted:this.muted}); return play.call(this); };
    });
    const pg = await c.newPage(); pg.on("pageerror", e => errors.push(e.message));
    await pg.goto(BASE + "#map"); await pg.waitForTimeout(8000);
    const f = await pg.evaluate(() => Object.assign({}, window.__fun, {map:!document.querySelector("#mapview").hidden && !!document.querySelector("#map canvas")}));
    ok(f.seen != null && f.fit === "cover" && f.inline && f.size[0] === 393 && f.size[1] === 852 && /^blob:/.test(f.src || "") && f.gone > 0 && f.map, "funny mode: Tommy's intro fills the screen (from a blob, inline), then fades into the map " + JSON.stringify(f));
    const tap = async (lng, lat) => { const p = await pg.evaluate(([x, y]) => { const q = map.project([x, y]), r = map.getContainer().getBoundingClientRect(); return {x:r.left + q.x, y:r.top + q.y}; }, [lng, lat]); await pg.mouse.click(p.x, p.y); await pg.waitForTimeout(700); };
    // (the main map stops at 33°N, so this is southern China)
    await pg.evaluate(() => map.jumpTo({center:[107.5, 24.5], zoom:5})); await pg.waitForTimeout(1500);
    const n0 = await pg.evaluate(() => window.__fun.played.length);
    await tap(106.63, 26.65);                            // Guiyang, China
    const china = await pg.evaluate(n => window.__fun.played.slice(n).map(x => x.src), n0);
    await tap(105.85, 21.03); await tap(107.6, 20.2);    // Hanoi, and the Gulf of Tonkin
    const notChina = await pg.evaluate(n => window.__fun.played.length - n, n0 + china.length);
    ok(china.length === 1 && (china[0] === await pg.evaluate(() => funnyAudioUrl) || /chinese\.mp3/.test(china[0])) && notChina === 0, "funny mode: tapping China plays the sound; Vietnam and the sea don't " + JSON.stringify({china, notChina}));
    await pg.goto(BASE + "#tools/friends"); await pg.waitForTimeout(600);
    const ben = await pg.evaluate(() => { const b = document.querySelector("#funnyBen .funny-ben"); if (!b) return null; const cs = getComputedStyle(b), r = b.getBoundingClientRect(); return {w:r.width, h:r.height, right:Math.round(r.right), bg:/ben-wave\.png/.test(cs.backgroundImage), anim:cs.animationName}; });
    ok(ben && ben.w === 112 && ben.h === 100 && ben.right <= 393 && ben.bg && /benWave/.test(ben.anim), "funny mode: opening Friends, Ben pops up and waves " + JSON.stringify(ben));
    ok(await pg.evaluate(() => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth === 16 * 224 && i.naturalHeight === 200); i.onerror = () => r(false); i.src = "img/ben-wave.png"; })), "Ben's cut-out strip loads: 16 frames, see-through round him");
    await pg.waitForTimeout(3000);
    ok(await pg.evaluate(() => !document.querySelector("#funnyBen")), "and he goes again after waving");
    // Nightlife: a short alarm, flashing yellow exclamation marks, and the right wording
    await pg.evaluate(() => { window.__osc = 0; const AC = window.AudioContext; window.AudioContext = function(){ const c = new AC(); const mk = c.createOscillator.bind(c); c.createOscillator = () => { window.__osc++; return mk(); }; return c; }; funnyAlarm.ctx = null; funnyNightlife(); });
    await pg.waitForTimeout(400);
    const night = await pg.evaluate(() => { const el = document.querySelector("#funnyPop"); return el ? {t:el.textContent, bangs:el.querySelectorAll(".fp-bang").length, alarm:el.classList.contains("alarm"), osc:window.__osc, right:Math.round(el.getBoundingClientRect().right)} : null; });
    ok(night && /bumholes/.test(night.t) && !/arseholes/.test(night.t) && night.bangs === 6 && night.alarm && night.osc === 1 && night.right <= 393, "funny mode Nightlife: a short alarm, six yellow exclamation marks, and “bumholes” " + JSON.stringify(night));
    await pg.goto(BASE + "#tools/settings"); await pg.waitForTimeout(800);
    ok(await pg.evaluate(() => document.querySelector("#funnyOn").getAttribute("aria-pressed") === "true"), "Settings shows Funny mode on");
    await pg.click("#funnyOn"); await pg.waitForTimeout(500);
    ok(await pg.evaluate(() => S.funny === false && JSON.parse(localStorage.getItem("sea-trip-app-v1")).funny === false && document.querySelector("#funnyOn").getAttribute("aria-pressed") === "false"), "switching Funny mode off in Settings is saved");
    await pg.goto(BASE + "#tools/friends"); await pg.waitForTimeout(500);
    const offBen = await pg.evaluate(() => !document.querySelector("#funnyBen"));
    await pg.reload(); await pg.waitForTimeout(2500);
    ok(offBen && await pg.evaluate(() => window.__fun.seen == null && !document.querySelector("#funnyIntro")), "with it off: no Ben, and no intro when the app opens");
    await c.close();
  }

  // zooming in on slow signal: while a tile's places are downloading, its area keeps its counts (it used to go empty)
  {
    const c = await browser.newContext({viewport:{width:393, height:852}, geolocation:{latitude:13.7466, longitude:100.5393}, permissions:["geolocation"]});
    await c.route(/\/places\/th\/(stay|food|do)\/\d+-\d+-\d+\.json/, async r => { await new Promise(res => setTimeout(res, 6000)); r.continue().catch(() => {}); });
    const pg = await c.newPage(); pg.on("pageerror", e => errors.push(e.message));
    await pg.goto(BASE + "#map"); await pg.waitForTimeout(1500);
    await pg.click("#mapChips [data-all]"); await pg.waitForTimeout(3500);                                                // the map opens with nothing on: show everything
    await pg.evaluate(() => map.jumpTo({center:[98.9853, 18.7883], zoom:12.5})); await pg.waitForTimeout(2000);        // Chiang Mai: not loaded yet
    const slow = await pg.evaluate(() => ({mode:mapRun.mode, loading:mapRun.loading, drawn:map.queryRenderedFeatures().filter(f => /^cl-circle-|^pt-/.test(f.layer.id)).reduce((s, f) => s + (+f.properties.w || 1), 0)}));
    ok(slow.mode === "detail" && slow.loading && slow.drawn > 1000, "zooming in while places are still downloading keeps the counts on the map, no empty patch " + JSON.stringify(slow));
    await c.close();
  }
  // the changes adopted from the experiments (on for everyone), and the two still being tried (all-on run only)
  {
    await page.goto(BASE + "#map"); await page.waitForTimeout(2500);
    const mx = await page.evaluate(() => ({list:!!document.querySelector("#mapListBtn"), zoom:!!document.querySelector("#zinBtn"), seg:!!document.querySelector('#mapModeRow [data-mode]'), help:!!document.querySelector("#mapSide [data-help]")}));
    ok(mx.list && !mx.zoom && !mx.seg && mx.help, "map-onerow / help-btn: a floating List button, no zoom buttons, a help button " + JSON.stringify(mx));
    await page.click("#mapListBtn"); await page.waitForTimeout(800);
    ok(await page.evaluate(() => ui.mapMode === "list" && document.querySelector("#mapListBtn").dataset.mode === "map"), "the List button opens the list, then says Map");
    await page.click("#mapListBtn"); await page.waitForTimeout(500);
    await page.click("#mapSide [data-help]"); await page.waitForTimeout(500);
    ok(await page.evaluate(() => !!document.querySelector("#sheetRoot .help-sheet a[href^='tel:']")), "the help button opens the emergency numbers");
    await page.evaluate(() => closeDetail());
    if (EXPON){ await page.goto(BASE + "#tools"); await page.waitForTimeout(800);
    const tg = await page.evaluate(() => ({h:[...document.querySelectorAll("#pageview .sect h2")].map(h => h.textContent), wifi:!!document.querySelector('#pageview a[href="#tools/wifi"]'), w:document.documentElement.scrollWidth}));
    ok(tg.h.join() === "Right now,Our trip,Read up" && !tg.wifi && tg.w <= 393, "tools-groups: Right now, Our trip, Read up; no repeated tiles " + JSON.stringify(tg)); }
    await page.evaluate(() => openDetail(D.places.find(x => x.nt === "โรงแรมเฮีย").id)); await page.waitForTimeout(800);
    const dt = await page.evaluate(() => ({main:document.querySelectorAll("#sheetRoot .actions .btn.primary").length, share:!!document.querySelector("#dtShare"), driver:!!document.querySelector("#dtDriver"), sub:document.querySelector("#sheetRoot .sheet-head .note").textContent}));
    ok(dt.main === 1 && dt.driver && (!EXPON || (dt.share && /away/.test(dt.sub))), "detail-buttons / driver-card: one main button, Share, the driver card, distance in the subtitle " + JSON.stringify(dt));
    await page.click("#dtDriver"); await page.waitForTimeout(300);
    ok(await page.evaluate(() => /โรงแรมเฮีย/.test(document.querySelector(".driver-card").textContent)), "the driver card shows the Thai name in big script");
    await page.click(".driver-card"); await page.evaluate(() => closeDetail());
    // Point me there: the app's own arrow and distance, from a pretend position 1 km south of the place
    await page.evaluate(() => { const p = D.places.find(x => x.nt === "โรงแรมเฮีย"); geoKeep({latitude:p.lat - 0.009, longitude:p.lng, accuracy:10}); openDetail(p.id); });
    await page.waitForTimeout(700); await page.click("#dtPoint"); await page.waitForTimeout(900);
    const pm = await page.evaluate(() => ({d:(document.querySelector("#ptDist") || {}).textContent, a:!!document.querySelector("#ptArrow"), w:document.documentElement.scrollWidth}));
    ok(pm.a && /^(\d+ m|\d+(\.\d)? km)$/.test(pm.d) && pm.w <= 393, "Point me there shows an arrow and the distance left " + JSON.stringify(pm));
    await page.evaluate(() => closeDetail());
  }

  // life on the road (js/road.js) and the transport extras, all experiments: each page draws at phone width with its sources
  if (EXPON){
    await page.goto(BASE + "#tools/fair"); await page.waitForTimeout(700);
    await page.fill("#fairQ", "tuk-tuk 3 km"); await page.waitForTimeout(300);
    const fp = await page.evaluate(() => ({rows:document.querySelectorAll("#fairOut .fair-row").length, est:/est\./.test(document.querySelector("#fairOut").textContent), w:document.documentElement.scrollWidth}));
    ok(fp.rows >= 1 && fp.est && fp.w <= 393, "fair-price: tuk-tuk 3 km gives the usual fares, marked est. " + JSON.stringify(fp));
    for (const [pg, re, name] of [["headsup", /gem scam/i, "headsup: the Bangkok gem scam"], ["events", /Full Moon Party/, "events: the Full Moon Parties"], ["visa", /Thailand[\s\S]*30 days/, "visa-count: Thailand 30 days"], ["journal", /Trip wrapped/, "journal: Trip wrapped"]]){
      await page.goto(BASE + "#tools/" + pg); await page.waitForTimeout(700);
      const r = await page.evaluate(() => ({t:document.querySelector("#pageview").textContent, w:document.documentElement.scrollWidth}));
      ok(re.test(r.t) && r.w <= 393, name + " " + JSON.stringify({w:r.w}));
    }
    // map-calm: zoomed out over Thailand, stays, food and activities are only the researched places, and the map says so
    await page.goto(BASE + "#map"); await page.waitForTimeout(2500);
    await page.evaluate(() => map.jumpTo({center:[100.5, 13.75], zoom:6})); await page.waitForTimeout(3000);
    const mc = await page.evaluate(() => ({calm:mapRun.calm, mode:mapRun.mode, txt:(document.querySelector("#mapStatusTxt") || {}).textContent || "", n:mapRun.shown}));
    ok(mc.calm && mc.n > 0 && /researched places/.test(mc.txt), "map-calm: zoomed out shows our researched places, and says so " + JSON.stringify(mc));
    await page.evaluate(() => openArrival("bkk", HUB.bkk)); await page.waitForTimeout(1500);
    const ar = await page.evaluate(() => ({t:document.querySelector("#sheetRoot").textContent, w:document.documentElement.scrollWidth}));
    ok(/Welcome to Bangkok/.test(ar.t) && /Airport Rail Link/.test(ar.t) && /ATM/.test(ar.t) && ar.w <= 393, "arrival: Welcome to Bangkok, the airport train, the nearest ATM " + JSON.stringify({w:ar.w}));
    await page.evaluate(() => closeDetail());
    await page.evaluate(() => { const t = planTrips(hubNode("tao"), hubNode("phangan"))[0]; openTripSheet(t); }); await page.waitForTimeout(800);
    const ts = await page.evaluate(() => ({dep:!!document.querySelector("#sheetRoot .dep-line"), day:/Mae Haad Pier/.test(document.querySelector("#sheetRoot").textContent), w:document.documentElement.scrollWidth}));
    ok(ts.dep && ts.day && ts.w <= 393, "tp-times / tp-day: the Koh Tao boat shows its saved departures and the pier " + JSON.stringify(ts));
    await page.evaluate(() => closeDetail());
  }

  // Tools › Trips: start a trip, move, end it, add photos (one with its own location, one placed by the time it was taken)
  {
    await ctx.setGeolocation({latitude:13.7466, longitude:100.5393});
    await page.goto(BASE + "#tools/trips"); await page.waitForTimeout(1200);
    await page.fill("#trkName", "Smoke walk"); await page.click("#trkStart"); await page.waitForTimeout(2500);
    const t0 = await page.evaluate(() => ({on:S.tripOn, live:(document.querySelector("#trkLive") || {}).textContent || "", end:!!document.querySelector("#trkEnd"), w:document.documentElement.scrollWidth}));
    // a walk north, a fix every 15 pretend minutes (the clock is moved by changing the time of each fix the page sees)
    for (let i = 1; i <= 3; i++){ await ctx.setGeolocation({latitude:13.7466 + i * .004, longitude:100.5393}); await page.waitForTimeout(1500); }
    const n = await page.evaluate(() => trkCur && trkCur.pts.length);
    ok(t0.on && t0.end && /Since/.test(t0.live) && n >= 3 && t0.w <= 393, "Trips: Start records the route from the GPS as you move " + JSON.stringify({t0, n}));
    // put the photos' times on the route: the first point's time + a minute (no location in that photo)
    await page.evaluate(() => { const p = trkCur.pts; const t = Date.UTC(2026, 10, 28, 8, 0); p.forEach((q, i) => q[2] = t - (p.length - 1 - i) * 60e3); return Trk.putTrip(trkCur); });
    await page.click("#trkEnd"); await page.waitForTimeout(400); await page.click('[data-cfm="1"]'); await page.waitForTimeout(3000);
    const tp = await page.evaluate(() => ({on:S.tripOn, sub:ui.sub, map:!!document.querySelector("#trkMap canvas"), w:document.documentElement.scrollWidth}));
    ok(!tp.on && /^trips\?/.test(tp.sub) && tp.map && tp.w <= 393, "Trips: End trip opens the trip with its route on a map " + JSON.stringify(tp));
    await page.setInputFiles("#trkFiles", [path.join(__dirname, "fixtures", "photo-gps.jpg"), path.join(__dirname, "fixtures", "photo-nogps.jpg")]);
    // the pins go on once the trip's map has loaded, which can take a while on a busy machine
    await page.waitForFunction(() => document.querySelectorAll("#trkMap .trk-pin").length >= 2, null, {timeout:15000}).catch(() => {});
    const ph = await page.evaluate(() => ({pins:document.querySelectorAll("#trkMap .trk-pin").length, off:document.querySelectorAll(".trk-grid .trk-thumb").length, note:document.querySelector("#trkAddNote").textContent}));
    ok(ph.pins === 2 && ph.off === 0, "Trips: both photos go on the map (one by its own location, one by the route at that time) " + JSON.stringify(ph));
    await page.click("#trkPh"); await page.waitForTimeout(200);
    const hid = await page.evaluate(() => [...document.querySelectorAll("#trkMap .trk-pin")].every(m => m.hidden) && S.tripPhotos === false);
    await page.click("#trkPh"); await page.waitForTimeout(200);
    ok(hid && await page.evaluate(() => [...document.querySelectorAll("#trkMap .trk-pin")].every(m => !m.hidden)), "Trips: the Photos switch hides and shows them");
    await page.evaluate(() => document.querySelector("#trkMap .trk-pin").click()); await page.waitForTimeout(500);
    ok(await page.evaluate(() => { const i = document.querySelector("#sheetRoot .trk-big"); return !!i && /Placed by/.test(document.querySelector("#sheetRoot").textContent); }), "Trips: tapping a photo opens it, saying how it was placed");
    await page.evaluate(() => closeDetail());
    await page.goto(BASE + "#tools/trips"); await page.waitForTimeout(1000);
    ok(await page.evaluate(() => /Smoke walk/.test(document.querySelector(".trk-list").textContent) && !!document.querySelector("#trkStart")), "Trips: the finished trip is listed, and a new one can be started");
    await ctx.setGeolocation({latitude:13.7466, longitude:100.5393});
  }

  // offline: the service worker should already have saved the app
  // (the app only registers its service worker on https, so register it by hand on localhost)
  await page.evaluate(() => Promise.race([navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready), new Promise(r => setTimeout(r, 15000))]));
  await page.reload(); await page.waitForTimeout(4000);
  // save Bangkok for offline, then check its places still list with no signal
  await page.goto(BASE + "#tools/offline"); await page.waitForTimeout(1500);
  const pack = await page.evaluate(async () => { try { const p = await savePack(THAI_DESTS.find(c => c[0] === "Bangkok")); return {files:p.files, photos:p.photos, mb:+(p.bytes / 1e6).toFixed(1)}; } catch(e){ return {err:e.message}; } });
  ok(pack.files > 20, "saving Bangkok for offline " + JSON.stringify(pack));
  if (!pack.photos) console.log("SKIP landmark photos: Wikimedia isn't reachable from this machine");
  // Translator: download the Indonesian offline pack (Mozilla's model, run on the phone) with signal, to use it with none below
  await page.goto(BASE + "#tools/translate"); await page.waitForTimeout(1200);
  await page.selectOption("#tr-lang", "id"); await page.waitForTimeout(800);
  await page.waitForFunction(() => document.querySelector("#lp-get"), null, {timeout:8000}).catch(() => {});
  ok(await page.evaluate(() => /Translate anything with no signal/.test(document.querySelector("#lp-box").textContent) && /\d+ MB/.test(document.querySelector("#lp-box").textContent)), "the translator offers the Indonesian offline pack with its size");
  await page.click("#lp-get");
  await page.waitForFunction(() => /pack saved/.test(document.querySelector("#lp-box").textContent), null, {timeout:90000}).catch(() => {});
  ok(await page.evaluate(() => /Indonesian pack saved/.test(document.querySelector("#lp-box").textContent) && !!document.querySelector("#lp-del") && document.documentElement.scrollWidth <= 393), "the Indonesian pack downloads and shows as saved");
  await page.evaluate(() => { trState.lang = null; });          // back to the country's language (Thai) for the checks below
  await ctx.setOffline(true);
  await page.goto(BASE + "#gaffs", {timeout:15000}).catch(() => {}); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => !!document.querySelector("#tabs a")), "app still opens offline");
  await page.evaluate(() => { Places.cache.clear(); Places.byId.clear(); });     // forget what's in memory, so the lists must come from the saved city
  await page.goto(BASE + "#munch", {timeout:15000}).catch(() => {}); await page.waitForTimeout(4000);
  ok(await page.evaluate(() => document.querySelectorAll("#pageview .card[data-open]").length > 5), "Bangkok food places list offline from the saved city");
  // the Translator's phrase lists were saved when the app was first opened: checked phrases work with no signal
  await page.evaluate(() => { for (const k in wvBooks) delete wvBooks[k]; for (const k in pfCache) pfCache[k] = null; trState.text = ""; });
  await page.goto(BASE + "#tools/translate", {timeout:15000}).catch(() => {}); await page.waitForTimeout(2500);
  await page.fill("#tr-text", ""); await page.type("#tr-text", "how do I get to the train station", {delay:5}); await page.waitForTimeout(1200);
  ok(await page.evaluate(() => /จะไป สถานีรถไฟ อย่างไร/.test((document.querySelector("#tr-book .pf-best") || {}).textContent || "")), "Wikivoyage's phrases work offline in the translator");
  // with no signal, a sentence the phrasebook doesn't have is translated on the phone by the saved pack, both ways
  const trOff = async (rev, text) => {
    await page.click(`[data-rev="${rev ? 1 : 0}"]`); await page.waitForTimeout(300);
    await page.fill("#tr-text", ""); await page.waitForTimeout(700); await page.type("#tr-text", text, {delay:3});
    await page.waitForFunction(() => trState.outFor && trState.outFor.endsWith(trState.text.trim()) && trState.status === "" || trState.status === "error", null, {timeout:45000}).catch(() => {});
    return page.evaluate(() => ({out:(document.querySelector("#tr-out .tr-text") || {}).textContent || "", note:document.querySelector("#tr-out").textContent}));
  };
  await page.evaluate(() => { trCache = {}; }); await page.selectOption("#tr-lang", "id"); await page.waitForTimeout(500);
  const off1 = await trOff(false, "My friend lost his phone on the bus.");
  ok(/kehilangan/.test(off1.out) && /offline pack/.test(off1.note), "with no signal, the Indonesian pack translates on the phone " + JSON.stringify(off1.out));
  const off2 = await trOff(true, "Kapal berangkat jam delapan pagi.");
  ok(/eight/i.test(off2.out) && /offline pack/.test(off2.note), "and back into English " + JSON.stringify(off2.out));
  ok(await page.evaluate(() => lpLoaded.size === 1 && !lpBroken), "only one direction of the pack is in memory at a time");
  await page.click('[data-rev="0"]'); await page.waitForTimeout(300);
  await page.fill("#tr-text", ""); await page.evaluate(() => { trState.text = ""; trState.lang = null; });
  await page.evaluate(() => { location.hash = "#gaffs"; }); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !lpW && !lpBroken), "leaving the Translator lets the offline engine's memory go");
  if (pack.photos){
    await page.evaluate(() => { try { localStorage.removeItem("card-photos-v1"); } catch(e){} });
    await page.goto(BASE + "#activities", {timeout:15000}).catch(() => {}); await page.waitForTimeout(4000);
    // a saved photo shows offline: on a card on screen when one of the saved places is listed, otherwise straight from the saved city
    // (when Wikimedia only lets a few photos through, none of them may be among the cards on screen)
    const shown = await page.evaluate(async () => {
      const onCard = [...document.querySelectorAll("#pageview .card .ph img")].some(i => i.complete && i.naturalWidth > 0 && /wikimedia/.test(i.src));
      if (onCard) return "card";
      // only cards on screen (or just below it) load their photo, so a saved place further down the list doesn't count
      const listed = [...document.querySelectorAll("#pageview .card[data-open]")].some(c => PACK_PHOTOS.has(c.dataset.open) && c.getBoundingClientRect().top < innerHeight + 900);
      if (listed) return "listed but not shown";
      const first = [...PACK_PHOTOS.values()][0];
      const loads = await new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = first.s; });
      return loads ? "saved" : "not saved";
    });
    ok(shown === "card" || shown === "saved", `landmark photos show offline (${pack.photos} saved: ${shown})`);
  }
  await ctx.setOffline(false);

  ok(errors.length === 0, "no JavaScript errors" + (errors.length ? ":\n  " + errors.join("\n  ") : ""));
  await browser.close();
  if (server) server.close();
  console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
})();
