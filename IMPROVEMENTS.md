# Improvements pass (started 23 Nov 2026, before flying on 26 Nov)

A running log: what was checked, what was found, what changed, what was skipped and why.
Anything users can see that changed is an **experiment** (off by default, Tools › Developer › Experiments).
Pure bug fixes and invisible fixes are not.

## Phase 1: audit

### How it was checked
- `node tests/audit.js`: a 393 x 852 phone visits every tab and every Tools page (24 screens) with the pretend location in
  **Bangkok**, **Koh Phangan** and **Siem Reap**, and reports JavaScript errors, anything wider than the screen, tap targets under
  32 px, icon buttons with no label, empty links and broken pictures.
- `node tests/audit-offline.js`: first load on slow 4G (1.6 Mbit/s, 150 ms), memory with central Bangkok loaded, scrolling a long
  list, then Bangkok saved for offline and every tab opened in airplane mode.
- Facts on the route re-checked against gov.uk (its content API, fetched 23 Nov 2026): entry rules and emergency numbers for
  Thailand, Cambodia and Vietnam.
- Firebase rules (`firebase/database.rules.json`) read line by line.

### What was found
| # | Finding | How bad on the trip | Done |
|---|---|---|---|
| 1 | No JavaScript errors on any of the 72 screen visits, and nothing makes the page scroll sideways. | Good news | – |
| 2 | Settings › Testing: the "Pretend I'm in" menu stuck out 11 px past the screen edge (its padding was added on top of its width). | Small | Fixed (all `.field` menus and boxes now size with their padding included) |
| 3 | Chips that run past the screen edge (Munch, Activities, Translator, Emergency) are in rows that scroll sideways on purpose. | None | Audit taught to skip them |
| 4 | Small tap targets: only links inside sentences (sources, credits), which the accessibility guidelines exempt. Every button and icon is 32 px or more, and every icon button has a VoiceOver label. | None | – |
| 5 | Offline: after saving Bangkok, all 18 tabs and Tools pages open in airplane mode with no errors and nothing blank. Lists come from the saved city; pages that need signal (weather, translator, Friends, currency rates) say so. | Good news | – |
| 6 | Speed: on slow 4G the map is ready in about 5.5 s, with about 830 KB downloaded (GitHub Pages compresses the files; the test server now does the same so the numbers match). Memory with central Bangkok loaded is about 51 MB; scrolling the Munch list is smooth (20 steps in 0.3 s). | Fine | Test server compresses like the live site |
| 7 | Facts: Thailand visa-free stay 30 days (since 15 Sep 2026), digital arrival card (TDAC) within 3 days before arriving, emergency 191 / 1155 / 1669 / 199. Cambodia: visa needed, 30 days, e-visa at least 4 days ahead, 117 / 118 / 119. Vietnam: visa-free 45 days, 113 / 114 / 115 / 112. **All match what the app says.** | – | "Checked" dates for Thailand and Cambodia moved to 23 Nov 2026 |
| 8 | The map's base streets and the Wikimedia photos can't be reached from the test machine, so they weren't part of the speed or offline check. | – | Note only |

### Firebase rules: what's protected, and the risks
Protected properly: your location (`loc`) is readable only by the friends you switched "Sees you" on for; phone numbers (`phones`)
only by the friends you allow; messages, SOS alerts, invites and friend requests only by the person they're addressed to; live split
groups only by their members; the Google key only by developers and the friends a developer switched on; usage counts only by developers.

Risks, smallest first:
1. **Anyone with the app can sign in** (anonymous sign-in is how it works). Someone who somehow learned a person's private ID could
   send them a message, an invite, a friend request or a fake "I'm lost" alert. They can't read anything back. IDs are never shown
   in the app; friend codes are 6 random characters (about a billion possibilities).
2. **Message and alert sizes aren't capped**, so a malicious app user could write large junk into someone's inbox. Low risk with
   six mates; worth a size limit if the app goes public.
3. **Developers can make other developers**, and every developer can delete split groups, set everyone's photo, share the Google key
   and read usage. Phase 2 ties deleting groups to your phone only.
4. **No rate limits**: on the free plan, someone could fill the database. Firebase's free-plan limits stop the bill at £0 (the
   project has no card), so the worst case is the app's Friends features stop until the next month.

## Phase 2: split costs and alerts

### 1. Only Dylan's phone deletes split groups (done, not an experiment: a permissions fix)
Before: the Delete button showed on any developer phone, and the rules let any developer delete a group or take someone out.
Now there's an **owner** (`owner/` in Firebase): a developer phone claims it once (Tools › Developer › Owner), and from then on the
rules only let the owner delete a group's name or take people out, which is what deleting a group needs. The button shows only on the
owner's phone. Adding people, adding and deleting payments and everything else in Split costs are unchanged.
**Dylan must re-publish the rules and claim owner on his phone** (FIREBASE-SETUP.md).

### 2. Notifications when the app is closed: not done yet
Needs a Cloudflare Worker that signs and encrypts Web Push messages, a push handler in the service worker, a subscribe step on
each phone and PUSH-SETUP.md for Dylan's accounts and keys. It can't be tried end to end from here (no iPhone, no Cloudflare
account), and a half-built version would be worse than none. Left for a phase of its own.

### 3. Calmer zoomed-out map: not done yet
One bubble per destination means replacing the per-category clusters at low zoom with a single layer; it touches the busiest code in
the app (`refreshMapData`), so it was left rather than rushed before the flight.

## Phase 3: transport

### Route check (`node tests/audit-route.js`)
Every leg of the route and every pair of neighbouring stops was run through the planner. Found:
| Finding | Done |
|---|---|
| **Detours through another country**: Bangkok → Pai via a flight to Luang Prabang (Laos); Siem Reap → Phnom Penh via Bangkok; Phnom Penh → Saigon via Singapore. | Fixed (bug fix): a trip inside one country stays in it; a trip between two countries only goes through a third if that's quicker than every way that doesn't |
| **The long way round**: Bangkok → Pai via Phuket (5 h slower, an extra unpriced flight). | Fixed: a journey goes if another is at least 30% quicker, no dearer, with no more legs and no more unpriced legs. Cheaper slow options (the Bangkok → Chiang Mai bus, bus + minivan to Pai) stay |
| **Koh Tao → Koh Phangan direct ferry has no saved price**, so Fastest shows "check live". | Not fixed: needs a sourced fare (Lomprayah / Seatran); 12Go and Rome2Rio can't be read from the test machine |
| **Ho Chi Minh City → Hoi An → Hanoi only offers unpriced flights**; the Reunification Express trains (the classic way, overnight) aren't in the network. | Not fixed: needs Vietnam Railways or 12Go timetables and fares, which can't be read from here. Top of the list for a session that can reach them |
| **No land crossing Thailand ↔ Cambodia in the planner**: matches the FCDO advice against travel within 20 km of that border; the Cambodia guide already says so. | – |
| Fastest / Cheapest badges on the route: all correct after the fixes above. | – |

