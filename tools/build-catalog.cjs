// Builds assets/projects/letterboxd/catalog.json: the notable films the "New to you" shelf picks from.
// Source: Wikidata only (CC0). Run with Node 18+: NODE_USE_ENV_PROXY=1 node tools/build-catalog.cjs   (≈30–40 min; be polite to WDQS)
// Steps: (1) per release year, every film with 4+ Wikipedia sitelinks, its sitelink count and original language;
// (2) keep the most-covered films per year (60 before 1960, 130 to 1989, 260 from 1990) plus the top 25 per language
// per decade, so Telugu or Korean films aren't crowded out by Hollywood; (3) English title, Letterboxd ID (P6127) and
// director/writer/composer/actor/language/genre/country/topic labels (same query as the page uses) and critics' scores; (4) write a compact file with
// dictionary-coded facets.
'use strict';
const fs = require('fs'), path = require('path');
const M = require('../assets/projects/letterboxd/match.js');
const OUT = path.join(__dirname, '../assets/projects/letterboxd/catalog.json');
const CLASSES = 'wd:Q11424 wd:Q202866 wd:Q24869 wd:Q93204 wd:Q506240';   // film, animated film, feature film, documentary film, TV film
const quota = y => y < 1960 ? 60 : y < 1990 ? 130 : 260;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function sparql(q) {
  for (let a = 0; a < 4; a++) {
    const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': 'sathchat.github.io catalog builder (non-commercial)' }, body: 'query=' + encodeURIComponent(q) });
    if (r.ok) return (await r.json()).results.bindings;
    await sleep(5000 * (a + 1));
  }
  throw new Error('Wikidata kept failing');
}
const qid = u => u.split('/').pop();
async function year(y) {
  return (await sparql(`SELECT ?f ?s (SAMPLE(?l) AS ?lang) WHERE { VALUES ?c { ${CLASSES} } ?f wdt:P31 ?c; wikibase:sitelinks ?s. FILTER(?s >= 4)
    ?f wdt:P577 ?d. FILTER(?d >= "${y}-01-01T00:00:00Z"^^xsd:dateTime && ?d < "${y + 1}-01-01T00:00:00Z"^^xsd:dateTime) OPTIONAL { ?f wdt:P364 ?l } } GROUP BY ?f ?s`))
    .map(x => ({ id: qid(x.f.value), s: +x.s.value, l: x.lang ? qid(x.lang.value) : null, y }));
}
(async () => {
  const seen = new Map(), last = new Date().getFullYear() + 1;
  for (let y = last; y >= 1920; y--) { for (const f of await year(y)) if (!seen.has(f.id)) seen.set(f.id, f); console.error('year', y, seen.size); }
  const all = [...seen.values()], keep = new Set(), group = (key) => { const g = {}; all.forEach(f => { const k = key(f); if (k != null) (g[k] = g[k] || []).push(f); }); return g; };
  for (const [y, list] of Object.entries(group(f => f.y))) list.sort((a, b) => b.s - a.s).slice(0, quota(+y)).forEach(f => keep.add(f.id));
  for (const list of Object.values(group(f => f.l && f.l + '|' + Math.floor(f.y / 10)))) list.sort((a, b) => b.s - a.s).slice(0, 25).forEach(f => keep.add(f.id));
  const ids = [...keep], meta = {};
  for (let i = 0; i < ids.length; i += 300) {
    const b = ids.slice(i, i + 300);
    for (const x of await sparql(`SELECT ?f ?t ?lb WHERE { VALUES ?f { ${b.map(x => 'wd:' + x).join(' ')} } OPTIONAL { ?f wdt:P6127 ?lb } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". ?f rdfs:label ?t } }`)) {
      const m = meta[qid(x.f.value)] = meta[qid(x.f.value)] || {}; m.t = x.t && x.t.value; if (x.lb) m.lb = x.lb.value;
    }
  }
  // Critics' scores (Wikidata P444 qualified by P447 = Rotten Tomatoes or Metacritic), averaged to 0–100; -1 = none.
  const scores = {};
  for (let i = 0; i < ids.length; i += 250) {
    const b = ids.slice(i, i + 250);
    for (const x of await sparql(`SELECT ?f ?v ?by WHERE { VALUES ?f { ${b.map(x => 'wd:' + x).join(' ')} } ?f p:P444 ?st. ?st ps:P444 ?v; pq:P447 ?by. VALUES ?by { wd:Q105584 wd:Q150248 } }`)) {
      const v = x.v.value; let s = null, m;
      if ((m = v.match(/^(\d+(?:\.\d+)?)\s*%$/))) s = +m[1] / 100; else if ((m = v.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+)$/))) s = +m[1] / +m[2];
      if (s == null || s > 1) continue;
      const e = scores[qid(x.f.value)] = scores[qid(x.f.value)] || {}; (e[x.by.value] = e[x.by.value] || []).push(s);
    }
  }
  const crit = q => { const e = scores[q]; if (!e) return -1; const v = Object.values(e).map(a => a.reduce((x, y) => x + y, 0) / a.length); return Math.round(100 * v.reduce((x, y) => x + y, 0) / v.length); };
  const fac = await M.facets(ids, p => { if (p.done % 4000 < 80) console.error('facets', p.done, p.total); });
  const dict = { dir: [], lang: [], gen: [], cty: [], top: [], wri: [], mus: [], act: [] }, ix = {}; for (const k in dict) ix[k] = new Map();
  // Casts are long, so only actors in 4 or more of these films are kept. An actor marked as a cameo in a fifth or more is left out.
  const seenIn = new Map(); for (const f of fac.values()) for (const d of ['act', 'cam']) for (const v of f[d]) { const e = seenIn.get(v) || { act: 0, cam: 0 }; e[d]++; seenIn.set(v, e); }
  const actor = v => { const e = seenIn.get(v); return e.act + e.cam >= 4 && !(e.cam >= 2 && e.cam / (e.act + e.cam) >= 0.2); };
  const code = (d, v) => { if (!ix[d].has(v)) { ix[d].set(v, dict[d].length); dict[d].push(v); } return ix[d].get(v); };
  const films = ids.filter(q => meta[q] && meta[q].t && !/^Q\d+$/.test(meta[q].t) && fac.get(q)).sort((a, b) => seen.get(b).s - seen.get(a).s).map(q => {
    const f = fac.get(q);
    return [q, meta[q].t, seen.get(q).y, meta[q].lb || 0, f.dir.slice(0, 3).map(v => code('dir', v)), f.lang.slice(0, 1).map(v => code('lang', v)),
      f.gen.slice(0, 4).map(v => code('gen', v)), f.cty.slice(0, 2).map(v => code('cty', v)), f.top.slice(0, 3).map(v => code('top', v)), crit(q),
      f.wri.slice(0, 4).map(v => code('wri', v)), f.mus.slice(0, 2).map(v => code('mus', v)), f.act.filter(actor).map(v => code('act', v))];
  });
  fs.writeFileSync(OUT, JSON.stringify({ v: 1, built: new Date().toISOString().slice(0, 10), source: 'Wikidata (CC0)', unsure: films.filter(f => fac.get(f[0]).unsure).map(f => f[0]), dict, films }));
  console.error('wrote', films.length, 'films');
})();
