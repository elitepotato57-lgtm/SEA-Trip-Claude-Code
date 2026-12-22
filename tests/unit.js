// Unit tests for the app's logic, run in Node with no browser:  node tests/unit.js   (or npm run test:unit)
// The app's code files are loaded into a pretend browser by tests/load.js.
const { load } = require("./load");
const A = load();

let failed = 0, passed = 0;
function test(name, fn){
  try { fn(); passed++; console.log("PASS " + name); }
  catch (e){ failed++; console.log("FAIL " + name + "\n     " + e.message); }
}
function eq(a, b, msg){ if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || "values differ"}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); }
function ok(c, msg){ if (!c) throw new Error(msg || "expected true"); }
function near(a, b, tol, msg){ if (!(Math.abs(a - b) <= tol)) throw new Error(`${msg || "not close"}: got ${a}, wanted ${b} ± ${tol}`); }

/* ---------- memes in the games (js/memes.js) ---------- */
test("memes: 30 with captions and 16 faces with none, each with its own picture (square, small), a label and the painting it comes from", () => {
  const fs = require("fs"), path = require("path");
  eq(A.MEMES.length, 46); eq(new Set(A.MEMES.map(m => m.id)).size, 46, "no id twice"); eq(A.MEMES.filter(m => m.face).length, 16, "16 faces");
  for (const m of A.MEMES){
    ok(/^[a-z0-9]+$/.test(m.id), m.id);
    ok(m.n && m.n.length <= 18, "label " + m.id); ok(m.face ? !m.t && !m.b : m.t || m.b, "caption, or none on a face: " + m.id);
    ok((m.t + " " + m.b).length <= 34, "caption fits: " + m.id);
    ok(/ · .+\d{4}s?$/.test(m.art), "painting, painter and year: " + m.id);
    const f = path.join(__dirname, "..", A.mmSrc(m)), b = fs.readFileSync(f);
    ok(b[0] === 0xFF && b[1] === 0xD8, "a JPEG: " + m.id); ok(b.length < 60000, "small: " + m.id);
    // the size is in the JPEG's frame header
    let i = 2, w = 0, h = 0;
    while (i < b.length){ const mk = b[i + 1], len = b.readUInt16BE(i + 2); if (mk >= 0xC0 && mk <= 0xC2){ h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; } i += 2 + len; }
    eq([w, h], [400, 400], "square 400 px: " + m.id);
  }
  // every picture in img/memes is one of them (nothing left over)
  eq(fs.readdirSync(path.join(__dirname, "..", "img", "memes")).sort(), A.MEMES.map(m => m.id + ".jpg").sort());
});
test("memes: only ones newer than what's been seen pop up, never your own, never twice", () => {
  const seen = {}, id = A.MEMES[0].id, id2 = A.MEMES[1].id;
  eq(A.mmFresh(seen, {a:{m:id, t:5}, me:{m:id, t:6}}, "me").map(x => x.u + ":" + x.m.id), ["a:" + id], "new: a's, not mine");
  eq(seen, {a:5, me:6});
  eq(A.mmFresh(seen, {a:{m:id, t:5}, me:{m:id, t:6}}, "me").length, 0, "the same again: nothing");
  eq(A.mmFresh(seen, {a:{m:id2, t:9}}, "me").map(x => x.m.id), [id2], "a newer one");
  eq(A.mmFresh(seen, {a:{m:id2, t:7}, b:{m:"nope", t:10}, c:{m:id}, d:null}, "me").length, 0, "older, unknown, no time, nothing");
  eq(A.mmFresh({}, null, "me"), []);
});

