# Sathvik Chatta — personal website

Static site for GitHub Pages. No build step and no dependencies. Fonts are loaded via Google Fonts with system fallbacks; no font binaries are bundled.

## Structure
- `index.html`, `projects/`, `about/`: site pages (site theme)
- `projects/nba/`: NBA Market Lab (nba theme)
- `projects/letterboxd/`: Letterboxd Recs (letterboxd theme, `dots` art); `IDEAS_FROM_SAM.md` there tracks credited ideas. `assets/projects/letterboxd/match.js` matches export titles to Wikidata (also runs in Node 18+); `profile.js` is the in-browser upload and taste profile; `network.js` the film network; `top4.js` picks four favourites five ways from your history and network clusters; `backtest.js` replays your diary at 3-month checkpoints to score the recommender against critics and Wikipedia-coverage baselines (also runs in Node); `posters.js` shows TMDB posters (display only: fetched in the browser, never stored or used for training; off until `config.js` has `tmdbKey`); `catalog.json` is the “New to you” catalog, rebuilt with `node tools/build-catalog.cjs` (Wikidata only); `viz.js` draws each person's network with `assets/vendor/graphkit.min.js` (sigma.js + graphology, MIT, bundled with esbuild; licences in `assets/vendor/LICENSES.txt`); `storage.js` + `config.js` save/lookup/delete and public networks (live with Supabase; schema and privacy rules in `backend/letterboxd-supabase.sql`)
- `projects/music/`: redirects to Music Software, which has [its own repo](https://github.com/sathchat/music-software) and is served at `/music-software/`. It loads `assets/theme.js` (`music` theme), `field.js` (`measures` art), `site.css` and `fonts.css` from here, so check it when changing those
- `projects/nba/schedule-builder/`: schedule builder nested under NBA Market Lab, not listed as a standalone project. It writes the same CSV columns, game IDs and filename as the original.
- `nba_game_input.html`: the original schedule builder, unchanged, so old links keep working
- `colophon/`: explains the daily color formula and lets you preview any date
- `projects/_template/`: starting point for a new project page
- `assets/theme.js`: daily theme engine and **all theme specs**
- `assets/field.js`: interactive masthead art (mouse-driven field, click ripples, shared loop, one art per theme)
- `assets/square.js`: sizes each text block so it ends on a full line instead of a short leftover one (runs on every page)
- `assets/instagram.js`: the Instagram grid on the About page (see below)
- `assets/site.css`: shared structure; `assets/projects/<name>.css`: per-project type and layout

## How the daily theme works
`theme.js` runs in `<head>` before first paint. It takes the visitor's local date and the page's
`<html data-theme="...">`, then generates a palette:

1. `baseHue = (daysSince1970 × 137.508 + spec.hueOffset) mod 360`. This is the golden angle, so consecutive days land far apart.
2. Each color role picks lightness and chroma (OKLCH) from the spec's ranges, using a PRNG seeded with the date and spec name.
3. Guards: chroma is reduced until the color fits sRGB, then text colors are pushed until they meet WCAG contrast
   (text 7:1, muted text, accent and button labels 4.5:1).
4. Headline width and weight also vary inside the spec's ranges.

Dark mode follows the visitor's system setting. Preview any day with `?theme-date=2027-03-14`.
All dates in 2026–2028 × every spec × light/dark (6,576 palettes) were all unique, and none failed a contrast check.

## Adding a project with its own style
1. Copy `projects/_template/` to `projects/<name>/`. In its `<head>`, delete the `noindex` line, replace `<name>` in the canonical and `og:url` links, and add the page to `sitemap.xml`.
2. In `assets/theme.js`, copy the `nba` entry in `SPECS` to a new `<name>` entry and change its ranges.
   - `h: 'base'` follows the daily hue, `h: [lo, hi]` pins a hue range, `h: { shift: [lo, hi] }` offsets from the daily hue,
     `h: { bands: 'dots', avoid: ['accent'] }` picks one of a named set of hue bands (see `BANDS`) not already used by the listed roles.
   - Extra roles beyond the standard set (e.g. `accent3`) are exposed as CSS variables too (`--accent-3`).
   - Use a different `hueOffset` so the project's daily hue differs from the site's.
   - Set `fonts` (add the font files to `assets/fonts/` and `assets/fonts.css`).
3. Set `<html data-theme="<name>">` on the project's pages.
4. Optional: `assets/projects/<name>.css` for type and layout, scoped with `[data-theme="<name>"]`.
5. Optional: masthead art. Call `Field.register('<art>', factory)` (see `ARTS.flow` and `ARTS.court` in `field.js`), then set `data-art="<art>"`.
6. Add a row to `projects/index.html` with `data-theme-scope="<name>"` so the row shows the project's own style.

## Preview locally
`python -m http.server 8000` from the repo root, then open http://localhost:8000/.

## Data integrity
No live predictions, betting odds, model returns or APIs are included. The NBA shot chart in the masthead is
illustrative art, labelled as such on the page. Don't publish private datasets, API credentials or unverified results.

## Animation and accessibility
On the homepage, the art reacts to cursor velocity and held clicks; click empty masthead space to send waves. A play/pause control can stop the animation. Device reduced-motion preferences default to still imagery; visitors can opt in manually. Animations pause offscreen or when the browser tab is hidden. The `geometrygesture` browser event is an optional hook for a future Easter egg.

## Safe local upgrade
Extract into a separate folder first. The archive is a full static site; review it before copying it to the separate `sathchat.github.io` repository. Do not force-push. The original `nba_game_input.html` has been preserved.

## Instagram grid
`.github/workflows/instagram.yml` runs `tools/fetch-instagram.mjs` daily. It saves the latest 9 posts to `assets/instagram/` and commits them, so visitors load nothing from Meta. The About page hides the section until there are posts.

Setup, once. New Meta apps have to use [Instagram API with Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started):
1. In the Instagram app, switch to a free Creator or Business account.
2. At developers.facebook.com, create an app owned by a business portfolio, with the use case **Manage messaging & content on Instagram**.
3. Open **Use cases > Customize > API setup with Unified login**. Under **Generate access tokens**, choose **Add account** and invite the Instagram account.
4. On instagram.com, accept under **Settings > Website permissions > Apps and websites > Tester Invites**.
5. Back in the dashboard, choose **Generate token** and copy it. It is shown once.
6. In this repo, open **Settings > Secrets and variables > Actions** and save it as a secret named `IG_TOKEN`. Never put it in a file.
7. Open **Actions > Instagram grid > Run workflow**.

The run's log says when the token expires. If it does expire, runs start failing 14 days ahead, and GitHub emails about it: repeat steps 5 and 6. A post deleted on Instagram leaves the page on the next run, but its picture stays in the git history.

## Search engines
- Every public page has a unique `<title>`, a meta description, a canonical link, Open Graph and Twitter card tags, and the favicons.
- `index.html` and `about/` carry JSON-LD (`WebSite`, `Person`, `ProfilePage`) so Google knows the site is about Sathvik Chatta. Add new profile links to `sameAs` in both files.
- `sitemap.xml` lists every public page; update `lastmod` when a page changes meaningfully. `robots.txt` points to it.
- `nba_game_input.html` and `projects/_template/` are `noindex` (an old duplicate and a template).
- Social preview image: `assets/og-card.png` (1200×630). Icons: `assets/favicon.svg`, `favicon-48.png`, `apple-touch-icon.png`.
