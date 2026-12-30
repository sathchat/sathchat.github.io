/* AI Music Software, page for DJs: pick files, read them in the browser, show the report, save only if the box is ticked. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), nf = new Intl.NumberFormat('en-US');
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (v === null || v === undefined || v === false) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
    e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false)); return e;
  }
  function svg(tag, props, ...kids) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props || {})) e.setAttribute(k, v); e.append(...kids); return e; }
  const say = (id, msg, bad) => { const s = $(id); s.textContent = msg; s.classList.toggle('bad', !!bad); };
  const name = s => s.artist ? `${s.artist}: ${s.title}` : s.title;
  const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const plural = (n, one, many) => `${nf.format(n)} ${n === 1 ? one : many || one + 's'}`;

  let xml = null, dirs = null, ignored = 0, saveOn = false, report = null, busy = false;

  /* ---------- Step 1 and 2: take files ---------- */
  async function walk(entry, path, out) {
    if (entry.isFile) out.push({ f: await new Promise((ok, no) => entry.file(ok, no)), path: path + entry.name });
    else if (entry.isDirectory) {
      const r = entry.createReader();
      for (;;) { const got = await new Promise((ok, no) => r.readEntries(ok, no)); if (!got.length) break; for (const x of got) await walk(x, path + entry.name + '/', out); if (out.length % 500 < 5) say('#try-status', `Looking through the folder: ${nf.format(out.length)} files so far…`); }
    }
    return out;
  }
  async function take(files) {
    if (busy) return;
    say('#try-status', '');
    const x = files.find(q => /\.xml$/i.test(q.path)), found = new Map(); ignored = 0;
    for (const q of files) {
      const m = q.path.match(/^(.*?)([^\/]+)\.(DAT|EXT|2EX|3EX)$/i);
      if (!m || m[2].startsWith('._')) continue;
      const k = m[1] + m[2]; if (!found.has(k)) found.set(k, {}); found.get(k)[m[3].toUpperCase()] = q.f;
    }
    for (const [k, v] of found) if (!v.DAT) { found.delete(k); ignored++; }
    if (x) {
      say('#try-status', 'Reading your collection…'); await new Promise(r => setTimeout(r, 30));
      try { xml = RB.parseXML(await x.f.text()); } catch (e) { say('#try-status', e.message, true); return; }
      if (!xml.songs.length) { xml = null; say('#try-status', 'That export has no songs with audio files in it.', true); return; }
    }
    if (found.size) dirs = found;
    if (!x && !found.size) { say('#try-status', files.length ? 'I couldn’t find a rekordbox .xml export or any .DAT files in there. The USBANLZ folder is the one with lots of short-named folders inside.' : 'Nothing was picked.', true); return; }
    say('#try-status', ''); showReady();
  }
  function showReady() {
    say('#got-xml', xml ? `${plural(xml.songs.length, 'song')} and ${plural(xml.playlists.length, 'playlist')} found` : 'Not added yet');
    say('#got-anlz', dirs ? `${plural(dirs.size, 'song')} found` : 'Not added yet');
    $('#step-xml').classList.toggle('got', !!xml); $('#step-anlz').classList.toggle('got', !!dirs);
    $('#ready').hidden = !(xml || dirs);
    $('#ready-note').textContent = xml && dirs ? '' : xml ? 'You can go ahead with just this. Adding the analysis folder also shows how each song is built.' : 'You can go ahead with just this, but without the collection file there are no genres, keys, years or playlists.';
  }

  /* ---------- Step 3: read everything ---------- */
  async function readAll() {
    const list = [...dirs.values()], out = []; let done = 0, failed = 0, next = 0; const bar = $('#bar'), t0 = performance.now();
    bar.hidden = false; bar.max = list.length; bar.value = 0;
    async function worker() {
      while (next < list.length) {
        const d = list[next++];
        try {
          const [dat, ext, ex2, ex3] = await Promise.all(['DAT', 'EXT', '2EX', '3EX'].map(k => d[k] ? d[k].arrayBuffer() : null));
          const a = RB.readAnalysis({ dat, ext, ex2, ex3 }); if (a && a.file) out.push(a); else failed++;
        } catch (e) { failed++; }
        if (++done % 25 === 0 || done === list.length) {
          bar.value = done; const left = (performance.now() - t0) / done * (list.length - done) / 1000;
          say('#try-status', `Reading song ${nf.format(done)} of ${nf.format(list.length)}${left > 20 ? `, about ${left > 90 ? Math.round(left / 60) + ' minutes' : Math.round(left / 10) * 10 + ' seconds'} left` : ''}. Keep this tab open.`);
          await new Promise(r => setTimeout(r));
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker)); bar.hidden = true; return { out, failed };
  }
  async function build() {
    if (busy) return; busy = true; $('#go').disabled = true; $('#results').replaceChildren(); $('#saved').replaceChildren();
    const wantSave = saveOn && $('#keep').checked;
    try {
      let analyses = [], failed = 0; if (dirs) ({ out: analyses, failed } = await readAll());
      let songs = xml ? xml.songs.map(s => ({ ...s, an: null })) : RB.songsFromAnalyses(analyses), lists = xml ? xml.playlists : [];
      const matched = xml ? RB.join(songs, analyses) : songs.length;
      const mine = $('#mine').value.split(',').map(Mix.norm).filter(Boolean); let left = 0;
      const d = Mix.dedupe(songs), drop = s => mine.some(m => (' ' + Mix.norm(s.artist) + ' ' + Mix.norm(s.remixer) + ' ').includes(' ' + m + ' ') || Mix.norm(s.title).includes(m));
      const pos = new Map(), kept = []; d.songs.forEach((s, i) => { if (mine.length && drop(s)) { left++; return; } pos.set(i, kept.length); kept.push(s); });
      songs = Mix.prepare(kept, RB.levels); if (!songs.length) throw new Error('No songs left to show.');
      lists = lists.map(p => ({ ...p, songs: p.songs.map(i => pos.get(d.to[i])).filter(i => i !== undefined) })).filter(p => p.songs.length > 1);
      report = { songs, lists }; say('#try-status', '');
      draw({ matched, failed, given: dirs ? dirs.size : 0, left, copies: d.to.length - d.songs.length }); $('#results').scrollIntoView({ block: 'start' });
      if (wantSave) save(songs, lists);
    } catch (e) { say('#try-status', 'Something went wrong while reading: ' + e.message, true); }
    busy = false; $('#go').disabled = false;
  }
  async function save(songs, lists) {
    const box = $('#saved'), line = el('p', { text: 'Saving your library… keep this tab open.' }); box.replaceChildren(line);
    const stop = e => { e.preventDefault(); }; addEventListener('beforeunload', stop);
    try {
      const about = { plays: $('#plays').value || null, years: $('#years').value || null, songs: songs.length, analyzed: songs.filter(s => s.an && s.an.rows).length, page: 1 };
      const r = await MuStore.save({ songs, sets: lists.slice(0, 1000).map(p => ({ dated: p.dated, songs: p.songs.slice(0, 5000) })), about, onProgress: (a, b) => { line.textContent = `Saving your library: ${nf.format(a)} of ${nf.format(b)} songs. Keep this tab open.`; } });
      const inp = el('input', { type: 'text', readonly: true, value: r.link, id: 'del-link', 'aria-label': 'Private delete link' }), cp = el('button', { type: 'button', class: 'btn ghost', text: 'Copy' });
      cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(r.link); cp.textContent = 'Copied'; } catch (e) { inp.select(); } });
      box.replaceChildren(el('p', {}, el('b', { text: 'Saved. Thank you! ' }), 'Keep this private link. Opening it lets you delete your library from the database, and it’s only shown once.'), el('div', { class: 'copyrow' }, inp, cp));
    } catch (e) {
      box.replaceChildren(el('p', { class: 'bad', text: /closed/.test(e.message) ? 'Saving is closed right now, so nothing was saved. Your report still works.' : `Your library wasn’t saved (${e.message}). Your report still works, and you can press the button again to retry.` }));
    }
    removeEventListener('beforeunload', stop);
  }

  /* ---------- Report ---------- */
  const card = (title, ...kids) => el('section', { class: 'rep' }, el('h2', { text: title }), ...kids);
  function bars(title, rows, total, note, unit) {
    const top = Math.max(...rows.map(r => r[1]));
    return el('div', { class: unit ? 'chart wide' : 'chart' }, el('h3', { text: title }), el('ul', { class: 'hbars' }, rows.map(([k, v]) => el('li', { title: unit ? `${k}: ${plural(v, unit)}` : `${k}: ${plural(v, 'song')}, ${Math.round(v / total * 100)}%` },
      el('span', { class: 'k', text: k }), el('span', { class: 'track' }, el('i', { style: `width:${v / top * 100}%` })), el('span', { class: 'v', text: nf.format(v) })))), note && el('p', { class: 'note', text: note }));
  }
  function draw(info) {
    const { songs, lists } = report, box = $('#results'), out = [];
    const hours = songs.reduce((a, s) => a + (s.len || 0), 0) / 3600, artists = new Set(songs.map(s => Mix.norm(s.artist)).filter(Boolean)).size;
    const gen = Mix.count(songs, s => s.gen), noGen = songs.filter(s => !s.gen.length).length;
    const bpms = songs.map(s => s.bpm).filter(Boolean).sort((a, b) => a - b), mid = bpms.length ? Math.round(bpms[bpms.length >> 1]) : null, shaped = songs.filter(s => s.an && s.an.rows);
    const tiles = [[nf.format(songs.length), 'songs'], [nf.format(Math.round(hours)), 'hours of music'], [nf.format(artists), 'artists'], [mid ?? 'Unknown', 'BPM in the middle'], [nf.format(songs.filter(s => !s.plays).length), 'never played in rekordbox']];
    if (!xml) tiles.pop();
    const notes = [];
    if (info.copies) notes.push(`${plural(info.copies, 'extra copy', 'extra copies')} of the same title and artist counted once`);
    if (xml) for (const [k, t] of [['streaming', 'from streaming services or with no audio file'], ['samples', 'samples, demos or under 30 seconds'], ['long', 'longer than 20 minutes']]) if (xml.skipped[k]) notes.push(`${nf.format(xml.skipped[k])} skipped (${t})`);
    if (info.left) notes.push(`${nf.format(info.left)} left out because you asked`);
    if (info.failed) notes.push(`${plural(info.failed, 'analysis file')} couldn’t be read`);
    out.push(card('Your library', el('dl', { class: 'tiles' }, tiles.map(([v, k]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v })))),
      notes.length > 0 && el('p', { class: 'note', text: notes.join('. ') + '.' })));

    const lib = el('div', { class: 'charts' });
    if (gen.length) lib.append(bars('Genres', gen.slice(0, 8), songs.length, noGen ? `${nf.format(noGen)} have no usable genre. A song can count in more than one.` : 'A song can count in more than one.'));
    const dec = new Map(); for (const s of songs) if (s.year) { const k = Math.floor(s.year / 10) * 10; dec.set(k, (dec.get(k) || 0) + 1); }
    const noYear = songs.filter(s => !s.year).length;
    if (dec.size) lib.append(bars('Decades', [...dec].sort((a, b) => a[0] - b[0]).slice(-8).map(([k, v]) => [k + 's', v]), songs.length, noYear ? `${nf.format(noYear)} have no year. Edits often carry the edit’s year, not the original’s.` : ''));
    if (bpms.length) {
      const b = new Map(); for (const x of bpms) { const k = x < 70 ? 60 : x >= 170 ? 170 : Math.floor(x / 10) * 10; b.set(k, (b.get(k) || 0) + 1); }
      lib.append(bars('Tempo', [...b].sort((p, q) => p[0] - q[0]).map(([k, v]) => [k === 60 ? 'Under 70' : k === 170 ? '170 and up' : `${k} to ${k + 9}`, v]), songs.length, 'In BPM. rekordbox sometimes counts a song at double speed.'));
    }
    const keys = Mix.count(songs, s => s.cam ? s.cam.n + s.cam.m : null);
    if (keys.length) lib.append(bars('Keys', keys.slice(0, 8), songs.length, 'The eight most common, as Camelot codes. Next-door numbers mix well.'));
    const played = songs.filter(s => s.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 8);
    if (played.length >= 3) lib.append(bars('Most played', played.map(s => [name(s), s.plays]), songs.length, 'rekordbox only counts plays it saw itself.', 'play'));
    if (lib.children.length) out.push(lib);

    if (lists.some(l => l.songs.length >= 5)) out.push(setCard());
    out.push(mixCard(shaped));
    if (xml && dirs) out.push(el('p', { class: 'note', text: `Analysis files matched ${nf.format(info.matched)} of ${nf.format(xml.songs.length)} songs in your collection, by file name and length.` }));
    box.replaceChildren(...out); drawSet(); if (firstPick) choose(firstPick);
  }

  /* Sets */
  let drawSet = () => {}, firstPick = null;
  function setCard() {
    const { songs, lists } = report, usable = lists.filter(l => l.songs.length >= 5).sort((a, b) => b.dated - a.dated);
    const sel = el('select', { id: 'set-pick' }, usable.map((l, i) => el('option', { value: i, text: `${l.name} (${plural(l.songs.length, 'song')})` }))), host = el('div');
    drawSet = () => {
      const r = Mix.readSet(songs, usable[+sel.value || 0].songs), n = r.list.length;
      const lines = [];
      if (r.tempoN) lines.push(el('p', { class: 'finding' }, el('b', { text: `${r.tempoOk} of ${r.tempoN}` }), ' changes stay within 6% on tempo, counting half and double time.'));
      if (r.keyN) lines.push(el('p', { class: 'finding' }, el('b', { text: `${r.keyOk} of ${r.keyN}` }), ` changes land on keys that go together. The same songs in random order would average about ${Math.round(r.keyChance * r.keyN)}.`));
      const table = el('details', {}, el('summary', { text: 'See every change as a list' }), el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Song', 'BPM', 'Key', 'Into the next song'].map(t => el('th', { scope: 'col', text: t })))),
        el('tbody', {}, r.list.map((s, i) => el('tr', {}, el('td', { text: name(s) }), el('td', { text: s.bpm ?? '' }), el('td', { text: s.key ?? '' }), el('td', { text: r.moves[i] ? Mix.why(s, r.moves[i].b, r.moves[i].f) : '' })))))));
      const fx = r.fixes.length > 0 && el('div', {}, el('h3', { text: 'Bridges for the hardest changes' }), el('p', { class: 'muted', text: 'A song you already own that sits between the two.' }), el('ol', { class: 'bridges' }, r.fixes.map(f => el('li', {},
        el('span', { text: name(f.a) }, el('small', { text: `${f.a.bpm} BPM, ${f.a.key || 'key unknown'}` })), el('span', { class: 'via' }, el('b', { text: name(f.best.x) }), el('small', { text: `${f.best.x.bpm} BPM, ${f.best.x.key || 'key unknown'}` })), el('span', { text: name(f.b) }, el('small', { text: `${f.b.bpm} BPM, ${f.b.key || 'key unknown'}` }))))));
      host.replaceChildren(setChart(r), ...lines, ...(fx ? [fx] : []), table);
    };
    sel.addEventListener('change', drawSet);
    return card('Your sets', el('p', { class: 'muted', text: 'Playlists with a date in the name come first, since those are probably real sets. This reads the playlist’s order, which may not be the order you played.' }), el('label', { for: 'set-pick', text: 'Playlist' }), sel, host);
  }
  function setChart(r) {
    const W = Math.max(300, Math.min(1024, $('#results').clientWidth || 900)), H = 240, L = 40, R = 14, T = 14, B = 34, pts = r.list.map((s, i) => ({ s, i })).filter(p => p.s.bpm);
    const lo = Math.floor(Math.min(...pts.map(p => p.s.bpm)) / 10) * 10, hi = Math.max(lo + 20, Math.ceil(Math.max(...pts.map(p => p.s.bpm)) / 10) * 10);
    const X = i => L + (W - L - R) * (r.list.length < 2 ? 0 : i / (r.list.length - 1)), Y = b => T + (H - T - B) * (1 - (b - lo) / (hi - lo));
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'setline', role: 'img', 'aria-label': 'Tempo of each song in playlist order' });
    const step = hi - lo > 60 ? 20 : 10; for (let b = lo; b <= hi; b += step) s.append(svg('line', { x1: L, x2: W - R, y1: Y(b), y2: Y(b), class: 'grid' }), Object.assign(svg('text', { x: L - 8, y: Y(b) + 4, 'text-anchor': 'end' }), { textContent: b }));
    s.append(Object.assign(svg('text', { x: L, y: H - 8 }), { textContent: 'First song' }), Object.assign(svg('text', { x: W - R, y: H - 8, 'text-anchor': 'end' }), { textContent: 'Last song' }));
    s.append(svg('path', { d: pts.map((p, k) => `${k ? 'L' : 'M'}${X(p.i).toFixed(1)} ${Y(p.s.bpm).toFixed(1)}`).join(''), class: 'line' }));
    const dots = pts.length <= 60 ? pts.map(p => { const c = svg('circle', { cx: X(p.i), cy: Y(p.s.bpm), r: 4, class: 'dot' }); s.append(c); return c; }) : [];
    const mark = svg('circle', { r: 6, class: 'mark', visibility: 'hidden' }); s.append(mark);
    const tip = el('p', { class: 'charttip', 'aria-hidden': 'true', text: 'Tempo in BPM. Point at the line to see each song.' });
    const move = e => { const q = s.getBoundingClientRect(), x = (e.clientX - q.left) / q.width * W; let p = pts[0]; for (const k of pts) if (Math.abs(X(k.i) - x) < Math.abs(X(p.i) - x)) p = k; mark.setAttribute('cx', X(p.i)); mark.setAttribute('cy', Y(p.s.bpm)); mark.setAttribute('visibility', 'visible'); tip.textContent = `${p.i + 1}. ${name(p.s)}, ${p.s.bpm} BPM${p.s.key ? ', ' + p.s.key : ''}`; };
    s.addEventListener('pointermove', move); s.addEventListener('pointerdown', move);
    return el('figure', { class: 'setfig' }, tip, s);
  }

  /* One song: how it's built, and what goes with it */
  let choose = () => {};
  function mixCard(shaped) {
    const { songs } = report, q = el('input', { type: 'search', id: 'song-q', placeholder: 'Type a title or artist', autocomplete: 'off', spellcheck: 'false' }), hits = el('ul', { class: 'hits' }), host = el('div', { 'aria-live': 'polite' });
    const idx = songs.map(s => Mix.norm(name(s)));
    q.addEventListener('input', () => {
      const w = Mix.norm(q.value).split(' ').filter(Boolean); if (!w.length || w.join('').length < 2) { hits.replaceChildren(); return; }
      const f = []; for (let i = 0; i < idx.length && f.length < 8; i++) if (w.every(x => idx[i].includes(x))) f.push(songs[i]);
      hits.replaceChildren(...(f.length ? f.map(s => { const b = el('button', { type: 'button', text: name(s) }); b.addEventListener('click', () => { q.value = ''; hits.replaceChildren(); choose(s); }); return el('li', {}, b); }) : [el('li', { class: 'muted', text: 'No song in your library matches that.' })]));
    });
    choose = s => {
      const p = Mix.picks(songs, s), meta = [s.bpm && s.bpm + ' BPM', s.key, s.gen.join(', '), s.year].filter(Boolean).join(' · ');
      host.replaceChildren(...[el('h3', { class: 'picked', text: name(s) }), meta && el('p', { class: 'muted', text: meta }), s.an && s.an.rows ? shape(s) : dirs ? el('p', { class: 'note', text: 'No analysis file matched this song, so there’s no picture of how it’s built.' }) : null,
        el('h3', { text: 'Goes well with' }), p.length ? el('ol', { class: 'mixlist' }, p.map(x => { const b = el('button', { type: 'button', class: 'linkish', text: name(x.b) }); b.addEventListener('click', () => { choose(x.b); host.scrollIntoView({ block: 'nearest' }); });
          return el('li', {}, el('div', {}, b, x.stretch && el('span', { class: 'tag', text: 'Stretch pick' })), el('p', { text: Mix.why(s, x.b, x.f) + (x.stretch ? `, but a different genre (${x.b.gen[0]})` : '') + '.' })); }))
          : el('p', { class: 'muted', text: s.bpm ? 'Nothing in your library is close enough in tempo and key.' : 'This song has no tempo in rekordbox, so there’s nothing to match on.' })].filter(Boolean));
    };
    const inList = new Set(report.lists.flatMap(l => l.dated ? l.songs : []));
    firstPick = [...shaped].sort((a, b) => inList.has(b.i) - inList.has(a.i) || b.plays - a.plays)[0] || songs.filter(s => s.bpm && s.cam).sort((a, b) => inList.has(b.i) - inList.has(a.i) || b.plays - a.plays)[0] || songs[0];
    return card('What mixes with this?', el('p', { class: 'muted', text: 'Pick any song you own. These follow simple rules (tempo and key first, then genre, energy and year), not a trained model.' }), el('label', { for: 'song-q', text: 'Song' }), q, hits, host);
  }
  function shape(s) {
    const a = s.an, L = RB.levels(a.rows), n = a.measures, box = el('figure', { class: 'measure shape' });
    const starts = [0]; for (let k = 0; k < n; k++) starts.push(starts[k] + (a.rows[k * RB.ROW + 50] << 8 | a.rows[k * RB.ROW + 51]));
    const ph = (a.phrases || []).filter((p, i, all) => p[1] && (!i || all[i - 1][1] !== p[1]));
    if (ph.length) { let last = -99; const strip = el('b', { class: 'phr' }); for (const [m, k] of ph) { const x = (m - 1) / n * 100; if (x - last < 9 || x > 93) continue; last = x; strip.append(el('i', { style: `left:${x}%`, text: k })); } box.append(el('div', { class: 'phrow' }, el('span', { text: '' }), strip)); }
    for (const [lab, key, cls] of [['High', 'high', 'b3'], ['Mid', 'mid', 'b2'], ['Low', 'low', 'b1']]) {
      const top = Math.max(0.01, ...L[key]), g = svg('svg', { viewBox: `0 0 ${n * 10} 44`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
      L[key].forEach((v, i) => { const h = Math.max(0.5, v / top * 42); g.append(svg('rect', { x: i * 10 + 1, y: 44 - h, width: 8, height: h, class: cls })); });
      box.append(el('div', {}, el('span', { text: lab }), g));
    }
    const out = (a.phrases || []).find((p, i, all) => p[1] === 'outro' && i > 0), base = el('figcaption', { text: `${n} measures, left to right. Each band is scaled to its own loudest measure.${out ? ` The outro starts at measure ${out[0]} (${clock((a.start + starts[out[0] - 1]) / 1000)}).` : ''}` });
    box.append(base); box.setAttribute('aria-label', `Low, mid and high levels across ${n} measures`); return box;
  }

  /* ---------- Wire up ---------- */
  const fromInput = i => i.addEventListener('change', () => { take([...i.files].map(f => ({ f, path: f.webkitRelativePath || f.name }))).catch(e => say('#try-status', e.message, true)); i.value = ''; });
  ['#pick-xml', '#pick-dir'].forEach(s => fromInput($(s)));
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', async e => {
    e.preventDefault(); const ents = [...(e.dataTransfer.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean), loose = [...e.dataTransfer.files].map(f => ({ f, path: f.name }));
    try { if (ents.length) { const out = []; for (const x of ents) await walk(x, '', out); await take(out); } else await take(loose); } catch (err) { say('#try-status', 'I couldn’t open that: ' + err.message, true); }
  });
  $('#go').addEventListener('click', build);
  for (const b of document.querySelectorAll('[data-copy]')) b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); } catch (e) { /* the path is on the page to copy by hand */ } });

  // The save box starts ticked (Sathvik's decision), except where the clock says EU, EEA, UK or Switzerland, whose rules need an empty box.
  let zone = ''; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* unknown */ }
  const strict = /^(Europe\/|GB|Eire|Arctic\/Longyearbyen|Atlantic\/(Canary|Madeira|Azores|Reykjavik|Faroe)|Africa\/Ceuta|Asia\/(Nicosia|Famagusta)|America\/(Cayenne|Guadeloupe|Martinique)|Indian\/(Reunion|Mayotte))/.test(zone);
  MuStore.isOpen().then(ok => {
    saveOn = ok; $('#keep').checked = ok && !strict; $('#keep').disabled = !ok; $('#extra').hidden = !ok;
    if (!ok) $('#keep-text').textContent = 'Saving isn’t switched on right now, so everything stays on this device.';
  });
  const del = location.hash.match(/^#delete=([0-9a-f-]{36})\.([0-9a-f]{24})$/);
  if (del) {
    const b = el('button', { type: 'button', class: 'btn', text: 'Delete my library' }), box = $('#delete-box'); box.hidden = false; box.append(el('p', {}, el('b', { text: 'This is your private delete link. ' }), 'It removes the library you saved with it, for good.'), b);
    b.addEventListener('click', async () => { b.disabled = true; try { const ok = await MuStore.remove(del[1], del[2]); box.replaceChildren(el('p', { text: ok ? 'Deleted. Your library is gone from the database.' : 'That link didn’t match a saved library. It may already be deleted.' })); history.replaceState(null, '', location.pathname); } catch (e) { b.disabled = false; box.append(el('p', { class: 'bad', text: `That didn’t work (${e.message}). Try again in a minute.` })); } });
  }
  window.MuPage = { take };   // for tests
})();
