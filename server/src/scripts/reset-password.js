// Uso: npm run reset-password -- <usuario> <nova-senha>
// Recuperação de acesso pelo servidor (ex.: administrador esqueceu a senha).
import { config } from '../config.js';
import { openDb } from '../db/index.js';
import { hashPassword, passwordPolicyError } from '../utils/password.js';
import { audit } from '../services/audit.js';
import { now } from '../utils/time.js';

const [username, password] = process.argv.slice(2);
if (!username || !password) { console.error('Uso: npm run reset-password -- <usuario> <nova-senha>'); process.exit(1); }
const err = passwordPolicyError(password);
if (err) { console.error(err); process.exit(1); }
const db = openDb(config.dbPath);
const u = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
if (!u) { console.error('Usuário não encontrado'); process.exit(1); }
db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, active = 1, updated_at = ? WHERE id = ?')
  .run(await hashPassword(password), now(), u.id);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
audit(db, { userId: null, ip: 'cli' }, 'SENHA_REDEFINIDA_CLI', 'user', u.id);
console.log('Senha redefinida. A troca será exigida no próximo login.');
db.close();
