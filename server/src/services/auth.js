import crypto from 'node:crypto';
import { config } from '../config.js';
import { now, addMinutes } from '../utils/time.js';
import { verifyPassword } from '../utils/password.js';
import { effectivePermissions } from '../permissions.js';
import { conflict, forbidden } from '../utils/errors.js';

export const COOKIE = 'erp_sid';
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Hash fictício para equalizar o tempo de resposta quando o usuário não existe.
const DUMMY_HASH = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

/** Verifica credenciais aplicando bloqueio por tentativas. Retorna { user } ou { error }. */
export async function checkCredentials(db, username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  if (!user) {
    await verifyPassword(String(password || ''), DUMMY_HASH);
    return { error: 'Usuário ou senha inválidos' };
  }
  if (!user.active) {
    await verifyPassword(String(password || ''), DUMMY_HASH);
    return { error: 'Usuário ou senha inválidos', user };
  }
  if (user.locked_until && user.locked_until > now()) {
    return { error: 'Usuário temporariamente bloqueado por excesso de tentativas. Tente novamente mais tarde.', user, locked: true };
  }
  const ok = await verifyPassword(String(password || ''), user.password_hash);
  if (!ok) {
    const attempts = user.failed_attempts + 1;
    const lock = attempts >= config.maxFailedLogins ? addMinutes(config.lockMinutes) : null;
    db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(lock ? 0 : attempts, lock, user.id);
    return { error: 'Usuário ou senha inválidos', user, locked: !!lock };
  }
  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);
  return { user };
}

export function createSession(db, userId, ip, userAgent) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ts = now();
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(sha256(token), userId, ts, ts, addMinutes(config.sessionHours * 60), ip, String(userAgent || '').slice(0, 255));
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(ts, userId);
  return token;
}

export function getSessionUser(db, token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(token));
  if (!s) return null;
  const ts = now();
  if (s.expires_at < ts || addMinutes(-config.sessionIdleMinutes) > s.last_seen_at) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(s.id);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(s.user_id);
  if (!user) return null;
  if (s.last_seen_at.slice(0, 16) !== ts.slice(0, 16)) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(ts, s.id);
  }
  return { session: s, user };
}

export function publicUser(db, u) {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    position: u.position,
    must_change_password: !!u.must_change_password,
    permissions: effectivePermissions(db, u),
  };
}

export function hasPermission(db, user, perm) {
  return effectivePermissions(db, user).includes(perm);
}

/**
 * Autorização de supervisor para operações excepcionais.
 * - Se o próprio usuário tem a permissão e envia { force: true }, ele mesmo autoriza.
 * - Caso contrário, exige usuário e senha de quem possui a permissão.
 * Retorna o id do autorizador, ou lança 409 (NEEDS_AUTHORIZATION) / 403.
 */
export async function requireAuthorization(db, currentUser, auth, permission, message) {
  if (auth?.username && auth?.password) {
    const { user, error } = await checkCredentials(db, auth.username, auth.password);
    if (error) throw forbidden(`Autorização negada: ${error}`);
    if (!hasPermission(db, user, permission)) throw forbidden('Autorização negada: o usuário informado não possui permissão para autorizar esta operação');
    return user.id;
  }
  if (auth?.force && hasPermission(db, currentUser, permission)) return currentUser.id;
  throw conflict(message, {
    code: 'NEEDS_AUTHORIZATION',
    permission,
    canSelfAuthorize: hasPermission(db, currentUser, permission),
  });
}