### Built as experiments (all off; Tools › Developer › Experiments)
- **tp-group**: with 2+ people chosen, journeys show the group total and the price each, in local money and pounds.
- **tp-saved**: save a journey from its sheet (kept whole on the phone, so it opens offline) and pin one as "our next journey" at the top of Transport.
- **tp-border**: overland legs into another country get a card from gov.uk: the visa to sort first, the stamp to check, unofficial fees to watch for (the Thailand–Cambodia land border warning too).
- **tp-sea**: boat legs show the waves forecast for the travel day (Open-Meteo marine, free), described on the WMO sea-state scale, with a warning from "moderate" up.

### Not built, and why
- **4 Departure times, 5 day-of-travel cards, 8 booking pressure, 9 getting around town fares**: each needs sourced timetables,
  pier and office details, sell-out patterns or fares. The sources that have them (12Go, Rome2Rio, operators) can't be read from
  the test machine, and the rules say never to invent them.
- **6 Comfort and overnight**: the network doesn't record departure times or bus class for most legs, so "overnight" and
  "sleeper" can't be told apart honestly yet. Comes with the timetables above.
- **13 Own ideas** (suggested, not built): (a) "Leave by" times on a saved journey, from the planner's journey time plus the
  airport/pier allowance; (b) a "who's booked" tick per person on a saved journey, shared through the live split group, so the
  group knows who still needs a ticket.

## Pass 2, part A: transport data and transport experiments (23 Nov 2026)

This ran in a cloud session (Dylan's PC wasn't connected). 12Go and Rome2Rio still refuse automated visits (their own servers
answer "403"), so the facts come from Seat 61, SiamTickets (which publishes Lomprayah, Seatran, Songserm, Andaman Wave Master,
Prem Pracha and Nakhonchai Air timetables and fares), AirAsia's own route pages, Vietnam Airlines' route pages and Wikivoyage.
Vietjet's and Bangkok Airways' pages only work in a full browser, so nothing was taken from them.

### Route check, before → after (`node tests/audit-route.js`)
| Leg | Before | After |
|---|---|---|
| Koh Tao → Koh Phangan | direct boat had no price ("check live") | **450–600 baht** (Lomprayah catamaran 600, Laemsor ferry 450, Songserm 500), Mae Haad → Thong Sala |
| Ho Chi Minh City → Hoi An | flight with no price | flight **from 817,000 dong** (Vietnam Airlines); with tp-overnight on, the **Reunification Express** night train too (661,000–1,274,000 dong, Seat 61) |
| Hoi An → Hanoi | flight with no price | flight **849,000–968,000 dong**; with tp-overnight on, the night train (567,000–1,137,000 dong) |
| Koh Samui / Krabi → Ao Nang | taxi with no price | **white songthaew 60 baht** (80 after 6 pm), Krabi Town ↔ Ao Nang |
| Chiang Mai → Phuket | no price | **4,086–9,000 baht** (AirAsia, December) |
| Bangkok → Phnom Penh, Saigon, Hanoi, Da Nang, Luang Prabang, Vientiane, Singapore, Phu Quoc; Chiang Mai → Luang Prabang | no price | AirAsia's lowest fare each day in Dec 2026–Jan 2027 |
| Ho Chi Minh City → Hanoi | no price | 888,000–1,610,000 dong (Vietnam Airlines) |
| Bangkok → Siem Reap | no price | **still "check live"**: AirAsia doesn't fly it and Bangkok Airways' page can't be read here |

Saved timetables (for tp-times) now exist for: Bangkok ⇄ Chiang Mai trains (Seat 61) and Nakhonchai Air buses, Chiang Mai → Pai
minivans, Koh Tao → Koh Phangan, Koh Phangan → Koh Samui, Koh Phangan → Ao Nang, Krabi → Koh Phi Phi, Koh Phi Phi → Phuket, and
the Reunification Express both ways (Saigon ⇄ Da Nang ⇄ Hanoi). Scripts: `tools/transport-asia.js` (Vietnam trains, flight fares)
then `tools/transport-route.js` (the Thai route), both re-runnable.

### New experiments (all off)
- **tp-times**: legs with a saved timetable show today's next departures and the last one (local time where the leg starts),
  or every departure on a chosen date. Always labelled a saved timetable, not live.
- **tp-day**: an "On the day" card per leg: the pier or station, where it arrives, how early to be there, luggage limit, tips.
- **tp-overnight**: night trains and sleeper buses are offered even when flying is quicker, marked "saves a night's gaff, about £X"
  (the middle price of our researched hostels where it leaves from), and that saving counts towards Cheapest. Bangkok → Chiang Mai
  keeps the flight and adds the sleeper train; Saigon → Hoi An adds the Reunification Express, which becomes Cheapest.
- **tp-book**: "When to book": Koh Phangan boats within 3 days of a Full Moon Party (24 Dec, 31 Dec, 22 Jan), Thai trains at New
  Year (book the day booking opens, up to 6 months ahead), Thai 1st-class sleepers, and Vietnamese train booking (60 days ahead;
  Tet). A "Book ahead" tag on the journey card. The sources give no number of days for the ferries, so it says "as soon as you know".
