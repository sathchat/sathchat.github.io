/* Letterboxd Recs: title matcher. Matches Letterboxd export rows (title + year) to Wikidata items,
   then reads director, original language, genre and country. Runs in the browser (and in Node 18+ for tests).
   Wikidata is CC0. Steps, in order of cost:
     1. Exact label lookup (English or multilingual label), many titles per query.
     2. For misses, and for matches to near-empty items: the same exact lookup on names, aliases and original titles
        in every language a film's title is likely to be recorded in.
     3. For misses: spelling variants (long vowels, romanization, punctuation, subtitles) sent to Wikidata's
        label/alias search, then full-text fuzzy search.
     4. Every candidate is scored: fuzzy title similarity on a romanization-folded key, release year, and
        whether the item is a film, TV work or carries a Letterboxd ID. Items with no
        release date use the year in their description ("2022 film by Vimal Krishna"). Below the bar = left unmatched. */
(function (root) {
  'use strict';
  const SPARQL = 'https://query.wikidata.org/sparql';
  const FILM = 'Q11424', TV = ['Q5398426', 'Q1261214', 'Q526877'];   // TV series, TV special, web series (not single episodes)
  const EPISODE = 'Q21191270';
  // Languages checked for a film's name. English variants; Welsh, where many items carry the English title; the
  // languages of the biggest film industries, in their own script or romanized; and the big Wikipedias.
  const LANGS = ['en', 'mul', 'en-gb', 'en-ca', 'en-us', 'simple', 'cy', 'hi', 'te', 'ta', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu', 'ur', 'ne', 'si',
    'ja', 'ja-latn', 'ko', 'zh', 'zh-hans', 'zh-hant', 'zh-latn', 'yue', 'th', 'vi', 'id', 'ms', 'tl', 'fa', 'ar', 'he', 'tr', 'ru', 'uk',
    'fr', 'de', 'es', 'it', 'pt', 'pt-br', 'ca', 'gl', 'nl', 'sv', 'da', 'nb', 'fi', 'is', 'pl', 'cs', 'hu', 'ro', 'el', 'sr', 'hr'];
  const LATIN = ['en', 'mul', 'en-gb', 'cy', 'de', 'fr', 'id'];   // enough for alternative spellings
  const isNode = typeof window === 'undefined';
  const HEADERS = isNode ? { 'User-Agent': 'film-taste-research/0.1 (personal project)' } : {};

  /* ---------- Text folding ---------- */
  const fold = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/²/g, ' 2').replace(/³/g, ' 3')
    .replace(/[×]/g, 'x').replace(/&/g, ' and ').toLowerCase();
  const norm = s => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Romanization key: collapses the many ways a Telugu, Hindi, Tamil or Japanese title gets spelled in English.
  function key(s) {
    let t = norm(s).replace(/^(the|a|an) /, '')
      .replace(/(\p{L})([0-9])(?=\p{L})/gu, (m, a, d) => a + ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 'v' }[d] || d));
    t = t.replace(/\b(ii)\b/g, '2').replace(/\b(iii)\b/g, '3').replace(/\bsquare\b/g, '2').replace(/\bpart\b/g, '');
    t = t.replace(/aa|ah\b/g, 'a').replace(/ee|ii/g, 'i').replace(/oo|ou|uu/g, 'u').replace(/ae|ai/g, 'e')
      .replace(/([kgcjtdpb])h/g, '$1').replace(/sh/g, 's').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k')
      .replace(/y\b/g, 'i').replace(/(\p{L})\1+/gu, '$1');
    return t.replace(/\s+/g, ' ').trim();
  }
  const squash = s => key(s).replace(/ /g, '');

  function lev(a, b) {
    if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  // Similarity 0..1: best of whole-key edit similarity and token overlap (handles extra subtitles).
  function sim(a, b) {
    const x = squash(a), y = squash(b); if (!x || !y) return 0;
    const nums = t => (key(t).match(/\d+/g) || []).join(',');
    if (nums(a) !== nums(b)) return 0.5;                          // "Toy Story" is not "Toy Story 4"
    const ed = 1 - lev(x, y) / Math.max(x.length, y.length);
    const ta = new Set(key(a).split(' ')), tb = new Set(key(b).split(' '));
    const inter = [...ta].filter(t => tb.has(t)).length;
    const contain = inter / Math.min(ta.size, tb.size);          // one title inside the other
    const jac = inter / new Set([...ta, ...tb]).size;
    // Letterboxd often drops a subtitle ("Glass Onion" vs "Glass Onion: A Knives Out Mystery"). A head match counts,
    // unless what follows is a number (that's a sequel, not a subtitle).
    const ka = key(a), kb = key(b), [sh, lo] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
    const head = lo.startsWith(sh + ' ') && sh.split(' ').length >= 2 && !/^\d/.test(lo.slice(sh.length + 1)) ? 0.9 : 0;
    return Math.max(ed, 0.5 * contain + 0.5 * jac, head);
  }

  // Spelling variants to send to Wikidata search.
  function variants(title) {
    const out = new Set([title]);
    const paren = title.match(/^(.*?)\s*\((.+)\)\s*$/);
    if (paren) { out.add(paren[1]); out.add(paren[2]); }
    const main = title.split(/\s*[:–—]\s+|\s+-\s+/)[0]; if (main.length > 2) out.add(main);
    for (const t of [...out]) {
      out.add(t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''));
      out.add(t.replace(/ā/g, 'aa').replace(/ī/g, 'ee').replace(/ū/g, 'oo').replace(/[ēē]/g, 'e').replace(/ō/g, 'o'));
      out.add(t.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim());
      out.add(t.replace(/7/g, 'v').replace(/·/g, '-'));
    }
    // Long vowels and aspirates are often dropped when a title is romanized ("Aarya" / "Arya", "Khushi" / "Kushi").
    const plain = title.replace(/aa/gi, m => m[0]).replace(/([kgtdpb])h/gi, '$1'); if (plain !== title) out.add(plain).add(title.replace(/aa/gi, m => m[0]));
    const uniq = new Map(); for (const v of out) if (v && v.length > 1 && !uniq.has(v.toLowerCase())) uniq.set(v.toLowerCase(), v);
    return [...uniq.values()].slice(0, 8);
  }

  /* ---------- Network ---------- */
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function getJSON(url, opts = {}) {
    for (let a = 0; a < 4; a++) {
      try {
        const r = await fetch(url, { ...opts, headers: { ...HEADERS, ...(opts.headers || {}) } });
        if (r.status === 429 || r.status >= 500) { stats.retries++; stats[new URL(url).host + ' ' + r.status] = (stats[new URL(url).host + ' ' + r.status] || 0) + 1; await sleep(2000 * (a + 1)); continue; }
        return await r.json();
      } catch (e) { await sleep(1500 * (a + 1)); }
    }
    return null;
  }
  // Wikidata's query service allows 5 parallel queries per visitor; going over earns 429s and slow retries.
  function limiter(n) {
    let active = 0; const queue = [];
    const next = () => { if (active < n && queue.length) { active++; queue.shift()(); } };
    return async fn => { await new Promise(r => { queue.push(r); next(); }); try { return await fn(); } finally { active--; next(); } };
  }
  const sparqlSlot = limiter(4);
  const stats = { retries: 0 };
  async function sparql(q) { return sparqlSlot(() => sparqlRaw(q)); }
  async function sparqlRaw(q) {
    const body = new URLSearchParams({ query: q, format: 'json' });
    const j = await getJSON(SPARQL, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' } });
    return j ? j.results.bindings : [];
  }
  const qid = u => u.slice(u.lastIndexOf('/') + 1);
  const lit = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  // Batched search through the query service's MediaWiki API bridge: ~25 searches per request instead of 25 requests.
  async function searchBatch(texts) {
    const out = new Map(texts.map(t => [t, []]));
    const starts = []; for (let i = 0; i < texts.length; i += 25) starts.push(i);
    await pool(starts, 4, async i => {
      const vals = texts.slice(i, i + 25).map(lit).join(' ');
      const svc = `wikibase:api "EntitySearch"; wikibase:endpoint "www.wikidata.org"; mwapi:search ?s; mwapi:language "en"; mwapi:limit "10". ?item wikibase:apiOutputItem mwapi:item.`;
      const rows = await sparql(`SELECT ?s ?item WHERE { VALUES ?s { ${vals} } SERVICE wikibase:mwapi { bd:serviceParam ${svc} } }`);
      for (const r of rows) if (r.item && out.has(r.s.value)) out.get(r.s.value).push(qid(r.item.value));
    });
    return out;
  }
  async function searchText(q) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=10&srsearch=${encodeURIComponent(q)}`);
    return j && j.query ? j.query.search.map(x => x.title).filter(t => /^Q\d+$/.test(t)) : [];
  }
  const fuzzyQuery = (title, year) => {
    const words = norm(title).split(' ').filter(w => w.length > 1).slice(0, 6);   // plain words: the ~ fuzzy operator is far too slow server-side
    return words.length ? words.join(' ') + ' ' + year : '';
  };

  async function pool(items, n, fn) {
    let i = 0; const run = async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } };
    await Promise.all(Array.from({ length: n }, run));
  }

  /* ---------- Candidate details and scoring ---------- */
  // Many items for recent Indian films have no release date, only a description like "2022 Indian film".
  const descYears = d => (d.match(/\b(?:18[89]|19\d|20\d)\d\b/g) || []).map(Number);
  async function details(ids, cache) {
    const need = ids.filter(id => !cache.has(id));
    const starts = []; for (let i = 0; i < need.length; i += 50) starts.push(i);
    await pool(starts, 3, async i => {
      const part = need.slice(i, i + 50), vals = part.map(q => 'wd:' + q).join(' ');
      for (const id of part) cache.set(id, { years: new Set(), labels: new Set(), other: new Set(), film: false, tv: false, ep: false, lb: false, sl: 0, desc: '' });
      // Three small queries instead of one: joined together, labels × dates × descriptions multiply and time out.
      const [labs, dates, cls] = await Promise.all([
        sparql(`SELECT ?f ?lab WHERE { VALUES ?f { ${vals} } ?f rdfs:label|skos:altLabel|wdt:P1476 ?lab FILTER(LANG(?lab) IN (${LANGS.map(l => `"${l}"`).join(',')})) }`),
        sparql(`SELECT ?f ?d ?sl ?desc WHERE { VALUES ?f { ${vals} } OPTIONAL { ?f wdt:P577|wdt:P580 ?d } OPTIONAL { ?f wikibase:sitelinks ?sl }
          OPTIONAL { ?f schema:description ?desc FILTER(LANG(?desc)="en") } }`),
        sparql(`SELECT ?f ?film ?tv ?ep ?lb WHERE { VALUES ?f { ${vals} }
          BIND(EXISTS { ?f wdt:P31/wdt:P279* wd:${FILM} } AS ?film)
          BIND(EXISTS { VALUES ?c { ${TV.map(t => 'wd:' + t).join(' ')} } ?f wdt:P31/wdt:P279* ?c } AS ?tv)
          BIND(EXISTS { ?f wdt:P31/wdt:P279* wd:${EPISODE} } AS ?ep) BIND(EXISTS { ?f wdt:P6127 [] } AS ?lb) }`)]);
      for (const b of labs) { const c = cache.get(qid(b.f.value)); (['en', 'mul'].includes(b.lab['xml:lang']) ? c.labels : c.other).add(b.lab.value); }
      for (const b of dates) {
        const c = cache.get(qid(b.f.value));
        if (b.d) c.years.add(+b.d.value.slice(0, 4)); if (b.sl) c.sl = +b.sl.value;
        if (b.desc) c.desc = b.desc.value;
      }
      for (const id of part) { const c = cache.get(id); if (!c.years.size) descYears(c.desc).forEach(y => c.years.add(y)); }
      for (const b of cls) {
        const c = cache.get(qid(b.f.value));
        c.film = b.film.value === 'true'; c.tv = b.tv.value === 'true'; c.ep = b.ep.value === 'true'; c.lb = b.lb.value === 'true';
      }
    });
  }
  function score(title, year, c) {
    if (c.ep || !(c.film || c.tv || c.lb)) return 0;
    if (/soundtrack|album|novel|song|disambiguation|character/i.test(c.desc)) return 0;
    let dy = 99; for (const y of c.years) dy = Math.min(dy, Math.abs(y - year));
    const yTol = c.tv && !c.film ? 4 : 1;
    if (dy > yTol) return 0;
    let s = 0; for (const l of c.labels) s = Math.max(s, sim(title, l));
    // Names in other languages have to match outright: comparing every spelling loosely against 50 languages would let
    // the wrong film through.
    const k = squash(title); if (s < 0.97 && k) for (const l of c.other) if (squash(l) === k) { s = 0.97; break; }
    if (s < 0.82) return 0;                     // bonuses below can't rescue a weak title match ("Trip" is not "Bad Trip")
    // Same title, same year (two films called "Trap" in 2024): favor the one with a Letterboxd ID and more
    // Wikipedia articles, since that is far more likely to be the one a Letterboxd member logged.
    return s + (dy === 0 ? 0.08 : 0) + (c.film ? 0.04 : 0) + (c.lb ? 0.06 : 0) + 0.05 * Math.min(1, Math.log10(1 + c.sl) / 2);
  }
  const BAR = 0.86;

  /* ---------- Main ---------- */
  // films: [{name, year}] -> Map("name|year" -> {qid, how, score} | null)
  // opts.deep adds a full-text search for whatever is still unmatched: slower and throttled in browsers, so the
  // page offers it as a "search harder" button instead of running it by default.
  async function matchFilms(films, onProgress = () => {}, opts = {}) {
    const res = new Map(), cache = new Map();
    const todo = films.filter(f => f.year).map(f => ({ ...f, k: `${f.name}|${f.year}` }));
    const uniq = [...new Map(todo.map(f => [f.k, f])).values()];
    let done = 0, total = uniq.length; const tick = stage => onProgress({ stage, done, total });
    // 1. exact labels
    const cand = new Map(uniq.map(f => [f.k, new Set()]));
    const batches = []; for (let i = 0; i < uniq.length; i += 30) batches.push(i);
    await pool(batches, 3, async i => {
      const b = uniq.slice(i, i + 30);
      const vals = b.flatMap(f => ['en', 'mul'].map(l => `(${lit(f.name)}@${l} ${lit(f.name)} ${f.year})`)).join(' ');
      const rows = await sparql(`SELECT ?t ?y ?f WHERE { VALUES (?lab ?t ?y) { ${vals} } ?f rdfs:label ?lab . ?f wdt:P577|wdt:P580 ?d . FILTER(ABS(YEAR(?d) - ?y) <= 1) }`);
      for (const r of rows) { const s = cand.get(`${r.t.value}|${r.y.value}`); if (s) s.add(qid(r.f.value)); }
      done += b.length; tick('Looking up exact titles');
    });
    const yearCache = new Map();
    const pick = async (list, how) => {
      // Cheap first pass: drop candidates with no release/start year near the film's (people, places, songs...),
      // so the slower class lookups only run on plausible items.
      const ids = [...new Set(list.flatMap(f => [...cand.get(f.k)]))].filter(id => !cache.has(id) && !yearCache.has(id));
      const st = []; for (let i = 0; i < ids.length; i += 200) st.push(i);
      await pool(st, 4, async i => {
        const part = ids.slice(i, i + 200); part.forEach(id => yearCache.set(id, []));
        const rows = await sparql(`SELECT ?f ?d ?desc WHERE { VALUES ?f { ${part.map(q => 'wd:' + q).join(' ')} }
          { ?f wdt:P577|wdt:P580 ?d } UNION { ?f schema:description ?desc FILTER(LANG(?desc)="en") } }`);
        for (const r of rows) if (r.d) yearCache.get(qid(r.f.value)).push(+r.d.value.slice(0, 4));
        for (const r of rows) if (r.desc && !yearCache.get(qid(r.f.value)).length) yearCache.get(qid(r.f.value)).push(...descYears(r.desc.value));
      });
      for (const f of list) for (const id of [...cand.get(f.k)]) {
        const ys = cache.has(id) ? [...cache.get(id).years] : yearCache.get(id) || [];
        if (!ys.some(y => Math.abs(y - f.year) <= 4)) cand.get(f.k).delete(id);
      }
      await details([...new Set(list.flatMap(f => [...cand.get(f.k)]))], cache);
      for (const f of list) {
        let best = null;
        for (const id of cand.get(f.k)) { const s = score(f.name, f.year, cache.get(id)); if (s >= BAR && (!best || s > best.score)) best = { qid: id, score: +s.toFixed(3), how }; }
        if (best) res.set(f.k, best);
      }
    };
    await pick(uniq, 'exact');
    // 2. exact names in any language. Also re-checks matches to items with no Wikipedia article and no Letterboxd ID:
    // those are often near-empty duplicates of a fuller item that lacks a date, and the fuller one scores higher.
    const thin = f => { const r = res.get(f.k), c = r && cache.get(r.qid); return !r || (!c.lb && !c.sl); };
    const again = uniq.filter(thin), groups = []; for (let i = 0; i < again.length; i += 10) groups.push(i);
    done = 0; total = again.length; if (total) tick('Looking up names in other languages');
    await pool(groups, 4, async i => {
      const b = again.slice(i, i + 10);
      const vals = b.flatMap(f => [...LANGS.map(l => [f.name, l]), ...variants(f.name).slice(1).flatMap(v => LATIN.map(l => [v, l]))]
        .map(([v, l]) => `(${lit(v)}@${l} ${lit(f.k)})`)).join(' ');
      const rows = await sparql(`SELECT DISTINCT ?t ?f WHERE { VALUES (?lab ?t) { ${vals} } ?f rdfs:label|skos:altLabel|wdt:P1476 ?lab }`);
      for (const r of rows) if (cand.has(r.t.value)) cand.get(r.t.value).add(qid(r.f.value));
      done += b.length; tick('Looking up names in other languages');
    });
    // 3. spelling variants via label/alias search
    let miss = uniq.filter(f => !res.has(f.k)); done = 0;
    const vmap = new Map(miss.map(f => [f.k, variants(f.name)]));
    done = 0; total = miss.length; tick('Trying other spellings');
    const found = await searchBatch([...new Set([...vmap.values()].flat())]);
    for (const f of miss) for (const v of vmap.get(f.k)) found.get(v).forEach(id => cand.get(f.k).add(id));
    done = miss.length; tick('Trying other spellings');
    // Everything found so far competes, so another film's nickname can't win before the right film is looked up.
    await pick(again, 'search');
    // 4. full-text fuzzy search
    miss = uniq.filter(f => !res.has(f.k)); done = 0;
    // Full-text search goes straight to Wikidata's search API (fast), one at a time so it isn't throttled.
    done = 0; total = miss.length; if (opts.deep) tick('Full-text search');
    if (opts.deep) await pool(miss, 1, async f => {
      const q = fuzzyQuery(f.name, f.year);
      if (q) (await searchText(q)).forEach(id => cand.get(f.k).add(id));
      done++; tick('Full-text search');
    });
    await pick(miss, 'fuzzy');
    for (const f of uniq) if (!res.has(f.k)) res.set(f.k, null);
    return res;
  }

  // Director, original language, genre, country for matched items.
  async function facets(ids, onProgress = () => {}) {
    const out = new Map(); const list = [...new Set(ids)];
    const starts = []; for (let i = 0; i < list.length; i += 80) starts.push(i);
    let done = 0;
    await pool(starts, 3, async i => {
      const part = list.slice(i, i + 80), vals = part.map(q => 'wd:' + q).join(' ');
      const rows = await sparql(`SELECT ?f ?p ?vL WHERE { VALUES ?f { ${vals} }
        { ?f wdt:P57 ?v BIND("dir" AS ?p) } UNION { ?f wdt:P364 ?v BIND("lang" AS ?p) }
        UNION { ?f wdt:P136 ?v BIND("gen" AS ?p) } UNION { ?f wdt:P495 ?v BIND("cty" AS ?p) }
        UNION { ?f wdt:P921 ?v BIND("top" AS ?p) }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". ?v rdfs:label ?vL } }`);   // label service: a plain label join times out
      for (const q of part) out.set(q, { dir: [], lang: [], gen: [], cty: [], top: [] });
      for (const r of rows) { const e = out.get(qid(r.f.value)), v = r.vL.value; if (/^Q\d+$/.test(v)) continue; if (!e[r.p.value].includes(v)) e[r.p.value].push(v); }
      done += part.length; onProgress({ stage: 'Reading directors, languages and genres', done, total: list.length });
    });
    return out;
  }

  const api = { stats, fold, norm, key, sim, variants, matchFilms, facets, BAR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LBMatch = api;
})(this);
