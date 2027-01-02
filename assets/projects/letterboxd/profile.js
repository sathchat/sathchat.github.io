/* Letterboxd Recs: drop your export, see your taste profile and which minimums you unlock.
   Everything runs in this browser tab. The only network calls are title lookups to Wikidata (title + year only).
   Files you leave unchecked are never opened; inside a zip they are never even decompressed. */
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const $ = (s, el = document) => el.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    for (const k of kids) if (k != null) n.append(k);
    return n;
  };
  const root = $('#try'); if (!root) return;
  // Letterboxd only has half stars, so one person's predicted rating is shown in half stars too (Sathvik, Dec 24).
  // Ranking still uses the exact number. A group's rating is an average of several people, so it keeps its decimal.
  const halfStars = x => Math.min(5, Math.max(0.5, Math.round(x * 2) / 2)) + '★';

  /* ---------- Which files we read ---------- */
  const USED = [
    { path: 'watched.csv', label: 'Watched films', use: 'Every film you’ve logged. This is the core of the profile.', on: true },
    { path: 'ratings.csv', label: 'Ratings', use: 'Your stars, so the profile knows what you love, not just what you watched.', on: true },
    { path: 'likes/films.csv', label: 'Liked films', use: 'Films you hearted.', on: true },
    { path: 'watchlist.csv', label: 'Watchlist', use: 'Films you want to see: ranked on their own shelf, and kept out of “new to you”. If you save, saved privately to help the catalog find films early; never shown.', on: true },
    { path: 'profile.csv', label: 'Profile: username and favourite films only', use: 'Only two columns are read: your username (shown above, and used if you save) and your four favourites (to compare with the Top 4 picks). Your name, email, bio and everything else in this file are skipped. Only the username is ever saved.', on: true },
    { path: 'diary.csv', label: 'Diary', use: 'Watch dates, for your pace by year, how often you rewatch each film (bigger dots in your network) and the backtest. If you save, the month you first watched each film is saved privately, never the day. Tags link films you gave the same tag: each one becomes a plain number as the file is read, so its text is never shown, saved or sent. Notes are skipped.', on: true },
  ];
  const NEVER = ['reviews.csv', 'comments.csv', 'likes/reviews.csv', 'likes/lists.csv', 'lists/', 'deleted/', 'orphaned/'];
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
    const box = $('#choose'); box.replaceChildren(); $('#results').replaceChildren(); $('#more').replaceChildren(); $('#details').hidden = true;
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
    // Username from the export (Sathvik, Dec 24): profile.csv's Username column, shown at the top and used to save, so
    // a saved upload is named by its own export rather than a typed name. Not proof (a CSV can be edited), but you
    // can only download an export while logged in. Only that column (and Favorite Films, later) is kept.
    const whoami = el('p', { class: 'whoami', 'aria-live': 'polite' });
    box.append(whoami, el('h3', { text: 'Choose what this reads' }), list);
    if (never.length) box.append(el('p', { class: 'never' }, el('b', { text: 'Never opened: ' }), never.join(', ') + '. Reviews, comments, deleted items and your lists aren’t needed, so they stay closed.'));
    const go = el('button', { type: 'button', class: 'btn', text: 'Build my profile' });
    // Save box: checked by default (owner's decision). Saving needs a username so the profile can be looked up.
    const saveOn = window.LBStore && LBStore.on();
    const user = el('input', { type: 'text', id: 'lb-user', placeholder: 'your Letterboxd username', autocomplete: 'off', spellcheck: 'false' });
    const keep = el('input', { type: 'checkbox', id: 'lb-save' }); keep.checked = saveOn; keep.disabled = !saveOn;
    // Separate from saving: showing your films and ratings publicly (PUBLIC_DEFAULT, checked per Sathvik).
    const pub = el('input', { type: 'checkbox', id: 'lb-pub' }); pub.checked = saveOn && PUBLIC_DEFAULT; pub.disabled = !saveOn;
    box.append(el('div', { class: 'savebox' },
      el('label', { for: 'lb-save' }, keep, el('span', {}, el('b', { text: 'Save my upload. ' }),
        saveOn ? 'Stores your films, star ratings, likes, rewatch counts, watchlist and the month you first watched each film (the watchlist and months privately: never shown to anyone) under your username to train the recommender. Anyone can look up your summary (counts, average, leading director, language and genre) and your 12 picks by username. On its own, this doesn’t get you into movie nights. Uncheck to keep everything on this device.'
          : 'Saving isn’t switched on yet, so everything stays on this device.')),
      el('label', { for: 'lb-pub', class: 'publine' }, pub, el('span', {}, el('b', { text: 'Show my network publicly. ' }),
        'Movie nights with friends need this box and the one above. Lists your username under “Whose network” on this page. Anyone can see every film of yours that matched Wikidata, with your star ratings, likes and how many times you rewatched each. Uncheck to keep your network private and skip movie nights.')),
      el('label', { for: 'lb-user', class: 'userline' }, el('span', { text: 'Letterboxd username (needed to save)' }), user)));
    keep.addEventListener('change', () => { pub.disabled = !keep.checked; if (!keep.checked) pub.checked = false; });
    const profCb = box.querySelector('input[data-path="profile.csv"]'), userLabel = box.querySelector('.userline > span');
    let fromExport = false;
    async function readUser() {
      fromExport = false; user.readOnly = false;
      if (profCb && profCb.checked) {
        try {
          const row = parseCSV(await sources.get('profile.csv')())[0] || {};
          const u = window.LBStore ? LBStore.cleanUser(row.Username) : String(row.Username || '').toLowerCase();
          if (u) { fromExport = true; user.value = u; user.readOnly = true; }
        } catch (e) { /* unreadable profile.csv: fall back to typing */ }
      }
      whoami.replaceChildren(...(fromExport
        ? [el('span', { text: 'Uploading as ' }), el('b', { text: '@' + user.value }), el('span', { class: 'muted', text: ' · from your export (profile.csv)' })]
        : [el('span', { text: 'No username from your export. ' }), el('span', { class: 'muted', text: profCb && !profCb.disabled ? 'Tick “Profile” below to read it, or type it under “Save my upload” (typed names show as unverified).' : 'Type it under “Save my upload” if you save (typed names show as unverified).' })]));
      userLabel.textContent = fromExport ? 'Letterboxd username (from your export)' : 'Letterboxd username (needed to save)';
      if (!fromExport && user.readOnly === false && user.dataset.auto) { user.value = ''; delete user.dataset.auto; }
      if (fromExport) user.dataset.auto = '1';
    }
    if (profCb) profCb.addEventListener('change', readUser);
    readUser();
    go.addEventListener('click', () => {
      const u = window.LBStore ? LBStore.cleanUser(user.value) : '';
      if (keep.checked && !LBStore.validUser(u)) { say('Add your Letterboxd username to save, or uncheck “Save my upload”.', true); user.focus(); return; }
      saveReq = keep.checked ? { u, pub: pub.checked, source: fromExport ? 'export' : 'typed' } : null;
      runUser = LBStore && LBStore.validUser(u) ? { u, fromExport } : null; run();
    });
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
    const chosen = [...document.querySelectorAll('#choose input[data-path]:checked')].map(c => c.dataset.path);
    const data = {};
    for (const p of chosen) data[p] = parseCSV(await sources.get(p)());
    $('#choose').hidden = true;

    // Films = union of watched, ratings, likes (keyed by title|year)
    const films = new Map();
    const add = (r, extra) => { if (!r.Name) return; const k = `${r.Name}|${r.Year}`; films.set(k, { ...(films.get(k) || { name: r.Name, year: +r.Year }), ...extra }); };
    (data['watched.csv'] || []).forEach(r => add(r, { uri: r['Letterboxd URI'] }));
    (data['ratings.csv'] || []).forEach(r => add(r, { rating: +r.Rating, uri: r['Letterboxd URI'] }));
    // profile.csv: keep only the favourite films column (boxd.it links); drop the rest of the file at once.
    const favUris = data['profile.csv'] ? String((data['profile.csv'][0] || {})['Favorite Films'] || '').split(',').map(x => x.trim()).filter(Boolean) : [];
    delete data['profile.csv'];
    (data['likes/films.csv'] || []).forEach(r => add(r, { liked: true }));
    // Rewatches per film (diary entries marked as rewatches), only for films already in your history.
    for (const r of data['diary.csv'] || []) { const f = films.get(`${r.Name}|${r.Year}`); if (f && r.Rewatch === 'Yes') f.rewatches = (f.rewatches || 0) + 1; }
    readTags(data['diary.csv'], films);
    await build({ all: [...films.values()], diary: data['diary.csv'], watchlist: data['watchlist.csv'], favUris });
  }

  // Diary tags (Sathvik, Dec 28): films with the same tag link up in your own network. People tag with friends' names, so
  // each tag is swapped for a number here and its text is dropped before anything else sees it. Numbers rather than
  // hashes, because a hashed first name can be guessed. saveUpload() lists the fields it stores, and tags aren't one.
  function readTags(rows, films) {
    const ids = new Map();
    for (const r of rows || []) {
      const f = films.get(`${r.Name}|${r.Year}`);
      for (const t of (r.Tags || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean)) {
        if (!ids.has(t)) ids.set(t, ids.size + 1);
        if (f) f.tags = [...new Set([...(f.tags || []), ids.get(t)])];
      }
      delete r.Tags;
    }
  }

  // Everything the page shows for one person's history. `example` is the visitor example (see showExample).
  async function build({ all, diary, watchlist = [], favUris = [], example = null }) {
    needKit(); exampleOf = example; predV++;   // scores from an earlier history on this page don't carry over
    // The page leads with the product: the 12 picks (top), then the network section, then everything else (out).
    const top = $('#results'), out = $('#more'); top.replaceChildren(); out.replaceChildren();
    const rated = all.filter(f => f.rating > 0);
    const mean = rated.length ? rated.reduce((s, f) => s + f.rating, 0) / rated.length : 0;

    const tiles = el('div', { class: 'tiles' }, tile(fmt.format(all.length), 'films logged'), tile(fmt.format(rated.length), 'rated'),
      tile(rated.length ? mean.toFixed(2) + '★' : '–', 'your average'), tile(fmt.format(all.filter(f => f.liked).length), 'liked'));
    if (diary) tiles.append(tile(fmt.format(diary.filter(r => r.Rewatch === 'Yes').length), 'rewatches'));
    if (example) top.append(el('p', { class: 'whoami' }, el('b', { text: 'This is my own page. ' }), 'Wherever it says “you” below, it means me, Sathvik. It uses only the films and stars I’ve made public.'));
    else if (runUser) top.append(el('p', { class: 'whoami' }, el('b', { text: '@' + runUser.u }),
      el('span', { class: 'muted', text: runUser.fromExport ? ' · username from your export' : ' · username typed, unverified' })));
    const numbers = el('h3', { text: 'You, by the numbers' });
    out.append(numbers, tiles);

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
    $('#details').hidden = false;

    // Wikidata
    const dlg = el('h3', { text: 'Your directors, writers, genres and more' });
    out.append(dlg);
    if (!(await attach(all, top, 'Matching your films to Wikidata…'))) return;
    const mins = el('div'); out.append(mins);
    const checks = renderMinimums(mins, all, mean);
    showMine(all);   // your network is drawn as soon as your films are matched; the watchlist can take a while

    // Recommendations. Shelf 1: films new to you, from the site's Wikidata catalog (minus everything you've logged or
    // put on your watchlist). Shelf 2: your watchlist, ranked the same way.
    const seenKeys = new Set(all.map(f => `${f.name}|${f.year}`));
    const wl = watchlist.filter(r => r.Name && !seenKeys.has(`${r.Name}|${r.Year}`))
      .map(r => ({ name: r.Name, year: +r.Year, uri: r['Letterboxd URI'] }));
    const head = el('h3', { text: '12 films for your whole taste', id: 'recs' });
    const holder = el('div', { class: 'recwrap' });
    const adult = el('input', { type: 'checkbox', id: 'lb-adult' }); adult.checked = adultOn;
    const adultBox = el('label', { for: 'lb-adult', class: 'adultline' }, adult, el('span', {}, el('b', { text: 'Include adult films (18+). ' }),
      'Only tick this if you’re 18 or older. It lets in films that Wikidata lists as pornographic.'));
    adult.addEventListener('change', () => { adultOn = adult.checked; if (recState) for (const sh of recState.shelves) renderRecs(sh.holder, sh.cands, all, mean, recState.checks, sh.opts); });
    top.append(head, holder, adultBox);
    const wlHead = el('h3', { text: 'From your watchlist' }), wlHolder = el('div', { class: 'recwrap' });
    if (wl.length) { out.insertBefore(wlHead, numbers); out.insertBefore(wlHolder, numbers); }
    recState = { shelves: [], checks };
    let picks = [];
    const cat = await loadCatalog(holder);
    if (cat) {
      const seenQ = new Set(all.map(f => f.qid).filter(Boolean));
      const wlKeys = new Set(wl.map(f => `${f.name}|${f.year}`));
      // Watchlist films are matched to Wikidata below; until then, drop catalog films by title and year too.
      const cands = cat.filter(c => !seenQ.has(c.qid) && !seenKeys.has(`${c.name}|${c.year}`) && !wlKeys.has(`${c.name}|${c.year}`));
      const shelf = { holder, cands, opts: { source: 'catalog', total: cat.length } };
      recState.shelves.push(shelf);
      picks = renderRecs(holder, cands, all, mean, checks, shelf.opts) || [];
    }
    if (wl.length && (await attach(wl, wlHolder, `Matching ${fmt.format(wl.length)} watchlist films to Wikidata…`))) {
      const shelf = { holder: wlHolder, cands: wl, opts: { source: 'watchlist' } };
      recState.shelves.push(shelf);
      renderRecs(wlHolder, wl, all, mean, checks, shelf.opts);
      if (cat && recState.shelves[0].holder === holder) {   // now drop watchlist films from "new to you" by Wikidata ID as well
        const wq = new Set(wl.map(f => f.qid).filter(Boolean)), s0 = recState.shelves[0];
        const before = s0.cands.length; s0.cands = s0.cands.filter(c => !wq.has(c.qid));
        if (s0.cands.length !== before) picks = renderRecs(holder, s0.cands, all, mean, checks, s0.opts) || picks;
      }
    }
    await needKit();   // the top 4 uses the network's clusters
    if (window.LBTop4) top4Panel(out, numbers, all, diary, cat, favUris);
    // Off the public page (Sathvik, Dec 24: too confusing for most people). Open the page with ?backtest to run it.
    if (params.has('backtest') && diary && cat && window.LBBacktest) backtestPanel(out, numbers, all, diary, cat);
    if (saveReq) await saveUpload(top, saveReq, all, mean, checks, picks, wl, watchMonths(all, diary));
  }

  /* ---------- Top 4: five ways to pick your four favourites (see top4.js) ---------- */
  function top4Panel(out, before, all, diary, cat, favUris) {
    const me = nets.get('me'), pcb = $('#net-posters');
    const comm = me && window.LBViz && window.LBGraphKit ? LBViz.communities(me.films, { model: me.model, linkBy: 'learned', posters: !!(pcb && pcb.checked) }) : null;
    const known = new Map((cat || []).map(c => [c.qid, c.known]));
    const r = LBTop4.compute({ films: all, diary, comm, favUris,
      info: { known: q => known.has(q) ? known.get(q) : null, crit: q => CRIT.has(q) ? CRIT.get(q) / 100 : null } });
    if (!r.modes.length) return;
    const box = el('div', { class: 'top4' });
    const tabs = el('div', { class: 'top4tabs', role: 'tablist', 'aria-label': 'Ways to pick your top 4' });
    const panel = el('div', { class: 'top4panel', role: 'tabpanel' });
    const all4 = r.current ? [r.current, ...r.modes] : r.modes;
    const repLine = m => m.rep ? `These four come from ${m.rep.clusters} of your network’s clusters, which hold ${Math.round(m.rep.pct * 100)}% of your films.` : '';
    const show = m => {
      tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.k === m.k)));
      const ol = el('ol', { class: 'four' });
      m.picks.forEach(p => ol.append(el('li', { 'data-qid': p.f.qid || '', style: p.color ? `--c:${p.color}` : '' },
        el('div', { class: 'ph' }, el('span', { text: p.f.name })),
        el('a', { class: 'title', href: p.f.uri || '#', target: '_blank', rel: 'noopener', text: p.f.name }),
        el('span', { class: 'yr', text: String(p.f.year || '') }), el('p', { class: 'why', text: p.why }))));
      panel.replaceChildren(el('p', { class: 'note', text: m.blurb + ' ' + repLine(m) }), ol);
      if (r.current && m.k !== 'current' && r.current.rep && m.rep) panel.append(el('p', { class: 'note', text: `Your current four: ${Math.round(r.current.rep.pct * 100)}%.` }));
      fourPosters(ol);
    };
    for (const m of all4) { const b = el('button', { type: 'button', role: 'tab', 'data-k': m.k, text: m.title }); b.addEventListener('click', () => show(m)); tabs.append(b); }
    box.append(el('p', { class: 'note', text: 'People pick their four for different reasons. Here are five ways to do it with the films you’ve logged.' + (r.current ? '' : ' Tick “Profile: username and favourite films only” when you upload to compare these with the four on your profile.') }), tabs, panel);
    out.insertBefore(el('h3', { text: 'Your top 4' }), before); out.insertBefore(box, before);
    show(all4[0]);
  }
  async function fourPosters(ol) {
    if (!window.LBPoster || !LBPoster.on()) return;
    const items = [...ol.querySelectorAll('li[data-qid]')].filter(li => li.dataset.qid);
    const urls = await LBPoster.forQids(items.map(li => li.dataset.qid), 'w342');
    for (const li of items) { const u = urls.get(li.dataset.qid); if (u) li.querySelector('.ph').replaceChildren(el('img', { src: u, alt: '', loading: 'lazy' })); }
  }

  /* ---------- Backtest: would the recommender have worked on your own past? (see backtest.js) ---------- */
  const BT_NAMES = { light: 'This recommender', full: 'Same, with fully learned weights', net: 'Your film network alone', known: 'Most covered on Wikipedia', crit: 'Highest critics’ score' };
  const pc = x => x == null ? '–' : Math.round(x * 100) + '%';
  function backtestPanel(out, before, all, diary, cat) {
    const box = el('div', { class: 'backtest' });
    const btn = el('button', { type: 'button', class: 'btn ghost', text: 'Run the backtest' });
    box.append(el('p', { class: 'note', text: 'Goes back through your diary every 3 months and asks what the recommender would have said with only the films you’d logged by then, then checks what you actually watched in the 6 months after and whether you rated it above your average at the time. Runs in this tab and takes about 10 seconds.' }), btn);
    out.insertBefore(el('h3', { text: 'Would it have worked? A backtest on your diary' }), before); out.insertBefore(box, before);
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const r = await LBBacktest.run({ films: all, diary, catalog: cat, onProgress: p => { btn.textContent = p.done < p.total ? `Checkpoint ${p.done + 1} of ${p.total} (${p.at})…` : 'Done'; } });
      btn.remove();
      if (r.error) { box.append(el('p', { text: r.error })); return; }
      renderBacktest(box, r);
    });
  }
  function renderBacktest(box, r) {
    const cps = r.checkpoints, dev = cps.filter(c => !c.final), fin = cps.find(c => c.final);
    const cov = r.coverage;
    box.append(el('p', { class: 'cover' }, el('b', { text: `${dev.length} checkpoints from ${dev[0].at.slice(0, 7)}, plus a final test on your last 6 months (from ${r.hold}). ` }),
      `Of the ${fmt.format(cov.watched)} films you first watched in that time, ${fmt.format(cov.inCatalog)} (${pc(cov.inCatalog / cov.watched)}) are in the catalog; only those can be recommended or scored. ` +
      `${fmt.format(r.undated)} films with no diary date count as watched before your diary began.`));
    // Table: the two questions, earlier checkpoints vs final test.
    const tb = el('table', { class: 'rules bt' }, el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Ranking' }),
      el('th', { scope: 'col', text: 'Finds films you’ll enjoy' }), el('th', { scope: 'col', text: 'Knows which you’ll like' }),
      el('th', { scope: 'col', text: 'Finds (final test)' }), el('th', { scope: 'col', text: 'Knows (final test)' }))));
    const body = el('tbody');
    for (const k of Object.keys(BT_NAMES)) body.append(el('tr', k === 'light' ? { class: 'me' } : {}, el('th', { scope: 'row', text: BT_NAMES[k] }),
      el('td', { text: pc(r.dev[k].find) }), el('td', { text: pc(r.dev[k].like) }), el('td', { text: pc(r.final[k].find) }), el('td', { text: pc(r.final[k].like) })));
    tb.append(body);
    box.append(tb, el('p', { class: 'note', text: '“Finds”: how often a film you went on to watch and enjoy would have been ranked above a random catalog film you never watched. “Knows”: among films you went on to watch, how often one you enjoyed would have been ranked above one you didn’t. 50% is a coin flip, 100% is perfect. Earlier checkpoints are pooled; the final test is your most recent 6 months, kept apart so later changes can be checked on data they weren’t tuned on. ' +
      `Final test: ${fin.enjoyed} enjoyed catalog films out of ${fin.inCatalog}, so treat its numbers as rough.` }));
    // Chart over time, one question at a time.
    const pickQ = el('select', { 'aria-label': 'Which question to chart' }, el('option', { value: 'like', text: 'Knows which you’ll like' }), el('option', { value: 'find', text: 'Finds films you’ll enjoy' }));
    const chartHost = el('div', { class: 'btchart' });
    box.append(el('h4', { class: 'mt-m' }, 'Over time: ', pickQ), chartHost);
    const draw = () => btChart(chartHost, cps, pickQ.value); pickQ.addEventListener('change', draw); draw();
    // Every checkpoint as a table.
    const dt = el('table', { class: 'rules' }, el('thead', {}, el('tr', {}, ...['Checkpoint', 'Films logged by then', 'Your average then', 'Watched in next 6 months', 'In catalog', 'Enjoyed', ...Object.keys(BT_NAMES).map(k => BT_NAMES[k] + ' (finds / knows)')].map(t => el('th', { scope: 'col', text: t })))));
    const db = el('tbody');
    for (const c of cps) db.append(el('tr', {}, el('th', { scope: 'row', text: c.at + (c.final ? ' (final test)' : '') }), el('td', { text: fmt.format(c.history) }), el('td', { text: c.mean.toFixed(2) + '★' }),
      el('td', { text: fmt.format(c.watched) }), el('td', { text: fmt.format(c.inCatalog) }), el('td', { text: fmt.format(c.enjoyed) }),
      ...Object.keys(BT_NAMES).map(k => el('td', { text: `${pc(c.m[k].find)} / ${pc(c.m[k].like)}` }))));
    dt.append(db);
    box.append(el('details', { class: 'mt-m' }, el('summary', { text: 'Every checkpoint as a table' }), el('div', { class: 'scrollx' }, dt)));
  }
  // Line chart: three rankings over checkpoints, coin-flip line at 50%, final test shaded. Hover a checkpoint for values.
  const BT_SERIES = [['light', 'This recommender', 'var(--bt-1)'], ['crit', 'Critics’ score', 'var(--bt-2)'], ['known', 'Wikipedia coverage', 'var(--bt-3)']];
  function btChart(host, cps, q) {
    host.replaceChildren();
    const W = 720, H = 300, L = 44, Rm = 150, T = 14, B = 34, NS = 'http://www.w3.org/2000/svg';
    const sv = (tag, at = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); return n; };
    const x = i => L + (cps.length < 2 ? 0 : i / (cps.length - 1)) * (W - L - Rm), y = v => T + (1 - (v - 0.2) / 0.8) * (H - T - B);
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Backtest over time: ${q === 'like' ? 'knows which you’ll like' : 'finds films you’ll enjoy'}, for this recommender, critics’ score and Wikipedia coverage. Values are in the table above.` });
    const fi = cps.findIndex(c => c.final);
    if (fi > 0) { svg.append(sv('rect', { x: (x(fi - 1) + x(fi)) / 2, y: T, width: x(fi) - (x(fi - 1) + x(fi)) / 2 + 12, height: H - T - B, class: 'bt-final' }));
      const t = sv('text', { x: x(fi), y: T + 12, 'text-anchor': 'middle', class: 'bt-axis' }); t.textContent = 'final test'; svg.append(t); }
    for (const v of [0.2, 0.4, 0.6, 0.8, 1]) { svg.append(sv('line', { x1: L, x2: W - Rm, y1: y(v), y2: y(v), class: 'bt-grid' }));
      const t = sv('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'bt-axis' }); t.textContent = Math.round(v * 100) + '%'; svg.append(t); }
    svg.append(sv('line', { x1: L, x2: W - Rm, y1: y(0.5), y2: y(0.5), class: 'bt-coin' }));
    const ct = sv('text', { x: W - Rm + 6, y: y(0.5) + 4, class: 'bt-axis' }); ct.textContent = 'coin flip'; svg.append(ct);
    cps.forEach((c, i) => { const lastI = cps.length - 1; if (i !== lastI && (i % Math.ceil(cps.length / 7) || x(lastI) - x(i) < 60)) return; const t = sv('text', { x: x(i), y: H - B + 18, 'text-anchor': 'middle', class: 'bt-axis' }); t.textContent = c.at.slice(0, 7); svg.append(t); });
    const ends = [];
    for (const [k, name, col] of BT_SERIES) {
      const pts = cps.map((c, i) => c.m[k][q] == null ? null : [x(i), y(c.m[k][q])]);
      let d = ''; pts.forEach((p, i) => { if (p) d += (d && pts[i - 1] ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); });
      svg.append(sv('path', { d, fill: 'none', stroke: col, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      pts.forEach(p => p && svg.append(sv('circle', { cx: p[0], cy: p[1], r: 4, fill: col, stroke: 'var(--surface)', 'stroke-width': 2 })));
      const lp = [...pts].reverse().find(Boolean); if (lp) ends.push({ y: lp[1], name, col });
    }
    // Direct labels at the right end, nudged apart so they don't overlap.
    ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    for (const e of ends) { const t = sv('text', { x: W - Rm + 14, y: e.y + 4, class: 'bt-lab' }); t.textContent = e.name; svg.append(t);
      svg.append(sv('circle', { cx: W - Rm + 7, cy: e.y, r: 3.5, fill: e.col })); }
    // Hover: a crosshair and a tooltip per checkpoint.
    const cross = sv('line', { y1: T, y2: H - B, class: 'bt-cross', visibility: 'hidden' }); svg.append(cross);
    const tip = el('div', { class: 'nettip bttip', hidden: '' });
    cps.forEach((c, i) => {
      const half = cps.length > 1 ? (W - L - Rm) / (cps.length - 1) / 2 : 20;
      const hit = sv('rect', { x: x(i) - half, y: T, width: half * 2, height: H - T - B, fill: 'transparent' });
      hit.addEventListener('pointerenter', () => {
        cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
        tip.replaceChildren(el('b', { text: c.at + (c.final ? ' · final test' : '') }), el('span', { class: 'muted', text: `${c.enjoyed} enjoyed of ${c.inCatalog} catalog films watched next` }),
          ...BT_SERIES.map(([k, name]) => el('span', { text: `${name}: ${pc(c.m[k][q])}` })));
        tip.style.left = Math.min(host.clientWidth - 240, x(i) / W * host.clientWidth + 12) + 'px'; tip.style.top = '10px'; tip.hidden = false;
      });
      hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; });
      svg.append(hit);
    });
    const legend = el('ul', { class: 'btlegend' }, ...BT_SERIES.map(([, name, col]) => el('li', {}, el('i', { style: `background:${col}` }), name)));
    host.append(legend, el('div', { class: 'btplot' }, svg, tip));
  }

  // The month (never the day) each film was first watched, for testing picks against what people watched next.
  // Only the diary's Watched Date counts: dates in watched.csv are when a film was logged. Goes in its own database
  // column, which no public function reads, and the database refuses anything more exact than a month.
  function watchMonths(films, diary) {
    const mine = new Set(films.map(f => `${f.name}|${f.year}`)), first = new Map();
    for (const r of diary || []) {
      const k = `${r.Name}|${+r.Year}`, d = r['Watched Date'] || '';
      if (r.Rewatch === 'Yes' || !mine.has(k) || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(d)) continue;
      const m = d.slice(0, 7), e = first.get(k);
      if (!e || m < e.month) first.set(k, { name: r.Name, year: +r.Year, month: m });
    }
    return [...first.values()];
  }

  async function saveUpload(out, { u: username, pub, source }, all, mean, checks, picks, wl = [], months = []) {
    const box = el('div', { class: 'saved', role: 'status' }, el('p', { text: 'Saving…' }));
    out.prepend(box);
    const films = all.map(f => ({ name: f.name, year: f.year, qid: f.qid || null, rating: f.rating || null, liked: !!f.liked, ...(f.rewatches ? { rewatches: f.rewatches } : {}) }));
    // Watchlist films help the catalog find indie and new films early. Private: never shown in lookups or public
    // networks (public_network() strips them). Off until that database function is updated (config.saveWatchlist).
    if ((window.LB_CONFIG || {}).saveWatchlist) for (const f of wl) films.push({ name: f.name, year: f.year, qid: f.qid || null, watchlist: true });
    const rated = all.filter(f => f.rating > 0);
    const summary = { films: all.length, rated: rated.length, mean: +mean.toFixed(2), liked: all.filter(f => f.liked).length,
      matched: all.filter(f => f.fac).length, leaders: Object.fromEntries(checks.map(c => [c.dim, c.ok ? c.order.slice(0, 3) : []])), picks: picks || [], source: source || 'typed' };
    try {
      const r = await LBStore.save({ username, films, summary, showPublic: pub, watchMonths: months });
      savedUser(pub ? username : null);
      box.replaceChildren(el('p', {}, el('b', { text: `Saved as @${username}. ` }), pub ? 'Anyone can now look up your profile and picks by username, and your network (with your ratings) is listed under “Whose network”. To delete this upload later, keep this private link:'
          : 'Anyone can now look up your profile and picks by username (never your ratings). To delete this upload later, keep this private link:'),
        el('p', {}, el('input', { type: 'text', readonly: '', value: r.link, class: 'dellink', 'aria-label': 'Private delete link' })),
        ...(pub ? [el('p', {}, el('b', { text: 'Movie night link. ' }), 'Send this to friends who’ve also uploaded with both boxes ticked; each adds their username after a comma to get 12 films for all of you:'),
          el('p', {}, el('input', { type: 'text', readonly: '', value: jointLink([username, 'friendsusername']), class: 'dellink', 'aria-label': 'Movie night link' }))] : []));
    } catch (err) { box.replaceChildren(el('p', { text: 'Couldn’t save right now (' + err.message + '). Your results above are unaffected.' })); }
  }
  let recState = null, saveReq = null, runUser = null, exampleOf = null, predV = 0, adultOn = false;
  // Adult films (Sathvik, Dec 23): hidden unless the viewer opts in (unchecked by default, 18+). "Adult" = Wikidata lists
  // a pornographic genre. Erotic dramas and thrillers (Basic Instinct, The Handmaiden) aren't hidden.
  const ADULT = new Set(['pornographic film', 'softcore pornography', 'comedy porn film', 'pink film', 'MILF pornography', 'pornographic parody film', 'gay pornographic film', 'hardcore pornography']);
  const isAdult = f => !!(f.fac && f.fac.gen.some(g => ADULT.has(g)));
  const predCache = new WeakMap();
  const PUBLIC_DEFAULT = true;

  // Match films to Wikidata and attach director/language/genre/country (cached on this device). Shows progress in `where`.
  async function attach(list, where, label) {
    const prog = el('div', { class: 'progress', role: 'status' }, el('span', { text: label }), el('progress', { max: 1, value: 0 }));
    where.append(prog);
    const cache = loadCache(), known = f => f.qid !== undefined ? f.qid : cache[`${f.name}|${f.year}`];   // saved films carry their ID
    const need = list.filter(f => known(f) === undefined);
    const onP = p => { prog.firstChild.textContent = `${p.stage}… ${fmt.format(p.done)} of ${fmt.format(p.total)}`; prog.lastChild.value = p.total ? p.done / p.total : 0; };
    try {
      const m = await LBMatch.matchFilms(need, onP);
      for (const [k, v] of m) cache[k] = v ? v.qid : null;
      await askWikipedia(list.filter(f => known(f) === null), cache, onP);
      saveCache(cache);
      const ids = [...new Set(list.map(known).filter(Boolean))];
      const fac = await getFacets(ids, onP);
      prog.remove();
      for (const f of list) { const q = known(f); f.qid = q; f.fac = q ? fac.get(q) || noFacts() : null; }
      return true;
    } catch (err) { prog.firstChild.textContent = 'Wikidata didn’t answer: ' + err.message + '. Try again in a minute.'; return false; }
  }

  const noFacts = () => ({ dir: [], lang: [], gen: [], cty: [], top: [], wri: [], mus: [], act: [], cam: [] });

  /* ---------- Minimums ---------- */
  // What a film counts as in one check. Writers exclude people who also directed the film, since the director check
  // already covers them.
  function facet(f, dim) {
    const v = f.fac[dim] || [];
    if (dim === 'wri') return v.filter(x => !f.fac.dir.includes(x));
    return dim === 'gen' ? v.map(x => x.replace(/ film$/, '')) : v;
  }
  // Leader = how often you watch it × (how much you like it)². "Like" is your average rating there relative to your
  // overall average, pulled toward your overall average when you've rated only a few, so one 5★ doesn't crown a
  // director. Squared so enjoyment counts as much as habit: a language you watch slightly less but rate higher wins.
  // People who mostly turn up for a moment don't count as someone you watch: Wikidata marks some of Stan Lee's Marvel
  // appearances as cameos, though not all, so an actor marked that way in a fifth or more of your films is left out.
  const CAMEO = 0.2;
  function cameos(films) {
    const n = new Map();
    for (const f of films) for (const d of ['act', 'cam']) for (const v of f.fac[d] || []) { const e = n.get(v) || { act: 0, cam: 0 }; e[d]++; n.set(v, e); }
    return new Set([...n].filter(([, e]) => e.cam >= 2 && e.cam / (e.act + e.cam) >= CAMEO).map(([v]) => v));
  }
  function tally(films, dim, mean) {
    const t = new Map(), skip = dim === 'act' ? cameos(films) : new Set();
    for (const f of films) for (const v of new Set(facet(f, dim))) {
      if (skip.has(v)) continue;
      const e = t.get(v) || { k: v, n: 0, sum: 0, r: 0 }; e.n++; if (f.rating > 0) { e.sum += f.rating; e.r++; } t.set(v, e);
    }
    const K = 5;
    return [...t.values()].map(e => ({ ...e, avg: e.r ? e.sum / e.r : null, score: e.n * Math.pow(((e.sum + K * mean) / (e.r + K)) / (mean || 1), 2) }));
  }
  function renderMinimums(out, all, mean) {
    const matched = all.filter(f => f.fac), N = matched.length;
    // Coverage
    const cov = {}; all.forEach(f => { const b = yearsBucket(f.year); cov[b] = cov[b] || { n: 0, m: 0 }; cov[b].n++; if (f.fac) cov[b].m++; });
    const order = ['Before 2000', '2000s', '2010s', '2020–24', '2025–26'].filter(b => cov[b]);
    const dirBar = Math.max(3, Math.ceil(all.length / 200));
    const people = rows => rows.filter(r => r.n >= dirBar), three = xs => xs.length >= 3;
    const beyondMain = rows => { const main = rows.slice().sort((a, b) => b.n - a.n)[0]; return rows.filter(r => r !== main && r.n / N >= 0.05); };
    const checks = [
      { dim: 'dir', name: 'Directors', rule: `at least 3 directors you’ve watched ${dirBar}+ films by (the bar rises with how much you’ve logged)`,
        eligible: people, unlocked: three },
      { dim: 'lang', name: 'Languages', rule: 'at least 2 languages besides your most-watched one, each 5%+ of what you watch',
        eligible: beyondMain, unlocked: xs => xs.length >= 2, main: true },
      { dim: 'gen', name: 'Genres', rule: 'at least 4 genres, each 10%+ of what you watch',
        eligible: rows => rows.filter(r => r.n / N >= 0.10), unlocked: xs => xs.length >= 4 },
      { dim: 'wri', name: 'Writers', rule: `at least 3 writers with ${dirBar}+ films you’ve watched (not counting films they directed too)`, eligible: people, unlocked: three },
      { dim: 'mus', name: 'Composers', rule: `at least 3 composers with ${dirBar}+ films you’ve watched`, eligible: people, unlocked: three },
      { dim: 'act', name: 'Actors', rule: `at least 3 actors with ${dirBar}+ films you’ve watched (not counting cameos)`, eligible: people, unlocked: three },
    ];
    const wrap = el('div', { class: 'mins' }), results = [];
    for (const c of checks) {
      const rows = tally(matched, c.dim, mean);
      const elig = c.eligible(rows).sort((a, b) => b.score - a.score);
      const ok = c.unlocked(elig);
      const main = c.main ? rows.slice().sort((a, b) => b.n - a.n)[0] : null;
      if (ok) elig[0].top = true;
      results.push({ dim: c.dim, name: c.name, ok, order: ok ? elig.map(r => r.k) : [] });
      const per = ['dir', 'wri', 'mus', 'act'].includes(c.dim);
      const card = el('div', { class: 'mincard' + (ok ? ' on' : '') },
        el('h4', {}, c.name + ' ', el('span', { class: 'badge', text: ok ? 'Unlocked' : 'Not unlocked' })),
        el('p', { class: 'rule', text: 'Needs ' + c.rule + '. You have ' + elig.length + '.' }));
      if (ok) card.append(el('p', { class: 'leadline' }, 'Leader: ', el('b', { text: elig[0].k }),
        `. If your top 12 have none of ${per ? 'their' : 'these'} films, the best one you haven’t seen takes a seat${elig[1] ? `. Next in line: ${elig.slice(1, 3).map(r => r.k).join(', then ')}` : ''}.`));
      if (main) card.append(el('p', { class: 'rule', text: `Most-watched: ${main.k} (${pct(main.n / N)}). This check looks at what you watch beyond that.` }));
      const show = (ok ? elig : rows.sort((a, b) => b.score - a.score)).slice(0, 6);
      card.append(bars(show, { aria: c.name + ' ranked by how often you watch and how you rate', note: r => (r.avg ? r.avg.toFixed(2) + '★ avg' : 'unrated') + (per ? '' : ` · ${pct(r.n / N)}`) }));
      wrap.append(card);
    }
    out.append(wrap);
    out.append(el('p', { class: 'note', text: 'Bars show how many of your films fall in each. The order is how often you watch it times how much you like it, squared, so enjoyment counts as much as habit. Genres come from Wikidata, which can list several per film, so shares add up past 100%.' }));

    const miss = all.filter(f => !f.fac);
    out.append(el('p', { class: 'cover' }, el('b', { text: `Matched ${fmt.format(N)} of ${fmt.format(all.length)} films (${pct(N / all.length)}). ` }),
      'By release years: ' + order.map(b => `${b} ${pct(cov[b].m / cov[b].n)}`).join(' · ') + '. The rest still count in your totals. They just can’t steer your picks.'));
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
          await askWikipedia(miss.filter(f => !cache[`${f.name}|${f.year}`]), cache, onP);
          const known = f => cache[`${f.name}|${f.year}`] || f.qid;
          const ids = [...new Set(all.map(known).filter(Boolean))];
          const fac = await getFacets(ids, onP);
          saveCache(cache);
          for (const f of all) { const q = known(f); f.qid = q; f.fac = q ? fac.get(q) || noFacts() : null; }
          predV++;
          out.replaceChildren(); const ch = renderMinimums(out, all, mean);
          showMine(all);
          if (recState) { recState.checks = ch; for (const sh of recState.shelves) renderRecs(sh.holder, sh.cands, all, mean, ch, sh.opts); }
        } catch (err) { harder.textContent = 'Wikidata didn’t answer. Try again in a minute.'; harder.disabled = false; }
      });
      const tried = loadTried(), unasked = miss.filter(f => f.year && !tried[`${f.name}|${f.year}`]).length;
      out.append(el('details', { class: 'missbox' }, el('summary', { text: `${fmt.format(miss.length)} films we couldn’t find` }),
        unasked ? el('p', {}, el('b', { text: `Wikipedia didn’t answer for ${fmt.format(unasked)} of these. ` }), 'It’s where films filed under another name turn up. “Search harder” asks again.') : '',
        el('p', { text: 'Mostly TV, stand-up specials and very new or regional releases. “Search harder” runs a slower full-text search on just these and asks Wikipedia again if it didn’t answer. Anyone can also add a missing film to Wikidata; each link opens a search there.' }), harder, ul));
    }
    const again = el('button', { type: 'button', class: 'btn ghost', text: 'Start over' });
    again.addEventListener('click', () => { $('#results').replaceChildren(); $('#more').replaceChildren(); $('#details').hidden = true; sources = new Map(); say('Cleared. This device only keeps the film lookups, and your username if you saved a public network.'); });
    out.append(again);
    return results;
  }

  /* ---------- Recommendations (v0: film network over your own history, ranked from your watchlist) ---------- */
  // See network.js: links between films (same director, language, country, shared genres and topics, close in year),
  // weighted by how well each predicts small gaps between your own ratings.
  const SEAT = { dir: ['Director', v => `films directed by ${v}`], lang: ['Language', v => `${v} films`], gen: ['Genre', v => v], wri: ['Writer', v => `films written by ${v}`],
    mus: ['Composer', v => `films scored by ${v}`], act: ['Actor', v => `films with ${v}`] };
  function why(c, top) {
    const t = top[0]; if (!t) return '';
    const how = LBNet.linkWhy(c, t.r);
    return `You gave ${t.r.name} ${t.r.rating}★${how ? ` (${how})` : ''}` + (top[1] ? ` and ${top[1].r.name} ${top[1].r.rating}★.` : '.');
  }
  function renderRecs(holder, wl, all, mean, checks, { source = 'watchlist', total = 0 } = {}) {
    holder.replaceChildren();
    const watched = all.filter(f => f.fac).map(LBNet.prep), rated = watched.filter(f => f.rating > 0);
    if (rated.length < 20) { holder.append(el('p', { text: 'Rate at least 20 films on Letterboxd (and include ratings.csv) so the network has something to learn from.' })); return; }
    const model = LBNet.learn(rated);
    let hidden = 0;
    // Scoring the whole catalog takes a few seconds, so each film's score is kept until your history changes.
    const pool = wl.filter(f => f.fac).map(f => { let r = predCache.get(f); if (!r || r.v !== predV) { const c = LBNet.prep(f); const p = LBNet.predict(c, watched, model, mean); r = { v: predV, c, p }; predCache.set(f, r); }
      // Your links say what you'd like; critics' scores (when Wikidata has one) say whether it's any good. Without the
      // second, a weak 90s comedy that shares a decade and a genre with films you rated highly would top the list.
      const crit = f.crit != null ? f.crit : CRIT.has(f.qid) ? CRIT.get(f.qid) / 100 : null;
      return { ...f, c: r.c, ...r.p, crit, total: r.p.dev + 0.1 * Math.log1p(r.p.habit) + CRIT_W * ((crit == null ? CRIT_MID : crit) - CRIT_MID) }; })
      .filter(f => adultOn || !isAdult(f) || (hidden++, false))
      .sort((a, b) => b.total - a.total);
    // Your median star rating: the 12 together must average a predicted rating above it (Sathvik, Dec 23).
    const stars = all.filter(f => f.rating > 0).map(f => f.rating).sort((a, b) => a - b);
    const median = stars.length % 2 ? stars[stars.length >> 1] : (stars[stars.length / 2 - 1] + stars[stars.length / 2]) / 2;
    const liked = f => f.pred > median;
    if (pool.length < 12) { holder.append(el('p', { text: source === 'catalog' ? 'Not enough catalog films left to pick 12.' : 'Not enough of your watchlist matched Wikidata to pick 12 yet.' })); return; }
    const slate = pool.slice(0, 12).map(f => ({ f, kind: 'best' }));
    const has = (f, dim, v) => facet(f, dim).includes(v);
    const swaps = [], open = checks.filter(c => c.ok);
    // A seat replaces the lowest pure best match, but not one that is the only film from your favourite in another check.
    const covers = (list, c) => list.some(s => has(s.f, c.dim, c.order[0]));
    const weakest = () => {
      const best = slate.map((s, i) => i).filter(i => slate[i].kind === 'best').reverse();
      const safe = best.find(i => { const rest = slate.filter((s, j) => j !== i); return open.every(c => !covers(slate, c) || covers(rest, c)); });
      return safe != null ? safe : best[0];
    };
    for (const c of open) {
      const inSlate = new Set(slate.map(s => s.f));
      // The top-ranked leader (by your watching × liking) that the 12 left out and that has a film you haven't seen:
      // the best-ranked one you'd likely rate above your median, else simply the best-ranked.
      for (const leader of c.order) {
        if (slate.some(s => has(s.f, c.dim, leader))) continue;
        const theirs = pool.filter(f => !inSlate.has(f) && has(f, c.dim, leader)), pick = theirs.find(liked) || theirs[0], i = weakest();
        if (!pick || i == null) continue;
        slate[i] = { f: pick, kind: c.dim, leader, label: `${SEAT[c.dim][0]}: ${leader}` };
        swaps.push(leader); break;
      }
    }
    // One lesser-known seat (catalog shelf): if all 12 are well covered on Wikipedia, the best match from the less-covered
    // half of the catalog replaces the lowest pure pick, so big releases can't crowd out everything else.
    if (source === 'catalog' && !slate.some(s => s.f.known >= 0.5)) {
      const inSlate = new Set(slate.map(s => s.f)), gem = pool.find(f => f.known >= 0.5 && !inSlate.has(f) && liked(f)) || pool.find(f => f.known >= 0.5 && !inSlate.has(f));
      const i = weakest();
      if (gem && i != null) { slate[i] = { f: gem, kind: 'gem', label: 'Lesser-known pick' }; swaps.push('a lesser-known pick'); }
    }
    // Optimize across the 12: while their average predicted rating is at or below your median, swap the pure pick you'd
    // rate lowest for the film you'd rate highest among the top 300 ranked (so picks stay good matches, not just safe ones).
    const avg = () => slate.reduce((t, s) => t + s.f.pred, 0) / slate.length;
    let lifted = 0;
    for (let guard = 0; guard < 12 && avg() <= median; guard++) {
      const inSlate = new Set(slate.map(s => s.f));
      let lo = -1; slate.forEach((s, i) => { if (s.kind === 'best' && (lo < 0 || s.f.pred < slate[lo].f.pred)) lo = i; });
      if (lo < 0) break;
      const up = pool.slice(0, 300).filter(f => !inSlate.has(f)).sort((a, b) => b.pred - a.pred)[0];
      if (!up || up.pred <= slate[lo].f.pred) break;
      slate[lo] = { f: up, kind: 'best' }; lifted++;
    }
    const matched = wl.filter(f => f.fac).length;
    const from = source === 'catalog' ? `Picked from ${fmt.format(wl.length)} films you haven’t logged or put on your watchlist, out of ${fmt.format(total)} in the catalog.`
      : `Picked from the ${fmt.format(matched)} of your ${fmt.format(wl.length)} unwatched watchlist films I could find on Wikidata.`;
    const how = [from,
      swaps.length ? `Your strongest matches alone left out some of what you watch, so these got a seat: ${swaps.join(', ')}.` : 'Your strongest matches already covered everything you watch a lot of, so nothing was swapped in.',
      `On average you’d give these about ${avg().toFixed(1)}★. Your median rating is ${median}★.` + (lifted ? ` To get above it, ${lifted} pick${lifted > 1 ? 's were' : ' was'} swapped for something you’d likely rate higher.` : ''),
      !adultOn && hidden ? `${fmt.format(hidden)} adult film${hidden > 1 ? 's are' : ' is'} hidden.` : ''].filter(Boolean).join(' ');
    holder.append(el('p', { class: 'cover', text: source === 'catalog'
      ? 'Your strongest matches come first. If they leave out a director, writer, composer, actor, language or genre you watch a lot, the best film from it takes one of the 12 spots.'
      : 'The same idea, using only films already on your watchlist.' }));
    const ol = el('ol', { class: 'recs' });
    slate.forEach((s, i) => {
      const f = s.f;
      ol.append(el('li', { class: 'rec' + (s.kind === 'best' ? '' : ' min'), 'data-qid': f.qid || '' },
        el('span', { class: 'tag', text: s.kind === 'best' ? `Best match #${pool.indexOf(f) + 1}` : s.label }),
        el('a', { class: 'title', href: f.uri || '#', target: '_blank', rel: 'noopener', text: f.name }),
        el('span', { class: 'yr', text: String(f.year || '') }),
        el('span', { class: 'pred', title: 'Predicted from the films you’ve rated, to the nearest half star', text: `You’d give it ${halfStars(f.pred)}` }),
        el('p', { class: 'why', text: (s.kind === 'best' ? '' : s.kind === 'gem' ? 'Something less famous, so the 12 aren’t all big releases. '
          : `You watch a lot of ${SEAT[s.kind][1](s.leader)}, and your strongest matches had none. `) + why(f.c, f.top) })));
    });
    holder.append(ol); addPosters(ol);
    const picks = slate.map(s => ({ name: s.f.name, year: s.f.year, uri: s.f.uri || null, qid: s.f.qid || null, label: s.kind === 'best' ? 'Best match' : s.label }));
    // What the network learned
    const tb = el('table', { class: 'rules links' }, el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Link between two films' }),
      el('th', { scope: 'col', text: 'Pairs you rated' }), el('th', { scope: 'col', text: 'Your average rating gap' }), el('th', { scope: 'col', text: 'Weight' }))));
    const tbody = el('tbody');
    tbody.append(el('tr', {}, el('th', { scope: 'row', text: 'Any two films' }), el('td', { text: fmt.format(model.pairs) }), el('td', { text: model.base.toFixed(2) + '★' }), el('td', { text: '–' })));
    for (const t of model.table) tbody.append(el('tr', {}, el('th', { scope: 'row', text: t.name[0].toUpperCase() + t.name.slice(1) }),
      el('td', { text: fmt.format(t.pairs) }), el('td', { text: t.gap == null ? '–' : t.gap.toFixed(2) + '★' }), el('td', { text: t.weight.toFixed(2) })));
    tb.append(tbody);
    holder.append(el('details', { class: 'howpicked' }, el('summary', { text: 'How these were picked' }), el('p', { text: how }),
      el('p', { class: 'note', text: 'Every pair of films you rated, and how far apart your two ratings were. A link that comes with smaller gaps than any two films predicts your taste, so it gets more weight. Shared genres, shared topics and close in year count when they’re at least half. Weight is how much smaller the gap is, trusted more when more pairs back it up, and kept close to an equal default until there’s enough evidence (yours is ' + Math.round(model.keep * 100) + '% default, ' + Math.round((1 - model.keep) * 100) + '% learned from your ratings).' }),
      tb, el('p', { class: 'note', text: 'This only uses your own history and Wikidata so far, not other people’s ratings.' })));
    return picks;
  }

  /* ---------- Catalog of notable films (built from Wikidata by tools/build-catalog.cjs) ---------- */
  let catalogP = null;
  const CRIT = new Map(), CRIT_W = 1, CRIT_MID = 0.55;   // a film with no score counts as middling
  function loadCatalog(where) {
    const prog = el('p', { class: 'note', text: 'Loading the film catalog…' }); where.append(prog);
    catalogP = catalogP || fetch('../../assets/projects/letterboxd/catalog.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(c => {
      const pick = (dim, ix) => (ix || []).map(i => c.dict[dim][i]);
      // Films are stored most-covered first, so position = how well known a film is (0 = most, 1 = least).
      // crit: critics' score 0–1 (Metacritic and Rotten Tomatoes, as recorded on Wikidata), null when there's none.
      return c.films.map(([qid, name, year, lb, dir, lang, gen, cty, top, q, wri, mus, act], i, arr) => (q >= 0 && CRIT.set(qid, q), { qid, name, year, known: i / arr.length, crit: q >= 0 ? q / 100 : null, uri: lb ? `https://letterboxd.com/film/${lb}/` : `https://letterboxd.com/search/films/${encodeURIComponent(name)}/`,
        fac: { dir: pick('dir', dir), lang: pick('lang', lang), gen: pick('gen', gen), cty: pick('cty', cty), top: pick('top', top), wri: pick('wri', wri), mus: pick('mus', mus), act: pick('act', act) } }));
    });
    return catalogP.then(c => { prog.remove(); return c; }, err => { prog.textContent = 'The film catalog didn’t load (' + err.message + ').'; catalogP = null; return null; });
  }

  // Director/language/genre lookups are cached per Wikidata item, so a repeat visit makes no requests at all.
  const FK = 'lbx-facets-v5';   // v3 added writers and composers, v5 casts and the stricter main language
  async function getFacets(ids, onP) {
    let fc = {}; try { fc = JSON.parse(localStorage.getItem(FK)) || {}; } catch (e) {}
    const need = ids.filter(q => !(q in fc));
    if (need.length) { const got = await LBMatch.facets(need, onP); for (const [q, v] of got) fc[q] = v; }
    // Fields Wikidata leaves empty are read from the film's Wikipedia categories (wiki.js), once per film.
    const tried = loadTried(), thin = ids.filter(q => fc[q] && !tried[q] && LBWiki.gaps(fc[q]).length);
    if (thin.length) {
      try { const n = await LBWiki.fill(new Map(thin.map(q => [q, fc[q]])), onP); thin.forEach(q => { if (!n.unread.has(q)) tried[q] = 1; }); saveTried(tried); }
      catch (e) { /* Wikipedia didn't answer: carry on with what Wikidata has and ask again next time */ }
    }
    try { localStorage.setItem(FK, JSON.stringify(fc)); } catch (e) {}
    return new Map(ids.map(q => [q, fc[q]]));
  }

  /* ---------- Match cache (titles and Wikidata IDs only, on this device) ---------- */
  const CK = 'lbx-match-v3', UK = 'lbx-user-v1';   // v2: names in every language, v3: Letterboxd addresses. A new number looks earlier misses up again
  function loadCache() { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch (e) { return {}; } }
  // Films Wikidata couldn't place, looked up by name on Wikipedia (wiki.js). Each is asked about once.
  const WK = 'lbx-wiki-v3';
  function loadTried() { try { return JSON.parse(localStorage.getItem(WK)) || {}; } catch (e) { return {}; } }
  function saveTried(t) { try { localStorage.setItem(WK, JSON.stringify(t)); } catch (e) {} }
  async function askWikipedia(miss, cache, onP) {
    const tried = loadTried(), ask = miss.filter(f => f.year && !tried[`${f.name}|${f.year}`]);
    if (!ask.length) return;
      const got = await LBWiki.find(ask, onP);
      for (const [k, q] of got) { cache[k] = q; miss.forEach(f => { if (`${f.name}|${f.year}` === k) f.qid = undefined; }); }
      // Films Wikipedia didn't get to are asked about again next time, or with "Search harder".
      ask.forEach(f => { const k = `${f.name}|${f.year}`; if (!got.unread.has(k)) tried[k] = 1; }); saveTried(tried);
  }
  function saveCache(c) { try { localStorage.setItem(CK, JSON.stringify(c)); } catch (e) {} }
  /* ---------- Posters (TMDB, display only; see posters.js) ---------- */
  async function addPosters(list) {
    if (!window.LBPoster || !LBPoster.on()) return;
    const items = [...list.querySelectorAll('li[data-qid]')].filter(li => li.dataset.qid);
    const urls = await LBPoster.forQids(items.map(li => li.dataset.qid), 'w185');
    for (const li of items) { const u = urls.get(li.dataset.qid); if (u) { li.classList.add('hasposter'); li.prepend(el('img', { class: 'poster', src: u, alt: '', loading: 'lazy' })); } }
  }

  /* ---------- Film networks: yours, or anyone who chose to show theirs ---------- */
  const netHost = $('#net'), who = $('#net-who'), linkSel = $('#net-link');
  // Which network shows first (Sathvik, Dec 30): the visitor's own if they saved a public one from this browser, else Sathvik's.
  // Only the username is remembered, on this device, and "Forget them" clears it.
  function savedUser(u) {
    try {
      if (u === undefined) return localStorage.getItem(UK) || '';
      if (u) localStorage.setItem(UK, u); else localStorage.removeItem(UK);
    } catch (e) {}
    return '';
  }
  const nets = new Map();   // key -> { films, model, label }
  function netModel(films) { const rated = films.filter(f => f.fac && f.rating > 0).map(LBNet.prep); return rated.length >= 10 ? LBNet.learn(rated) : null; }
  // The drawing library is the page's biggest script, so it's fetched the first time a network is needed.
  let kitP = null;
  function needKit() {
    if (window.LBGraphKit) return Promise.resolve();
    return kitP = kitP || new Promise(done => {
      const s = el('script', { src: '../../assets/vendor/graphkit.min.js?v=41' });
      s.onload = done; s.onerror = () => { s.remove(); done(); };   // without it, viz.js says the drawing didn't load
      document.head.append(s);
    });
  }
  async function redraw() {
    await needKit();
    const n = nets.get(who.value);   // read after the wait: the choice may have changed
    if (!n) return;
    // Only your own upload has tags; saved and public networks never carry them.
    const tagOpt = linkSel.querySelector('option[value="tag"]'), used = new Set();
    const hasTags = n.films.some(f => f.fac && (f.tags || []).some(t => used.has(t) || (used.add(t), false)));
    tagOpt.hidden = tagOpt.disabled = !hasTags;
    if (!hasTags && linkSel.value === 'tag') linkSel.value = 'learned';
    const pc = $('#net-posters');
    LBViz.draw(netHost, n.films, { model: n.model, linkBy: linkSel.value, who: n.label, posters: !!(pc && pc.checked) });
  }
  function showMine(all) {
    if (!netHost) return;
    nets.set('me', { films: all.slice(), model: netModel(all), label: exampleOf ? '@' + exampleOf : 'you' });
    let o = who.querySelector('option[value="me"]');
    if (!o) { o = el('option', { value: 'me' }); who.prepend(o); }
    o.textContent = exampleOf ? 'Sathvik (example)' : 'You (this upload)';
    who.value = 'me'; $('#networks').hidden = false; redraw();
  }
  // Someone else's network takes a dozen lookups, so it waits until the visitor scrolls near it.
  function whenNear(node, fn) {
    if (typeof IntersectionObserver === 'undefined') { fn(); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: '400px' });
    io.observe(node);
  }
  async function showUser(u) {
    needKit();
    if (nets.has(u)) { redraw(); return; }
    netHost.replaceChildren(el('p', { class: 'note', text: `Loading @${u}’s network…` }));
    try {
      const films = ((await LBStore.network(u)) || []).filter(f => !f.watchlist);   // belt and braces: the database strips these too
      if (!films || !films.length) { netHost.replaceChildren(el('p', { class: 'note', text: `@${u} hasn’t chosen to show a network.` })); return; }
      const ids = [...new Set(films.map(f => f.qid).filter(Boolean))];
      const prog = el('p', { class: 'note', text: 'Looking up directors, languages and genres…' }); netHost.replaceChildren(prog);
      const fac = await getFacets(ids, p => { prog.textContent = `${p.stage}… ${fmt.format(p.done)} of ${fmt.format(p.total)}`; });
      for (const f of films) f.fac = f.qid ? fac.get(f.qid) || null : null;
      nets.set(u, { films, model: netModel(films), label: '@' + u });
      if (who.value === u) redraw();
    } catch (err) { netHost.replaceChildren(el('p', { class: 'note', text: 'Couldn’t load that network right now (' + err.message + ').' })); }
  }
  if (netHost && window.LBViz) {
    who.addEventListener('change', () => { const v = who.value; if (v === 'me') redraw(); else if (v) showUser(v); });
    linkSel.addEventListener('change', redraw);
    const pc = $('#net-posters');
    if (pc && window.LBPoster && LBPoster.on()) { pc.closest('label').hidden = false; pc.addEventListener('change', redraw); }
    if (window.LBStore && LBStore.on()) {
      LBStore.publicList().then(rows => {
        if (!rows.length) { if (!nets.has('me')) netHost.replaceChildren(el('p', { class: 'note', text: 'No one has shown their network yet. Upload yours above to see it here.' })); }
        for (const r of rows) who.append(el('option', { value: r.username, text: `@${r.username} (${fmt.format(r.films)} films)` }));
        const want = LBStore.cleanUser(params.get('network') || '');
        if (!nets.has('me') && rows.length) { who.value = [want, savedUser(), (window.LB_CONFIG || {}).example].find(u => u && rows.some(r => r.username === u)) || rows[0].username; whenNear($('#networks'), () => { if (who.value !== 'me' && !nets.has(who.value)) showUser(who.value); }); }
        $('#networks').hidden = false;
      }).catch(() => { /* list unavailable: the section still works for your own upload */ });
    }
  }


  /* ---------- The example: Sathvik's own page, for visitors without Letterboxd (button, or ?example) ---------- */
  // Built from their public network only, the same films and stars anyone can already see under "Whose network". No
  // watchlist and no diary. It never saves anything, and no one else's data can be opened this way.
  const exBtn = $('#example'), exUser = (window.LB_CONFIG || {}).example;
  async function showExample() {
    exBtn.disabled = true; say('Loading Sathvik’s films…');
    try {
      const films = ((await LBStore.network(exUser)) || []).filter(f => !f.watchlist);
      if (!films.length) throw new Error('nothing public right now');
      $('#choose').hidden = true; saveReq = null; runUser = null; say('');
      $('#results').scrollIntoView({ block: 'start' });
      await build({ all: films.map(f => ({ ...f, qid: f.qid || null, uri: `https://letterboxd.com/search/films/${encodeURIComponent(f.name)}/` })), example: exUser });
    } catch (err) { say('The example didn’t load (' + err.message + ').', true); }
    exBtn.disabled = false;
  }
  if (exBtn && exUser && window.LBStore && LBStore.on()) {
    exBtn.closest('p').hidden = false;
    exBtn.addEventListener('click', showExample);
    if (params.has('example')) showExample();
  }

  /* ---------- Movie night: one slate for several people (?with=a,b) ---------- */
  // Sathvik, Dec 24: a shareable link that builds 12 films for a group from their saved public networks. Only people
  // whose latest upload ticked "Show my network publicly" can be included (that's the data the page may show), and
  // watchlists stay private, so they're never read here. Scored as one combined person until there's enough
  // multi-user data to do better.
  function jointLink(names) { return location.origin + location.pathname + '?with=' + names.join(','); }
  async function jointSlate(names) {
    const box = el('div', { class: 'joint', id: 'joint' });
    root.prepend(box);
    box.append(el('h2', { text: 'Movie night: ' + names.map(n => '@' + n).join(' + ') }));
    const prog = el('p', { class: 'note', role: 'status', text: 'Loading…' }), whoList = el('ul', { class: 'jointwho' });
    box.append(whoList, prog);
    const people = [];
    for (const u of names) {
      prog.textContent = `Loading @${u}…`;
      let films = [], prof = null;
      try { [films, prof] = await Promise.all([LBStore.network(u), LBStore.lookup(u).catch(() => null)]); } catch (e) { films = []; }
      people.push({ u, films: (films || []).filter(f => !f.watchlist), source: prof && prof.summary ? prof.summary.source : null });
    }
    const ids = [...new Set(people.flatMap(p => p.films.map(f => f.qid)).filter(Boolean))];
    if (ids.length) {
      const fac = await getFacets(ids, p => { prog.textContent = `Looking up directors, languages and genres… ${fmt.format(p.done)} of ${fmt.format(p.total)}`; });
      for (const p of people) for (const f of p.films) f.fac = f.qid ? fac.get(f.qid) || null : null;
    }
    const ok = [];
    for (const p of people) {
      const rated = p.films.filter(f => f.fac && f.rating > 0).length;
      let note;
      if (!p.films.length) note = 'no public network saved. Ask them to upload with both boxes ticked.';
      else { ok.push(p); note = `${fmt.format(p.films.length)} films, ${fmt.format(rated)} rated`; }
      whoList.append(el('li', {}, el('b', { text: '@' + p.u }), ' ', el('span', { text: note }),
        p.films.length ? el('span', { class: 'muted', text: p.source === 'export' ? ' · username from their export' : ' · username typed, unverified' }) : null));
    }
    if (ok.length < 2) { prog.textContent = 'A movie night needs at least two people who uploaded with both boxes ticked: “Save my upload” and “Show my network publicly”.'; return; }
    const cat = await loadCatalog(box);
    if (!cat) { prog.remove(); return; }
    // The group as one person (Sathvik, Dec 24: "the best workaround till we have multiple people's data"). Every
    // member's films go into one history; a film two of you rated gets the average of your stars. The network then
    // learns one set of link weights from that history and ranks the catalog exactly as it would for one person.
    const merged = new Map();
    for (const p of ok) for (const f of p.films) {
      const k = f.qid || `${f.name}|${f.year}`;
      const m = merged.get(k) || { name: f.name, year: f.year, qid: f.qid, fac: f.fac, stars: [], who: [], liked: false };
      if (f.rating > 0) { m.stars.push(f.rating); m.who.push(p.u); }
      m.liked = m.liked || !!f.liked; merged.set(k, m);
    }
    const group = [...merged.values()].map(m => ({ ...m, rating: m.stars.length ? m.stars.reduce((t, x) => t + x, 0) / m.stars.length : 0 }));
    const gw = group.filter(f => f.fac).map(LBNet.prep), gr = gw.filter(f => f.rating > 0);
    const gstars = gr.map(f => f.rating).sort((a, b) => a - b);
    const gmean = gstars.reduce((t, x) => t + x, 0) / gstars.length;
    const gmedian = gstars.length % 2 ? gstars[gstars.length >> 1] : (gstars[gstars.length / 2 - 1] + gstars[gstars.length / 2]) / 2;
    if (gr.length < 20) { prog.textContent = `Together you have ${gr.length} rated films that matched Wikidata; the network needs at least 20.`; return; }
    const model = LBNet.learn(gr);
    const shared = group.filter(f => f.stars.length > 1).length;
    const seenQ = new Set(group.map(f => f.qid).filter(Boolean));
    const seenK = new Set(group.map(f => `${f.name}|${f.year}`));
    const cands = cat.filter(c => !seenQ.has(c.qid) && !seenK.has(`${c.name}|${c.year}`) && !isAdult(c));
    const pool = [];
    for (let i = 0; i < cands.length; i++) {
      if (i % 600 === 0) { prog.textContent = `Scoring ${fmt.format(cands.length)} films for the group… ${Math.round(i / cands.length * 100)}%`; await new Promise(r => setTimeout(r)); }
      const f = cands[i], c = LBNet.prep(f), r = LBNet.predict(c, gw, model, gmean);
      const crit = f.crit != null ? f.crit : CRIT_MID;
      pool.push({ f, c, ...r, total: r.dev + 0.1 * Math.log1p(r.habit) + CRIT_W * (crit - CRIT_MID) });
    }
    pool.sort((a, b) => b.total - a.total);
    // Same rule as for one person: the 12 must average a predicted rating above the group's median.
    const slate = pool.slice(0, 12), avg = () => slate.reduce((t, x) => t + x.pred, 0) / slate.length;
    let lifted = 0;
    for (let guard = 0; guard < 12 && avg() <= gmedian; guard++) {
      let lo = 0; slate.forEach((x, i) => { if (x.pred < slate[lo].pred) lo = i; });
      const up = pool.slice(0, 300).filter(x => !slate.includes(x)).sort((a, b) => b.pred - a.pred)[0];
      if (!up || up.pred <= slate[lo].pred) break;
      slate[lo] = up; lifted++;
    }
    prog.replaceChildren(el('span', { text: `For now the group counts as one person: all ${fmt.format(group.length)} of your films in one history (${fmt.format(shared)} rated by more than one of you, averaged), so one network learns the group’s taste. ` +
      `Picked from ${fmt.format(cands.length)} catalog films none of you has logged. These 12 average a predicted ${avg().toFixed(2)}★ against the group’s median of ${+gmedian.toFixed(2)}★` +
      (lifted ? `, after ${lifted} swap${lifted > 1 ? 's' : ''} for films the group would likely rate higher.` : '.') +
      ' Watchlists stay private, so a film someone already plans to watch can still show up. Adult films are left out.' }));
    prog.classList.add('cover');
    const ol = el('ol', { class: 'recs' });
    slate.forEach(x => {
      const f = x.f;
      const why = x.top.slice(0, 2).map(t => `${t.r.name} (${t.r.who.map(u => '@' + u).join(' & ')}: ${+t.r.rating.toFixed(1)}★)`);
      ol.append(el('li', { class: 'rec', 'data-qid': f.qid || '' },
        el('span', { class: 'tag', text: `Group pick #${pool.indexOf(x) + 1}` }),
        el('a', { class: 'title', href: f.uri || '#', target: '_blank', rel: 'noopener', text: f.name }),
        el('span', { class: 'yr', text: String(f.year || '') }),
        el('span', { class: 'pred', title: 'What the network predicts the group would rate it', text: `Group would rate it ~${Math.min(5, Math.max(0.5, x.pred)).toFixed(1)}★` }),
        el('p', { class: 'why', text: why.length ? 'Linked to ' + why.join(', ') + '.' : '' })));
    });
    box.append(ol); addPosters(ol);
    box.append(el('p', { class: 'note' }, 'Share this page’s link to show the same 12. Add a name after a comma to bring someone else in: ',
      el('input', { type: 'text', readonly: '', value: jointLink(names), class: 'dellink', 'aria-label': 'Movie night link' })));
  }
  const jf = $('#joint-form');
  if (jf) jf.addEventListener('submit', e => {
    e.preventDefault();
    const names = $('#joint-users').value.split(/[\s,+&]+/).map(LBStore.cleanUser).filter(LBStore.validUser);
    if (names.length >= 2) location.search = '?with=' + [...new Set(names)].join(',');
    else $('#joint-users').setCustomValidity('Add at least two usernames'), jf.reportValidity(), setTimeout(() => $('#joint-users').setCustomValidity(''), 2000);
  });
  {
    const raw = params.get('with');
    if (raw && window.LBStore && LBStore.on() && window.LBNet) {
      const names = [...new Set(raw.split(/[\s,+&]+/).map(LBStore.cleanUser).filter(LBStore.validUser))].slice(0, 6);
      if (names.length >= 2) jointSlate(names).catch(err => say('Movie night didn’t load right now (' + err.message + ').', true));
    }
  }

  // Removal contact: an email from config.js if set, otherwise the GitHub issues link already in the page.
  const mail = (window.LB_CONFIG || {}).contactEmail;
  if (mail) document.querySelectorAll('.lb-contact').forEach(n => n.replaceChildren('email ', el('a', { href: 'mailto:' + mail, text: mail })));

  /* ---------- Look up a saved profile; delete via private link ---------- */
  const lk = $('#lookup');
  if (lk && window.LBStore) {
    const inp = $('#lookup-user'), res = $('#lookup-result');
    if (!LBStore.on()) { lk.querySelector('button').disabled = true; inp.disabled = true; res.textContent = 'Lookups switch on once saving does.'; }
    lk.addEventListener('submit', async e => {
      e.preventDefault(); const u = LBStore.cleanUser(inp.value);
      if (!LBStore.validUser(u)) { res.textContent = 'That doesn’t look like a Letterboxd username.'; return; }
      res.textContent = 'Looking…';
      try {
        const r = await LBStore.lookup(u);
        if (!r) { res.textContent = `Nothing saved for @${u} yet.`; return; }
        const s = r.summary, d = new Date(r.uploaded_at);
        const ol = el('ol', { class: 'recs' });
        (s.picks || []).forEach(p => ol.append(el('li', { class: 'rec' + (p.label === 'Best match' ? '' : ' min'), 'data-qid': p.qid || '' }, el('span', { class: 'tag', text: p.label }),
          p.uri ? el('a', { class: 'title', href: p.uri, target: '_blank', rel: 'noopener', text: p.name }) : el('span', { class: 'title', text: p.name }), el('span', { class: 'yr', text: String(p.year || '') }))));
        const lead = Object.entries(s.leaders || {}).filter(([, v]) => v.length).map(([k, v]) => `${{ dir: 'director', lang: 'language', gen: 'genre', wri: 'writer', mus: 'composer', act: 'actor', era: 'era' }[k]}: ${v[0]}`).join(' · ');
        res.replaceChildren(el('p', {}, el('b', { text: `@${u}` }), ` · saved ${d.toLocaleDateString()} · ${r.uploads} upload${r.uploads > 1 ? 's' : ''} · `,
            el('span', { class: 'muted', text: s.source === 'export' ? 'username from their export' : 'username typed, unverified' })),
          el('div', { class: 'tiles' }, tile(fmt.format(s.films), 'films logged'), tile(fmt.format(s.rated), 'rated'), tile(s.mean + '★', 'average')),
          lead ? el('p', { class: 'note', text: 'Leaders: ' + lead }) : '', ol);
        addPosters(ol);
      } catch (err) { res.textContent = 'Lookup didn’t work right now (' + err.message + ').'; }
    });
  }
  const del = params.get('delete');
  if (del && window.LBStore && LBStore.on()) {
    const [id, c] = del.split('.');
    const btn = el('button', { type: 'button', class: 'btn', text: 'Delete my saved upload' });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { const ok = await LBStore.remove(id, c); if (ok) savedUser(null); say(ok ? 'Deleted. It’s gone from the database.' : 'That link didn’t match a saved upload (maybe it’s already deleted).', !ok); }
      catch (err) { say('Delete didn’t work right now (' + err.message + ').', true); btn.disabled = false; }
    });
    root.prepend(el('div', { class: 'saved' }, el('p', { text: 'You opened a private delete link.' }), btn));
  }

  $('#forget').addEventListener('click', () => { [CK, FK, WK, UK, 'lbx-tmdbid-v2', 'lbx-enwiki-v1'].forEach(k => localStorage.removeItem(k)); say('Forgot everything saved on this device.'); });
})();