- **tp-town**: "Getting around <town>" on Transport for the 15 stops on our route (BTS/MRT, river boats, songthaews, taxis,
  scooters, tuk-tuks, with Wikivoyage's fares), and a button that copies the destination for Grab or Bolt. Neither app publishes
  a link that fills in a destination, so copying is the honest version.

### Not done in part A, and why
- Bangkok → Siem Reap fare (above). Cambodian bus departure times: Seat 61's Cambodia page doesn't list them cleanly.
- Booking pressure around Christmas for flights and ferries: no source gives a number of days, so nothing was added.

## Pass 2, part B: life on the road (23 Nov 2026)

All in `js/road.js` (loaded after `js/detail.js`), every part an experiment, off by default. Facts are from each town's
Wikivoyage page (read 23 Nov 2026), Seat 61, AirAsia's Full Moon Party guide and gov.uk, named next to each one.

| Switch | What it does |
|---|---|
| **fair-price** | Tools › Fair price: type or say "tuk-tuk 3 km", "beer in a bar", "massage", "scooter a day", "laundry", "street food" and get the usual price where you are, with its source. Taxi and tuk-tuk fares reuse the existing estimates (Bangkok meter, Cambodian app fares), marked est. Where no source gives a price (a massage in Vietnam, say) it says so instead of guessing. |
| **headsup** | Tools › Heads-ups: the known scams at each stop on our route, the one you're in first: the gem scam and "it's closed today" (Bangkok, Chiang Mai), scooter "damage" (Koh Tao), jet-ski "damage" (Phuket), fake and torn dollars (Siem Reap), bag snatching and fake monks (Phnom Penh), taxi meters (Hanoi). |
| **events** | Tools › Events: Father's Day in Bangkok (5 Dec), Full Moon Parties (24 Dec, 31 Dec countdown, 22 Jan, 22 Feb), Bangkok's New Year fireworks, Hoi An's motorbike-free full-moon nights, and Tết's window. Moving dates say "check before you go"; past ones are greyed. |
| **arrival** | The first real GPS fix in a new stop shows a small "Welcome to <town>" note (it never covers what you're doing); its **Arrival tips** button opens the card: the ways in from the airport with their saved prices, getting around, a fair 5 km fare, the nearest ATM, SIM shop and 7-Eleven (from the map data) and the local heads-ups. Once per stop. |
| **journal** | "Mark as been here" on every place; Tools › Trip journal: a map of the stops reached (in order) and the places been, and **Trip wrapped**: km between stops (as the crow flies), countries, stops, places, nights (each date the app saw you on the road) and the top three game winners from the Trip tally. Stops are only recorded from real GPS, never the pretend location. |

### Item 19: our own three ideas (suggested here first, then built)
1. **Leave by** (switch `leave-by`): on a journey whose first boat, train or bus has a saved timetable, "Leave by 08:55 to make the
   09:30": the next departure, minus how early the operator asks you to be there, minus the ride there from where you are
   (worked out at 25 km/h, marked est.). The thing everyone asks the morning of a travel day.
2. **Visa countdown** (switch `visa-count`): Tools › Visa countdown: days left in Thailand (30), Cambodia (30, e-visa) and Vietnam
   (45) from the day you arrived (noted from the first GPS fix in the country; editable, and it says the passport stamp is the
   one that counts). Overstaying costs a fine every day, and six people lose track.
3. **Meet-up spot** (switch `meetup`): Friends › Meet up sends every friend "meet at 20:00, outside the 7-Eleven" with the spot;
   it pops up on their phones like a sticker, with Directions. Uses the existing message rules: nothing to re-publish.

### Not done in part B
- Fair prices for SIM cards in Thailand and Vietnam, massages in Vietnam, laundry in Vietnam: the pages read didn't give one.
- Heads-ups for Pai, Ao Nang, Koh Phi Phi, Ho Chi Minh City, Da Nang and Hoi An: Wikivoyage's "Stay safe" sections for those
  either had no scam or couldn't be fetched (Wikivoyage rate-limited the session for Koh Phi Phi and Ho Chi Minh City).

## Pass 2, Phase 2 leftovers (23 Nov 2026)
- **push** (experiment, off): notifications when the app is closed, for "I'm lost", stickers and meet-ups. A free Cloudflare
  Worker (`push/worker.js`) sends them with standard Web Push (encrypted to the phone, signed with the app's own key; WebCrypto
  only, no paid service). It reads the friend's notification address with the sender's own Firebase login, so the database rules
  decide who may notify whom (new `push/` and `pushok/` rules: a phone lets its own friends notify it). The words are fixed in the
  worker, so nothing else can be sent through it, and it stores nothing. **Dylan's steps are in PUSH-SETUP.md**; until
  `window.SEA_PUSH` is in `config.js` the app just says "not set up yet". Tested in Node: a pretend phone decrypts what the worker
  sends, the signature verifies, a stranger is refused. It can't be tried on a real iPhone from here.
- **map-calm** (experiment, off): zoomed out, stays, food and activities show only our researched places, clustered by category,
  instead of count bubbles everywhere, and the map says so; zoom in for everything. A category with no researched place in view
  (most of Laos, say) keeps its counts, so the map is never blank. (One bubble per destination was the other option; it would have
  needed a new kind of layer that mixes the category colours, which breaks the colour rule.)

## Pass 2, part C: polish and tidy (23 Nov 2026)
- **late-open** (experiment, off): from 10 pm to 5 am (the phone's clock), Gaffs, Munch, Activities and the map's list show
  places open now first, then those whose hours we don't know, then the closed ones; each group keeps its usual order.
- **Adopted experiments tidied** (no switch: invisible): the old "off" code of all 14 adopted experiments is gone (about 35 lines
  across 11 files, plus the map's unused Map/List toggle and zoom buttons that only the off branch drew). `exp()` already returned
  true for them, so nothing changes for anyone; `npm test` passed before and after. Their ids stay in `EXP_ADOPTED` because some
  CSS hangs off the `x-<id>` classes.
- **Empty and loading states**: every new page says something when there's nothing to show (Fair price: "Try one of these…" or
  "No sourced price … yet"; Trip journal: "It fills in as you travel"; the arrival card's nearest places: "Looking…", then "none
  found within 5 km"; map-calm keeps counts where there's no researched place, so the map is never blank).
- **Docs**: CLAUDE.md (new files, data fields, the full list of switches), progress.md (a summary at the top) and
  TRAVELLER-IDEAS.md (where each of its top 15 stands) are up to date.
- Not done: a full spacing/button-size/corner pass over the older screens. The 23 Nov audit (part 1) found nothing over the
  screen width and every button at 32 px or more, so there was no specific fault to fix, and a broad restyle the week of the
  flight would be a risk for no clear gain.

## Evening of 23 Nov 2026: Dylan's list (merged on top of the phase 4–6 work)

- **Top fade**: only on the map now, and it stops above the search bar (it was misting its top edge, and showed on every page).
- **Funny mode intro** (Tommy and the key): the video was kept with the app's files, which every update throws away, so after an
  update it had to download again and gave up after 6 seconds. It now has its own store that updates leave alone, is fetched ahead
  of time, gets 15 seconds, and also plays when the app comes back after 10+ minutes away (iPhones resume rather than restart).
- **The app opens on the map with nothing selected.**
- **Munchies**: Tom slides in from the left and away to the right, no dark box, the line in big text on its own.
- **Tools › Trips** (new): Start a trip / End trip, the route from the phone's GPS while the app is open (dashed where it was
  closed), photos from the library placed by their own location or by the route at the time they were taken, a Photos switch.
- **I'm lost with the app closed**: the phase 5 `push` experiment (Cloudflare worker, PUSH-SETUP.md) is now on for everyone. My own
  separate version from earlier the same evening was dropped in its favour (both used the same Firebase paths).
- **Transport prices**: `node tools/transport-fares.js` filled 53 more unpriced legs and added Lomprayah's Bangkok/Hua Hin to Koh Tao,
  Koh Phangan and Samui tickets: Lomprayah's booking API, Baolau (operator fares), Seat 61, Wikivoyage, BusOnlineTicket, and Kiwi.com
  for 24 flights (the lowest one-way fare seen, shown as "from £x … check live"). Legs priced by phase 4 were left alone.
  Left without a price: 38 of 247, none on the route; every stop on the route has a fully priced way to the next (a unit test checks).
- **Journey cards**: the "so far, not counting…" note wraps instead of running off the card.

## 24 Nov 2026: Dylan's big list (filters, games, far more places)
- Lists: a maximum price no longer hides places with no saved price (they follow under "No saved price"); this was the "only 3 places,
  whatever the sort" bug. Reviews slider 1-5 stars (map star chips too); Villas & apartments chip; Activities sorts like the others; type a
  town in Where are you looking? and Measured from; Munch shows Google's kind of place when OpenStreetMap doesn't say what's sold.
- Fade: none on other pages; on the map it ends at the bottom of the search bar. Surf never says "none here". Transport maps taller.
- Chiang Mai → Pai: the minivan (150–250 baht) is the cheapest dependable way; the 80-baht songthaew usually refuses foreigners (noted on the leg).
- About 2,800 researched places from Wikivoyage's listings for Thailand, Cambodia and Vietnam (Phnom Penh 5 → about 70, Siem Reap 5 → 116,
  Hanoi 6 → 110, Bangkok 40 → over 600), each with Wikivoyage as the source and its last-edit date, the price as written.
- Games: drag/turn boats, a drawn sea, developer peek; Guess the price always with a photo and distances, typed guesses kept, photos
  preloaded; Where in SEA; full-screen games with a two-step exit and held popups; Trip tally shared with the split-costs group.
- Photos: Google's daily allowance per phone (30) is why only a few cards show photos; raising it costs money, so it's Dylan's call.
  Free photos: tools/photo-near.js (Commons, by place and name) is running across about 12,500 places.


## Trip money experiments (6 Dec 2026)

Dylan asked for new Trip money features, each with its own switch (Tools › Developer › Experiments, all off by default). Research
(travel budget apps such as TravelSpend and Trail Wallet, and backpacker budget guides for South-East Asia) pointed to: per-country
daily budgets (costs differ a lot between countries), alcohol as the usual budget-breaker, ATM fees, tags, receipt photos, and
splitting with mates. Built and tested at 393 px:

- **tm-forecast**: under the money pot, how many days it lasts at your usual spending, and what a day makes it last to the trip's end date.
- **tm-countries**: a daily budget in pounds for each country (Trip money › Settings); each day is judged against the country you spent most in.
- **tm-calendar**: a month calendar on Today, green/amber/red against each day's budget; tap a day to see its spends.
- **tm-caps**: weekly limits per category (Settings), bars on Today, a warning in Add a spend when a spend would go over.
- **tm-memory**: in Add a spend, what you paid last time for the same thing and the usual range (for haggling).
- **tm-places**: new spends tagged with the trip town you're in (the app's location, within 40 km); Today shows each place's cost a day.
- **tm-tags**: #tags in a spend's name or note get a chip in Activity with their total, tap to filter.
- **tm-stats**: beers counted (quantities like "2 Chang", "Bia Hoi x3") and their average price, biggest spend, priciest/cheapest day, days on budget in a row, what you buy most.
- **tm-nights**: spends 7pm-5am with a drink among them grouped into nights out (after midnight counts as the night before).
- **tm-receipts**: a receipt photo on any spend, shrunk and kept on the phone (IndexedDB), with a Receipt tag on the row.
- **tm-nudge**: on Today, an evening reminder when nothing's been logged, and what a day finishes the week on budget when you're over.
- **tm-split**: "Add to Split costs" on a spend opens Split costs with what it was and the amount filled in.

## Translator: checked phrases first (14 Dec 2026)

Dylan: the translator "doesn't translate correctly every time"; translate phrases much better for Thai, Cambodian, Vietnamese
and Indonesian. Machine translation without a Google key was the free MyMemory service, which is weak on these languages.

- **Phrase finder** (for everyone, not an experiment: it only adds a checked answer above the old one). As you type, what you
  wrote is matched against checked phrases first: the app's own hand-checked phrasebook, then every phrase on Wikivoyage's
  phrasebook for the language (Thai 413, Vietnamese 315, Indonesian 600, Malay 507, Lao 109; `places/phrases/`, built by
  `node tools/phrasebooks.js`, saved on the phone when the app is first opened). Contractions, "bathroom/loo/restroom", "can I
  have…", plurals and optional words are understood. A phrase with a blank ("How much is a ticket to ___?") is filled in from the
  phrasebooks' own words, a number, or a place name as typed. Typing in Thai, Vietnamese or Indonesian finds the English the same way.
  When a checked phrase fits, no machine translation is asked for (it saves MyMemory's daily allowance); **Machine translation too**
  shows one for comparison.
- **Every phrase**: the phrasebook part of the page can show the whole Wikivoyage list, by its own sections, with its pronunciation guide.
- **Khmer**: Wikivoyage's Khmer page has misspellings (its numbers are in Thai digits), so Khmer keeps only the hand-checked
  list; the camera tip says to use Google Translate with Khmer downloaded, since Apple's Translate app has no Khmer.
- Parser rules (`tools/phrasebooks.js`): sign lists the right way round, notes in brackets kept as notes, a phrase with a note in
  its middle ("Tôi cần (second person pronoun) giúp") left out, split phrases ("How do I get to ___?" then "...the airport?")
  joined. Two slips put right from the same page (Thai beer is เบียร์, Vietnamese beer is bia).
- **Offline machine translation: done 15 Dec 2026** (below).

## Translator: offline packs (15 Dec 2026)

- Dylan said yes to downloading Mozilla's Firefox Translations models and running them on the phone. Tested first on 40 travel
  sentences, both ways, for each language: ready in 1-2 s, each sentence in 40-100 ms (in Chromium on this machine).
  Into Thai, Vietnamese, Indonesian and Malay the results were right or close (e.g. "My friend lost his phone on the bus." ->
  "เพื่อนของฉันทำโทรศัพท์หายบนรถบัส", "Bạn tôi bị mất điện thoại trên xe buýt.", "Temanku kehilangan ponselnya di bus.").
  Back into English is a little weaker ("Di mana kamar kecil?" came out "Where is the room?"), so the phrasebook still comes first.
- Two slips in the Thai model are put right after each translation (`mtTidy`): ำ comes out as two marks, and the ไม่ that ends
  a question sometimes comes out as ไม$ or ไม $2 (it looks like a fault in the data the model learnt from). Latin-script answers get
  a capital letter.
- Sizes: Thai 53 MB, Vietnamese 45 MB, Indonesian 33 MB, Malay 34 MB (each includes the 5 MB engine, which is only downloaded once).
  The site grows by about 150 MB on GitHub; a phone downloads only what is asked for.
- Each file is checked against its SHA-256 before it is saved, a stopped download carries on where it got to, and Remove deletes
  the language (and the engine once no language needs it).
- Memory (measured in Chromium): a loaded direction takes about 50 MB, and its first translation another 150-200 MB of real memory
  that the engine never hands back (it reserves about 520 MB; smaller "workspace" and batch settings made no difference or broke it).
  Both directions together would be over 1 GB reserved, too much for a phone, so only one direction is loaded at a time (switching
  starts a fresh engine, about 1 s), and the engine is closed on leaving the Translator or after 2 minutes unused.
- Not checked: a real iPhone. The engine needs WebAssembly and DecompressionStream (iOS 16.4 and later); if a phone can't run it,
  the box says so and translation falls back to the internet as before.

## Trip money: Day by day (17 Dec 2026)
Three ways to picture the spending were built and photographed at 393 px (tiles sized by category, day by day under the stops,
a bubble per spend). Dylan chose **Day by day**; it is on Today for everyone (not an experiment, since he asked for it to go live)
and the other two were removed. Each bar is a trip day coloured by category, against the daily budget, with £ a day per stop.

## Poker: Dylan's list after a recording (21 Dec 2026)

- **The auto fold**: with friends, the next hand's shuffle and deal ran on while your phone was still showing the last one (a slow
  showdown can stay up over 20 seconds), so if you were first to act your 15 seconds could run out before you saw your cards. Now
  your phone holds the next hand back until it has finished showing the last one, and if it is your turn the old hand goes at once.
  Bots already waited; nothing in the Firebase rules changed.
- **Your turn is far more obvious**: a gold glow pulses round the whole screen, YOUR TURN pulses, and phones that can buzz do.
- **Chips while thinking**: a seat keeps its tokens on its plate; "Thinking…" now goes under the plate.
- **Card flips**: no thin sliver of the back left down the middle (each side is hidden once it's edge-on).
- **Quick chats** only from the chat button, no row after every hand.
- **One-tap raise**: the raise board is open on your turn above your cards, and the gold button says how much ("Raise 40").
  Tabs: Min, ½ Pot, Pot, 3x and All in (a pot raise is the bet plus the pot once you've called). `tools/poker-raise.py` redraws
  the board with five blank tabs; the words are CSS.
- **16 face memes without words** (grimace, smug, fright, yawn, please, cackle, grin, ouch, gutted, snooty, gasp, despair, sly,
  fool, wow, cheers): public-domain prints and paintings from the Metropolitan Museum's open access (`tools/meme-faces.py`), under
  "Just faces" in the 😂 picker, which now scrolls.

## Poker: blinds that go up with the buy-in (21 Dec 2026)

Dylan: the blinds now go up with what everyone starts with: 1,000 tokens plays 10 and 20, 10,000 plays 100 and 200 (the big blind
is a fiftieth of the buy-in, so every game starts with 50 big blinds and raises scale the same way). 500 tokens still plays 5 and 10.
The lobby says the blinds next to the amount. Games already running keep their blinds.

## Poker: rooms, a slow showdown, the crab, a commentator, gifts, quick chats and peeking (20-21 Dec 2026)

Dylan's fourth list, with five pictures (his court cards, the Changs, and the sloppy bits circled):
- **Only the beer moves the screen**; the spliff and the cigarette don't, and the wind in the palms is gone (the sea stays).
- **Jacks, queens and kings** are Dylan's own pictures: 12 figures, one for every suit. The queen of diamonds held a lotus, which
  was swapped for a coral hibiscus (no Buddhist imagery). **Board cards fit the five holes in the sand to the pixel**: each hole's
  width, lean and top corners were measured off the table picture, checked at 3x.
- **The Changs stand up** in hollows in the sand, with their shadows, like Dylan's picture.
- **D, SB and BB buttons** in wood by the seats, and a **big gold glow** round whoever's turn it is.
- **Chat button** in the sand: 8 emoji (😬😎🤣😏🧐💀🤡😑) and up to 5 quick chats of your own (15 letters each), popping up over your seat.
- **Chip sounds** when chips are lifted, placed, swept and won, and chips **drop onto the stacks** in the middle.
- **Drinking and smoking redone** on the phone in the table's own style: the Chang bends towards you with the beer going down;
  the cigarette and spliff glow, drop ash and the smoke is breathed out.
- **Cards fly with gravity**: they arc up and drop with a little bounce, and turning one over lifts it, flips it and drops it back.
- **Sloppy edits fixed**: the circled spots on the rail, tray and jungle, and the brown strip (W) now runs into the buttons.
- **Give tokens**: tap someone's face, pick an amount from your stack, confirm; it's handed over when the hand ends.
- **Hold to peek**: a small switch left of the table; with it on, your cards stay face down until you hold them.
- **Rooms**: Friends › Play › Poker › Create a room. Every friend gets "X opened a poker room" with Join, and the room shows on
  Friends › Play and in Friends' alerts for a day. The host deals when ready; anyone can join mid-game (from the next hand).
- **Slow showdown**: whoever bet last shows first, each card turned over one at a time and the hand named, with "Showdown!" until
  every hand is up; only then do the winning cards light up, the chips move and WINNER shows.
- **The crab**: once a game, 5 to 7 minutes in (about the same moment on every phone), a ghost crab with horned eyes comes out from
  under the jungle leaves on the right, scuttles down, climbs the rail, crosses the felt below the pot in little bursts, stopping to
  look about, and runs off on the left. Drawn on the phone (legs worked out so the feet stay planted), never in the way of a tap.
- **Commentator** (developer phones only, ••• › Commentator): written jokey lines about every move, the cards, gifts, the crab and
  slow players, on a board under the top bar and read out in a British voice while sounds are on; never gives the winner away before
  the reveal. With friends it's switched on for the whole table. No AI: the lines are written into the app, so it works offline.
- Developers also get ••• › Send the crab now (on that phone only), to see it without waiting.
- No Firebase rules change (rooms, gifts and the commentator use what the rules already allow).
- Tests: unit tests for the showdown order, the crab's timing and path heights, the commentator's lines, gifts in the engine and the
  hole fit; smoke.js opens the chat (emoji and quick chats), the peek switch, the gift panel, the commentator and the crab, and
  starts the two-phone game through a room.

## Poker: new cards, no jitter, a bigger table, the dealer's shuffles, Changs and a smoke, a running tally (20 Dec 2026)

Dylan's next list, with his card sheet:
- **No jitter**: every move used to rebuild the whole table. Now only what changed is updated in place, so nothing jumps or restarts.
  (It couldn't be seen on a desktop browser; checked by counting what changes on screen: about a tenth as much as before.)
- **New cards** from the "Tropical Driftwood & Tattoo" sheet: linen paper, the carved suits in the middle, the king, queen and jack
  figures (one picture for all four suits, the sheet's own suit marks painted out), and the carved teak back. The lotus on the back
  and in the heart (and the lotus ace) were left out: the back's medallion has a sea turtle swimming over the waves instead (Koh Tao
  is Turtle Island), the heart a leaf sprig from the club, and the ace the sheet's plain spade. Checked against the five holes at
  3x: each card fills its hole to within about a pixel.
- **A bigger table** on tall phones (up to 10% taller and 4% wider; 1.8% since the fourth list, so the brass corners stay on screen), with the dealer and the Changs moved up with it.
- **Slower, clearer animations**: cards and chips fly about twice as slowly, each card is turned over more slowly, the dealer's
  end-of-hand takes longer, the winner is on screen longer, and a line above the message says what just happened ("Gecko raised to 40").
- **Smoother dealer**: each pose fades in over the last and is held at least half a second. She **shuffles a different way each
  hand**: riffle, bridge, overhand, fan and gather, three-pile cut, spring, each with its own sound.
- **Three Changs lying in the sand** where the bucket was. **Tap them** and you drink one (as if through your own eyes), then the screen
  sways for a few seconds. **Tap the spliff** in the ashtray: a drag, the smoke breathed out, everything goes a little red and your
  eyelids droop at the top and bottom of the screen (with a blink). **Tap the cigarette**: a drag, then warm light and slow breathing.
  On your phone only.
- **Running tally**: a wooden sign on the sand shows your tokens up or down over every game, this one included as it stands; tap it
  for everyone's. Against bots there's a practice tally on the phone, in the bots lobby and at the end of each game.

## Poker: Changs on ice, lighter wear on the cards (20 Dec 2026)

- The two Changs at the bottom left are now **five in an ice bucket at the top left**, level with the dealer's necklace (a
  galvanised bucket, ice and drops drawn by `tools/poker-ice.py` round the mockup's bottle).
- The cards' wear is turned down to a medium (40% of before): still slightly used, but every card is easy to read.

## Poker: the dealer girl, wooden chips, worn cards, Cinzel, sounds, no sitting out (20 Dec 2026)

Dylan's list of eleven, with his pictures (the dealer's ten poses, a wooden chip flipping, the mockup's cards) and a recording:
- **Invite mid-game**: anyone at the table, ••• › Invite friends. The friend gets the usual popup and takes a seat from the next hand.
- **No sitting out**: running out of time checks or folds that turn only. A phone that left or went quiet is shown as Away and is
  dealt back in by itself when it's back; the next hand waits only 15 s for a phone that timed out (the dealing version is now 3).
- **The table much further down**, with the **dealer opposite you**: the girl from Dylan's sheet, cut out in all ten poses (good luck,
  shuffling, dealing, turning the flop, pulling the bets in, thinking, counting, pushing the pot over, cheering, clearing up), chosen
  from what's happening. Tap her and she wishes you luck. The table's far end was rebuilt wider and straight so she can lean on it
  (the mockup's end was too narrow for her arms), and the carved tiki face is back in the bottom medallion.
- **Chips**: Dylan's wooden chip with the gold ornament, in 14 values (5 to 1,000,000, the value in gold), a stack for each bet and up
  to three stacks for the pot; every chip that moves flips over. The 🪙 coins are gone everywhere.
- **Cards**: the mockup's slightly worn cream card, stretched to fill the felt's five holes exactly, each leaning the way its hole is
  drawn (the outer ones lean out, as the table is seen in perspective); jacks, queens and kings are Adrian
  Kennard's public-domain figures, aged to match. Cards turn over as they land.
- **Starting tokens up to 250,000** (500 to 250,000 in the lobby, or type any amount from 100 to 250,000).
- **Cinzel** for the whole poker game (the memes keep their own letters). The rest of the app is unchanged.
- **Animations**: the riffle, each card dealt one at a time to each seat, chips flying seat to bet to pot to winner, all on the
  phone's graphics chip (transform and opacity only). At the end of a hand she counts the pot, pushes it over, cheers, clears up and
  shuffles for the next one; against bots the game waits for her shuffle, so it's seen every hand.
- **Bigger numbers**: bets, what each player did (CALL, RAISE…) and the pot are a third to a half bigger, in bold Cinzel on dark pills. A bug found while measuring
  (the chip stack picked up the number's dark pill, making every bet twice as wide) was fixed; with every seat betting 9,950 nothing
  covers anything except the engraved place name on tables of 6 or more.
- **Sounds**: cards sliding on wood, a riffle, wooden chips clacking, a knock for a check, the sea and the wind in the palms behind
  (all made on the phone, nothing downloaded; off with the 🔊 switch).
- **Buttons**: walnut (Fold), teak (Check / Call) and light oak (Raise), deeper and lit from above; pressed, the board goes down onto
  its base with a click (and a short buzz on phones that can).
- Checked at 375 x 667, 393 x 852 and 430 x 932, with 1, 3 and 5 bots playing hands to the end, and a full table laid out and measured.

## Poker: the table built from Dylan's three mockups (19 Dec 2026)

Dylan sent three mockups of the beach table and asked for it to look exactly like them, with the Chang. The table is now made from
the mockups themselves: `tools/poker-art.py` cuts the jungle, the beam with the D, the title and buttons, the wooden table with its
card slots and medallion, the tray with your cards' place and the stack plaque, the sand, the Chang, the ashtray (smoke drawn on top),
the seat rings, discs and plates, the chips and pot pile, the FOLDED stamp, the four wooden buttons and the raise board out of them.
Everything that changes sits on top in the mockups' own pixels, so it lines up with the pictures on any phone.
- **As in the mockups**: the seats, plates (name and tokens; "Thinking…" while it's their turn; just the name once folded, darker,
  with the FOLDED stamp), the teal CALL and other labels under the plates, bets on the felt, the pot pile and POT pill above the board,
  the place engraved under the board with ♠ HOLD'EM ♥, YOUR TURN in cream letters glowing orange, the WINNER ribbon with the hand and its
  cards in order, your two big cards, your face in the tray's medallion and your tokens on the plaque, Fold / Check or Call / Raise.
- **Raise board** (mockup 1): Min, 2x, 3x and All in, − and + a big blind, and a slider along the board; the gold Raise makes the bet.
  It replaces the upright slider and the chip tray.
- **Changes from the mockups, on purpose**: play tokens (🪙) instead of baht; the country's animal dealer in the medallion instead of the
  tiki face; plain line-and-diamond flourishes instead of the lotus (no Buddha imagery); the sound switch beside Hand in practice and in
  the ••• menu with friends (the bar's slot is the camera, then the microphone); bets keep the mockup's dark pill with green or amber
  numbers for matched or short. The 😂 memes now work in practice games too, on the phone only.
- **More players**: a layout for each number of players (up to 8, plus watching a full table), with seats, bets and the pot smaller on a
  crowded table, laid out and measured so nothing covers anything even with every seat betting 🪙1,000.
- **The end of a hand**: the cards players turn over fan out over their own circle, so they never cover the board or the next seat.
  The WINNER ribbon hangs at the top of the table as in the mockup when it covers nobody but the winner; when it would hide someone
  else's name and tokens (a bigger table, or a winner at the side), it hangs lower down the felt instead, where no seat reaches.
- **Taller phones**: the table stays at the top and the tray at the bottom with sand between (the Chang and the ashtray stand on the
  sand by the tray); the lobby shows the tray too.
- **The Chang**: a real brand, fine for the trip, but it must come out before any App Store release.

## Poker against bots (19 Dec 2026)

Dylan asked for a quick way to play poker against a bot to test himself. Friends › Play › **Poker against bots**: pick 1 to 5 bots and
the starting tokens, then deal. It all runs on the phone (no friends, signal or Firebase needed): the bots shuffle and deal with the same
fair maths as real phones, bet with good hands, call when the price is right and bluff now and then. Practice games don't count on the
leaderboard or the Trip tally.

## Poker on the beach: tokens, a leaderboard, timers, pre-moves, an upright slider, sounds (19 Dec 2026)
Dylan's list, based on two Monopoly Poker recordings and two mockups of a beach table, for everyone:
- **The look**: the whole game is on a jungle beach: jungle and leaves cut from Dylan's own mockups at the top, sand below, an
  eight-sided wooden table with a rope and a linen top, wooden name plates, the dealer animal in a wooden medallion with crossed oars,
  and wooden buttons (Fold red, Check/Call orange, Raise gold). Bigger numbers everywhere.
- **Play tokens, not money**: 🪙, blinds of 5 and 10; buy-ins of 500, 1,000 or 2,000 tokens, or any amount typed. Nothing is owed.
  The dealer is still the national animal of the country the host is in.
- **Leaderboard**: everyone's running total up or down over every game they've played (`pkboard/` in Firebase: each phone writes
  only its own line). In the lobby, the ••• menu and at the end of a game. **Re-publish the Firebase rules.**
- **Turns**: 15 seconds, like the apps in the videos. Whose turn it is: their picture grows and glows, with a ring running from
  green to yellow to red and the seconds left. YOUR TURN pops up on your own phone.
- **Fold on the blinds**: Fold is always there on your turn, even when you could check.
- **Before your turn**: Check/Fold, Call (this amount) and Call any, ticked ahead and played as soon as it's your go.
- **Raise**: an upright slider over the side of the table (drag up; slow at the bottom, quicker to all in at the top), All in, Pot,
  ½ Pot and Min beside it, the amount above, the chips below, then Raise to.
- **What happened**: a bubble pops for each move; chips slide from a player to their bet, into the pot at the end of each round and
  across to the winner, with a WINNER ribbon and sparks; bets are green once they match the biggest bet and amber while they're short;
  folded players go grey with a FOLDED stamp; the pot is a pile of chips that grows with it.
- **Show / Hide**: win because everyone else folded and you can show your cards or keep them hidden (a bar runs down to the next hand).
- **Sounds**, made on the phone (no downloads): cards dealt, chips, a knock for check, a swish for fold, a ding for your turn,
  ticks for the last five seconds, a fanfare for a win. The 🔊 button turns them off.
- **After each hand**: Yikes lad, Get fucked, Shit, gg or Neil deal, shown over your seat on everyone's phone.
- **Memes** now pop up small, just above the picture of whoever sent them (at the top of the game in the other games).
- Bigger faces in the seats (54 px, 48 px at 4-5 players, 44 px at 6-8), with the seat layout measured again for 2 to 8 players.

## Poker: chips, a dealer, faces, your own buy-in, quicker (19 Dec 2026)
Dylan's list, for everyone:
- **Raise with chips**: Raise now shows a tray of casino chips in the table's money (1, 5, 25, 100 and 500 big blinds: ฿10, ฿50,
  ฿250, ฿1,000, ฿5,000 at ฿5/฿10; ₫10k to ₫5M in dong). They're made-up chips, as at a real table. Each tap adds that chip to the
  raise; the slider, −/+, Min, ½ pot, Pot and All in are still there.
- **A dealer**: the national animal of the country whose money is on the table sits at the bottom of the felt in a bow tie
  (Thailand and Laos an elephant, Vietnam a water buffalo, Cambodia a kouprey, Malaysia a tiger, Singapore and the UK a lion,
  Indonesia a Komodo dragon, the US a bald eagle). It bobs, wiggles while the phones shuffle, leans in while cards fly from it to
  every seat and to the middle, and hops when someone wins (the chips fly to them). Tap it for who it is. The lobby says who's dealing.
- **Your own buy-in**: Your own amount in the lobby takes any amount in the money (from 10 to 1,000 big blinds; it says how many).
  Late arrivals and buy-backs get the same amount.
- **Smoother and faster**: the table is only redrawn when something on it changes (before, every update and every 3 seconds), so
  nothing flickers and animations carry on; your own move shows straight away instead of after the round trip to the database;
  the pause between hands is shorter (5.5 s after a showdown, 3.5 s otherwise, was 7 and 5); with a poor stream the phone checks
  every second (was 1.5).
- **Faces** (the camera button in the table's bar): front camera and microphone, phone to phone (WebRTC), so you see each other's
  faces in the seats and hear each other; tap a face to see it big, the microphone button mutes you, the red one stops. Nothing is
  recorded; only the hello goes through Firebase (new `rtc` rules: **publish the rules again**). There's no relay server (they cost
  money), so on some mobile networks two phones can't reach each other: after 3 tries it says so; Wi-Fi usually works.

Tested: unit tests (buy-in amounts, the chip tray in baht/dong/ringgit, a dealer for every money, the `rtc` rules), the phone-size
run (typed buy-in, dealer, chips adding up on the slider, both phones seeing both faces and getting sound with a pretend camera,
turning it off), and scratch runs with 2 to 8 phones (no overlaps with the dealer, all in with side pots, show cards, sit out, leave,
out of time, end and play again; three phones' faces connected in about 4 s and kept playing through the moves).
Not checked: real iPhones on 4G (the camera part especially), and the emoji drawings, which differ between phones.

## Poker and memes in Friends › Play (18 Dec 2026)
**Poker** is first in Friends › Play, for everyone: Texas Hold'em, no limit, 2 to 8 players, with play money in the local currency.
- The host picks the money (baht, dong, riel, kip, ringgit, Singapore dollars, rupiah, US dollars or pounds; it starts on the
  money of the country the app is set to), the stakes (three sizes for each), the buy-in (50, 100 or 200 big blinds) and whether
  people can buy back in. The pound value is shown beside it. It's play money: nobody owes anybody anything.
- The table: green felt with a wooden rail, seats round it laid out for 2 to 8 players, your cards at the bottom, a ring that
  counts down the turn, Show my cards, Sit out / Sit back in, Leave, End game (the host), then the standings (each player's
  winnings and buy-ins) and Play again. Moves grey out the buttons until they come back from Firebase, so nothing is sent twice.
- **Fair dealing with no dealer** ("mental poker", js/poker-core.js, written from scratch): every phone shuffles the deck once
  with its own secret, and the cards stay locked under all the phones' keys together (elliptic-curve ElGamal on secp256k1, with
  proofs that each key is real). Nobody, not the host, not Firebase, not someone reading the database, can see or choose a card:
  your two cards can only be opened on your phone, and the flop, turn and river open for everyone at once. When the hand ends,
  every phone reveals its secrets and every phone re-checks every shuffle and every step; a cheat is named and loses what they
  put in. Folded cards are never shown.
- Stalls: a minute per turn (15 seconds for someone who has already run out of time that hand, so a table with someone away
  doesn't drag), then they're checked or folded and sat out. A phone that goes quiet while cards are being dealt holds the
  table up for 90 seconds at most; then the hand is called off and that phone loses what it put in.
- Tests: `tests/poker.js` (31 tests, run by unit.js): the maths against Node's own crypto; all 2,598,960 five-card hands rank into
  exactly 7,462 different ranks; the betting rules (blinds, minimum raises, all-ins that do and don't reopen the betting, side
  pots, split pots and the odd chip); whole hands between pretend phones with the real maths (2, 3 and 5 players); nobody can open
  another player's cards from the database; cheating (a stacked deck, a wrong share, a fake key or secret, broken data) is caught
  and the cheat named; quiet phones, timeouts and leaving mid-hand; and the shuffles are fair (every card lands in every place
  equally often, by a chi-squared test, even when one player always uses the same seed).
- In the browser (pretend Firebase, 393 px phones): three phones played hands with all-ins and side pots, rebuys, Show my cards,
  sitting out and back in, leaving mid-hand, the host ending the game and Play again; eight phones played a hand in dong. Chips
  added up on every phone after every hand. smoke.js plays a hand between two phones in every test run.
- Size and speed: a hand writes about 17 KB to Firebase with 3 players and 48 KB with 8 (every phone downloads it), far inside
  the free plan; the host's phone deletes the last game when Play again starts the next. The maths takes about 0.3 s per phone
  per hand with 3 players and 0.7 s with 8 on the test machine (a phone is slower, spread over the hand).
- Firebase rules: a new `poker` section checks every entry (written once, server time, only by that player, only players in the
  game). **Dylan needs to re-publish the rules.**
- Not checked: real iPhones and the real Firebase (the pretend one follows the same rules).

**Memes**: a 😂 button in the top bar of every game opens 30 memes, famous public-domain paintings with captions for what happens
in a game (bad beat, poker face, all in, hurry up, too easy, GG...). The one you send pops up for 4 seconds on every phone in
that game, with your name; one every 3 seconds at most, and opening a game never replays old ones. Pictures: 21 from Wikimedia
Commons and 9 from the Metropolitan Museum's open access, cropped square to 400 px (843 KB in all, 49 KB at most). They download
quietly one by one when a game opens and are kept on the phone across updates, so they work with no signal later.

## 22 December 2026: chess

Dylan: "Add a high quality chess game. Keeping same standards of graphic and playability as poker."

- Friends › Play › Chess (first after poker): six bots, a friend live, or two of you on one phone. Bots and one-phone games work with no signal.
- The board, the carved pieces, the player planks, the buttons and the sign were modelled and rendered for this app in Blender
  (`tools/chess-art.py`, packed by `tools/chess-sheet.py`): about 460 KB in all, kept for offline. No bought or copied chess set.
- Tap or drag, dots for where a piece can go, a move lined up while they think, clocks, take back, hints, draw offers, a flat board seen
  from above, promotion, wooden knocks, the king falling over, your record against each bot, and Look back afterwards (best moves,
  blunders, accuracy, who was winning). Chat, memes, faces on camera and the Changs come from poker. Wins count on the Trip tally.
- The rules are checked by counting every possible game a few moves deep and comparing with the published numbers (perft); the bots were
  played against each other, and each one beats the one below it.
- No Firebase rules change: a game is a normal `parties/` entry.
