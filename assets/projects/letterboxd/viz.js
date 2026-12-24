/* Letterboxd Recs: draw one person's film network.
   Films are dots (bigger = rated higher). Each film is joined to the few films it links to most strongly, using the
   links the recommender learns from (network.js): same director, language or country, shared genres or topics,
   close in year. Louvain community detection then finds the clusters, and each cluster is named after what its
   films share most distinctively ("Trivikram Srinivas", "Japanese animation").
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
  const LINKS = { learned: null, dir: { dir: 1 }, lang: { lang: 1 }, gen: { gen: 1, top: 1 }, yr: { yr: 1 } };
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
  function weights(linkBy, model) {
    if (linkBy !== 'learned') return { dir: 0, lang: 0, cty: 0, gen: 0, top: 0, yr: 0, ...LINKS[linkBy] };
    const w = { ...(model && model.w) };
    if (!Object.values(w).some(v => v > 0)) return { dir: 1, lang: 1, cty: 0.5, gen: 1, top: 1, yr: 0.5 };
    return w;
  }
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

  // Name each cluster by what sets it apart from the rest of the picture (Sathvik, Dec 24: "why do I have both Drama
  // and Drama · David Fincher?"). Every feature a film has (genres, original language, decade, director, topic) is
  // scored by how common it is in the cluster times how much more common than outside it, so "drama", which is
  // everywhere, rarely wins. A name is the best genre plus the next most telling feature; if a bigger cluster already
  // took that name or that lead genre, more telling features are added until it reads differently.
  const count = (list, get) => { const m = new Map(); list.forEach(f => new Set(get(f)).forEach(v => m.set(v, (m.get(v) || 0) + 1))); return m; };
  const genres = f => f.fac.gen.map(g => g.replace(/ film$/, ''));
  const FEAT = [
    ['gen', genres],
    ['lang', f => f.fac.lang.slice(0, 1).map(l => l.replace(/ language$/, ''))],
    ['cty', f => (f.fac.cty || []).slice(0, 1)],
    ['dec', f => f.year ? [Math.floor(f.year / 10) * 10 + 's'] : []],
    ['dir', f => f.fac.dir.slice(0, 2)],
    ['top', f => f.fac.top || []],
  ];
  function features(members, all) {
    const inSet = new Set(members), rest = all.filter(f => !inSet.has(f)), out = [];
    for (const [kind, get] of FEAT) {
      const cin = count(members, get), cout = count(rest, get);
      for (const [v, n] of cin) {
        const share = n / members.length, other = ((cout.get(v) || 0) + 0.5) / (rest.length + 1), lift = share / other;
        // Minimum support: a genre or topic in a quarter of the cluster, a language in a third, a decade in half, a director 3+ films.
        const need = kind === 'dir' ? n >= 3 : kind === 'lang' || kind === 'cty' ? share >= 0.35 : kind === 'dec' ? share >= 0.4 : share >= 0.25;
        // Broad descriptors must really stand out: 1.4× as common as elsewhere (so "United States" doesn't tag every
        // cluster of a mostly-American history); genres and topics only need to lean that way.
        const minLift = kind === 'lang' || kind === 'cty' || kind === 'dec' ? 1.4 : 1.15;
        if (need && lift > minLift) out.push({ kind, v, score: share * Math.log(lift), n });
      }
    }
    // One genre can't repeat a word of another ("crime" and "crime thriller").
    return out.sort((a, b) => b.score - a.score);
  }
  const DEMONYM = { 'India': 'Indian', 'United States': 'American', 'United States of America': 'American', 'Japan': 'Japanese', 'South Korea': 'Korean',
    'United Kingdom': 'British', 'France': 'French', 'China': 'Chinese', "People's Republic of China": 'Chinese', 'Italy': 'Italian', 'Germany': 'German',
    'Spain': 'Spanish', 'Mexico': 'Mexican', 'Canada': 'Canadian', 'Hong Kong': 'Hong Kong', 'Australia': 'Australian', 'Brazil': 'Brazilian', 'Iran': 'Iranian',
    'Taiwan': 'Taiwanese', 'Sweden': 'Swedish', 'Denmark': 'Danish', 'Russia': 'Russian', 'Soviet Union': 'Soviet', 'Pakistan': 'Pakistani', 'Nigeria': 'Nigerian' };
  function label(parts) {
    const g = parts.filter(p => p.kind === 'gen' || p.kind === 'top').map(p => p.v);
    // Where the films are from: a language ("Telugu") or a country as an adjective ("Indian"); never both.
    const lang = parts.find(p => p.kind === 'lang'), cty = !lang && parts.find(p => p.kind === 'cty');
    const from = lang ? lang.v : cty && DEMONYM[cty.v] ? DEMONYM[cty.v] : null;
    const tail = parts.filter(p => (p.kind === 'cty' && !lang && !from) || p.kind === 'dec' || p.kind === 'dir').map(p => p.v);
    // No genre stands out: name it by where it's from ("Indian films") rather than "Mixed".
    let core = g.join(' & ') || (from ? 'films' : 'Mixed');
    core = from ? from + ' ' + core : core[0].toUpperCase() + core.slice(1);
    return [core, ...tail].join(' · ');
  }
  // When the links are one kind only (same director, same language, close in year), every cluster is defined by that
  // kind, so its name starts with it: "Trivikram Srinivas · action", "Telugu · drama", "2019–2023 · superhero".
  const KEY = { dir: f => f.fac.dir.slice(0, 2), lang: f => f.fac.lang.slice(0, 1).map(l => l.replace(/ language$/, '')) };
  function keyName(members, linkBy) {
    if (linkBy === 'yr') {
      const ys = members.map(f => f.year).filter(Boolean).sort((a, b) => a - b); if (!ys.length) return null;
      const lo = ys[Math.floor(ys.length * 0.1)], hi = ys[Math.floor(ys.length * 0.9)];
      return lo === hi ? String(lo) : `${lo}–${hi}`;
    }
    if (!KEY[linkBy]) return null;
    const top = [...count(members, KEY[linkBy])].sort((a, b) => b[1] - a[1])[0];
    return top ? top[0] : null;
  }
  function nameAll(clusters, nodes, linkBy) {
    const used = new Set(), leads = new Set();
    for (const cl of clusters) {
      if (!cl.big) continue;
      const members = cl.idx.map(i => nodes[i]), key = keyName(members, linkBy);
      if (key) {
        const g = features(members, nodes).filter(f => f.kind === 'gen' || f.kind === 'top').slice(0, 2).map(f => f.v);
        const base = key + (g.length ? ' · ' + g.join(' & ') : '');
        const extra = features(members, nodes).find(f => (f.kind === 'dec' || f.kind === 'cty' || (linkBy === 'dir' && f.kind === 'lang')) && f.v !== key);
        let name = base, n = 2; if (used.has(name) && extra) name = base + ' · ' + extra.v; while (used.has(name)) name = base + ' ' + n++;
        used.add(name); cl.name = name; cl.dir = linkBy === 'dir' ? key : ''; continue;
      }
      // Shortest name that says what the cluster is (Sathvik, Dec 24: "Family", not "Family · 2010s"). One descriptor;
      // a second only when the name would clash with a bigger cluster's. Descriptors are broad: genre, language,
      // country, decade (a director is too narrow).
      const all = features(members, nodes).filter(f => f.kind === 'gen' || f.kind === 'lang' || f.kind === 'cty' || f.kind === 'dec');
      // Where the films are from: country or language, never both. The country wins whenever it covers at least as many
      // films (an Indian cluster with Hindi, Telugu and Tamil films is "Indian", not "Hindi").
      const L = all.find(f => f.kind === 'lang'), Cc = all.find(f => f.kind === 'cty');
      const drop = L && Cc ? (Cc.n >= L.n ? L : Cc) : null;
      const fs = all.filter(f => f !== drop);
      const gens = fs.filter(f => f.kind === 'gen'), place = fs.find(f => f.kind === 'lang' || f.kind === 'cty');
      const overlaps = (a, b) => a.v.split(' ').some(w => b.v.split(' ').includes(w));
      // Lead: the most telling genre a bigger cluster hasn't already led with; where the films come from leads instead
      // when it describes the cluster much better than any genre.
      let lead = gens.find(g => !leads.has(g.v)) || null;
      if (place && !leads.has(place.v) && (!lead || place.score > 1.5 * lead.score)) lead = place;
      if (!lead) lead = gens[0] || place || fs[0] || null;
      const parts = lead ? [lead] : [];
      for (const f of fs) {
        if (parts.length && !used.has(label(parts))) break;
        if (parts.includes(f) || parts.some(p => p.kind === f.kind && f.kind !== 'gen')) continue;
        if (f.kind === 'gen' && parts.some(p => p.kind === 'gen' && overlaps(p, f))) continue;
        if ((f.kind === 'lang' || f.kind === 'cty') && parts.some(p => p.kind === 'lang' || p.kind === 'cty')) continue;
        parts.push(f);
      }
      let name = label(parts), n = 2;
      while (used.has(name)) name = label(parts) + ' ' + n++;
      used.add(name); if (lead) leads.add(lead.v);
      const dir = fs.find(f => f.kind === 'dir');
      cl.name = name; cl.dir = dir ? dir.v : '';
    }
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
    let edges = buildEdges(nodes, w);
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
    nodes.forEach((f, i) => g.addNode(String(i), { label: f.name, size: dotSize(f) * shrink * (pz ? 1.5 : 1), x: 0, y: 0, ...(pz ? { type: 'image' } : {}) }));
    edges.forEach(e => g.addEdge(String(e.a), String(e.b), { weight: e.s / smax }));
    const rand = rng(hash(nodes.map(f => f.qid || f.name).join('|') + linkBy));
    K.louvain.assign(g, { getEdgeWeight: 'weight', rng: rand, resolution: nodes.length > 400 ? 0.5 : 0.8 });
    const groups = new Map(); g.forEachNode((k, a) => { const c = a.community; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(+k); });
    const ranked = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
    const clusters = ranked.map(([c, idx], r) => { const big = r < NAMED && idx.length >= 3; return { c, idx, big, color: big ? COLORS[r] : OTHER, name: null, dir: '' }; });
    nameAll(clusters, nodes, linkBy);
    return { nodes, edges, alone, g, clusters, rand, pz, smax, w };
  }

  let live = null;   // the current sigma instance, killed on redraw
  function draw(host, films, { model, linkBy = 'learned', who = 'you', posters = false } = {}) {
    const K = window.LBGraphKit, N = window.LBNet;
    if (live) { live.kill(); live = null; }
    host.replaceChildren();
    if (!K) { host.append(el('p', { class: 'note', text: 'The network drawing didn’t load. Try reloading the page.' })); return; }
    const C = communities(films, { model, linkBy, posters });
    if (!C) { host.append(el('p', { class: 'note', text: 'Not enough matched films to draw a network yet.' })); return; }
    const { nodes, edges, alone, g, clusters, rand, pz, w } = C;
    const byC = new Map(clusters.map(c => [c.c, c]));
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
    const nNamed = clusters.filter(c => c.name).length;
    const stage = el('div', { class: 'netstage', role: 'img', 'aria-label': `Film network for ${who}: ${nodes.length} films in ${nNamed} named clusters. The list below the picture names the strongest links.` });
    const tip = el('div', { class: 'nettip', hidden: '' });
    const labels = el('div', { class: 'netclusters', 'aria-hidden': 'true' });
    const find = el('input', { type: 'search', class: 'netfind', placeholder: 'Find a film…', list: 'netfilms', 'aria-label': 'Find a film in the network' });
    const dl = el('datalist', { id: 'netfilms' }); nodes.forEach(f => dl.append(el('option', { value: f.name })));
    const zin = el('button', { type: 'button', class: 'netbtn', 'aria-label': 'Zoom in', text: '+' });
    const zout = el('button', { type: 'button', class: 'netbtn', 'aria-label': 'Zoom out', text: '−' });
    const zfit = el('button', { type: 'button', class: 'netbtn wide', text: 'Reset' });
    const tools = el('div', { class: 'nettools' }, find, dl, zin, zout, zfit);
    const legend = el('ul', { class: 'netlegend' });
    const wrap = el('div', { class: 'netwrap' }, stage, labels, tools, tip);

    // The same links as a list, for screen readers and for anyone who'd rather read than hover.
    const why = (a, b) => {
      const x = N.features(a, b), on = [x[0], x[1], x[2], x[3] >= 0.3 ? x[3] : 0, x[4] > 0 ? x[4] : 0, x[5] >= 0.6 ? x[5] : 0];
      const parts = N.FEATURES.map((f, k) => ({ k, v: on[k] * (w[f] || 0) })).filter(p => p.v > 0).sort((p, q) => q.v - p.v).slice(0, 2).map(p => N.NAMES[N.FEATURES[p.k]]);
      return parts.join(', ') || 'weak link';
    };
    const topE = edges.slice().sort((x, y) => y.s - x.s).slice(0, 25);
    const tb = el('table', { class: 'rules' }, el('thead', {}, el('tr', {}, el('th', { text: 'Film' }), el('th', { text: 'Linked to' }), el('th', { text: 'Because' }))));
    const body = el('tbody'); topE.forEach(e => body.append(el('tr', {}, el('td', { text: nodes[e.a].name }), el('td', { text: nodes[e.b].name }), el('td', { text: why(nodes[e.a], nodes[e.b]) })))); tb.append(body);
    const shown = `all ${nodes.length + alone} matched films` + (alone ? ` (${alone} with no strong link to the rest are left out)` : '');
    host.append(el('p', { class: 'note', text: `Showing ${shown}. Bigger dots are films ${who === 'you' ? 'you' : 'they'} rated higher, liked and rewatched more. Each film is joined to the ${PER_NODE} films it links to most strongly; colours are the clusters those links form, named after what their films share.` }),
      legend, wrap, el('details', {}, el('summary', { text: 'Strongest links as a list' }), tb));

    // Highlight state shared by hover, clicks, search and the legend
    let focusNode = null, focusCluster = null, pinned = false;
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
        if (focusCluster != null) return a.community === focusCluster ? { ...a, zIndex: 1 } : { ...a, color: DIM, label: '', zIndex: 0 };
        return a;
      },
      edgeReducer: (e, a) => {
        if (focusNode == null && focusCluster == null) return a;
        const [s1, t1] = g.extremities(e);
        if (focusNode != null) return s1 === focusNode || t1 === focusNode ? { ...a, color: hexA(INK, 0.8), size: a.size + 0.6, zIndex: 1 } : { ...a, hidden: true };
        return g.getNodeAttribute(s1, 'community') === focusCluster && g.getNodeAttribute(t1, 'community') === focusCluster ? a : { ...a, hidden: true };
      },
    });
    live = sig;
    if (pz) LBPoster.stream(nodes.map(f => f.qid).filter(Boolean), 'w185', (q, url) => {
      if (live !== sig) return;
      nodes.forEach((f, i) => { if (f.qid === q) g.setNodeAttribute(String(i), 'image', url); });
    });

    function showTip(k) {
      const f = nodes[+k], cl = byC.get(g.getNodeAttribute(k, 'community'));
      const links = g.edges(k).map(e => ({ o: +g.opposite(k, e), s: g.getEdgeAttribute(e, 'weight') })).sort((x, y) => y.s - x.s).slice(0, 3).map(x => `${nodes[x.o].name} (${why(f, nodes[x.o])})`);
      const img = g.getNodeAttribute(k, 'image');
      tip.classList.toggle('withposter', !!img);
      tip.replaceChildren(...[img ? el('img', { src: img, alt: '', class: 'tipposter' }) : null, el('b', { text: `${f.name}${f.year ? ' (' + f.year + ')' : ''}` }), el('span', { text: `${stars(f.rating)}${f.liked ? ' · liked' : ''}${f.rewatches ? ` · rewatched ${f.rewatches}×` : ''}` }),
        el('span', { text: [f.fac.dir.slice(0, 2).join(', '), (f.fac.lang[0] || '').replace(/ language$/, '')].filter(Boolean).join(' · ') }),
        cl && cl.name ? el('span', { class: 'muted', text: 'Cluster: ' + cl.name + (cl.dir && !cl.name.includes(cl.dir) ? ` (incl. ${cl.dir})` : '') }) : null,
        links.length ? el('span', { class: 'muted', text: 'Linked to ' + links.join('; ') }) : null].filter(Boolean));
      const p = sig.graphToViewport(g.getNodeAttributes(k)), W = stage.clientWidth;
      tip.style.left = Math.min(W - 250, Math.max(8, p.x + 14)) + 'px'; tip.style.top = Math.max(8, p.y + 14) + 'px'; tip.hidden = false;
    }
    function setFocus(k) {
      focusNode = k; nb.clear();
      if (k != null) { focusCluster = null; g.forEachNeighbor(k, n => nb.add(n)); showTip(k); } else tip.hidden = true;
      sig.refresh({ skipIndexation: true }); paintLegend();
    }
    sig.on('enterNode', ({ node }) => { if (!pinned) setFocus(node); stage.style.cursor = 'pointer'; });
    sig.on('leaveNode', () => { if (!pinned) setFocus(null); stage.style.cursor = ''; });
    sig.on('clickNode', ({ node }) => { pinned = !(pinned && focusNode === node); setFocus(pinned ? node : null); });
    sig.on('clickStage', () => { pinned = false; focusCluster = null; setFocus(null); });
    const cam = sig.getCamera();
    zin.onclick = () => cam.animatedZoom({ duration: 300 });
    zout.onclick = () => cam.animatedUnzoom({ duration: 300 });
    zfit.onclick = () => { pinned = false; focusCluster = null; setFocus(null); cam.animatedReset({ duration: 400 }); };
    find.addEventListener('change', () => {
      const i = nodes.findIndex(f => f.name.toLowerCase() === find.value.trim().toLowerCase()); if (i < 0) return;
      const k = String(i), d = sig.getNodeDisplayData(k); pinned = true; setFocus(k);
      cam.animate({ x: d.x, y: d.y, ratio: 0.35 }, { duration: 500 }).then(() => showTip(k));
    });

    // Cluster names float over the picture at each cluster's centre and follow the camera.
    const named = clusters.filter(c => c.name);
    const centre = named.map(cl => { let x = 0, y = 0; cl.idx.forEach(i => { const a = g.getNodeAttributes(String(i)); x += a.x; y += a.y; }); return { x: x / cl.idx.length, y: y / cl.idx.length }; });
    const tags = named.map(cl => { const t = el('span', { style: `--c:${cl.color}`, text: cl.name }); labels.append(t); return t; });
    const placeTags = () => named.forEach((cl, j) => {
      const p = sig.graphToViewport(centre[j]);
      tags[j].style.transform = `translate(${p.x.toFixed(0)}px, ${p.y.toFixed(0)}px) translate(-50%, -50%)`;
      tags[j].style.opacity = focusNode != null || (focusCluster != null && focusCluster !== cl.c) ? 0.12 : 1;
    });
    sig.on('afterRender', placeTags); placeTags();   // sigma's first render happens before this listener exists
    function paintLegend() {
      legend.replaceChildren();
      named.forEach(cl => {
        const on = focusCluster === cl.c;
        const b = el('button', { type: 'button', class: 'netchip' + (on ? ' on' : ''), 'aria-pressed': String(on), title: 'For example: ' + cl.idx.map(i => nodes[i]).sort((a, b) => dotSize(b) - dotSize(a)).slice(0, 3).map(f => f.name).join(', ') }, el('i', { style: `background:${cl.color}` }), `${cl.name} (${cl.idx.length})`);
        b.onclick = () => { pinned = false; focusNode = null; tip.hidden = true; focusCluster = on ? null : cl.c; sig.refresh({ skipIndexation: true }); paintLegend(); };
        legend.append(el('li', {}, b));
      });
      const rest = clusters.filter(c => !c.name).reduce((n, c) => n + c.idx.length, 0);
      if (rest) legend.append(el('li', { class: 'muted' }, el('i', { style: `background:${OTHER}` }), `Smaller clusters (${rest})`));
      // A name is a summary; the films say what a cluster really is. Show the best-loved few of the isolated cluster.
      const on = named.find(cl => cl.c === focusCluster);
      if (on) legend.append(el('li', { class: 'netexamples', text: `${on.name}, for example: ` + on.idx.map(i => nodes[i]).sort((a, b) => dotSize(b) - dotSize(a)).slice(0, 5).map(f => f.name).join(', ') }));
      legend.append(el('li', { class: 'muted', text: 'Bigger dot = more stars, liked, rewatched · hover or tap a film · click a cluster to isolate it' }));
    }
    paintLegend();
  }

  window.LBViz = { draw, LINKS, communities };
})();
