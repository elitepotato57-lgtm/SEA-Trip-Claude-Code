# SE Asia Trip app: notes for Claude

A phone web app (PWA) for Dylan and his mates' Southeast Asia backpacking trip (landing Bangkok 27 Nov 2026).
Dylan is not a developer: write anything addressed to him in plain English. He may later put it on the App Store.

## Structure

The repo root **is** the live GitHub Pages site (https://elitepotato57-lgtm.github.io/SEA-Trip-Claude-Code/). No build step.

- `index.html`: just the page shell. It loads `css/app.css` and the files in `js/` **in order** as classic scripts.
  They share one global scope (top-level `const`/`function` in one file are visible in the next), so order matters:
  a file's top-level code may only use things from files loaded before it.
- `js/data.js`: `GEO`, `D` (~290 KB trip data, one line) and `MAP_STYLE`. Edit with a script, never by hand.
- `js/core.js`: helpers, icons (`IC`), saved state `S` (+ `S_DEFAULTS`: only keys listed there are saved), money, `VERSION`.
- **Experiments** (Dylan, 22 Nov 2026): changes to try on a developer phone, each behind its own switch in Tools › Developer ›
  Experiments, **off for everyone by default**; with a switch off the app must behave exactly as before. `exp(id)` (core.js) reads
  localStorage `sea-exp-v1` (`{"*":true}` = all on, used by the test run); each experiment adds itself to `EXPERIMENTS` next to its
  code and gets an `x-<id>` class on `<html>`. Still switches: **tools-groups, detail-buttons, tp-group, tp-saved, tp-border, tp-sea,
  tp-times, tp-day, tp-overnight, tp-book, tp-town, map-calm, late-open, fair-price, headsup, events, arrival, journal,
  leave-by, visa-count, meetup**, and the Trip money ones **tm-forecast, tm-countries, tm-calendar, tm-caps, tm-memory, tm-places, tm-tags,
  tm-stats, tm-nights, tm-receipts, tm-nudge, tm-split** (IMPROVEMENTS.md says what each does). Adopted for everyone on 23 Nov 2026
  (`EXP_ADOPTED`, `exp()` returns true; their old "off" code was removed the same day, the ids stay for the CSS classes): tp-fastest, tp-legnames,
  en-towns, lost-share, statusfade, map-onerow, help-btn, plan-here, gaff-dates, notes-once (`explain(key, html)`), slim-cards, daylight
  (`S.dayLook`, `lookPaper()`), route-save, driver-card, and **push** (Dylan asked for I'm lost to reach closed apps; adopted the
  same evening, its old "off" code is still in `js/road.js`). Never make one the default unless Dylan says so; to adopt one, add it to `EXP_ADOPTED`.
- The map keeps the summary counts for any tile whose places are still downloading (`waiting` in `refreshMapData`), so zooming in past
  the counts-to-places switch on slow signal never leaves an empty patch. Voice search (`listen` in js/ask.js) searches after 1.4 s of quiet.
- Transport extras (experiments): tp-group (`groupLine`), tp-saved (`S.savedTrips`, the whole sheet kept for offline), tp-border
  (`BORDER_IN`, gov.uk only), tp-sea (`seaFor`, Open-Meteo marine, WMO sea states). The planner drops detours through a third country
  and long-way-round trips (`planTrips`). `node tests/audit.js`, `audit-offline.js` and `audit-route.js` are the audits (not in npm test);
  IMPROVEMENTS.md is the running log. Only the **owner** (`owner/` in Firebase: Dylan's phone, claimed once in Tools › Developer) can
  delete a split group or take someone out; the rules enforce it.
- Asking once: every location request goes through `geoLast` (js/shell.js; a fix under 2 minutes old is reused, the map's and
  Friends' GPS watches keep it fresh) and voice search reuses one recogniser (`recOne`). Settings explains the iPhone settings that make it permanent. On opening, location is used only if already allowed (`locateIfAllowed`, Permissions API; iPhone home-screen apps forget the answer on close), else asked when something needs it. `listen` returns {stop, abort} that always finishes, makes a fresh recogniser if a reused one doesn't start within 1.5 s, and gives up after 15 s.
- Tab bar always on screen (Dylan, 1 Dec 2026): `navFit` (js/shell.js) sets `--nav-lift` (margin under `nav.tabs`) from Settings › Bottom bar (`S.navLift`, -40 to 120 px; a value set by hand turns the automatic part off) plus an automatic lift; if the bar's buttons poke past the visible screen it first drops `fill-bottom` (100vh), then lifts by the overflow.
- `js/design.js`: the Design Lab (floating panel, palette tab on the left edge). Applies `S.design` as CSS custom
  properties on `<html>` and live map paint. Look codes start `SEALOOK:` (see below).
- `js/places.js`: the places model, OpenStreetMap tiles, opening hours, Thai romaniser (`thaiRom`), chips.
- `js/estimate.js`: food types and typical-price **estimates** (`foodType`, `estPrice`, `priceBand`), known ratings.
  OpenStreetMap has no ratings and only researched hostels do, so the map filters on price, not stars.
- `js/shell.js`: tabs, routing, sheets, location. `js/lists.js`: place cards and the Gaffs/Munch/Activities pages. Their Filters have
  "Measured from" (`distFromField`): the distance is from where you are or any trip destination (it sets the same `S.focus` as the place button).
  Rows that scroll sideways (`.scroller`, `.map-chips`, the price rows) never scroll up and down (`overflow-y:hidden`).
  With a maximum price set, places with no saved price aren't hidden: they come after the ones that fit, under "No saved price"
  (`listItems.fit`). Reviews is a 1-5 star slider (`st.minR`), shared with the map's star chips; `rate5` uses researched ratings, else
  Google ratings the phone has seen. Every list sorts by Recommended, Nearest, Cheapest, Priciest, Best reviewed. Where are you looking? and
  Measured from have a type-a-town box (`townMatches`, `bindTownBox`: trip towns offline, OpenStreetMap search with signal).
- `js/map.js`: the MapLibre map, per-category clusters, the filter row (price, or transport type). The app opens on the map with
  nothing selected (`ui.mapCats` starts empty; Dylan, 23 Nov 2026). The statusfade fade is on the map only and stops above the search bar.
- Surf: `D.surf` (hand-researched surf breaks with sources and photos in `img/surf/`, written by `node tools/surf-spots.js`) becomes
  `SURF` in `js/places.js`. Activities › Surf opens the map in surf mode (`ui.mapSurf`, `openSurfMap`). The wave forecast (`surfNow`,
  Open-Meteo, free) and the Surfline button are in `js/tools-more.js`. Surfline has no open data: never scrape it. No schools or shops.
- **Trip money** (Dylan, 1 Dec 2026): `money/index.html`, the budgeting page first made as a Claude artifact ("Trip Money"), copied in as its own page; Tools › Trip money (`TOOL_PAGES.money` in js/tools.js, `#tools/money`) shows it full screen in an iframe under the usual Tools header and ‹ Tools back button, with the app's tab bar hidden (`money-full` on `<html>`, set in `renderPage`; Dylan, 2 Dec 2026). Inside the app (`.embedded`) its own title row and ‹ App link are hidden; the money switch stays. The frame can't see the iPhone's home-line space, so it measures `env(safe-area-inset-bottom)` in the app (`--sab`) and pads its bar like the app's own. Without Claude's runtime it saves in localStorage (`tripmoney.v1`), uses the phone's speech recognition (`webDict`), downloads CSV backups itself and links back with ‹ App. Category drawings (`CICON`, `cicon`; money itself is a banknote), a **Money pot** on Today (`S.set.pot` {a, cur, since}: every spend dated from that day comes off it, `potLeft`), no suggested payments under Add a spend, and the Add box takes a whole day on one line: `noteRun` splits at every amount (each spend starts with what was paid), dates anywhere change the day, words before the first amount are the place, 7/11 stays a name. Accom in Add a spend (Dylan, 3 Dec 2026) shows Nights, Check-in and Total / Per night (`#aStay`, `A.nights`, `A.per`; "3 nights" and "per night" typed in the box set them) and is saved as one spend per night from check-in (`grp` links them), so a long stay doesn't land on one day. sw.js keeps it under `./money/index.html` (never in place of the app page).
  **Day by day** on Today, for everyone (Dylan chose it from three pictures, 17 Dec 2026; `renderTimeline`, panel `#tlP`): a bar per trip day stacked by category, the stops along the top (`stopOf`: the place, else the country of the money), the daily budget line, £ a day per stop (red when over); one-offs left out; a bar opens that day in Activity (`data-calday`).
  Trip money experiments (Dylan, 6 Dec 2026; registered in js/tools.js next to `TOOL_PAGES.money`, read inside the frame by `MX(id)` from the same
  `sea-exp-v1`): tm-forecast (`potForecast` under the pot), tm-countries (`S.set.cb` £/day per currency, `budOf` in `stats()`), tm-calendar
  (`renderCal`, a day opens Activity with `S.f.day`), tm-caps (`S.set.caps` £/week, `capWeek`, bars and an Add-sheet warning in `#aX`),
  tm-memory (last price and usual range in `#aX`), tm-places (`t.place` from the app's `hereTown()`, or a notes place; `placeOf`),
  tm-tags (`tagsOf`, chips in `#xRow`), tm-stats (`BEER`, `beerQty`), tm-nights (7pm-5am with a drink, `nightsOut`), tm-receipts (IndexedDB
  `tripmoney-receipts`, `t.rcpt`), tm-nudge (evening reminder, week catch-up), tm-split (`splitPrefill` in js/split.js, then `#tools/split`).
  Today's extra panels are made by `xPanel` only while their switch is on; with every switch off the page is exactly as before.
- Trip money imports (Dylan, 1 Dec 2026): the Import tab (`#v-bank`) has **Cash from your notes** (`parseNotes`/`parseNoteLine`: one spend per line like "500 baht taxi", date lines date the lines under them, ids `n_<hash>` so pasting the same note twice adds nothing; a whole day on one line is split at each new number by `splitNoteRun`) and a bank file importer for any bank: CSV/TSV/semicolon (`sniffDelim`, header row found anywhere in the first 25 rows or columns worked out when there's none, `fromRows`), Excel .xlsx (`xlsxRows`, unzipped with the browser's DecompressionStream), OFX/QFX (`fromOFX`) and QIF (`fromQIF`); PDFs and .xls are refused with what to do instead. Plus-means-spending files (Amex) are spotted and can be flipped. "Getting the file" explains Monzo, Starling, Revolut, Wise, Chase (PDF only) and the high-street banks.
  **Your own spreadsheet** (Dylan, 14 Dec 2026): `fromRows` spots a hand-kept sheet (no balance/payee/reference/paid-out columns, and Item/What/Cost/Price/Category/Type/Paid with/Split/Place/Notes headers or a currency) and reads it with `sheetRow`: positive = spending, a day's date covers the rows under it, Total/Sum/Balance rows skipped, Category words mapped (`SHEET_CATS`), currency from the cell (฿/£/₫, "450 baht"), a Currency column, the amount header ("Cost (THB)") or the local money (`curOfText`), Paid with, Split, Place, Notes. Rows become your own entries (`src:'manual'`, ids `s_…` so a second import adds nothing). `xlsxRows` reads every sheet and picks the one with a header and the most date+amount rows; Numbers and OpenDocument files are refused with how to export. Test files in `tests/fixtures/sheet-*` and `bank-paidout.csv`.
  **A row per day** (Dylan's mate's "Travel Spending Tracker", 14 Dec 2026): `fromWide` (tried before `fromRows`) spots a Date column plus 2+ category-named columns and no amount column; totals/budgets/balances are skipped (`WIDE_SKIP`), "(excluded)" columns are one-offs named from Notes, the block above gives the daily budget, start date and £ (`wideMeta`, offered with **Use the sheet's budget**), "Wed 02 Dec" gets its year from the start date and weekday (`wideDate`). Ids `w_<day>_<column>`: importing again updates a day, and a file import removes that day's cells that are now empty.
  **A screenshot** of it (any image chosen on Import): Tesseract on the phone (`ocrWords`, scaled to ~2400 px, inverted when dark), columns by where the numbers sit, anchored on the Day budget column (`wideFromOCR`; only dated rows set the columns), lost decimal points put back (`ocrMoney`), a missing cell from the day total, one-digit misreads (`ocrVariants`) only when exactly one fixes the row; then an editable check table (`ocrPreview`: ! didn't add up, ? worked out). Fixtures `tests/fixtures/tracker-*`.
- **Group chats** (Dylan, 1 Dec 2026): `js/chat.js`, Tools › Friends › Group chats (`#tools/friends-chats`, one chat `#tools/friends-chat?g=<gid>`). A chat is a live split group (`groups/{gid}/chat/{mid}` `{f,t,x|s|p}`: text up to 1000, a sticker id, or a place card `p` with `snap`, the place's details as JSON so it opens on phones that haven't loaded its area: `CHAT_PLACES`, checked by `findPlace`). Members post as themselves, delete only their own (double-tap/long-press); the owner can clear a chat when deleting the group. Unread checked in `frPoll` (`chatCheck`): a banner on any screen (`#chatNote`) and badges (`data-chatbadge`). Place details have **Send to a chat** (`chatShareSheet`) when Firebase is set up; the pin button in a chat sends saved places.
- Split costs by voice (Dylan, 1 Dec 2026): **Say one** / **Say it** in the payment form (`splitParseSpeech` in js/split.js, pure and tested): what it was for, the total, who paid, who owes what (custom split with the rest to the payer) or who it's split with; it only fills the form.
- `js/friends.js`: Tools › Friends: friends list, friends on the main map (only while the map's Friends chip is on: `ui.mapFriends === true`,
  off on every start), live split (embedded `splitSectionHTML`), sticker messages (`msgs/`: a "Sam sent you a message" popup on any
  screen, `frMsgPopup`; Open shows the sticker and its name, then deletes it). `boot.js` starts `frLoop`, so messages and game invites
  pop up wherever you are. Firebase REST (anonymous sign-in + Realtime Database, free Spark plan); live data via `frListen` (event stream,
  polling fallback).
  Sharing uses its own GPS watch (`frHere`), never the pretend test location. Developer phone (7 taps on Settings › About the data,
  then claim; `admins/`) is the only one that can set friends' photos (`photos/`, small JPEGs).
  A phone a developer switches on in Tools › Developer (`admins/{uid}`) gets the Developer tool by itself (`frDevSync` in `frPoll`;
  `S.devGranted` makes it flip once each way, so ELITE POTATO still hides it).
  Typing ELITE POTATO in the map search sets `S.dev`: Tools › Developer (last tool) has the Design Lab switch, stickers (add, rename,
  delete), who is a developer, and everyone's photos. The Design Lab is only ever shown on developer phones. Anyone can give a friend
  their own name and photo with the pencil (kept on the phone, `S.friends.list[uid].pic`).
  Dylan adds `window.SEA_FIREBASE = {apiKey, databaseURL}` to `config.js` himself (FIREBASE-SETUP.md); rules in `firebase/database.rules.json`
  (keep them and `tests/fakefirebase.js` in step; when they change, tell Dylan to re-publish them). Sharing is off until switched on, per friend; only real GPS is sent, only while open.
- `js/games.js`: Friends › Play (`TOOL_PAGES["friends-play"]`): Four in a row, Sink the fleet, Liar's dice, Guess the price (researched
  prices only, never estimates or GBP) and Where in the world (`DEST_IMG` photos). A game is `parties/{pid}` `{g,h,m:{uid:name},j,k,s}`
  (members only); invites `invites/{uid}/{from}` `{g,n,t,p}` (`gmInvited`/`openParty`); Trip tally `tally/{uid}` `{game:{w,p}}`
  (each finished game against someone counts once per phone; the loser's forfeit is kept on the phone). Turn games are written only by
  the player whose turn it is; Play again writes the new game and its number together (PATCH) so nothing is counted twice.
  Each game shows its rules the first time (`gm-seen`), and from the ? button. A game fills the screen (`gmLockSheet`); leaving takes the X
  then Leave (`gmAskLeave`); messages and invites wait until you leave (`gmHold`/`gmAfter`; I'm lost still pops up). Sink the fleet: drag a
  boat to move it, tap to turn it (`sfMove`, `sfRotate`, `sfPlace`), drawn in CSS (`sfPart`), developers get a peek button. Guess the price
  only uses rounds with a photo (`gpPhoto`; journeys show the destination's photo and the distance) and keeps a half-typed guess across
  redraws; every photo is loaded at the start (`gmPreload`). "Where in SEA". The Trip tally is for the people in a split-costs group,
  with the group's shared forfeit (`groups/{gid}/ff`).
- **Poker** (Dylan, 18 Dec 2026; first in Friends › Play, for everyone): Texas Hold'em, no limit, 2-8 players (`PK_SEATS`), **play tokens** (the blinds go up with the buy-in, Dylan 21 Dec 2026: the small blind is a hundredth of it, 1,000 plays 10/20 and 10,000 100/200, so everyone starts with 50 big blinds: `pkBuyCfg`, `pkBlindFor`, `PK_BUYS` in tokens; Dylan scrapped the local money on 19 Dec 2026 and the 🪙 on 20 Dec: an amount has a wooden chip beside it, `PK_TK`, else none). `js/poker-core.js` is the engine (pure, tested by `tests/poker.js`, which unit.js runs in its first pass): rules, side pots,
  hand ranking (`pkBest`), and **fair dealing with no dealer** (mental poker): every phone shuffles once from its own seed and the cards are
  EC ElGamal on secp256k1 under the joint key of all phones (card c = (c+1)·G, Schnorr key proofs); your two cards open only on your phone,
  the board for everyone at once; afterwards secrets are revealed and every phone checks every shuffle and share (`pkChecker`, a step at a
  time). Folded cards are never shown. A hand is an add-only log `poker/{pid}/{k}/h/{n}/{pushId}` `{u,a,t: server time,…}` replayed by
  `pkReplay` on every phone (a finished game is frozen); `poker/{pid}/{k}/t/{uid}` `{n,tab}` notes let a phone catch up; the host's choice
  is the party's `s.c` `{host,cur:"TOK",sb,dl,buy,rb,seats,b0,t,pv}` (`PK_PV` must match, now 3). Stalls: 15 s a turn (`PK_TURN_MS`, as in the
  apps Dylan sent; `pkTurnMs`), then checked or folded for that turn only: **there's no sitting out** (Dylan, 20 Dec 2026; no button, menu item
  or words for it). A phone that left or went quiet is skipped and shown as Away (`tab.out`), and deals itself back in when it's back (`pkAway`
  → `in`); one that ran out of time is `slow` the next hand (`tab.slow`: the hand waits only 15 s for it, `pkAllGone`); quiet phones lose
  what they put in; a cheat is named and forfeits. **Invite mid-game** (20 Dec 2026): anyone at the table, ••• › Invite friends (`pkInvite`,
  `pkInviteSend`: PATCH `parties/{pid}/m`, the usual `invites/` popup); they take a seat from the next hand (8 at most, then they watch).
  `js/poker.js` is the table (seats round it from `PK_SPOTS` [x, y, bet x, bet y] in mockup pixels, one layout per number of others, 8 when
  watching a full table; `PK_SEAT_SCALE` shrinks seats, bets and, past 4 others, the pot, so nothing covers anything with
  every seat betting 9,950 with a full stack of chips (only the engraved place name, from 5 others); checked by laying it out and measuring);
  amounts on the table are short, `pkAmtS`: 995k, 1.25M, in full on the buttons, your own stack and the results), the lobby (buy-in
  `PK_BUYS` up to 250,000 tokens or typed, 100 to 250,000 (`pkBuyTok`); rebuys, the leaderboard), `pkListen` (stream + small `startAt` polls; `kick` after a post),
  buttons that grey out until a move comes back (`P.busy`), the final standings and Play again (the host's phone deletes the last game).
  The Firebase rules check every entry (`poker` in database.rules.json, mirrored in tests/fakefirebase.js).
  Added 19 Dec 2026 (Dylan): the host can type **their own buy-in**; animations are timed from when the phone first saw
  the event (`fx` in `pkRender`), and the table is only redrawn when its HTML changes (`P.viewKey`, delays stripped), so nothing flickers
  and faces keep playing. Your own move shows at once (`H.opt` replayed into `H.sv`, for the screen only; `pkAuto` and the timers use the
  real log). **Faces** (`js/poker-cam.js`): front camera and microphone over WebRTC, phone to phone, free Google STUN only (no TURN, so some
  mobile networks won't connect: it says so after 3 tries); signalling in `rtc/{pid}` (`on/{uid}` {s,t} every 30 s, `x/{a_b}/{uid}`
  {y,d,s,to,n}: the lower id offers, whole SDP once gathered); faces go in the seat circles (`pkCamPlace` moves the same video elements),
  sound plays from hidden audio elements, a tap shows a face big; leaving the table turns it off.
  **Beach round** (Dylan, 19 Dec 2026, from two Monopoly Poker recordings and two mockups): the game sheet gets `.pk-beach` (`pkBeach`).
  **The table is Dylan's three mockups** (rebuilt 19 Dec 2026: "I want it to look exactly like this"; not in the repo, they have friends'
  photos: saved as `tools/poker-art/m1-m3.jpg`, which .gitignore keeps out, when the pictures need cutting again):
  `python3 tools/poker-art.py` cuts every picture out of them into `img/poker/*.webp` (precached): `jungle` (the beam, jungle, title, the
  😂 ? ✕ boards and the bar's boards), `table` (its own picture with a shadow; its far end rebuilt wider and straight on 20 Dec 2026 so
  the dealer can lean on it; the tiki face is back in the bottom medallion), `tray` (your cards' tray, the medallion and the stack plaque),
  `sand`, the Chang (only the source for `changs.webp`: three standing up in hollows in the sand top left, with their shadows, beside the dealer, moving up with her, `.pk-changs`,
  drawn by `python3 tools/poker-changs.py`) and the ashtray (its smoke drawn in CSS), the seat ring, disc and plate (the D, SB and BB buttons and the chat button are `badges.webp`, from `python3 tools/poker-badges.py`), the FOLDED stamp, the wooden buttons
  (`btn-fold` walnut, `btn-check` teak, `btn-raise` light oak, `btn-gold`), the raise board and its knob. **20 Dec 2026 (Dylan's list):**
  the table sits much further down (`--dy`: the tray's top minus 994 mockup pixels, at least 150; `pkY` for table points, `pkTA` in the
  tray) with the **dealer** opposite you, leaning on the far rail: a girl in ten poses from Dylan's sheet (`python3 tools/poker-dealer.py`
  → `img/poker/dealer/*.webp`, `PK_DLR_BOX`, `pkDlrPose`: luck on the first hand and when tapped ("Good luck!"), clear, shuffle with
  a riffle, deal, flop, collect the bets, think after 5 s, count, collect and win at the end, then clear and shuffle while the hand is
  still on screen (quicker after a fold win, `fast`); bots wait for her shuffle (`P.botHold`, `P.botWake`); `P.poseT` wakes her; the
  script stretches luck and win down to the rail (`MEND`) and trims the pale rim). **Chips**: Dylan's
  wooden chip with gold ornament (`python3 tools/poker-chips.py` → `chips.webp` face on, `chips-lie.webp` lying down; picture 0 blank,
  1-14 worth `PK_DENOMS`, the value in gold Cinzel), a stack per bet (`pkStackHTML`, biggest on top), up to three for the pot (`pkPotPile`,
  adds up to it), and each chip that moves flips over in 3D (`pkCoinHTML`). **Cards** (20 Dec 2026, second round): Dylan's "Tropical Driftwood & Tattoo"
  sheet (`tools/poker-art/deck.jpg`, kept out of git; `python3 tools/poker-deck.py` → `card.webp` linen paper, `card-wear.webp` over the
  ink, `WEAR` 0.4, `suits.webp` the four carved suits (the heart's lotus replaced by a leaf sprig from the club: no Buddhist imagery),
  `courts.webp` J Q K: Dylan's own court pictures (`tools/poker-art/courts-sheet.jpg`, kept out of git), 12 figures, one for every suit and rank (`--ct` in `pkCardHTML`;
  the queen of diamonds' lotus swapped for a coral hibiscus), `back.webp` the carved teak back with a turtle
  in the medallion instead of the lotus); charcoal spades and clubs, crimson hearts, amber diamonds (`.di`), the carved suit in the middle (`.ace` bigger),
  board cards filling the felt's five holes to the pixel (`PK_HOLES`, `PK_HOLE_Y`, `pkHoleFit`, `pkHoleStyle`: the hole's bottom width, its lean as a
  skew, as a 3D tilt drew blurry, and its top corners as a clip-path), rank and suit drawn in CSS, turned over as they land (`.pk-cbk`; `.pk-cb`
  is the camera button). The whole game is in **Cinzel** (`fonts/`, SIL OFL; only the poker sheet: `--pk-font` on `.sheet.pk-beach`; the
  memes keep Impact). Flights use transform only (GAP 0.22 s, FLY 0.62, COIN 0.7: slowed on 20 Dec 2026 so you can follow them). **Sounds** are made on the phone (`pkSnd`: deal, flip,
  riffle, chip, lift, stack, all in, check knock, fold, click, turn, tick, win, the crab's sand and scuttle; `pkAmbience`: the sea while sounds are
  on, no wind since 20 Dec 2026); a wooden button goes down onto its base with a click and an 8 ms buzz where phones can (`pkPress`). On the phone
  `--u` is one mockup pixel (756 across, `min(100cqw/756, (100cqh − lift)/1494)` on the sheet, `container-type:size`), the jungle is pinned to the
  top and the tray to the bottom (`--tray`, `--lift` for the home line), sand in between with soft fades; everything that changes is placed
  in mockup pixels (`pkU`, `pkAt`, `pkTA` in the tray, `PK_SLOTS`, `PK_POT`, `PK_DEAL`, `PK_MINE`…) and the real header buttons sit over their
  pictures. The place (`hereTown()`, else the country) is engraved under the board with line-and-diamond flourishes (no lotus);
  card backs and the WINNER ribbon are CSS. Fold (walnut) / Check-Call (teak) / Raise (light oak), and on the raise board the gold Raise;
  Fold is always offered on your turn (blinds too). Plates: name and tokens, "Thinking…" on the turn seat,
  only the name once folded (darker, with the stamp); the label under a plate says what they did (CALL, RAISE: the amount is on the bet).
  Whose turn: the seat grows and glows, a ring green → yellow → red and the seconds (`pkSecs`, every tick without a redraw); YOUR TURN in
  cream letters glowing orange. Not your turn: **pre-moves** Check/Fold, Call x, Call any (`P.pre`, `pkPre` after each update; Call x drops
  if the bet changes). Raise: the mockup's **raise board**: Min / 2x / 3x / All in (`pkRaiseQ`: 2x and 3x of the bet, or of the big
  blind), − and + a big blind, and a slider along it (`#pkR` role=slider, pointer drag, square-root scale, snaps to the big blind; the first
  tab that matches lights up). Bets green when matched, amber when short; chips fly seat → bet → pot (`swept`) → winner, with the WINNER
  ribbon (the hand's cards in the order you'd say them, `pkFiveOrder`; at the top as in the mockup only where it covers nobody but
  the winners, else halfway or at the bottom of the felt, wherever covers fewest: `pkWinY`, `PK_WIN_Y`) and sparks; cards shown at the end fan out over the player's own circle
  (never over the board or a neighbour); the pot is a pile that grows (`pkPotPile`); a fold
  winner gets **Show / Hide** with a bar running down. Sounds made on the phone (`pkSnd`, Web Audio; 🔊 beside Hand in practice, in the
  ••• menu with friends, where the bar's slot is the camera, then the microphone mute; `pk-snd`; woken by the first tap). The lobby shows
  the empty tray, the Changs and the ashtray too (`.pk-lob` on the sheet, set by `pkLob`). After a hand, **quick lines** (`MM_QUICK`: Yikes lad, Get fucked, Shit, gg, Neil deal) for 12 s, sent
  like memes (`q0`–`q4`). **Leaderboard**: `pkboard/{uid}/{pid_k}` `{n: tokens up or down in that game, t}`, each phone writes its own after
  every hand (`pkBoardSave`), read whole (`pkBoardLoad`, 30 s cache), in the lobby, the ••• menu and the final screen.
  **20 Dec 2026, second round (Dylan's list):** no more jitter when a play is made: the table and the buttons are **patched in place**
  (`pkPatch`: elements keyed by `data-k`, else tag and first class; an element's running animation keeps its delay; `pkUnbind` clears
  old handlers), never rebuilt. The **table grows** where the screen has room (`pkFit` → `PK_GROW`, `--tkx`/`--tky` on the sheet: up
  to 1.8% wider (the brass corners stay on screen) and 10% taller, from its bottom edge; `pkMx`/`pkMy` move every table point with it, `pkXY`; the dealer and the Changs
  move up with the far rail; the board cards stay the holes' size). Slower, clearer: what just happened is said above the message
  (`pkDidTxt`, `.pk-did`: "Gecko raised to 40", "The flop"), the WINNER and the dealer's end-of-hand poses are spread out, the hand
  stays up 8.7 s after a showdown's slow reveal (4.8 s after a fold). The dealer's poses **fade into each other** (the new one over the old, which
  goes once covered; each held at least half a second, `P.poseAt`) and she **shuffles a different way each hand** (`PK_SHUFS`:
  riffle, bridge, overhand, fan, three-pile cut, spring; `pkShufOf`, `pkShufHTML`, each with its sound `PK_SHUF_SND`; a random start
  per table, `P.shufOff`). **Tap the Changs, the cigarette or the spliff** (`pkFx`, this phone only): you have it, seen through your own
  eyes (drawn on canvases since 20 Dec 2026, third round: `pkBottleArt`, a Chang bent in perspective with its beer going down, and glugs;
  `pkFxStick`, the cigarette or spliff with its ember, ash and the smoke breathed out, `pkSmoke`), then
  drunk (only the beer moves the screen: the whole sheet sways, `rotate`/`translate`/`scale` on the sheet from requestAnimationFrame, never `animation`, which the sheet
  uses), stoned (a red tint, `.pk-fx-tint`, straight on the sheet so it can mix with the game; heavy eyelids top and bottom, `.fx-eye`,
  a blink) or relaxed (warm light, slow breathing); `pkFxStop` on leaving. **Running tally** (`PK_TALLY` sign on the sand right of the
  dealer, tap for everyone's): the leaderboard with the game on the table counted as it stands (`pkWithLive`, `pkLiveNets`); against
  bots kept on the phone by name (`pk-tally` in localStorage, `pkTallySave` after each hand, `pkTallyLocalRows`), shown in the bots
  lobby, the ••• menu and the final screen.
  **20 Dec 2026, third round (Dylan's list):** **Rooms**: Friends › Play › Poker opens `pkRoomsOpen` (rooms open, Create a room, practise
  against bots). `pkRoomCreate` makes a party with every friend in `m` (`room:1`) and sends each an `invites/` entry with `r:1` ("X opened
  a poker room", Join; hidden after a day, `PK_ROOM_MS`); open rooms are listed there, on Friends › Play and in the Friends alerts
  (`pkRoomInvites`, `pkRoomsPaint`); the lobby lists who's joined (`j`), the host deals when ready, anyone can join mid-game (next hand).
  No rules change. **Who's who**: wooden D, SB and BB buttons by the seats (`.pk-pos`, from `s.btn`, `s.sbU`, `s.bbU`); the turn seat has a
  big gold glow (`.pk-glow`). **Chat button** in the sand right of the table (`#pkChat`, `PK_CHATB`): 8 emoji (`MM_EMOJI`, ids `e0`-`e7`)
  and up to 5 quick chats of your own, 15 letters each (`pkChats`, `pk-chats` in localStorage, `PK_CHAT_N`, `MM_CHAT_MAX`; sent as
  `t:<text>`), popping up over your seat like the memes (1.2 s apart). **Peek**: a switch in the sand left of the table (`#pkPeek`,
  `PK_PEEKT`, `pk-peek`): your cards stay face down until you hold them (`pkPeekHold`). **Give tokens**: tap someone's face
  (`pkGiftOpen`): an amount up to your stack (`PK_GIFTS`) or typed, then confirm; a log entry `{a:"g", v:to, m:chips}`, given when the
  hand ends (`pkApplyEv`, `s.gifts`; chips fly across). **Chip sounds** (`lift`, `chip`, `stack`) for bets, sweeps, wins and gifts, and
  chips **dropping** onto the stacks (`.pk-stk i.dr`). **Cards** arc up and drop with a bounce as they fly (`pkFlyC`); turning one over
  lifts it, flips it with a slight twist and drops it back (`pkLift`, `pkFlipA/B`). **Slow showdown** (`pkSdPlan`, `PK_SD0`,
  `PK_SD_STEP`, `PK_SD_CARD`): once the board has landed, whoever bet last shows first, each card is turned over in turn (`.pk-c.sd`) and
  the hand named, with "Showdown!" until all are up; only then do the winning five light up (`.hlw`, drawn afresh so the glow's timing is
  right), the chips go and the WINNER ribbon shows (`winAt` is added to every winner timing and the dealer's). Your own phone doesn't wait
  for your own cards. (`pkPatch` now also starts an animation that has only just been given a start.) **The crab**
  (`js/poker-extra.js`): once a game, 5 to 7 minutes in (`pkCrabDue`, from the game's start and id, so every phone at about the same
  time; `pk-crab` in localStorage keeps it to once), a horn-eyed ghost crab drawn on the phone (`pkCrabDraw`: legs worked out so the
  feet stay put, `PK_CRAB_LEGS`; shell, claws, stalk eyes with horns, shadows) comes out from under the jungle's leaves on the right
  (`pkCrabLeaves`: only the leaves of jungle.webp are drawn back over it), climbs the right rail, crosses the felt just below the pot in
  bursts (`PK_CRAB_PATH`; `pkCrabSurf`, the rail and felt heights measured off table.webp) and runs off on the left: a canvas under the
  stage (`.pk-crab`), never tappable, with little scurry sounds; skipped for reduced motion. **The commentator** (also js/poker-extra.js; developers only:
  ••• › Commentator, `S.dev`): written lines (`PK_CM`), no AI; with friends it's switched on for the whole table (`parties/{pid}/cm`
  {on,by,t}), against bots on this phone (`pk-cm`); each line is picked the same on every phone (`pkCmLine`), queued by importance
  (`pkCmSay`, `pkCmPump`), shown on a board under the top bar (`.pk-cm`) and read out in a British voice while sounds are on
  (`pkCmSpeak`; `pkCmPrime` on the first tap, for iPhones): moves, cards, gifts, the crab, slow players (`pkCmThink`), and the winner only
  after the reveal. Developers also get ••• › Send the crab now (this phone only).
  **21 Dec 2026 (Dylan's list after a recording):** the next hand waits for every phone to finish showing the last one (`pkAuto`
  holds this phone's key while `P.prev` is on screen), so a slow showdown can't run your 15 s out unseen, and the old hand goes at once
  if it's your turn (`pkTick`); your turn is far more obvious (`.pk-turnf`, a gold glow pulsing round the screen, YOUR TURN pulsing,
  a buzz where phones can); a seat keeps its tokens while it thinks ("Thinking…" goes under the plate, `.pk-say.think`); a card's flip
  has no sliver of its back left down the middle (`pkFlipA/B`, `pkFlipSA`: each side hidden once edge-on); the quick chats are only in the
  chat button (`pkQuickOn` is off, no row after each hand); the **raise board is open on your turn** above your cards (peek and chat
  hidden under it) so a raise is one tap on the gold button, which says how much (`pkGoLabel`); its tabs are Min, ½ Pot, Pot, 3x and
  All in (`pkRaiseQ(curBet, L, pot)`: a pot raise is the bet plus the pot once you've called; a tab sets its amount exactly), on
  `raise.webp` with five blank tabs from `python3 tools/poker-raise.py` (after poker-art.py; the words are CSS).
  **Poker against bots** (Dylan, 19 Dec 2026): Friends › Play › Poker against bots (`openPokerBots`, shown even without Firebase): 1-5 bots
  (`PK_BOT_NAMES`), the whole table on the phone (`ctx.local` → `PK.local`: hand logs in memory, `pkLocListen`/`pkLocAdd`; `pkSend`'s 4th
  argument sends as a bot; secrets in memory). The bots run the real engine (`pkBots`: `pkMyMove` for their shuffles and shares, a turn
  after ~1.3-2.5 s from `pkBotPick`/`pkBotStrength`) and keep the 15 s timer on you. No database, leaderboard, Trip tally, camera or quick lines (the practice tally instead);
  the 😂 memes work, on this phone only (`ctx.local` in `mmSend`).
- **Chess** (Dylan, 22 Dec 2026: "same standards of graphic and playability as poker"; Friends › Play › Chess, for everyone, works without Firebase too).
  `js/chess-core.js` is the engine (pure: rules, `chReplay`, `chSan`, `chOver`, a proper search `chThink`; it is also the worker the bots think in, so the
  board never freezes; `chAsk` falls back to the page). Six bots, `CH_BOTS`: crab, gecko, monkey, hornbill, buffalo, tiger, each checked to beat the one below.
  `js/chess.js` is the table: `chHub` (colour, clock `CH_CLOCKS`, bots with your record `ch-rec`, friends, two of you on one phone). One game is one small record G
  `{p:[white,black], mv:"e2e4 e7e5 …", c, r, at, end:{w,why}, dr, tb}`: live at `parties/{pid}/s` (only the player whose move it is writes one; `o` {col,clk} is what the
  host picked; `ck/{uid}` measures the database's clock; **no Firebase rules change**), on this phone in localStorage `ch-game` (carry on later). Clocks start after white's
  first move; your own phone calls your flag, theirs 3 s later. Tap or drag, dots, a move lined up while they think (`C.pre`), Take back and Hint (bots), Ask back and Draw?
  (friends), ◀ ▶ through the moves, promotion, the king falls over, Look back (`chReview`: marks, accuracy, who was winning), Copy the game (PGN). Chat, memes, faces on camera,
  the Changs and the ashtray are poker's: `pkcT()` in js/poker-cam.js is "the table that's open", poker's `PK` or chess's `CH`.
  **The pictures** are modelled and rendered in Blender by us, no bought or copied set: `tools/chess-art.py` (needs `pip install bpy`; about 20 minutes) then
  `tools/chess-sheet.py RENDERS` → `img/chess/*.webp`. The board's corners in `CH_VIEWS` come from its board.json: change the camera and you must change them.
  `chAt`/`chFind` turn squares into picture points and back; pieces are drawn back to front over a layer of their shadows (`chMen`, `chPut2`), `chFit` places everything.
  Tests: `tests/chess.js` (perft counts against the published numbers; `node tests/chess.js`, `FULL=1` for deeper), run by unit.js in its first pass, and the smoke run.
- **Memes** (Dylan, 18 Dec 2026; `js/memes.js`): 46 public-domain pictures (Wikimedia Commons and the Met's open access; the last 16, `face:1`, are funny faces with no caption from the Met, `tools/meme-faces.py`, under "Just faces" in the picker), cropped square to 400 px in
  `img/memes/` (`MEMES`: id, label `n`, top/bottom caption `t`/`b` in meme letters drawn by CSS, painting `art`). The 😂 button in every
  game's header (`mmPicker`) writes `parties/{pid}/mm/{uid}` `{m,t}`; every phone in the game pops it up for 4 s, small, just above the sender's seat or picture (`mmSpot`; else under the header), with their name
  (`mmCheck` from the party listener, `mmFresh`: only newer than seen, never your own, nothing old when a game opens). One per 3 s.
  The pictures are cache-first in `sea-trip-media-v1` (kept across updates) and fetched one by one when a game opens (`mmPreload`).
- Activities on the map open a row of sections like Essentials (`ui.doKinds`, `CHIPS.cool` with `kinds`), including **Boozas** (id `boozer`, no explainer toast): bars,
  pubs, clubs and bottle shops (kind `liquor`, added to built folders by `node tools/osm/add-booze.js`; extract.py keeps them now).
- `js/funny.js`: funny mode (Settings › Funny mode, `S.funny`, off by default; nothing runs while it's off). Munch slides `img/tom-fried.jpg` across (no box, big text),
  Nightlife `img/tom-aid-ping.png` with a half-second two-tone alarm (Web Audio, `funnyAlarm`) and flashing yellow exclamation marks. On start `media/tommy.mp4`
  plays full screen (blob URL, inline, with sound if allowed, else muted), then fades away; it also plays when the app comes back after 10+ minutes away
  (iPhones often resume rather than restart). `media/` is kept in its own cache (`sea-trip-media-v1` in sw.js) so updates don't throw the video away. Tapping China on the main map
  (`funnyMapTap`, called from the map's click handler; GEO's China, which stops at 30°N, plus a coarse Natural Earth outline north of that) plays
  `media/chinese.mp3`. Opening Tools › Friends makes Ben wave: `img/ben-wave.png`, a 16-frame see-through strip cut from
  `media/ben-wave.mp4` by `python3 tools/ben-sprite.py` (flood-fills the black from the edges, so his navy jumper stays), animated with CSS `steps()`.
- `js/split.js`: Tools › Split costs: "On this phone" (`S.split`, shared by link) or a live group with friends (bottom of
  `js/friends.js`: `groups/{gid}` in Firebase, members only; last copy kept on the phone for no signal). The page works from a "model".
  The tally shows first; the payment form opens from **Add a payment**. Only the developer phone (`admins/`) can delete a live group or
  take someone out of it (members can still add people); the rules enforce it.
- Friends also has **I'm lost** (`frSosSend`): an alert on every friend's phone (`sos/{to}/{from}`, popup on any screen) with your spot,
  a Call button (your number in `phones/{uid}`, readable only by the friends in `pallow/{uid}`) and your WhatsApp/FaceTime group call link.
  A web app can't ring several phones at once. Photos of friends are cropped by hand first (`frCropPhoto`).
- Tools › Developer also shares the developer phone's Google key with friends they switch on (`gkey`, `gkeyok/{uid}`, `gkeyask/{uid}`;
  `googleKey()` falls back to it) and shows what's used by whom (`stats/{uid}`, counts only: Google photos/lookups/camera, pages opened), for Today, Last 7 days,
  Last month or All time (`STAT_PERIODS`; Firebase keeps every day).
- Photos load from `places/photos.json` (each place's Commons file, built by `node tools/photo-index.js`, then `node tools/photo-geo.js`,
  which adds places OpenStreetMap doesn't link but whose Wikidata item has the same name at the same spot): no lookup on the phone.
  Re-run both after rebuilding any `places/` folder. **A place shows its own photo or none** (Dylan, 19 Nov 2026): the typical
  photos of each kind (`img/kind/`, `KIND_PHOTO`) are switched off with `SHOW_TYPICAL = false` in `js/detail.js`. A card or sheet photo
  that won't load moves on (Google › free photo › the drawing, `photoAfterFail`); Google gets 8 s per card. Place field `ph` is a phone number; a stored photo is `pic`.
- `js/ask.js`: questions in the map search, typed or spoken ("nearest toilet", "cheap noodles near me"): rule-based, no AI.
  "Top 5 temples", "cheapest 3 hostels", "worst 3 bars in Pai", "10 most expensive restaurants" (`parseTopN`, `rankTop`, `goTop`): any number
  (max 25), ranking word and kind of place, optionally "in <destination>"; the answer goes on the map as numbered pins only (`ui.mapPick`,
  source `pick`, strip `pickBar` at the bottom), and a place's details sheet gets Back to all N / previous / next (`pickNavHTML`). Any map chip clears it.
  "Worst" ranks only rated places; cheapest/most expensive use the researched price, else the estimate.
  `js/ask-more.js`: what a tuk-tuk/taxi should cost (`fareEstimates`, est. from the Bangkok meter and researched app fares), how long, how far,
  and "I'm hungover / got the shits" (`REMEDIES` per country, with sources; also the guide's "Hangover and the shits" section).
- `js/transport.js`: journey planner over `D.net` (Thailand, Cambodia, Vietnam, Laos, Singapore, Malaysia and Indonesia; the newer
  countries come from `node tools/transport-asia.js` and `node tools/transport-my-id.js` (Malaysia, Java, Sumatra, Flores, Sulawesi,
  Kalimantan, Raja Ampat), re-runnable, sources per link (Seat 61, Wikivoyage); legs whose source gives no time are `verified:false`). Nothing is worked
  out until **Search** is pressed; a journey opens in a sheet with every leg and a map (each leg its own colour, numbered stops, mode icons);
  flight legs link to Google Flights on the chosen date. When a country is added to the map, research its transport too. Its map
  names the `D.cities` that aren't stops (`city-name` layer) and the stops from zoom 4.6.
  Totals show in the money of the country a journey starts in. `node tools/transport-fares.js` (re-runnable, fills gaps only, never
  overwrites a saved price) priced 53 more legs on 23 Nov 2026 from Lomprayah's booking API, Baolau (operator fares), Seat 61, Wikivoyage,
  BusOnlineTicket and Kiwi.com, and added Lomprayah's Bangkok/Hua Hin to Gulf-island bus-and-boat tickets. Kiwi flight fares
  (`tools/transport-fares-kiwi.json`) are the lowest one-way seen, so those edges have `from:true` and a journey with one shows
  "from £x" (`t.low` in `tripPrice`), never a range. `js/tools.js`: Tools hub, currency, translator, Settings.
- **Translator** (Dylan, 14 Dec 2026, js/tools.js): what's typed is matched to checked phrases first (`findPhrases`, `paintBook`): the
  hand-checked `PHRASES*` lists, then Wikivoyage's phrasebooks (`places/phrases/{th,vi,id,ms,lo}.json` from `node tools/phrasebooks.js`,
  precached by sw.js; loaded by `loadWvBook` into `wvBooks`). Blanks are filled from the lists' own words or a typed name (`pfWord`);
  with a checked answer no machine translation is asked for until **Machine translation too**. Phrasebook › Every phrase browses the
  whole list. No Wikivoyage list for Khmer (its page has misspellings).
  **Offline packs** (Dylan, 15 Dec 2026, `js/langpack.js`): Mozilla's Firefox Translations models for English <-> Thai, Vietnamese,
  Indonesian and Malay (`lang/<pair>/`, listed with sizes and checksums in `lang/index.json` by `node tools/langpacks.js`, which checks
  Mozilla's own checksums), run by the Bergamot engine (`vendor/bergamot/`) in a worker the page makes itself (`lpWorkerMain`). Nothing
  downloads until the pack box's Download (`paintPack`): files go into cache `sea-trip-lang-v1` (never trimmed; sw.js leaves `lang/` and
  `vendor/bergamot/` alone). Order in `translateVia`: Google (key and signal), the saved pack, then MyMemory. `mtTidy` fixes the models'
  slips (Thai ำ split in two, a stray "$" for the tone mark of the question's ไม่). No Khmer or Lao models (`LP_NONE`).
  Memory: one direction loaded at a time (`lpModel` restarts the engine to switch; about 250 MB real once it has translated), closed on
  leaving the Translator (`lpLeave`, called from `show`) or after 2 minutes; `lpGen` makes a start-up stopped part-way give up quietly.
- `js/camera.js`: camera translator. `js/tools-more.js`: budget, weather, Wi-Fi, guide, emergency, assistant, deals.
- `js/offline.js`: Tools › Offline & backup (city packs, backup/restore). Packs can include up to 150 free Wikimedia Commons
  landmark photos per city (500 px, credits kept); cards and the details sheet use them first (`PACK_PHOTOS`). Never store Google photos.
- `js/docs.js`: Tools › Documents. Tickets are named kind · person · route (`docKind`, `docPerson`; old ones renamed once by `docsUpgrade`, never a name the user typed) and transport documents are grouped per journey (`docTrips`), each sorted by person then type (`docSortKey`); edits in a document save as they are made (no Save needed). There is no top fade anywhere any more (statusfade removed 25 Nov 2026; status bar style "black"). iOS 26 blurs content under the clock itself; Dylan chose to leave that (25 Nov 2026).
- `js/trips.js`: Tools › Trips (Dylan, 23 Nov 2026): Start a trip / End trip records the phone's own GPS while the app is open
  (`trkKeep`: 40 m or 10 min; stretches with the app closed are dashed, `trkSegments`); after it, photos picked from the library go
  on the trip's map by their own EXIF location, else by the route's position at the time they were taken (`exifRead`, `trkPlace`),
  with a Photos switch (`S.tripPhotos`). Everything in IndexedDB `sea-trip-trips`, on the phone only. `S.tripOn` = the trip recording.
  Share live (Dylan, 25 Nov 2026): `tripl/{uid}` {n,s,e,p,t} readable only by friends in `tripok/{uid}` (`trkSendLive`, every 45 s while recording; `trkShareSheet` also sends a WhatsApp link `#tools/trips?f=<uid>`); friends see it under Friends' trips (`trkFriendPage`). Firebase may return a list as an object, so read lists with `Object.values`.
  Different from the journal experiment in js/road.js (places marked "Been here").
- `js/road.js` (after detail.js): life on the road, all experiments: Tools › Fair price (`FAIR`, `fairAnswer`), Heads-ups (`HEADSUP`,
  scams per route stop), Events (`EVENTS`, Full Moon Parties from `FULL_MOONS`), Trip journal (`S.been`, `S.visits`, `wrapped()`),
  Visa countdown (`VISA_DAYS`, `S.entered`); the arrival card (`openArrival`, once per stop, `S.arrived`); Leave by on a journey;
  Friends › Meet up (`meetSend`, a `msgs/` entry with `s:"meet"` and `m`) and Notifications (`pushOn`, `pushNotify`). `boot.js`
  runs `roadTick` every 30 s (real GPS only). Facts come from Wikivoyage town pages, Seat 61, AirAsia and gov.uk, named in place.
- Notifications with the app closed: `push/worker.js` (a free Cloudflare Worker: Web Push, RFC 8291/8292, WebCrypto only) reads
  `push/{uid}` with the sender's own Firebase token, so the rules (`push`, `pushok`) decide who may notify whom; `sw.js` shows them.
  Needs `window.SEA_PUSH = {url, key}` in config.js: Dylan's steps are in PUSH-SETUP.md. Tested in `tests/push.js` (run by unit.js).
- Transport timetables: an edge's `dep` is `{fromHub: [[leaves, arrives, +days, service]]}` with `depSrc`, and `day` is
  `{fromHub: {at, to, early, bag, tips, src}}`; `night:true` marks sleeper options (tp-overnight). Thai route facts are written by
  `node tools/transport-route.js` (run after `tools/transport-asia.js`, which re-creates its own links). `TOWN` in js/transport.js
  is getting around each route stop (Wikivoyage).
- **Point me there** (Dylan, 25 Nov 2026; end of js/detail.js, `pointMe`, `bearingTo`, `ptTurn`, `ptDist`): in a place's details when it isn't far; a big arrow toward the place (compass via `Heading`), the straight-line distance left and which way to turn, from GPS, works offline. The blue dot shows which way you face (Dylan, 14 Dec 2026): a beam and an arrowhead drawn outside the dot (`addHeadingImages` in js/map.js, 160 px images at half size), full strength even when iPhone calls the reading rough; iPhone only allows the compass after a tap, so it's asked on the first tap on the map once the dot shows (`#map` click, `Heading.asking` stops a second ask) as well as from the location button.
- `js/detail.js`: photos and the place details sheet, Google helpers (`googleKey`, daily allowance `G_DAILY`). Temples get no photo
  unless that exact picture was checked by eye (`PHOTO_CHECKED`); file names mentioning a Buddha are skipped. `js/boot.js`: starts the app.
- `css/app.css`: tokens in `:root`, Paper Atlas overrides under `:root[data-look="paper"]`, Design Lab knobs
  (`--ts` text size, `--chip`, `--pad`, `--card-gap`, `--card-ar`, radii).
- `sw.js`: service worker. Bump `APP` when files change. The app's own `js/`, `css/` and `config.js` load
  network-first (so a phone never mixes versions); places and tiles are cached; `sea-trip-packs-v1` holds saved cities and `sea-trip-lang-v1` the Translator's packs; neither is ever trimmed.
- `places/th/`, `places/id/`, `places/my/`, `places/kh/`, `places/vn/`, `places/la/` and `places/sg/` (all of Thailand, Indonesia, Malaysia,
  Cambodia, Vietnam, Laos, Singapore): the places databases, listed in `PLACE_DBS` in `js/places.js` (order matters for points outside
  every outline). Built from OpenStreetMap by `tools/osm/extract.py` (see `tools/osm/README.md`; Indonesia and Malaysia came from
  download.openstreetmap.fr with `--repair-borders`, since cloud sessions can't reach Geofabrik). Malaysia's and Brunei's outlines in
  `GEO` are real borders from `tools/osm/outline.py`; `node tools/destinations-my-id.js` adds their destinations to `D.cities`.
  Luggage lockers and gluten-free (`gf`) were added to the existing folders by `node tools/osm/add-extras.js` (Overpass); extract.py now keeps both.
  Country-specific parts: price tables (`PRICE_TABLES` in `js/estimate.js`), phrasebooks (`js/tools.js`), guide and emergency
  numbers (`js/tools-more.js`; `GUIDES` entries can carry their own `checked` date), destinations (`D.cities`, `DEST_NOTE`, Explore sections
  in `js/places.js`/`js/lists.js`: Indonesia by island group, Malaysia and Malaysian Borneo). The app follows `S.country`.
  Researched gaffs/munch/activities (`D.places`) exist for Thailand, Indonesia's original 17 destinations and a few main cities elsewhere.
  **Wikivoyage researched places** (24 Nov 2026): `node tools/wv-research.js` turns every Sleep/Eat/Drink/See/Do listing on the Wikivoyage
  pages of ~55 cities in Thailand, Cambodia and Vietnam (Bangkok's district pages too) into researched places (`wv:true`, price as written
  in `pt` and parsed into `p`, `hrs`, `ad`, `web`, the listing's photo as `img` → `pic`, never temples), about 2,800, in
  `places/research/{th,kh,vn}.json`, loaded after start (`researchReady`, `addResearch` in js/places.js). A map place with the same name
  within 350 m is the same place and only the researched one shows (`curTwin`). Listings without a position are placed only if exactly
  one OpenStreetMap place nearby has that name. `node tools/photo-near.js` finds a place's own photo on Commons (taken within 250 m, the
  title naming it) → `places/photos-near.json`, merged into photos.json with `--merge`.
- `vendor/`: MapLibre, pdf.js, Tesseract.js, Bergamot (see `vendor/README.md`). `media/`: funny mode's video and sound (not pre-cached; saved on first use).
- `tests/`: `run-all.js` (what `npm test` runs: unit and smoke with experiments off, then again with `SEA_EXP=all`), `unit.js` (logic, in Node), `smoke.js` (phone-size browser run; `EXPON` when all on), `load.js`, `serve.js`, `sweep.js` (not in npm test: taps hundreds of
  cards across every country and reports sheets that don't open, JS errors, photos lost between card and sheet), `check-new.js` (Map button, Boozer, typical photos, journey sheet).

## Rules

- Keep the tab names: **Map, Gaffs, Munch, Activities, Transport, Tools** (Settings behind the cog). Transport opens `#tools/transport`.
- Dylan wants every country to work to the same extent as Thailand. When adding one, do all the steps in `tools/osm/README.md`.
- Prices: local currency first, GBP alongside. **Estimates** are allowed only from the rules in `js/estimate.js`,
  always shown as "est." and never instead of a researched price. Never invent researched prices, hours, ratings or places.
- **No Buddha imagery anywhere** (deliberate choice). No temple drawings in themes either.
- Must work offline after first load, and on a 393 px wide iPhone screen (no sideways scrolling).
- Colour rule: the accent is only for **selected** things and the **one** main button on a screen.
  Category colours (`--stay --food --do --ess --move`) must match between chips, pins and map clusters in every look.
- Google: never add, invent or commit an API key. Dylan adds `config.js` himself on GitHub
  (`window.SEA_GOOGLE_KEY = "…";`). **Never delete or overwrite `config.js`.** Every Google feature must work without a key.
  Spend cap about GBP 25/month (Dylan, 19 Nov 2026; about six phones): cache results, only fetch for cards on screen, minimal fields,
  per-phone daily allowance (`G_DAILY`: photo 30, details 25, vision 15). Google photos are never stored beyond a day or saved offline (Google's terms).
- Documents stay on the phone (IndexedDB) and are read on the phone. Never send them to a server.
- **Standing permission from Dylan (given 17 Nov 2026), for while he's travelling with only his phone:** once a change is done,
  merge it straight into `main` and push, so it goes live, **but only if `npm test` passes in full** (it runs everything twice: experiments off, then all on). Work on a branch first,
  then merge into `main` (don't rewrite `main`'s history). If any test fails and you can't fix it, don't merge: push the branch,
  open a PR and tell Dylan in plain English what's wrong. After merging, tell him it's live and to close and reopen the app twice.
  If he asks to undo a change, revert its commit on `main` (a new commit; never force-push).

## Design Lab look codes

When Dylan pastes a `SEALOOK:{...}` code, make it the default look: put its colours into the `:root` tokens in
`css/app.css` (section colours, accent, app colours), its map colours into `MAP_STYLE` (via a script) and its sizes
into the CSS defaults, then check the night and Paper Atlas looks still read well. `labImport()` shows which keys exist.

## How to test

```bash
npm install          # once: playwright-core (drives the Edge/Chrome already installed)
npm test             # unit tests, then the phone-size browser run (starts its own server)
PORT=8766 npm run test:smoke   # if port 8765 is busy
```

The browser run checks every tab at 393 px, the map and clusters, filters, a place opening, both looks, the Design Lab,
Documents (a real PDF and a picture read on the device), the camera translator (Google replies faked),
two phones on a pretend Firebase (friends, messages, live split, and the games played against each other),
funny mode, saving Bangkok for offline and using it with no signal, and that there are no JavaScript errors.
Errors from blocked hosts and the missing `config.js` are ignored.

## How to publish

1. Merge the PR into `main` on GitHub. GitHub Pages redeploys by itself in a minute or two.
2. On the phone, **close the home-screen app fully and reopen it, twice**: the first open downloads the new version, the second shows it.
