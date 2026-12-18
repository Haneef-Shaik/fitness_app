// QA-11 journey suite: the fixed names, ports and ids every journey script shares.
// The suite has its own disposable Supabase replay on 586xx ports, so it never touches the shared stack at 55321
// or another goal's replay. The app under test is a release build with its own application id, so installing or
// clearing it never replaces a member's real app (com.fitlog.app) on a shared phone.

export const JOURNEY_PROJECT_ID = 'fitlog_qa11_replay';
/** The replay's ports: the shared stack's port on the left, the replay's on the right. */
export const JOURNEY_PORTS = Object.freeze({
  55321: 58621,
  55322: 58622,
  55320: 58620,
  55329: 58629,
  55323: 58623,
  55324: 58624,
  55327: 58627,
  8183: 58628,
});
export const JOURNEY_API_URL = 'http://127.0.0.1:58621';
/** The app talks to the fault proxy on this port; adb reverse maps the device's 127.0.0.1 to the host's. */
export const PROXY_PORT = 58631;
/** The proxy's control port, on the host only. It is never reversed to the device, so the app cannot switch faults. */
export const CONTROL_PORT = 58632;
export const APP_API_URL = `http://127.0.0.1:${PROXY_PORT}`;
export const APP_ID = 'com.fitlog.app.journeys';
/** The real app's id; the suite refuses to install over, clear or stop it. */
export const PROTECTED_APP_ID = 'com.fitlog.app';
/** Services the journeys do not use; the same list the backend replays leave out. */
export const EXCLUDED_SERVICES =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';
/** The fixed test network profile (PRD 23.1, docs/23 section 7), applied by the proxy. */
export const NETWORK_PROFILES = Object.freeze({
  reference: Object.freeze({ downKbps: 1024, upKbps: 256, rttMs: 300 }),
  none: Object.freeze({ downKbps: 0, upKbps: 0, rttMs: 0 }),
});
