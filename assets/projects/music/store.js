/* AI Music Software: saves a library when the DJ leaves the box ticked, and deletes it with a private code.
   Has its own Supabase project, separate from Letterboxd Recs. Use only the public (publishable) key here, never the
   secret one: backend/music-supabase.sql says what it can do. While these are empty, or until that file has been run,
   mu_open() doesn't exist, isOpen() answers false, and the page keeps everything local. */
(function () {
  'use strict';
  const URL_ = '', KEY = '';
  async function rpc(name, body) {
    const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) { /* no body */ } const err = new Error(m || 'error ' + r.status); err.status = r.status; throw err; }
    const t = await r.text(); return t ? JSON.parse(t) : null;
  }
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const isOpen = async () => !!(URL_ && KEY) && rpc('mu_open').then(x => x === true).catch(() => false);
  async function gz(bytes) {
    const b = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s);
  }
  async function pack(s, n) {
    const a = s.an, o = { n, title: s.title, artist: s.artist, remixer: s.remixer, genre: s.genre, year: s.year, key: s.key, bpm: s.bpm, len: s.len === null ? null : Math.round(s.len), plays: s.plays };
    if (a) Object.assign(o, { grid_bpm: a.bpm, bpm2: a.bpm2, mood: a.mood, start_ms: a.start, measures: a.measures, odd: a.odd, mid_phrases: a.midPhrases, energy_from: a.energyFrom, phrases: a.phrases, rows: a.rows ? await gz(a.rows) : null });
    return o;
  }
  const retry = async (f, n = 3) => { for (let i = 1; ; i++) try { return await f(); } catch (e) { if (i >= n || (e.status && e.status < 500 && e.status !== 429)) throw e; await new Promise(r => setTimeout(r, 1500 * i)); } };

  async function save({ songs, sets, about, onProgress }) {
    const id = crypto.randomUUID(), code = hex(crypto.getRandomValues(new Uint8Array(12)));
    const key = await sha(songs.map(s => [s.artist, s.title, s.len && Math.round(s.len)].join('~')).sort().join('|'));
    await retry(async () => rpc('mu_start', { p_id: id, p_delete_hash: await sha(code), p_library_key: key, p_about: about, p_consent: true }), 1);
    try {
      for (let i = 0; i < songs.length; i += 40) {
        const batch = await Promise.all(songs.slice(i, i + 40).map((s, j) => pack(s, i + j)));
        await retry(() => rpc('mu_add', { p_id: id, p_code: code, p_songs: batch }));
        if (onProgress) onProgress(Math.min(songs.length, i + 40), songs.length);
      }
      await retry(() => rpc('mu_finish', { p_id: id, p_code: code, p_sets: sets }), 1);
    } catch (e) { await remove(id, code).catch(() => {}); throw e; }   // never leave half a library behind
    // After "#", so the code is never sent to a web server when the link is opened.
    return { link: `${location.origin}${location.pathname}#delete=${id}.${code}` };
  }
  const remove = (id, code) => rpc('mu_delete', { p_id: id, p_code: code });
  window.MuStore = { isOpen, save, remove };
})();
