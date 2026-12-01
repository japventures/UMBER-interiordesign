/* Public browser configuration only. Never put a secret/service_role key here.
 * UMBER Free project and RLS verified; private data still requires user authentication. */
window.UMBER_PORTAL_CONFIG = Object.freeze({
  expectedProjectRef: 'nsugfmibvlrifcrvmsex',
  supabaseUrl: 'https://nsugfmibvlrifcrvmsex.supabase.co',
  publishableKey: 'sb_publishable_ejx9vu4ODzPX6vLlCX4_xQ_DdUaegXR',
  sdkUrl: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.102.1/+esm',
  // Production uploads require matching server activation and an explicit project list.
  projectUploadEnabled: false,
  projectUploadProjectIds: [],
  guidedUploadEnabled: false,
  guidedUploadProjectIds: ['e2e00000-0000-4000-8000-000000000001'],
  enabled: true
});
