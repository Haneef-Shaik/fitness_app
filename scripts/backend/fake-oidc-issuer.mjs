import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

// A local fake OpenID Connect issuer: the test configuration for the Google and Apple adapters (MB-1 box 1). Local GoTrue
// pins Google's and Apple's issuers to their real hosts, so a test cannot mint a token they accept. GoTrue's generic OIDC
// slot (`keycloak`, configured with this issuer's URL on a disposable project) runs the same ID-token verification and the
// same account-linking decision, so a token from here exercises that path without any real provider or account.
// It serves only discovery and its JWKS, and signs tokens in-process with a key that lives for one run.

const base64url = (value) =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

/**
 * Starts the issuer on 127.0.0.1:`port`. `issuer` is the URL GoTrue uses to reach it (from inside its container, for
 * example http://host.docker.internal:<port>); it must equal the `url` configured for the provider.
 */
export async function startFakeIssuer({ port, issuer, audience }) {
  if (!/^http:\/\/[a-z0-9.-]+:\d{1,5}$/.test(issuer))
    throw new Error('The fake issuer URL must be a plain http://host:port URL');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = randomUUID();
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' };
  const documents = {
    '/.well-known/openid-configuration': {
      issuer,
      jwks_uri: `${issuer}/jwks`,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      response_types_supported: ['id_token'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
    },
    '/jwks': { keys: [jwk] },
  };
  const server = createServer((request, response) => {
    const body = documents[request.url ?? ''];
    response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body ?? { error: 'not_found' }));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  /** A signed ID token for a synthetic subject. Claims may be overridden, for example to send an unverified email. */
  function idToken({
    sub,
    email,
    emailVerified = true,
    name = 'Provider fixture',
    ttlSeconds = 300,
    ...claims
  }) {
    const now = Math.floor(Date.now() / 1000);
    const header = base64url({ alg: 'RS256', typ: 'JWT', kid });
    const payload = base64url({
      iss: issuer,
      aud: audience,
      sub,
      email,
      email_verified: emailVerified,
      name,
      iat: now,
      exp: now + ttlSeconds,
      ...claims,
    });
    const signature = createSign('RSA-SHA256')
      .update(`${header}.${payload}`)
      .sign(privateKey)
      .toString('base64url');
    return `${header}.${payload}.${signature}`;
  }
  return { issuer, idToken, close: () => new Promise((resolve) => server.close(() => resolve())) };
}
