import crypto from 'node:crypto';

// scrypt (memory-hard, recomendado pela OWASP). Formato: scrypt$N$r$p$salt$hash (base64)
// N pode ser reduzido apenas na demonstração que roda no navegador (globalThis.__ERP_SCRYPT_N__).
const N = globalThis.__ERP_SCRYPT_N__ || 2 ** 15, r = 8, p = 1, KEYLEN = 64;

function scrypt(password, salt, n, rr, pp) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, KEYLEN, { N: n, r: rr, p: pp, maxmem: 128 * n * rr * 2 }, (err, key) =>
      err ? reject(err) : resolve(key)));
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, N, r, p);
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || typeof password !== 'string') return false;
  const [alg, n, rr, pp, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), Number(n), Number(rr), Number(pp));
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

/** Política: mínimo 8 caracteres, com letras e números. */
export function passwordPolicyError(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'A senha deve ter no mínimo 8 caracteres';
  if (pw.length > 128) return 'A senha deve ter no máximo 128 caracteres';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'A senha deve conter letras e números';
  return null;
}

export function randomPassword() {
  return crypto.randomBytes(9).toString('base64url') + '7a';
}
