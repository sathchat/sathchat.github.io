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
    // 4. the film's address on Letterboxd, which Wikidata records (P6127). It's built from the title Letterboxd uses, plus the
    // year when another film has that title, so it finds "In the Name of God" filed on Wikidata as "Ram ke Naam".
    miss = uniq.filter(f => !res.has(f.k));
    const slug = t => fold(t).replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const by = new Map(); for (const f of miss) { const s = slug(f.name); if (s) for (const x of [s, `${s}-${f.year}`]) by.set(x, [...(by.get(x) || []), f]); }
    const slugs = [...by.keys()], sb = []; for (let i = 0; i < slugs.length; i += 200) sb.push(i);
    await pool(sb, 3, async i => {
      const rows = await sparql(`SELECT ?s ?f ?d WHERE { VALUES ?s { ${slugs.slice(i, i + 200).map(lit).join(' ')} } ?f wdt:P6127 ?s ; wdt:P577|wdt:P580 ?d }`);
      for (const r of rows) for (const f of by.get(r.s.value)) if (Math.abs(+r.d.value.slice(0, 4) - f.year) <= 1) res.set(f.k, { qid: qid(r.f.value), score: 1, how: 'letterboxd id' });
    });
    // 5. full-text fuzzy search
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

  /* ---------- One main language per film ---------- */
  // Wikidata lists every language heard in a film, in no order: "Do the Right Thing" comes back as Italian, Spanish and
  // English. Only the main one should count.
  // SPOKEN: how films from each country split by language, counted from the catalog's one-language films.
  const SPOKEN = {
    'United States': { English: .99 }, France: { French: .48, English: .2, Italian: .08 }, 'United Kingdom': { English: .96 },
    India: { Hindi: .27, Telugu: .15, Tamil: .14, Malayalam: .13, Bangla: .1, Kannada: .09 }, Italy: { Italian: .46, French: .24, English: .19 },
    Germany: { English: .34, German: .33 }, 'Soviet Union': { Russian: .74, Estonian: .06, Georgian: .06 }, Canada: { English: .86 },
    Spain: { Spanish: .43, English: .21, Catalan: .1, Italian: .07, Galician: .05 }, Japan: { Japanese: .72, English: .22 },
    Sweden: { Swedish: .65, Danish: .1, English: .08 }, "People's Republic of China": { Mandarin: .63, Chinese: .22 },
    'Hong Kong': { Cantonese: .54, Mandarin: .28, Chinese: .13 }, Denmark: { Danish: .74, English: .07 }, Norway: { Norwegian: .8 },
    Poland: { Polish: .78 }, Yugoslavia: { 'Serbo-Croatian': .34, Croatian: .21, Serbian: .19, Slovene: .14, Macedonian: .09 },
    Australia: { English: .95 }, Netherlands: { Dutch: .72, English: .11 }, Hungary: { Hungarian: .83, English: .11 }, 'South Korea': { Korean: .94 },
    Belgium: { French: .36, English: .24, Dutch: .19 }, Czechoslovakia: { Czech: .8, Slovak: .16 }, Egypt: { Arabic: .62, 'Egyptian Arabic': .37 },
    Finland: { Finnish: .77, English: .06 }, Brazil: { Portuguese: .84, 'Brazilian Portuguese': .13 }, Turkey: { Turkish: .94 },
    Iran: { Persian: .96 }, Romania: { Romanian: .95 }, Greece: { 'Modern Greek': .98 }, 'Republic of Ireland': { English: .85, Irish: .07 },
    Mexico: { Spanish: .53, English: .37 }, Switzerland: { French: .24, 'Swiss German': .22, English: .19, German: .06 }, Israel: { Hebrew: .94 },
    'British Raj': { Hindi: .31, Tamil: .28, Telugu: .17, Bangla: .08 }, Indonesia: { Indonesian: .99 },
    'Czech Republic': { Czech: .63, Slovak: .14, English: .07 }, Russia: { Russian: .89 }, Portugal: { Portuguese: .82, Spanish: .05 },
    Taiwan: { Mandarin: .8, Chinese: .06, 'Taiwanese Hokkien': .06 }, Thailand: { Thai: .93 }, Estonia: { Estonian: .96 },
    Pakistan: { Urdu: .67, Punjabi: .27 }, 'Socialist Federal Republic of Yugoslavia': { 'Serbo-Croatian': .39, Serbian: .32, Slovene: .21 },
    Malaysia: { Malay: .96 }, Philippines: { Filipino: .55, Tagalog: .41 }, Croatia: { Croatian: .94 },
    'South Africa': { Afrikaans: .37, English: .3, Zulu: .17, Xhosa: .05, 'South African English': .05 }, Albania: { Albanian: .97 },
    Austria: { German: .37, English: .12, French: .11, Bosnian: .05, 'Austrian German': .05 }, Iceland: { Icelandic: .94 },
    "People's Republic of Bulgaria": { Bulgarian: 1 }, Argentina: { Spanish: .92 }, Serbia: { Serbian: .92 },
    'Dutch East Indies': { Indonesian: .7, Malay: .27 }, Ukraine: { Ukrainian: .88 }, Vietnam: { Vietnamese: 1 },
    Luxembourg: { English: .39, Luxembourgish: .17, French: .12, Romanian: .1 }, Bulgaria: { Bulgarian: .88, English: .05 },
    Morocco: { 'Moroccan Arabic': .74, Arabic: .23 }, Slovakia: { Slovak: .58, Czech: .3, Hungarian: .06 },
    'New Zealand': { English: .87, 'Māori': .07 }, Slovenia: { Slovene: .77, Croatian: .1, Macedonian: .07 }, Nepal: { Nepali: .87, Newar: .07 },
    Nigeria: { Yoruba: .66, Igbo: .14, Hausa: .07 }, 'British Hong Kong': { Mandarin: .5, Cantonese: .25, Chinese: .18, English: .07 },
    Lithuania: { Lithuanian: .8, Polish: .08 }, Latvia: { Latvian: .67, Estonian: .12, Lithuanian: .12 },
    'Republic of China': { Mandarin: .83, Chinese: .13 }, Singapore: { Malay: .52, Chinese: .13, Mandarin: .09, 'Singaporean Hokkien': .09 },
    Bangladesh: { Bangla: .9 }, 'Bosnia and Herzegovina': { Bosnian: .84, Turkish: .05, Croatian: .05, 'Serbo-Croatian': .05 },
    'North Macedonia': { Macedonian: .79, Turkish: .11, Albanian: .05, Serbian: .05 }, Georgia: { Georgian: 1 },
    'Federal Republic of Yugoslavia': { Serbian: .89, English: .05, 'Serbo-Croatian': .05 }, 'Protectorate of Bohemia and Moravia': { Czech: 1 },
    Algeria: { Arabic: .5, 'Algerian Arabic': .31, French: .06, Italian: .06, Shawiya: .06 }, Cambodia: { Khmer: .88, French: .06, Thai: .06 },
    Azerbaijan: { Azerbaijani: .88, Turkish: .06, 'silent film': .06 }, Armenia: { Armenian: 1 }, Kazakhstan: { Kazakh: .93, Russian: .07 },
    Syria: { Arabic: 1 }, Tunisia: { Arabic: .79, 'Tunisian Arabic': .14, French: .07 }, 'Weimar Republic': { German: 1 },
    'West Germany': { German: .36, French: .18, English: .18, Russian: .18, Hebrew: .09 }, Lebanon: { Arabic: .9, 'Lebanese Arabic': .1 },
    'East Germany': { German: .6, Polish: .1, Czech: .1, Romanian: .1, Estonian: .1 }, Mongolia: { Mongolian: 1 },
    Senegal: { Wolof: .6, French: .2, Fula: .1, Serer: .1 }, Kenya: { Swahili: .8, English: .2 }, Iraq: { Arabic: .5, Kurdish: .5 },
    'Kingdom of Egypt': { Arabic: .8, 'Egyptian Arabic': .2 } };
  const SAME = { 'American English': 'English', 'British English': 'English', 'Yue Chinese': 'Cantonese', Putonghua: 'Mandarin', 'Standard Chinese': 'Mandarin', 'Standard Taiwanese Mandarin': 'Mandarin', Greek: 'Modern Greek' };
  const TITLE = { en: 'English', fr: 'French', de: 'German', it: 'Italian', es: 'Spanish', pt: 'Portuguese', ru: 'Russian', ja: 'Japanese', ko: 'Korean', hi: 'Hindi', te: 'Telugu', ta: 'Tamil', ml: 'Malayalam', kn: 'Kannada',
    bn: 'Bangla', ur: 'Urdu', mr: 'Marathi', pa: 'Punjabi', zh: 'Mandarin', yue: 'Cantonese', ar: 'Arabic', he: 'Hebrew', fa: 'Persian', tr: 'Turkish', sv: 'Swedish', da: 'Danish', nb: 'Norwegian', no: 'Norwegian', fi: 'Finnish',
    nl: 'Dutch', pl: 'Polish', cs: 'Czech', hu: 'Hungarian', ro: 'Romanian', el: 'Modern Greek', sr: 'Serbian', hr: 'Croatian', uk: 'Ukrainian', th: 'Thai', vi: 'Vietnamese', id: 'Indonesian', ca: 'Catalan', sq: 'Albanian',
    bg: 'Bulgarian', et: 'Estonian', ka: 'Georgian' };
  // One main language for a film that lists several, or [] when it isn't clear. Three things get a say: the original
  // title (if it isn't also the English title, which "Midsommar" is, so there it says nothing), the countries, and the
  // language the director nearly always works in. If any two disagree, or none can tell, the film has no main language
  // rather than a guess (Sathvik, Dec 24).
  // langs, countries: labels; titles: [{ code, text }]; label: the film's English title; usual: the director's language.
  const plain = t => (t || '').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  function mainLang(langs, { titles = [], label = '', countries = [], usual = null } = {}) {
    const all = [...new Set(langs.map(l => SAME[l] || l))];
    if (all.length < 2) return all;
    const share = (c, l) => (SPOKEN[c] || {})[l] || 0, say = new Set();
    const named = titles.map(t => ({ l: TITLE[t.code.split('-')[0]], own: plain(t.text) !== plain(label) })).filter(t => all.includes(t.l));
    if (new Set(named.map(t => t.l)).size === 1) {
      const l = named[0].l;
      if (l === 'English' ? countries.some(c => share(c, l) >= 0.5) : named.some(t => t.own)) say.add(l);
    }
    // A country speaks for a language when most of its films in any of the listed ones are in it. If one country can't tell, or two differ, none do.
    const from = countries.filter(c => all.some(l => share(c, l))).map(c => {
      const best = all.slice().sort((x, y) => share(c, y) - share(c, x))[0], sum = all.reduce((t, l) => t + share(c, l), 0);
      return share(c, best) >= 0.2 && share(c, best) >= 0.7 * sum ? best : null;
    });
    if (from.length && from.every(l => l && l === from[0])) say.add(from[0]);
    // The director's language only counts if one of the countries makes films in it. On its own it can't beat English
    // if a country makes films in English: Tinto Brass worked in Italian, but "Caligula" is in English.
    if (all.includes(usual) && countries.some(c => share(c, usual) >= 0.1) && (say.size || usual === 'English' || !all.includes('English') || !countries.some(c => share(c, 'English') >= 0.1))) say.add(usual);
    // "Nostalghia" is its title in English too, but an Italian title still counts against Russian. English is let off, since
    // English films often take a foreign word for a title.
    if (say.size === 1 && !say.has('English') && named.some(t => t.l !== 'English' && !say.has(t.l))) return [];
    return say.size === 1 ? [...say] : [];
  }
  // Items -> the language each one's director mostly works in, from their other films (at least 2 films, and 80% of them).
  async function directorLangs(ids) {
    const out = new Map(); if (!ids.length) return out;
    const starts = []; for (let i = 0; i < ids.length; i += 30) starts.push(i);
    await pool(starts, 3, async i => {
      const rows = await sparql(`SELECT ?f ?o ?vL WHERE { VALUES ?f { ${ids.slice(i, i + 30).map(q => 'wd:' + q).join(' ')} } ?f wdt:P57 ?d . ?o wdt:P57 ?d ; wdt:P364 ?v . FILTER(?o != ?f)
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". ?v rdfs:label ?vL } }`);
      const films = new Map();   // film -> its director's other films -> their languages
      for (const r of rows) { const f = qid(r.f.value), m = films.get(f) || new Map(); films.set(f, m); m.set(r.o.value, [...(m.get(r.o.value) || []), SAME[r.vL.value] || r.vL.value]); }
      for (const [f, others] of films) {
        const n = {}; for (const ls of others.values()) for (const l of new Set(ls)) n[l] = (n[l] || 0) + 1;
        const [l, k] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
        if (k >= 2 && k / others.size >= 0.8) out.set(f, l);
      }
    });
    return out;
  }

  // Director, writer, composer, original language, genre, country and topics for matched items.
  // act: cast and voice cast. cam: people Wikidata marks as a cameo or uncredited in that film.
  async function facets(ids, onProgress = () => {}) {
    const out = new Map(), named = new Map(); const list = [...new Set(ids)];
    const starts = []; for (let i = 0; i < list.length; i += 80) starts.push(i);
    let done = 0;
    await pool(starts, 3, async i => {
      const part = list.slice(i, i + 80), vals = part.map(q => 'wd:' + q).join(' ');
      const rows = await sparql(`SELECT ?f ?p ?vL ?t ?en WHERE { VALUES ?f { ${vals} }
        { ?f wdt:P57 ?v BIND("dir" AS ?p) } UNION { ?f wdt:P364 ?v BIND("lang" AS ?p) }
        UNION { ?f wdt:P136 ?v BIND("gen" AS ?p) } UNION { ?f wdt:P495 ?v BIND("cty" AS ?p) }
        UNION { ?f wdt:P921 ?v BIND("top" AS ?p) }
        UNION { ?f wdt:P58 ?v BIND("wri" AS ?p) } UNION { ?f wdt:P86 ?v BIND("mus" AS ?p) }
        UNION { ?f p:P161|p:P725 ?s. ?s ps:P161|ps:P725 ?v. OPTIONAL { ?s pq:P3831 ?r. FILTER(?r IN (wd:Q191796, wd:Q16582801)) } BIND(IF(BOUND(?r), "cam", "act") AS ?p) }
        UNION { ?f wdt:P1476 ?t } UNION { ?f rdfs:label ?en FILTER(LANG(?en) = "en") }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". ?v rdfs:label ?vL } }`);   // label service: a plain label join times out
      for (const q of part) out.set(q, { dir: [], lang: [], gen: [], cty: [], top: [], wri: [], mus: [], act: [], cam: [] });
      for (const q of part) named.set(q, { titles: [], label: '' });
      for (const r of rows) { const id = qid(r.f.value); if (r.t) { named.get(id).titles.push({ code: r.t['xml:lang'], text: r.t.value }); continue; } if (r.en) { named.get(id).label = r.en.value; continue; } const e = out.get(id), v = r.vL.value; if (/^Q\d+$/.test(v)) continue; if (!e[r.p.value].includes(v)) e[r.p.value].push(v); }
      done += part.length; onProgress({ stage: 'Reading directors, languages and genres', done, total: list.length });
    });
    // Films with several languages get one main one, or none if it isn't clear (`unsure`).
    const several = list.filter(q => new Set(out.get(q).lang.map(l => SAME[l] || l)).size > 1), usual = await directorLangs(several);
    for (const q of list) { const e = out.get(q); e.lang = mainLang(e.lang, { ...named.get(q), countries: e.cty, usual: usual.get(q) }); if (several.includes(q) && !e.lang.length) e.unsure = true; }
    return out;
  }

  const api = { stats, fold, norm, key, sim, variants, matchFilms, facets, mainLang, BAR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LBMatch = api;
})(this);
