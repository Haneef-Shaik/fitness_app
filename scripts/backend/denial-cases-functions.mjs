// One case per Edge Function: what a signed-in outsider (X) and a caller without a session get (verify-denials.mjs). A new
// directory under supabase/functions without a case here fails that suite.

/** Internal: only the database's wake or an operator, with the service-role token, gets past the role check. */
const operatorOnly = {
  outsider: { status: 401 },
  anonymous: { status: 401 },
  forged: { status: 401 },
  asserts: 'a member, no session and an unsigned service-role claim are all refused (401)',
};
/** No store adapter exists (DEC-06): the function answers nothing and writes nothing. */
const noStore = { status: 503, code: 'STORE_NOT_CONFIGURED' };

export const functionCases = {
  'ai-check-v1': operatorOnly,
  'monitoring-check-v1': operatorOnly,
  'push-dispatch-v1': operatorOnly,
  'worker-v1': operatorOnly,
  'billing-webhook-v1': {
    outsider: noStore,
    anonymous: noStore,
    asserts: 'open to the store by design; with no store configured it refuses everything (503)',
  },
  'store-v1': {
    path: '/verify',
    body: () => ({ provider: 'qa12', token: 'qa12' }),
    outsider: noStore,
    anonymous: noStore,
    // With an adapter, a call without a session is 401 (the handler's unit tests); there is none to configure here.
    asserts: 'with no store configured it refuses everything, session or not (503)',
  },
  'personal-image-url-v1': {
    body: (w) => ({ action: 'download', assetId: w.ids.photoAsset }),
    outsider: { status: 404 },
    anonymous: { status: 401 },
    owner: { status: 200 },
    asserts: "another member's photo gets no address (404); its owner gets one",
  },
};
