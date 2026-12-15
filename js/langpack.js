/* ---------- offline translation packs (Translator) ----------
   Mozilla's Firefox Translations models for English <-> Thai, Vietnamese, Indonesian and Malay (lang/, listed in lang/index.json by
   node tools/langpacks.js), run on the phone by the Bergamot engine (vendor/bergamot/). Nothing is downloaded until Download is pressed;
   then the files are kept in their own cache (LP_CACHE, never trimmed) and translation works with no signal. The page reads the
   files from that cache itself and hands them to a worker made here, so it doesn't depend on the service worker reaching workers.
   There are no Khmer or Lao models (Mozilla hasn't made any). */
const LP_CACHE = "sea-trip-lang-v1";
let lpIndex = null;                          // lang/index.json: the engine's and each pair's files, sizes and checksums
const lpHave = {};                           // lang -> true (every file saved) / false, once checked
const lpStale = {};                          // lang -> true when a newer pack is out (the old one still works)
const lpBusy = {};                           // lang -> {done, total, ctl} while downloading
let lpBroken = "";                           // why this phone couldn't run the engine, if it couldn't
const LP_NONE = {km:"Khmer", lo:"Lao"};      // trip languages Mozilla has no model for
async function lpLoadIndex(){
  if (!lpIndex) lpIndex = await getJSON("lang/index.json", {timeout:15000});
  return lpIndex;
}
const lpSetIndex = ix => { lpIndex = ix; };            // the tests hand it the list
const lpKey = p => new URL(p, location.href).href;
const lpFiles = lang => lpIndex && lpIndex.langs[lang] ? [...lpIndex.engine, ...lpIndex.langs[lang].pairs.flatMap(pr => Object.values(lpIndex.pairs[pr].files))] : [];
const lpSize = lang => lpFiles(lang).reduce((a, f) => a + f.b, 0);
const lpMB = b => Math.max(1, Math.round(b / 1048576)) + " MB";
const lpFor = lang => lpIndex && lpIndex.langs[lang] ? lang : null;
// the pack a translation from -> to would use (the language that isn't English), if Mozilla makes one
const lpLangOf = (from, to) => { const l = from === "en" ? to : to === "en" ? from : null; return l && lpIndex && lpIndex.langs[l] ? l : null; };
async function lpCheck(lang){
  if (!("caches" in window)) return (lpHave[lang] = false);
  try {
    await lpLoadIndex();
    if (!lpIndex.langs[lang]) return false;
    const cache = await caches.open(LP_CACHE);
    const got = await Promise.all(lpFiles(lang).map(f => cache.match(lpKey(f.p))));
    lpHave[lang] = got.every(Boolean);
    lpStale[lang] = lpHave[lang] && got.some((r, i) => r.headers.get("x-sha") !== lpFiles(lang)[i].h);
  } catch(e){ lpHave[lang] = false; }
  return lpHave[lang];
}
const lpUsable = async lang => !!lang && !lpBroken && (lpHave[lang] === true || (lpHave[lang] === undefined && await lpCheck(lang)));
const lpHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
// download a language (both directions, plus the engine the first time); files already saved are skipped, so a stopped download carries on
async function lpDownload(lang, onStep){
  if (lpBusy[lang]) throw new Error("Already downloading");
  const st = lpBusy[lang] = {done:0, total:0, ctl:new AbortController()}, ctl = st.ctl;
  let done = 0;
  try {
    await lpLoadIndex();
    if (!lpIndex.langs[lang]) throw new Error("No offline pack for this language");
    if (!("caches" in window) || !(crypto && crypto.subtle)) throw new Error("This browser can't save things for offline use");
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch(e){}
    const files = lpFiles(lang), total = st.total = lpSize(lang), cache = await caches.open(LP_CACHE);
    const step = n => { st.done = n; if (onStep) onStep(n, total); };
    for (const f of files){
      const hit = await cache.match(lpKey(f.p));
      if (hit && hit.headers.get("x-sha") === f.h){ done += f.b; step(done); continue; }
      const res = await fetch(`${f.p}?v=${f.h.slice(0, 10)}`, {signal:ctl.signal, cache:"no-store"});
      if (!res.ok || !res.body) throw new Error("The download didn't work (" + res.status + "). Try again with better signal");
      const reader = res.body.getReader(), parts = [];
      let got = 0;
      for (;;){ const r = await reader.read(); if (r.done) break; parts.push(r.value); got += r.value.length; step(done + Math.min(got, f.b)); }
      const blob = new Blob(parts);
      if (lpHex(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())) !== f.h) throw new Error("A file arrived damaged. Try again");
      await cache.put(lpKey(f.p), new Response(blob, {headers:{"Content-Type":/\.js$/.test(f.p) ? "text/javascript" : "application/octet-stream", "x-sha":f.h}}));
      done += f.b; step(done);
    }
    lpHave[lang] = true; lpStale[lang] = false;
  } finally { delete lpBusy[lang]; }
}
async function lpRemove(lang){
  await lpLoadIndex();
  lpReset("removed");
  const cache = await caches.open(LP_CACHE);
  for (const pr of lpIndex.langs[lang].pairs) for (const f of Object.values(lpIndex.pairs[pr].files)) await cache.delete(lpKey(f.p));
  lpHave[lang] = false; lpStale[lang] = false;
  // the engine goes too once no language needs it
  const others = await Promise.all(Object.keys(lpIndex.langs).filter(l => l !== lang).map(lpCheck));
  if (!others.some(Boolean)) for (const f of lpIndex.engine) await cache.delete(lpKey(f.p));
}

