import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

// The unsigned bundle travels from the build job to the publish job as a workflow artifact, which anyone signed in to GitHub
// can download from a public repository. It is not secret from testers, but it holds the report address, so it is encrypted on
// the way. The key is made from that same address, a long random secret both jobs already have.

const SALT = 'fitlog-play-bundle';
const NONCE = 12;
const TAG = 16;
const key = (secret) => {
  if (!secret) throw new Error('no secret to seal the bundle with');
  return scryptSync(secret, SALT, 32);
};

export function seal(bytes, secret) {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv('aes-256-gcm', key(secret), nonce);
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

/** Throws when the bytes were changed on the way or the secret differs. */
export function unseal(sealed, secret) {
  const decipher = createDecipheriv('aes-256-gcm', key(secret), sealed.subarray(0, NONCE), {
    authTagLength: TAG,
  });
  decipher.setAuthTag(sealed.subarray(NONCE, NONCE + TAG));
  return Buffer.concat([decipher.update(sealed.subarray(NONCE + TAG)), decipher.final()]);
}
