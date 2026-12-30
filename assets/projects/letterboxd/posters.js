/* Letterboxd Recs: film posters, for display only.
   Posters come from TMDB (The Movie Database). TMDB's terms don't allow its data in machine-learning applications,
   so the line here is strict: posters are fetched in the visitor's browser when a film is shown, kept in memory for
   this visit, and never saved, uploaded, or fed to the recommender. The TMDB ID itself comes from Wikidata (P4947, or P4983 for TV),
   so no TMDB search is ever needed. Switched off until config.js has a TMDB API key.
   This product uses the TMDB API but is not endorsed or certified by TMDB. */
(function () {
  'use strict';
  const cfg = window.LB_CONFIG || {};
  const on = () => !!cfg.tmdbKey;
  const IMG = 'https://image.tmdb.org/t/p/';

  // Wikidata item -> 'movie/<id>' or 'tv/<id>' on TMDB (Wikidata data, CC0; cached on this device like the other
  // Wikidata lookups). Letterboxd logs mini-series and anime too, and TMDB lists those as TV.
  const IK = 'lbx-tmdbid-v2';
  let ids = {}; try { ids = JSON.parse(localStorage.getItem(IK)) || {}; } catch (e) {}
  async function tmdbIds(qids) {
    const need = [...new Set(qids.filter(q => q && !(q in ids)))];
    for (let i = 0; i < need.length; i += 150) {
      const batch = need.slice(i, i + 150);
      const q = `SELECT ?f ?t ?s WHERE { VALUES ?f { ${batch.map(x => 'wd:' + x).join(' ')} } OPTIONAL { ?f wdt:P4947 ?t } OPTIONAL { ?f wdt:P4983 ?s } }`;
      try {
        const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) });
        if (!r.ok) break;
        const j = await r.json();
        batch.forEach(x => { ids[x] = null; });
        for (const b of j.results.bindings) { const q = b.f.value.split('/').pop(); if (b.t) ids[q] = 'movie/' + b.t.value; else if (b.s && !ids[q]) ids[q] = 'tv/' + b.s.value; }
      } catch (e) { break; }
    }
    try { localStorage.setItem(IK, JSON.stringify(ids)); } catch (e) {}
    return new Map(qids.map(q => [q, ids[q] || null]));
  }

  // TMDB ID -> poster path. In memory only, for this visit. At most 6 requests at a time.
  const paths = new Map(); let active = 0; const queue = [];
  const slot = () => new Promise(res => { if (active < 6) { active++; res(); } else queue.push(res); });
  const free = () => { const n = queue.shift(); if (n) n(); else active--; };
  function posterPath(tid) {
    if (!tid || !on()) return Promise.resolve(null);
    if (!paths.has(tid)) paths.set(tid, (async () => {
      await slot();
      try {
        const r = await fetch(`https://api.themoviedb.org/3/${tid}?api_key=${encodeURIComponent(cfg.tmdbKey)}`);
        if (!r.ok) return null;
        return (await r.json()).poster_path || null;
      } catch (e) { return null; } finally { free(); }
    })());
    return paths.get(tid);
  }
  // Poster URLs for Wikidata items (size: w92, w154, w185, w342 …). Missing posters come back as null.
  async function forQids(qids, size = 'w185') {
    const out = new Map();
    if (!on()) return out;
    const t = await tmdbIds(qids);
    await Promise.all(qids.map(async q => { const p = await posterPath(t.get(q)); out.set(q, p ? IMG + size + p : null); }));
    return out;
  }
  // Calls back as each poster arrives, so a big network fills in progressively.
  async function stream(qids, size, cb) {
    if (!on()) return;
    const t = await tmdbIds(qids);
    await Promise.all(qids.map(async q => { const p = await posterPath(t.get(q)); if (p) cb(q, IMG + size + p); }));
  }

  window.LBPoster = { on, forQids, stream };
})();
