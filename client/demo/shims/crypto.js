// Substituto de node:crypto para o navegador (apenas o que o servidor usa).
import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

export function randomBytes(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  const buf = Buffer.from(a);
  // O polyfill de Buffer não suporta 'base64url'.
  const orig = buf.toString.bind(buf);
  buf.toString = (enc, ...rest) => (enc === 'base64url'
    ? orig('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    : orig(enc, ...rest));
  return buf;
}

export function createHash(alg) {
  if (alg !== 'sha256') throw new Error(`Hash ${alg} não suportado na demonstração`);
  const parts = [];
  return {
    update(s) { parts.push(typeof s === 'string' ? new TextEncoder().encode(s) : s); return this; },
    digest(enc) {
      const all = Buffer.concat(parts.map((p) => Buffer.from(p)));
      const out = Buffer.from(sha256(all));
      return enc ? out.toString(enc) : out;
    },
  };
}

export function scrypt(password, salt, keylen, opts, cb) {
  const pw = typeof password === 'string' ? new TextEncoder().encode(password) : password;
  scryptAsync(pw, salt, { N: opts.N, r: opts.r, p: opts.p, dkLen: keylen })
    .then((k) => cb(null, Buffer.from(k)), (e) => cb(e));
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) throw new Error('Tamanhos diferentes');
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export default { randomBytes, createHash, scrypt, timingSafeEqual };
