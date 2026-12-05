import { hashPassword, randomPassword } from './utils/password.js';
import { audit } from './services/audit.js';
import { now } from './utils/time.js';

/** Cria o administrador inicial se não houver usuários. Retorna a senha gerada (ou null). */
export async function ensureAdmin(db) {
  const n = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  if (n > 0) return null;
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || randomPassword();
  const ts = now();
  const info = db.prepare(
    `INSERT INTO users (name, username, password_hash, role, position, must_change_password, created_at, updated_at)
     VALUES ('Administrador', ?, ?, 'admin', 'Administrador do sistema', 1, ?, ?)`
  ).run(username, await hashPassword(password), ts, ts);
  audit(db, { userId: null, ip: 'sistema' }, 'ADMIN_INICIAL_CRIADO', 'user', info.lastInsertRowid);
  return { username, password };
}
