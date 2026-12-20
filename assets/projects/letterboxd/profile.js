/* Letterboxd Recs: drop your export, see your taste profile and which minimums you unlock.
   Everything runs in this browser tab. The only network calls are title lookups to Wikidata (title + year only).
   Files you leave unchecked are never opened; inside a zip they are never even decompressed. */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    for (const k of kids) if (k != null) n.append(k);
    return n;
  };
  const root = $('#try'); if (!root) return;

  /* ---------- Which files we read ---------- */
  const USED = [
    { path: 'watched.csv', label: 'Watched films', use: 'Every film you’ve logged. This is the core of the profile.', on: true },
    { path: 'ratings.csv', label: 'Ratings', use: 'Your stars, so the profile knows what you love, not just what you watched.', on: true },
    { path: 'likes/films.csv', label: 'Liked films', use: 'Films you hearted.', on: true },
    { path: 'diary.csv', label: 'Diary', use: 'Watch dates, for your pace by year and rewatches. Only the dates are read; tags and notes are skipped.', on: false },
  ];
  const NEVER = ['reviews.csv', 'comments.csv', 'profile.csv', 'watchlist.csv', 'likes/reviews.csv', 'likes/lists.csv', 'lists/', 'deleted/', 'orphaned/'];
  const canon = p => {
    p = p.replace(/\\/g, '/').toLowerCase();
    if (/(^|\/)(deleted|orphaned)\//.test(p)) return null;   // deleted/diary.csv is not your diary
    for (const f of USED) if (p === f.path || p.endsWith('/' + f.path)) return f.path;
    if (p.endsWith('/films.csv') || p === 'films.csv') return p.includes('likes') ? 'likes/films.csv' : null;
    return null;
  };

  /* ---------- Minimal zip reader (no library): list entries, inflate only what's asked for ---------- */
  async function zipEntries(file) {
    const buf = new DataView(await file.arrayBuffer());
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (buf.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('That file doesn’t look like a zip.');
    const n = buf.getUint16(eocd + 10, true); let p = buf.getUint32(eocd + 16, true);
    const out = []; const dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      if (buf.getUint32(p, true) !== 0x02014b50) break;
      const method = buf.getUint16(p + 10, true), csize = buf.getUint32(p + 20, true);
      const nl = buf.getUint16(p + 28, true), xl = buf.getUint16(p + 30, true), cl = buf.getUint16(p + 32, true);
      const off = buf.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf.buffer, p + 46, nl));
      out.push({ name, read: async () => {
        const lnl = buf.getUint16(off + 26, true), lxl = buf.getUint16(off + 28, true);
        const data = new Uint8Array(buf.buffer, off + 30 + lnl + lxl, csize);
        if (method === 0) return dec.decode(data);
        if (method !== 8) throw new Error('Unsupported zip compression in ' + name);
        const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return await new Response(ds).text();
      } });
      p += 46 + nl + xl + cl;
    }
    return out;
  }

  /* ---------- CSV ---------- */
  function parseCSV(t) {
    const rows = []; let r = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; } else if (c !== '\r') f += c;
    }
    if (f || r.length) { r.push(f); rows.push(r); }
    const h = rows.shift() || [];
    return rows.filter(x => x.length > 1).map(x => Object.fromEntries(h.map((k, i) => [k, x[i] || ''])));
  }

  /* ---------- Collect dropped things ---------- */
  let sources = new Map();   // canonical path -> async () => text
  let seen = [];             // every name we saw, for the "never opened" list
  async function walkEntry(entry, prefix = '') {
    if (entry.isFile) return [await new Promise((res, rej) => entry.file(f => res({ f, path: prefix + entry.name }), rej))];
    const reader = entry.createReader(); let all = [], batch;
    do { batch = await new Promise((res, rej) => reader.readEntries(res, rej)); all = all.concat(batch); } while (batch.length);
    return (await Promise.all(all.map(e => walkEntry(e, prefix + entry.name + '/')))).flat();
  }
  async function take(files) {
    sources = new Map(); seen = [];
    for (const { f, path } of files) {
      if (/\.zip$/i.test(f.name)) {
        for (const e of await zipEntries(f)) { seen.push(e.name); const c = canon(e.name); if (c) sources.set(c, e.read); }
      } else if (/\.csv$/i.test(f.name)) {
        seen.push(path); const c = canon(path) || canon(f.name); if (c) sources.set(c, () => f.text());
      }
    }
    showChoices();
  }

  const drop = $('#drop'), pick = $('#pick'), pickDir = $('#pick-dir'), status = $('#try-status');
  const say = (msg, bad) => { status.textContent = msg; status.classList.toggle('bad', !!bad); };
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', async e => {
    e.preventDefault();
    try {
      const items = [...(e.dataTransfer.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
      const files = items.length ? (await Promise.all(items.map(x => walkEntry(x)))).flat()
        : [...e.dataTransfer.files].map(f => ({ f, path: f.name }));
      await take(files);
    } catch (err) { say(err.message, true); }
  });
  const fromInput = inp => inp.addEventListener('change', () => take([...inp.files].map(f => ({ f, path: f.webkitRelativePath || f.name }))).catch(err => say(err.message, true)));
  fromInput(pick); fromInput(pickDir);

  /* ---------- Step 2: choose files ---------- */
  function showChoices() {
    const box = $('#choose'); box.replaceChildren(); $('#results').replaceChildren();
    const found = USED.filter(f => sources.has(f.path));
    if (!found.some(f => f.path === 'watched.csv' || f.path === 'ratings.csv')) {
      say('I couldn’t find watched.csv or ratings.csv in what you dropped. Those are the two files this needs.', true); box.hidden = true; return;
    }
    say('');
    const list = el('ul', { class: 'filepick' });
    for (const f of USED) {
      const has = sources.has(f.path);
      const id = 'use-' + f.path.replace(/\W/g, '-');
      const cb = el('input', { type: 'checkbox', id, 'data-path': f.path });
      cb.checked = has && f.on; cb.disabled = !has;
      list.append(el('li', {}, cb, el('label', { for: id }, el('b', { text: f.label }), el('code', { text: f.path }), el('span', { text: has ? f.use : 'Not in what you dropped.' }))));
    }
    const never = [...new Set(seen.filter(n => !canon(n) && /\.csv$/i.test(n)).map(n => n.replace(/^.*?((deleted|orphaned|lists|likes)\/)?([^/]+)$/i, (m, a, b, c) => (a || '') + c)))];
    box.append(el('h3', { text: 'Choose what this reads' }), list);
    if (never.length) box.append(el('p', { class: 'never' }, el('b', { text: 'Never opened: ' }), never.join(', ') + '. Reviews, comments, deleted items, your profile and your lists aren’t needed, so they stay closed.'));
    const go = el('button', { type: 'button', class: 'btn', text: 'Build my profile' });
    go.addEventListener('click', run);
    box.append(go); box.hidden = false;
  }

  /* ---------- Step 3: analyze ---------- */
  const fmt = new Intl.NumberFormat('en-US');
  const pct = x => (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%';
  const yearsBucket = y => y >= 2025 ? '2025–26' : y >= 2020 ? '2020–24' : y >= 2010 ? '2010s' : y >= 2000 ? '2000s' : 'Before 2000';

  function bars(rows, { max, label = r => r.k, value = r => r.n, note = () => '', aria }) {
    const m = max || Math.max(...rows.map(value), 1);
    const ul = el('ul', { class: 'hbars', 'aria-label': aria || '' });
    for (const r of rows) {
      const li = el('li', { title: `${label(r)}: ${value(r)}${note(r) ? ' · ' + note(r) : ''}` },
        el('span', { class: 'k', text: label(r) }),
        el('span', { class: 'track' }, el('i', { style: `width:${(value(r) / m * 100).toFixed(1)}%` })),
        el('span', { class: 'v', text: fmt.format(value(r)) + (note(r) ? ' · ' + note(r) : '') }));
      if (r.top) li.classList.add('top');
      ul.append(li);
    }
    return ul;
  }
  const tile = (n, l) => el('div', { class: 'tile' }, el('b', { text: n }), el('span', { text: l }));

  async function run() {
    const chosen = [...document.querySelectorAll('#choose input:checked')].map(c => c.dataset.path);
    const data = {};
    for (const p of chosen) data[p] = parseCSV(await sources.get(p)());
    $('#choose').hidden = true;
    const out = $('#results'); out.replaceChildren();

    // Films = union of watched, ratings, likes (keyed by title|year)
    const films = new Map();
    const add = (r, extra) => { if (!r.Name) return; const k = `${r.Name}|${r.Year}`; films.set(k, { ...(films.get(k) || { name: r.Name, year: +r.Year }), ...extra }); };
    (data['watched.csv'] || []).forEach(r => add(r, {}));
    (data['ratings.csv'] || []).forEach(r => add(r, { rating: +r.Rating }));
    (data['likes/films.csv'] || []).forEach(r => add(r, { liked: true }));
    const all = [...films.values()], rated = all.filter(f => f.rating > 0);
    const mean = rated.length ? rated.reduce((s, f) => s + f.rating, 0) / rated.length : 0;

    const tiles = el('div', { class: 'tiles' }, tile(fmt.format(all.length), 'films logged'), tile(fmt.format(rated.length), 'rated'),
      tile(rated.length ? mean.toFixed(2) + '★' : '–', 'your average'), tile(fmt.format(all.filter(f => f.liked).length), 'liked'));
    const diary = data['diary.csv'];
    if (diary) tiles.append(tile(fmt.format(diary.filter(r => r.Rewatch === 'Yes').length), 'rewatches'));
    out.append(el('h3', { text: 'You, by the numbers' }), tiles);

    const grid = el('div', { class: 'two' });
    if (rated.length) {
      const steps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map(s => ({ k: s + '★', n: rated.filter(f => f.rating === s).length }));
      grid.append(el('div', {}, el('h4', { text: 'How you rate' }), bars(steps, { aria: 'Number of films at each star rating' })));
    }
    const dec = {}; all.forEach(f => { if (f.year) { const d = Math.floor(f.year / 10) * 10; dec[d] = (dec[d] || 0) + 1; } });
    grid.append(el('div', {}, el('h4', { text: 'Which decades you watch' }), bars(Object.keys(dec).sort().map(d => ({ k: d + 's', n: dec[d] })), { aria: 'Films by decade of release' })));
    if (diary) {
      const py = {}; diary.forEach(r => { const y = (r['Watched Date'] || r.Date || '').slice(0, 4); if (y >= '2000') py[y] = (py[y] || 0) + 1; });
      grid.append(el('div', {}, el('h4', { text: 'Diary entries per year' }), bars(Object.keys(py).sort().map(y => ({ k: y, n: py[y] })), { aria: 'Diary entries per year' })));
    }
    out.append(grid);

    // Wikidata
    const prog = el('div', { class: 'progress', role: 'status' }, el('span', { text: 'Matching your films to Wikidata…' }), el('progress', { max: 1, value: 0 }));
    out.append(el('h3', { text: 'Directors, languages and genres' }), prog);
    const cache = loadCache(); const need = all.filter(f => !(`${f.name}|${f.year}` in cache));
    const onP = p => { prog.firstChild.textContent = `${p.stage}… ${fmt.format(p.done)} of ${fmt.format(p.total)}`; prog.lastChild.value = p.total ? p.done / p.total : 0; };
    try {
      const m = await LBMatch.matchFilms(need, onP);
      for (const [k, v] of m) cache[k] = v ? v.qid : null;
      const ids = [...new Set(all.map(f => cache[`${f.name}|${f.year}`]).filter(Boolean))];
      const fac = await getFacets(ids, onP);
      saveCache(cache);
      prog.remove();
      for (const f of all) { const q = cache[`${f.name}|${f.year}`]; f.qid = q; f.fac = q ? fac.get(q) || { dir: [], lang: [], gen: [], cty: [] } : null; }
    } catch (err) { prog.firstChild.textContent = 'Wikidata didn’t answer: ' + err.message + '. Try again in a minute.'; return; }
    renderMinimums(out, all, mean, [...out.childNodes]);
  }

  /* ---------- Minimums ---------- */
  // Leader = how often you watch it × (how much you like it)². "Like" is your average rating there relative to your
  // overall average, pulled toward your overall average when you've rated only a few, so one 5★ doesn't crown a
  // director. Squared so enjoyment counts as much as habit: a language you watch slightly less but rate higher wins.
  function tally(films, dim, mean) {
    const t = new Map();
    for (const f of films) for (const v of new Set(f.fac[dim].map(x => dim === 'gen' ? x.replace(/ film$/, '') : x))) {
      const e = t.get(v) || { k: v, n: 0, sum: 0, r: 0 }; e.n++; if (f.rating > 0) { e.sum += f.rating; e.r++; } t.set(v, e);
    }
    const K = 5;
    return [...t.values()].map(e => ({ ...e, avg: e.r ? e.sum / e.r : null, score: e.n * Math.pow(((e.sum + K * mean) / (e.r + K)) / (mean || 1), 2) }));
  }
  function renderMinimums(out, all, mean, keep) {
    const matched = all.filter(f => f.fac), N = matched.length;
    // Coverage
    const cov = {}; all.forEach(f => { const b = yearsBucket(f.year); cov[b] = cov[b] || { n: 0, m: 0 }; cov[b].n++; if (f.fac) cov[b].m++; });
    const order = ['Before 2000', '2000s', '2010s', '2020–24', '2025–26'].filter(b => cov[b]);
    out.append(el('p', { class: 'cover' }, el('b', { text: `Matched ${fmt.format(N)} of ${fmt.format(all.length)} films (${pct(N / all.length)}). ` }),
      'By release years: ' + order.map(b => `${b} ${pct(cov[b].m / cov[b].n)}`).join(' · ') + '. Films that didn’t match still count for your slate; they just can’t count toward a minimum.'));

    const dirBar = Math.max(3, Math.ceil(all.length / 200));
    const checks = [
      { dim: 'dir', name: 'Directors', rule: `at least 3 directors you’ve watched ${dirBar}+ films by (the bar rises with how much you’ve logged)`,
        eligible: rows => rows.filter(r => r.n >= dirBar), unlocked: xs => xs.length >= 3 },
      { dim: 'lang', name: 'Languages', rule: 'at least 2 languages besides your most-watched one, each 5%+ of what you watch',
        eligible: (rows) => { const main = rows.slice().sort((a, b) => b.n - a.n)[0]; return rows.filter(r => r !== main && r.n / N >= 0.05).map(r => r); }, unlocked: xs => xs.length >= 2, main: true },
      { dim: 'gen', name: 'Genres', rule: 'at least 4 genres, each 10%+ of what you watch',
        eligible: rows => rows.filter(r => r.n / N >= 0.10), unlocked: xs => xs.length >= 4 },
    ];
    const wrap = el('div', { class: 'mins' });
    for (const c of checks) {
      const rows = tally(matched, c.dim, mean);
      const elig = c.eligible(rows).sort((a, b) => b.score - a.score);
      const ok = c.unlocked(elig);
      const main = c.main ? rows.slice().sort((a, b) => b.n - a.n)[0] : null;
      if (ok) elig[0].top = true;
      const card = el('div', { class: 'mincard' + (ok ? ' on' : '') },
        el('h4', {}, c.name + ' ', el('span', { class: 'badge', text: ok ? 'Unlocked' : 'Not unlocked' })),
        el('p', { class: 'rule', text: 'Needs ' + c.rule + '. You have ' + elig.length + '.' }));
      if (ok) card.append(el('p', { class: 'leadline' }, 'Leader: ', el('b', { text: elig[0].k }),
        `. If your top 12 leave it out, its best unseen film takes a seat${elig[1] ? `; next in line are ${elig.slice(1, 3).map(r => r.k).join(' and ')}` : ''}.`));
      if (main) card.append(el('p', { class: 'rule', text: `Most-watched: ${main.k} (${pct(main.n / N)}), which your best matches already cover.` }));
      const show = (ok ? elig : rows.sort((a, b) => b.score - a.score)).slice(0, 6);
      card.append(bars(show, { aria: c.name + ' ranked by how often you watch and how you rate', note: r => (r.avg ? r.avg.toFixed(2) + '★ avg' : 'unrated') + (c.dim === 'dir' ? '' : ` · ${pct(r.n / N)}`) }));
      wrap.append(card);
    }
    out.append(wrap);
    out.append(el('p', { class: 'note', text: 'Bars show how many of your films fall in each. The order is how often you watch it times how much you like it, squared, so enjoyment counts as much as habit. Genres come from Wikidata, which can list several per film, so shares add up past 100%.' }));

    const miss = all.filter(f => !f.fac);
    if (miss.length) {
      const ul = el('ul', { class: 'misses' });
      miss.sort((a, b) => b.year - a.year).forEach(f => ul.append(el('li', {}, el('a', { href: 'https://www.wikidata.org/w/index.php?search=' + encodeURIComponent(f.name), target: '_blank', rel: 'noopener', text: `${f.name} (${f.year})` }))));
      const harder = el('button', { type: 'button', class: 'btn ghost', text: `Search harder for these ${fmt.format(miss.length)}` });
      harder.addEventListener('click', async () => {
        harder.disabled = true;
        const onP = p => { harder.textContent = `${p.stage}… ${fmt.format(p.done)} of ${fmt.format(p.total)}`; };
        try {
          const cache = loadCache();
          const m = await LBMatch.matchFilms(miss, onP, { deep: true });
          for (const [k, v] of m) cache[k] = v ? v.qid : null;
          const ids = [...new Set(all.map(f => cache[`${f.name}|${f.year}`]).filter(Boolean))];
          const fac = await getFacets(ids, onP);
          saveCache(cache);
          for (const f of all) { const q = cache[`${f.name}|${f.year}`]; f.fac = q ? fac.get(q) || { dir: [], lang: [], gen: [], cty: [] } : null; }
          out.replaceChildren(...keep); renderMinimums(out, all, mean, keep);
        } catch (err) { harder.textContent = 'Wikidata didn’t answer. Try again in a minute.'; harder.disabled = false; }
      });
      out.append(el('details', { class: 'missbox' }, el('summary', { text: `${fmt.format(miss.length)} films didn’t match` }),
        el('p', { text: 'Mostly TV, stand-up specials and very new or regional releases. “Search harder” runs a slower full-text search on just these. Anyone can also add a missing film to Wikidata; each link opens a search there.' }), harder, ul));
    }
    const again = el('button', { type: 'button', class: 'btn ghost', text: 'Start over' });
    again.addEventListener('click', () => { out.replaceChildren(); sources = new Map(); say('Cleared. The only things kept on this device are the Wikidata lookups for each title.'); });
    out.append(again);
  }

  // Director/language/genre lookups are cached per Wikidata item, so a repeat visit makes no requests at all.
  const FK = 'lbx-facets-v1';
  async function getFacets(ids, onP) {
    let fc = {}; try { fc = JSON.parse(localStorage.getItem(FK)) || {}; } catch (e) {}
    const need = ids.filter(q => !(q in fc));
    if (need.length) { const got = await LBMatch.facets(need, onP); for (const [q, v] of got) fc[q] = v; }
    try { localStorage.setItem(FK, JSON.stringify(fc)); } catch (e) {}
    return new Map(ids.map(q => [q, fc[q]]));
  }

  /* ---------- Match cache (titles and Wikidata IDs only, on this device) ---------- */
  const CK = 'lbx-match-v1';
  function loadCache() { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch (e) { return {}; } }
  function saveCache(c) { try { localStorage.setItem(CK, JSON.stringify(c)); } catch (e) {} }
  $('#forget').addEventListener('click', () => { localStorage.removeItem(CK); localStorage.removeItem(FK); say('Forgot the saved matches on this device.'); });
})();
