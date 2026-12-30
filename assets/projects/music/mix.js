/* AI Music Software: library stats and "what mixes with this" (also runs in Node). Plain rules, not a trained model:
   tempo and key count most, then genre, energy and year. */
(function (root) {
  'use strict';
  /* Keys on the Camelot wheel: "Em" -> {n: 9, m: 'A'} */
  const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }, MAJ = {}, MIN = {};
  for (let i = 0; i < 12; i++) { MAJ[(i * 7) % 12] = (i + 7) % 12 + 1; MIN[(9 + i * 7) % 12] = (i + 7) % 12 + 1; }   // C = 8B, Am = 8A
  function camelot(k) {
    if (!k) return null; const s = k.trim(); let m = s.match(/^(1[0-2]|[1-9])\s*([ABab])$/); if (m) return { n: +m[1], m: m[2].toUpperCase() };
    m = s.match(/^([A-Ga-g])\s*([#♯b♭]?)\s*(m|min|minor|maj|major)?$/); if (!m) return null;
    const p = (PC[m[1].toLowerCase()] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? 11 : 0)) % 12, minor = /^m(in|inor)?$/.test(m[3] || '');
    return { n: (minor ? MIN : MAJ)[p], m: minor ? 'A' : 'B' };
  }
  const keyFit = (a, b) => {   // 1 same, .9 neighbour or relative, .5 nearly, .45 unknown, .1 clash
    if (!a || !b) return 0.45; const d = Math.min((a.n - b.n + 12) % 12, (b.n - a.n + 12) % 12);
    return d === 0 && a.m === b.m ? 1 : (d === 0 || (d === 1 && a.m === b.m)) ? 0.9 : d === 1 ? 0.5 : 0.1;
  };
  // Smallest tempo change needed, as a percent, allowing half and double time.
  function tempoGap(a, b) {
    if (!a || !b) return null; let best = null;
    for (const f of [1, 2, 0.5]) { const p = (b * f / a - 1) * 100; if (!best || Math.abs(p) < Math.abs(best.pct) - (f === 1 ? 0 : 0.5)) best = { pct: p, f }; }
    return best;
  }
  const tempoFit = g => { if (!g) return 0; const p = Math.abs(g.pct); return p <= 2 ? 1 : p <= 6 ? 1 - (p - 2) / 8 : p <= 10 ? 0.2 : 0; };

  /* Genres are messy ("Hip-Hop & RNB", "House / Electro"), so split them and merge spellings. */
  const SAME = [[/^(hip[\s-]*hop|rap|hiphop)$/, 'Hip Hop'], [/^(r\s*&\s*b|rnb|r and b|r'n'b|r’n’b)$/, 'R&B'], [/^(electro|electronic|electronica|edm)$/, 'Electronic'], [/^(drum\s*(&|and|n)\s*bass|dnb|d&b)$/, 'Drum & Bass']];
  const NOISE = /^(hits|edits?|club|other|unknown|misc|music|dj|remix(es)?|intro|clean|dirty|none|genre|\d+)$/;
  function genres(g) {
    if (!g) return []; const out = new Set();
    const t = g.toLowerCase().replace(/r\s*&\s*b/g, 'rnb').replace(/drum\s*(&|and|n)\s*bass/g, 'dnb');
    for (let x of t.split(/[\/,;|&]| x | and /)) {
      x = x.replace(/^(\d0'?s|\d{4}'?s|old school|classic)\s+/, '').trim(); if (!x || /www|\.com/.test(x) || NOISE.test(x)) continue;
      const hit = SAME.find(([r]) => r.test(x)); out.add(hit ? hit[1] : x.replace(/(^|[\s-])\w/g, c => c.toUpperCase()));
    }
    return [...out];
  }
  const norm = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const baseTitle = s => norm(s).replace(/\s*[([].*$/, '').replace(/\s+(ft|feat)\.? .*$/, '').trim() || norm(s);

  /* One entry per title and artist. Returns the kept songs and where every old index went. */
  function dedupe(songs) {
    const at = new Map(), keep = [], to = [];
    songs.forEach((s, i) => {
      const k = norm(s.artist) + '~' + norm(s.title); let j = at.get(k);
      if (j === undefined) { j = keep.length; at.set(k, j); keep.push(s); }
      else { const o = keep[j], plays = Math.max(o.plays, s.plays); if (!o.an && s.an) keep[j] = s; keep[j].plays = plays; }
      to[i] = j;
    });
    return { songs: keep, to };
  }
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  function prepare(songs, levels) {
    songs.forEach((s, i) => { s.i = i; s.cam = camelot(s.key); s.gen = genres(s.genre); s.base = baseTitle(s.title); s.energy = s.an && s.an.rows ? mean(levels(s.an.rows).all) : null; });
    return songs;
  }

  function fit(a, b) {
    const g = tempoGap(a.bpm, b.bpm), t = tempoFit(g), k = keyFit(a.cam, b.cam);
    const shared = a.gen.filter(x => b.gen.includes(x)), gf = !a.gen.length || !b.gen.length ? 0.4 : shared.length ? 1 : 0;
    const e = a.energy === null || b.energy === null ? 0.5 : Math.max(0, 1 - Math.abs(a.energy - b.energy) * 4);
    const y = !a.year || !b.year ? 0.4 : Math.max(0, 1 - Math.abs(a.year - b.year) / 20);
    return { score: t === 0 ? 0 : 0.4 * t + 0.3 * k + 0.15 * gf + 0.08 * e + 0.07 * y, t, k, gf, shared, gap: g };
  }
  function why(a, b, f) {
    const out = [];
    if (f.gap) { const p = Math.abs(f.gap.pct); out.push((p < 0.5 ? 'Same tempo' : `${p.toFixed(p < 10 ? 1 : 0)}% tempo change`) + (f.gap.f !== 1 ? (f.gap.f === 2 ? ' at half time' : ' at double time') : '')); } else out.push('Tempo unknown');
    out.push(!a.cam || !b.cam ? 'key unknown' : f.k === 1 ? 'same key' : f.k >= 0.9 ? 'keys that go together' : f.k >= 0.5 ? 'keys nearly go together' : 'keys clash');
    if (f.shared.length) out.push('both ' + f.shared[0]);
    return out.join(', ');
  }
  function picks(songs, a, n = 8) {
    const all = songs.filter(b => b !== a && b.base !== a.base).map(b => ({ b, f: fit(a, b) })).filter(x => x.f.score > 0.45)
      .sort((x, y) => y.f.score - x.f.score || y.b.plays - x.b.plays || x.b.i - y.b.i);
    const out = [], seen = new Set(), by = {};
    const take = x => { const w = norm(x.b.artist); if (seen.has(x.b.base) || (by[w] || 0) >= 2) return false; seen.add(x.b.base); by[w] = (by[w] || 0) + 1; out.push(x); return true; };
    const wild = a.gen.length ? all.find(x => x.b.gen.length && !/tool/i.test(x.b.genre) && !/countdown/i.test(x.b.title) && !x.f.shared.length && x.f.t >= 0.75 && x.f.k >= 0.9) : null;
    for (const x of all) { if (out.length >= n - (wild ? 1 : 0)) break; if (x !== wild) take(x); }
    if (wild && take(wild)) out[out.length - 1].stretch = true;
    return out;
  }
  /* A playlist in order: every change of song, and a library song that would bridge the hardest ones. */
  function readSet(songs, order) {
    const list = order.map(i => songs[i]).filter((s, i, a) => s && s !== a[i - 1]), moves = [];
    for (let i = 0; i + 1 < list.length; i++) moves.push({ i, a: list[i], b: list[i + 1], f: fit(list[i], list[i + 1]) });
    // How often two songs from this list would fit on key if it were in random order.
    let hit = 0, all = 0; const ks = list.filter(s => s.cam);
    for (let i = 0; i < ks.length; i++) for (let j = 0; j < ks.length; j++) if (i !== j) { all++; if (keyFit(ks[i].cam, ks[j].cam) >= 0.9) hit++; }
    const known = moves.filter(m => m.f.gap), keyed = moves.filter(m => m.a.cam && m.b.cam);
    const hard = known.filter(m => m.f.t < 0.5).concat(keyed.filter(m => m.f.k < 0.5 && m.f.gap && m.f.t >= 0.5))
      .sort((x, y) => (x.f.score || x.f.k * 0.1) - (y.f.score || y.f.k * 0.1)), used = new Set(list.map(s => s.base)), fixes = [];
    for (const m of hard) {
      if (fixes.length >= 3) break; let best = null;
      for (const x of songs) { if (used.has(x.base)) continue; const p = fit(m.a, x), q = fit(x, m.b), s = Math.min(p.score, q.score); if (p.t >= 0.5 && q.t >= 0.5 && p.k >= 0.5 && q.k >= 0.5 && (!best || s > best.s)) best = { x, p, q, s }; }
      if (best && best.s > m.f.score) { fixes.push({ ...m, best }); used.add(best.x.base); }
    }
    return { list, moves, tempoOk: known.filter(m => m.f.t >= 0.5).length, tempoN: known.length, keyOk: keyed.filter(m => m.f.k >= 0.9).length, keyN: keyed.length, keyChance: all ? hit / all : null, fixes };
  }
  const count = (songs, f) => { const c = new Map(); for (const s of songs) for (const k of [].concat(f(s) ?? [])) c.set(k, (c.get(k) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1]); };
  const api = { camelot, genres, dedupe, prepare, fit, why, picks, readSet, count, mean, norm, baseTitle, tempoGap };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Mix = api;
})(typeof self !== 'undefined' ? self : this);
