import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import request from 'supertest';

// Diretório temporário para backups durante os testes.
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-bk-'));

const { openDb } = await import('../src/db/index.js');
const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/utils/password.js');
const { now } = await import('../src/utils/time.js');

export const PASSWORD = 'Senha1234';

export async function setup() {
  const db = openDb(':memory:');
  const app = createApp(db);
  const hash = await hashPassword(PASSWORD);
  const ts = now();
  const ins = db.prepare(
    `INSERT INTO users (name, username, password_hash, role, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)`
  );
  ins.run('Admin Teste', 'admin', hash, 'admin', ts, ts);
  ins.run('Gerente Teste', 'gerente', hash, 'gerente', ts, ts);
  ins.run('Func Teste', 'func', hash, 'funcionario', ts, ts);
  return { db, app };
}

/** Cliente HTTP autenticado que mantém o cookie e envia o cabeçalho anti-CSRF. */
export async function login(app, username, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set('X-Requested-With', 'XMLHttpRequest').send({ username, password });
  if (res.status !== 200) throw new Error(`login falhou: ${res.status} ${JSON.stringify(res.body)}`);
  const wrap = (m) => (url) => agent[m](url).set('X-Requested-With', 'XMLHttpRequest');
  return { agent, get: wrap('get'), post: wrap('post'), put: wrap('put'), del: wrap('delete'), user: res.body.user };
}

export async function makeProduct(api, over = {}) {
  const res = await api.post('/api/products').send({
    code: over.code || `P${Math.random().toString(36).slice(2, 8)}`, description: over.description || 'Botijão P13',
    unit: 'UN', min_stock: over.min_stock ?? 5, cost_cents: over.cost_cents ?? 8000, price_cents: over.price_cents ?? 11000,
    initial_quantity: over.initial_quantity ?? 10,
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body;
}
