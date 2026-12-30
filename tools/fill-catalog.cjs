// Fills blanks in assets/projects/letterboxd/catalog.json (director, language, country, genre) from the categories of
// each film's English Wikipedia article, using the page's own reader (wiki.js). Run after tools/build-catalog.cjs with
// Node 18+: NODE_USE_ENV_PROXY=1 node tools/fill-catalog.cjs
// Films listed under `unsure`, or whose article lists several languages, are removed if they still have none afterwards.
// Wikidata's own values are never changed. What was filled is listed in catalog.json under `wiki`, by field.
// Progress goes to the file named in FILL_CACHE (default /tmp/fill-catalog.json), so a stopped run picks up where it was.
'use strict';
const fs = require('fs'), path = require('path');
const W = require('../assets/projects/letterboxd/wiki.js');
const OUT = path.join(__dirname, '../assets/projects/letterboxd/catalog.json');
const CACHE = process.env.FILL_CACHE || '/tmp/fill-catalog.json';
const AT = { dir: 4, lang: 5, gen: 6, cty: 7, wri: 10, mus: 11 }, MAIN = [4, 5, 6, 7];   // a blank in MAIN is worth a request
(async () => {
  const c = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  // Wikidata ID -> the film's article and its categories, or null when there's no English article.
  const done = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
  const gap = c.films.filter(f => MAIN.some(i => !f[i].length));
  const facets = f => Object.fromEntries(Object.entries(AT).map(([k, i]) => [k, f[i].map(x => c.dict[k][x])]));
  const todo = gap.map(f => f[0]).filter(q => !(q in done)), at = await W.titles(todo);
  for (let i = 0; i < todo.length; i += 50) {
    const b = todo.slice(i, i + 50), got = await W.pages(b.map(q => at[q]));
    if (got.unread.size) throw new Error('Wikipedia stopped answering; run this again to carry on');
    for (const q of b) { const p = got.get(at[q]); done[q] = p && p.qid === q ? p : null; }
    fs.writeFileSync(CACHE, JSON.stringify(done)); console.error('read', Math.min(i + 50, todo.length), 'of', todo.length);
  }
  const filled = { dir: 0, lang: 0, gen: 0, cty: 0, wri: 0, mus: 0 };
  for (const f of gap) if (done[f[0]]) {
    const e = facets(f);
    for (const k of W.apply(e, done[f[0]])) {
      f[AT[k]] = e[k].map(v => { let x = c.dict[k].indexOf(v); if (x < 0) x = c.dict[k].push(v) - 1; return x; });
      filled[k]++;
    }
  }
  const was = c.wiki ? c.wiki.filled : {};
  for (const k in filled) filled[k] += was[k] || 0;
  // Films whose main language isn't clear from Wikidata, or from Wikipedia either, are left out rather than guessed.
  const unsure = new Set(c.unsure || []);
  for (const f of c.films) if (done[f[0]] && W.read(done[f[0]].cats).lang.length > 1) unsure.add(f[0]);
  const keep = c.films.filter(f => !unsure.has(f[0]) || f[AT.lang].length);
  console.error('left out, main language unclear:', c.films.length - keep.length);
  const { dict, films, wiki, unsure: u, ...head } = c;
  fs.writeFileSync(OUT, JSON.stringify({ ...head, wiki: { read: new Date().toISOString().slice(0, 10), filled }, dict, films: keep }));
  console.error('filled', filled);
})();
