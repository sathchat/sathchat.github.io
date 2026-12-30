/* AI Music Software: reads rekordbox files in the browser (also runs in Node 18+).
   - parseXML(text): the collection export (File > Export Collection in xml format): songs and playlists
   - readAnalysis({dat, ext, ex2, ex3}): one song's ANLZ files (ArrayBuffers) -> one 53-byte row per measure
   Unknown values stay null. Nothing here touches the network.
   What the .2EX and .3EX sections mean was worked out from sample files, not from published documentation. */
(function (root) {
  'use strict';
  const ROW = 53;   // bytes per measure: 16 low, 16 mid, 16 high, vocals, phrase number, length in ms (2 bytes), energy

  /* ---------- XML export ---------- */
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unesc = s => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] || m));
  const attrs = s => { const o = {}; for (const m of s.matchAll(/([\w:]+)="([^"]*)"/g)) o[m[1]] = unesc(m[2]).trim(); return o; };
  const num = (v, zeroOk) => { const n = Number(v); return v === undefined || v === '' || !Number.isFinite(n) || (!zeroOk && n <= 0) ? null : n; };
  const baseName = p => String(p || '').split(/[\\/]/).pop();
  const decodePath = p => { try { return decodeURIComponent(p); } catch (e) { return p; } };
  const AUDIO = /\.(mp3|m4a|mp4|aac|wav|aiff?|flac|alac|ogg)$/i;

  function parseXML(text) {
    if (!/<DJ_PLAYLISTS/.test(text.slice(0, 2000))) throw new Error('That XML isn’t a rekordbox collection export.');
    const cut = text.indexOf('<PLAYLISTS'), coll = cut < 0 ? text : text.slice(0, cut), lists = cut < 0 ? '' : text.slice(cut);
    const songs = [], skipped = { streaming: 0, samples: 0, long: 0 }, byId = new Map(), byLoc = new Map();
    for (const m of coll.matchAll(/<TRACK((?:\s+[\w:]+="[^"]*")+)\s*\/?>/g)) {
      const a = attrs(m[1]); if (!a.TrackID) continue;
      const path = decodePath(a.Location || ''), file = baseName(path), len = num(a.TotalTime);
      if (!AUDIO.test(file)) { skipped.streaming++; continue; }   // streaming services have no audio file
      if (/loop samples/i.test(a.Genre || '') || /\/rekordbox\/Sampler\//i.test(path) || /\/Demo Tracks\//i.test(path) || (len !== null && len < 30)) { skipped.samples++; continue; }
      if (len !== null && len > 1200) { skipped.long++; continue; }   // mixes and videos, not songs
      const year = num(a.Year);
      const s = { title: a.Name || file.replace(AUDIO, ''), artist: a.Artist || null, remixer: a.Remixer || null, genre: a.Genre || null,
        year: year && year >= 1900 && year <= 2100 ? year : null, key: a.Tonality || null, bpm: num(a.AverageBpm), len, plays: num(a.PlayCount, true) || 0, file };
      byId.set(a.TrackID, songs.length); byLoc.set(a.Location, songs.length); songs.push(s);
    }
    const playlists = [], stack = [];
    for (const m of lists.matchAll(/<NODE((?:\s+[\w:]+="[^"]*")+)\s*(\/?)>|<\/NODE>|<TRACK\s+Key="([^"]*)"\s*\/>/g)) {
      if (m[1]) {
        const a = attrs(m[1]), node = { name: a.Name || 'Untitled', byLoc: a.KeyType === '1', songs: [], list: a.Type === '1' };
        if (node.list) playlists.push(node); if (!m[2]) stack.push(node);
      } else if (m[3] !== undefined) {
        const n = stack[stack.length - 1]; if (!n) continue;
        const i = n.byLoc ? byLoc.get(unesc(m[3])) : byId.get(m[3]); if (i !== undefined) n.songs.push(i);
      } else stack.pop();
    }
    return { songs, skipped, playlists: playlists.filter(p => p.songs.length).map(p => ({ name: p.name, songs: p.songs, dated: /\b\d{1,4}[\/.\-_]\d{1,2}([\/.\-_]\d{1,4})?\b/.test(p.name) })) };
  }

  /* ---------- Analysis files ---------- */
  function sections(buf, want) {
    const v = new DataView(buf), out = {}; if (buf.byteLength < 12 || v.getUint32(0) !== 0x504D4149) return out;   // "PMAI"
    let o = v.getUint32(4);
    while (o + 12 <= buf.byteLength) {
      const tag = String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)), h = v.getUint32(o + 4), l = v.getUint32(o + 8);
      if (l < 12 || h > l || o + l > buf.byteLength) break;
      if (want.includes(tag) && !out[tag]) out[tag] = { v: new DataView(buf, o, l), h, l };
      o += l;
    }
    return out;
  }
  function songPath(sec) {
    if (!sec) return ''; let s = ''; const n = Math.min(sec.l, sec.h + sec.v.getUint32(12));
    for (let i = sec.h; i + 1 < n; i += 2) { const c = sec.v.getUint16(i); if (c) s += String.fromCharCode(c); }
    return s;
  }
  // Phrase labels depend on the mood rekordbox gave the song.
  const LABEL = {
    1: { 1: 'intro', 2: 'up', 3: 'down', 5: 'chorus', 6: 'outro' },
    2: { 1: 'intro', 2: 'verse 1', 3: 'verse 2', 4: 'verse 3', 5: 'verse 4', 6: 'verse 5', 7: 'verse 6', 8: 'bridge', 9: 'chorus', 10: 'outro' },
    3: { 1: 'intro', 2: 'verse 1', 3: 'verse 1', 4: 'verse 1', 5: 'verse 2', 6: 'verse 2', 7: 'verse 2', 8: 'bridge', 9: 'chorus', 10: 'outro' },
  };
  const MOOD = { 1: 'high', 2: 'mid', 3: 'low' };
  // Files exported to a USB stick have this section scrambled with a fixed pattern (documented by the Deep Symmetry project).
  const MASK = [0xCB, 0xE1, 0xEE, 0xFA, 0xE5, 0xEE, 0xAD, 0xEE, 0xE9, 0xD2, 0xE9, 0xEB, 0xE1, 0xE9, 0xF3, 0xE8, 0xE9, 0xF4, 0xE1];
  function phrases(sec) {
    if (!sec || sec.l < 34) return null;
    const n = sec.v.getUint16(16); let b = new Uint8Array(sec.v.buffer, sec.v.byteOffset, sec.l);
    if (sec.v.getUint16(18) > 3) b = b.map((x, i) => i < 18 ? x : x ^ ((MASK[(i - 18) % 19] + n) & 255));
    const u = i => b[i] << 8 | b[i + 1], mood = u(18), size = sec.v.getUint32(12), list = [];
    if (!LABEL[mood] || size < 6) return null;
    for (let i = 0, o = sec.h; i < n && o + 6 <= sec.l; i++, o += size) list.push({ beat: u(o + 2), kind: LABEL[mood][u(o + 4)] || null });
    return list.length ? { mood: MOOD[mood], list } : null;
  }
  // The second BPM reading sits under key "d11" in the .3EX file (MessagePack).
  function secondBpm(buf) {
    if (!buf) return null;
    const b = new Uint8Array(buf), v = new DataView(buf);
    for (let i = 0; i + 12 < b.length; i++) if (b[i] === 0xA3 && b[i + 1] === 0x64 && b[i + 2] === 0x31 && b[i + 3] === 0x31) {
      const t = b[i + 4], x = t === 0xCB ? v.getFloat64(i + 5) : t === 0xCA ? v.getFloat32(i + 5) : t === 0xCD ? v.getUint16(i + 5) : t === 0xCC ? b[i + 5] : t < 0x80 ? t : null;
      return x > 20 && x < 400 ? Math.round(x * 100) / 100 : null;
    }
    return null;
  }

  function readAnalysis({ dat, ext, ex2, ex3 }) {
    if (!dat) return null;
    const D = sections(dat, ['PPTH', 'PQTZ']), X = ext ? sections(ext, ['PSSI', 'PWV3', 'PWV5']) : {}, W = ex2 ? sections(ex2, ['PWV7', 'PVDI']) : {};
    const out = { file: baseName(songPath(D.PPTH)), len: null, bpm: null, bpm2: secondBpm(ex3), mood: null, phrases: null, start: null, measures: 0, odd: 0, midPhrases: null, energyFrom: null, rows: null };
    const wave = W.PWV7, voc = W.PVDI;
    const waveN = wave ? Math.min(wave.v.getUint32(16), Math.floor((wave.l - wave.h) / 3)) : 0, vocN = voc ? Math.min(voc.v.getUint32(20), voc.l - voc.h) : 0;
    if (waveN) out.len = waveN / 150;
    const g = D.PQTZ; if (!g || g.l < g.h + 8) return out;
    const beats = []; for (let o = g.h; o + 8 <= g.l; o += 8) beats.push([g.v.getUint16(o), g.v.getUint32(o + 4)]);
    out.bpm = g.v.getUint16(g.h + 2) / 100 || null;
    const ones = []; beats.forEach((b, i) => { if (b[0] === 1) ones.push(i); });
    if (ones.length < 3) return out;
    const ph = phrases(X.PSSI);
    // Each phrase starts at the measure holding its first beat (beats count from 1).
    const phStart = ph ? ph.list.map(p => { let k = 0; while (k + 1 < ones.length && ones[k + 1] <= p.beat - 1) k++; return k; }) : [];
    // Energy: height of the waveform (0-31), as a share of the song's tallest point.
    const hs = X.PWV3 || X.PWV5, two = !X.PWV3, hN = hs ? Math.min(hs.v.getUint32(16), Math.floor((hs.l - hs.h) / (two ? 2 : 1))) : 0;
    const height = i => two ? hs.v.getUint16(hs.h + i * 2) >> 2 & 31 : hs.v.getUint8(hs.h + i) & 31;
    let peak = 0; for (let i = 0; i < hN; i++) peak = Math.max(peak, height(i));
    if (peak) out.energyFrom = two ? 'PWV5' : 'PWV3';
    if (ph) { const on = new Set(ones); out.midPhrases = ph.list.filter((p, i) => i > 0 && !on.has(p.beat - 1)).length; }
    const n = ones.length - 1, rows = new Uint8Array(n * ROW), dv = new DataView(rows.buffer); let cur = -1;
    for (let k = 0; k < n; k++) {
      const a = beats[ones[k]][1], z = beats[ones[k + 1]][1], o = k * ROW;
      if (ones[k + 1] - ones[k] !== 4) out.odd++;
      for (let s = 0; s < 16; s++) {
        let i = Math.floor((a + (z - a) * s / 16) * 0.15), j = Math.max(i + 1, Math.floor((a + (z - a) * (s + 1) / 16) * 0.15)), c = 0, L = 0, M = 0, H = 0;
        for (; i < j && i < waveN; i++) { const q = wave.h + i * 3; L += wave.v.getUint8(q); M += wave.v.getUint8(q + 1); H += wave.v.getUint8(q + 2); c++; }
        if (c) { rows[o + s] = Math.round(L / c); rows[o + 16 + s] = Math.round(M / c); rows[o + 32 + s] = Math.round(H / c); }
      }
      let vs = 0, vc = 0; const step = 1024 / 22050 * 1000;
      for (let i = Math.floor(a / step); i < z / step && i < vocN; i++) { vs += voc.v.getUint8(voc.h + i); vc++; }
      rows[o + 48] = vc ? Math.min(200, Math.round(vs / vc * 50)) : 255;   // 0-4 times 50; 255 = unknown
      while (cur + 1 < phStart.length && phStart[cur + 1] <= k) cur++;
      rows[o + 49] = cur + 1;                                              // 1 = first phrase; 0 = unknown
      dv.setUint16(o + 50, Math.min(65535, z - a));
      if (peak) { let t = 0, c = 0; for (let i = Math.floor(a * 0.15); i < z * 0.15 && i < hN; i++) { t += height(i); c++; } rows[o + 52] = c ? Math.round(t / c / peak * 255) : 0; }
    }
    out.start = beats[ones[0]][1]; out.measures = n; out.hasWave = waveN > 0; out.rows = waveN ? rows : null;
    if (ph) { out.mood = ph.mood; out.phrases = ph.list.map((p, i) => [phStart[i] + 1, p.kind]); }   // [measure it starts on, label]
    return out;
  }

  // Average level of each band in each measure, 0 to 1, for drawing and for comparing songs.
  function levels(rows) {
    const n = rows.length / ROW, out = { low: [], mid: [], high: [], all: [], voc: [] };
    for (let k = 0; k < n; k++) {
      const s = [0, 0, 0]; for (let b = 0; b < 3; b++) for (let i = 0; i < 16; i++) s[b] += rows[k * ROW + b * 16 + i];
      out.low.push(s[0] / 16 / 127); out.mid.push(s[1] / 16 / 127); out.high.push(s[2] / 16 / 127); out.all.push((s[0] + s[1] + s[2]) / 48 / 127);
      const v = rows[k * ROW + 48]; out.voc.push(v === 255 ? null : v / 200);
    }
    return out;
  }

  /* Join: match analyses to songs by file name, then by length (rekordbox doesn't store the folder in the file). */
  function join(songs, analyses) {
    const by = new Map(); let matched = 0;
    for (const a of analyses) { const k = a.file.toLowerCase(); if (!by.has(k)) by.set(k, []); by.get(k).push(a); }
    for (const s of songs) {
      const c = by.get((s.file || '').toLowerCase()); if (!c) continue;
      let best = null, gap = Infinity;
      for (const a of c) { const g = a.len === null || s.len === null ? 1 : Math.abs(a.len - s.len); if (g < gap || (g === gap && a.rows && !best.rows)) { gap = g; best = a; } }
      if (gap <= 3) { s.an = best; matched++; if (s.bpm === null) s.bpm = best.bpm; }
    }
    return matched;
  }
  function songsFromAnalyses(analyses) {
    return analyses.filter(a => a.file && !a.file.startsWith('._') && !(a.len > 1200) && !(a.len !== null && a.len < 30)).map(a => {
      const stem = a.file.replace(AUDIO, ''), m = stem.match(/^(.+?) - (.+)$/);
      return { title: m ? m[2] : stem, artist: m ? m[1] : null, remixer: null, genre: null, year: null, key: null, bpm: a.bpm, len: a.len, plays: 0, file: a.file, an: a };
    });
  }

  const api = { ROW, parseXML, readAnalysis, levels, join, songsFromAnalyses };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RB = api;
})(typeof self !== 'undefined' ? self : this);
