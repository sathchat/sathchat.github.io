/* Letterboxd Recs: where saved uploads go. Fill these in to switch saving on; empty = saving is off and the
   page says so. The anon key is meant to be public: the database rules (backend/letterboxd-supabase.sql) only
   let it add an upload, look up a summary, or delete with a private code. */
window.LB_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
};
