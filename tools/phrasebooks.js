// Offline phrase lists for the Translator (Dylan, 14 Dec 2026: "translate phrases much better for Thai, Cambodian, Vietnamese
// and Indonesian"). Every phrase in the "Phrase list" part of Wikivoyage's phrasebook for each language: the English, the
// phrase as written there and its pronunciation guide, grouped by the page's own sections (Basics, Problems, Taxi, Eating…).
// Phrases with a blank (_____) are kept as patterns, so "How much is a ticket to Chiang Mai?" can be put together from the
// phrasebook's own pieces on the phone. Nothing is translated or invented here: a line the parser can't read cleanly is left out.
// Khmer is left out on purpose: Wikivoyage's Khmer page has misspellings (its numbers are even written in Thai digits),
// so Khmer keeps the hand-checked list in js/tools.js.
//   node tools/phrasebooks.js            writes places/phrases/th.json, vi.json, id.json, ms.json and lo.json
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "..", "places", "phrases");
const PAGES = {th:"Thai phrasebook", vi:"Vietnamese phrasebook", id:"Indonesian phrasebook", ms:"Malay phrasebook", lo:"Lao phrasebook"};
// the writing each language uses: a phrase without it on the "native" side was misread (or is a sign list the wrong way round)
const SCRIPT = {th:/[\u0E00-\u0E7F]/, lo:/[\u0E80-\u0EFF]/, vi:/[a-zA-Z\u00C0-\u024F\u1E00-\u1EFF]/, id:/[a-zA-Z]/, ms:/[a-zA-Z]/};
// spelling slips on the pages, put right from the same page: Thai "beer" is written เบียร์ in its own "A beer/two beers, please",
// and the Vietnamese page's "beer" line also lists rượu (spirits) where its "A beer" phrase uses just bia
const FIXES = {th:{"beer":["เบีย", "เบียร์"]}, vi:{"beer":["rượu, bia", "bia"]}};
const OTHER_SCRIPT = /[\u0E00-\u0EFF\u1780-\u17FF]/;          // Thai, Lao or Khmer letters: never in the English side

