// Supabase connection for optional cloud sync. Both values are PUBLIC by design: the publishable key only
// works through the row-level-security rules in supabase/fitmax_schema.sql (each user sees only their own rows).
// Never put a secret / service-role key here. Leave supabaseUrl empty to ship without cloud sync.
export const CLOUD = {
  supabaseUrl: 'https://yvgsabuohvronpxjimxz.supabase.co',
  supabaseKey: 'sb_publishable_MRAB6X90AN5iWYzxxlKidQ_8Tb9mWi7',
};
