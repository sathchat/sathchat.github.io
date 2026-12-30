/*
  Saves the latest Instagram posts into assets/instagram/ for the About page.
  Run daily by .github/workflows/instagram.yml, or by hand:  IG_TOKEN=... node tools/fetch-instagram.mjs

  Uses Meta's Instagram API with Unified Login (graph.facebook.com). The token stays in the
  environment: it is never written to a file or printed. Exits with an error, leaving the saved
  posts alone, if anything goes wrong, so GitHub emails about the failed run.
*/
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const COUNT = 9;
const WARN_DAYS = 14;
const API = process.env.IG_API || 'https://graph.facebook.com/v27.0';   // IG_API is for tests
const DIR = process.env.IG_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets/instagram');
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const token = process.env.IG_TOKEN;

async function get(route, params = {}) {
  const res = await fetch(`${API}/${route}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(`${route}: ${body.error?.message || `HTTP ${res.status}`}`.replaceAll(token, '[token]'));
  return body;
}

async function main() {
  if (!token) throw new Error('IG_TOKEN is not set.');
  const accounts = (await get('me/assigned_instagram_accounts', { fields: 'id,username' })).data || [];
  if (accounts.length !== 1) throw new Error(`Expected one Instagram account on this token, found ${accounts.length}.`);
  const { id, username } = accounts[0];

  // Ask for spares, because a video can come back without a picture.
  const media = (await get(`${id}/media`, {
    fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,alt_text', limit: String(COUNT * 2),
  })).data || [];

  await mkdir(DIR, { recursive: true });
  const saved = await readdir(DIR);
  const posts = [];
  for (const m of media) {
    if (posts.length === COUNT) break;
    const src = m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url;
    if (!src || !/^\d+$/.test(m.id) || !/^https:\/\/www\.instagram\.com\//.test(m.permalink || '')) continue;
    let file = saved.find((f) => f.startsWith(`${m.id}.`));
    if (!file) {
      const res = await fetch(src);
      const ext = TYPES[(res.headers.get('content-type') || '').split(';')[0]];
      if (!res.ok || !ext) throw new Error(`Picture for ${m.permalink} did not download (HTTP ${res.status}).`);
      file = `${m.id}.${ext}`;
      await writeFile(path.join(DIR, file), Buffer.from(await res.arrayBuffer()));
    }
    posts.push({ file, link: m.permalink, type: m.media_type, date: m.timestamp.slice(0, 10), caption: m.caption || '', alt: m.alt_text || '' });
  }

  // Posts that were deleted or have aged out leave the site too.
  const keep = new Set(posts.map((p) => p.file));
  for (const f of saved) if (/^\d+\.(jpg|png|webp)$/.test(f) && !keep.has(f)) await rm(path.join(DIR, f));

  const feed = path.join(DIR, 'feed.json');
  const next = JSON.stringify({ username, posts }, null, 1) + '\n';
  if (next !== await readFile(feed, 'utf8').catch(() => '')) await writeFile(feed, next);
  console.log(`Saved ${posts.length} posts.`);

  // expires_at is 0 for a token that never expires. Fail early so there is time to replace it.
  const info = await get('debug_token', { input_token: token }).catch(() => null);
  const at = info?.data?.expires_at;
  if (at === undefined) return console.log('::warning::Could not read when the token expires.');
  const days = Math.floor((at * 1000 - Date.now()) / 864e5);
  console.log(at === 0 ? 'The token never expires.' : `The token expires in ${days} days.`);
  if (at !== 0 && days < WARN_DAYS) process.exitCode = 2;
}

main().catch((e) => { console.error(`::error::${e.message}`); process.exitCode = 1; });
