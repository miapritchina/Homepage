// Optional cloud library for saved bodies and garments. Without it the app
// still works and keeps everything in this browser only.
//
// Both values are public by design (they ship to every visitor), so it is fine
// to commit them. Never put a Supabase service_role key here.
window.TOILE_CONFIG = {
  supabase: {
    // Project Settings -> API. Run supabase/schema.sql in the project first.
    url: '',
    anonKey: '',
  },
};
