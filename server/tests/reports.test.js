import { describe, it, expect, beforeAll } from 'vitest';
import { setup, login, makeProduct } from './helpers.js';
import { today } from '../src/utils/time.js';

let app, admin, func;
const binary = (res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };

beforeAll(async () => {
  ({ app } = await setup());
  admin = await login(app, 'admin');
  func = await login(app, 'func');
  const p = await makeProduct(admin, { initial_quantity: 10, price_cents: 5000, cost_cents: 3000 });
  await admin.post('/api/cash/sessions').send({ opening_cents: 0 });
  await admin.post('/api/sales').send({ items: [{ product_id: p.id, quantity: 3 }], payment_method: 'CREDITO' });
  const s = (await admin.get('/api/cash/current')).body[0];
  await admin.post(`/api/cash/sessions/${s.session.id}/transactions`).send({ type: 'DESPESA', amount_cents: 2000, payment_method: 'PIX', description: 'Frete' });
});

describe('Relatórios e dashboard', () => {
  for (const type of ['estoque', 'movimentacoes', 'funcionarios', 'clientes', 'caixa', 'financeiro', 'vendas']) {
    it(`relatório ${type}: JSON, PDF e Excel`, async () => {
      const j = await admin.get(`/api/reports/${type}?from=2020-01-01&to=${today()}`);
      expect(j.status).toBe(200);
      expect(j.body.columns.length).toBeGreaterThan(2);
      const pdf = await admin.get(`/api/reports/${type}?format=pdf`).buffer(true).parse(binary);
      expect(pdf.status).toBe(200);
      expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
      const x = await admin.get(`/api/reports/${type}?format=xlsx`).buffer(true).parse(binary);
      expect(x.status).toBe(200);
      expect(x.body.subarray(0, 2).toString()).toBe('PK');
    });
  }

  it('financeiro calcula faturamento, CMV, lucro e resultado', async () => {
    const r = await admin.get('/api/reports/financeiro');
    expect(r.body.totals).toMatchObject({ revenue: 15000, cogs: 9000, grossProfit: 6000, expenses: 2000, result: 4000 });
  });

  it('rejeita relatório inexistente e datas inválidas', async () => {
    expect((await admin.get('/api/reports/xyz')).status).toBe(400);
    expect((await admin.get('/api/reports/vendas?from=01/01/2026')).status).toBe(400);
  });

  it('dashboard traz indicadores; financeiro só para quem tem permissão', async () => {
    const a = await admin.get('/api/dashboard');
    expect(a.body).toMatchObject({ products: 1, employees: 3, openCashSessions: 1 });
    expect(a.body.financial.today.revenue).toBe(15000);
    expect(a.body.revenue30).toHaveLength(30);
    const f = await func.get('/api/dashboard');
    expect(f.status).toBe(200);
    expect(f.body.financial).toBeUndefined();
  });

  it('backup gera arquivo SQLite e lista para download', async () => {
    const b = await admin.post('/api/backups');
    expect(b.status).toBe(201);
    const list = await admin.get('/api/backups');
    expect(list.body[0].name).toBe(b.body.name);
    expect((await admin.get('/api/backups/..%2F..%2Fetc%2Fpasswd')).status).toBe(404);
    expect((await func.get('/api/backups')).status).toBe(403);
  });

  it('auditoria lista eventos com filtros', async () => {
    const r = await admin.get('/api/audit?action=VENDA');
    expect(r.body.some((x) => x.action === 'VENDA_REGISTRADA')).toBe(true);
  });
});
