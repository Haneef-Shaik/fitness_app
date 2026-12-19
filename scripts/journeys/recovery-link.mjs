// QA-3.rest box 2, the new-password keyboard: a member opens the reset link on the phone. The app accepts only a PKCE callback for a
// reset it asked for on this device (a `?code=` link; QA-1 F-1), so the link is the one the replay's own mail carries: its verify URL
// answers with a redirect to the app's callback, which is what the phone's browser would have handed the app. Read here from the
// replay's mail server and the replay's auth server only (never another host), then opened in the suite app with `am start`.

const VERIFY = /https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/;
const CALLBACK = /^fitlog:\/\/\/?auth\/callback\?code=[A-Za-z0-9_-]{8,128}$/;

const unescapeHtml = (s) =>
  s
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');

/** The verify URL in a mail body (text or HTML), or null. */
export function verifyUrlIn(body) {
  const found = VERIFY.exec(unescapeHtml(body ?? ''));
  return found ? found[0] : null;
}

/** The app link a verify answer redirects to; null for anything but a redirect to the app's callback with only a code. */
export function callbackLinkOf(response) {
  if (![301, 302, 303, 307, 308].includes(response.status)) return null;
  const location = response.headers.get('location');
  return location && CALLBACK.test(location) ? location : null;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Waits (up to `waitMs`) for the newest mail to `email`, finds its verify link, and returns the app link that link redirects to.
 * `apiUrl` and `mailUrl` are the replay's own; a verify link on any other origin is refused before any request is made to it.
 */
export async function fetchRecoveryDeepLink({
  email,
  apiUrl,
  mailUrl,
  fetch = globalThis.fetch,
  waitMs = 30_000,
  since = 0,
}) {
  const json = async (url) => {
    const answer = await fetch(url);
    if (answer.ok === false) throw new Error(`the mail server answered ${answer.status}`);
    return answer.json();
  };
  const deadline = Date.now() + waitMs;
  let url = null;
  let seen = false;
  // Only mail made at or after `since` counts (an earlier reset mail for the same address holds a spent code), and the wait goes on
  // until a mail with a verify link has arrived, newest first.
  for (;;) {
    const found = await json(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const fresh = [...(found.messages ?? [])]
      .filter((m) => Date.parse(m.Created) >= since)
      .sort((a, b) => b.Created.localeCompare(a.Created));
    seen = seen || fresh.length > 0;
    for (const mail of fresh) {
      const message = await json(`${mailUrl}/api/v1/message/${mail.ID}`);
      url = verifyUrlIn(`${message.Text ?? ''}\n${message.HTML ?? ''}`);
      if (url) break;
    }
    if (url || Date.now() >= deadline) break;
    await sleep(1000);
  }
  if (!url)
    throw new Error(
      seen
        ? 'the recovery mail has no verify link'
        : `no recovery mail for the member arrived within ${waitMs} ms`,
    );
  if (new URL(url).origin !== new URL(apiUrl).origin)
    throw new Error(`the verify link is on ${new URL(url).origin}, not the replay ${apiUrl}`);
  const answer = await fetch(url, { redirect: 'manual' });
  const link = callbackLinkOf(answer);
  if (!link)
    throw new Error(`the verify link did not answer with the app link (status ${answer.status})`);
  return link;
}
