// QA-11 journey suite: the fixed names, ports and ids every journey script shares.
// The suite has its own disposable Supabase replay on 586xx ports, so it never touches the shared stack at 55321
// or another goal's replay. The app under test is a release build with its own application id, so installing or
// clearing it never replaces a member's real app (com.fitlog.app) on a shared phone.

// Another goal that runs the journeys at the same time as this suite's own run sets JOURNEY_PORT_BLOCK (three digits, for
// example 629) and JOURNEY_PROJECT_ID (fitlog_<name>_replay), so its replay, proxy and ports never meet the default ones.
// The block must sit in 560 to 654, so every port (block plus two digits) is a valid, unprivileged port, and the shared stack's
// block (553) and Supabase's own defaults (543 to 546) can never be chosen.
const BLOCK = process.env.JOURNEY_PORT_BLOCK ?? '586';
if (!/^(5[6-9]\d|6[0-4]\d|65[0-4])$/.test(BLOCK))
  throw new Error('JOURNEY_PORT_BLOCK must be a block from 560 to 654 (not the shared stack 553)');
const PROJECT = process.env.JOURNEY_PROJECT_ID ?? 'fitlog_qa11_replay';
if (!/^fitlog_[a-z0-9]+_replay$/.test(PROJECT))
  throw new Error('JOURNEY_PROJECT_ID must look like fitlog_<name>_replay');
export const JOURNEY_PORT_BLOCK = BLOCK;
/** What a replay port looks like: the block and two more digits. */
export const JOURNEY_PORT_PATTERN = new RegExp(`^${BLOCK}\\d\\d$`);
const inBlock = (suffix) => Number(`${BLOCK}${suffix}`);
export const JOURNEY_PROJECT_ID = PROJECT;
/** The replay's ports: the shared stack's port on the left, the replay's on the right. */
export const JOURNEY_PORTS = Object.freeze({
  55321: inBlock(21),
  55322: inBlock(22),
  55320: inBlock(20),
  55329: inBlock(29),
  55323: inBlock(23),
  55324: inBlock(24),
  55327: inBlock(27),
  8183: inBlock(28),
});
export const JOURNEY_API_URL = `http://127.0.0.1:${inBlock(21)}`;
/** The app talks to the fault proxy on this port; adb reverse maps the device's 127.0.0.1 to the host's. */
export const PROXY_PORT = inBlock(31);
/** The proxy's control port, on the host only. It is never reversed to the device, so the app cannot switch faults. */
export const CONTROL_PORT = inBlock(32);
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
