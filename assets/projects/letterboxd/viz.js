/* Letterboxd Recs: draw one person's film network.
   Films are dots (bigger = rated higher). Each film is joined to the few films it links to most strongly, using the
   links the recommender learns from (network.js): same director, language or country, shared genres or topics,
   close in year. The rarer the thing two films share, the more it counts here. Louvain community detection then finds the clusters, shown as colours (no names: Sathvik, Dec 24).
   Rendering: sigma.js (WebGL) + graphology, ForceAtlas2 layout, bundled in assets/vendor/graphkit.min.js (MIT).
   Everything is seeded from the films, so the same history always draws the same picture. */
(function () {
  'use strict';
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    for (const k of kids) if (k != null) n.append(k);
    return n;
  };
  const PER_NODE = 4, NAMED = 8;
  // Cluster colours: the validated categorical order, stepped for a dark surface. Past eight clusters, grey.
  const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'], OTHER = '#5d6470';
  const INK = '#e9ebee', DIM = '#2a2e35';
  const LINKS = { learned: null, dir: { dir: 1 }, lang: { lang: 1 }, gen: { gen: 1, top: 1 }, yr: { yr: 1 }, tag: { tag: 1 } };
  const stars = r => r > 0 ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : 'not rated';
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // sigma blends as if colours were premultiplied, so a translucent light colour comes out bright. Mix each
  // colour with the stage background instead and draw it opaque.
  const BG = [0x16, 0x19, 0x1e];
  const hexA = (hex, a) => '#' + [1, 3, 5].map((o, i) => Math.round(parseInt(hex.slice(o, o + 2), 16) * a + BG[i] * (1 - a)).toString(16).padStart(2, '0')).join('');

  // Every matched film is drawn (no cap, Sathvik Dec 23); size says how much it means to the person instead:
  // stars, plus a step for liking it, plus more for each rewatch (diary), so a 5★ liked film rewatched 3 times is biggest.
  const rw = f => Math.log2(1 + (f.rewatches || 0));
  const dotSize = f => 2 + 1.6 * (f.rating || 0) + (f.liked ? 1.8 : 0) + 2 * rw(f);
  function pickNodes(films) {
    return films.filter(f => f.fac).sort((a, b) => dotSize(b) - dotSize(a) || (a.name < b.name ? -1 : 1));
  }
  const usesLinker = linkBy => linkBy === 'learned' || linkBy === 'tag';
  function weights(linkBy, model) {
    if (linkBy !== 'learned') return { dir: 0, lang: 0, cty: 0, gen: 0, top: 0, yr: 0, tag: 0, ...LINKS[linkBy] };
    const w = { ...(model && model.w) };
    if (!Object.values(w).some(v => v > 0)) return { dir: 1, lang: 1, cty: 0.5, gen: 1, top: 1, yr: 0.5, tag: 1 };
    return { ...w, tag: w.dir };   // sharing a diary tag counts like sharing a director, scaled by how rare the tag is
  }
  // For the usual drawing a film keeps its strongest link, plus up to three more that have a nameable reason, so films
  // aren't joined just for being American, in English and a few years apart. If none of the four shares its diary tag but
  // another film does, that film takes the last place, so a tag always shows up as a link.
  function buildEdges(nodes, w, linkBy) {
    const N = window.LBNet, L = usesLinker(linkBy) ? N.linker(nodes, w) : null, seen = new Map();
    nodes.forEach((a, i) => {
      const cand = [];
      nodes.forEach((b, j) => { if (i === j) return; const s = L ? L.score(a, b) : N.sim(a, b, w); if (s > 1e-9) cand.push({ j, s, t: s + 1e-4 * N.features(a, b)[5] }); });
      cand.sort((x, y) => y.t - x.t);
      const keep = []; for (const c of cand) { if (keep.length >= PER_NODE) break; if (!keep.length || !L || L.specific(a, nodes[c.j])) keep.push(c); }
      if (L && keep.length && !keep.some(c => L.tagged(a, nodes[c.j]))) { const t = cand.find(c => L.tagged(a, nodes[c.j])); if (t) { if (keep.length >= PER_NODE) keep.pop(); keep.push(t); } }
      for (const c of keep) { const k = i < c.j ? i + ',' + c.j : c.j + ',' + i; if (!seen.has(k)) seen.set(k, { a: Math.min(i, c.j), b: Math.max(i, c.j), s: c.s }); }
    });
    return [...seen.values()];
  }

  let memo = null;   // the last result, so the Top 4 and the drawing don't each find the same clusters
  function communities(films, { model, linkBy = 'learned', posters = false } = {}) {
    if (memo && memo.films === films && memo.model === model && memo.linkBy === linkBy && memo.posters === posters) return memo.out;
    const out = findCommunities(films, { model, linkBy, posters });
    memo = { films, model, linkBy, posters, out }; return out;
  }
  function findCommunities(films, { model, linkBy, posters }) {
    const K = window.LBGraphKit, N = window.LBNet;
    const nodes = pickNodes(films).map(N.prep);   // trimmed below to films with links
    if (nodes.length < 3) return null;
    const w = weights(linkBy, model);
    let edges = buildEdges(nodes, w, linkBy);
    // Films with no link to any other drawn film would float alone; leave them out and say how many.
    const linked = new Set(); edges.forEach(e => { linked.add(e.a); linked.add(e.b); });
    const alone = nodes.length - linked.size;
    if (alone) { const keep = nodes.map((f, i) => linked.has(i) ? i : -1).filter(i => i >= 0), re = new Map(keep.map((o, n) => [o, n]));
      edges = edges.map(e => ({ ...e, a: re.get(e.a), b: re.get(e.b) })); nodes.splice(0, nodes.length, ...keep.map(i => nodes[i])); }
    const smax = Math.max(...edges.map(e => e.s), 1e-9);

    // Graph + communities
    const g = new K.Graph({ type: 'undirected' });
    // With posters on, every dot is an image node (its cluster colour shows until the poster arrives, then as a ring).
    const pz = posters && window.LBPoster && LBPoster.on() && K.createNodeImageProgram;
    // Big histories: smaller dots overall (relative sizes kept), so 900 films don't cover each other.
    const shrink = Math.min(1, Math.max(0.45, Math.sqrt(220 / nodes.length)));
    // Unrated films: the smaller of the median and mean size of the rated films drawn (Sathvik, Dec 24), so they sit
    // in the middle of the range instead of looking like the films you liked least.
    const rs = nodes.filter(f => f.rating > 0).map(dotSize).sort((a, b) => a - b);
    const mid = rs.length ? Math.min(rs[rs.length >> 1], rs.reduce((t, x) => t + x, 0) / rs.length) : dotSize({});
    const sizeOf = f => f.rating > 0 ? dotSize(f) : mid;
    nodes.forEach((f, i) => g.addNode(String(i), { label: f.name, size: sizeOf(f) * shrink * (pz ? 1.5 : 1), x: 0, y: 0, ...(pz ? { type: 'image' } : {}) }));
    edges.forEach(e => g.addEdge(String(e.a), String(e.b), { weight: e.s / smax }));
    const rand = rng(hash(nodes.map(f => f.qid || f.name).join('|') + linkBy));
    K.louvain.assign(g, { getEdgeWeight: 'weight', rng: rand, resolution: nodes.length > 400 ? 0.5 : 0.8 });
    const groups = new Map(); g.forEachNode((k, a) => { const c = a.community; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(+k); });
    const ranked = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
    // Cluster names were dropped (Sathvik, Dec 24): colours alone show which films link closely.
    const clusters = ranked.map(([c, idx], r) => { const big = r < NAMED && idx.length >= 3; return { c, idx, color: big ? COLORS[r] : OTHER }; });
    return { nodes, edges, alone, g, clusters, rand, pz, smax, w };
  }

  let live = null;   // the current sigma instance, killed on redraw
  function draw(host, films, { model, linkBy = 'learned', who = 'you', posters = false } = {}) {
    const K = window.LBGraphKit, N = window.LBNet;
    if (live) { live.kill(); live = null; document.documentElement.classList.remove('netfull'); }
    host.replaceChildren();
    if (!K) { host.append(el('p', { class: 'note', text: 'The network drawing didn’t load. Try reloading the page.' })); return; }
    const C = communities(films, { model, linkBy, posters });
    if (!C) { host.append(el('p', { class: 'note', text: 'Not enough matched films to draw a network yet.' })); return; }
    const { nodes, edges, alone, g, clusters, rand, pz, w } = C;
    // Start each cluster in its own slice of a circle, so ForceAtlas2 settles them apart.
    clusters.forEach((cl, r) => {
      const ang = (r / clusters.length) * Math.PI * 2, R = 100;
      cl.idx.forEach(i => g.mergeNodeAttributes(String(i), { x: Math.cos(ang) * R + (rand() - 0.5) * 40, y: Math.sin(ang) * R + (rand() - 0.5) * 40, color: cl.color }));
    });
    // Layout weight: links inside a cluster pull 4× harder than links between clusters, so clusters read as islands.
    g.forEachEdge((e, a, s1, t1, sa, ta) => g.setEdgeAttribute(e, 'lw', a.weight * (sa.community === ta.community ? 4 : 0.35)));
    const fs = K.forceAtlas2.inferSettings(g);
    K.forceAtlas2.assign(g, { iterations: nodes.length > 400 ? 300 : 700, getEdgeWeight: 'lw', settings: { ...fs, gravity: 0.6, scalingRatio: 12, barnesHutOptimize: nodes.length > 400, linLogMode: true, outboundAttractionDistribution: true } });
    K.noverlap.assign(g, { maxIterations: 120, settings: { margin: 2, ratio: 1.15 } });
    g.forEachEdge((e, a, s1, t1, sa, ta) => g.mergeEdgeAttributes(e, sa.community === ta.community
      ? { color: hexA(sa.color, 0.5), size: 0.6 + 1.4 * a.weight } : { color: hexA('#9aa1ab', 0.12), size: 0.4 }));

    // Stage
    const stage = el('div', { class: 'netstage', role: 'img', 'aria-label': `Film network for ${who}: ${nodes.length} films. The list below the picture names the strongest links.` });
    const tip = el('div', { class: 'nettip', hidden: '' });
    const find = el('input', { type: 'search', class: 'netfind', placeholder: 'Find a film…', list: 'netfilms', 'aria-label': 'Find a film in the network' });
    const dl = el('datalist', { id: 'netfilms' }); nodes.forEach(f => dl.append(el('option', { value: f.name })));
    const zin = el('button', { type: 'button', class: 'netbtn', 'aria-label': 'Zoom in', text: '+' });
    const zout = el('button', { type: 'button', class: 'netbtn', 'aria-label': 'Zoom out', text: '−' });
    const zfit = el('button', { type: 'button', class: 'netbtn wide', text: 'Reset' });
    const zfull = el('button', { type: 'button', class: 'netbtn wide', text: 'Full screen' });
    const tools = el('div', { class: 'nettools' }, find, dl, zin, zout, zfit, zfull);
    const wrap = el('div', { class: 'netwrap' }, stage, tools, tip);

    // The same links as a list, for screen readers and for anyone who'd rather read than hover.
    const L = usesLinker(linkBy) ? N.linker(nodes, w) : null;
    const why = (a, b) => {
      if (L) return L.reasons(a, b);
      const x = N.features(a, b), on = [x[0], x[1], x[2], x[3] >= 0.3 ? x[3] : 0, x[4] > 0 ? x[4] : 0, x[5] >= 0.6 ? x[5] : 0];
      const parts = N.FEATURES.map((f, k) => ({ k, v: on[k] * (w[f] || 0) })).filter(p => p.v > 0).sort((p, q) => q.v - p.v).slice(0, 2).map(p => N.NAMES[N.FEATURES[p.k]]);
      return parts.join(', ') || 'weak link';
    };
    // With a film clicked, the list shows that film's links and the reason for each; otherwise the strongest of all.
    const byStrength = edges.slice().sort((x, y) => y.s - x.s);
    const tb = el('table', { class: 'rules' }, el('thead', {}, el('tr', {}, el('th', { text: 'Film' }), el('th', { text: 'Linked to' }), el('th', { text: 'Because' }))));
    const body = el('tbody'), listTitle = el('summary'), linkList = el('details', { class: 'netlinks' }, listTitle, tb); tb.append(body);
    function listLinks(k) {
      const i = k == null ? -1 : +k, own = i < 0 ? byStrength.slice(0, 25) : byStrength.filter(e => e.a === i || e.b === i);
      body.replaceChildren(...own.map(e => { const a = e.b === i ? e.b : e.a, b = a === e.a ? e.b : e.a;
        return el('tr', {}, el('td', { text: nodes[a].name }), el('td', { text: nodes[b].name }), el('td', { text: why(nodes[a], nodes[b]) })); }));
      listTitle.textContent = i < 0 ? 'Strongest links as a list' : `Why ${nodes[i].name} links to these films`;
      linkList.open = i >= 0;
    }
    listLinks(null);
    const count = `${nodes.length} films` + (alone ? ` (${alone} more ${linkBy === 'tag' ? 'don’t share a diary tag with another film' : 'had no strong link'}, so they’re left out)` : '');
    host.append(el('p', { class: 'note', text: `${count}. Bigger dots are the ones ${who === 'you' ? 'you' : 'they'} rated higher, liked or rewatched. Point at a film to see what it’s about. Click one to keep it open and list its links, with reasons, under the picture.` }),
      wrap, linkList);

    // In the page the layout keeps its natural round shape. In full screen it's stretched to fill the screen; that only
    // ever spreads films apart, so nothing starts to overlap.
    const pos = new Map(); g.forEachNode((k, a) => pos.set(k, [a.x, a.y]));
    const span = i => { let lo = Infinity, hi = -Infinity; for (const p of pos.values()) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return hi - lo || 1; };
    function shape(fill) {
      const fit = fill ? (wrap.clientWidth / (wrap.clientHeight || 1) || 1) / (span(0) / span(1)) : 1;
      const sx = Math.min(2.4, Math.max(1, fit)), sy = Math.min(2.4, Math.max(1, 1 / fit));
      g.updateEachNodeAttributes((k, a) => ({ ...a, x: pos.get(k)[0] * sx, y: pos.get(k)[1] * sy }));
    }

    // Highlight state shared by hover, clicks and search
    let focusNode = null, pinned = null, hoverT = 0, synT = 0;
    const nb = new Set();
    const sig = new K.Sigma(g, stage, {
      defaultEdgeType: 'curve', edgeProgramClasses: { curve: K.EdgeCurveProgram },
      nodeProgramClasses: pz ? { image: K.createNodeImageProgram({ padding: 0.1, size: { mode: 'max', value: 185 }, objectFit: 'cover' }) } : {},
      labelColor: { color: INK }, labelSize: 12, labelWeight: '500', labelFont: 'Inter, system-ui, sans-serif',
      labelDensity: 0.35, labelGridCellSize: 130, labelRenderedSizeThreshold: 10, zIndex: true, minCameraRatio: 0.08, maxCameraRatio: 3,
      defaultDrawNodeHover: (ctx, d, st) => {
        const size = st.labelSize; ctx.font = `${st.labelWeight} ${size}px ${st.labelFont}`;
        const tw = ctx.measureText(d.label).width, x = d.x + d.size + 4, y = d.y;
        ctx.fillStyle = 'rgba(18,20,24,.92)'; ctx.beginPath(); (ctx.roundRect ? ctx.roundRect(x - 4, y - size / 2 - 5, tw + 10, size + 10, 6) : ctx.rect(x - 4, y - size / 2 - 5, tw + 10, size + 10)); ctx.fill();
        ctx.beginPath(); ctx.arc(d.x, d.y, d.size + 3, 0, Math.PI * 2); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = INK; ctx.fillText(d.label, x + 1, y + size / 3);
      },
      nodeReducer: (k, a) => {
        if (focusNode != null) { if (k === focusNode) return { ...a, highlighted: true, zIndex: 2 }; if (nb.has(k)) return { ...a, zIndex: 1, forceLabel: true }; return { ...a, color: DIM, label: '', zIndex: 0 }; }
        return a;
      },
      edgeReducer: (e, a) => {
        if (focusNode == null) return a;
        const [s1, t1] = g.extremities(e);
        return s1 === focusNode || t1 === focusNode ? { ...a, color: hexA(INK, 0.8), size: a.size + 0.6, zIndex: 1 } : { ...a, hidden: true };
      },
    });
    live = sig;
    if (window.LBSynopsis) LBSynopsis.prepare(nodes.map(f => f.qid));
    if (pz) LBPoster.stream(nodes.map(f => f.qid).filter(Boolean), 'w185', (q, url) => {
      if (live !== sig) return;
      nodes.forEach((f, i) => { if (f.qid === q) g.setNodeAttribute(String(i), 'image', url); });
    });

    // The film card: what it is and what it's about. Why films link is in the list under the picture.
    const plain = (v, re) => v.slice(0, 3).map(x => x.replace(re, '')).join(', ');
    function placeTip() {
      if (tip.hidden || focusNode == null) return;
      const p = sig.graphToViewport(g.getNodeAttributes(focusNode)), W = stage.clientWidth, H = stage.clientHeight, w0 = tip.offsetWidth, h0 = tip.offsetHeight;
      const x = p.x + 18 + w0 > W ? p.x - 18 - w0 : p.x + 18;
      tip.style.left = Math.min(W - w0 - 8, Math.max(8, x)) + 'px'; tip.style.top = Math.min(H - h0 - 8, Math.max(8, p.y - 20)) + 'px';
    }
    function showTip(k) {
      const f = nodes[+k], img = g.getNodeAttribute(k, 'image');
      const writers = (f.fac.wri || []).filter(x => !f.fac.dir.includes(x));
      const facts = [f.fac.dir.length ? 'Directed by ' + f.fac.dir.slice(0, 2).join(' and ') : '',
        writers.length ? 'Written by ' + writers.slice(0, 2).join(' and ') : '', plain(f.fac.gen, / film$/),
        [plain(f.fac.lang, / language$/), plain(f.fac.cty, /^$/)].filter(Boolean).join(' · ')].filter(Boolean);
      const syn = el('p', { class: 'syn' });
      tip.classList.toggle('withposter', !!img); tip.classList.toggle('pinned', pinned === k);
      tip.replaceChildren(...[img ? el('img', { src: img, alt: '', class: 'tipposter' }) : null, el('b', { text: `${f.name}${f.year ? ' (' + f.year + ')' : ''}` }),
        el('span', { text: `${stars(f.rating)}${f.liked ? ' · liked' : ''}${f.rewatches ? ` · rewatched ${f.rewatches}×` : ''}` }),
        ...facts.map(t => el('span', { class: 'muted', text: t })), syn].filter(Boolean));
      tip.hidden = false; placeTip();
      // Wait a moment before looking up a synopsis, so sweeping the mouse across the picture doesn't fetch 50 of them.
      clearTimeout(synT);
      if (window.LBSynopsis && f.qid) synT = setTimeout(() => LBSynopsis.get(f.qid).then(r => {
        if (!r || live !== sig || focusNode !== k) return;
        syn.replaceChildren(r.text + ' ', el('a', { href: r.url, target: '_blank', rel: 'noopener', text: 'Wikipedia' })); placeTip();
      }).catch(() => { /* no synopsis right now: the card still has the details */ }), pinned === k ? 0 : 250);
    }
    function setFocus(k) {
      focusNode = k; nb.clear();
      if (k != null) { g.forEachNeighbor(k, n => nb.add(n)); showTip(k); } else { clearTimeout(synT); tip.hidden = true; }
      sig.refresh({ skipIndexation: true });
    }
    // Hovering always previews a film. With one pinned, leaving the preview goes back to the pinned film; the short
    // delay lets the mouse cross other dots on its way to the pinned card.
    sig.on('enterNode', ({ node }) => { clearTimeout(hoverT); hoverT = setTimeout(() => setFocus(node), pinned == null ? 0 : 150); stage.style.cursor = 'pointer'; });
    sig.on('leaveNode', () => { clearTimeout(hoverT); if (focusNode !== pinned) setFocus(pinned); stage.style.cursor = ''; });
    sig.on('clickNode', ({ node }) => { clearTimeout(hoverT); pinned = pinned === node ? null : node; setFocus(pinned); listLinks(pinned); });
    sig.on('clickStage', () => { pinned = null; setFocus(null); listLinks(null); });
    sig.on('afterRender', placeTip);
    const cam = sig.getCamera();
    zin.onclick = () => cam.animatedZoom({ duration: 300 });
    zout.onclick = () => cam.animatedUnzoom({ duration: 300 });
    zfit.onclick = () => { pinned = null; setFocus(null); listLinks(null); cam.animatedReset({ duration: 400 }); };
    find.addEventListener('change', () => {
      const i = nodes.findIndex(f => f.name.toLowerCase() === find.value.trim().toLowerCase()); if (i < 0) return;
      const k = String(i), d = sig.getNodeDisplayData(k); pinned = k; setFocus(k); listLinks(k);
      cam.animate({ x: d.x, y: d.y, ratio: 0.35 }, { duration: 500 });
    });

    // Full screen, with a plain CSS version where the browser has no full-screen mode for elements (iPhones).
    const isFull = () => document.fullscreenElement === wrap || wrap.classList.contains('full');
    const synced = () => { zfull.textContent = isFull() ? 'Exit full screen' : 'Full screen'; if (live === sig) { shape(isFull()); sig.resize(); sig.refresh(); } };
    const cssFull = onNow => { wrap.classList.toggle('full', onNow); document.documentElement.classList.toggle('netfull', onNow); synced(); };
    zfull.onclick = () => {
      if (document.fullscreenElement === wrap) document.exitFullscreen();
      else if (wrap.classList.contains('full')) cssFull(false);
      else if (wrap.requestFullscreen) wrap.requestFullscreen().catch(() => cssFull(true));
      else cssFull(true);
    };
    wrap.addEventListener('fullscreenchange', synced);
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && wrap.classList.contains('full')) cssFull(false); });
    // Plain scrolling over the picture keeps moving the page. Zoom with + and −, a pinch,
    // or Ctrl/⌘ and scroll; in full screen, scrolling zooms.
    wrap.addEventListener('wheel', e => { if (!isFull() && !e.ctrlKey && !e.metaKey) e.stopPropagation(); }, { capture: true });
  }

  window.LBViz = { draw, LINKS, communities };
})();
