/* Letterboxd Recs: where saved uploads go. Fill these in to switch saving on; empty = saving is off and the
   page says so. The anon key is meant to be public: the database rules (backend/letterboxd-supabase.sql) only
   let it add an upload, look up a summary, or delete with a private code. */
window.LB_CONFIG = {
  supabaseUrl: 'https://jvxrcamolvjfziwhdjzo.supabase.co',
  supabaseAnonKey: 'sb_publishable_WDCnFdgne5Sk2ea-OSsAvg_6Y9rrHi_',   // publishable (public) key only; never the secret key
  tmdbKey: '5c6ad5ba26c4f48ae586275fdb1f85ed',   // TMDB API key (v3, public by design) for posters, display only; empty = no posters
  saveWatchlist: true,   // save watchlist film IDs with uploads (private); turn on only after backend/letterboxd-supabase.sql's public_network() strips them
  contactEmail: 'sathvikchatta@gmail.com',   // shown on the page as the address for removal requests; empty = GitHub issues link
  example: 'sathvikchatta',   // whose public network the “See mine” example uses; empty = no example button
};
