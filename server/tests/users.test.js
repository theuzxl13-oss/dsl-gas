import { describe, it, expect, beforeAll } from 'vitest';
import { setup, login } from './helpers.js';

let app, db, admin, gerente, func;
beforeAll(async () => {
  ({ app, db } = await setup());
  admin = await login(app, 'admin');
  gerente = await login(app, 'gerente');
  func = await login(app, 'func');
});

describe('Funcionários e permissões', () => {
  it('funcionário não pode listar funcionários nem ver relatórios', async () => {
    expect((await func.get('/api/users')).status).toBe(403);
    expect((await func.get('/api/reports/estoque')).status).toBe(403);
    expect((await func.get('/api/audit')).status).toBe(403);
  });

  it('gerente vê funcionários mas não cadastra', async () => {
    expect((await gerente.get('/api/users')).status).toBe(200);
    const r = await gerente.post('/api/users').send({ name: 'X', username: 'x1', role: 'funcionario', password: 'Abcdef123' });
    expect(r.status).toBe(403);
  });

  it('admin cadastra funcionário com validação de CPF e usuário único', async () => {
    const bad = await admin.post('/api/users').send({ name: 'A', username: 'a1', role: 'funcionario', password: 'Abcdef123', cpf: '111.111.111-11' });
    expect(bad.status).toBe(400);
    const ok = await admin.post('/api/users').send({
      name: 'Maria Souza', username: 'maria', role: 'funcionario', password: 'Abcdef123', cpf: '529.982.247-25',
      position: 'Vendedora', admission_date: '2026-01-10', email: 'maria@exemplo.com',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.password_hash).toBeUndefined();
    const dup = await admin.post('/api/users').send({ name: 'B', username: 'MARIA', role: 'funcionario', password: 'Abcdef123' });
    expect(dup.status).toBe(409);
  });

  it('permissões individuais concedem acesso extra verificado no backend', async () => {
    const f = db.prepare(`SELECT id FROM users WHERE username = 'func'`).get();
    const cat = await admin.get('/api/users/permissions/catalog');
    const perms = [...cat.body.roles.funcionario, 'relatorios.ver'];
    const r = await admin.put(`/api/users/${f.id}/permissions`).send({ permissions: perms });
    expect(r.body.permissions).toContain('relatorios.ver');
    expect((await func.get('/api/reports/estoque')).status).toBe(200);
    // revoga
    await admin.put(`/api/users/${f.id}/permissions`).send({ permissions: cat.body.roles.funcionario });
    expect((await func.get('/api/reports/estoque')).status).toBe(403);
  });

  it('impede remover o último administrador e auto-desativação', async () => {
    const a = db.prepare(`SELECT * FROM users WHERE username = 'admin'`).get();
    const r = await admin.put(`/api/users/${a.id}`).send({ name: a.name, username: a.username, role: 'admin', active: false });
    expect(r.status).toBe(403);
  });

  it('desativar funcionário encerra suas sessões', async () => {
    const tmp = await admin.post('/api/users').send({ name: 'Temp', username: 'temp', role: 'funcionario', password: 'Abcdef123' });
    db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(tmp.body.id);
    const t = await login(app, 'temp', 'Abcdef123');
    expect((await t.get('/api/auth/me')).status).toBe(200);
    await admin.put(`/api/users/${tmp.body.id}`).send({ name: 'Temp', username: 'temp', role: 'funcionario', active: false });
    expect((await t.get('/api/auth/me')).status).toBe(401);
  });

  it('mantém histórico de alterações (auditoria) do funcionário', async () => {
    const m = db.prepare(`SELECT id FROM users WHERE username = 'maria'`).get();
    await admin.put(`/api/users/${m.id}`).send({ name: 'Maria S. Lima', username: 'maria', role: 'gerente', cpf: '52998224725' });
    const d = await admin.get(`/api/users/${m.id}`);
    const change = d.body.history.find((h) => h.action === 'FUNCIONARIO_ALTERADO');
    expect(JSON.parse(change.after_json)).toMatchObject({ name: 'Maria S. Lima', role: 'gerente' });
    expect(JSON.parse(change.before_json)).toMatchObject({ name: 'Maria Souza', role: 'funcionario' });
  });
});
