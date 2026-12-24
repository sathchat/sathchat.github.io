/* Letterboxd Recs: Top 4. Letterboxd's four favourites are a small cultural institution, and people pick them
   for different reasons, so this offers five ways to choose four from your own history (Sathvik, Dec 24 2026):
     loves   your four highest by stars, likes and rewatches
     taste   the best-loved film from each of your four biggest network clusters: your whole taste in four
     range   four much-loved films as different as possible in language, decade and genre
     deep    much-loved films the fewest people know (least Wikipedia coverage), or that you rate far above critics
     year    your favourites from the last 12 months of your diary
   Plus how well any four "represent" you: the share of your films that sit in the clusters the four come from.
   Pure functions; the page passes in your films, diary rows and the clusters from viz.js. */
(function (root) {
  'use strict';
  const rw = f => Math.log2(1 + (f.rewatches || 0));
  const love = f => (f.rating || 0) + (f.liked ? 0.75 : 0) + 0.75 * rw(f);
  const byLove = (a, b) => love(b) - love(a) || (b.rewatches || 0) - (a.rewatches || 0) || (a.name < b.name ? -1 : 1);
  const stars = r => r > 0 ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : 'not rated';
  const badge = f => [stars(f.rating), f.liked ? 'liked' : '', f.rewatches ? `rewatched ${f.rewatches}×` : ''].filter(Boolean).join(' · ');
  const key = f => f.qid || `${f.name}|${f.year}`;
  const lang = f => ((f.fac && f.fac.lang[0]) || '').replace(/ language$/, '');
  const gens = f => new Set(((f.fac && f.fac.gen) || []).map(g => g.replace(/ film$/, '')));
  const jac = (a, b) => { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i); };
  const decade = f => f.year ? Math.floor(f.year / 10) * 10 : 0;

  /* films: your history ({name, year, qid, fac, rating, liked, rewatches, uri}); diary: diary.csv rows or null;
     comm: LBViz.communities() result or null; info: { known(qid) -> 0..1 or null, crit(qid) -> 0..1 or null };
     favUris: the boxd.it links of your current four favourites (from profile.csv), or []. */
  function compute({ films, diary, comm, info, favUris = [] }) {
    const modes = [];
    // Which cluster each film sits in (by Wikidata ID), and each cluster's share of your films.
    const where = new Map(), share = new Map();
    let inNet = 0;
    if (comm) {
      comm.clusters.forEach(cl => { cl.idx.forEach(i => where.set(key(comm.nodes[i]), cl)); share.set(cl, cl.idx.length); inNet += cl.idx.length; });
    }
    const represent = four => {
      if (!inNet) return null;
      const cls = new Set(four.map(f => where.get(key(f))).filter(Boolean));
      return { pct: [...cls].reduce((s, cl) => s + share.get(cl), 0) / inNet, clusters: cls.size };
    };
    const add = (k, title, blurb, picks) => { if (picks.length) modes.push({ k, title, blurb, picks, rep: represent(picks.map(p => p.f)) }); };
    const pool = films.filter(f => f.rating > 0 || f.liked).sort(byLove);

    add('loves', 'All-time loves', 'Your four highest by stars, then likes, then rewatches.',
      pool.slice(0, 4).map(f => ({ f, why: badge(f) })));

    if (comm) {
      const big = comm.clusters.filter(cl => cl.idx.length >= 3).slice(0, 4);
      add('taste', 'Your whole taste in four', 'The best-loved film from each of your four biggest clusters in the film network, so the four span everything you watch.',
        big.map(cl => { const best = cl.idx.map(i => films.find(f => key(f) === key(comm.nodes[i]))).filter(Boolean).sort(byLove)[0];
          return best && { f: best, why: `Top of ${cl.name ? '“' + cl.name + '”' : 'a smaller cluster'} (${cl.idx.length} of your films) · ${badge(best)}`, color: cl.color }; }).filter(Boolean));
    }

    // Range: start from your most-loved film, then keep adding the much-loved film least like the ones chosen.
    const top = pool.filter(f => f.fac).slice(0, Math.max(30, pool.filter(f => f.fac && love(f) >= 5).length));
    if (top.length >= 4) {
      const dist = (a, b) => (lang(a) !== lang(b) ? 1 : 0) + (decade(a) !== decade(b) ? 1 : 0) + (1 - jac(gens(a), gens(b)));
      const chosen = [top[0]];
      while (chosen.length < 4) {
        let best = null, bs = -1;
        for (const f of top) if (!chosen.includes(f)) { const s = Math.min(...chosen.map(c => dist(f, c))) + 0.05 * love(f); if (s > bs) { bs = s; best = f; } }
        chosen.push(best);
      }
      add('range', 'Range', 'Four much-loved films that differ as much as possible in language, decade and genre.',
        chosen.map(f => ({ f, why: [lang(f), f.year ? decade(f) + 's' : '', [...gens(f)][0] || ''].filter(Boolean).join(' · ') + ' · ' + badge(f) })));
    }

    // Deep cuts: among your much-loved films, the least covered on Wikipedia (films outside the site's catalog count as
    // least covered of all), plus a bonus where you rate it far above critics.
    const loved = pool.slice(0, Math.max(60, pool.filter(f => love(f) >= 5).length));
    const deep = loved.map(f => {
      const k = f.qid ? info.known(f.qid) : null, c = f.qid ? info.crit(f.qid) : null;
      const gap = c != null && f.rating ? Math.max(0, f.rating / 5 - c) : 0;
      return { f, s: (k == null ? 1 : k) + gap, why: (k == null ? 'Not among the site’s 23,000 most-covered films' : `Less covered on Wikipedia than ${Math.round(k * 100)}% of the catalog`) +
        (gap >= 0.15 ? ` · critics gave it ${Math.round(c * 100)}%` : '') + ' · ' + badge(f) };
    }).sort((a, b) => b.s - a.s || byLove(a.f, b.f)).slice(0, 4);
    add('deep', 'Only you', 'Much-loved films the fewest people know (least Wikipedia coverage), or that you rate far above critics.', deep.map(({ f, why }) => ({ f, why })));

    // This year: the last 12 months of your diary.
    if (diary && diary.length) {
      const dates = diary.map(r => r['Watched Date'] || r.Date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      if (dates.length) {
        const end = new Date(dates[dates.length - 1] + 'T00:00:00Z'), from = new Date(+end - 365 * 864e5).toISOString().slice(0, 10);
        const recent = new Map();
        for (const r of diary) { const d = r['Watched Date'] || r.Date; if (!(d >= from)) continue;
          const f = films.find(x => x.name === r.Name && String(x.year) === String(r.Year)); if (f && (!recent.has(f) || d > recent.get(f))) recent.set(f, d); }
        const fmtM = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
        add('year', 'This year', `Your favourites from the 12 months up to your latest diary entry (${fmtM(dates[dates.length - 1])}).`,
          [...recent.keys()].filter(f => f.rating > 0 || f.liked).sort(byLove).slice(0, 4).map(f => ({ f, why: `Watched ${fmtM(recent.get(f))} · ${badge(f)}` })));
      }
    }

    // Your current four, if you let the page read them.
    let current = null;
    if (favUris.length) {
      const byUri = new Map(films.filter(f => f.uri).map(f => [f.uri.replace(/\/$/, ''), f]));
      const picks = favUris.map(u => byUri.get(u.replace(/\/$/, ''))).filter(Boolean);
      if (picks.length) current = { k: 'current', title: 'Your current four', blurb: 'The four favourites on your Letterboxd profile.', picks: picks.map(f => ({ f, why: badge(f) })), rep: represent(picks) };
    }
    return { modes, current };
  }

  const api = { compute, love };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LBTop4 = api;
})(this);
