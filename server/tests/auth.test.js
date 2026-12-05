import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { setup, login, PASSWORD } from './helpers.js';

let app, db;
beforeAll(async () => ({ app, db } = await setup()));
const X = { 'X-Requested-With': 'XMLHttpRequest' };

describe('Autenticação e segurança', () => {
  it('rejeita credenciais inválidas sem revelar se o usuário existe', async () => {
    const a = await request(app).post('/api/auth/login').set(X).send({ username: 'admin', password: 'errada123' });
    const b = await request(app).post('/api/auth/login').set(X).send({ username: 'naoexiste', password: 'errada123' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error).toBe(b.body.error);
  });

  it('armazena senha com hash scrypt (nunca em texto puro)', () => {
    const u = db.prepare('SELECT password_hash FROM users WHERE username = ?').get('admin');
    expect(u.password_hash.startsWith('scrypt$')).toBe(true);
    expect(u.password_hash).not.toContain(PASSWORD);
  });

  it('exige autenticação nas rotas protegidas', async () => {
    const r = await request(app).get('/api/products');
    expect(r.status).toBe(401);
  });

  it('bloqueia requisições de escrita sem cabeçalho anti-CSRF', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'admin', password: PASSWORD });
    expect(r.status).toBe(403);
  });

  it('define cookie de sessão httpOnly e SameSite=Strict', async () => {
    const r = await request(app).post('/api/auth/login').set(X).send({ username: 'admin', password: PASSWORD });
    const cookie = r.headers['set-cookie'][0];
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it('bloqueia a conta após 5 tentativas incorretas', async () => {
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/login').set(X).send({ username: 'func', password: 'xxxxxxx1' });
    const r = await request(app).post('/api/auth/login').set(X).send({ username: 'func', password: PASSWORD });
    expect(r.status).toBe(401);
    expect(r.body.error).toMatch(/bloqueado/);
    db.prepare(`UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE username = 'func'`).run();
    const ok = await request(app).post('/api/auth/login').set(X).send({ username: 'func', password: PASSWORD });
    expect(ok.status).toBe(200);
  });

  it('exige troca de senha quando marcado e aplica política de senha', async () => {
    const admin = await login(app, 'admin');
    const created = await admin.post('/api/users').send({ name: 'Novo', username: 'novo', role: 'funcionario', password: 'Inicial123' });
    expect(created.status).toBe(201);
    const u = await login(app, 'novo', 'Inicial123');
    expect(u.user.must_change_password).toBe(true);
    const blocked = await u.get('/api/dashboard');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const weak = await u.post('/api/auth/change-password').send({ current_password: 'Inicial123', new_password: '123' });
    expect(weak.status).toBe(400);
    const ok = await u.post('/api/auth/change-password').send({ current_password: 'Inicial123', new_password: 'NovaSenha99' });
    expect(ok.status).toBe(200);
    expect((await u.get('/api/dashboard')).status).toBe(200);
  });

  it('logout invalida a sessão no servidor', async () => {
    const u = await login(app, 'gerente');
    expect((await u.get('/api/auth/me')).status).toBe(200);
    await u.post('/api/auth/logout');
    expect((await u.get('/api/auth/me')).status).toBe(401);
  });

  it('registra login na auditoria', () => {
    const n = db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE action IN ('LOGIN','LOGIN_FALHA','LOGIN_BLOQUEADO')`).get().n;
    expect(n).toBeGreaterThan(3);
  });
});
