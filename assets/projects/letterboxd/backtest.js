/* Letterboxd Recs: backtest. Go back in time through your diary and ask, at each checkpoint, "what would the
   recommender have said with only the films logged by then?", then check that against what you actually watched
   next and whether you enjoyed it.

   Decisions (Sathvik, Dec 21 2026):
     - Checkpoints by time (every 3 months), not every N films, so heavy loggers don't dominate.
     - Enjoyed = rated above your own average as it stood at that checkpoint.
     - Only diary watch dates count (watched.csv dates are when you logged, and bulk logging fakes them).
   Films with no diary date are treated as watched before your diary began: part of your history at every checkpoint,
   never something to predict. The most recent 6 months are kept apart as a final test.

   Two questions, each scored as a chance from 0.5 (coin flip) to 1 (perfect):
     find  Would a film you went on to watch and enjoy have been ranked above a random catalog film you never watched?
     like  Among the films you went on to watch, would the ones you enjoyed have been ranked above the ones you didn't?
   Compared with two simple rankings: most covered on Wikipedia first, and highest critics' score first.
   Works in the browser and in Node 18+ (needs network.js). */
(function (root) {
  'use strict';
  const NET = root.LBNet || (typeof require === 'function' ? require('./network.js') : null);
  const DAY = 864e5, CRIT_MID = 0.55, CRIT_W = 1;
  const addMonths = (d, m) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + m); return x; };
  const iso = d => d.toISOString().slice(0, 10);
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

  // Chance that a random positive outscores a random negative (ties count half): the AUC.
  function auc(pos, neg) {
    if (!pos.length || !neg.length) return null;
    const n = neg.slice().sort((a, b) => a - b);
    let s = 0;
    for (const p of pos) {
      let lo = 0, hi = n.length; while (lo < hi) { const m = (lo + hi) >> 1; if (n[m] < p) lo = m + 1; else hi = m; }
      let eq = lo; while (eq < n.length && n[eq] === p) eq++;
      s += lo + (eq - lo) / 2;
    }
    return s / (pos.length * n.length);
  }

  /* films: your whole history [{name, year, qid, fac, rating, liked}] (matched or not).
     diary: rows from diary.csv. catalog: [{qid, name, year, known, crit, fac}].
     Returns { checkpoints: [...], dev, final, coverage } or { error }. */
  async function run({ films, diary, catalog, onProgress = () => {}, negatives = 1000, windowMonths = 6, stepMonths = 3, minRated = 30, holdMonths = 6 }) {
    const byKey = new Map(films.map(f => [`${f.name}|${f.year}`, f]));
    // First watch of each film in the diary, with the stars given that day.
    const first = new Map();
    for (const r of diary) {
      if (r.Rewatch === 'Yes') continue;
      const d = r['Watched Date'] || r.Date; if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const f = byKey.get(`${r.Name}|${r.Year}`); if (!f) continue;
      const e = first.get(f);
      if (!e || d < e.d) first.set(f, { d, rating: +r.Rating || 0 });
    }
    if (first.size < 40) return { error: `Needs at least 40 dated first watches in your diary; yours has ${first.size}.` };
    const stars = f => (first.get(f) && first.get(f).rating) || f.rating || 0;
    const dates = [...first.values()].map(e => e.d).sort();
    const last = new Date(dates[dates.length - 1] + 'T00:00:00Z');
    const hold = addMonths(last, -holdMonths);
    const undated = films.filter(f => !first.has(f));
    const dated = [...first.keys()].sort((a, b) => (first.get(a).d < first.get(b).d ? -1 : 1));

    // Checkpoints: quarter starts from when you had minRated rated films, up to the start of the final test.
    const historyAt = T => { const t = iso(T); return undated.concat(dated.filter(f => first.get(f).d < t)); };
    let T = new Date(Date.UTC(+dates[0].slice(0, 4), Math.floor(+dates[0].slice(5, 7) / 3) * 3, 1));
    const cps = [];
    // A checkpoint also needs 10+ first watches in the months after it, so scattered early entries (a few backdated
    // childhood films) don't make checkpoints with nothing to check.
    const between = (a, b) => { const x = iso(a), y = iso(b); return dated.filter(f => first.get(f).d >= x && first.get(f).d < y).length; };
    for (; T < hold; T = addMonths(T, stepMonths)) {
      const end = new Date(Math.min(+addMonths(T, windowMonths), +hold));
      if (historyAt(T).filter(f => stars(f) > 0).length >= minRated && between(T, end) >= 10) cps.push({ T, end, final: false });
    }
    cps.push({ T: hold, end: new Date(+last + DAY), final: true });
    if (cps.length < 2) return { error: 'Your diary doesn’t cover enough time yet: it needs a few months of entries after your first 30 rated films.' };

    const catQ = new Map(catalog.map(c => [c.qid, c]));
    const out = [];
    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      onProgress({ done: i, total: cps.length, at: iso(cp.T) });
      await new Promise(r => setTimeout(r, 0));   // let the page repaint between checkpoints
      const hist = historyAt(cp.T).filter(f => f.fac).map(f => ({ ...NET.prep(f), rating: stars(f) }));
      const rated = hist.filter(f => f.rating > 0);
      const mean = rated.reduce((s, f) => s + f.rating, 0) / rated.length;
      const t0 = iso(cp.T), t1 = iso(cp.end);
      const next = dated.filter(f => { const d = first.get(f).d; return d >= t0 && d < t1; });
      const seen = new Set(hist.map(f => f.qid));
      // Films you went on to watch that the catalog holds (only those can be recommended or compared fairly).
      const targets = next.filter(f => f.qid && catQ.has(f.qid) && !seen.has(f.qid)).map(f => ({ c: catQ.get(f.qid), r: stars(f) }));
      const tq = new Set(targets.map(t => t.c.qid));
      const year = cp.T.getUTCFullYear();
      const pool = catalog.filter(c => c.year && c.year <= year && !seen.has(c.qid) && !tq.has(c.qid));
      const rand = rng(0x9e3779b9 ^ (i + 1));
      const neg = []; for (let k = 0; k < Math.min(negatives, pool.length); k++) neg.push(pool[Math.floor(rand() * pool.length)]);
      const light = NET.learn(rated), full = NET.learn(rated, { priorN: 0 });
      const cache = new Map(), pr = (model, c) => { const key = model === light ? 'l' + c.qid : 'f' + c.qid; if (!cache.has(key)) cache.set(key, NET.predict(NET.prep(c), hist, model, mean)); return cache.get(key); };
      const critOf = c => (c.crit == null ? CRIT_MID : c.crit) - CRIT_MID;
      const score = (model, w = CRIT_W) => c => { const p = pr(model, c); return p.dev + 0.1 * Math.log1p(p.habit) + w * critOf(c); };
      // light = the recommender as shipped; full = same with fully learned link weights; net = the film network alone
      // (no critics' score); known = most Wikipedia coverage first; crit = highest critics' score first.
      const methods = { light: score(light), full: score(full), net: score(light, 0), known: c => -c.known, crit: c => critOf(c) };
      const res = { at: t0, until: t1, final: cp.final, history: hist.length, mean, watched: next.length, inCatalog: targets.length,
        enjoyed: targets.filter(t => t.r > mean).length, rated: targets.filter(t => t.r > 0).length, m: {} };
      for (const [k, fn] of Object.entries(methods)) {
        const ns = neg.map(fn), ts = targets.map(t => ({ s: fn(t.c), r: t.r }));
        const good = ts.filter(t => t.r > mean).map(t => t.s), meh = ts.filter(t => t.r > 0 && t.r <= mean).map(t => t.s);
        // Estimated place in the full candidate list = share of sampled films that outscore it × candidates.
        const sorted = ns.slice().sort((a, b) => b - a);
        const top100 = good.filter(s => { let above = 0; for (const x of sorted) { if (x > s) above++; else break; } return above / sorted.length * pool.length < 100; }).length;
        res.m[k] = { find: auc(good, ns), like: auc(good, meh), top100, nGood: good.length, nMeh: meh.length, nNeg: ns.length };
      }
      out.push(res);
    }
    onProgress({ done: cps.length, total: cps.length });
    // Pool the earlier checkpoints, weighting each by how many comparisons it made.
    const pooled = list => {
      const r = {};
      for (const k of Object.keys(list[0] ? list[0].m : {})) {
        let fw = 0, fs = 0, lw = 0, ls = 0, top = 0, good = 0;
        for (const c of list) { const m = c.m[k]; if (m.find != null) { const w = m.nGood * m.nNeg; fw += w; fs += w * m.find; }
          if (m.like != null) { const w = m.nGood * m.nMeh; lw += w; ls += w * m.like; } top += m.top100; good += m.nGood; }
        r[k] = { find: fw ? fs / fw : null, like: lw ? ls / lw : null, top100: top, good };
      }
      return r;
    };
    const devList = out.filter(c => !c.final), finList = out.filter(c => c.final);
    const all = dated.filter(f => first.get(f).d >= out[0].at);
    const coverage = { watched: all.length, inCatalog: all.filter(f => f.qid && catQ.has(f.qid)).length, matched: all.filter(f => f.fac).length };
    return { checkpoints: out, dev: pooled(devList), final: pooled(finList), coverage, hold: iso(hold), undated: undated.length };
  }

  const api = { run, auc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LBBacktest = api;
})(this);