const get1 = url => new Promise((res, rej) => require("child_process").execFile("curl", ["-sfL", "-m", "60", "-A", "SEA-trip-app phrasebook tool (github.com/elitepotato57-lgtm/SEA-Trip-Claude-Code)", url],
  {maxBuffer:32 << 20}, (err, out) => err ? rej(new Error((err.code || "") + " " + url)) : res(out)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Wikivoyage sometimes says "slow down": wait and try again a few times
async function get(url){ for (let k = 0; ; k++){ try { return await get1(url); } catch(e){ if (k >= 4) throw e; await sleep(3000 * (k + 1)); } } }

// wiki markup to plain text (the parts phrase lines use)
function plain(s){
  return s.replace(/<!--[\s\S]*?-->/g, "").replace(/<!--|-->/g, "").replace(/<ref[^>]*\/>/g, "").replace(/<ref[\s\S]*?<\/ref>/g, "")
    .replace(/<nowiki>([\s\S]*?)<\/nowiki>/g, "$1").replace(/<\/?(span|small|big|sup|sub|u|s|abbr)[^>]*>/g, "").replace(/<br\s*\/?>/g, " ")
    .replace(/\{\{IPA\|[^}]*\}\}/g, "").replace(/\{\{[^{}|]*\|([^{}]*)\}\}/g, "$1").replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[https?:\S+ ([^\]]*)\]/g, "$1")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/[\u200B\u200C\u200D\uFEFF]/g, "")
    .replace(/'''/g, "").replace(/\s+/g, " ").trim();
}
// the first ":" that is outside brackets and italics: where a definition line splits into English and the phrase
function splitAt(s){
  let depth = 0, ital = false;
  for (let i = 0; i < s.length; i++){
    const c = s[i];
    if (s.startsWith("''", i) && !s.startsWith("'''", i)){ ital = !ital; i++; continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth = Math.max(0, depth - 1);
    else if (c === ":" && !depth && !ital) return i;
  }
  return -1;
}
// English words that show a bracket (or a sentence) is a note about the phrase, not part of it
const NOTE_WORDS = /\b(formal|informal|colloquial|literally|lit|essentially|polite|politely|male|female|man|woman|men|women|used|usually|muslim|singular|plural|person|pronoun|optional|meaning|means|the|to|for|of|an|is|are|you|your|if|when|older|younger|speaker|said|by|its|more|common|term|word|which|and)\b/gi;
const noteish = t => (t.match(NOTE_WORDS) || []).length;
const EN_WORDS = /\b(i|am|at|in|on|the|a|is|are|you|my|me|to|where|what|how|can|do|please|it|this|that|with|from|have|want|need)\b/gi;
const enScore = t => (t.match(EN_WORDS) || []).length;
// "สวัสดี (''sa-wat-dii'')" -> {say:"สวัสดี", rom:"sa-wat-dii"}; Latin-script languages the same, rom may be in plain brackets.
// Notes written after the phrase ("Usage note: …", "(Literally: What news?)", "(formal)") come off; short ones are kept as notes.
// A note in the middle of a phrase ("Tôi cần (second person pronoun) giúp") means the phrase isn't complete: it's left out.
function nativeSide(s, lang){
  const rom = [], notes = [], latin = !["th", "lo"].includes(lang);
  let bad = false;
  let text = s.replace(/\s*(Usage note|Note|As in|NB)\b\s*:?[\s\S]*$/i, "");
  text = text.replace(/\(\s*(?:\.\.\.|…)?\s*''([^']*(?:'(?!')[^']*)*)''\s*'?\)/g, (m, r) => { rom.push(r); return " "; });
  text = text.replace(/''([^']+)''/g, "$1");
  // the Vietnamese page often writes the pronunciation in plain brackets, with its own letters (Mở cửa (mer-kưə))
  // (the last bracket, at the very end)
  if (lang === "vi" && !rom.length) text = text.replace(/\(([^()]*)\)([\s.?!,]*)$/, (m, n, tail) => noteish(n) ? m : (rom.push(n), tail));
  text = text.replace(/\(([^()]*)\)/g, (m, n, at, all) => {
    if (!/^[\x20-\x7E’]+$/.test(n)) return m;                               // has the language's own letters: part of the phrase
    const atEnd = !/[^\s.?!,;:/]/.test(all.slice(at + m.length).replace(/\([^()]*\)/g, "").replace(/\s(or|\/)\s[\s\S]*$/, ""));
    if (lang === "vi"){ if (!atEnd && noteish(n)) bad = true; if (n.length <= 40) notes.push(n.trim()); return " "; }  // Vietnamese words have accents: a plain bracket is English
    if (latin && !rom.length && !noteish(n) && (lang === "vi" || /[A-Z]{2,}|-/.test(n))){ rom.push(n); return " "; }   // a pronunciation in plain brackets
    if (noteish(n) || /^lit/i.test(n)){
      if (!atEnd) bad = true;
      const t = n.replace(/^lit(erally|\.)?:?\s*/i, "literally ").trim();
      if (t.length <= 40) notes.push(t);
      return " ";
    }
    return m;                                                                   // a word you can leave out: "Saya (tidak) bisa…"
  });
  if (latin) text = text.replace(/\s+or\s+/g, " / ").replace(/\s*;\s*/g, " / ").replace(/\s*\/\s*/g, " / ");
  else text = text.replace(/\s+or\s+/g, " / ");
  let say = fixBrackets(plain(text).replace(/\s+([?!.,])/g, "$1").replace(/^[\s:;,/]+|[\s:;,/]+$/g, ""));
  if (latin && noteish(say) >= 2 || /["“”]/.test(say)) bad = true;           // an English sentence about the phrase was left in it
  return {say, rom:plain(rom.map(r => r.trim().replace(/^["“]|["”]$/g, "")).join(" / ")).replace(/'+$/, "").replace(/^\.+$/, ""), note:notes.join("; "), bad};
}
// "Hello. (''polite, speaker is male'')" -> {en:"Hello.", note:"polite, speaker is male"}
function englishSide(s){
  const notes = [];
  const en = s.replace(/\(\s*''([^']+)''\s*\)/g, (m, n) => { notes.push(n); return " "; }).replace(/''([^']+)''/g, "$1");
  // "Can you speak {language}?": the page's own blank
  return {en:plain(en).replace(/\{[a-z ]+\}/gi, "…").replace(/\s+([?!.,])/g, "$1"), note:plain(notes.join("; "))};
}
const BLANK = /_{3,}/g;
const fixBrackets = s => { const o = (s.match(/\[/g) || []).length, c = (s.match(/\]/g) || []).length; return o > c ? s.replace(/(\[[^\]]*)$/, "$1]") : s; };

function parse(wiki, lang){
  const lines = wiki.split("\n");
  const out = [];
  let inList = false, sect = "", sub = "", infobox = 0, skipped = 0, kept = 0;
  for (const raw of lines){
    const h = raw.match(/^(={2,5})\s*(.*?)\s*\1\s*$/);
    if (h){
      const name = plain(h[2]);
      if (h[1].length === 2){ inList = /^phrase(s| list)$/i.test(name); sect = sub = ""; continue; }
      if (!inList) continue;
      if (h[1].length === 3){ sect = name; sub = ""; } else sub = name;
      continue;
    }
    if (!inList) continue;
    // a box beside the text: a sign list (written sign first), other boxes vary, so their direction is read from the line itself
    const box = raw.match(/\{\{infobox\|([^|}]*)/i);
    if (box) infobox = /sign/i.test(box[1]) ? "signs" : "other";
    if (!raw.startsWith(";")){ if (infobox && /\}\}\s*$/.test(raw)) infobox = 0; continue; }
    const closes = /\}\}\s*$/.test(raw);
    let line = raw.replace(/^;\s*/, "").replace(/\}\}\s*$/, "").replace(/<nowiki>'<\/nowiki>/g, "’");
    const at = splitAt(line);
    if (at < 0){ skipped++; if (closes) infobox = 0; continue; }
    let left = line.slice(0, at), right = line.slice(at + 1);
    // sign lists inside an infobox are written phrase first, English second
    // (Thai, Lao, Indonesian and Malay pages; the Vietnamese page writes its signs English first). In other boxes a line that
    // starts with the word in italics ("''bukan'' : no") or shows a shortening ("sudah → dah : already") is the word first.
    if (infobox === "signs" && lang !== "vi" || infobox === "other" && (/^\s*''[^']/.test(left) || /→|&rarr;/.test(left))) [left, right] = [right, left];
    if (closes) infobox = 0;
    if (/(^|[^'])\s:\s/.test(right) && !/_{3,}/.test(right)){ skipped++; continue; }    // two definitions on one line: can't tell which is which
    let E = englishSide(left), N = nativeSide(right, lang);
    // a line written phrase first in a box we couldn't tell ("Posisi saya di ___ : I am at / in ___"): the English side is the one
    // with more everyday English words
    if (infobox === "other" && !["th", "lo"].includes(lang) && enScore(plain(right)) > enScore(plain(left))){ E = englishSide(right); N = nativeSide(left, lang); }
    const en = E.en, say = N.say;
    // grammar notes ("No" — used to negate nouns…) and phrases with a note left inside them ("Tôi cần (second person pronoun) giúp")
    // aren't phrases you can say
    const okEn = en && /[a-zA-Z0-9]/.test(en) && !OTHER_SCRIPT.test(en) && en.length <= 70 && !/["“”<>]|—/.test(en) && !/[<>]/.test(say);
    const okSay = say && SCRIPT[lang].test(say) && say.length < 120 && !/^\(?\.\.\.\)?$/.test(say) && (!["th", "lo"].includes(lang) || !/[()]/.test(say));
    // the Latin-script languages: the phrase shouldn't just be the English again, or a note about the English
    const latinSame = lang !== "th" && lang !== "lo" && say.toLowerCase().replace(/\W/g, "") === en.toLowerCase().replace(/\W/g, "") && en.length > 6;
    if (!okEn || !okSay || latinSame || N.bad){ skipped++; continue; }
    // a blank on one side only can't be filled in: keep it as an ordinary phrase without the blank
    const bE = (en.match(BLANK) || []).length, bS = (say.match(BLANK) || []).length;
    const p = [en.replace(BLANK, "___"), say.replace(BLANK, "___"), N.rom.replace(BLANK, "___")];
    const note = [E.note, N.note].filter(Boolean).join("; ");
    if (note) p.push(note);
    if (bE !== bS){ p[0] = p[0].replace(/___/g, "…"); p[1] = p[1].replace(/___/g, "…"); p[2] = p[2].replace(/___/g, "…"); }
    const fix = (FIXES[lang] || {})[p[0]];
    if (fix && p[1] === fix[0]) p[1] = fix[1];
    const t = sub && sect ? `${sect}: ${sub}` : sub || sect || "Phrases";
    let g = out.find(x => x.t === t); if (!g) out.push(g = {t, p:[]});
    if (!g.p.some(q => q[0] === p[0] && q[1] === p[1])){ g.p.push(p); kept++; }
  }
  for (const g of out) g.p = joinParts(g.p);
  return {sections:out, kept, skipped};
}
// The pages list a phrase in parts: "How do I get to ___?" then "...the train station?", "...the airport?". Each part becomes
// the whole phrase, put together the way the page means it ("How do I get to the train station?" : "จะไป สถานีรถไฟ อย่างไร?").
// A part whose lead has no gap in the phrase itself is kept as it is.
const GAP = /___|\.\.\.|…/;
const isPart = p => /^(\.\.\.|…)/.test(p[0]);
// "...phòng vệ sinh? /...phòng cầu tiêu" -> "phòng vệ sinh / phòng cầu tiêu"
const core = t => t.replace(/^(\.\.\.|…)\s*/, "").replace(/[?.!]?\s*\/\s*(\.\.\.|…)?\s*/g, " / ").replace(/[?.!]+$/, "").trim();
const LATIN = "A-Za-z0-9\\u00C0-\\u024F\\u1E00-\\u1EFF";
const latinEdge = (a, b) => new RegExp(`[${LATIN}]$`).test(a) && new RegExp(`^[${LATIN}]`).test(b);
function fill(lead, part){
  if (!lead || !GAP.test(lead)) return null;
  const m = lead.match(GAP), atEnd = !lead.slice(m.index + m[0].length).replace(/[\s?.!]/g, "");
  const punct = (part.match(/[?.!]+$/) || [""])[0];
  let before = lead.slice(0, m.index), mid = core(part), after = lead.slice(m.index + m[0].length);
  // words written in Latin letters need a space between them; Thai and Lao are written without spaces
  if (latinEdge(before, mid)) before += " ";
  if (latinEdge(mid, after)) mid += " ";
  const out = before + mid + after;
  return (atEnd && punct && !/[?.!]$/.test(out) ? out + punct : out).replace(/\s{2,}/g, " ");
}
function joinParts(list){
  let lead = null;
  return list.map(p => {
    if (!isPart(p)){ lead = GAP.test(p[0]) && GAP.test(p[1]) ? p : null; return p; }
    if (!lead) return p;
    const en = fill(lead[0], p[0]), say = fill(lead[1], p[1]);
    if (!en || !say) return p;
    const rom = lead[2] && GAP.test(lead[2]) && p[2] ? fill(lead[2], p[2]) : "";
    const q = [en, say, rom || ""]; if (p[3]) q.push(p[3]);
    return q;
  });
}

async function main(){
  fs.mkdirSync(OUT, {recursive:true});
  const only = process.argv.slice(2).filter(a => PAGES[a]);
  for (const [lang, page] of Object.entries(PAGES)){
    if (only.length && !only.includes(lang)) continue;
    await sleep(1500);
    const api = `https://en.wikivoyage.org/w/api.php?action=query&prop=revisions&rvprop=ids|timestamp|content&rvslots=main&format=json&formatversion=2&titles=${encodeURIComponent(page)}`;
    const j = JSON.parse(await get(api));
    const rev = j.query.pages[0].revisions[0];
    const {sections, kept, skipped} = parse(rev.slots.main.content, lang);
    const doc = {lang, src:`https://en.wikivoyage.org/wiki/${page.replace(/ /g, "_")}`, rev:rev.revid, edited:rev.timestamp.slice(0, 10),
      licence:"CC BY-SA 4.0, Wikivoyage contributors", fetched:new Date().toISOString().slice(0, 10), s:sections};
    fs.writeFileSync(path.join(OUT, lang + ".json"), JSON.stringify(doc));
    console.log(`${lang}: ${kept} phrases in ${sections.length} sections (${skipped} lines left out), revision ${rev.revid} of ${doc.edited}`);
  }
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = {parse, plain, splitAt, nativeSide, englishSide};
