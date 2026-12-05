import { describe, it, expect, beforeAll } from 'vitest';
import { setup, login, makeProduct, PASSWORD } from './helpers.js';

let app, db, admin, func;
beforeAll(async () => {
  ({ app, db } = await setup());
  admin = await login(app, 'admin');
  func = await login(app, 'func');
});

describe('Produtos e estoque', () => {
  it('cadastra produto com saldo inicial gerando movimentação', async () => {
    const cat = await admin.post('/api/categories').send({ name: 'Gás' });
    const p = await makeProduct(admin, { code: 'P13', initial_quantity: 20 });
    await admin.put(`/api/products/${p.id}`).send({ ...p, category_id: cat.body.id });
    const d = await admin.get(`/api/products/${p.id}`);
    expect(d.body.quantity).toBe(20);
    expect(d.body.category_name).toBe('Gás');
    expect(d.body.movements).toHaveLength(1);
    expect(d.body.movements[0]).toMatchObject({ type: 'ENTRADA', quantity: 20, balance_before: 0, balance_after: 20, reason: 'Saldo inicial' });
  });

  it('rejeita código duplicado e valores inválidos', async () => {
    const dup = await admin.post('/api/products').send({ code: 'p13', description: 'x', min_stock: 0, cost_cents: 0, price_cents: 0 });
    expect(dup.status).toBe(409);
    const neg = await admin.post('/api/products').send({ code: 'NEG', description: 'x', min_stock: -1, cost_cents: 0, price_cents: 0 });
    expect(neg.status).toBe(400);
  });

  it('edição do cadastro não altera quantidade (só via movimentação)', async () => {
    const p = await makeProduct(admin, { initial_quantity: 7 });
    const r = await admin.put(`/api/products/${p.id}`).send({ ...p, quantity: 999, description: 'Alterado' });
    expect(r.body.quantity).toBe(7);
    expect(r.body.description).toBe('Alterado');
  });

  it('funcionário não pode cadastrar produto mas pode movimentar', async () => {
    const p = await makeProduct(admin, { initial_quantity: 5 });
    expect((await func.post('/api/products').send({ code: 'Z', description: 'Z', min_stock: 0, cost_cents: 0, price_cents: 0 })).status).toBe(403);
    const m = await func.post('/api/stock/movements').send({ product_id: p.id, type: 'SAIDA', quantity: 2, reason: 'Uso interno' });
    expect(m.status).toBe(201);
    expect(m.body.balance_after).toBe(3);
  });

  it('entrada com custo atualiza custo médio ponderado', async () => {
    const p = await makeProduct(admin, { initial_quantity: 10, cost_cents: 1000 });
    await admin.post('/api/stock/movements').send({ product_id: p.id, type: 'ENTRADA', quantity: 10, reason: 'Compra', unit_cost_cents: 2000 });
    const d = await admin.get(`/api/products/${p.id}`);
    expect(d.body.quantity).toBe(20);
    expect(d.body.cost_cents).toBe(1500);
  });

  it('bloqueia saída sem saldo e exige autorização de gerente', async () => {
    const p = await makeProduct(admin, { initial_quantity: 2 });
    const r = await func.post('/api/stock/movements').send({ product_id: p.id, type: 'SAIDA', quantity: 5, reason: 'Perda' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NEEDS_AUTHORIZATION');
    expect(r.body.canSelfAuthorize).toBe(false);
    // funcionário tentando "forçar" sem permissão
    const f = await func.post('/api/stock/movements').send({ product_id: p.id, type: 'SAIDA', quantity: 5, reason: 'Perda', authorization: { force: true } });
    expect(f.status).toBe(409);
    // credenciais de outro funcionário sem permissão
    const bad = await func.post('/api/stock/movements').send({ product_id: p.id, type: 'SAIDA', quantity: 5, reason: 'Perda', authorization: { username: 'func', password: PASSWORD } });
    expect(bad.status).toBe(403);
    // autorização do gerente
    const ok = await func.post('/api/stock/movements').send({ product_id: p.id, type: 'SAIDA', quantity: 5, reason: 'Perda', authorization: { username: 'gerente', password: PASSWORD } });
    expect(ok.status).toBe(201);
    expect(ok.body.balance_after).toBe(-3);
    const g = db.prepare(`SELECT id FROM users WHERE username='gerente'`).get();
    expect(ok.body.authorized_by).toBe(g.id);
    expect((await admin.get(`/api/products/${p.id}`)).body.quantity).toBe(-3);
  });

  it('estorno de movimentação exige justificativa e cria lançamento inverso', async () => {
    const p = await makeProduct(admin, { initial_quantity: 10 });
    const m = await admin.post('/api/stock/movements').send({ product_id: p.id, type: 'SAIDA', quantity: 4, reason: 'Ajuste' });
    expect((await admin.post(`/api/stock/movements/${m.body.id}/reverse`).send({ reason: '' })).status).toBe(400);
    expect((await func.post(`/api/stock/movements/${m.body.id}/reverse`).send({ reason: 'Lançado errado' })).status).toBe(403);
    const r = await admin.post(`/api/stock/movements/${m.body.id}/reverse`).send({ reason: 'Lançado errado' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ type: 'ENTRADA', quantity: 4, reversal_of: m.body.id });
    expect((await admin.get(`/api/products/${p.id}`)).body.quantity).toBe(10);
    expect((await admin.post(`/api/stock/movements/${m.body.id}/reverse`).send({ reason: 'De novo aqui' })).status).toBe(409);
  });

  it('filtra produtos em alerta de estoque mínimo', async () => {
    await makeProduct(admin, { code: 'LOW1', initial_quantity: 1, min_stock: 5 });
    const r = await admin.get('/api/products?status=ALERTA');
    expect(r.body.some((p) => p.code === 'LOW1' && p.stock_status === 'BAIXO')).toBe(true);
  });

  it('banco impede exclusão/alteração de movimentações', () => {
    expect(() => db.prepare('DELETE FROM stock_movements').run()).toThrow(/não podem ser excluídas/);
    expect(() => db.prepare('UPDATE stock_movements SET quantity = 1').run()).toThrow(/não podem ser alteradas/);
  });

  it('consistência: saldo do produto = soma das movimentações', () => {
    const rows = db.prepare(
      `SELECT p.id, p.quantity, COALESCE(SUM(CASE WHEN m.type='ENTRADA' THEN m.quantity ELSE -m.quantity END),0) AS calc
         FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id GROUP BY p.id`
    ).all();
    for (const r of rows) expect(r.quantity).toBe(r.calc);
  });
});
