/* Letterboxd Recs: Wikipedia as a backup for Wikidata. Runs in the browser (and in Node 18+ for the catalog and tests).
     find: films the matcher couldn't place. Wikipedia redirects a film's other names to its article ("In the Name of
       God (1992 film)" goes to "Ram Ke Naam"), and the article names its Wikidata item. Accepted only when the
       article's categories say it's a film or series from the right year.
     fill: films whose Wikidata item has no director, language, country or genre. Read from the article's categories
       ("2022 Telugu-language films"). Wikidata always wins: only empty fields are filled.
   Only facts are read, never article text. If Wikipedia doesn't answer, the page carries on without it. */
(function (root) {
  'use strict';
  const HOST = 'https://en.wikipedia.org/', isNode = typeof window === 'undefined';
  const UA = isNode ? { 'User-Agent': 'film-taste-research/0.1 (personal project)' } : {};
  const M = isNode ? require('./match.js') : root.LBMatch;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const opt = { gap: isNode ? 3000 : 150, tries: isNode ? 30 : 3 };   // Wikipedia asks for requests one at a time

  /* ---------- Reading categories ---------- */
  // Nationality in a category name -> country, as Wikidata labels it.
  const LAND = { American: 'United States', British: 'United Kingdom', English: 'United Kingdom', Scottish: 'United Kingdom', Welsh: 'United Kingdom', Indian: 'India',
    French: 'France', Italian: 'Italy', German: 'Germany', 'West German': 'West Germany', 'East German': 'East Germany', Soviet: 'Soviet Union', Russian: 'Russia', Canadian: 'Canada', Spanish: 'Spain',
    Japanese: 'Japan', Swedish: 'Sweden', Chinese: "People's Republic of China", 'Hong Kong': 'Hong Kong', Norwegian: 'Norway', Danish: 'Denmark', Yugoslav: 'Yugoslavia', Polish: 'Poland', Belgian: 'Belgium',
    Dutch: 'Netherlands', Hungarian: 'Hungary', Australian: 'Australia', 'South Korean': 'South Korea', Finnish: 'Finland', Czechoslovak: 'Czechoslovakia', Czech: 'Czech Republic', Slovak: 'Slovakia',
    Egyptian: 'Egypt', Brazilian: 'Brazil', Turkish: 'Turkey', Iranian: 'Iran', Greek: 'Greece', Mexican: 'Mexico', Irish: 'Republic of Ireland', Romanian: 'Romania', Israeli: 'Israel', Swiss: 'Switzerland',
    Taiwanese: 'Taiwan', Indonesian: 'Indonesia', Portuguese: 'Portugal', Thai: 'Thailand', Estonian: 'Estonia', Pakistani: 'Pakistan', Austrian: 'Austria', Croatian: 'Croatia', Philippine: 'Philippines', Filipino: 'Philippines',
    Malaysian: 'Malaysia', Icelandic: 'Iceland', 'South African': 'South Africa', Ukrainian: 'Ukraine', Albanian: 'Albania', Serbian: 'Serbia', Luxembourgian: 'Luxembourg', Argentine: 'Argentina', Vietnamese: 'Vietnam',
    Bulgarian: 'Bulgaria', Moroccan: 'Morocco', Slovenian: 'Slovenia', 'New Zealand': 'New Zealand', Nigerian: 'Nigeria', Nepalese: 'Nepal', Lithuanian: 'Lithuania', Latvian: 'Latvia', Singaporean: 'Singapore',
    Macedonian: 'North Macedonia', Bangladeshi: 'Bangladesh', 'Bosnia and Herzegovina': 'Bosnia and Herzegovina', Algerian: 'Algeria', Cambodian: 'Cambodia', Kazakhstani: 'Kazakhstan', Armenian: 'Armenia', Tunisian: 'Tunisia',
    Azerbaijani: 'Azerbaijan', Syrian: 'Syria', Lebanese: 'Lebanon', Kenyan: 'Kenya', Senegalese: 'Senegal', Iraqi: 'Iraq', Chilean: 'Chile', Mongolian: 'Mongolia', Malian: 'Mali', Palestinian: 'Palestine', Ghanaian: 'Ghana',
    Colombian: 'Colombia', Peruvian: 'Peru', Cuban: 'Cuba', Venezuelan: 'Venezuela', Uruguayan: 'Uruguay', Bolivian: 'Bolivia', Bhutanese: 'Bhutan', 'Sri Lankan': 'Sri Lanka' };
  const LANDS = Object.keys(LAND).sort((a, b) => b.length - a.length);
  const LANG = { Bengali: 'Bangla', Slovenian: 'Slovene' };   // where Wikidata's label differs
  // Genre words in a category name -> the genres Wikidata uses. Anything not listed is ignored.
  const G = { drama: 'drama film', comedy: 'comedy film', action: 'action film', romance: 'romance film', romantic: 'romance film', crime: 'crime film', fantasy: 'fantasy film', horror: 'horror film', thriller: 'thriller film',
    adventure: 'adventure film', 'science fiction': 'science fiction film', biographical: 'biographical film', 'comedy-drama': 'comedy drama', musical: 'musical film', war: 'war film', 'romantic comedy': 'romantic comedy',
    'romantic drama': 'romance film|drama film', silent: 'silent film', 'LGBTQ-related': 'LGBTQ-related film', 'LGBT-related': 'LGBTQ-related film', mystery: 'mystery film', historical: 'historical film', teen: 'teen film', documentary: 'documentary film',
    "children's": "children's film", family: 'family film', Western: 'Western film', 'martial arts': 'martial arts film', buddy: 'buddy film', 'coming-of-age': 'coming-of-age film', heist: 'heist film', spy: 'spy film', slasher: 'slasher film',
    'comedy horror': 'comedy horror', 'neo-noir': 'neo-noir', Christmas: 'Christmas film', erotic: 'erotic film', 'action comedy': 'action comedy film', superhero: 'superhero film', disaster: 'disaster film', independent: 'independent film', parody: 'parody film',
    'crime thriller': 'crime thriller film', 'crime drama': 'crime film|drama film', 'crime comedy': 'crime comedy film', sports: 'sport film', 'black comedy': 'black comedy film', ghost: 'ghost film', dystopian: 'dystopian film', 'post-apocalyptic': 'post-apocalyptic film', monster: 'monster film',
    vampire: 'vampire film', epic: 'epic film', 'historical drama': 'historical film|drama film', 'war drama': 'war film|drama film', 'biographical drama': 'biographical film|drama film', 'science fiction comedy': 'science fiction comedy', 'political thriller': 'political thriller film',
    'action thriller': 'action thriller', 'action drama': 'action film|drama film', boxing: 'boxing film', animated: 'animated film', 'psychological thriller': 'psychological thriller', 'psychological horror': 'psychological horror film', 'erotic thriller': 'erotic thriller',
    zombie: 'zombie film', 'supernatural horror': 'supernatural horror film', vigilante: 'vigilante film', satirical: 'satirical film', 'found footage': 'found footage film', concert: 'concert film', mockumentary: 'mockumentary', 'sex comedy': 'sex comedy', 'fantasy comedy': 'fantasy comedy film',
    'music documentary': 'music documentary film', 'musical comedy': 'musical comedy', 'musical drama': 'musical film|drama film', 'science fiction action': 'science fiction action film', 'science fiction horror': 'science fiction horror film', 'science fiction thriller': 'science fiction film|thriller film',
    'mystery thriller': 'mystery film|thriller film', 'comedy thriller': 'comedy thriller', 'horror thriller': 'horror film|thriller film', 'romantic thriller': 'romantic thriller', 'fantasy adventure': 'fantasy film|adventure film', 'action adventure': 'action film|adventure film',
    'sports drama': 'sport film|drama film', 'sports comedy': 'sport film|comedy film', 'legal drama': 'legal drama', 'teen comedy': 'teen film|comedy film', 'teen drama': 'teen film|drama film', 'coming-of-age comedy': 'coming-of-age film|comedy film', 'coming-of-age drama': 'coming-of-age film|drama film',
    melodrama: 'melodrama', pornographic: 'pornographic film', pink: 'pink film' };
  const WORK = '(?:films?|television (?:series|miniseries|specials?|shows?|films?)(?: debuts)?|web series(?: debuts)?|stand-up comedy (?:concert films|specials))';
  function read(cats) {
    const e = { years: [], work: false, dir: [], wri: [], mus: [], lang: [], cty: [], gen: [] }, land = new Map();
    const add = (k, v) => { if (v && !e[k].includes(v)) e[k].push(v); };
    for (const c of cats) {
      let m;
      if ((m = c.match(/^Films directed by (.+?)(?: \([^)]*\))?$/))) { e.work = true; add('dir', m[1]); continue; }
      if ((m = c.match(/^Films (with screenplays|scored) by (.+?)(?: \([^)]*\))?$/))) { add(m[1] === 'scored' ? 'mus' : 'wri', m[2]); continue; }
      if (!new RegExp(WORK + '$', 'i').test(c)) continue;      // skips "Films set in…", "Films about…", cast and crew lists
      let t = c.replace(new RegExp('\\s*' + WORK + '$', 'i'), '');
      if ((m = t.match(/^(\d{4})\b(?!s)\s*/))) { add('years', +m[1]); e.work = true; t = t.slice(m[0].length); }
      t = t.replace(/^\d{4}s /, '');
      if ((m = t.match(/^([A-Z][\p{L} ]*?)-language\b/u))) { if (!/^Non$|Foreign|Fictional|Constructed/.test(m[1])) add('lang', LANG[m[1]] || m[1]); continue; }
      const d = LANDS.find(x => t === x || t.startsWith(x + ' '));
      if (d && !/^American (football|Civil|Revolution)/.test(t)) {
        t = t.slice(d.length).trim();
        // "2022 Indian films" or "2020s American films" is on nearly every article, and is surer than one tied to a genre.
        land.set(LAND[d], (land.get(LAND[d]) || 0) + (t ? 1 : 10));
      }
      if (Object.hasOwn(G, t)) G[t].split('|').forEach(g => add('gen', g));
    }
    const top = Math.max(0, ...land.values());
    e.cty = [...land].filter(([, n]) => n >= Math.min(top, 10)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    return e;
  }

  /* ---------- Asking Wikipedia ---------- */
  async function api(params) {
    for (let a = 0; ; a++) {
      let wait = 2;   // seconds; Wikipedia says how long to wait when it's busy
      try {
        const r = await fetch(HOST + 'w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params }), { headers: UA });
        if (!r.ok) { wait = +r.headers.get('retry-after') || wait; throw new Error('Wikipedia ' + r.status); }
        return await r.json();
      } catch (err) { if (a + 1 >= opt.tries) throw err; await sleep(1000 * (wait + Math.min(2 * a, 15))); }
    }
  }
  // Titles -> Map(title asked for -> { title, qid, cats }), following redirects. 50 titles per request. If Wikipedia
  // stops answering, what was read so far is returned and the titles it didn't get to are in `.unread`.
  async function pages(titles, onBatch = () => {}) {
    const out = new Map(), ask = [...new Set(titles)].filter(t => t && !/[#<>[\]|{}]/.test(t) && t.length < 200);
    out.unread = new Set();
    for (let i = 0; i < ask.length; i += 50) try {
      const batch = ask.slice(i, i + 50), to = new Map(), got = new Map();
      let more = {};
      do {
        if (i || more.continue) await sleep(opt.gap);
        const j = await api({ prop: 'categories|pageprops', ppprop: 'wikibase_item|disambiguation', clshow: '!hidden', cllimit: 'max', redirects: '1', titles: batch.join('|'), ...more });
        const q = j.query || {};
        for (const x of [...(q.normalized || []), ...(q.redirects || [])]) to.set(x.from, x.to);
        for (const p of q.pages || []) {
          if (p.missing || p.invalid) continue;
          const e = got.get(p.title) || { title: p.title, qid: null, cats: [] }; got.set(p.title, e);
          if (p.pageprops) { e.qid = p.pageprops.wikibase_item || null; e.dis = 'disambiguation' in p.pageprops; }
          for (const c of p.categories || []) e.cats.push(c.title.replace(/^Category:/, ''));
        }
        more = j.continue || {};
      } while (more.continue);
      for (const t of batch) { let x = t; for (let n = 0; n < 4 && to.has(x); n++) x = to.get(x); if (got.has(x)) out.set(t, got.get(x)); }
      onBatch(Math.min(i + 50, ask.length), ask.length);
    } catch (err) { ask.slice(i).forEach(t => out.unread.add(t)); break; }
    return out;
  }

  // films: [{ name, year }] -> Map("name|year" -> Wikidata ID); `.unread` holds the films Wikipedia didn't get to.
  // Film names are asked first and TV names only for what's left, which keeps it to a few requests.
  async function find(films, onProgress = () => {}) {
    const key = f => `${f.name}|${f.year}`, out = new Map(); out.unread = new Set();
    const rounds = [f => [`${f.name} (${f.year} film)`, `${f.name} (film)`, f.name, ...(/²/.test(f.name) ? [f.name.replace(/[()]/g, '').replace(/²/g, ' Square')] : [])],
      f => [`${f.name} (TV series)`, `${f.name} (miniseries)`]];
    for (const names of rounds) {
      const left = films.filter(f => !out.has(key(f)) && !out.unread.has(key(f)));
      const got = await pages(left.flatMap(names), (d, n) => onProgress({ stage: 'Checking Wikipedia', done: Math.round(left.length * d / n), total: left.length }));
      for (const f of left) {
        for (const t of names(f)) {
          const p = got.get(t); if (!p || !p.qid || p.dis) continue;
          const e = read(p.cats);
          if (e.work && e.years.some(y => Math.abs(y - f.year) <= 1)) { out.set(key(f), p.qid); break; }
        }
        if (!out.has(key(f)) && names(f).some(t => got.unread.has(t))) out.unread.add(key(f));
      }
    }
    return out;
  }

  // Wikidata IDs -> English Wikipedia article titles (asked of Wikidata, in batches); null when there's none.
  async function titles(qids) {
    const out = {};
    for (let i = 0; i < qids.length; i += 150) {
      const batch = qids.slice(i, i + 150);
      const q = `SELECT ?f ?a WHERE { VALUES ?f { ${batch.map(x => 'wd:' + x).join(' ')} } ?a schema:about ?f ; schema:isPartOf <${HOST}> . }`;
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', ...UA }, body: 'query=' + encodeURIComponent(q) });
      if (!r.ok) throw new Error(r.status);
      const rows = (await r.json()).results.bindings;
      batch.forEach(x => { out[x] = null; });
      for (const b of rows) out[b.f.value.split('/').pop()] = decodeURIComponent(b.a.value.split('/wiki/')[1]).replace(/_/g, ' ');
    }
    return out;
  }

  // A blank in the first four is worth a request. Writers and composers are filled along the way when the article is read.
  const FIELDS = ['dir', 'lang', 'cty', 'gen'], EXTRA = ['wri', 'mus'];
  const gaps = f => FIELDS.filter(k => !f[k].length);
  // Fill one film's empty fields from its article. Returns the fields that were filled.
  function apply(f, page) {
    const e = read(page.cats);
    // Articles can be filed under several languages. That doesn't say which is the main one, so only a single one is used.
    e.lang = M.mainLang(e.lang); const ks = e.work ? [...gaps(f), ...EXTRA.filter(k => !(f[k] || []).length)].filter(k => e[k].length) : [];
    for (const k of ks) f[k] = e[k].slice(0, k === 'gen' ? 4 : 2);
    return ks;
  }
  // facets: Map(Wikidata ID -> { dir, lang, gen, cty, top }), filled in place. Returns how many fields were
  // filled, and in `unread` the IDs Wikipedia didn't get to.
  async function fill(facets, onProgress = () => {}) {
    const need = [...facets].filter(([, f]) => gaps(f).length).map(x => x[0]), n = { films: 0, dir: 0, lang: 0, cty: 0, gen: 0, wri: 0, mus: 0, unread: new Set() };
    if (!need.length) return n;
    const at = await titles(need), has = need.filter(q => at[q]);
    const got = await pages(has.map(q => at[q]), (d, t) => onProgress({ stage: 'Filling blanks from Wikipedia', done: d, total: t }));
    for (const q of has) {
      if (got.unread.has(at[q])) n.unread.add(q);
      const p = got.get(at[q]); if (!p || p.qid !== q) continue;
      const ks = apply(facets.get(q), p);
      ks.forEach(k => { n[k]++; }); if (ks.length) n.films++;
    }
    return n;
  }

  const LBWiki = { read, gaps, apply, pages, find, titles, fill, opt };
  if (typeof module !== 'undefined' && module.exports) module.exports = LBWiki; else root.LBWiki = LBWiki;
})(this);
