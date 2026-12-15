// Offline translation packs for the Translator (Dylan, 15 Dec 2026: "translate phrases much better for Thai, Cambodian,
// Vietnamese and Indonesian"). Mozilla's Firefox Translations models (the ones Firefox itself downloads to translate pages
// on the computer, MPL-2.0), for English <-> Thai, Vietnamese, Indonesian and Malay, run on the phone by the Bergamot engine
// in vendor/bergamot/. Mozilla's storage doesn't let other websites download from it, so the files are kept here in lang/.
// There are no Khmer or Lao models (Mozilla hasn't made any), so those languages keep the phrasebook and online translation.
//   node tools/langpacks.js            downloads any missing model files and writes lang/index.json (sizes and checksums)
//   node tools/langpacks.js --fresh    downloads them all again (after Mozilla releases better models)
const fs = require("fs"), path = require("path"), crypto = require("crypto"), zlib = require("zlib");
const ROOT = path.join(__dirname, ".."), OUT = path.join(ROOT, "lang");
const REGISTRY = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json";
const LANGS = {th:"Thai", vi:"Vietnamese", id:"Indonesian", ms:"Malay"};
const ENGINE = ["vendor/bergamot/bergamot-translator-worker.js", "vendor/bergamot/bergamot-translator-worker.wasm"];
const FRESH = process.argv.includes("--fresh");

const run = (args, opts = {}) => new Promise((res, rej) => require("child_process").execFile("curl", ["-sfL", "--retry", "4", "-m", "600", ...args],
  {maxBuffer:64 << 20, encoding:opts.buffer ? "buffer" : "utf8"}, (err, out) => err ? rej(new Error((err.code || "") + " " + args[args.length - 1])) : res(out)));
const sha = buf => crypto.createHash("sha256").update(buf).digest("hex");

(async () => {
  const reg = JSON.parse(await run([REGISTRY]));
  const index = {built:new Date().toISOString().slice(0, 10), src:"Mozilla Firefox Translations (" + REGISTRY.replace(/\/db\/.*/, "") + ")", licence:"MPL-2.0",
    engine:ENGINE.map(p => { const b = fs.readFileSync(path.join(ROOT, p)); return {p, b:b.length, h:sha(b)}; }), langs:{}, pairs:{}};
  for (const [lang, name] of Object.entries(LANGS)){
    index.langs[lang] = {name, pairs:[`en-${lang}`, `${lang}-en`]};
    for (const pair of index.langs[lang].pairs){
      const rec = (reg.models[pair] || []).find(m => m.releaseStatus === "Release");
      if (!rec) throw new Error("No released model for " + pair);
      const dir = path.join(OUT, pair); fs.mkdirSync(dir, {recursive:true});
      const files = {};
      for (const [kind, key] of [["model", "model"], ["lex", "lexicalShortlist"], ["vocab", "vocab"]]){
        const f = rec.files[key], file = path.join(dir, path.basename(f.path));
        if (FRESH || !fs.existsSync(file)){ console.log("download", pair, path.basename(f.path)); fs.writeFileSync(file, await run([`${reg.baseUrl}/${f.path}`], {buffer:true})); }
        const gz = fs.readFileSync(file), raw = zlib.gunzipSync(gz);
        // the model's own checksum from Mozilla's list, so a damaged download is never published
        if (f.uncompressedHash && sha(raw) !== f.uncompressedHash) throw new Error("Checksum doesn't match for " + file);
        files[kind] = {p:path.relative(ROOT, file).split(path.sep).join("/"), b:gz.length, raw:raw.length, h:sha(gz)};
      }
      const m = (rec.metrics || {})["flores200-plus"] || {};
      index.pairs[pair] = {arch:rec.architecture, files, comet:m.comet22 || null};
      console.log(pair, rec.architecture, Object.values(files).reduce((a, f) => a + f.b, 0), "bytes");
    }
  }
  // only the folders of the pairs above stay
  for (const d of fs.readdirSync(OUT)) if (fs.statSync(path.join(OUT, d)).isDirectory() && !index.pairs[d]) console.log("not used (delete it?):", d);
  fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 1) + "\n");
  console.log("wrote lang/index.json");
})().catch(e => { console.error(e.message); process.exit(1); });
