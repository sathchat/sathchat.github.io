/* Letterboxd Recs: saving uploads, looking them up by username, and deleting with a private code.
   Talks to Supabase's REST API with the public anon key; see backend/letterboxd-supabase.sql for what that key
   can and can't do. If config.js is empty, everything here reports "off" and the page stays local-only. */
(function () {
  'use strict';
  const cfg = window.LB_CONFIG || {};
  const on = () => !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  // Works with either key style: the legacy anon key (a JWT, also sent as Bearer) or the newer publishable key
  // (sb_publishable_…, which goes in the apikey header only).
  const H = () => ({ apikey: cfg.supabaseAnonKey, 'Content-Type': 'application/json',
    ...(cfg.supabaseAnonKey.startsWith('eyJ') ? { Authorization: 'Bearer ' + cfg.supabaseAnonKey } : {}) });
  const cleanUser = u => (u || '').trim().toLowerCase().replace(/^@/, '').replace(/^https?:\/\/(www\.)?letterboxd\.com\//, '').replace(/\/.*$/, '');
  const validUser = u => /^[a-z0-9_]{2,40}$/.test(u);
  async function sha256(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  function code() { const a = new Uint8Array(9); crypto.getRandomValues(a); return [...a].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join(''); }

  async function save({ username, films, summary, showPublic, watchMonths }) {
    const id = crypto.randomUUID(), c = code();
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/lb_uploads`, {
      method: 'POST', headers: { ...H(), Prefer: 'return=minimal' },
      body: JSON.stringify({ id, username, consent: true, delete_hash: await sha256(c), films, summary, client: 'v1', ...(watchMonths && watchMonths.length ? { watch_months: watchMonths } : {}), ...(showPublic ? { show_public: true } : {}) }),
    });
    if (!r.ok) throw new Error('save failed (' + r.status + ')');
    return { id, code: c, link: `${location.origin}${location.pathname}?delete=${id}.${c}` };
  }
  async function lookup(username) {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/lookup_profile`, { method: 'POST', headers: H(), body: JSON.stringify({ p_username: username }) });
    if (!r.ok) throw new Error('lookup failed (' + r.status + ')');
    const rows = await r.json(); return rows[0] || null;
  }
  async function remove(id, c) {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/delete_upload`, { method: 'POST', headers: H(), body: JSON.stringify({ p_id: id, p_code: c }) });
    if (!r.ok) throw new Error('delete failed (' + r.status + ')');
    return await r.json();
  }
  // People who ticked "Show my network publicly" on their latest upload, and one person's film list.
  async function rpc(name, body) {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${name}`, { method: 'POST', headers: H(), body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error(name + ' failed (' + r.status + ')');
    return await r.json();
  }
  const publicList = () => rpc('public_profiles');
  const network = username => rpc('public_network', { p_username: username });
  window.LBStore = { on, cleanUser, validUser, save, lookup, remove, publicList, network };
})();
