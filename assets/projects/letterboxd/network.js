/* Letterboxd Recs: film network. Every pair of films gets yes/no and numeric links:
     dir  same director (yes/no)          lang same original language (yes/no)    cty  same country (yes/no)
     gen  share of genres in common (0–1)  top  share of topics in common (0–1)    yr   how close in year (1 = same year)
   Which links matter is learned from your own ratings: for every pair of films you rated, the gap between your
   two ratings. A link whose pairs land closer together than any two films ("films by the same director land
   close together for you") earns weight, more so the more pairs back it up. A film's predicted score then comes from the rated films it links to most strongly.
   Works in the browser and in Node 18+ (for offline checks). */
(function (root) {
  'use strict';
  const FEATURES = ['dir', 'lang', 'cty', 'gen', 'top', 'yr'];
  const NAMES = { dir: 'same director', lang: 'same language', cty: 'same country', gen: 'shared genres', top: 'shared topics', yr: 'close in year' };
  const clean = v => v.replace(/ film$/, '');

  function prep(f) {
    const z = f.fac || {};
    return { ...f, S: { dir: new Set(z.dir || []), lang: new Set(z.lang || []), cty: new Set(z.cty || []), gen: new Set((z.gen || []).map(clean)), top: new Set(z.top || []), tag: new Set(f.tags || []) } };
  }
  const any = (a, b) => { for (const x of a) if (b.has(x)) return 1; return 0; };
  const jac = (a, b) => { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i); };
  function features(a, b) {
    return [any(a.S.dir, b.S.dir), any(a.S.lang, b.S.lang), any(a.S.cty, b.S.cty), jac(a.S.gen, b.S.gen), jac(a.S.top, b.S.top),
      a.year && b.year ? Math.exp(-Math.abs(a.year - b.year) / 10) : 0];
  }

  // A link's weight = how much smaller your rating gap is for pairs with that link than for any two films,
  // trusted in proportion to how many pairs back it up (38 pairs is a hint; 3,000 is evidence).
  const TRUST = 50;
  // The default every link starts from (equal, on the scale learned weights usually land on) and how many rated
  // films it counts as. Raise PRIOR_N to keep weights lighter for longer.
  const PRIOR = { dir: 0.05, lang: 0.05, cty: 0.05, gen: 0.05, top: 0.05, yr: 0.05 }, PRIOR_N = 300;
  function learn(rated, { priorN = PRIOR_N } = {}) {
    const sums = FEATURES.map(() => ({ on: 0, gap: 0 }));
    let all = 0, gapAll = 0;
    for (let i = 0; i < rated.length; i++) for (let j = i + 1; j < rated.length; j++) {
      const x = features(rated[i], rated[j]), g = Math.abs(rated[i].rating - rated[j].rating);
      all++; gapAll += g;
      for (let k = 0; k < x.length; k++) if (x[k] >= 0.5) { sums[k].on++; sums[k].gap += g; }
    }
    const base = all ? gapAll / all : 0, w = {}, table = [];
    // Light weights (Sathvik, Dec 21): until there's a lot of evidence, every kind of link starts at the same default
    // weight, and a person's ratings only pull a weight away from it in proportion to how many films back it up.
    // With 50 rated films the default still carries ~86%; with 300, half; with 1,000, ~23%.
    const n = rated.length, keep = priorN / (n + priorN);
    FEATURES.forEach((f, k) => {
      const gap = sums[k].on ? sums[k].gap / sums[k].on : null;
      const learned = gap == null ? 0 : Math.max(0, base - gap) * sums[k].on / (sums[k].on + TRUST);
      w[f] = keep * PRIOR[f] + (1 - keep) * learned;
      table.push({ f, name: NAMES[f], pairs: sums[k].on, gap, learned, weight: w[f] });
    });
    return { w, base, pairs: all, table, keep };
  }

  const sim = (a, b, w) => { const x = features(a, b); let s = 0; FEATURES.forEach((f, k) => { s += w[f] * x[k]; }); return s; };

  // Predict a film's rating from its strongest links to films you rated; also count how strongly it links to
  // everything you've watched (habit). Returns the top links for the "why" line.
  function predict(c, watched, model, mean, { K = 20, shrink = 0.3 } = {}) {
    const links = []; let habit = 0;
    for (const f of watched) {
      const s = sim(c, f, model.w); if (s <= 0) continue;
      habit += s; if (f.rating > 0) links.push({ r: f, s });
    }
    links.sort((a, b) => b.s - a.s);
    const top = links.slice(0, K);
    let num = 0, den = 0; for (const { r, s } of top) { num += s * (r.rating - mean); den += s; }
    const dev = den ? num / (den + shrink) : 0;
    // For the "why" line, name strong links to films you liked; a link to a 2★ film explains nothing.
    const liked = top.filter(t => t.r.rating >= mean);
    return { pred: mean + dev, dev, habit, top: (liked.length ? liked : top).slice(0, 3) };
  }
  function linkWhy(c, r) {
    const x = features(c, r), parts = [];
    if (x[0]) parts.push('same director'); if (x[1]) parts.push('same language');
    if (x[4] >= 0.2) parts.push('shared topics'); else if (x[3] >= 0.5) parts.push('similar genres');
    if (!parts.length && x[2]) parts.push('same country');
    return parts.join(', ');
  }

  // For the drawing: how much two films have in common, counting rare things more than common ones. Both being detective
  // films says a lot; both being dramas, or both American and in English, says little. Rarity is measured in this
  // person's own films, so Telugu counts for more in a mostly English history, and less in a mostly Telugu one.
  // Predictions keep using sim(): on Sathvik's ratings this version predicted held-out films slightly worse.
  // Diary tags (Sathvik, Dec 28) count here and nowhere else: films you haven't seen have no tags, so they can't help rank
  // the 12. A tag arrives as a bare number (see readTags in profile.js), so a reason can say "a diary tag" but never which.
  const GENRE_MIN = 0.25;
  function linker(films, w) {
    const KINDS = ['dir', 'lang', 'cty', 'gen', 'top', 'tag'], n = Math.max(2, films.length), count = {};
    for (const d of KINDS) { count[d] = new Map(); for (const f of films) for (const v of f.S[d]) count[d].set(v, (count[d].get(v) || 0) + 1); }
    const rare = (d, v) => Math.log(n / (count[d].get(v) || 1)) / Math.log(n);   // 0 = every film has it, 1 = only one does
    const both = (d, a, b) => [...a.S[d]].filter(v => b.S[d].has(v)).sort((x, y) => rare(d, y) - rare(d, x));
    const rarest = (d, a, b) => { let m = 0; for (const v of a.S[d]) if (b.S[d].has(v)) m = Math.max(m, rare(d, v)); return m; };
    const overlap = (d, a, b) => {
      let i = 0, u = 0;
      for (const v of a.S[d]) { const r = rare(d, v); u += r; if (b.S[d].has(v)) i += r; }
      for (const v of b.S[d]) if (!a.S[d].has(v)) u += rare(d, v);
      return u ? i / u : 0;
    };
    const score = (a, b) => w.dir * rarest('dir', a, b) + w.lang * rarest('lang', a, b) + w.cty * rarest('cty', a, b)
      + w.gen * overlap('gen', a, b) + w.top * overlap('top', a, b) + w.yr / 2 * features(a, b)[5]
      + (w.tag || 0) * rarest('tag', a, b);
    const tagged = (a, b) => rarest('tag', a, b) > 0;
    // Something you could name as the reason: a diary tag, a director, a topic, a fair share of genres, or a language most of the films aren't in.
    const usual = (d, v) => count[d].get(v) > n / 2;
    const specific = (a, b) => tagged(a, b) || any(a.S.dir, b.S.dir) || any(a.S.top, b.S.top) || overlap('gen', a, b) >= GENRE_MIN || both('lang', a, b).some(v => !usual('lang', v));
    const list = v => v.length > 1 ? v.slice(0, -1).join(', ') + ' and ' + v[v.length - 1] : v[0];
    function reasons(a, b) {
      const dir = both('dir', a, b), gen = both('gen', a, b), top = both('top', a, b), lang = both('lang', a, b), cty = both('cty', a, b), out = [];
      if (tagged(a, b)) out.push('both have the same diary tag');
      if (dir.length) out.push('both directed by ' + list(dir.slice(0, 2)));
      if (gen.length) out.push('both ' + list(gen.slice(0, 3)));
      if (top.length) out.push('both about ' + list(top.slice(0, 2)));
      const l = lang.filter(v => !usual('lang', v)); if (l.length) out.push('both in ' + l[0].replace(/ language$/, ''));
      if (!out.length && (lang.length || cty.length)) out.push('only ' + (lang.length ? 'the same language' : 'the same country') + ' in common');
      return out.join('; ') || 'close in year';
    }
    return { score, specific, tagged, reasons };
  }

  const api = { FEATURES, NAMES, prep, features, learn, sim, predict, linkWhy, linker };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LBNet = api;
})(this);
