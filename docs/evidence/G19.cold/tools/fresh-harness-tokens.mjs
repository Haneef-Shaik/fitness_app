// G19.cold, expired-token run only: the replay issues 93 s access tokens so that every cold start finds the app's run out. The
// journey harness keeps one token of its own for minutes, for its server checks, so this preload signs those in again when their
// token is about to end. It wraps only this Node process's fetch: the app's traffic goes through the fault proxy, which does not
// use fetch, so nothing the phone sends or receives is changed.
//   NODE_OPTIONS="--import <this file>" zsh phone-run.sh ...
const send = globalThis.fetch;
/** The harness's password sign-ins, by the token each first gave. */
const logins = new Map();

const secondsLeft = (token) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp - Date.now() / 1000;

globalThis.fetch = async (url, init) => {
  const bearer = /^Bearer (.+)$/.exec(init?.headers?.Authorization ?? '')?.[1];
  const login = bearer ? logins.get(bearer) : undefined;
  let request = init;
  if (login) {
    if (secondsLeft(login.token) < 20) {
      const again = await send(login.url, login.init);
      if (again.ok) login.token = (await again.json()).access_token;
    }
    request = {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${login.token}` },
    };
  }
  const response = await send(url, request);
  if (String(url).includes('grant_type=password') && response.ok) {
    const { access_token: token } = await response.clone().json();
    logins.set(token, { url, init, token });
  }
  return response;
};
