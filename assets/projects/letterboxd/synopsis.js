/* Letterboxd Recs: a short synopsis for the film card in the network.
   Wikidata says which English Wikipedia article a film has; the synopsis is a sentence or two quoted from that
   article's introduction or plot section (CC BY-SA 4.0, so the card always links back to it). Fetched only for films someone points
   at, kept in memory for this visit, never saved and never used by the recommender. */
(function () {
  'use strict';
  const MAX = 340, memo = new Map(), HOST = 'https://en.wikipedia.org/';

  // Wikidata item -> article title, looked up for a whole network at once (Wikidata, CC0; cached on this device like
  // the other Wikidata lookups), so pointing at a film costs one small request.
  const TK = 'lbx-enwiki-v1';
  let titles = {}; try { titles = JSON.parse(localStorage.getItem(TK)) || {}; } catch (e) {}
  let ready = Promise.resolve();
  async function fetchTitles(need) {
    for (let i = 0; i < need.length; i += 150) {
      const batch = need.slice(i, i + 150);
      const q = `SELECT ?f ?a WHERE { VALUES ?f { ${batch.map(x => 'wd:' + x).join(' ')} } ?a schema:about ?f ; schema:isPartOf <${HOST}> . }`;
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) });
      if (!r.ok) throw new Error(r.status);
      const rows = (await r.json()).results.bindings;
      batch.forEach(x => { titles[x] = null; });
      for (const b of rows) titles[b.f.value.split('/').pop()] = decodeURIComponent(b.a.value.split('/wiki/')[1]).replace(/_/g, ' ');
    }
    try { localStorage.setItem(TK, JSON.stringify(titles)); } catch (e) {}
  }
  function prepare(qids) {
    ready = ready.then(() => fetchTitles([...new Set(qids)].filter(q => q && !(q in titles)))).catch(() => {});
    return ready;
  }

  // Most of an introduction is credits, release and reviews. Use its sentence about the story if there is one, and
  // otherwise the first two sentences of the article's Plot section, which set the film up without giving it away.
  const STORY = /\b(follows|tells|centers|centres|revolves|depicts|chronicles|set in|about an?)\b/i;
  const TRADE = /\b(directed|written|produced|starring|script|screenplay|released?|premiered|gross(ed|ing)?|reviews?|critics?|sequel|prequel|remake|instal?lment|adapted|filming|budget)\b/i;
  // Don't split after an initial or a common abbreviation ("J. K.", "Dr.", "vs.").
  const sentences = t => t.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]["”’]?)(?<!\b(?:[A-Z]|Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No)\.)\s+(?=["“‘A-Z0-9])/).filter(Boolean);
  const trim = t => t.length > MAX ? t.slice(0, MAX).replace(/\s+\S*$/, '') + '…' : t;
  function pick(text) {
    const intro = sentences(text.split(/\n==/)[0]);
    const at = intro.findIndex(x => STORY.test(x) && !TRADE.test(x));
    if (at >= 0) {
      const next = intro[at + 1];
      return trim(next && !TRADE.test(next) && intro[at].length + next.length < MAX ? intro[at] + ' ' + next : intro[at]);
    }
    const plot = text.match(/\n==\s*(?:Plot|Plot summary|Synopsis|Premise|Story)\s*==\s*\n([^=]+)/i);
    if (plot) return trim(sentences(plot[1]).slice(0, 2).join(' '));
    return trim(intro.slice(0, 2).join(' '));
  }

  // -> { text, url } or null when the film has no English Wikipedia article.
  function get(qid) {
    if (!qid) return Promise.resolve(null);
    if (!memo.has(qid)) memo.set(qid, (async () => {
      await ready;
      if (!(qid in titles)) await fetchTitles([qid]);
      const title = titles[qid];
      if (!title) return null;
      const r = await fetch(HOST + 'w/api.php?' + new URLSearchParams({ action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', titles: title, format: 'json', origin: '*' }));
      if (!r.ok) throw new Error(r.status);
      const w = await r.json();
      const text = pick((Object.values((w.query || {}).pages || {})[0] || {}).extract || '');
      return text ? { text, url: HOST + 'wiki/' + encodeURIComponent(title.replace(/ /g, '_')) } : null;
    })().catch(err => { memo.delete(qid); throw err; }));   // a failed lookup can be tried again
    return memo.get(qid);
  }
  window.LBSynopsis = { prepare, get, pick };
})();
