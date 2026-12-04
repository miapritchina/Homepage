// Optional services. The app works without them: everything is then saved in
// this browser only, and nothing is reported anywhere.
//
// Both values below are public by design (they ship to every visitor), so it is
// fine to commit them. Never put a Supabase service_role key or a PostHog
// personal API key here.
window.TOILE_CONFIG = {
  supabase: {
    // Project Settings -> API. Run supabase/schema.sql in the project first.
    url: '',
    anonKey: '',
  },
  posthog: {
    // Project Settings -> Project API key (starts with "phc_").
    key: '',
    // 'https://us.i.posthog.com' or 'https://eu.i.posthog.com'
    host: 'https://us.i.posthog.com',
  },
};