/* the engine runs in a worker so typing never stutters; it follows @browsermt/bergamot-translator's translator-worker.js (MPL-2.0) */
function lpWorkerMain(){
  const GEMM = {int8_prepare_a:"int8PrepareAFallback", int8_prepare_b:"int8PrepareBFallback", int8_prepare_b_from_transposed:"int8PrepareBFromTransposedFallback",
    int8_prepare_b_from_quantized_transposed:"int8PrepareBFromQuantizedTransposedFallback", int8_prepare_bias:"int8PrepareBiasFallback",
    int8_multiply_and_add_bias:"int8MultiplyAndAddBiasFallback", int8_select_columns_of_b:"int8SelectColumnsOfBFallback"};
  const CONFIG = ["beam-size: 1", "normalize: 1.0", "word-penalty: 0", "cpu-threads: 0", "gemm-precision: int8shiftAlphaAll", "skip-cost: true", "alignment: soft",
    "quiet: true", "quiet-translation: true", "max-length-break: 128", "mini-batch-words: 1024", "workspace: 128", "max-length-factor: 2.0"].join("\n") + "\n";
  let M = null, service = null;
  const models = new Map();
  const mem = (buf, align) => { const b = new Int8Array(buf), m = new M.AlignedMemory(b.byteLength, align); m.getByteArrayView().set(b); return m; };
  const ops = {
    init: ({glue, wasm}) => new Promise((resolve, reject) => {
      self.Module = {
        instantiateWasm(info, accept){
          const gemm = {};
          Object.entries(GEMM).forEach(([k, n]) => { gemm[k] = (...a) => self.Module.asm[n](...a); });
          WebAssembly.instantiate(wasm, Object.assign({}, info, {wasm_gemm:gemm})).then(r => accept(r.instance)).catch(reject);
          return {};
        },
        onRuntimeInitialized(){ M = self.Module; service = new M.BlockingService({cacheSize:0}); resolve(true); },
        onAbort: why => reject(new Error("The engine stopped: " + why)), print(){}, printErr(){}
      };
      const url = URL.createObjectURL(new Blob([glue], {type:"text/javascript"}));
      try { importScripts(url); } catch(e){ reject(e); }
    }),
    load: ({pair, model, lex, vocab}) => {
      const vocabs = new M.AlignedMemoryList(); vocabs.push_back(mem(vocab, 64));
      models.set(pair, new M.TranslationModel(CONFIG, mem(model, 256), mem(lex, 64), vocabs, null));
      return true;
    },
    free: ({pair}) => { const m = models.get(pair); if (m){ models.delete(pair); m.delete(); } return true; },
    tr: ({pair, texts}) => {
      const model = models.get(pair); if (!model) throw new Error("Pack not loaded");
      const input = new M.VectorString(), opts = new M.VectorResponseOptions();
      texts.forEach(t => { input.push_back(t); opts.push_back({alignment:false, html:false, qualityScores:false}); });
      const res = service.translate(model, input, opts), out = texts.map((_, i) => res.get(i).getTranslatedText());
      input.delete(); opts.delete(); res.delete();
      return out;
    }
  };
  self.onmessage = async ({data}) => {
    try { self.postMessage({id:data.id, out:await ops[data.op](data)}); }
    catch(e){ self.postMessage({id:data.id, err:String((e && e.message) || e)}); }
  };
}
let lpW = null, lpWReady = null, lpSeq = 0, lpIdle = null, lpGen = 0;
const lpWait = new Map(), lpLoaded = new Map();      // message id -> {res, rej}; pair -> Promise (loaded)
// an engine stopped on purpose (left the page, switched language, idle): never a reason to call the phone unable to run it
const lpStopped = why => Object.assign(new Error(why || "stopped"), {reset:true});
function lpCall(msg, transfer){
  const w = lpW;
  return new Promise((res, rej) => { if (!w) return rej(lpStopped()); const id = ++lpSeq; lpWait.set(id, {res, rej}); w.postMessage(Object.assign({id}, msg), transfer || []); });
}
function lpReset(why){
  lpGen++;                                            // anything still starting from before this sees it and stops
  if (lpW) lpW.terminate();
  lpW = null; lpWReady = null; lpLoaded.clear(); clearTimeout(lpIdle);
  lpWait.forEach(p => p.rej(lpStopped(why))); lpWait.clear();
}
async function lpRead(cache, p, gz){
  const r = await cache.match(lpKey(p));
  if (!r) throw new Error("Part of the pack is missing. Download it again");
  if (/\.js$/.test(p)) return r.text();
  return gz ? new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : r.arrayBuffer();
}
function lpStart(){
  if (lpWReady) return lpWReady;
  const gen = lpGen, live = () => { if (gen !== lpGen) throw lpStopped("restarted"); };
  const ready = lpWReady = (async () => {
    if (typeof WebAssembly !== "object" || typeof DecompressionStream !== "function" || typeof Worker !== "function") throw Object.assign(new Error("This phone's browser is too old for offline translation"), {broken:true});
    await lpLoadIndex(); live();
    const cache = await caches.open(LP_CACHE);
    const [glue, wasm] = await Promise.all(lpIndex.engine.map(f => lpRead(cache, f.p)));
    live();
    const url = URL.createObjectURL(new Blob([`(${lpWorkerMain.toString()})();`], {type:"text/javascript"}));
    const w = lpW = new Worker(url);
    w.onmessage = ({data}) => { const p = lpWait.get(data.id); if (!p) return; lpWait.delete(data.id); data.err ? p.rej(new Error(data.err)) : p.res(data.out); };
    w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (lpW === w) lpReset((e && e.message) || "The offline translator stopped"); };
    try { await lpCall({op:"init", glue, wasm}, [wasm]); }
    catch(e){ if (!e.reset) e.broken = true; throw e; }
    finally { URL.revokeObjectURL(url); }
  })();
  ready.catch(e => { if (e && e.broken) lpBroken = e.message; if (gen === lpGen) lpReset("failed"); });
  return ready;
}
// One direction in memory at a time: a loaded pack takes about 50 MB, and its first translation another 150-200 MB that the
// engine never hands back (measured in Chromium, 15 Dec 2026), so switching direction or language starts a fresh engine
function lpModel(pair){
  if (!lpLoaded.has(pair)){
    if (lpLoaded.size) lpReset("switch");
    const gen = lpGen;
    const p = (async () => {
      await lpStart();
      const cache = await caches.open(LP_CACHE), f = lpIndex.pairs[pair].files;
      const [model, lex, vocab] = await Promise.all([f.model, f.lex, f.vocab].map(x => lpRead(cache, x.p, true)));
      if (gen !== lpGen) throw lpStopped("restarted");
      await lpCall({op:"load", pair, model, lex, vocab}, [model, lex, vocab]);
    })();
    lpLoaded.set(pair, p);
    p.catch(() => { if (lpLoaded.get(pair) === p) lpLoaded.delete(pair); });
  }
  return lpLoaded.get(pair);
}
// leaving the Translator lets the engine's memory go straight away (the map needs it more)
function lpLeave(){ if (lpW) lpReset("left"); }
// the models' few slips, put right: Thai ำ comes out as two marks (ํ + า), and the "ไม่" that ends a question sometimes loses its
// tone mark to a stray "$" or "$2"; Latin-script answers start with a capital letter
function mtTidy(out, lang, src){
  let s = String(out || "").trim();
  if (lang === "th"){
    s = s.replace(/ํา/g, "ำ").replace(/ไม\s*(?:\$\d?\s*)+/g, "ไม่ ").replace(/\s+$/, "");
    if (!/\$/.test(src || "")) s = s.replace(/\s*\$\d?/g, "");
    s = s.replace(/\s+([?!.,])/g, "$1").replace(/\s{2,}/g, " ").trim();
  } else if (/^[a-zà-ɏḀ-ỿ]/.test(s)) s = s[0].toUpperCase() + s.slice(1);
  return s;
}
// translate on the phone; each line on its own so line breaks stay
async function lpTranslate(text, from, to){
  const pair = from + "-" + to;
  await lpModel(pair);
  clearTimeout(lpIdle); lpIdle = setTimeout(() => lpReset("idle"), 2 * 60 * 1000);      // let the memory go when it isn't being used
  const lines = String(text).split(/\n/), want = lines.map(l => l.trim()).filter(Boolean);
  const got = want.length ? await lpCall({op:"tr", pair, texts:want}) : [];
  let i = 0;
  return lines.map(l => l.trim() ? mtTidy(got[i++], to, l) : "").join("\n").trim();
}