/* ---------- text ---------- */
test("search folding drops accents, case and punctuation", () => {
  eq(A.foldText("Café Déjà Vu!"), "cafe deja vu");
  eq(A.foldText("  Khao   San  Rd. "), "khao san rd");
});
test("HTML escaping", () => eq(A.esc(`<a href="x">&'</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;"));

/* ---------- Thai to English letters ---------- */
test("road names come out in road-sign spelling", () => {
  eq(A.thaiRom.text("ถนนราชวิถี"), "Thanon Ratchawithi");
  eq(A.thaiRom.text("ถนนสุขุมวิท ซอย 11"), "Thanon Sukhumvit Soi 11");
});
test("well-known places use their usual English names", () => {
  eq(A.thaiRom.text("เชียงใหม่"), "Chiang Mai");
  eq(A.thaiRom.text("กรุงเทพมหานคร"), "Bangkok");
});
test("say-it-like-it-looks style for phrases", () => {
  eq(A.thaiRom.text("สวัสดีครับ", "easy"), "sa-wat-dee-krap");
  eq(A.thaiRom.text("ขอบคุณ", "easy"), "kawp-kun");
});
test("English text is left alone", () => {
  ok(!A.thaiRom.has("Khao San Road"));
  eq(A.thaiRom.text("7-Eleven"), "7-Eleven");
});

/* ---------- opening hours ---------- */
// days: 0 = Monday ... 6 = Sunday; min = minutes after midnight (Thai time)
test("open past midnight counts as open the next early morning", () => {
  const h = "Mo-Su 10:00-03:00";
  eq(A.ohState(h, {day:1, min:23 * 60}).open, true, "Tue 23:00");
  eq(A.ohState(h, {day:2, min:2 * 60}).open, true, "Wed 02:00 (still Tuesday night)");
  eq(A.ohState(h, {day:2, min:5 * 60}).open, false, "Wed 05:00");
  ok(/03:00/.test(A.ohState(h, {day:1, min:23 * 60}).text), "says when it closes");
});
test("24/7 and day-specific rules", () => {
  eq(A.ohState("24/7", {day:3, min:400}).open, true);
  const h = "Mo-Fr 08:00-17:00; Sa 09:00-12:00; Su off";
  eq(A.ohState(h, {day:5, min:10 * 60}).open, true, "Sat 10:00");
  eq(A.ohState(h, {day:5, min:13 * 60}).open, false, "Sat 13:00");
  eq(A.ohState(h, {day:6, min:10 * 60}).open, false, "Sun closed");
});
test("hours it can't read are ignored rather than guessed", () => {
  eq(A.ohParse("sunrise-sunset"), null);
  eq(A.ohParse(""), null);
});

/* ---------- distance and map tiles ---------- */
test("Bangkok to Chiang Mai is about 580 km in a straight line", () => {
  near(A.dist({lat:13.7563, lng:100.5018}, {lat:18.7883, lng:98.9853}), 582, 5);
});
test("map tile maths round-trips", () => {
  for (const z of [6, 11, 14]){
    const x = A.lng2tile(100.5, z), y = A.lat2tile(13.75, z);
    eq(A.lng2tile(A.tile2lng(x, z) + 1e-9, z), x, "x at z" + z);
    eq(A.lat2tile(A.tile2lat(y, z) - 1e-9, z), y, "y at z" + z);
  }
});

/* ---------- money ---------- */
test("baht shows with pounds alongside", () => {
  ok(/^฿250/.test(A.money(250, "THB")), A.money(250, "THB"));
  ok(/£\d/.test(A.thbGBP(250)), A.thbGBP(250));
});

/* ---------- journey planner ---------- */
test("Bangkok to Chiang Mai has options, and none is beaten on both time and price", () => {
  const trips = A.planTrips(A.HUB.bkk, A.HUB.cnx);
  ok(trips.length >= 1, "at least one way to get there");
  for (const t of trips){
    ok(t.dmin > 0 && t.dmax >= t.dmin, "sensible journey time");
    ok(t.legs.length >= 1, "has legs");
  }
  for (const a of trips) for (const b of trips){
    if (a === b || a.unpriced || b.unpriced) continue;
    ok(!(b.mid < a.mid && b.pmax < a.pmin), "one option is strictly worse than another and should have been hidden");
  }
});
test("no trip from a place to itself", () => eq(A.planTrips(A.HUB.bkk, A.HUB.bkk), []));
test("the planner reaches every country on the map, quickly, and long trips list every leg", () => {
  const pairs = [["pai", "hoian"], ["bkk", "lpq"], ["rep", "sgn"], ["sin", "ubud"], ["vte", "han"], ["kohrong", "dondet"], ["huayxai", "sapa"], ["phuket", "pqc"], ["kampot", "catba"], ["gilit", "dalat"]];
  const out = [];
  for (const [a, b] of pairs){
    const t0 = Date.now(), trips = A.planTrips(A.hubNode(a), A.hubNode(b)), ms = Date.now() - t0;
    ok(trips.length > 0, `${a} to ${b}: no journey`); ok(ms < 1500, `${a} to ${b} took ${ms} ms`);
    if (trips[0]){ const t = trips[0]; eq(t.legs[0].from, a); eq(t.legs[t.legs.length - 1].to, b); out.push(`${a}>${b} ${t.legs.length} legs ${ms}ms`); }
  }
  // the Thailand–Cambodia land border is closed (2026): no bus or train across it
  ok(!A.planTrips(A.hubNode("bkk"), A.hubNode("rep")).some(t => t.legs.some(L => L.o.mode !== "Flight" && ["bkk","rep"].includes(L.from) && ["bkk","rep"].includes(L.to))), "no land link Bangkok–Siem Reap");
  console.log("     " + out.join(", "));
});

/* ---------- list filters ---------- */
test("rating filter: 4+ keeps 4.5 stars, drops 3.5 and unrated", () => {
  ok(A.passRating({r:9}, 4));          // ratings are stored out of 10
  ok(!A.passRating({r:7}, 4));
  ok(!A.passRating({}, 4));
  ok(A.passRating({}, 0), "no filter keeps everything");
});

/* ---------- Design Lab look codes ---------- */
test("a look code round-trips", () => {
  A.S.design = {on:true, cols:{stay:"#FF6B57", food:"#2ECC71"}, accent:"#14B8A6", ts:1.1, layout:"side", fontHead:"fraunces"};
  const back = A.labImport(A.labExport());
  eq(back, {cols:{stay:"#FF6B57", food:"#2ECC71"}, accent:"#14B8A6", fontHead:"fraunces", layout:"side", ts:1.1});
});
test("a pasted look code can't sneak in odd values", () => {
  const d = A.labImport('SEALOOK:{"cols":{"stay":"red;}body{display:none","food":"#123456"},"accent":"url(x)","fontBody":"<script>","ts":99,"evil":1,"app":{"bg":"#000000"}}');
  eq(d, {cols:{food:"#123456"}, ts:1.35}, "only the safe parts survive, numbers are clamped, half-set app colours are dropped");
  eq(A.labImport("not a code"), null);
  eq(A.labImport("[1,2]"), null);
});
test("colour maths", () => {
  eq(A.cmix("#000000", "#ffffff", .5), "#808080");
  ok(A.clum("#ffffff") > .99 && A.clum("#000000") < .01);
  eq(A.asHex("#abc"), "#aabbcc");
});
test("map colour choices reach the right map layers", () => {
  A.S.design = {on:true, map:{water:"#112233", labels:"#EEEEEE"}};
  const p = A.labMapPaint();
  eq(p.water["fill-color"], "#112233");
  ok(p.place_city && p.place_city["text-color"] === "#EEEEEE", "city names recoloured");
  ok(!p.background, "land untouched when not chosen");
  A.S.design = {on:true};
});

/* ---------- food types and price estimates ---------- */
const P = (o) => Object.assign({g:"food", k:"restaurant", n:"Somewhere"}, o);
test("food type from the cuisine tag, the brand, or words in the name", () => {
  eq(A.foodType(P({cu:["noodle"]})), "Noodles");
  eq(A.foodType(P({n:"KFC Silom", br:"KFC", k:"fastfood"})), "Fried chicken");
  eq(A.foodType(P({n:"ร้านส้มตำป้าแดง"})), "Isaan & som tam");
  eq(A.foodType(P({n:"หมูกระทะ ชาบู"})), "BBQ & hotpot");
  eq(A.foodType(P({n:"Mama's Pizzeria"})), "Pizza & Italian");
  eq(A.foodType(P({n:"ร้านลุงชัย"})), "Thai", "a Thai-only name");
  eq(A.foodType(P({n:"Joe's", k:"cafe"})), "Café & coffee", "falls back on the kind of place");
});
test("every food place gets a price estimate, labelled as one", () => {
  const e = A.estPrice(P({cu:["noodle"]}));
  ok(e.est && e.cur === "THB" && e.lo < e.hi, JSON.stringify(e));
  eq(A.estText(e), "est. ฿50–120");
  ok(/^£\d+–\d+$|^<£1/.test(A.estGBP(e)), A.estGBP(e));
});
test("researched prices beat estimates", () => {
  const it = P({p:[500, 500], cur:"THB", cu:["noodle"]});
  eq(A.priceInfo(it).est, false);
  eq(A.priceBand(it), 3, "฿500 a head is £££ for food");
});
test("price bands per section", () => {
  eq(A.priceBand({g:"do", k:"temple", n:"Wat"}), 0, "temples are usually free");
  eq(A.priceBand({g:"do", k:"cooking", n:"Class"}), 2);
  eq(A.priceBand({g:"stay", k:"hostel", n:"Dorms"}), 1);
  eq(A.priceBand({g:"stay", k:"hotel", n:"Grand", st:5}), 3);
  eq(A.priceBand({g:"do", k:"tour", n:"Tours R Us"}), null, "too varied to guess");
});
test("known ratings: researched first, then Google ones kept on the phone", () => {
  eq(A.knownRating({r:8.6}), 8.6);
  A.G_RATINGS.set("o:1", 4.4);
  eq(A.knownRating({id:"o:1"}), 8.8);
  eq(A.knownRating({id:"o:2"}), null);
});

/* ---------- backup files ---------- */
test("a backup file is recognised and summarised", () => {
  const o = {app:"sea-trip", v:1, made:"2026-11-12T10:00:00Z", state:{saved:{a:{}, b:{}}, budget:{items:[{a:1}]}}, docs:[{}, {}, {}]};
  eq(A.readBackup(o), {saved:2, spend:1, docs:3, made:"2026-11-12T10:00:00Z"});
  eq(A.readBackup({app:"something-else", state:{}}), null);
  eq(A.readBackup(null), null);
});
/* ---------- Documents: naming and sorting ---------- */
test("a boarding pass goes in Flights, named by its airports and date", () => {
  const c = A.classifyDoc("AirAsia BOARDING PASS\nPassenger MR SMITH/JOHN\nFlight FD 3436  Gate 12  Seat 14A\nDMK Bangkok Don Mueang  to  CNX Chiang Mai\nDeparture 02 Dec 2026 07:15  Boarding time 06:35", "boardingpass.pdf");
  eq(c.section, "flight"); eq(c.name, "Boarding pass · John Smith · DMK → CNX, 2 Dec"); eq(c.date, "2026-12-02");
});
test("documents: each ticket says what it is and whose it is, and flights group by journey", () => {
  const a = A.classifyDoc("BOARDING PASS British Airways MURPHY/DYLAN MR From LHR To BKK Flight BA9 26 Nov 2026 Gate 22 Seat 34A", "IMG_1.jpg");
  const b = A.classifyDoc("BOARDING PASS British Airways JONES/SAM MR From LHR To BKK Flight BA9 26 Nov 2026 Gate 22 Seat 34B", "IMG_2.jpg");
  const c = A.classifyDoc("Booking confirmation AirAsia Passenger: Sam Jones Flight FD 3014 HKT Phuket to REP Siem Reap 12 Dec 2026 booking reference ABC123", "x.pdf");
  eq([a.name, b.name, c.name], ["Boarding pass · Dylan Murphy · LHR → BKK, 26 Nov", "Boarding pass · Sam Jones · LHR → BKK, 26 Nov", "Booking confirmation · Sam Jones · HKT → REP, 12 Dec"]);
  const g = A.docTrips({id:"flight"}, [{trip:c.trip, date:c.date}, {trip:a.trip, date:a.date}, {trip:b.trip, date:b.date}]);
  eq(g.map(([t, ds]) => [t, ds.length]), [["LHR → BKK, 26 Nov", 2], ["HKT → REP, 12 Dec", 1]]);
});
test("a Booking.com confirmation goes in Accommodation, named after the hostel", () => {
  const c = A.classifyDoc("Booking.com\nYour booking is confirmed\nLub d Bangkok Siam Hostel\nCheck-in Sat 28 Nov 2026 from 14:00\nCheck-out Mon 30 Nov 2026\n2 nights, 1 room type: Bed in 8-Bed Dormitory", "Booking confirmation.pdf");
  eq(c.section, "stay"); eq(c.name, "Lub d Bangkok Siam Hostel, 28 Nov");
});
test("the TDAC goes in TDAC and visas", () => {
  const c = A.classifyDoc("Thailand Digital Arrival Card (TDAC)\nArrival date 27/11/2026\nNationality UNITED KINGDOM", "IMG_2041.PNG");
  eq(c.section, "entry"); eq(c.name, "TDAC arrival card, 27 Nov");
});
test("insurance, a 12Go bus ticket and a ferry ticket", () => {
  eq(A.classifyDoc("SafetyWing Nomad Insurance\nCertificate of cover\nPolicy number 123456", "cert.pdf").name, "Travel insurance (SafetyWing)");
  const bus = A.classifyDoc("12Go e-ticket\nGreen Bus Thailand\nChiang Mai Arcade Bus Terminal 2 to Pai\n5 Dec 2026 08:30 Minivan", "ticket.pdf");
  eq(bus.section, "bus"); eq(bus.name, "E-ticket · Chiang Mai → Pai, 5 Dec");
  const ferry = A.classifyDoc("Lomprayah High Speed Catamaran\nKoh Tao Mae Haad Pier to Koh Phangan Thong Sala Pier\n12 Dec 2026", "lomprayah.pdf");
  eq(ferry.section, "ferry"); eq(ferry.name, "Ferry ticket · Koh Tao → Koh Phangan, 12 Dec");
});
test("documents: a real-looking TDAC goes in TDAC and visas with the person's name, even though it lists a flight, airport and hotel", () => {
  const tdac = `THAILAND DIGITAL ARRIVAL CARD\nArrival Card No. TDAC2611ABCD\nPersonal Information\nFamily Name MURPHY\nFirst Name DYLAN\nPassport No. 123456789\nNationality GBR\nDate of Birth 01/01/2000\nTravel Information\nArrival Date 27/11/2026\nCountry/Territory where you Boarded UNITED KINGDOM\nMode of Travel AIR\nMode of Transport COMMERCIAL FLIGHT\nFlight No./Vehicle No. TG917\nDeparture Date 26/11/2026\nAccommodation HOTEL Lub d Bangkok Siam\nBKK Suvarnabhumi Airport`;
  const c = A.classifyDoc(tdac, "Screenshot 2026-11-24.png");
  eq([c.section, c.name], ["entry", "TDAC arrival card · Dylan Murphy, 27 Nov"]);
  const visa = A.classifyDoc("Kingdom of Cambodia e-Visa\nSurname: JONES Given Names: SAM\nVisa Type: Tourist (T)\nFlight details PG 931 BKK to PNH 05 Jan 2027", "evisa.pdf");
  eq([visa.section, visa.name], ["entry", "Visa · Sam Jones, 5 Jan"]);
  const ins = A.classifyDoc("Certificate of insurance\nPolicy number TRV-99881\nCover for flight delays and missed departure\nAirline strike cover", "policy.pdf");
  eq(ins.section, "insurance");
});
test("documents: e-tickets and boarding passes carry the person's name, from passenger tables, titles or names the app knows", () => {
  const aa = A.classifyDoc("AirAsia\nE-TICKET / ITINERARY\nBooking number Q7ZK2P\nGuest details\n1. MR DYLAN MURPHY\nFlight FD 3014 Depart DMK 26 Dec 2026 10:20 Arrive CNX", "itinerary.pdf");
  eq([aa.section, aa.person, aa.name], ["flight", "Dylan Murphy", "E-ticket · Dylan Murphy · DMK → CNX, 26 Dec"]);
  const grp = A.classifyDoc("E-ticket receipt\nPassengers\nMURPHY/DYLAN MR\nJONES/SAM MR\nWILSON/BEN MR\nTG 917 LHR BKK 26 Nov 2026", "eticket.pdf");
  eq(grp.person, "Dylan Murphy, Sam Jones +1");
  const P = load(); P.S.friends.name = "Dylan"; P.S.friends.list = {u1:{n:"Tommy"}, u2:{n:"Ben"}};
  const k = P.classifyDoc("12Go e-ticket\nGreen Bus Thailand\nTraveller: tommy\nChiang Mai to Pai\n5 Dec 2026 08:30", "t.pdf");
  eq(k.person, "Tommy", "a friend's name the app knows");
  eq(P.classifyDoc("12Go e-ticket Green Bus Thailand Chiang Mai to Pai 5 Dec 2026 Samui", "t.pdf").person, "", "no false match inside another word");
});
test("documents: sorting again fixes the section and name, but never one you moved or renamed yourself", () => {
  const tdac = "Thailand Digital Arrival Card\nFamily Name MURPHY First Name DYLAN\nFlight No. TG917 Arrival Date 27/11/2026";
  const d = {text:tdac, file:"x.png", section:"flight", name:"Flight, 27 Nov"};
  ok(A.resortDoc(d)); eq([d.section, d.name], ["entry", "TDAC arrival card · Dylan Murphy, 27 Nov"]);
  ok(!A.resortDoc(d), "sorting twice changes nothing");
  const mine = {text:tdac, file:"x.png", section:"other", name:"My TDAC", own:true, ownSec:true, date:"2026-11-27"};
  ok(!A.resortDoc(mine)); eq([mine.section, mine.name], ["other", "My TDAC"]);
});

test("a photo with no useful text keeps a tidy version of its file name", () => {
  const c = A.classifyDoc("", "my_holiday-photo.JPG");
  eq(c.section, "other"); eq(c.name, "my holiday photo");
});
test("dates in different formats", () => {
  eq(A.docDate("Departs Dec 3, 2026"), "2026-12-03");
  eq(A.docDate("on 2026-12-04"), "2026-12-04");
  eq(A.docDate("Date: 05.12.2026"), "2026-12-05");
  eq(A.docDate("no date here 99/99/9999"), null);
});

/* ---------- Camera translator ---------- */
test("the lines Google reads off a photo are cleaned up", () => {
  eq(A.visionLines({textAnnotations:[{description:"ข้าวผัดกุ้ง\n\n  Pad   Thai \n120\nข้าวผัดกุ้ง\n"}]}), ["ข้าวผัดกุ้ง", "Pad Thai"], "blank lines, prices on their own and repeats go");
  eq(A.visionLines({}), []);
  ok(A.hasThai("ข้าว") && !A.hasThai("rice"));
});
test("the camera allowance counts up and stops at the daily limit", () => {
  const before = A.gUse().vision || 0;
  ok(A.gAllow("vision"));
  A.gSpend("vision"); eq(A.gUse().vision, before + 1);
});

/* ---------- questions in the map search ---------- */
test("questions are understood", () => {
  const p = q => { const a = A.parseAsk(q); return a && [a.kind, a.ess || a.move || a.ft || (a.kinds || []).join("+") || null, a.cheap, a.best, a.open, a.maxKm]; };
  eq(p("where's the nearest toilet"), ["ess", "toilet", false, false, false, 25]);
  eq(p("what's the best cheap restaurant near me"), ["food", null, true, true, false, 5]);
  eq(p("what's a good activity to do today that isn't too far"), ["do", null, false, true, true, 5]);
  eq(p("cheap noodles within walking distance"), ["food", "Noodles", true, false, false, 1.5]);
  eq(p("thai massage nearby"), ["do", "massage", false, false, false, 5], "Thai massage isn't food");
  eq(p("is there an ATM near here"), ["ess", "atm", false, false, false, 5]);
  eq(p("where's the pier"), ["move", "ferry", false, false, false, 10]);
  eq(p("cheapest hostel"), ["stay", "hostel", true, false, false, 10]);
  eq(p("purple monkey dishwasher"), null);
});
test("place names aren't mistaken for questions", () => {
  eq(A.askOffer("Wat Pho"), null);
  eq(A.askOffer("Khao San Road"), null);
  ok(A.askOffer("atm") && !A.askOffer("atm").first, "a plain category word gets an answer row after the place matches");
  ok(A.askOffer("where can I get a drink?").first, "a question gets the answer row first");
});

/* ---------- Indonesia ---------- */
test("all of Indonesia is covered (Sumatra, Java, Bali, Lombok, Flores, Sulawesi, Papua) and Bangkok's neighbours aren't mixed up", () => {
  ok(A.inPlaceDb(-2.9888, 104.7569), "Palembang");
  ok(A.inPlaceDb(-8.5069, 115.2625), "Ubud");
  ok(A.inPlaceDb(-8.3515, 116.0383), "Gili Trawangan");
  ok(A.inPlaceDb(13.7563, 100.5018), "Bangkok");
  for (const [n, lat, lng] of [["Jakarta", -6.2, 106.85], ["Yogyakarta", -7.8013, 110.3647], ["Labuan Bajo", -8.496, 119.8936], ["Komodo island", -8.55, 119.48],
    ["Makassar", -5.1343, 119.4124], ["Raja Ampat", -0.4211, 130.823], ["Pulau Weh", 5.8706, 95.2581], ["Batam", 1.1, 104.04]]) eq(A.placeDbCc(lat, lng), "ID", n);
  ok(A.PLACE_DESTS.some(c => c[0] === "Palembang") && A.PLACE_DESTS.some(c => c[0] === "Gili Air"));
});
test("Indonesian food types, including Palembang's pempek", () => {
  const P = o => Object.assign({g:"food", k:"restaurant", cc:"ID", lng:104.7, lat:-3}, o);
  eq(A.foodType(P({n:"Pempek Candy"})), "Pempek");
  eq(A.foodType(P({n:"Rumah Makan Padang Sederhana"})), "Padang food");
  eq(A.foodType(P({n:"Warung Bakso Pak Kumis"})), "Noodles");
  eq(A.foodType(P({n:"Warung Makan Bu Siti"})), "Indonesian");
  eq(A.foodType(P({cu:["regional"], n:"RM X"})), "Indonesian", "regional food in Indonesia is Indonesian, not Thai");
  eq(A.foodType({g:"food", k:"restaurant", cc:"TH", cu:["regional"], n:"Y"}), "Thai");
});
test("Indonesian estimates are in rupiah, and dearer in Bali than Sumatra", () => {
  const w = {g:"food", k:"restaurant", cc:"ID", n:"Warung Makan", lng:104.7, lat:-3};
  const b = {g:"food", k:"restaurant", cc:"ID", n:"Warung Makan", lng:115.26, lat:-8.5};
  eq(A.estText(A.estPrice(w)), "est. Rp 15,000–40,000");
  ok(A.estPrice(b).lo > A.estPrice(w).lo, "Bali costs more");
  eq(A.estPrice({g:"food", k:"fastfood", cc:"ID", n:"KFC", br:"KFC", lng:104.7, lat:-3}).cur, "IDR", "global chains use Indonesian prices");
  eq(A.priceBand(w), 1);
  ok(/Rp/.test(A.bandLabels("food", "ID")[1]) && /฿150/.test(A.bandLabels("food", "TH")[1]));
});

/* ---------- Indonesia: the hand-researched layer ---------- */
const ID_DESTS = A.D.cities.filter(c => A.ccAt(c[1], c[2]) === "ID").map(c => c[0]);
// the 17 that have the hand-researched layer (researched gaffs, munch spots and activities); the rest, added with the whole
// country in Nov 2026, have Cambodia/Vietnam-level coverage: places database, note, photo and journey planner
const ID_RESEARCHED = ["Bandar Lampung", "Palembang", "Bengkulu", "Krui", "Pagar Alam", "Ubud", "Canggu", "Seminyak", "Uluwatu", "Sanur", "Amed", "Nusa Penida",
  "Kuta Lombok", "Senggigi", "Gili Trawangan", "Gili Air", "Senaru"];
test("all 35 Indonesian destinations are in the trip data", () => {
  eq(ID_DESTS.length, 35, ID_DESTS.join(", "));
  ok(ID_RESEARCHED.every(d => ID_DESTS.includes(d)));
});
test("every Indonesian destination has researched places, Bali and Lombok several of each kind", () => {
  const small = new Set(["Senaru", "Krui", "Pagar Alam"]);      // little exists there (or online) beyond a few stays and sights
  for (const d of ID_RESEARCHED){
    const here = A.D.places.filter(p => p.cc === "ID" && p.city === d);
    ok(here.length >= 5, `${d}: only ${here.length} researched places`);
    ok(here.some(p => p.c === "gaff") && here.some(p => p.c === "cool"), `${d}: needs a gaff and an activity`);
    if (!small.has(d)) ok(here.some(p => p.c === "munch"), `${d}: needs somewhere to eat`);
  }
});
test("researched Indonesian places carry sources, sensible money and pins inside the covered area", () => {
  const id = A.D.places.filter(p => p.cc === "ID");
  ok(id.length >= 250, `only ${id.length}`);
  for (const p of id){
    if (p.verified) ok(p.src.length > 0 && p.src.every(s => /^https:\/\//.test(s[1])), `${p.id}: a researched place needs https sources`);
    if (p.p){ ok(["IDR", "GBP", "USD", "EUR"].includes(p.cur), `${p.id}: currency ${p.cur}`); ok(p.p.every(x => x > 0) && (p.p.length < 2 || p.p[1] >= p.p[0]), `${p.id}: price range`); }
    ok(A.inPlaceDb(p.lat, p.lng), `${p.id}: pin ${p.lat},${p.lng} is outside the places database`);
    ok(p.chk && p.t && p.t.length, `${p.id}: shape`);
  }
  eq(new Set(A.D.places.map(p => p.id)).size, A.D.places.length, "ids are unique");
});
test("every researched price has a currency the app can convert, and a source", () => {
  for (const p of A.D.places) if (p.verified && p.p && p.p.length){
    ok(p.cur && A.D.rates[p.cur], `${p.id}: currency ${p.cur} has no rate`);
    ok(p.src && p.src.some(s => /^https:\/\//.test(s[1])), `${p.id}: a price needs a source`);
  }
  const hw = A.D.places.find(p => p.cur === "EUR" && p.cc === "TH");      // a Hostelworld price, listed in euros, shows in baht
  if (hw) ok(/^฿/.test(A.itemLocal(hw)), A.itemLocal(hw));
});
test("Indonesian researched prices show in rupiah first, pounds alongside", () => {
  const ibuOka = A.D.places.find(p => p.id === "m-ubd-ibuoka");
  ok(/^Rp ?25,000/.test(A.itemLocal(ibuOka)), A.itemLocal(ibuOka));
  ok(/^£/.test(A.gbpRange(ibuOka.p, ibuOka.cur)));
  const camp = A.D.places.find(p => p.id === "g-kru-ksc");      // priced in pounds by the camp, shown in rupiah
  ok(/^Rp/.test(A.itemLocal(camp)), A.itemLocal(camp));
});
test("every Indonesian destination has its own photo with a credit", () => {
  const fs = require("fs"), path = require("path");
  for (const d of ID_DESTS){
    const f = A.DEST_IMG[d]; ok(f, `${d}: no photo`);
    ok(fs.existsSync(path.join(__dirname, "..", f)), `${f} is missing`);
    ok(A.PHOTO_CREDITS.some(c => c[3].includes("commons.wikimedia.org")), "credits point at Wikimedia Commons");
  }
  const credits = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "img", "credits.json"), "utf8"));
  for (const d of ID_DESTS){ const k = A.DEST_IMG[d].replace("img/", ""); ok(credits[k] && credits[k].lic && credits[k].by, `${k}: credit`); }
});

/* ---------- Indonesia: journey planner ---------- */
test("every leg joins real hubs and stations and has a time; priced legs have a currency", () => {
  for (const e of A.D.net.edges){
    ok(A.HUB[e.a] && A.HUB[e.b], `${e.a}–${e.b}: unknown hub`);
    for (const s of [e.da, e.db]) ok(!s || A.D.net.stations[s], `${e.a}–${e.b}: unknown station ${s}`);
    ok(e.dur[0] > 0 && e.dur[1] >= e.dur[0], `${e.a}–${e.b}: time`);
    if (e.p) ok(A.D.rates[e.cur], `${e.a}–${e.b}: currency ${e.cur}`);
    if (e.verified) ok(e.src.length > 0, `${e.a}–${e.b}: a checked leg needs a source`);
  }
});
test("every Indonesian destination can be reached from Bali airport and from Bangkok", () => {
  const hubFor = d => Object.values(A.HUB).find(h => h.n === d);
  for (const d of ID_DESTS){
    const h = hubFor(d); ok(h, `${d}: no hub`);
    ok(A.planTrips(A.hubNode("dps"), A.hubNode(h.id)).length > 0, `Bali airport to ${d}`);
  }
  ok(A.planTrips(A.hubNode("bkk"), A.hubNode("ubud")).length > 0, "Bangkok to Ubud");
  ok(A.planTrips(A.hubNode("bkk"), A.hubNode("plm")).length > 0, "Bangkok to Palembang");
});
test("Ubud to Gili Trawangan: taxi to Padang Bai, then the fast boat, totalled in rupiah", () => {
  const trips = A.planTrips(A.hubNode("ubud"), A.hubNode("gilit"));
  const t = trips.find(x => x.legs.some(L => L.from === "padangbai" && L.to === "gilit"));
  ok(t, "a Padang Bai fast-boat option");
  eq(A.tripCur(t), "IDR");
  ok(/^Rp/.test(A.tripFrom(t)), A.tripFrom(t));
  eq(A.tripCur(A.planTrips(A.hubNode("bkk"), A.hubNode("ubud"))[0]), "THB", "a trip from Bangkok totals in baht");
});
test("taxi hops between Indonesian hubs suggest Grab or Gojek and rupiah", () => {
  const hop = A.LEGS.find(o => (o.a === "ubud" && o.b === "canggu") || (o.a === "canggu" && o.b === "ubud"));
  ok(hop && /Gojek/.test(hop.op) && hop.cur === "IDR", JSON.stringify(hop));
  const th = A.LEGS.find(o => o.mode === "Taxi" && !o.src.length && A.nodeCc(A.HUB[o.a]) === "TH");
  ok(th && /Bolt/.test(th.op) && th.cur === "THB");
});
test("a searched place on Gili Meno or Nusa Penida links to its island, not the mainland", () => {
  const meno = A.connectors({n:"Gili Meno", lat:-8.35, lng:116.058}, "@x");
  eq(meno.length, 1); eq(meno[0].b, "gilit");
  const kelingking = A.connectors({n:"Kelingking", lat:-8.75, lng:115.474}, "@x");
  eq(kelingking.map(l => l.b), ["penida"]);
});

/* ---------- maximum-price filter (one rule for the map and the lists) ---------- */
test("a maximum price never lets an unknown price through, and checks estimates in their own currency", () => {
  A.ui.pf.munch = A.newPF(); eq(A.setPF("munch", 2), "");
  const unknown = {c:"munch", g:"food", k:"restaurant", cc:"TH", n:"Somewhere"};            // a restaurant with no food type: no estimate
  A.estPrice(unknown); unknown._ep = null;
  eq(A.pfReason(unknown, "munch"), "unknown");
  // a Sumatran warung: estimate about Rp 15,000–40,000, under £2 in rupiah (this failed before: the rupiah was read as baht)
  const warung = {c:"munch", g:"food", k:"restaurant", cc:"ID", n:"Warung Makan Bu Siti", lng:104.7, lat:-3};
  ok(A.passPF(warung, "munch"), "a cheap warung passes £2 a dish");
  ok(A.gbpOrEst(warung) < 3, "sorting by price reads rupiah as rupiah " + A.gbpOrEst(warung));
  A.ui.pf.munch = A.newPF();
  ok(A.passPF(unknown, "munch"), "with no maximum everything passes");
});
test("stays compare dorm beds with dorm beds and rooms with rooms", () => {
  A.ui.pf.gaff = A.newPF(); A.setPF("gaff", 15);
  const dorm = {c:"gaff", cur_:true, p:[300], cur:"THB", pu:"dorm bed, per night, from", t:["Hostel"]};
  const room = {c:"gaff", cur_:true, p:[300], cur:"THB", pu:"room, per night, from", t:["Guesthouse"]};
  eq(A.stayBasis(dorm), "bed"); eq(A.stayBasis(room), "room");
  ok(A.passPF(dorm, "gaff") && A.pfReason(room, "gaff") === "basis", "bed prices by default");
  A.ui.pf.gaff.basis = "room";
  ok(A.passPF(room, "gaff") && A.pfReason(dorm, "gaff") === "basis", "room prices when asked");
  A.ui.pf.gaff = A.newPF();
});
test("Free means known to be free (or usually free), never merely unpriced", () => {
  A.ui.pf.cool = A.newPF(); eq(A.setPF("cool", 0), "");
  ok(A.passPF({c:"cool", cur_:true, verified:true, cost:"Free", t:["Beaches"]}, "cool"), "a researched free beach");
  ok(A.passPF({c:"cool", g:"do", k:"beach", cc:"TH"}, "cool"), "a beach estimated as usually free");
  eq(A.pfReason({c:"cool", cur_:true, verified:true, cost:"Small entry fee (amount not listed)", t:["Views"]}, "cool"), "unknown");
  eq(A.pfReason({c:"cool", cur_:true, p:[50000], cur:"IDR", t:["Temples"]}, "cool"), "price");
  A.ui.pf.cool = A.newPF();
});
test("custom maximums are checked and converted at the app's rate", () => {
  ok(A.setPF("munch", "-3") !== "" && A.setPF("munch", "abc") !== "" && A.setPF("munch", "0") !== "", "nonsense is refused");
  ok(A.setPF("munch", "999999") !== "", "a typo of a million pounds is refused");
  eq(A.setPF("munch", "60", "THB"), "");
  near(A.ui.pf.munch.max, 60 / A.rate("THB"), 0.011);
  eq(A.setPF("munch", null), ""); eq(A.ui.pf.munch.max, null);
});

/* ---------- map counts ---------- */
test("zoomed-out transport counts follow the transport filter", () => {
  const cell = {counts:{airport:1, bus:40, taxi:300}, total:341};
  A.ui.mf.move.t = "all"; eq(A.cellWeight("move", cell, new Set()), 341);
  A.ui.mf.move.t = "airport"; eq(A.cellWeight("move", cell, new Set()), 1);
  A.ui.mf.move.t = "all";
  eq(A.cellWeight("ess", {counts:{atm:3, toilet:5}, total:8}, new Set(["toilet"])), 5);
});

/* ---------- "take me to the nearest ..." ---------- */
test("nearest-place requests are recognised in their everyday forms", () => {
  const kind = t => { const a = A.nearestIntent(t); return a ? (a.ess || a.move || (a.kinds || [])[0] || a.ft) : null; };
  eq(kind("Find me the nearest toilet."), "toilet");
  eq(kind("Where's the nearest pharmacy?"), "pharmacy");
  eq(kind("Where is the closest chemist"), "pharmacy");
  eq(kind("Bring me to the closest laundry"), "laundry");
  eq(kind("Take me to the nearest ATM"), "atm");
  eq(kind("nearest a t m"), "atm");
  eq(kind("take me to a laundromat"), "laundry");
  eq(kind("closest bus station"), "bus");
  eq(kind("take me to Wat Pho"), null, "a named place isn't a kind of place");
  eq(kind("best cheap restaurant near me"), null, "best/cheap gets a list, not one place");
  eq(kind("nearest things to do"), null, "too vague for one place");
});

/* ---------- heading ---------- */
test("compass smoothing turns the short way round past north", () => {
  A.Heading.sm = null;
  let d = A.Heading.smooth(358);
  for (let i = 0; i < 12; i++) d = A.Heading.smooth(4);
  ok(d < 6 || d > 354, "stays near north, got " + d);
  A.Heading.sm = null;
  for (let i = 0; i < 12; i++) d = A.Heading.smooth(90);
  near(d, 90, 0.5);
  A.Heading.sm = null;
});

/* ---------- booking links ---------- */
test("each leg books its own mode, in its own direction, with the date and group", () => {
  A.ui.tp.date = "2099-12-02"; A.ui.tp.people = 3;
  const f = A.go12Link("padangbai", "gilit", "Ferry");
  eq(f.url, "https://12go.asia/en/ferry/padang-bai/gili-trawangan?date=2099-12-02&people=3");
  eq(A.go12Link("gilit", "padangbai", "Ferry").url.split("?")[0], "https://12go.asia/en/ferry/gili-trawangan/padang-bai");
  eq(A.go12Link("bkk", "dps", "Flight").url.split("?")[0], "https://12go.asia/en/flights/bangkok/denpasar-airport");
  // 12Go lists no buses Koh Lanta → Krabi, so that leg opens the route's all-transport search, labelled as a search
  const l = A.go12Link("lanta", "krabi", "Minivan");
  eq(l.kind, "travel"); ok(/Search/.test(l.label));
  A.ui.tp.date = "2001-01-01"; ok(!/date=/.test(A.go12Link("padangbai", "gilit", "Ferry").url), "a past date isn't sent");
  A.ui.tp.date = ""; A.ui.tp.people = 1;
  eq(A.go12Link("padangbai", "gilit", "Ferry").url, "https://12go.asia/en/ferry/padang-bai/gili-trawangan");
});
test("multi-leg journeys get a link per leg that matches the leg", () => {
  const t = A.planTrips(A.hubNode("bkk"), A.hubNode("gilit")).find(x => x.legs.length === 3);
  ok(t, "Bangkok to Gili T in three legs");
  const urls = t.legs.map(L => (A.legBook(L) || {}).url || "");
  ok(/flights\/bangkok\/denpasar-airport/.test(urls[0]) && /\/denpasar-airport\/padang-bai/.test(urls[1]) && /ferry\/padang-bai\/gili-trawangan/.test(urls[2]), JSON.stringify(urls));
});

/* ---------- hidden tools and defaults ---------- */
test("Budget and the camera translator are hidden; Design Lab is off for a new phone", () => {
  ok(A.TOOLS.find(t => t.id === "budget").hidden && A.TOOLS.find(t => t.id === "camera").hidden);
  ok(!A.TOOLS.find(t => t.id === "wifi").hidden, "Wi-Fi finder still there");
  eq(load().S.design.on, false, "a fresh phone");
  ok(Array.isArray(A.S.budget.items), "Budget's data is kept");
});
test("the old pretend-Bangkok default is switched off once; a city someone picked is kept", () => {
  const withSaved = st => { const store = new Map([["sea-trip-app-v1", JSON.stringify(st)]]); return load(undefined, {localStorage:{getItem:k => store.has(k) ? store.get(k) : null, setItem:(k, v) => store.set(k, String(v)), removeItem:k => store.delete(k)}}); };
  eq(withSaved({testLoc:"Bangkok", country:"TH"}).S.testLoc, "off", "the old default");
  eq(withSaved({testLoc:"Krabi Town"}).S.testLoc, "Krabi Town", "a city picked on purpose");
  eq(withSaved({v:2, testLoc:"Bangkok"}).S.testLoc, "Bangkok", "Bangkok picked on purpose after the change");
  eq(withSaved({}).S.testLoc, "off", "a brand-new phone");
});

/* ---------- Cambodia ---------- */
test("Cambodia is covered nationwide, islands included, without taking over Thailand", () => {
  ok(A.inPlaceDb(11.5683, 104.9224) && A.ccAt(11.5683, 104.9224) === "KH", "Phnom Penh");
  ok(A.ccAt(13.3618, 103.859) === "KH", "Siem Reap");
  eq(A.ccAt(10.674, 103.288), "KH", "Koh Rong");
  eq(A.ccAt(10.584, 103.2955), "KH", "Koh Rong Sanloem");
  eq(A.ccAt(13.7563, 100.5018), "TH", "Bangkok");
  eq(A.ccAt(12.2436, 102.5151), "TH", "Trat, on the Thai side of the border");
  for (const d of ["Phnom Penh", "Siem Reap", "Kampot", "Kep", "Battambang", "Sihanoukville", "Koh Rong", "Koh Rong Sanloem"])
    ok(A.KH_DESTS.some(c => c[0] === d), d + " is a Cambodian destination");
});
test("Cambodian estimates are in dollars, only for kinds a source covers, never Thai baht", () => {
  const P = o => Object.assign({cc:"KH", lat:11.57, lng:104.92, n:"X"}, o);
  const r = A.estPrice(P({g:"food", k:"restaurant", n:"Some restaurant"}));
  eq([r.cur, r.lo, r.hi], ["USD", 3, 10]);
  const h = A.estPrice(P({g:"stay", k:"hostel"})); eq([h.cur, h.lo, h.hi], ["USD", 5, 10]);
  eq(A.estPrice(P({g:"stay", k:"resort"})), null, "no sourced figure for resorts: no estimate");
  eq(A.estPrice(P({g:"do", k:"museum"})), null, "no sourced figure for museums: no estimate");
  eq(A.estPrice(P({g:"food", k:"fastfood", n:"KFC", br:"KFC"})), null, "no chain prices for Cambodia");
  eq(A.foodType(P({g:"food", k:"restaurant", n:"Lok Lak Corner"})), "Khmer");
  ok(A.foodType({g:"food", k:"restaurant", cc:"TH", n:"Amok Thai"}) !== "Khmer", "Khmer food is only Khmer in Cambodia");
});
/* ---------- Translator: checked phrases first (Dylan, 14 Dec 2026) ---------- */
{
  const PB = require("../tools/phrasebooks.js");
  const best = (q, lang, rev) => { const r = A.findPhrases(q, lang, rev).best; return r ? (r.built ? r.built.say : r.e.say) : null; };
  test("phrase finder: the app's own phrasebook answers everyday phrases, however they're typed", () => {
    eq(best("where's the bathroom", "th"), "ห้องน้ำอยู่ที่ไหน");
    eq(best("Where is the toilet?", "vi"), "Nhà vệ sinh ở đâu?");
    eq(best("can I have the bill", "id"), "Minta bon");
    eq(best("Not spicy, please", "km"), "សូមកុំហឹរ");
    eq(best("is there wifi", "th"), "มีไวไฟไหม");
    eq(best("my friend has lost his phone", "th"), null);
  });
  test("phrase finder: Wikivoyage's phrasebooks add more, and fill in blanks with words or names", () => {
    for (const l of ["th", "vi", "id", "ms", "lo"]) A.wvBooks[l] = require(`../places/phrases/${l}.json`);
    for (const l of ["th", "vi", "id", "ms", "lo"]) A.pfCache[l] = null;
    eq(best("thank you very much", "th"), "ขอบคุณ[มาก]");
    const t = A.findPhrases("how much is a ticket to Chiang Mai", "th").best;
    ok(t && t.built && /^ค่าตั๋วไป Chiang Mai ราคาเท่าไร/.test(t.built.say), JSON.stringify(t && t.built));
    ok(/สาม คืน/.test(best("I'll stay for 3 nights", "th")), "3 nights in Thai words");
    eq(best("how do I get to the train station", "id"), "Bagaimana saya pergi ke stasiun kereta api?");
    eq(best("take me to the airport please", "vi"), "Vui lòng đưa tôi đến Sân bay.");
    eq(best("I want a beer", "th"), "ผม/ดิฉัน อยากได้ เบียร์.");
    // a word that isn't in the phrasebook isn't put into a phrase in English
    eq(A.findPhrases("how much is a ticket to the zxqv", "th").best, null);
  });
  test("phrase finder: typed in the other language, it finds the English", () => {
    eq(A.findPhrases("ห้องน้ำอยู่ที่ไหนครับ", "th", true).best.e.en, "Where is the toilet?");
    eq(A.findPhrases("Cảm ơn", "vi", true).best.e.en, "Thank you");
    eq(A.findPhrases("cam on", "vi", true).best.e.en, "Thank you");
    ok(!A.findPhrases("Cảm ơn", "vi", true).close.some(c => c.e.en === "Please."), "accents keep cảm ơn and làm ơn apart");
  });
  test("phrasebook builder: reads Wikivoyage's phrase lines, joins split phrases, leaves out notes and half-phrases", () => {
    const wiki = ["==Phrase list==", "===Basics===", "{{infobox|Common signs|", "; เปิด (''pèrt'') : Open", "}}",
      "; Hello. (''informal'') : สวัสดี (''sa-wat-dii'')", "; How do I get to _____ ? : จะไป _____ อย่างไร? (''jà pai _____ yàng rai'')",
      "; ...the airport? : สนามบิน (''sanăam bin'')", "==Learning more==", "; Ignored : ไม่"].join("\n");
    const out = PB.parse(wiki, "th").sections;
    eq(out.map(g => g.t), ["Basics"]);
    eq(out[0].p, [["Open", "เปิด", "pèrt"], ["Hello.", "สวัสดี", "sa-wat-dii", "informal"], ["How do I get to ___?", "จะไป ___ อย่างไร?", "jà pai ___ yàng rai"],
      ["How do I get to the airport?", "จะไป สนามบิน อย่างไร?", "jà pai sanăam bin yàng rai"]]);
    const vi = PB.parse(["==Phrase list==", "===Problems===", "; I need your help. : Tôi cần (second person pronoun) giúp. (''thoy kun yip'')",
      "; How are you? : Bạn khỏe không? (''ban kweah kohng'')"].join("\n"), "vi").sections;
    eq(vi[0].p.map(p => p[0]), ["How are you?"]);
  });
  test("phrase lists: every phrase is in the right writing, with no wiki markup left in", () => {
    const script = {th:/[\u0E00-\u0E7F]/, lo:/[\u0E80-\u0EFF]/, vi:/[a-z\u00C0-\u024F\u1E00-\u1EFF]/i, id:/[a-z]/i, ms:/[a-z]/i};
    for (const l of Object.keys(script)){
      const d = require(`../places/phrases/${l}.json`), all = d.s.flatMap(g => g.p);
      ok(all.length > (l === "lo" ? 80 : 250), l + " has " + all.length);
      ok(/^https:\/\/en\.wikivoyage\.org\/wiki\/.+_phrasebook$/.test(d.src) && d.rev > 0, l + " source");
      const bad = all.filter(p => !script[l].test(p[1]) || /[<>{}"]|''|\[\[/.test(p[0] + p[1]) || /[<>{}]|''|\[\[/.test(p[2]) || /[\u0E00-\u0EFF\u1780-\u17FF]/.test(p[0]));
      eq(bad.slice(0, 3), [], l);
    }
  });
}
// offline translation packs (js/langpack.js, lang/index.json from tools/langpacks.js)
{
  const crypto = require("crypto"), fs = require("fs"), path = require("path");
  const ix = require("../lang/index.json");
  test("offline packs: every file listed is in lang/ or vendor/bergamot/, the size and checksum match", () => {
    eq(Object.keys(ix.langs).sort(), ["id", "ms", "th", "vi"]);
    const files = [...ix.engine, ...Object.values(ix.pairs).flatMap(p => Object.values(p.files))];
    eq(files.length, 2 + 8 * 3);
    for (const f of files){
      const b = fs.readFileSync(path.join(__dirname, "..", f.p));
      eq(b.length, f.b, f.p);
      eq(crypto.createHash("sha256").update(b).digest("hex"), f.h, f.p);
    }
    for (const [l, L] of Object.entries(ix.langs)) eq(L.pairs, [`en-${l}`, `${l}-en`]);
  });
  test("offline packs: which pack a translation uses, and the size shown", () => {
    A.lpSetIndex(ix);
    eq(A.lpLangOf("en", "th"), "th"); eq(A.lpLangOf("vi", "en"), "vi"); eq(A.lpLangOf("en", "km"), null); eq(A.lpLangOf("en", "zh-CN"), null);
    eq(A.lpFiles("id").length, 2 + 6);
    ok(/^3\d MB$/.test(A.lpMB(A.lpSize("id"))) && /^5\d MB$/.test(A.lpMB(A.lpSize("th"))), A.lpMB(A.lpSize("id")) + " " + A.lpMB(A.lpSize("th")));
    eq(A.LP_NONE.km, "Khmer");
  });
  test("offline packs: the models' slips are put right", () => {
    // Thai ำ comes out as two marks; "หรือไม่" can lose its tone mark to a stray "$" or "$2" (seen in the en-th model's output)
    eq(A.mtTidy("ห้องน้ําอยู่ไหน", "th", "Where is the toilet?"), "ห้องน้ำอยู่ไหน");
    eq(A.mtTidy("มีห้องที่ถูกกว่าโดยไม่มีเครื่องปรับอากาศหรือไม$ ?", "th", "x"), "มีห้องที่ถูกกว่าโดยไม่มีเครื่องปรับอากาศหรือไม่?");
    eq(A.mtTidy("เรือจะออกเร็ว ๆ นี้หรือไม $2", "th", "x"), "เรือจะออกเร็ว ๆ นี้หรือไม่");
    eq(A.mtTidy("สิ่งนี้มีเนื้ออยู่ในนั้นหรือไม$1 $2", "th", "x"), "สิ่งนี้มีเนื้ออยู่ในนั้นหรือไม่");
    eq(A.mtTidy("ราคา $5", "th", "It costs $5"), "ราคา $5");                 // a real dollar price stays
    eq(A.mtTidy("toilet ở đâu?", "vi", "Where is the toilet?"), "Toilet ở đâu?");
    eq(A.mtTidy("ếch", "vi", "Frog"), "Ếch");
    eq(A.mtTidy("  Dimana toiletnya? ", "id", "x"), "Dimana toiletnya?");
  });
}
test("Cambodia's phrasebook, guide name and emergency numbers", () => {
  const was = A.S.country; A.S.country = "KH";
  const pb = A.phrasebook(); eq(pb.name, "Khmer"); ok(pb.list.flatMap(g => g.p).some(p => p[1] === "អរគុណ"), "thank you");
  eq(A.TOOLS.find(t => t.id === "guide").l, "Cambodia guide");
  eq(A.SOS_KH.map(x => x[1]).slice(0, 3).sort(), ["117", "118", "119"]);
  A.S.country = was;
});

/* ---------- Vietnam, Laos and Singapore ---------- */
test("Vietnam, Laos and Singapore are covered nationwide, islands and Mekong towns included", () => {
  for (const [n, lat, lng, cc] of [["Hanoi", 21.0285, 105.8542, "VN"], ["Ho Chi Minh City", 10.7769, 106.7009, "VN"], ["Phu Quoc", 10.2167, 103.9667, "VN"],
    ["Nha Trang", 12.2388, 109.1967, "VN"], ["Cat Ba", 20.7259, 107.0484, "VN"], ["Vientiane", 17.9757, 102.6331, "LA"], ["Savannakhet", 16.5563, 104.7528, "LA"],
    ["Huay Xai", 20.2766, 100.4142, "LA"], ["Don Det", 14.0128, 105.9178, "LA"], ["Singapore", 1.29, 103.85, "SG"], ["Sentosa", 1.2494, 103.8303, "SG"],
    ["Nong Khai, across the Mekong in Thailand", 17.878, 102.742, "TH"], ["Chiang Khong, Thailand", 20.264, 100.405, "TH"], ["Ha Tien", 10.383, 104.488, "VN"]]){
    eq(A.placeDbCc(lat, lng), cc, n);
  }
  eq(A.D.cities.filter(c => !A.inPlaceDb(c[1], c[2])).map(c => c[0]), [], "every destination has places");
  for (const d of ["Hanoi", "Sapa", "Hoi An", "Ho Chi Minh City", "Phu Quoc"]) ok(A.VN_DESTS.some(c => c[0] === d), d);
  for (const d of ["Vientiane", "Vang Vieng", "Luang Prabang", "Don Det"]) ok(A.LA_DESTS.some(c => c[0] === d), d);
  ok(A.SG_DESTS.some(c => c[0] === "Singapore"));
  ok(A.D.cities.every(c => !A.PLACE_DESTS.includes(c) || A.DEST_NOTE[c[0]]), "every destination with places has a one-line note: " + A.PLACE_DESTS.filter(c => !A.DEST_NOTE[c[0]]).map(c => c[0]));
});
test("Vietnam, Laos and Singapore estimates: local money, sourced kinds only, no chains", () => {
  const P = (cc, o) => Object.assign({cc, lat:0, lng:0, n:"X"}, o);
  eq(A.foodType(P("VN", {g:"food", k:"restaurant", n:"Phở Thìn"})), "Vietnamese", "a phở shop in Vietnam is Vietnamese food");
  const pho = A.estPrice(P("VN", {g:"food", k:"restaurant", n:"Phở Thìn"})); eq([pho.cur, pho.lo, pho.hi], ["VND", 30000, 70000], "priced in dong");
  const fs = A.estPrice(P("VN", {g:"food", k:"fastfood", n:"Bánh mì Phượng"})); eq(fs.cur, "VND");
  eq(A.foodType(P("VN", {g:"food", k:"restaurant", n:"Bún Chả Hương Liên"})), "Vietnamese");
  eq(A.foodType(P("VN", {g:"food", k:"restaurant", n:"Quán Ăn Ngon", cu:["vietnamese"]})), "Vietnamese");
  ok(A.foodType({g:"food", k:"restaurant", cc:"TH", n:"Saigon Vietnamese", cu:["vietnamese"]}) === "Vietnamese", "Vietnamese restaurants in Thailand keep their type");
  eq(A.foodType({g:"food", k:"bakery", cc:"TH", n:"Bun House"}), "Bakery & cakes", "an English 'bun' in Thailand is not Vietnamese noodles");
  const h = A.estPrice(P("VN", {g:"stay", k:"hostel"})); eq([h.cur, h.lo, h.hi], ["VND", 150000, 250000]);
  eq(A.estPrice(P("VN", {g:"stay", k:"hotel"})), null, "no sourced figure for hotels in Vietnam");
  eq(A.estPrice(P("VN", {g:"food", k:"fastfood", n:"KFC", br:"KFC"})), null, "no chain prices for Vietnam");
  const lb = A.estPrice(P("LA", {g:"do", k:"bar"})); eq([lb.cur, lb.lo, lb.hi], ["LAK", 25000, 40000]);
  eq(A.foodType(P("LA", {g:"food", k:"restaurant", n:"Khao Piak Sen Mrs Noy"})), "Lao");
  ok(A.foodType({g:"food", k:"restaurant", cc:"TH", n:"Lao Lao", cu:["lao"]}) !== "Lao", "Lao food is only Lao in Laos");
  const sh = A.estPrice(P("SG", {g:"stay", k:"hostel"})); eq([sh.cur, sh.lo, sh.hi], ["SGD", 30, 40]);
  const hk = A.estPrice(P("SG", {g:"food", k:"foodcourt", n:"Maxwell Food Centre"})); eq([hk.cur, hk.lo, hk.hi], ["SGD", 5, 10]);
  eq(A.estPrice(P("SG", {g:"food", k:"restaurant", n:"Some restaurant"})), null, "no sourced restaurant figure for Singapore");
});
test("Vietnam, Laos and Singapore: phrasebooks, guides and emergency numbers", () => {
  const was = A.S.country;
  const want = {VN:["Vietnamese", "Cảm ơn", "Vietnam guide", ["112", "113", "114", "115"]], LA:["Lao", "ຂອບໃຈ", "Laos guide", ["1190", "1191", "1195"]], SG:["Singapore", "Kopi", "Singapore guide", ["995", "999"]]};
  for (const cc in want){
    A.S.country = cc; const [pb, word, guide, sos] = want[cc];
    eq(A.phrasebook().name, pb, cc); ok(A.phrasebook().list.flatMap(g => g.p).some(p => p[1] === word), cc + " phrase " + word);
    eq(A.TOOLS.find(t => t.id === "guide").l, guide);
    eq(A.GUIDES[cc].sos.map(x => x[1]).filter(n => n.length <= 4).sort(), sos, cc + " emergency numbers");
    ok(A.REMEDIES[cc] && A.REMEDIES[cc][0].best, cc + " has its own hangover and the shits list");
  }
  A.S.country = was;
  eq(A.foldText("Đà Nẵng"), "da nang", "Vietnamese đ searches as d");
});

/* ---------- photos: no Buddha imagery ---------- */
test("temples get no photo unless that exact picture was checked; Buddha file names are skipped", () => {
  const P = id => A.D.places.find(p => p.id === id);
  ok(!A.photoPlaceOk(P("c-ks-bigbuddha")), "Big Buddha: no photo");
  ok(!A.photoPlaceOk(P("c-sk-sichum")), "an unchecked wat: no photo");
  ok(!A.photoPlaceOk({osm:1, k:"temple", n:"Wat Somewhere", id:"o1"}), "an OpenStreetMap wat: no photo");
  ok(A.photoPlaceOk({osm:1, k:"temple", n:"Pura Tirta Empul", id:"o2"}), "Bali's Hindu temples keep photos");
  ok(A.photoPlaceOk(P("c-bkk-watarun")) && A.photoFileOk(P("c-bkk-watarun"), "Wat_Arun_from_Chao_Phraya_River.jpg"), "the checked Wat Arun picture");
  ok(!A.photoFileOk(P("c-bkk-watarun"), "Some other Wat Arun picture.jpg"), "a different picture of a checked temple is not shown");
  ok(!A.photoFileOk({id:"x", n:"Beach"}, "Buddha statue on the beach.jpg"), "file name mentions a Buddha");
  ok(A.photoFileOk({id:"x", n:"Beach"}, "Melasti Beach.jpg"));
  ok(!A.photoSrcOk({id:"x", n:"Beach"}, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Golden_Buddha.jpg/640px-Golden_Buddha.jpg"));
  ok(!A.googlePhotoFor({c:"cool", t:["Temples"], n:"White Temple (Wat Rong Khun)"}), "no Google photos for temples");
});
test("Commons picture addresses are worked out like MediaWiki does (standard sizes, no redirects)", () => {
  const crypto = require("crypto"), h = s => crypto.createHash("md5").update(s, "utf8").digest("hex");
  for (const s of ["", "a", "Lpnp_11.JPG", "วัดศรีชุม_เมืองเก่า_สุโขทัย.jpg", "x".repeat(55), "y".repeat(56), "z".repeat(64), "Café_Déjà_Vu_(2).png"]) eq(A.md5(s), h(s), "md5 of " + s.slice(0, 20));
  // seen in the browser: Special:FilePath redirected these to …/thumb/3/37/Lpnp_11.JPG/960px-Lpnp_11.JPG
  eq(A.commonsThumb("Lpnp 11.JPG", 500), "https://upload.wikimedia.org/wikipedia/commons/thumb/3/37/Lpnp_11.JPG/500px-Lpnp_11.JPG");
  ok(A.commonsThumb("Jim Thompson House spirit house.JPG", 500).includes("/thumb/5/5e/"));
  ok(A.commonsThumb("map.svg", 500).endsWith("500px-Map.svg.png"), "SVGs come as PNG and the first letter is a capital");
  eq(A.commonsThumb("scan.tif", 500), null, "TIFFs take the slow way round");
  eq(A.thumbFallback(A.commonsThumb("Lpnp 11.JPG", 500)), "https://commons.wikimedia.org/wiki/Special:FilePath/Lpnp_11.JPG?width=500");
  eq(A.bigPhoto(A.commonsThumb("Lpnp 11.JPG", 500)), "https://upload.wikimedia.org/wikipedia/commons/thumb/3/37/Lpnp_11.JPG/960px-Lpnp_11.JPG");
  eq(A.PH_CARD, 500, "a Wikimedia standard size");
});
test("researched places matched to Wikidata are the place itself", () => {
  const P = id => A.D.places.find(p => p.id === id);
  eq(P("c-ulw-melasti").wd, "Q116269439"); eq(P("c-kb-bridge").wd, "Q2282230");
  ok(!A.D.places.some(p => p.c === "gaff" && p.wd && !p.wp && /^Q(476320|375819|511957|1026424)$/.test(p.wd)), "no hostel shows its town's photo");
});

/* ---------- list polish and surf ---------- */
test("the list opens on a place with a photo and keeps the rest in order", () => {
  const a = {id:"a", n:"A"}, b = {id:"b", n:"B"}, c = {id:"c", n:"Melasti", wd:"Q116269439"}, d = {id:"d", n:"D", wd:"Q1"};
  eq(A.photoFirst([a, b, c, d]).map(x => x.id), ["c", "a", "b", "d"]);
  eq(A.photoFirst([c, a]).map(x => x.id), ["c", "a"], "already first: untouched");
  eq(A.photoFirst([a, b]).map(x => x.id), ["a", "b"], "nothing with a photo: untouched");
  ok(!A.likelyPhoto({id:"t", osm:1, k:"temple", n:"Wat X", wd:"Q5"}), "a temple's held-back photo doesn't count");
});
test("the distance slider's far end means any distance", () => {
  eq(A.radiusLabel(7), "Within 7 km"); ok(/50\+/.test(A.radiusLabel(0))); eq(A.RADIUS_MAX, 50);
});
test("your own maximum price is typed in pounds", () => {
  eq(A.setPF("munch", "3.5"), ""); eq([A.ui.pf.munch.max, A.ui.pf.munch.cur], [3.5, "GBP"]);
  ok(A.setPF("munch", "-3") !== "", "a negative amount is refused"); ok(A.setPF("munch", "abc") !== "");
  const html = A.pfControls("munch");
  ok(/class="chip pf-in on"/.test(html) && !/data-pfset|data-pfcur|Custom/.test(html), "one chip-sized box, no Set button, no currency menu");
  A.setPF("munch", null);
});
test("surf spots are researched breaks with sources, no schools or shops, each in a covered country", () => {
  ok(A.SURF.length >= 18, "enough spots");
  // a beach break can sit a little off the app's simplified coastline: then the land within about 5 km must be its own country
  const landNear = p => { const out = new Set(); for (let k = 0; k < 16; k++) for (const r of [0.017, 0.033, 0.05]){ const c = A.ccAt(p.lat + r * Math.sin(k * Math.PI / 8), p.lng + r * Math.cos(k * Math.PI / 8)); if (c) out.add(c); } return [...out]; };
  const inCountry = p => A.ccAt(p.lat, p.lng) === p.cc || (A.ccAt(p.lat, p.lng) == null && landNear(p).join() === p.cc);
  const bad = A.SURF.filter(p => !(p.k === "surf" && p.src.length && p.src.every(s => /^https:\/\//.test(s[1])) && inCountry(p)));
  ok(!bad.length, "every spot has a source and sits in (or just off the coast of) its country: " + bad.map(p => p.n).join(", "));
  ok(!A.SURF.some(p => /school|shop|hire|rental|surf camp|indoor|flow|wave pool|artificial/i.test(p.n)), "no schools, shops or artificial waves");
  ok(["Uluwatu", "Padang Padang", "Gerupuk Inside", "Kata Beach", "Medewi"].every(n => A.SURF.some(p => p.n === n)));
  ok(A.SURF.filter(p => p.pic).every(p => /^img\/surf\/[a-z]+\.jpg$/.test(p.pic[0]) && require("fs").existsSync(require("path").join(__dirname, "..", p.pic[0])) && /Wikimedia Commons/.test(p.pic[2])), "photos are stored with the app, with credits");
  ok(A.SURF.filter(p => p.pic).length >= 10);
  const chip = A.CHIPS.cool.find(c => c.id === "surf"); eq(chip.go, "surf"); ok(chip.f(A.SURF[0]) && !chip.f({osm:true, k:"beach", n:"Some beach"}));
  eq(A.findPlace(A.SURF[0].id), A.SURF[0]);
  ok(A.surfNear({lat:-8.8853, lng:116.2757}, "ID").every(p => A.dist({lat:-8.8853, lng:116.2757}, p) <= 250), "near Kuta Lombok: the Lombok and Bali spots");
  ok(A.surfNear({none:true}, "TH").every(p => p.cc === "TH") && A.surfNear({none:true}, "TH").length >= 2);
  eq(A.surfNear({lat:11.57, lng:104.92}, "KH").length, 0, "no surf researched in Cambodia: nothing shown");
});
test("surf mode puts only the surf spots on the map", () => {
  A.ui.mapSurf = true; eq(A.activeGroups().length, 0); eq(A.curatedForMap().length, A.SURF.length);
  A.ui.mapSurf = false; ok(!A.curatedForMap().some(p => p.k === "surf"), "surf spots aren't mixed into Activities otherwise");
});
test("the wave forecast is turned into feet and plain words, never a guess when the sea model has nothing", () => {
  const f = A.surfRead({current:{wave_height:1.4, wave_period:11, wave_direction:208, swell_wave_height:1.36, swell_wave_period:9.3}}, {current:{wind_speed_10m:9, wind_direction_10m:95}});
  near(f.ft, 4.59, 0.01); eq(f.size, "Solid"); eq(A.surfShort(f), "4.6 ft @ 11 s · Solid");
  eq([A.surfSize(0.5), A.surfSize(1.5), A.surfSize(3), A.surfSize(7), A.surfSize(12)], ["Flat", "Small", "Fun-size", "Big", "Very big"]);
  eq(A.surfRead({current:{wave_height:null}}, null), null, "inland or no data: nothing shown");
  eq([A.compass(208), A.compass(0), A.compass(359)], ["SW", "N", "N"]);
  ok(/^https:\/\/www\.surfline\.com\/search\/Gerupuk%20Inside$/.test(A.surfLink({n:"Gerupuk Inside"})));
  ok(A.wantsSurf({osm:true, k:"beach"}) && A.wantsSurf(A.SURF[0]) && !A.wantsSurf({osm:true, k:"museum"}));
});

/* ---------- split costs ---------- */
test("split costs: equal shares, a running tally and the fewest payments to settle", () => {
  A.S.split = {people:["Dylan", "Sam", "Jo"], items:[], del:[]};
  eq(A.splitAdd({what:"Taxi", amount:"30", cur:"GBP", by:"Dylan", to:["Dylan", "Sam", "Jo"]}), "");
  eq(A.splitAdd({what:"Beers", amount:"12", cur:"GBP", by:"Sam", to:["Sam", "Jo"]}), "");
  const b = A.splitBalances(); eq([b.Dylan, b.Sam, b.Jo], [20, -4, -16]);
  const plan = A.splitSettle(b); eq(plan.map(t => [t.from, t.to, t.gbp]), [["Jo", "Dylan", 16], ["Sam", "Dylan", 4]]);
  A.splitPaid("Jo", "Dylan", 16); A.splitPaid("Sam", "Dylan", 4);
  const after = A.splitBalances(); ok(Object.values(after).every(v => Math.abs(v) < 0.02), "settled: everyone square " + JSON.stringify(after));
  ok(A.splitAdd({what:"x", amount:"-5", cur:"GBP", by:"Dylan", to:["Sam"]}) !== "", "no negative amounts");
  ok(A.splitAdd({what:"x", amount:"5", cur:"GBP", by:"Nobody", to:["Sam"]}) !== "", "the payer must be in the group");
  ok(A.splitAdd({what:"x", amount:"5", cur:"GBP", by:"Sam", to:[]}) !== "", "someone must share it");
  const baht = A.S.split.items.length; A.splitAdd({what:"Dinner", amount:"600", cur:"THB", by:"Jo", to:["Jo", "Sam"]});
  near(A.splitBalances().Jo, A.toGBP(300, "THB"), 0.02, "other money is converted at the app's rate");
  const id = A.S.split.items[baht].id; A.splitDelete(id); ok(!A.S.split.items.some(x => x.id === id) && A.S.split.del.includes(id));
});
test("split costs: merging another phone's tally adds new payments once and keeps deletions", () => {
  A.S.split = {people:["Dylan", "Sam"], items:[{id:"a", w:"Taxi", a:10, c:"GBP", by:"Dylan", to:["Dylan", "Sam"], t:1}], del:["gone"]};
  const n = A.splitMerge({people:["Sam", "Jo"], items:[{id:"a", w:"Taxi", a:10, c:"GBP", by:"Dylan", to:["Dylan", "Sam"], t:1}, {id:"b", w:"Boat", a:20, c:"GBP", by:"Jo", to:["Jo", "Sam"], t:2}, {id:"gone", w:"Old", a:5, c:"GBP", by:"Sam", to:["Sam"], t:0}], del:[]});
  eq(n, 1); eq(A.S.split.people, ["Dylan", "Sam", "Jo"]); eq(A.S.split.items.map(x => x.id), ["a", "b"]);
  eq(A.splitMerge({people:[], items:[], del:["a"]}), 0); eq(A.S.split.items.map(x => x.id), ["b"], "a payment deleted on another phone goes here too");
  A.S.split = {people:[], items:[], del:[]};
});

test("hostel cards: a Google review is shown only if it's 30 characters or fewer, never cut down", () => {
  eq(A.shortReview([{text:"This hostel was absolutely brilliant, the staff were lovely", rating:5}, {text:{text:"Great vibes, great staff!"}, rating:5, authorAttribution:{displayName:"Jo"}}]), {t:"Great vibes, great staff!", by:"Jo", r:5});
  eq(A.shortReview([{text:"x".repeat(31)}]), null); eq(A.shortReview(null), null); eq(A.shortReview([{text:"  Clean   and quiet  "}]).t, "Clean and quiet");
});

test("split costs: your own tally only counts what's between you and each person", () => {
  const m = {me:"a", people:["a", "b", "c"], items:[{by:"a", to:["a", "b", "c"], a:30, c:"GBP"}, {by:"b", to:["a", "b"], a:10, c:"GBP"}, {by:"c", to:["b", "c"], a:8, c:"GBP"}, {by:"c", to:["c", "a"], a:40, c:"GBP"}]};
  eq(A.splitPairs(m), {b:5, c:-10}, "b owes you 10 less the 5 you owe b; you owe c 20 less the 10 c owes you");
  m.items.push({by:"b", to:["a"], a:5, c:"GBP", s:1}, {by:"a", to:["c"], a:10, c:"GBP", s:1});
  eq(A.splitPairs(m), {b:0, c:0}, "both settled up");
});

test("split costs: custom amounts must add up to the total, and they change who owes what", () => {
  eq(A.splitCustom(30, ["a", "b"], {a:"20", b:"10"}), {sh:{a:20, b:10}});
  ok(/add up to 25/.test(A.splitCustom(30, ["a", "b"], {a:"20", b:"5"}).err));
  ok(A.splitCustom(30, ["a", "b"], {a:"30"}).err, "everyone needs an amount");
  const m = {me:"a", people:["a", "b", "c"], items:[{by:"a", to:["a", "b", "c"], a:30, c:"GBP", sh:{a:0, b:20, c:10}}]};
  eq(A.splitPairs(m), {b:20, c:10}); eq(A.splitBalances({people:m.people, items:m.items}), {a:30, b:-20, c:-10});
});
test("Tools: the order Dylan asked for, and Split costs only in Friends", () => {
  // the life-on-the-road tools (js/road.js) are experiments: their tiles come after the others, and only when switched on
  const road = ["fair", "headsup", "events", "journal", "visa"], ids = A.toolsInOrder().map(t => t.id);
  eq(ids.filter(id => !road.includes(id)), ["friends", "translate", "currency", "money", "emergency", "docs", "trips", "wifi", "weather", "deals", "guide", "assistant", "transport"]);
  eq(ids.filter(id => road.includes(id)), process.env.SEA_EXP === "all" ? road : []);
});
test("questions: costs, journey times, distances", () => {
  const f = A.moreIntent("How much should a tuk-tuk cost from where I am to MBK market?");
  eq([f.type, f.veh, f.dest], ["fare", "tuktuk", "MBK Market"]);
  eq(A.moreIntent("how long does it take to get to chiang mai").dest, "Chiang Mai");
  eq(A.moreIntent("how far is khao san road").type, "far");
  eq(A.moreIntent("nearest toilet"), null); eq(A.moreIntent("cheap noodles near me"), null);
});
test("questions: tuk-tuk and taxi estimates come from the meter rules (Bangkok) or researched app fares (Cambodia), elsewhere check the app", () => {
  const bkk = A.fareEstimates(5, {lat:13.745, lng:100.53}), m = A.meterFare(5);
  const tuk = bkk.find(x => x.k === "tuktuk"), taxi = bkk.find(x => x.k === "taxi");
  ok(taxi.lo >= m && tuk.lo >= 50 && tuk.hi >= tuk.lo && tuk.src.length, JSON.stringify(bkk));
  const pp = A.fareEstimates(6, {lat:11.56, lng:104.92}).find(x => x.k === "tuktuk");
  ok(pp.cur === "USD" && pp.lo >= 1 && pp.hi <= 5, JSON.stringify(pp));
  ok(A.fareEstimates(5, {lat:-8.65, lng:115.13}).every(x => x.lo == null), "Bali: no made-up numbers, check Grab or Gojek");
});
test("feeling rough: hangover and the shits get the right list for the country, each with sources and whether you need a prescription", () => {
  eq(A.moreIntent("I'm hungover, what would cure me?").topic, "hangover");
  eq(A.moreIntent("I've got diarrhoea, what should I buy?").topic, "stomach");
  eq(A.moreIntent("got the shits").topic, "stomach");
  eq(A.moreIntent("I'm not feeling great, what's the best thing?").topic, "general");
  for (const cc of ["TH", "ID", "KH", "VN", "LA", "SG"]){
    const all = A.REMEDIES[cc];
    ok(all.every(r => r.src.length && r.src.every(k => A.RX_SRC[k]) && r.rx && r.at && r.price), cc + " remedies need sources, where, price (or 'not checked') and prescription");
    ok(A.remedyList(cc, "stomach")[0].best && /ORS|Oralit/.test(A.remedyList(cc, "stomach")[0].n), cc + ": ORS first for the shits");
    ok(!A.remedyList(cc, "hangover").some(r => /loperamide|Imodium/i.test(r.n)), cc + ": no diarrhoea tablets for a hangover");
  }
  ok(/Prescription/.test(A.REMEDIES.ID.find(r => /Imodium/.test(r.n)).rx), "Imodium needs a prescription in Indonesia");
});

/* ---------- Malaysia (and the borders round it) ---------- */
test("Malaysia is covered nationwide, Borneo and the islands included, and its borders aren't mixed up", () => {
  for (const [n, lat, lng, cc] of [["Kuala Lumpur", 3.1517, 101.6942, "MY"], ["George Town", 5.4142, 100.3287, "MY"], ["Langkawi", 6.35, 99.8, "MY"], ["Tioman", 2.8, 104.17, "MY"],
    ["Perhentian Islands", 5.915, 102.735, "MY"], ["Johor Bahru waterfront", 1.46, 103.76, "MY"], ["Kuching", 1.5598, 110.3454, "MY"], ["Kota Kinabalu", 5.978, 116.0729, "MY"],
    ["Sipadan", 4.115, 118.629, "MY"], ["Labuan", 5.28, 115.24, "MY"], ["Limbang", 4.75, 115.0, "MY"], ["Singapore", 1.29, 103.85, "SG"], ["Woodlands, Singapore", 1.437, 103.786, "SG"],
    ["Sentosa", 1.2494, 103.8303, "SG"], ["Koh Lipe", 6.488, 99.307, "TH"], ["Satun", 6.62, 100.07, "TH"], ["Sebatik, Indonesian half", 4.1, 117.85, "ID"], ["Pontianak", -0.02, 109.34, "ID"]]){
    eq(A.placeDbCc(lat, lng), cc, n);
  }
  eq(A.placeDbCc(4.89, 114.94), null, "Brunei has no places database: Bandar Seri Begawan isn't Malaysia");
  for (const d of ["Kuala Lumpur", "George Town", "Langkawi", "Malacca", "Cameron Highlands", "Perhentian Islands", "Tioman", "Taman Negara"]) ok(A.MY_DESTS.some(c => c[0] === d), d);
  for (const d of ["Kuching", "Kota Kinabalu", "Semporna"]) ok(A.MY_BORNEO_DESTS.some(c => c[0] === d), d);
  for (const [list, d] of [["JAVA_DESTS", "Yogyakarta"], ["JAVA_DESTS", "Mount Bromo"], ["SUMATRA_DESTS", "Lake Toba"], ["EAST_ID_DESTS", "Labuan Bajo"], ["BALI_LOMBOK_DESTS", "Gili Air"]]) ok(A[list].some(c => c[0] === d), `${d} in ${list}`);
});
test("Malaysia estimates: ringgit, sourced kinds only, the local food counts as Malaysian", () => {
  const P = o => Object.assign({cc:"MY", lat:3.15, lng:101.7, n:"X"}, o);
  eq(A.foodType(P({g:"food", k:"restaurant", n:"Restoran Nasi Kandar Pelita"})), "Malaysian");
  const nl = A.estPrice(P({g:"food", k:"restaurant", n:"Nasi Lemak Wanjo"})); eq([nl.cur, nl.lo, nl.hi], ["MYR", 6, 12], "a hawker meal RM6–12");
  const dorm = A.estPrice(P({g:"stay", k:"hostel", n:"Reggae Mansion"})); eq([dorm.cur, dorm.lo, dorm.hi], ["MYR", 35, 55]);
  eq(A.estPrice(P({g:"do", k:"museum", n:"Muzium"})), null, "no source, no estimate");
  eq(A.estPrice(P({g:"food", k:"restaurant", n:"Pizza Hut"})), null, "chains get no made-up ringgit price");
  ok(A.REMEDIES.MY && A.PHRASEBOOKS.MY.list.length >= 5 && A.GUIDES.MY.sos.some(s => s[1] === "999"));
  ok(/Sabah/.test(A.GUIDES.MY.warn), "the eastern Sabah islands warning is shown");
});
test("every Malaysian and new Indonesian destination has a hub the planner can reach from Bangkok, a note and a photo", () => {
  const fs = require("fs"), path = require("path");
  const credits = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "img", "credits.json"), "utf8"));
  const dests = A.D.cities.filter(c => ["MY", "ID"].includes(A.placeDbCc(c[1], c[2]))).map(c => c[0]);
  ok(dests.length >= 49, dests.length + " destinations");
  for (const d of dests){
    const h = Object.values(A.HUB).find(x => x.n === d); ok(h, `${d}: no hub`);
    ok(A.DEST_NOTE[d], `${d}: no note`);
    const f = A.DEST_IMG[d]; ok(f && fs.existsSync(path.join(__dirname, "..", f)), `${d}: no photo`);
    if (f) ok(credits[f.replace("img/", "")], `${f}: no credit`);
    if (h) ok(A.planTrips(A.hubNode("bkk"), A.hubNode(h.id)).length > 0, `Bangkok to ${d}`);
  }
  // land and sea links across the borders
  ok(A.planTrips(A.hubNode("lipe"), A.hubNode("langkawi"))[0].legs.length === 1, "Koh Lipe–Langkawi ferry");
  ok(A.planTrips(A.hubNode("sin"), A.hubNode("kul")).some(t => t.legs.length === 1 && t.legs[0].o.mode === "Train"), "Singapore–KL by train");
  ok(A.planTrips(A.hubNode("kuching"), A.hubNode("pontianak")).some(t => t.legs[0].o.mode === "Bus"), "Kuching–Pontianak bus");
  ok(A.planTrips(A.hubNode("banyuwangi"), A.hubNode("dps")).some(t => t.legs.every(L => L.o.mode !== "Flight")), "Java to Bali overland");
  for (const e of A.D.net.edges.filter(e => e.myid && e.verified)) ok(e.src.length && e.src.every(s => /^https:\/\//.test(s[1])), `${e.a}–${e.b}: a researched leg needs sources`);
});

/* ---------- "top 5 temples" in the map search (js/ask.js) ---------- */
test("top N questions: any number, any ranking word, any kind of place, and a destination", () => {
  const q = (t, ...want) => { const a = A.parseTopN(t); ok(a, t + ": not understood"); if (a) eq([a.n, a.rank, a.kind], want, t); return a; };
  q("top 5 temples", 5, "top", "do"); q("worst 3 bars in Pai", 3, "worst", "do"); q("cheapest 3 hostels", 3, "cheap", "stay");
  q("5 most expensive restaurants near me", 5, "dear", "food"); q("most expensive 10 munch", 10, "dear", "food"); q("best 5 laundries", 5, "top", "ess");
  q("2 nearest supermarkets", 2, "near", "ess"); q("show me four waterfalls", 4, "top", "do"); q("top 5 hot springs", 5, "top", "do"); q("top 3 gaffs", 3, "top", "stay");
  eq(A.parseTopN("top 5 hot springs").kinds, ["hotspring"]);
  eq(A.parseTopN("top 3 gaffs in Chiang Mai").dest.n, "Chiang Mai");
  eq(A.parseTopN("top 3 gaffs").kinds, null, "gaffs means every kind of stay, not just hostels");
  eq(A.parseTopN("5 most expensive restaurants").title, "5 most expensive restaurants");
  eq(A.parseTopN("top 100 bars").n, 25, "at most 25");
  for (const t of ["10 km to the beach", "what is 5 km away", "top 5", "bus to Pai at 5", "nearest toilet"]) eq(A.parseTopN(t), null, t);
});
test("top N ranking: rated first for top, only rated places for worst, prices (researched or estimated) for cheapest", () => {
  const P = (id, o) => Object.assign({id, n:id, cc:"TH", lat:13.7, lng:100.5, c:"cool", g:"do", k:"attraction"}, o);
  const L = [{p:P("near"), km:0.2}, {p:P("rated", {r:9}), km:3}, {p:P("bad", {r:4}), km:2}, {p:P("known", {wd:"Q1"}), km:1}];
  eq(A.rankTop(L, "top", 2).items.map(x => x.p.id), ["rated", "known"]);
  eq(A.rankTop(L, "near", 1).items[0].p.id, "near");
  const w = A.rankTop(L, "worst", 3); eq(w.items.map(x => x.p.id), ["bad", "rated"]); ok(/Only 2/.test(w.note));
  const H = [{p:P("dorm", {c:"gaff", g:"stay", k:"hostel"}), km:1}, {p:P("cur", {c:"gaff", g:"stay", k:"hotel", p:[200], cur:"THB"}), km:2}];
  eq(A.rankTop(H, "cheap", 2).items.map(x => x.p.id), ["cur", "dorm"], "฿200 beats a ฿250–600 dorm estimate");
  eq(A.rankTop(H, "dear", 1).items[0].p.id, "dorm");
});
test("the list's distance can be measured from any trip destination", () => {
  const h = A.distFromField();
  ok(/Where I am now/.test(h) && /<optgroup label="Thailand">/.test(h) && /value="Chiang Mai"/.test(h) && /value="Kuala Lumpur"/.test(h));
});

/* ---------- games (js/games.js) ---------- */
test("Four in a row: four across, up or diagonal wins; a counter drops to the lowest free row", () => {
  const W = A.C4_W, b = r => ".".repeat(42).split("");
  const across = b(); [0, 1, 2, 3].forEach(c => across[5 * W + c + 2] = "a"); eq(A.c4Win(across.join("")).v, "a");
  const up = b(); [2, 3, 4, 5].forEach(r => up[r * W] = "b"); eq(A.c4Win(up.join("")).v, "b");
  const diag = b(); [0, 1, 2, 3].forEach(k => diag[(5 - k) * W + k] = "a"); eq(A.c4Win(diag.join("")).cells.length, 4);
  const three = b(); [0, 1, 2].forEach(c => three[5 * W + c] = "a"); eq(A.c4Win(three.join("")), null);
  eq(A.c4Drop(".".repeat(42), 3), 5 * W + 3);
  const full = b(); for (let r = 0; r < 6; r++) full[r * W] = r % 2 ? "a" : "b"; eq(A.c4Drop(full.join(""), 0), -1);
  eq(A.GAMES.c4.result({p:["x", "y"], b:across.join("")}).w, ["x"]);
  eq(A.GAMES.c4.result({p:["x", "y"], b:"bbabbbaabaaabbbaaababaababbabbabaaabababba"}), {w:[]}, "a full board with no line is a draw");
});
test("Sink the fleet: 4 boats (4, 3, 3, 2) that never touch, hits, sinking and winning", () => {
  for (let n = 0; n < 30; n++){
    const f = A.sfRandomFleet(), N = A.SF_N;
    eq(f.length, 64); eq([...f].filter(v => v !== ".").length, 12);
    for (let i = 0; i < 64; i++){ if (f[i] === ".") continue; const y = Math.floor(i / N), x = i % N;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++){ const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= N || xx < 0 || xx >= N) continue; const v = f[yy * N + xx]; ok(v === "." || v === f[i], "boats never touch"); } }
  }
  const f = A.sfRandomFleet(), shots = [...f].map(v => v === "3" ? "x" : ".").join("");
  eq(A.sfShipsLeft(f, shots), 3); eq(A.sfSunkCells(f, shots).size, 2); eq(A.sfAllSunk(f, shots), false);
  const all = [...f].map(v => v === "." ? "o" : "x").join("");
  ok(A.sfAllSunk(f, all)); eq(A.GAMES.fleet.result({p:["x", "y"], f:{x:f, y:f}, h:{y:all}}).w, ["x"]);
});
test("Liar's dice: guesses must go up, turns skip anyone who's out, last one with dice wins", () => {
  const s = {p:["a", "b", "c"], n:{a:5, b:0, c:3}, r:2, t:"a"};
  eq(A.ldAlive(s), ["a", "c"]); eq(A.ldNext(s, "a"), "c"); eq(A.ldNext(s, "c"), "a"); eq(A.ldTotal(s), 8);
  ok(A.ldOk(s, 2, 4)); ok(!A.ldOk(s, 9, 4), "never more dice than are on the table");
  const bid = Object.assign({}, s, {bid:{q:3, f:4, by:"c"}});
  ok(A.ldOk(bid, 3, 5) && A.ldOk(bid, 4, 1)); ok(!A.ldOk(bid, 3, 4) && !A.ldOk(bid, 3, 2) && !A.ldOk(bid, 2, 6));
  eq(A.ldTurn(bid), "a"); eq(A.ldBidText({q:1, f:6}), "one 6"); eq(A.ldBidText({q:4, f:2}), "four 2s");
  eq(A.GAMES.dice.result(s), null); eq(A.GAMES.dice.result({p:["a", "b"], n:{a:0, b:2}}).w, ["b"]);
  eq(A.ldRoll(5).length, 5); ok(/^[1-6]{5}$/.test(A.ldRoll(5)));
});
test("Sink the fleet: boats are moved by dragging and turned by tapping, never off the sea or touching another", () => {
  // a known fleet: the 4-boat across the top row, the rest well away
  const g0 = ".".repeat(64).split(""); [0, 1, 2, 3].forEach(i => g0[i] = "0"); [40, 48, 56].forEach(i => g0[i] = "1"); [45, 53, 61].forEach(i => g0[i] = "2"); [30, 31].forEach(i => g0[i] = "3");
  const g = g0.join("");
  eq(A.sfBoats(g).map(b => [b.cells.length, b.across]), [[4, true], [3, false], [3, false], [2, true]]);
  const t = A.sfRotate(g, 0, 0); eq(A.sfBoats(t)[0].cells, [0, 8, 16, 24], "turned round the tapped square, now down");
  eq(A.sfPlace(g, 0, 0, 5, true), null, "off the edge of the sea");
  eq(A.sfPlace(g, 3, 4, 0, true), null, "touching another boat (corner to corner counts)");
  eq(A.sfMove(g, 3, 30, 12), null, "square 12 touches the long boat's corner");
  const m = A.sfMove(g, 3, 30, 20); eq(A.sfBoats(m)[3].cells, [20, 21], "dragged by its first square to square 20");
  eq(A.sfMove(g, 3, 31, 21), m, "dragged by its second square: the same place");
  ok(!/[^.0-3]/.test(m) && A.sfBoats(m).every(b => b.cells.length === [4, 3, 3, 2][b.si]));
  eq(A.sfPart(g, 0), "ship h bow"); eq(A.sfPart(g, 3), "ship h stern"); eq(A.sfPart(g, 48), "ship v"); eq(A.sfPart(g, 5), "");
});
test("Guess the price: every round has a photo (the place's own, or where the journey goes) and journeys say how far", () => {
  const qs = A.gpQuestions(); ok(qs.length === 5, qs.length);
  qs.forEach(k => { const it = A.gpItem(k); ok(it && it.img && it.img.src, k); if (k[0] === "e") ok(/About \d+ km/.test(it.sub), it.sub); });
  eq(A.GAMES.where.n, "Where in SEA");
});
test("Guess the price uses only researched prices (never estimates), and the closest guess wins each round", () => {
  for (let n = 0; n < 10; n++){
    const q = A.gpQuestions(); eq(q.length, 5);
    q.forEach(k => { const it = A.gpItem(k); ok(it && it.p.length && it.cur && it.cur !== "GBP" && it.q, k); });
  }
  const it = {p:[100, 200]};
  eq(A.gpOff(it, 150), 0); eq(A.gpOff(it, 50), 0.5); eq(A.gpOff(it, 300), 0.5);
  const s = {p:["a", "b"], q:["p:x", "p:y"], i:2, g:{0:{a:1, b:5}, 1:{a:9, b:9}}};
  const fake = {off:(key, v) => Math.abs(+v - 4)};
  eq(A.quizScores(fake, s), {a:1, b:2}, "round 1 to b (closest), round 2 a tie: both score");
  const done = {p:["a", "b"], q:["p:x"], i:1, g:[{a:100, b:1000}]};
  const key = A.gpQuestions()[0], item = A.gpItem(key), lo = Math.min(...item.p);
  eq(A.GAMES.price.result(Object.assign({}, done, {q:[key], g:[{a:lo, b:lo * 10}]})).w, ["a"]);
  eq(A.GAMES.price.result(Object.assign({}, done, {i:0})), null, "not over until every round is played");
});
test("Where in the world: a trip destination photo, scored by how far your pin is from it", () => {
  const q = A.wwQuestions(); eq(q.length, 5); ok(q.every(n => A.DEST_IMG[n] && A.wwCity(n)), q.join());
  const bkk = A.wwCity("Bangkok");
  ok(A.GAMES.where.off("Bangkok", `${bkk.lat},${bkk.lng}`) < 0.01); near(A.GAMES.where.off("Bangkok", "18.7883,98.9853"), 580, 30, "Chiang Mai is about 580 km away");
  eq(A.GAMES.where.off("Bangkok", "nonsense"), Infinity);
});
test("every game has a name, rules and a player range; the order on the Play page", () => {
  eq(A.GAME_ORDER, ["poker", "chess", "c4", "fleet", "dice", "price", "where"], "poker first (Dylan, 18 Dec 2026)");
  A.GAME_ORDER.forEach(id => { const g = A.GAMES[id]; ok(g.n && g.rules.length >= 2 && g.min >= 1 && g.max >= g.min && typeof g.init === "function", id); });
  const s = A.GAMES.dice.init(["a", "b"]); eq(Object.values(s.n), [5, 5]); ok(s.p.includes(s.t));
});
test("poker: play tokens (Dylan, 19 Dec 2026; the chips are the sign since 20 Dec): short on the table (995k, 1.25M), in full elsewhere; every seat has a spot and a spot for its bet", () => {
  const c = (sb = 5) => ({cur:"TOK", sb});
  eq(A.pkAmtS(199000, c()), "995k"); eq(A.pkAmtS(250000, c()), "1.25M"); eq(A.pkAmtS(1990, c()), "9,950"); eq(A.pkAmtS(2500, c()), "12.5k");
  eq(A.pkAmtS(1, c()), "5"); eq(A.pkAmt(2, c()), "10"); eq(A.pkAmt(200000, c()), "1,000,000");
  eq(A.pkSigned(39), "+39"); eq(A.pkSigned(-189, c()), "−945"); eq(A.pkSigned(0), "0");
  ok(!/🪙/.test(A.pkWinInfo ? String(A.pkWinInfo) : "") && !/🪙/.test(A.PK_TK), "no silver coins left (Dylan, 20 Dec 2026)");
  // in the mockups' pixels (756 across, the table picture 1016 down); 8 others when you're watching a full table
  eq(A.PK_SPOTS.length, A.PK_SEATS + 1); eq(A.PK_SEAT_SCALE.length, A.PK_SPOTS.length);
  for (let n = 1; n <= A.PK_SEATS; n++){
    eq(A.PK_SPOTS[n].length, n, n + " others");
    for (const p of A.PK_SPOTS[n]) ok(p.length === 4 && p[0] >= 0 && p[0] <= 756 && p[2] >= 0 && p[2] <= 756 && p[1] >= 0 && p[1] <= 1016 && p[3] >= 0 && p[3] <= 1016, JSON.stringify(p));
    // never two faces on top of each other (a face is 110 across, smaller on a crowded table)
    const sp = A.PK_SPOTS[n], sc = A.PK_SEAT_SCALE[n];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) ok(Math.hypot(sp[i][0] - sp[j][0], sp[i][1] - sp[j][1]) >= 110 * sc, `${n} others: seats ${i} and ${j}`);
  }
});
test("poker: the WINNER ribbon hangs at the top only where it covers nobody but the winners, else lower down where it covers the fewest", () => {
  const [TOP, MID, LOW] = A.PK_WIN_Y, at = (n, won) => A.pkWinY(A.PK_SPOTS[n], A.PK_SEAT_SCALE[n], won);
  const covers = (n, y, won) => A.PK_SPOTS[n].filter((p, i) => !won(i) && A.pkSeatHit(p, A.PK_SEAT_SCALE[n], A.pkWinRects(y, 400))).length;
  // up to 4 others there's always somewhere it covers nobody who didn't win (the widest ribbon, every seat showing its cards)
  for (let n = 1; n <= 4; n++) for (const won of [() => false, i => i === 0, i => i === n - 1, () => true]) eq(covers(n, at(n, won), won), 0, `${n} others`);
  // and on fuller tables it never covers more than it has to
  for (let n = 5; n <= A.PK_SEATS; n++){ const y = at(n, () => false); ok(A.PK_WIN_Y.every(z => covers(n, y, () => false) <= covers(n, z, () => false)), n + " others"); }
  eq(at(1, () => false), TOP, "one other at the side: the top is free"); eq(at(2, () => false), TOP, "two others sit at the sides");
  eq(at(3, i => i === 1), TOP, "the mockup: the player at the top wins, the ribbon covers their own plate");
  eq(at(3, () => false), LOW, "you win: it would cover the player at the top"); eq(at(3, i => i === 0), LOW, "a side player wins");
  eq(at(4, i => i === 1), LOW, "two at the top: one winning isn't enough"); eq(at(4, i => i === 1 || i === 2), TOP, "a split pot between the two at the top");
  eq(at(5, () => false), MID, "five others: halfway down covers only one");
});
test("poker: the winner's cards in the order you'd say them (pair first, then high to low; 5 4 3 2 A)", () => {
  const C = t => "23456789TJQKA".indexOf(t[0]) * 4 + "cdhs".indexOf(t[1]), T = cs => cs.map(A.pkCardTxt).join(" ");
  eq(T(A.pkFiveOrder(["4s", "Ks", "4d", "6d", "6c"].map(C), 2)), "6♣ 6♦ 4♦ 4♠ K♠", "two pair: the higher pair, the lower, then the kicker");
  eq(T(A.pkFiveOrder(["9h", "Kc", "9d", "Ks", "Kh"].map(C), 6)), "K♣ K♥ K♠ 9♦ 9♥", "full house: the three first");
  eq(T(A.pkFiveOrder(["As", "2d", "3c", "4h", "5s"].map(C), 4)), "5♠ 4♥ 3♣ 2♦ A♠", "the lowest straight ends with the ace");
  eq(T(A.pkFiveOrder(["Th", "Ah", "Qh", "Jh", "Kh"].map(C), 8)), "A♥ K♥ Q♥ J♥ 10♥");
  const b = A.pkBest(["Kh", "Ks", "4d", "6d", "6c", "4s", "2h"].map(C));
  eq(T(A.pkFiveOrder(b.five, b.cat)), "K♥ K♠ 6♣ 6♦ 4♦", "the best five of seven");
});
test("poker: practice bots: hand strength, and every move they pick is a legal one", () => {
  const C = t => "23456789TJQKA".indexOf(t[0]) * 4 + "cdhs".indexOf(t[1]);
  ok(A.pkBotStrength([C("As"), C("Ad")], []) === 1, "aces are the best start");
  ok(A.pkBotStrength([C("7c"), C("2d")], []) < 0.3, "seven-two is weak");
  ok(A.pkBotStrength([C("Ks"), C("Qs")], []) > A.pkBotStrength([C("Kd"), C("Qc")], []), "suited is better");
  ok(A.pkBotStrength([C("2c"), C("3d")], ["As", "Ah", "Ad", "Ac", "Kd"].map(C)) === 0.25, "four aces on the board isn't the bot's hand");
  ok(A.pkBotStrength([C("Ks"), C("Kd")], ["Kc", "7h", "2d"].map(C)) > 0.75, "a set is strong");
  const base = {curBet:4, minRaise:2, pot:6, put:{a:2, b:4}, bets:{a:2, b:4}, stacks:{a:198, b:196}, acted:{}, parts:["a", "b"], folded:{}, allin:{}, cards:[]};
  for (let i = 0; i < 300; i++){
    const hole = [Math.floor(Math.random() * 52), 0].map((c, j) => j ? (c === 0 ? 1 : 0) : c);
    const [a, v] = A.pkBotPick(base, "a", hole);
    ok(["f", "c", "r"].includes(a), a);
    if (a === "r") ok(v >= 6 && v <= 200, "raise " + v);
  }
  const chk = Object.assign({}, base, {curBet:0, bets:{a:0, b:0}});
  for (let i = 0; i < 100; i++) ok(A.pkBotPick(chk, "a", [C("7c"), C("2d")])[0] !== "f", "never folds when it can check");
});
test("poker: a buy-in typed in tokens (10 to 25,000 big blinds: up to 250,000), the raise board's Min / 2x / 3x / All in, the dealer's poses, the chips", () => {
  // the blinds go up with the buy-in (Dylan, 21 Dec 2026): 1,000 plays 10/20, 10,000 plays 100/200
  eq(JSON.stringify(A.pkBuyCfg(1000)), '{"sb":10,"buy":100}', "1,000 tokens: blinds 10 and 20, 100 chips");
  eq(JSON.stringify(A.pkBuyCfg("10,000")), '{"sb":100,"buy":100}', "10,000 tokens: blinds 100 and 200");
  eq(JSON.stringify(A.pkBuyCfg(500)), '{"sb":5,"buy":100}', "500 tokens: 5 and 10 as before");
  eq(A.pkBuyCfg("").sb, 10, "nothing typed yet: 1,000"); eq(A.pkBuyCfg("abc").sb, 10);
  eq(A.pkBuyCfg("10").sb, 1, "at least 100 tokens"); eq(A.pkBuyCfg("1e9").sb, 2500, "at most 250,000 tokens");
  ok(/10 and 20/.test(A.pkBlindTxt(1000)), A.pkBlindTxt(1000));
  ok(/least/.test(A.pkBuyNote("10"))); ok(/most/.test(A.pkBuyNote("99999999"))); ok(/blinds 100 and 200/.test(A.pkBuyNote("10000")), A.pkBuyNote("10000"));
  ok(/from 100 to 250,000 tokens/.test(A.pkBuyNote("")), A.pkBuyNote(""));
  eq(A.PK_BUYS[A.PK_BUYS.length - 1], 250000, "the biggest choice in the lobby is 250,000");
  // the raise board (mockup 1): 2x and 3x of the bet to call (or of the big blind), never under the smallest raise or over all in
  // Min, half the pot, the pot (the bet plus the pot once you've called), 3x and all in (Dylan, 21 Dec 2026)
  eq(A.pkRaiseQ(2, {minTo:4, maxTo:200, owe:1}, 3), [["Min", 4], ["½ Pot", 4], ["Pot", 6], ["3x", 6], ["All in", 200]], "the small blind facing the big blind");
  eq(A.pkRaiseQ(0, {minTo:2, maxTo:200, owe:0}, 20), [["Min", 2], ["½ Pot", 10], ["Pot", 20], ["3x", 6], ["All in", 200]], "no bet yet: half the pot, the pot, 3x the big blind");
  eq(A.pkRaiseQ(10, {minTo:20, maxTo:200, owe:10}, 30), [["Min", 20], ["½ Pot", 30], ["Pot", 50], ["3x", 30], ["All in", 200]], "facing a bet of 10 into 20: a pot raise is to 50");
  eq(A.pkRaiseQ(60, {minTo:118, maxTo:150, owe:60}, 200), [["Min", 118], ["½ Pot", 150], ["Pot", 150], ["3x", 150], ["All in", 150]], "never more than all in");
  // the dealer (Dylan's pictures, 20 Dec 2026): ten poses, picked from what's happening at the table and when this phone saw it
  eq(Object.keys(A.PK_DLR_BOX).sort(), ["clear", "collect", "count", "deal", "flop", "idle", "luck", "shuffle", "think", "win"]);
  const o0 = {hi:0, over:false, won:false, shuffling:false, n:2, dealing:-1, boardEnds:[], sweep:"", turnId:""};
  const pose = (o, ages = {}) => A.pkDlrPose(Object.assign({}, o0, o, {age:id => id in ages ? ages[id] : 99})).pose;
  eq(pose({hi:1200}), "luck", "tapped: she wishes you luck");
  eq(pose({shuffling:true, n:1}, {shuf:0.5}), "luck", "the first hand: good luck, then the shuffle"); eq(pose({shuffling:true, n:1}, {shuf:2}), "shuffle");
  eq(pose({shuffling:true, n:5}, {shuf:0.3}), "shuffle", "later hands: she cleared up at the end of the last one, so straight to the shuffle");
  eq(pose({dealing:2}, {deal:1}), "deal", "dealing"); eq(pose({dealing:2}, {deal:3}), "idle");
  eq(pose({boardEnds:[["b0", 1]]}, {b0:0.4}), "flop", "turning the board over"); eq(pose({sweep:"sw"}, {sw:0.2}), "collect", "pulling the bets in");
  eq(pose({turnId:"t"}, {t:2}), "idle"); eq(pose({turnId:"t"}, {t:6}), "think", "someone's taking their time");
  eq([0.3, 1.5, 3, 4.5, 6].map(a => pose({over:true, won:true}, {win:a})), ["count", "collect", "win", "clear", "shuffle"], "counting the pot, pushing it over, cheering, clearing up, shuffling for the next hand");
  eq([0.3, 1.2, 2.5, 3.3, 4].map(a => pose({over:true, won:true, fast:true}, {win:a})), ["count", "collect", "win", "clear", "shuffle"], "quicker when everyone else folded (that hand is on screen for less time)");
  eq(A.pkDlrPose(Object.assign({}, o0, {turnId:"t", age:() => 2})).wake, 3, "she's redrawn when the next pose is due");
  // the chips: a stack for a bet (the biggest on top), a pile for the pot that adds up to it (up to three stacks, the biggest in the middle)
  const val = h => [...h.matchAll(/--c:(\d+)/g)].reduce((a, m) => a + A.PK_DENOMS[m[1] - 1], 0), n = (h, re) => (h.match(re) || []).length;
  eq(A.pkPotPile(0), ""); eq(A.pkStackHTML(0), "");
  for (const t of [5, 35, 200, 1785, 99500, 250000]) eq(val(A.pkPotPile(t)), t, "the pot's pile adds up to it: " + t);
  for (const t of [5, 735, 99500, 1e7]){ const h = A.pkPotPile(t); ok(n(h, /class="pk-stk"/g) <= 3 && n(h, /--c:/g) <= 21, t); }
  eq(A.pkChipList(1785), [8, 7, 6, 3, 2]); eq(val(A.pkStackHTML(1785)), 1785); ok(/--c:8;bottom:[^"]*"><\/i><\/span>/.test(A.pkStackHTML(1785)), "the biggest chip on top");
  eq(A.pkTopChip(20), 2); eq(A.pkTopChip(250000), 13);
  // a board card is exactly its hole's shape: as wide as the hole's bottom, leant like the hole, its top cut to the hole's top corners
  for (let i = 0; i < 5; i++){
    const f = A.pkHoleFit(i), [tl, tr, bl, br] = A.PK_HOLES[i], t = Math.tan(f.sk * Math.PI / 180) * f.h / 2, near = (a, b) => Math.abs(a - b) < 0.06;
    ok(near(f.x - f.w / 2 + t, bl) && near(f.x + f.w / 2 + t, br) && near(f.x - t, (tl + tr) / 2) && near(f.h, A.PK_HOLE_Y[1] - A.PK_HOLE_Y[0]), "hole " + i);
    const pts = f.clip.slice(8, -1).split(",").map(p => p.trim().split(" ").map(parseFloat));
    const top = pts.filter(p => p[1] === 0).map(p => p[0]);                       // (the straight part, between the rounded corners)
    ok(Math.abs(Math.max(...top) - Math.min(...top) - (tr - tl - 2 * 6.4) / f.w * 100) < 1 && pts.every(p => p[0] >= -0.01 && p[0] <= 100.01 && p[1] >= 0 && p[1] <= 100), "the top is the hole's width " + i);
  }
  ok(A.pkHoleFit(0).sk < -5 && Math.abs(A.pkHoleFit(2).sk) < 0.5 && A.pkHoleFit(4).sk > 5 && Math.abs(A.pkHoleFit(0).sk + A.pkHoleFit(4).sk) < 1, "the outer ones lean out, the middle one straight");
  // the dealer shuffles a different way each hand, every way in turn, and each has its sound
  eq([0, 1, 2, 3, 4, 5, 6, -1].map(A.pkShufOf), ["riffle", "bridge", "overhand", "fan", "cut", "spring", "riffle", "spring"]);
  ok(A.PK_SHUFS.every(w => A.PK_SHUF_SND[w] && A.PK_SHUF_SND[w].length), "every shuffle has a sound");
  ok(/s-fan/.test(A.pkShufHTML("fan", "")) && (A.pkShufHTML("fan", "").match(/<i /g) || []).length === 8, "eight cards in the shuffle");
});
test("poker: the showdown turns each hand over in turn, last to bet or raise first, then names the winner", () => {
  const s = {parts:["a", "b", "c", "d"], btn:"b", street:3, folded:{c:true}, log:[{u:"a", a:"x", st:3}, {u:"d", a:"bet", v:20, st:3}, {u:"a", a:"c", v:20, st:3}]};
  let p = A.pkSdPlan(s);
  eq(p.order, ["d", "a", "b"]);
  ok(p.at("d") < p.at("a") && p.at("a") < p.at("b") && p.win > p.at("b") + 1.4, "one after another, then the winner");
  // nobody bet on the river: the first still in after the button shows first; your own phone doesn't wait for your own cards
  p = A.pkSdPlan(Object.assign({}, s, {log:[{u:"d", a:"x", st:3}, {u:"a", a:"x", st:3}, {u:"b", a:"x", st:3}]}), "a");
  eq(p.order, ["d", "b"]);
  eq(p.win, A.PK_SD0 + 2 * A.PK_SD_STEP);
});
test("poker: the crab comes once a game, five to seven minutes in, at the same moment on every phone", () => {
  const due = A.pkCrabDue({cfg:{t:1e12}, pid:"p1", k:2});
  ok(due >= 1e12 + 300e3 && due < 1e12 + 420e3, "between 5 and 7 minutes");
  eq(A.pkCrabDue({cfg:{t:1e12}, pid:"p1", k:2}), due);
  ok(A.pkCrabDue({cfg:{t:1e12}, pid:"p1", k:3}) !== due || A.pkCrabDue({cfg:{t:1e12}, pid:"p2", k:2}) !== due, "a different moment each game");
  // it walks on the felt (8) between the rails (18), on the sand (0) outside them
  eq([A.pkCrabSurf(60, 496), A.pkCrabSurf(148, 496), A.pkCrabSurf(400, 496), A.pkCrabSurf(606, 496), A.pkCrabSurf(700, 496), A.pkCrabSurf(400, 300)], [0, 18, 8, 18, 0, 0]);
});
test("poker: the commentator's lines are filled in, the same on every phone, never the same one twice running", () => {
  for (const [k, list] of Object.entries(A.PK_CM)) list.forEach(l => ok(l.length <= 110 && !/\{(?!n|v|k|b|s|c|h|to)\w+\}/.test(l), k + ": " + l));
  const P = {pid:"x", k:1}, a = A.pkCmLine("fold", "3:4", {n:"Gecko"}, P), b = A.pkCmLine("fold", "3:4", {n:"Gecko"}, P);
  ok(/Gecko/.test(a) && !/[{}]/.test(a) && /^[A-Z]/.test(a), a);
  ok(a !== b, "not the same line twice running");
  eq(A.pkCmLine("fold", "3:4", {n:"Gecko"}, {pid:"x", k:1}), a);
});
test("poker: the running tally counts the game on the table as it stands, by tokens", () => {
  const tab = {seats:["a", "b", "c"], stacks:{a:250, b:50, c:0}, buys:{a:1, b:1, c:2}};
  eq(A.pkLiveNets(tab, {buy:100, sb:5}), {a:750, b:-250, c:-1000});
  // practice games are kept by name (the bots keep theirs from game to game) and you're "me"
  eq(A.pkTallyRow({a:750, b:-250, c:-1000}, "a", {a:"Dyl", b:"Gecko", c:"Monkey"}), {me:750, Gecko:-250, Monkey:-1000});
});
test("poker: the leaderboard adds up every game each person played, best first, with friends who've played", () => {
  const data = {a:{p1_1:{n:300, t:1}, p2_1:{n:-100, t:2}}, b:{p1_1:{n:-300, t:1}}, c:{p9_1:{n:50, t:3}}, z:{bad:{n:"x"}}};
  eq(A.pkBoardTotals(data), {a:{n:200, g:2}, b:{n:-300, g:1}, c:{n:50, g:1}, z:{n:0, g:0}});
  const html = A.pkBoardHTML(["a", "b", "d"], {me:"a", party:{m:{a:"Al", b:"Bo", d:"Di"}}}, data);
  const rows = [...html.matchAll(/<li class="(\w*)">.*?<span>(.*?)<\/span><small>(.*?)<\/small><b>(.*?)<\/b>/g)].map(m => [m[1], m[2], m[3], m[4]]);
  eq(rows, [["up", "👑 You", "2 games", "+200"], ["", "Di", "0 games", "0"], ["down", "Bo", "1 game", "−300"]]);
});
test("poker: memes and the quick lines after a hand (Yikes lad, gg…) go the same way, ids q0 to q4", () => {
  eq(A.MM_QUICK, ["Yikes lad", "Get fucked", "Shit", "gg", "Neil deal"]);
  eq(A.mmById("q4").q, "Neil deal"); eq(A.mmById("q9"), undefined); eq(A.mmById(A.MEMES[0].id).id, A.MEMES[0].id);
  const seen = {}; eq(A.mmFresh(seen, {a:{m:"q3", t:5}}, "me").map(x => x.m.q), ["gg"]);
});
test("Friends aren't on the map until you switch them on; funny mode is off for a new phone", () => {
  eq(A.ui.mapFriends, false); eq(A.frOnMap(), false); eq(A.S_DEFAULTS.funny, false); eq(A.S.funny, false);
  eq(A.funnyMapTap({lat:39.9, lng:116.4}, false), false, "funny mode off: tapping China does nothing");
});
test("funny mode: China is found from the built-in outline; only a tap inside China (not on a place) plays the sound", () => {
  ok(A.funnyInChina(39.9, 116.4), "Beijing"); ok(A.funnyInChina(30.66, 104.07), "Chengdu"); ok(A.funnyInChina(43.8, 87.6), "Urumqi");
  ok(!A.funnyInChina(13.75, 100.5), "Bangkok"); ok(!A.funnyInChina(21.03, 105.85), "Hanoi"); ok(!A.funnyInChina(-8.65, 115.2), "Bali");
  A.S.funny = true;
  try {
    eq(A.funnyMapTap({lat:39.9, lng:116.4}, false), true); eq(A.funnyMapTap({lat:39.9, lng:116.4}, true), false, "a tap on a place pin");
    eq(A.funnyMapTap({lat:13.75, lng:100.5}, false), false);
  } finally { A.S.funny = false; }
});

/* ---------- experiments (Tools › Developer › Experiments) ---------- */
const EXPON = process.env.SEA_EXP === "all";
test("experiments: every one is off unless switched on on this phone; each has a name and a one-line description", () => {
  ok(A.EXPERIMENTS.every(x => x.id && x.n && x.d && !/\n/.test(x.d)), "names and descriptions");
  eq(new Set(A.EXPERIMENTS.map(x => x.id)).size, A.EXPERIMENTS.length, "no two share an id");
  ok(A.expList().every(x => A.exp(x.id) === EXPON), EXPON ? "the test run switches them all on" : "all off for a normal phone");
  ok(["detail-buttons", "tools-groups"].every(id => A.expList().some(x => x.id === id)) && A.expList().every(x => !A.EXP_ADOPTED.has(x.id)), "switches: the ones still being tried, never an adopted one");
  ok([...A.EXP_ADOPTED].every(id => A.exp(id)), "the adopted ones are on for everyone");
  const P = load(); P.expSet("demo", true); ok(P.exp("demo")); P.expSet("demo", false); ok(!P.exp("demo"));
});

test("transport: Koh Phangan to Quy Nhon keeps the truly fastest journey (a flight to Nha Trang) and badges it", () => {
  const P = load(), c = P.D.cities.find(c => c[0] === "Quy Nhon"), to = {n:c[0], lat:c[1], lng:c[2]};
  const all = P.planTrips(P.hubNode("phangan"), to), on = all.find(t => t.fastest);
  ok(on.mid <= Math.min(...all.map(t => t.mid)) && on.mid < 21, `fastest ${on.mid} h (it used to badge one of about 24 h)`);
  ok(on.legs.some(L => L.o.mode === "Flight" && L.to === "nhatrang"), "flies into Nha Trang");
});

test("transport: a local ride is named by its pier, and no “Bus, Bus, minivan or taxi”", () => {
  const P = load(), c = P.D.cities.find(c => c[0] === "Quy Nhon");
  P.expSet("tp-fastest", true); P.expSet("tp-legnames", true);
  const t = P.planTrips({n:"Koh Phangan", lat:9.71, lng:100.02}, {n:c[0], lat:c[1], lng:c[2]})[0];
  eq(P.legTitle(t, 0), "To Thong Sala Pier");
  ok(t.legs.every(L => !/^(\w+), \1/i.test(P.legKind(L.o))), t.legs.map(L => P.legKind(L.o)).join(" / "));
});

test("Khmer and Lao town names become English (Kampot, not កំពត)", () => {
  const P = load(), row = [1, 10.61, 104.18, "restaurant", "X", 0, {}], areas = [["ភូមិសុវណ្ណសាគរ, កំពត", "កំពត"]];
  const on = P.osmPlace(row, areas, "food", "KH");
  eq([on.city, on.area], ["Kampot", "Kampot"]);
  P.expSet("en-towns", true); eq(P.osmPlace([2, 13.75, 100.5, "restaurant", "Y", 0, {}], [["Pathum Wan", "Bangkok"]], "food", "TH").city, "Bangkok", "Latin names untouched");
});

test("I’m lost: the WhatsApp text carries a Google Maps link to where you are", () => {
  eq(A.frSosText({lat:9.71234567, lng:100.0123456}), "I’m lost, I’m here: https://www.google.com/maps/search/?api=1&query=9.71235,100.01235");
  ok(/no location/.test(A.frSosText(null)));
});

test("offline: the route's cities, in trip order, each one that can be saved for offline", () => {
  const r = A.routeCities().map(c => c[0]);
  eq(r[0], "Bangkok"); ok(r.length >= 10 && r.indexOf("Chiang Mai") < r.indexOf("Hanoi"), r.join(", "));
});

test("show this to the driver: offered only on gaffs with a Thai or Lao name or address", () => {
  const P = load(); P.expSet("driver-card", true);
  const here = P.D.places.find(p => p.id && p.nt === "โรงแรมเฮีย");
  ok(P.driverOK(here)); ok(!P.driverOK({c:"gaff", n:"No Thai", nt:"", ad:"12 Main St"})); ok(!P.driverOK({c:"munch", nt:"ร้าน"}));
});

test("transport: no silly detours (Bangkok to Pai via Laos or Phuket, Siem Reap to Phnom Penh via Bangkok), cheaper slow options kept", () => {
  const P = load(), via = (a, b) => P.planTrips(P.hubNode(a), P.hubNode(b)).map(t => t.legs.map(L => L.to).join(">"));
  const pai = via("bkk", "pai"), rp = via("rep", "pnh"), cm = P.planTrips(P.hubNode("bkk"), P.hubNode("cnx"));
  ok(pai.every(r => !/lpq|phuket/.test(r)), pai.join(" / ")); ok(rp.every(r => !/bkk/.test(r)), rp.join(" / "));
  ok(cm.some(t => t.legs[0].o.mode === "Bus" && t.cheapest), "the Bangkok to Chiang Mai bus is still the cheapest");
});

test("experiment tp-group: four people see the group total and the price each; one person sees nothing extra", () => {
  const P = load(); P.expSet("tp-group", true); P.ui.tp.people = 4;
  const t = P.planTrips(P.hubNode("bkk"), P.hubNode("cnx")).find(x => x.cheapest), line = P.groupLine(t);
  ok(/4 of you/.test(line) && /together/.test(line) && /each/.test(line) && /฿/.test(line), line);
  P.ui.tp.people = 1; eq(P.groupLine(t), ""); P.ui.tp.people = 4; P.expSet("tp-group", false); eq(P.groupLine(t), "");
});

test("experiment tp-saved: a saved journey keeps its whole sheet (no map) for offline, the first is pinned, and the list shows it", () => {
  const P = load(); P.expSet("tp-saved", true);
  P.saveTrip(P.planTrips(P.hubNode("bkk"), P.hubNode("cnx"))[0]); P.saveTrip(P.planTrips(P.hubNode("cnx"), P.hubNode("pai"))[0]);
  const l = P.S.savedTrips;
  eq(l.map(x => x.title), ["Chiang Mai → Pai", "Bangkok → Chiang Mai"]); eq(l.map(x => x.pin), [false, true]);
  ok(l.every(x => /trip-title/.test(x.html) && !/id="legMap"/.test(x.html)), "the sheet is kept, without the live map");
  ok(/Our next journey/.test(P.savedTripsHTML()) && /Saved journeys/.test(P.savedTripsHTML()));
  P.expSet("tp-saved", false); eq(P.savedTripsHTML(), "");
});

test("experiment tp-border: the Phnom Penh to Saigon bus gets the Vietnam card (45 days, gov.uk); flights and same-country legs get none", () => {
  const P = load(); P.expSet("tp-border", true);
  const t = P.planTrips(P.hubNode("pnh"), P.hubNode("sgn"))[0], card = P.borderCard(t, 0);
  ok(/Crossing into Vietnam/.test(card) && /45 days/.test(card) && /gov\.uk/.test(card), card.slice(0, 200));
  const f = P.planTrips(P.hubNode("bkk"), P.hubNode("rep"))[0]; eq(P.borderCard(f, 0), "", "a flight");
  const d = P.planTrips(P.hubNode("rep"), P.hubNode("pnh"))[0]; eq(P.borderCard(d, 0), "", "inside Cambodia");
});

test("transport data: Koh Tao to Koh Phangan is priced (450–600 baht), the Reunification Express runs Saigon–Da Nang, and every saved timetable has a source", () => {
  const e = A.NET.edges.find(x => x.mode === "Ferry" && [x.a, x.b].sort().join() === "phangan,tao");
  eq(e.p, [450, 600]); ok(e.verified && e.src.length >= 2);
  const t = A.NET.edges.find(x => x.mode === "Train" && [x.a, x.b].sort().join() === "dad,sgn");
  ok(t && t.p[0] === 661000 && t.night && t.dep.sgn.length === 6, "Saigon–Da Nang train");
  A.NET.edges.filter(x => x.dep).forEach(x => { ok(x.depSrc && /^https:/.test(x.depSrc[1]), `${x.a}–${x.b} timetable source`);
    Object.entries(x.dep).forEach(([h, l]) => { ok(h === x.a || h === x.b, "keyed by one of its ends"); l.forEach(d => ok(/^\d\d:\d\d$/.test(d[0]) && (d[1] === null || /^\d\d:\d\d$/.test(d[1])), JSON.stringify(d))); }); });
  A.NET.edges.filter(x => x.day).forEach(x => Object.values(x.day).forEach(d => ok(d.src && d.src.length, `${x.a}–${x.b} day card source`)));
  const pnh = A.planTrips(A.hubNode("tao"), A.hubNode("phangan"));
  eq(pnh[0].unpriced, 0, "the direct boat now has a price");
});
test("experiment tp-times: next departures today from the leg's own end, in local time; every departure on a later date; nothing when switched off", () => {
  const P = load(); P.expSet("tp-times", true);
  const t = P.planTrips(P.hubNode("tao"), P.hubNode("phangan"))[0], L = t.legs[0];
  eq(P.legDeps(L).map(d => d[0]), ["07:00", "09:30", "09:30", "15:30", "17:00"]);
  const r = P.depsLeft(P.legDeps(L), P.hm("10:00"));
  eq(r.left.map(d => d[0]), ["15:30", "17:00"]); eq(r.last[0], "17:00");
  eq(P.clockAt({lat:13.75, lng:100.5}, new Date("2026-12-01T03:15:00Z")), {min:10 * 60 + 15, iso:"2026-12-01"}, "Bangkok is UTC+7");
  eq(P.clockAt({lat:-8.65, lng:115.2}, new Date("2026-12-01T03:15:00Z")).min, 11 * 60 + 15, "Bali is UTC+8");
  ok(/saved departures/.test(P.legTimesHTML(L)) && /SiamTickets/.test(P.legTimesHTML(L)) && /not live/.test(P.legTimesHTML(L)));
  P.ui.tp.date = "2099-01-01"; ok(/5 departures, first <b>07:00<\/b>, last <b>17:00/.test(P.legTimesHTML(L)), P.legTimesHTML(L));
  const back = P.planTrips(P.hubNode("phangan"), P.hubNode("tao"))[0];
  eq(P.legTimesHTML(back.legs[0]), "", "no timetable saved for the other direction");
  P.expSet("tp-times", false); eq(P.legTimesHTML(L), "");
});
test("experiment tp-day: the travel-day card says the pier, how early and the luggage limit, with its source", () => {
  const P = load(); P.expSet("tp-day", true);
  const L = P.planTrips(P.hubNode("tao"), P.hubNode("phangan"))[0].legs[0], c = P.dayCard(L);
  ok(/Mae Haad Pier/.test(c) && /Thong Sala/.test(c) && /30 minutes/.test(c) && /20 kg/.test(c) && /siamtickets\.com/.test(c), c.slice(0, 300));
  const train = P.planTrips(P.hubNode("bkk"), P.hubNode("cnx")).flatMap(t => t.legs).find(x => x.o.mode === "Train");
  if (train) ok(/Krung Thep Aphiwat/.test(P.dayCard(train)));
  P.expSet("tp-day", false); eq(P.dayCard(L), "");
});

test("experiment tp-overnight: the Reunification Express night train is offered Saigon → Hoi An, saves a night's gaff and is Cheapest; switched off, only the flight", () => {
  const P = load();
  P.expSet("tp-overnight", false);
  const off = P.planTrips(P.hubNode("sgn"), P.hubNode("hoian"));
  ok(off.every(t => !t.legs.some(L => L.o.mode === "Train")) && off.every(t => t.saved === 0 && t.eff === t.mid && t.net === t.pmin), "off: as before");
  P.expSet("tp-overnight", true);
  const on = P.planTrips(P.hubNode("sgn"), P.hubNode("hoian")), tr = on.find(t => t.legs.some(L => L.o.mode === "Train"));
  ok(tr && tr.nights === 1 && tr.saved > 3 && tr.cheapest, "the train, with a night saved");
  ok(on.find(t => t.fastest).legs.some(L => L.o.mode === "Flight"), "the flight is still the fastest");
  ok(/saves a night’s gaff, about <b>£\d+/.test(P.nightLine(tr)) && /researched hostels in Ho Chi Minh City/.test(P.nightLine(tr)), P.nightLine(tr));
  const bc = P.planTrips(P.hubNode("bkk"), P.hubNode("cnx"));
  ok(bc.some(t => t.legs[0].o.mode === "Flight") && bc.some(t => t.legs[0].o.mode === "Train"), "Bangkok → Chiang Mai keeps the flight and adds the sleeper train");
});

test("experiment tp-book: Koh Phangan boats near a Full Moon Party and Thai trains at New Year say to book ahead, with sources; nothing switched off", () => {
  const P = load(); P.expSet("tp-book", true);
  const boat = P.planTrips(P.hubNode("tao"), P.hubNode("phangan"))[0];
  eq(P.bookNotes(boat, "2026-12-22").map(x => x.r.id), ["fullmoon"]);
  eq(P.bookNotes(boat, "2026-12-10"), [], "a quiet week");
  P.ui.tp.date = "2026-12-23"; ok(/Full Moon Party on Thu 24 Dec/.test(P.bookCard(boat)) && /wikivoyage/.test(P.bookCard(boat)), P.bookCard(boat));
  ok(/Book ahead/.test(P.tripCard(boat, 0)));
  const tr = P.planTrips(P.hubNode("bkk"), P.hubNode("cnx")).find(t => t.legs.some(L => L.o.mode === "Train"));
  if (tr) ok(P.bookNotes(tr, "2026-12-31").some(x => x.r.id === "thai-ny") && !P.bookNotes(tr, "2026-12-15").some(x => x.r.id === "thai-ny"));
  P.expSet("tp-book", false); eq(P.bookCard(boat), ""); ok(!/Book ahead/.test(P.tripCard(boat, 0)));
});

test("experiment tp-town: getting around the stop you're heading to (else where you are), from Wikivoyage, with a copy-for-Grab button; nothing switched off", () => {
  const P = load(); P.expSet("tp-town", true);
  eq(P.townFor(P.hubNode("bkk"), P.hubNode("cnx")), "cnx"); eq(P.townFor(Object.assign(P.hubNode("pai"), {here:true}), null), "pai");
  eq(P.townFor({n:"Somewhere", lat:1, lng:1}, null), null);
  const h = P.townHTML("bkk", "Wat Arun");
  ok(/Getting around Bangkok/.test(h) && /14 baht/.test(h) && /Rabbit card/.test(h) && /wikivoyage\.org\/wiki\/Bangkok/.test(h) && /Copy “Wat Arun”/.test(h), h.slice(0, 200));
  ok(Object.keys(P.TOWN).every(k => P.HUB[k]), "every town is a stop in the planner");
  ["bkk", "cnx", "pai", "tao", "phangan", "samui", "aonang", "phuket", "rep", "pnh", "hoian", "han"].forEach(k => ok(P.TOWN[k], "route stop " + k));
});
test("trips: when and where a photo was taken is read from it (both byte orders), or nothing if it has none", () => {
  const fs = require("fs"), ab = f => { const b = fs.readFileSync(require("path").join(__dirname, "fixtures", f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const g = A.exifRead(ab("photo-gps.jpg")), n = A.exifRead(ab("photo-nogps.jpg"));
  eq([new Date(g.t).toISOString(), g.lat, g.lng], ["2026-11-28T07:30:00.000Z", 13.7563, 100.5018]);
  eq([new Date(n.t).toISOString(), n.lat, n.lng], ["2026-11-28T08:00:00.000Z", undefined, undefined]);
  // an iPhone-style (big-endian) EXIF block: date, time zone and a position in the southern and western halves
  const bytes = [], u16 = v => bytes.push(v >> 8 & 255, v & 255), u32 = v => { u16(v >>> 16); u16(v & 65535); }, str = s => [...s].forEach(c => bytes.push(c.charCodeAt(0)));
  str("MM"); u16(42); u32(8);
  // IFD0 at 8: 2 entries (Exif pointer, GPS pointer)
  u16(2); u16(0x8769); u16(4); u32(1); u32(38); u16(0x8825); u16(4); u32(1); u32(100); u32(0);
  // Exif IFD at 38: DateTimeOriginal (20 bytes at 68), OffsetTimeOriginal (7 bytes at 88)
  while (bytes.length < 38) bytes.push(0);
  u16(2); u16(0x9003); u16(2); u32(20); u32(68); u16(0x9011); u16(2); u32(7); u32(88); u32(0);
  while (bytes.length < 68) bytes.push(0); str("2026:12:01 09:15:30"); bytes.push(0);
  str("-03:00"); bytes.push(0);
  while (bytes.length < 100) bytes.push(0);
  // GPS IFD at 100: S, 8° 30' 0", W, 115° 15' 0" (rationals at 154 and 178)
  u16(4); u16(1); u16(2); u32(2); str("S"); bytes.push(0, 0, 0); u16(2); u16(5); u32(3); u32(154); u16(3); u16(2); u32(2); str("W"); bytes.push(0, 0, 0); u16(4); u16(5); u32(3); u32(178); u32(0);
  while (bytes.length < 154) bytes.push(0);
  [[8, 1], [30, 1], [0, 1], [115, 1], [15, 1], [0, 1]].forEach(([a, b]) => { u32(a); u32(b); });
  const tiff = bytes, app1 = [0xFF, 0xE1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const jpg = new Uint8Array([0xFF, 0xD8, ...app1, 0xFF, 0xDA, 0, 2]);
  const be = A.exifRead(jpg.buffer);
  eq([new Date(be.t).toISOString(), be.lat, be.lng], ["2026-12-01T12:15:30.000Z", -8.5, -115.25]);
  eq(A.exifRead(new Uint8Array([0x89, 0x50, 0x4E, 0x47]).buffer), {}, "a PNG has none");
});
test("trips: the route keeps accurate points as you move (and every 10 minutes), dashes across a stretch with the app closed, and places photos", () => {
  const t0 = Date.UTC(2026, 10, 28, 7, 0), min = 60e3;
  eq(A.trkKeep(null, {lat:13.75, lng:100.5, acc:500, at:t0}), false, "too rough");
  eq(A.trkKeep(null, {lat:13.75, lng:100.5, acc:20, at:t0}), true, "the first good fix");
  const last = [13.75, 100.5, t0];
  eq(A.trkKeep(last, {lat:13.7501, lng:100.5, acc:10, at:t0 + min}), false, "11 m on, a minute later");
  eq(A.trkKeep(last, {lat:13.7505, lng:100.5, acc:10, at:t0 + min}), true, "55 m on");
  eq(A.trkKeep(last, {lat:13.75, lng:100.5, acc:10, at:t0 + 10 * min}), true, "standing still for 10 minutes");
  const pts = [[13.75, 100.50, t0], [13.76, 100.50, t0 + 10 * min], [13.77, 100.50, t0 + 20 * min], [13.90, 100.60, t0 + 140 * min], [13.91, 100.60, t0 + 150 * min]];
  const seg = A.trkSegments(pts);
  eq(seg.map(s => [s.gap, s.c.length]), [[false, 3], [true, 2], [false, 2]]);
  const st = A.trkStats({start:t0, end:t0 + 150 * min, pts});
  if (!(st.km > 3 && st.km < 3.5)) throw new Error("the gap's straight line isn't counted as travelled: " + st.km);
  eq(A.trkPlace({glat:1, glng:2, t:t0}, pts), {lat:1, lng:2, how:"gps"}, "the photo's own location first");
  const mid = A.trkPlace({t:t0 + 5 * min}, pts);
  eq([mid.how, +mid.lat.toFixed(3)], ["time", 13.755], "halfway between two points");
  eq(A.trkPlace({t:t0 + 80 * min}, pts), null, "taken while the app was closed, far from both ends");
  eq(A.trkPlace({t:t0 + 30 * min}, pts).lat, 13.77, "10 minutes after the last point before the gap");
  eq(A.trkPlace({t:t0 - 2 * 3600e3}, pts), null, "two hours before the trip");
  eq(A.trkPlace({t:null}, pts), null);
});
test("transport: a price missing a leg says so (so far, + ?, and which leg); a full price doesn't", () => {
  const t = A.planTrips(A.hubNode("ninhbinh"), A.hubNode("rep")).find(x => x.unpriced && x.unpriced < x.legs.length), h = A.tripPrice(t);
  ok(/\+ \?/.test(h) && /so far/.test(h) && /Hanoi → Siem Reap flight/.test(h), h);
  const full = A.planTrips(A.hubNode("bkk"), A.hubNode("cnx"))[0]; ok(!/so far|\+ \?/.test(A.tripPrice(full)));
});

/* ---------- life on the road (js/road.js) ---------- */
test("experiment fair-price: tuk-tuk 3 km in Bangkok (est.), beer in Chiang Mai, a scooter in Pai, each with its source; nothing made up where there's no source", () => {
  const P = load(); P.expSet("fair-price", true);
  const tuk = P.fairAnswer("how much is a tuk-tuk 3 km", P.HUB.bkk);
  ok(tuk.item.k === "ride" && tuk.lines.some(x => /Tuk-tuk/.test(x.h) && x.est && /3 km/.test(x.t)), JSON.stringify(tuk.lines));
  const beer = P.fairAnswer("Chang in a bar", P.HUB.cnx); ok(/60 baht/.test(beer.lines[0].t) && /Chiang_Mai/.test(beer.lines[0].src[1]));
  const sc = P.fairAnswer("scooter a day", P.HUB.pai); ok(sc.lines.length && sc.lines.every(x => /Pai/.test(x.h)) && /100–300 baht/.test(sc.lines[0].t), JSON.stringify(sc.lines));
  const none = P.fairAnswer("massage an hour", P.HUB.han); eq(none.lines, []); ok(/No sourced price/.test(P.fairHTML(none)));
  eq(P.fairAnswer("helicopter", P.HUB.bkk), null);
  ok(P.TOOLS.find(t => t.id === "fair").hidden === false); P.expSet("fair-price", false); ok(P.TOOLS.find(t => t.id === "fair").hidden === true);
});
test("experiment headsup: scams for the stops on our route, each a planner stop, from Wikivoyage (gem scam, closed today, jet skis)", () => {
  const P = load();
  ok(Object.keys(P.HEADSUP).every(k => P.HUB[k]));
  const b = P.headsupHTML("bkk"); ok(/gem scam/i.test(b) && /1155/.test(b) && /closed today/.test(b) && /wikivoyage\.org\/wiki\/Bangkok/.test(b));
  ok(/Jet-ski/.test(P.headsupHTML("phuket")));
});
test("experiment events: Full Moon Parties and New Year on the route, past ones marked, moving dates say check before you go", () => {
  const P = load();
  ok(P.EVENTS.every(e => /^\d{4}-\d\d-\d\d$/.test(e.d) && e.src.length));
  const h = P.eventsHTML("2026-12-26");
  ok(/Full Moon Party/.test(h) && /New Year’s Eve fireworks/.test(h) && /check before you go/.test(h));
  ok(/ev past"><div class="ev-d">Thu 24 Dec/.test(h), "24 Dec is past on the 26th");
  ok(P.FULL_MOONS.every(d => P.EVENTS.some(e => e.d === d) || d < "2026-11-27"), "every party on our dates is listed");
});
test("experiment arrival: arriving in Bangkok shows the airport train with its price, getting around, a fair fare and the heads-ups", () => {
  const P = load();
  eq(P.stopAt({lat:13.75, lng:100.53}), "bkk"); eq(P.stopAt({lat:9.74, lng:100.02}), "phangan"); eq(P.stopAt({lat:0, lng:0}), null);
  ok(P.intoTown("bkk").some(x => x.mode === "Train" && /45/.test(x.p)) && !P.intoTown("bkk").some(x => x.mode === "Flight"), JSON.stringify(P.intoTown("bkk")));
  const h = P.arrivalHTML("bkk");
  ok(/Welcome to Bangkok/.test(h) && /Getting into town/.test(h) && /Getting around/.test(h) && /A fair fare/.test(h) && /gem scam/i.test(h) && /arrNear/.test(h));
});
test("experiment journal: been-here places, stops in the order reached, km, countries and nights for Trip wrapped", () => {
  const P = load(); P.expSet("journal", true);
  P.S.visits = {bkk:{first:"2026-11-27", days:["2026-11-27", "2026-11-28"]}, cnx:{first:"2026-11-29", days:["2026-11-29"]}, rep:{first:"2027-01-05", days:["2027-01-05"]}};
  P.S.been = {};
  ok(P.toggleBeen({id:"x1", n:"Wat Arun", lat:13.74, lng:100.49, cc:"TH", c:"cool"}));
  const w = P.wrapped();
  eq(w.stops.map(x => x.id), ["bkk", "cnx", "rep"]); eq(w.nights, 4); eq(w.places, 1); eq(w.countries.sort(), ["KH", "TH"]);
  ok(w.km > 1000 && w.km < 2000, "Bangkok → Chiang Mai → Siem Reap as the crow flies: " + w.km);
  ok(!P.toggleBeen({id:"x1"}), "a second tap takes it off");
});
test("own ideas: leave-by works back from the next boat (pier check-in and the ride there); visa countdown from the arrival day", () => {
  const P = load(); P.expSet("leave-by", true);
  const t = P.planTrips(P.hubNode("tao"), P.hubNode("phangan"))[0];
  const r = P.leaveBy(t, {lat:10.09, lng:99.83}, P.hm("08:00"));
  eq([r.dep, r.pre, r.leave], ["09:30", 30, "08:55"]);
  eq(P.leaveBy(t, {lat:13.75, lng:100.5}, P.hm("08:00")), null, "too far away to say");
  P.expSet("leave-by", false); eq(P.leaveBy(t, {lat:10.09, lng:99.83}, P.hm("08:00")), null);
  eq(P.visaLeft("TH", "2026-11-27", "2026-11-27"), {days:30, last:"2026-12-26", left:30});
  eq(P.visaLeft("VN", "2027-01-10", "2027-02-23").left, 1, "the 45th day is the last one"); eq(P.visaLeft("VN", "2027-01-10", "2027-02-24").left, 0);
  eq(P.visaLeft("SG", "2027-01-10"), null);
});

test("experiment late-open: after 10 pm open places come first, then unknown hours, then closed, each keeping its order", () => {
  const P = load(), m = Math.floor(Date.now() / 60000);
  const mk = (id, open) => ({id, n:id, lat:13.75, lng:100.5, oh:open == null ? null : "Mo-Su 00:00-24:00", _oh:open == null ? undefined : {open, text:""}, _ohAt:m});
  const items = [mk("shut1", false), mk("unk1"), mk("open1", true), mk("shut2", false), mk("open2", true), mk("unk2")];
  eq(P.openFirst(items).map(x => x.id), ["open1", "open2", "unk1", "unk2", "shut1", "shut2"]);
  eq(P.openFirst(items, 3).map(x => x.id), ["open1", "unk1", "shut1", "shut2", "open2", "unk2"], "only the first few are reordered: far places stay far down");
  eq([22, 23, 0, 4, 5, 12, 21].map(h => P.lateNow(new Date(2026, 11, 1, h, 30))), [true, true, true, true, false, false, false]);
});

test("transport: fares added 23 Nov 2026 are sourced; a flight's lowest-seen fare makes the total a “from” price, never a range", () => {
  const E = A.D.net.edges, f = (a, b, m) => E.find(e => e.mode === m && ((e.a === a && e.b === b) || (e.a === b && e.b === a)));
  // a price saved from another source first is left alone; the gaps filled here say where they came from
  ok(f("phangan", "tao", "Ferry").p.length && f("phangan", "tao", "Ferry").src.length);
  ok(f("cjm", "tao", "Ferry").p.length && f("cjm", "tao", "Ferry").src.length);
  eq([f("bkk", "tao", "Bus + ferry").p, f("bkk", "tao", "Bus + ferry").cur], [[850, 1550], "THB"]);
  ok(f("han", "ninhbinh", "Train").src.some(s => /baolau\.com/.test(s[1])));
  // every "from" price is a flight with a Kiwi.com source and a single fare
  const low = E.filter(e => e.from);
  ok(low.length >= 20 && low.every(e => e.mode === "Flight" && e.p.length === 1 && e.cur === "GBP" && e.src.some(s => /kiwi\.com/.test(s[1]))), low.length);
  const lf = low.find(e => A.HUB[e.a] && A.HUB[e.b]);
  const t = A.planTrips(A.hubNode(lf.a), A.hubNode(lf.b)).find(x => x.low && !x.unpriced), h = A.tripPrice(t);
  ok(/^from /.test(h) && !/–/.test(h.split("<small>")[0]) && /lowest fare seen/.test(h), h);
  ok(/from /.test(A.tripSheetHTML(t)), "the leg says from too");
  // the route Dylan flies: every leg of it has a price now
  const route = ["bkk", "cnx", "pai", "tao", "phangan", "samui", "aonang", "phiphi", "phuket", "rep", "pnh", "sgn", "hoian", "han"].filter(id => A.HUB[id]);
  const gaps = [];
  for (let k = 0; k < route.length - 1; k++){ const ts = A.planTrips(A.hubNode(route[k]), A.hubNode(route[k + 1])); if (!ts.some(x => !x.unpriced)) gaps.push(route[k] + ">" + route[k + 1]); }
  eq(gaps, [], "every stop to the next has at least one fully priced journey");
});

/* tests that need to wait (restoring a backup) run last */
(async () => {
  {
    const ans = async q => String(await A.assistantAnswer(q)).replace(/<[^>]+>/g, " ");
    const r = {};
    r.baht = await ans("How much is 1000 baht?"); r.lao = await ans("What's the exchange rate in Laos?");
    A.S.country = "VN"; r.thanks = await ans("How do I say thank you?"); r.visa = await ans("Do I need a visa for Vietnam?"); r.sosVN = await ans("emergency numbers");
    A.S.country = "TH"; r.sosTH = await ans("emergency"); r.kampot = await ans("Tell me about Kampot");
    r.trip = await ans("How do I get from Bangkok to Luang Prabang?"); r.tz = await ans("what's the time difference in Singapore");
    test("the trip assistant answers money, phrases, visas, emergencies and destinations in every country", () => {
      ok(/£/.test(r.baht), r.baht); ok(/kip/i.test(r.lao), r.lao); ok(/Cảm ơn|cam on/i.test(r.thanks), r.thanks); ok(/45 days/.test(r.visa), r.visa);
      ok(/113|115/.test(r.sosVN), r.sosVN); ok(/1155/.test(r.sosTH), r.sosTH); ok(/Kampot/.test(r.kampot), r.kampot); ok(/way/.test(r.trip), r.trip); ok(/ahead of the UK/.test(r.tz), r.tz);
    });
  }
  A.S.saved = {x:{n:"Mine"}}; A.S.budget = {total:"", cur:"GBP", days:"", items:[{amt:100, what:"pad thai"}]};
  await A.restoreBackup({app:"sea-trip", state:{saved:{y:{n:"Theirs"}, x:{n:"Old copy"}}, budget:{items:[{amt:100, what:"pad thai"}, {amt:40, what:"bus"}]}}}, "merge");
  test("restoring a backup adds new saved places and spending once, and keeps this phone's copy", () => {
    eq(Object.keys(A.S.saved).sort(), ["x", "y"]);
    eq(A.S.saved.x.n, "Mine");
    eq(A.S.budget.items.length, 2);
  });
  A.S.split = {people:["A", "B"], items:[{id:"x1", w:"Bus", a:7.5, c:"GBP", by:"A", to:["A", "B"], t:5}], del:["old"]};
  const code = await A.splitEncode(); A.S.split = {people:[], items:[], del:[]};
  const back = await A.splitDecode(code);
  test("split costs: the shared link carries the whole tally and reads back the same", () => {
    ok(/^[zj][A-Za-z0-9_-]+$/.test(code), "link-safe: " + code.slice(0, 20));
    eq(back, {people:["A", "B"], items:[{id:"x1", w:"Bus", a:7.5, c:"GBP", by:"A", to:["A", "B"], t:5}], del:["old"]});
  });
  // photos: when a picture won't load (a Google one, then a Wikimedia one), the card moves on, then nothing (no typical photos)
  {
    const hide = A.findPlace("g-bkk-hide");
    const afterGoogle = await A.photoAfterFail(hide, "https://lh3.googleusercontent.com/places/x=s640");
    const afterWiki = await A.photoAfterFail(hide, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/400px-X.jpg");
    const afterTypical = await A.photoAfterFail(hide, "img/kind/hostel.jpg");
    test("photos: a real photo or none: no typical photos, and a picture that won't load moves on to the free photo, else nothing", () => {
      eq([A.kindPhoto(hide), A.kindPhoto({id:"x", n:"Park", k:"park", osm:1})], [null, null]);
      eq([afterGoogle, afterWiki, afterTypical], [null, null, null], "no signal in tests, so there's no free photo either: the drawing stays");
      eq(A.G_DAILY.photo, 30, "about £25 a month for six phones");
    });
  }
  // voice search: an iPhone that never marks the words final and never stops by itself still searches after a short pause
  {
    let made = null;
    function FakeRec(){ made = this; this.start = () => {}; this.stop = () => { this.stopped = true; }; }
    const V = load(undefined, {webkitSpeechRecognition:FakeRec});
    let got = "unset", texts = [];
    const r = V.listen(t => texts.push(t), (t, err) => { got = err ? "ERR " + err : t; });
    made.onresult({resultIndex:0, results:[Object.assign([{transcript:"nearest"}], {isFinal:false})]});
    made.onresult({resultIndex:0, results:[Object.assign([{transcript:"nearest toilet"}], {isFinal:false})]});
    await new Promise(res => setTimeout(res, 2600));
    test("voice search: after a pause it searches with the words heard, even if the phone never says it's finished", () => {
      ok(!!r && made.stopped, "listening was stopped after the pause"); eq(got, "nearest toilet"); eq(texts.slice(-1)[0], "nearest toilet");
    });
  }
  // voice search again and again: an iPhone recogniser that ignores a second start(), and one that never says it has ended
  {
    const all = [];
    function FakeRec(){ all.push(this); let starts = 0;
      this.start = () => { starts++; if (starts > 1) return; setTimeout(() => this.onstart && this.onstart(), 10); };   // the second start() is ignored
      this.stop = () => {}; this.abort = () => {}; }
    const V = load(undefined, {webkitSpeechRecognition:FakeRec});
    const said = (r, t) => { r.onresult({resultIndex:0, results:[Object.assign([{transcript:t}], {isFinal:true})]}); };
    const got = [];
    V.listen(() => {}, t => got.push(t)); await new Promise(r => setTimeout(r, 50)); said(all[0], "nearest toilet");
    await new Promise(r => setTimeout(r, 1300));
    V.listen(() => {}, t => got.push(t)); await new Promise(r => setTimeout(r, 1700));      // ignored: a fresh recogniser takes over
    const second = all[all.length - 1]; said(second, "cheap noodles"); await new Promise(r => setTimeout(r, 1300));
    const c = V.listen(() => {}, t => got.push(t)); await new Promise(r => setTimeout(r, 50));
    const third = all[all.length - 1]; third.onresult({resultIndex:0, results:[Object.assign([{transcript:"atm"}], {isFinal:false})]});
    c.stop(); await new Promise(r => setTimeout(r, 1400));                                    // tapping the mic again always finishes
    test("voice search works every time: a phone that ignores a second start gets a fresh microphone, and stopping always finishes", () => {
      eq(got, ["nearest toilet", "cheap noodles", "atm"]); ok(all.length >= 2);
    });
  }
  test("Point me there: the arrow's direction, which way to turn and the distance left", () => {
    eq(Math.round(A.bearingTo({lat:13.75, lng:100.5}, {lat:13.75, lng:100.6})), 90); eq(Math.round(A.bearingTo({lat:13.75, lng:100.5}, {lat:13.85, lng:100.5})), 0);
    eq([A.ptTurn(5), A.ptTurn(45), A.ptTurn(-90), A.ptTurn(170)], ["Straight ahead", "Bear right", "Turn left", "Turn around"]);
    eq([A.ptDist(0.234), A.ptDist(3.21), A.ptDist(42.4)], ["230 m", "3.2 km", "42 km"]);
  });
  test("documents: in each journey, sorted by whose they are, then what they are", () => {
    const s = A.DOC_SECTIONS.find(x => x.id === "flight"), t = "LHR → BKK, 26 Nov";
    const g = A.docTrips(s, [{name:`E-ticket · Dylan Murphy · ${t}`, trip:t}, {name:`Boarding pass · Sam Jones · ${t}`, trip:t}, {name:`Boarding pass · Dylan Murphy · ${t}`, trip:t}]);
    eq(g[0][1].map(d => d.name.split(" · ").slice(0, 2).join(" · ")), ["Boarding pass · Dylan Murphy", "E-ticket · Dylan Murphy", "Boarding pass · Sam Jones"]);
  });
  test("split costs by voice: what it was for, how much, who paid and who owes what", () => {
    const P = [{id:"d", name:"Dylan"}, {id:"s", name:"Sam Jones"}, {id:"b", name:"Ben"}], say = t => A.splitParseSpeech(t, P, "d");
    const a = say("I paid 900 baht for dinner, Sam owes me 300 and Ben owes me 300");
    eq([a.what, a.amt, a.cur, a.by, a.mode, a.cust], ["Dinner", "900", "THB", "d", "custom", {s:300, b:300, d:300}]);
    const b = say("Ben paid 1200 for the taxi split with me and Sam");
    eq([b.what, b.amt, b.by, b.mode, b.to.slice().sort()], ["Taxi", "1200", "b", "equal", ["b", "d", "s"]]);
    eq(say("600 baht for beers, Sam and Ben owe me 200 each").cust, {s:200, b:200, d:200});
    const c = say("Taxi to the airport 450 baht split between Sam and Ben");
    eq([c.what, c.amt, c.cur, c.to], ["Taxi to the airport", "450", "THB", ["s", "b"]]);
    eq(say("I paid £30 for the boat, Sam owes 10").cust, {s:10, d:20});
    const d = say("Sam owes me 200 for the hostel"); eq([d.amt, d.to, d.by], ["200", ["s"], "d"]);
  });
  // asking once: a recent position is shared instead of asking the phone again, and one microphone recogniser is reused
  {
    let asks = 0, made = 0;
    const nav = {onLine:true, language:"en-GB", userAgent:"node", geolocation:{getCurrentPosition:(ok) => { asks++; ok({coords:{latitude:13.75, longitude:100.5, accuracy:20}}); }, watchPosition:() => 1, clearWatch(){}}};
    function FakeRec(){ made++; this.start = () => {}; this.stop = () => {}; this.abort = () => {}; }
    const G = load(undefined, {navigator:nav, webkitSpeechRecognition:FakeRec});
    G.locate(false); G.locate(false); G.locate(true, null, true);
    G.listen(() => {}, () => {}); G.listen(() => {}, () => {});
    test("permissions: the phone is asked for its location once, then the recent position is reused; one microphone recogniser", () => {
      eq(asks, 1); ok(G.geoFresh() && G.geoFresh().lat === 13.75); eq(made, 1);
    });
  }
  // sea forecast on boat legs: the WMO scale, and the day's highest waves from Open-Meteo marine
  {
    let asked = "";
    const P = load(undefined, {fetch:u => { asked = String(u); return Promise.resolve({ok:true, json:async () => ({daily:{wave_height_max:[1.6]}})}); }});
    const h = await P.seaFor(9.6, 100.0, "2026-12-01");
    test("experiment tp-sea: the travel day's highest waves from Open-Meteo marine, described on the WMO sea-state scale", () => {
      eq(h, 1.6); ok(/marine-api\.open-meteo\.com/.test(asked) && /wave_height_max/.test(asked) && /start_date=2026-12-01/.test(asked), asked);
      eq([0.3, 0.9, 1.6, 3, 5].map(P.seaState), ["smooth", "slight", "moderate", "rough", "very rough"]);
      ok(P.isBoat({mode:"Ferry"}) && P.isBoat({mode:"Bus + ferry"}) && !P.isBoat({mode:"Bus"}));
    });
  }
  // Friends: two phones and a pretend Firebase that applies the same rules as firebase/database.rules.json
  {
    const {makeFake, DB_URL, API_KEY} = require("./fakefirebase");
    const fb = makeFake(), cfg = {SEA_FIREBASE:{apiKey:API_KEY, databaseURL:DB_URL}, fetch:fb.fetch};
    const P1 = load(undefined, cfg), P2 = load(undefined, cfg), P3 = load(undefined, cfg);
    P1.S.friends.name = "Dylan"; P2.S.friends.name = "Sam"; P3.S.friends.name = "Stranger";
    const me1 = await P1.frMe(), me2 = await P2.frMe(), me3 = await P3.frMe();
    test("friends: every phone gets its own private ID and a 6-letter code", () => {
      ok(me1.uid !== me2.uid && /^[A-Z2-9]{6}$/.test(me1.code) && me1.code !== me2.code);
      eq(fb.root.codes[me1.code], me1.uid); eq(fb.root.users[me2.uid].n, "Sam");
    });
    const added = await P1.frAdd(me2.code.toLowerCase().split("").join(" "));        // typed sloppily: lower case, spaces
    let reqs = await P2.frRequests();
    test("friends: adding by code finds them and asks them to add you back", () => {
      eq(added, "Sam"); eq(P1.S.friends.list[me2.uid].share, true);
      eq(reqs.map(r => [r.n, r.c]), [["Dylan", me1.code]]);
    });
    await P2.frAdd(reqs[0].c, false);                      // Sam adds Dylan back but keeps himself hidden
    let err = ""; try { await P1.frAdd("ZZZZZZ"); } catch(e){ err = e.message; }
    let err2 = ""; try { await P1.frAdd(me1.code); } catch(e){ err2 = e.message; }
    test("friends: an unknown code or your own code is refused", () => { ok(/No one has that code/.test(err), err); ok(/your own/.test(err2), err2); });
    const ubud = {lat:-8.50691234, lng:115.26251234, acc:12};
    const off = await P1.frSendNow(true, ubud, "ok");                 // sharing is off until turned on
    await P1.frSetOn(true);
    const fake = await P1.frSendNow(true, ubud, "test");               // the pretend test location is never sent
    const sent = await P1.frSendNow(true, ubud, "ok");
    const again = await P1.frSendNow(false, ubud, "ok");               // nothing new to send a moment later
    await P2.frPoll(); await P3.frPoll();
    test("friends: your position goes only to friends you share with, only once you switch sharing on (for now, a pretend test location counts)", () => {
      eq([off, fake, sent, again], [false, true, true, false]);
      eq([fb.root.loc[me1.uid].lat, fb.root.loc[me1.uid].lng, fb.root.loc[me1.uid].t], [-8.50691, 115.26251, fb.now]);
      eq(P2.frLocs[me1.uid].lat, -8.50691, "Sam sees Dylan");
    });
    let strangerErr = 0; try { await P3.frDb("GET", `loc/${me1.uid}`); } catch(e){ strangerErr = e.status; }
    let samLoc = null; await P1.frPoll(); samLoc = P1.frLocs[me2.uid];
    test("friends: someone you haven't shared with can't read your location, even with your ID", () => {
      eq(strangerErr, 401); ok(samLoc && samLoc.hidden, "Sam chose to stay hidden, so Dylan can't see him " + JSON.stringify(samLoc));
    });
    await P1.frSetShare(me2.uid, false); await P2.frPoll();
    const hiddenNow = P2.frLocs[me1.uid];
    await P1.frSetShare(me2.uid, true); await P1.frSetOn(false);
    test("friends: hiding from a friend, or turning sharing off, stops them seeing you (and deletes your last position)", () => {
      ok(hiddenNow && hiddenNow.hidden, JSON.stringify(hiddenNow));
      ok(!fb.root.loc || !fb.root.loc[me1.uid], "position deleted when sharing is switched off");
    });
    let forged = 0; try { await P3.frDb("PUT", `loc/${me1.uid}`, {lat:0, lng:0, t:1}); } catch(e){ forged = e.status; }
    let stolen = 0; try { await P3.frDb("PUT", `codes/${me1.code}`, me3.uid); } catch(e){ stolen = e.status; }
    test("friends: nobody can write someone else's location or take their code", () => eq([forged, stolen], [401, 401]));
    const P1b = load(undefined, cfg);                                  // a new phone (or cleared data) is a new person
    test("friends: with Firebase not set up the page explains instead of failing", () => {
      const P0 = load(); eq(P0.frCfg(), null);
      eq(P1b.frCfg().databaseURL, DB_URL);
      eq(load(undefined, {SEA_FIREBASE:{apiKey:"x", databaseURL:"https://evil.example.com"}}).frCfg(), null, "only a Firebase database address is accepted");
    });
    // developer phone: the first to claim it gets it, nobody else; only it can set faces, and only small JPEGs
    const claim3 = await P3.frClaimAdmin().then(() => "ok", e => e.message);
    const claim1 = await P1.frClaimAdmin().then(() => "ok", e => e.message);
    const jpeg = "data:image/jpeg;base64," + "A".repeat(200);
    const set3 = await P3.frSetPhoto(me2.uid, jpeg).then(() => "ok", e => e.message);
    const set1 = await P1.frSetPhoto(me1.uid, "data:image/png;base64,AAAA").then(() => "ok", e => e.message);
    test("friends: only the first phone to claim developer gets it, and photos can only be set by it", () => {
      eq(claim3, "ok", "the stranger's phone claimed first in this test"); eq(claim1, "permission");
      eq(set3, "ok"); eq(set1, "permission", "a non-developer can't set photos");
      eq(fb.root.photos[me2.uid], jpeg);
    });
    // the developer makes Sam a developer: Sam's phone shows Tools › Developer by itself, and hides it again when taken off
    const devBefore = P2.S.dev === true;
    await P3.frDb("PUT", `admins/${me2.uid}`, true); await P2.frDevSync();
    const devOn = [P2.S.dev, P2.toolsInOrder().slice(-1)[0].id];
    P2.S.dev = false; await P2.frDevSync(); const staysOff = P2.S.dev;        // Sam hides it with ELITE POTATO: it stays hidden
    await P3.frDb("DELETE", `admins/${me2.uid}`); await P2.frDevSync();
    test("developers: a phone made a developer gets Tools › Developer without typing anything, and loses it when taken off", () => {
      eq(devBefore, false); eq(devOn, [true, "developer"]); eq(staysOff, false); eq([P2.S.dev, P2.S.devGranted], [false, false]);
    });
    const big = await P3.frSetPhoto(me1.uid, "data:image/jpeg;base64," + "A".repeat(50000)).then(() => "ok", e => e.message);
    const ph1 = await P1.frLoadPhotos(true);
    test("friends: photos are small JPEGs, and every friend's phone loads them", () => { eq(big, "permission"); eq(ph1[me2.uid], jpeg); ok(/<img src="data:image\/jpeg/.test(P1.frAvatar(me2.uid, 24))); });
    test("friends: each friend gets their own colour, you are blue", () => {
      P1.S.friends.list = {a:{n:"A", at:1}, b:{n:"B", at:2}, c:{n:"C", at:3}};
      const cs = ["a", "b", "c"].map(P1.frColor); eq(new Set(cs).size, 3); eq(P1.frColor(me1.uid), "#7FB2D2");
    });
    // the location bug: with the pretend test location on, the app's own GPS position is what's sent
    P1.S.friends.list = {[me2.uid]:{n:"Sam", share:true, at:1}}; P1.S.friends.on = true;
    const sentFake = await P1.frSendNow(true, {lat:13.7, lng:100.5}, "test");
    test("friends: while testing, the pretend location is what friends see", () => { eq(sentFake, true); eq(fb.root.loc[me1.uid].lat, 13.7); });
    // games: Dylan starts Four in a row with Sam (parties/{pid}); only the people in it can see or change it
    const pid = "ptest1";
    const made = await P1.frDb("PUT", `parties/${pid}`, {g:"c4", h:me1.uid, m:{[me1.uid]:"Dylan", [me2.uid]:"Sam"}, j:{[me1.uid]:true}, k:1}).then(() => "ok", e => e.message);
    await P1.frDb("PUT", `invites/${me2.uid}/${me1.uid}`, {g:"c4", n:"Dylan", t:{".sv":"timestamp"}, p:pid});
    const inv = await P2.frDb("GET", `invites/${me2.uid}`);
    const joined = await P2.frDb("PUT", `parties/${pid}/j/${me2.uid}`, true).then(() => "ok", e => e.message);
    const st = {p:[me1.uid, me2.uid], b:".".repeat(42), t:0, last:-1};
    const moved = await P1.frDb("PATCH", `parties/${pid}`, {k:1, s:st}).then(() => "ok", e => e.message);
    const seen2 = await P2.frDb("GET", `parties/${pid}`);
    const status = async p => { try { await p; return "ok"; } catch(e){ return e.status; } };
    const peekParty = await status(P3.frDb("GET", `parties/${pid}`)), peekState = await status(P3.frDb("GET", `parties/${pid}/s`));
    const cheat = await status(P3.frDb("PUT", `parties/${pid}/s/t`, 1)), joinIn = await status(P3.frDb("PUT", `parties/${pid}/m/${me3.uid}`, "Stranger"));
    const takeOver = await status(P3.frDb("PUT", `parties/${pid}`, {g:"c4", h:me3.uid, m:{[me3.uid]:"Stranger"}}));
    const forgeNew = await status(P3.frDb("PUT", `parties/pforged`, {g:"c4", h:me1.uid, m:{[me1.uid]:"Dylan", [me2.uid]:"Sam"}}));
    const ownNew = await status(P3.frDb("PUT", `parties/pown`, {g:"price", h:me3.uid, m:{[me3.uid]:"Stranger"}}));
    test("games: a game is made with yourself in it; the friends invited can join and play; nobody else can see, join or change it", () => {
      eq([made, joined, moved], ["ok", "ok", "ok"]); eq(inv[me1.uid].p, pid); eq(seen2.s.b, st.b);
      eq([peekParty, peekState, cheat, joinIn, takeOver, forgeNew], [401, 401, 401, 401, 401, 401]); eq(ownNew, "ok");
    });
    // faces at the poker table (rtc/{pid}): only the people in the game see the hello; each writes only its own half
    const camOn = await status(P1.frDb("PUT", `rtc/${pid}/on/${me1.uid}`, {s:"abc123", t:{".sv":"timestamp"}}));
    const pairK = [me1.uid, me2.uid].sort().join("_");
    const camX = await status(P2.frDb("PUT", `rtc/${pid}/x/${pairK}/${me2.uid}`, {y:"a", d:"v=0 sdp", s:"s2", to:"abc123", n:1}));
    const camRead = await P2.frDb("GET", `rtc/${pid}`).then(v => JSON.parse(JSON.stringify(v)), () => null);        // a copy: the pretend database hands back its own object
    const camPeek = await status(P3.frDb("GET", `rtc/${pid}`)), camForge = await status(P3.frDb("PUT", `rtc/${pid}/on/${me3.uid}`, {s:"x", t:{".sv":"timestamp"}}));
    const camAsOther = await status(P2.frDb("PUT", `rtc/${pid}/x/${pairK}/${me1.uid}`, {y:"o", d:"v=0", s:"s2", to:"abc123", n:1}));
    const camBig = await status(P2.frDb("PUT", `rtc/${pid}/x/${pairK}/${me2.uid}`, {y:"a", d:"x".repeat(17000), s:"s2", to:"abc123", n:1}));
    const camOldClock = await status(P1.frDb("PUT", `rtc/${pid}/on/${me1.uid}`, {s:"abc123", t:5}));
    const camOff = await status(P1.frDb("DELETE", `rtc/${pid}/on/${me1.uid}`));
    test("poker faces: only the people in the game see who has a camera on; each phone writes only its own hello, sized and stamped", () => {
      eq([camOn, camX, camOff], ["ok", "ok", "ok"]); eq(camRead.x[pairK][me2.uid].to, "abc123", JSON.stringify(camRead)); eq((camRead.on[me1.uid] || {}).s, "abc123", JSON.stringify(camRead));
      eq([camPeek, camForge, camAsOther, camBig, camOldClock], [401, 401, 401, 401, 401]);
    });
    // the poker leaderboard (pkboard/{uid}/{pid_k}): anyone signed in reads it; each phone writes only its own line, a number, stamped
    const lbOk = await status(P1.frDb("PUT", `pkboard/${me1.uid}/${pid}_1`, {n:-450, t:{".sv":"timestamp"}}));
    const lbRead = await P3.frDb("GET", "pkboard").then(v => JSON.parse(JSON.stringify(v)), () => null);
    const lbForge = await status(P3.frDb("PUT", `pkboard/${me1.uid}/${pid}_1`, {n:99999, t:{".sv":"timestamp"}}));
    const lbBad = await status(P1.frDb("PUT", `pkboard/${me1.uid}/${pid}_2`, {n:"lots", t:{".sv":"timestamp"}}));
    const lbExtra = await status(P1.frDb("PUT", `pkboard/${me1.uid}/${pid}_2`, {n:5, t:{".sv":"timestamp"}, x:1}));
    const lbClock = await status(P1.frDb("PUT", `pkboard/${me1.uid}/${pid}_2`, {n:5, t:5}));
    const lbHuge = await status(P1.frDb("PUT", `pkboard/${me1.uid}/${pid}_2`, {n:5e9, t:{".sv":"timestamp"}}));
    test("poker leaderboard: everyone signed in can read it; each phone writes only its own line (a number, stamped by the database)", () => {
      eq(lbOk, "ok"); eq(lbRead[me1.uid][pid + "_1"].n, -450, JSON.stringify(lbRead));
      eq([lbForge, lbBad, lbExtra, lbClock, lbHuge], [401, 401, 401, 401, 401]);
    });
    // the Trip tally: your own row only, but everyone signed in can read it; each finished game counts once, games alone don't
    const ctx = {pid, me:me1.uid, party:{g:"c4", k:1, s:st}};
    await P1.gmRecord(ctx, P1.GAMES.c4, {w:[me1.uid]}); await P1.gmRecord(ctx, P1.GAMES.c4, {w:[me1.uid]});
    const ctx2 = {pid, me:me2.uid, party:{g:"c4", k:1, s:st}};
    await P2.gmRecord(ctx2, P2.GAMES.c4, {w:[me1.uid]});
    await P1.gmRecord({pid:"psolo", me:me1.uid, party:{g:"price", k:1, s:{p:[me1.uid]}}}, P1.GAMES.price, {w:[me1.uid]});
    const t1 = await P3.frDb("GET", `tally/${me1.uid}`), forgeTally = await status(P3.frDb("PUT", `tally/${me1.uid}/c4`, {w:99, p:99}));
    test("games: the Trip tally counts each game once per phone, only against someone, and nobody can change another's", () => {
      eq(t1, {c4:{w:1, p:1}}); eq(fb.root.tally[me2.uid], {c4:{w:0, p:1}}); eq(forgeTally, 401);
    });
    test("frListen falls back to checking every second when there's no live stream", () => {
      eq(P1.frSetIn({a:{b:1}}, "/a/c", 2), {a:{b:1, c:2}}); eq(P1.frSetIn({a:{b:1}}, "/", {z:1}), {z:1}); eq(P1.frSetIn({a:{b:1}}, "/a/b", null), {a:{}});
    });
    // live split groups: Dylan starts one with Sam; both add payments and see the same tally; a stranger can't get in
    const gid = await P1.liveCreateGroup("Bali crew", [me2.uid]);
    const m1 = await P1.liveSplitModel(gid);
    eq(await m1.add({what:"Taxi", amount:"300000", cur:"IDR", by:me1.uid, to:[me1.uid, me2.uid]}), "");
    const g2 = await P2.liveListGroups(), m2 = await P2.liveSplitModel(gid);
    eq(await m2.add({what:"Dinner", amount:"200000", cur:"IDR", by:me2.uid, to:[me1.uid, me2.uid]}), "");
    const m1b = await P1.liveSplitModel(gid), bal = P1.splitBalances({people:m1b.people, items:m1b.items});
    test("live split: a group started with a friend shows up on their phone, and both add to one tally", () => {
      eq(g2.map(g => g.n), ["Bali crew"]);
      eq(m1b.people.map(m1b.name), ["You", "Sam"], "you first, shown as You");
      eq(m1b.items.length, 2); ok(m1b.items.some(x => x.w === "Dinner" && x.add === me2.uid), "Sam's payment is on Dylan's phone");
      near(bal[me1.uid], P1.toGBP(50000, "IDR"), 0.02, "Dylan is owed half the difference");
      near(bal[me2.uid], -P1.toGBP(50000, "IDR"), 0.02);
    });
    // group chats: the same groups; members post text, stickers and place cards; strangers can't read or post; only your own messages can be deleted
    const cid1 = await P1.chatSend(gid, {x:"Sticky waterfall tomorrow? 🛵"});
    const plc = {id:"osm-n123", n:"Bua Tong Sticky Waterfall", c:"cool", city:"Mae Taeng", lat:19.07, lng:99.08, t:["Waterfall"], s:[], tips:[], cc:"th"};
    fb.tick(1000); const cid2 = await P2.chatSendPlace(gid, plc);
    const chat2 = P1.chatList(await P1.frDb("GET", `groups/${gid}/chat`));
    const cardIt = P3.chatPlaceOf(chat2[1].p);
    const chatPeek = await status(P3.frDb("GET", `groups/${gid}/chat`));
    const chatPost = await status(P3.frDb("PUT", `groups/${gid}/chat/zz`, {f:me3.uid, x:"hi", t:1}));
    const chatForge = await status(P2.frDb("PUT", `groups/${gid}/chat/zz`, {f:me1.uid, x:"I owe Sam £50", t:1}));
    const chatDelOther = await status(P2.chatDelete(gid, cid1));
    const chatEmpty = await status(P1.frDb("PUT", `groups/${gid}/chat/zy`, {f:me1.uid, t:1}));
    test("group chats: members send text, emojis and place cards; the card opens the place on a phone that hasn't loaded it", () => {
      eq(chat2.map(m => [m.f, m.x || m.p.n]), [[me1.uid, "Sticky waterfall tomorrow? 🛵"], [me2.uid, "Bua Tong Sticky Waterfall"]]);
      ok(typeof chat2[1].p.snap === "string" && cardIt && cardIt.n === "Bua Tong Sticky Waterfall" && cardIt.lat === 19.07, "the card carries the place " + JSON.stringify(cardIt));
      eq(P3.findPlace("osm-n123") && P3.findPlace("osm-n123").n, "Bua Tong Sticky Waterfall", "and the details sheet can find it");
    });
    test("group chats: strangers can't read or post, nobody can post as someone else, delete another's message or send an empty one", () => {
      eq([chatPeek, chatPost, chatForge, chatDelOther, chatEmpty], [401, 401, 401, 401, 401]);
    });
    await P2.chatDelete(gid, cid2);
    test("group chats: you can delete your own message", () => eq(Object.keys(fb.root.groups[gid].chat || {}), [cid1]));
    const solo = await m1b.add({what:"Snack", amount:"10", cur:"GBP", by:me1.uid, to:[me1.uid]});
    const forOthers = await m1b.add({what:"Gift", amount:"10", cur:"GBP", by:me1.uid, to:[me2.uid]});
    const m1g = await P1.liveSplitModel(gid), gift = m1g.items.find(x => x.w === "Gift");
    test("live split: you're always in your own split, with at least one other person", () => {
      ok(/at least one person/.test(solo), solo); eq(forOthers, ""); eq(gift.to.sort(), [me1.uid, me2.uid].sort());
    });
    await m1g.del(gift.id);
    const plan = P1.splitSettle(bal); await m1b.paid(plan[0].from, plan[0].to, plan[0].gbp);
    const m2b = await P2.liveSplitModel(gid), bal2 = P2.splitBalances({people:m2b.people, items:m2b.items});
    test("live split: Paid settles it for everyone", () => ok(Object.values(bal2).every(v => Math.abs(v) < 0.02), JSON.stringify(bal2)));
    const bad = await m2b.add({what:"x", amount:"5", cur:"GBP", by:me3.uid, to:[me1.uid]});
    let peek = 0; try { await P3.frDb("GET", `groups/${gid}`); } catch(e){ peek = e.status; }
    let sneak = 0; try { await P3.frDb("PUT", `groups/${gid}/members/${me3.uid}`, "Stranger"); } catch(e){ sneak = e.status; }
    let post = 0; try { await P3.frDb("PUT", `groups/${gid}/items/zz`, {w:"x", a:1, c:"GBP", by:me3.uid, to:{}, t:1}); } catch(e){ post = e.status; }
    test("live split: only members can see or add to a group, and only members can be the payer", () => {
      ok(/who paid/.test(bad), bad); eq([peek, sneak, post], [401, 401, 401]);
    });
    await m2b.del(m2b.items.find(x => x.w === "Taxi").id);
    const m1c = await P1.liveSplitModel(gid);
    test("live split: a deleted payment goes from everyone's phone, and the last copy is kept for no signal", () => {
      ok(!m1c.items.some(x => x.w === "Taxi")); ok(P1.liveStore()[gid].items && Object.keys(P1.liveStore()[gid].items).length === 2);
    });
    // messages: a developer adds a sticker; anyone sends it to a friend; only the friend can read it, and only as themselves
    const stk = await P3.frAddSticker("Cooked", "data:image/png;base64,AAAA").then(x => x, e => "ERR " + e.message);
    const notDev = await P2.frAddSticker("Nope", "data:image/png;base64,AAAA").then(() => "ok", e => e.message);
    const stickers2 = await P2.frLoadStickers(true);
    const mid = await P2.frSendSticker(me1.uid, stk);
    let forgedMsg = 0; try { await P3.frDb("PUT", `msgs/${me1.uid}/zz`, {f:me2.uid, s:stk, t:1}); } catch(e){ forgedMsg = e.status; }
    let peekMsg = 0; try { await P3.frDb("GET", `msgs/${me1.uid}`); } catch(e){ peekMsg = e.status; }
    const inbox = await P1.frDb("GET", `msgs/${me1.uid}`);
    test("messages: stickers come from a developer phone, friends send them, only the receiver reads them", () => {
      ok(/^k/.test(stk), stk); eq(notDev, "permission"); eq(stickers2[stk].n, "Cooked");
      eq(inbox[mid].f, me2.uid); eq(inbox[mid].s, stk); eq([forgedMsg, peekMsg], [401, 401]);
    });
    // own idea (c), meet-up spot: a friend sends "meet here at 20:00", it lands in your inbox like a sticker, with the spot
    const sentTo = await P2.meetSend({lat:13.758123456, lng:100.497654321}, "20:00", "Outside the 7-Eleven");
    const inbox2 = await P1.frDb("GET", `msgs/${me1.uid}`), meet = Object.values(inbox2).find(x => x.s === "meet");
    test("experiment meetup: a meet-up spot reaches friends under the same rules as stickers, with the time, note and spot", () => {
      ok(sentTo >= 1, "sent to " + sentTo); ok(meet && meet.f === me2.uid, JSON.stringify(inbox2));
      eq(meet.m, {lat:13.75812, lng:100.49765, w:"20:00", n:"Outside the 7-Eleven"});
      const h = P1.meetMsgHTML(meet); ok(/meet at <b>20:00<\/b>, Outside the 7-Eleven/.test(h) && /destination=13\.75812/.test(h), h);
    });
    // experiment push: a phone with the worker set up asks it to notify the friend after a sticker or an "I'm lost" alert
    {
      const calls = [], pushUrl = "https://sea-trip-push.example.workers.dev";
      const P4 = load(undefined, {SEA_FIREBASE:cfg.SEA_FIREBASE, SEA_PUSH:{url:pushUrl, key:"B" + "x".repeat(86)},
        fetch:(u, o) => String(u).startsWith(pushUrl) ? (calls.push({u:String(u), o}), Promise.resolve({ok:true, status:200, json:async () => ({ok:true})})) : fb.fetch(u, o)});
      P4.S.friends.name = "Tester"; await P4.frMe(); P4.S.friends.list = {[me1.uid]:{n:"Dylan"}};
      // adopted for everyone (Dylan, 23 Nov 2026): no switch any more, every phone with the worker set up notifies
      await P4.frSendSticker(me1.uid, stk); await new Promise(r => setTimeout(r, 50));
      const noCfg = load(undefined, {}); noCfg.expSet("push", true);
      test("push (adopted): set up, a sticker asks the worker to notify the friend (with the sender's token); not set up, it says so", () => {
        ok(P4.exp("push") && noCfg.exp("push"), "on for everyone");
        eq(calls.length, 1); eq(calls[0].u, pushUrl + "/send"); eq(JSON.parse(calls[0].o.body), {to:me1.uid, kind:"msg"}); ok(/^Bearer h\./.test(calls[0].o.headers.Authorization));
        ok(P4.pushCfg() && !noCfg.pushCfg()); ok(/Not set up yet/.test(noCfg.pushHTML()) && /PUSH-SETUP\.md/.test(noCfg.pushHTML()));
      });
    }
    test("developer mode: typing ELITE POTATO in the map search switches it on and off", () => {
      eq(P1.frDevCode("elite potato"), false); eq(P1.frDevCode(" ELITE  POTATO "), true); eq(P1.S.dev, true); eq(P1.toolsInOrder().slice(-1)[0].id, "developer");
      eq(P1.frDevCode("ELITE POTATO"), true); eq(P1.S.dev, false); ok(!P1.toolsInOrder().some(t => t.id === "developer"), "the Developer tool hides again");
    });
    // a developer renames a sticker: friends' phones show the new name
    await P3.frRenameSticker(stk, "Sent it");
    let renameNo = 0; try { await P2.frDb("PUT", `stickerIndex/${stk}`, "Hacked"); } catch(e){ renameNo = e.status; }
    const stickers2b = await P2.frLoadStickers(true);
    test("messages: a developer can rename a sticker, nobody else can", () => { eq(stickers2b[stk].n, "Sent it"); eq(renameNo, 401); });
    // only the developer phone (P3 here) can take people out or delete the group; members can still add people
    const itemsBefore = Object.keys(fb.root.groups[gid].items || {}).length;
    const notDevDelete = await P1.liveDeleteGroup(gid).then(() => "ok", e => e.status || e.message);
    const stillThere = !!(fb.root.groups[gid] && fb.root.groups[gid].members[me2.uid]);
    await P1.frDb("PUT", `groups/${gid}/members/${me3.uid}`, "Dev");
    const notDevRemove = await P1.liveRemoveMember(gid, me2.uid).then(() => "ok", e => e.status || e.message);
    // a developer who isn't the owner can't either, once the owner is set; the owner (P3 here) can
    await P3.frCheckAdmin(); const ownerBefore = P3.frIsOwner();
    const notOwnerClaim = await P1.frClaimOwner().then(() => "ok", e => e.message);       // P1 isn't a developer
    await P3.frClaimOwner(); const ownerAfter = P3.frIsOwner();
    const secondClaim = await P3.frDb("PUT", "owner", me1.uid).then(() => "ok", e => e.message);
    await P3.liveRemoveMember(gid, me2.uid);
    test("split groups: only the owner's phone, claimed once by a developer, can delete groups or take people out", () => {
      eq([ownerBefore, notOwnerClaim, ownerAfter, secondClaim], [false, "permission", true, "permission"]);
    });
    const sansSam = Object.keys(fb.root.groups[gid].members).sort();
    await P2.liveListGroups();
    const samGroups = P2.liveGroupsCached().map(g => g.id);
    test("live split: only the developer can take someone out of a group or delete it", () => {
      eq(notDevDelete, 401); ok(stillThere, "a member's delete didn't touch the group"); eq(Object.keys(fb.root.groups[gid].items || {}).length, itemsBefore, "or its payments"); eq(notDevRemove, 401);
      eq(sansSam, [me1.uid, me3.uid].sort()); ok(!samGroups.includes(gid), "Sam no longer sees the group");
    });
    // "I'm lost": your number goes only to friends; the alert reaches each friend, with the call link
    P1.frState().callLink = "";
    await P1.frSavePhone("+44 7700 900123", "https://call.whatsapp.com/voice/abc123");
    const badNum = await P1.frSavePhone("07700", "").then(() => "ok", e => e.message);
    const sosSent = await P1.frSosSend();
    const sosAtSam = fb.root.sos && fb.root.sos[me2.uid] && fb.root.sos[me2.uid][me1.uid];
    const samSees = await P2.frPhoneOf(me1.uid), strangerSees = await P3.frPhoneOf(me1.uid);
    let forgeSos = 0; try { await P3.frDb("PUT", `sos/${me2.uid}/${me1.uid}`, {t:1, n:"Fake"}); } catch(e){ forgeSos = e.status; }
    test("I'm lost: friends get the alert and can see your number; nobody else can", () => {
      ok(sosSent >= 1, "sent to " + sosSent); eq(sosAtSam.cl, "https://call.whatsapp.com/voice/abc123"); eq(sosAtSam.n, P1.frState().name);
      eq(samSees, "+447700900123"); eq(strangerSees, null); eq(forgeSos, 401); ok(/country code/.test(badNum), badNum);
    });
    // a trip shared live: Sam (a friend switched on) sees the route; someone not switched on can't read it
    await P1.trkSetShare([me2.uid]);
    await P1.trkSendLive({name:"Bangkok walk", start:1, end:null, pts:[[13.75, 100.5, 1000], [13.76, 100.51, 61000]]}, true);
    const samTrip = await P2.trkFriendTrip(me1.uid), strangerTrip = await P3.trkFriendTrip(me1.uid);
    await P1.trkSetShare([]);
    const afterStop = await P2.trkFriendTrip(me1.uid);
    test("Trips: a trip shared live reaches the friends switched on, nobody else, and stops when sharing is switched off", () => {
      ok(samTrip && samTrip.name === "Bangkok walk" && samTrip.pts.length === 2 && samTrip.pts[1][2] === 61000, JSON.stringify(samTrip));
      eq(strangerTrip, null); eq(afterStop, null);
    });
    // the developer (P3) shares a Google key with the friends they pick; usage counts reach only developers
    await P2.gkAsk();
    const asks = JSON.parse(JSON.stringify(await P3.frDb("GET", "gkeyask")));        // a copy: Let them clears it later
    await P3.gkShareKey("test-google-key");
    await P2.gkSync(true); const before = P2.googleKey();
    let peekKey = 0; try { await P2.frDb("GET", "gkey"); } catch(e){ peekKey = e.status; }
    await P3.gkApprove(me2.uid, true); await P2.gkSync(true); const after = P2.googleKey();
    await P3.gkApprove(me2.uid, false); await P2.gkSync(true); const dropped = P2.googleKey();
    P2.statBump("photo"); P2.statBump("photo"); P2.statBump("v-map"); await P2.statFlush();
    const allStats = await P3.frDb("GET", "stats"), sumd = P3.statSum(allStats, 7);
    let peekStats = 0; try { await P1.frDb("GET", "stats"); } catch(e){ peekStats = e.status; }
    test("Google key: the developer shares it with friends they switch on; usage counts reach only developers", () => {
      ok(!!(asks && asks[me2.uid]), "Sam's ask reached the developer"); eq(before, ""); eq(peekKey, 401); eq(after, "test-google-key"); eq(dropped, "");
      eq(sumd[me2.uid].photo, 2); eq(sumd[me2.uid].views.map, 1); eq(peekStats, 401);
    });
    test("usage counts can be shown for today, the last 7 days, the last month or all time", () => {
      const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      const st = {u:{n:"Sam", d:{[day(0)]:{photo:1}, [day(3)]:{photo:2}, [day(20)]:{photo:4}, [day(200)]:{photo:8}}}};
      eq(P3.STAT_PERIODS.map(p => [p[1], P3.statSum(st, p[2]).u.photo]), [["Today", 1], ["Last 7 days", 3], ["Last month", 7], ["All time", 15]]);
    });
    // deleting a live split group: gone for every member
    await P3.liveDeleteGroup(gid);
    const after2 = await P2.liveListGroups(), raw = fb.root.groups && fb.root.groups[gid];
    test("live split: deleting a group removes it, and its payments, for everyone in it", () => {
      eq(after2.map(g => g.id).includes(gid), false); ok(!raw || (!Object.keys(raw.items || {}).length && !Object.keys(raw.members || {}).length && !raw.n), JSON.stringify(raw)); ok(!P3.liveStore()[gid]);
    });
    // anyone can remove a friend (an old phone, a laptop): they stop seeing you, and their old request doesn't pop back up
    await P1.frSetShare(me2.uid, true);
    await P2.frDb("PUT", `requests/${me1.uid}/${me2.uid}`, {n:"Sam", c:"OLDREQ"});
    await P1.frRemove(me2.uid);
    const reqsAfter = await P1.frRequests(), shareAfter = fb.root.share && fb.root.share[me1.uid] && fb.root.share[me1.uid][me2.uid];
    let goneLoc = "ok"; try { await P2.frDb("GET", `loc/${me1.uid}`); } catch(e){ goneLoc = e.status; }
    fb.tick(5000); await P2.frDb("PUT", `requests/${me1.uid}/${me2.uid}`, {n:"Sam", c:"NEWREQ", t:fb.now});
    const reqsNew = await P1.frRequests();
    test("removing a friend: they're off your list, can't see you, and their old request stays gone (a new one still shows)", () => {
      ok(!P1.frState().list[me2.uid]); ok(!shareAfter, "sharing with them is switched off"); eq(goneLoc, 401);
      ok(!reqsAfter.some(r => r.uid === me2.uid), "old request hidden"); ok(reqsNew.some(r => r.uid === me2.uid), "a new request shows");
    });
  }
  // notifications when the app is closed: push/worker.js against a pretend phone and the pretend Firebase
  await require("./push").run(test, ok, eq).catch(e => test("push worker tests ran", () => { throw e; }));
  // poker (js/poker-core.js): the rules, the fair dealing and cheating. It uses no experiments, so it runs in the first pass only.
  if (!EXPON) await require("./poker").run(test, ok, eq).catch(e => test("poker tests ran", () => { throw e; }));
  // chess (js/chess-core.js, js/chess.js): the same, first pass only
  if (!EXPON){ require("./chess")(A, (c, t) => test(t, () => ok(c, t))); require("./chess").table(A, test, ok, eq); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
