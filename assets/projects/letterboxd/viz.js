/* Letterboxd Recs: draw one person's film network.
   Dots are films (bigger = rated higher, colour = original language). Each film is joined to the few films it links
   to most strongly, using the same links the recommender learns from (network.js): same director, same language,
   same country, shared genres, shared topics, close in year. "Link films by" can switch to one kind of link.
   Plain SVG, no library. Layout is a small force simulation run once, seeded from the films, so the same history
   always draws the same picture. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    for (const k of kids) if (k != null) n.append(k);
    return n;
  };
  const MAX_NODES = 150, PER_NODE = 3;
  const LINKS = {
    learned: null,
    dir: { dir: 1 }, lang: { lang: 1 }, gen: { gen: 1, top: 1 }, yr: { yr: 1 },
  };
  const stars = r => r > 0 ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : 'not rated';
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }

  // Which films to draw: rated and liked films first (they carry the taste), highest first, up to MAX_NODES.
  function pickNodes(films) {
    return films.filter(f => f.fac).map(f => ({ f, key: (f.rating || 0) + (f.liked ? 0.75 : 0) + (f.rating ? 1 : 0) }))
      .sort((a, b) => b.key - a.key || (a.f.name < b.f.name ? -1 : 1)).slice(0, MAX_NODES).map(x => x.f);
  }

  function weights(linkBy, model) {
    if (linkBy !== 'learned') return { dir: 0, lang: 0, cty: 0, gen: 0, top: 0, yr: 0, ...LINKS[linkBy] };
    const w = { ...(model && model.w) };
    // Too few ratings to learn anything: weigh every link the same.
    if (!Object.values(w).some(v => v > 0)) return { dir: 1, lang: 1, cty: 0.5, gen: 1, top: 1, yr: 0.5 };
    return w;
  }

  // Keep each film's strongest few links. Ties (common with yes/no links) break toward films closer in year.
  function buildEdges(nodes, w) {
    const N = window.LBNet, seen = new Map();
    nodes.forEach((a, i) => {
      const cand = [];
      nodes.forEach((b, j) => { if (i === j) return; const s = N.sim(a, b, w); if (s > 1e-9) cand.push({ j, s, t: s + 1e-4 * N.features(a, b)[5] }); });
      cand.sort((x, y) => y.t - x.t);
      for (const c of cand.slice(0, PER_NODE)) { const k = i < c.j ? i + ',' + c.j : c.j + ',' + i; if (!seen.has(k)) seen.set(k, { a: Math.min(i, c.j), b: Math.max(i, c.j), s: c.s }); }
    });
    return [...seen.values()];
  }

  function layout(nodes, edges, W, H) {
    const P = nodes.map((f, i) => { const h = hash((f.qid || f.name) + i); return { x: W / 2 + (h - 0.5) * W * 0.8, y: H / 2 + (hash(String(h)) - 0.5) * H * 0.8, vx: 0, vy: 0 }; });
    const smax = Math.max(...edges.map(e => e.s), 1e-9), n = P.length;
    const k = Math.sqrt(W * H / Math.max(n, 1)) * 0.38;
    for (let it = 0; it < 320; it++) {
      const cool = 1 - it / 320;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let dx = P[i].x - P[j].x, dy = P[i].y - P[j].y, d2 = dx * dx + dy * dy + 0.01;
        if (d2 > 9 * k * k) continue;
        const f = k * k / d2 * 0.35; P[i].vx += dx * f; P[i].vy += dy * f; P[j].vx -= dx * f; P[j].vy -= dy * f;
      }
      for (const e of edges) {
        const A = P[e.a], B = P[e.b], dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        const f = (d - k * 0.6) / d * 0.09 * (0.5 + e.s / smax);
        A.vx += dx * f; A.vy += dy * f; B.vx -= dx * f; B.vy -= dy * f;
      }
      for (const p of P) {
        p.vx += (W / 2 - p.x) * 0.01; p.vy += (H / 2 - p.y) * 0.015;
        const v = Math.hypot(p.vx, p.vy), cap = 12 * cool + 0.5; if (v > cap) { p.vx *= cap / v; p.vy *= cap / v; }
        p.x = Math.min(W - 14, Math.max(14, p.x + p.vx)); p.y = Math.min(H - 14, Math.max(14, p.y + p.vy)); p.vx *= 0.5; p.vy *= 0.5;
      }
    }
    return P;
  }

  // Up to three languages get their own colour; everything else is "Other" in grey. Identity never rests on colour
  // alone: the legend names each, and the tooltip and the list below the picture spell it out.
  function languages(nodes) {
    const c = new Map(); nodes.forEach(f => { const l = f.fac.lang[0]; if (l) c.set(l, (c.get(l) || 0) + 1); });
    const top = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
    return { top, group: f => { const i = top.indexOf(f.fac.lang[0]); return i < 0 ? 3 : i; }, counts: c };
  }

  function draw(host, films, { model, linkBy = 'learned', who = 'you' } = {}) {
    const N = window.LBNet;
    host.replaceChildren();
    const nodes = pickNodes(films).map(N.prep);
    if (nodes.length < 3) { host.append(el('p', { class: 'note', text: 'Not enough matched films to draw a network yet.' })); return; }
    const w = weights(linkBy, model), edges = buildEdges(nodes, w);
    const W = 760, H = 520, P = layout(nodes, edges, W, H), L = languages(nodes);
    const smax = Math.max(...edges.map(e => e.s), 1e-9);
    const nbr = nodes.map(() => []); edges.forEach(e => { nbr[e.a].push(e); nbr[e.b].push(e); });

    const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'netsvg', role: 'img', 'aria-label': `Film network for ${who}: ${nodes.length} films and ${edges.length} links. The list below the picture names the strongest links.` });
    const eg = svg('g', { class: 'edges' }), ng = svg('g', { class: 'nodes' });
    const lines = edges.map(e => { const l = svg('line', { x1: P[e.a].x.toFixed(1), y1: P[e.a].y.toFixed(1), x2: P[e.b].x.toFixed(1), y2: P[e.b].y.toFixed(1), 'stroke-width': (1 + 1.5 * e.s / smax).toFixed(2) }); eg.append(l); return l; });
    const dots = nodes.map((f, i) => {
      const c = svg('circle', { cx: P[i].x.toFixed(1), cy: P[i].y.toFixed(1), r: (f.rating > 0 ? 3.5 + f.rating * 1.1 : 4).toFixed(1), class: 'g' + L.group(f) + (f.liked ? ' liked' : '') });
      c.dataset.i = i; ng.append(c); return c;
    });
    g.append(eg, ng);

    const tip = el('div', { class: 'nettip', role: 'status', hidden: '' });
    // Name the links a pair actually shares, strongest kinds first (for the weights in use).
    const why = (a, b) => {
      const x = N.features(a, b), on = [x[0], x[1], x[2], x[3] >= 0.3 ? x[3] : 0, x[4] > 0 ? x[4] : 0, x[5] >= 0.6 ? x[5] : 0];
      const parts = N.FEATURES.map((f, k) => ({ k, v: on[k] * (w[f] || 0) })).filter(p => p.v > 0).sort((p, q) => q.v - p.v).slice(0, 2).map(p => N.NAMES[N.FEATURES[p.k]]);
      return parts.join(', ') || 'weak link';
    };
    let pinned = -1;
    function focus(i) {
      g.classList.toggle('focus', i >= 0);
      dots.forEach(d => d.classList.remove('on', 'near')); lines.forEach(l => l.classList.remove('on'));
      if (i < 0) { tip.hidden = true; return; }
      dots[i].classList.add('on');
      for (const e of nbr[i]) { lines[edges.indexOf(e)].classList.add('on'); dots[e.a === i ? e.b : e.a].classList.add('near'); }
      const f = nodes[i], links = nbr[i].slice().sort((x, y) => y.s - x.s).slice(0, 3).map(e => { const o = nodes[e.a === i ? e.b : e.a]; return `${o.name} (${why(f, o)})`; });
      tip.replaceChildren(el('b', { text: `${f.name}${f.year ? ' (' + f.year + ')' : ''}` }),
        el('span', { text: `${stars(f.rating)}${f.liked ? ' · liked' : ''}` }),
        el('span', { text: [f.fac.dir.slice(0, 2).join(', '), f.fac.lang[0]].filter(Boolean).join(' · ') }),
        links.length ? el('span', { class: 'muted', text: 'Linked to ' + links.join('; ') }) : null);
      const box = g.getBoundingClientRect(), sx = box.width / W, x = P[i].x * sx, y = P[i].y * (box.height / H);
      tip.hidden = false; tip.style.left = Math.min(box.width - 240, Math.max(0, x + 12)) + 'px'; tip.style.top = (y + 12) + 'px';
    }
    ng.addEventListener('pointerover', e => { if (pinned < 0 && e.target.dataset.i) focus(+e.target.dataset.i); });
    ng.addEventListener('pointerout', () => { if (pinned < 0) focus(-1); });
    g.addEventListener('click', e => { const i = e.target.dataset && e.target.dataset.i; pinned = i != null && +i !== pinned ? +i : -1; focus(pinned); });

    const legend = el('ul', { class: 'netlegend', 'aria-label': 'Colour key' });
    L.top.forEach((l, i) => legend.append(el('li', {}, el('i', { class: 'g' + i }), `${l} (${L.counts.get(l)})`)));
    const other = nodes.filter(f => L.group(f) === 3).length;
    if (other) legend.append(el('li', {}, el('i', { class: 'g3' }), `Other languages (${other})`));
    legend.append(el('li', { class: 'muted', text: 'Bigger dot = rated higher. Hover or tap a film to see its links.' }));

    const wrap = el('div', { class: 'netwrap' }, g, tip);
    // The same links as a list, for screen readers and for anyone who'd rather read than hover.
    const top = edges.slice().sort((x, y) => y.s - x.s).slice(0, 25);
    const tb = el('table', { class: 'rules' }, el('thead', {}, el('tr', {}, el('th', { text: 'Film' }), el('th', { text: 'Linked to' }), el('th', { text: 'Because' }))));
    const body = el('tbody'); top.forEach(e => body.append(el('tr', {}, el('td', { text: nodes[e.a].name }), el('td', { text: nodes[e.b].name }), el('td', { text: why(nodes[e.a], nodes[e.b]) })))); tb.append(body);
    const shown = films.filter(f => f.fac).length > nodes.length ? `the ${nodes.length} films ${who === 'you' ? 'you' : 'they'} rated or liked most` : `all ${nodes.length} matched films`;
    host.append(el('p', { class: 'note', text: `Showing ${shown}, each joined to the ${PER_NODE} films it links to most strongly.` }), legend, wrap,
      el('details', {}, el('summary', { text: 'Strongest links as a list' }), tb));
  }

  window.LBViz = { draw, LINKS };
})();
