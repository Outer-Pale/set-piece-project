import { pbkdf2Sync, createHmac, createHash, randomBytes } from 'node:crypto';

const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/**
 * SCRAM-SHA-256 verifier in the form Postgres stores in pg_authid (RFC 5802, RFC 7677):
 * SCRAM-SHA-256$<iterations>:<salt>$<StoredKey>:<ServerKey>. Passwords are sent to Postgres
 * as this verifier only, so no plain password reaches its log (P-15).
 */
export function scramKeys(password, salt, iterations) {
  const salted = pbkdf2Sync(password.normalize('NFKC'), salt, iterations, 32, 'sha256');
  const clientKey = hmac(salted, 'Client Key');
  return {
    clientKey,
    storedKey: createHash('sha256').update(clientKey).digest(),
    serverKey: hmac(salted, 'Server Key'),
  };
}

export function scramVerifier(password, salt = randomBytes(16), iterations = 4096) {
  const { storedKey, serverKey } = scramKeys(password, salt, iterations);
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}
