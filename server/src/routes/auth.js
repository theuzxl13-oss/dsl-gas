import { Router } from 'express';
import { config } from '../config.js';
import { audit } from '../services/audit.js';
import { COOKIE, checkCredentials, createSession, publicUser, sha256 } from '../services/auth.js';
import { hashPassword, passwordPolicyError, verifyPassword } from '../utils/password.js';
import { rateLimit } from '../middleware/security.js';
import { badRequest, unauthorized } from '../utils/errors.js';
import { validate, z } from '../utils/validate.js';
import { now } from '../utils/time.js';

export default function authRoutes(db) {
  const r = Router();
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: 'Muitas tentativas de login. Aguarde alguns minutos.' });

  const cookieOpts = {
    httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/',
    maxAge: config.sessionHours * 3600 * 1000,
  };

  r.post('/login', loginLimiter, async (req, res) => {
    const body = validate(z.object({ username: z.string().min(1, 'Informe o usuário').max(100), password: z.string().min(1, 'Informe a senha').max(128) }), req.body);
    const { user, error, locked } = await checkCredentials(db, body.username, body.password);
    if (error) {
      audit(db, { userId: user?.id ?? null, ip: req.ip }, locked ? 'LOGIN_BLOQUEADO' : 'LOGIN_FALHA', 'user', user?.id ?? null, null, { username: body.username });
      throw unauthorized(error);
    }
    const token = createSession(db, user.id, req.ip, req.get('user-agent'));
    audit(db, { userId: user.id, ip: req.ip }, 'LOGIN', 'user', user.id);
    res.cookie(COOKIE, token, cookieOpts);
    res.json({ user: publicUser(db, db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) });
  });

  r.post('/logout', (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    if (req.user) audit(db, req.ctx, 'LOGOUT', 'user', req.user.id);
    res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
    res.json({ ok: true });
  });

  r.get('/me', (req, res) => {
    if (!req.user) throw unauthorized();
    res.json({ user: publicUser(db, req.user) });
  });

  r.post('/change-password', async (req, res) => {
    if (!req.user) throw unauthorized();
    const body = validate(z.object({ current_password: z.string().min(1, 'Informe a senha atual').max(128), new_password: z.string().max(128) }), req.body);
    if (!(await verifyPassword(body.current_password, req.user.password_hash))) throw badRequest('Senha atual incorreta');
    const err = passwordPolicyError(body.new_password);
    if (err) throw badRequest(err);
    if (body.new_password === body.current_password) throw badRequest('A nova senha deve ser diferente da atual');
    const hash = await hashPassword(body.new_password);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').run(hash, now(), req.user.id);
      // Revoga as demais sessões do usuário.
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(req.user.id, req.session.id);
      audit(db, req.ctx, 'SENHA_ALTERADA', 'user', req.user.id);
    })();
    res.json({ user: publicUser(db, db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  });

  return r;
}
