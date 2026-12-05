import { describe, it, expect, beforeAll } from 'vitest';
import { setup, login, makeProduct, PASSWORD } from './helpers.js';

let app, db, admin, gerente, func, prod, client;
beforeAll(async () => {
  ({ app, db } = await setup());
  admin = await login(app, 'admin');
  gerente = await login(app, 'gerente');
  func = await login(app, 'func');
  prod = await makeProduct(admin, { code: 'P13', price_cents: 11000, cost_cents: 8000, initial_quantity: 10 });
  client = (await admin.post('/api/clients').send({ type: 'PF', name: 'Cliente Caixa' })).body;
});

describe('Caixa e vendas', () => {
  let session;

  it('venda exige caixa aberto', async () => {
    const r = await func.post('/api/sales').send({ items: [{ product_id: prod.id, quantity: 1 }], payment_method: 'PIX' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NO_CASH_SESSION');
  });

  it('abre caixa com operador, data/hora e valor inicial', async () => {
    const r = await func.post('/api/cash/sessions').send({ opening_cents: 10000 });
    expect(r.status).toBe(201);
    session = r.body.session;
    expect(session).toMatchObject({ status: 'ABERTO', opening_cents: 10000, operator_name: 'Func Teste' });
    expect(session.opened_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('impede segundo caixa simultâneo do mesmo operador sem autorização', async () => {
    const r = await func.post('/api/cash/sessions').send({ opening_cents: 0 });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NEEDS_AUTHORIZATION');
    const ok = await func.post('/api/cash/sessions').send({ opening_cents: 0, authorization: { username: 'gerente', password: PASSWORD } });
    expect(ok.status).toBe(201);
    expect(ok.body.session.authorized_by_name).toBe('Gerente Teste');
    // com 2 caixas, é preciso escolher o caixa
    const amb = await func.post('/api/sales').send({ items: [{ product_id: prod.id, quantity: 1 }], payment_method: 'PIX' });
    expect(amb.status).toBe(400);
    const c = await func.post(`/api/cash/sessions/${ok.body.session.id}/close`).send({ counted_cents: 0 });
    expect(c.body.session.status).toBe('FECHADO');
  });

  it('venda baixa estoque e lança no caixa atomicamente, com preço do servidor', async () => {
    const r = await func.post('/api/sales').send({
      items: [{ product_id: prod.id, quantity: 2, unit_price_cents: 1 }], payment_method: 'DINHEIRO', client_id: client.id, discount_cents: 1000,
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ subtotal_cents: 22000, discount_cents: 1000, total_cents: 21000, status: 'CONCLUIDA' });
    expect((await admin.get(`/api/products/${prod.id}`)).body.quantity).toBe(8);
    const s = await func.get(`/api/cash/sessions/${session.id}`);
    expect(s.body.expectedCash).toBe(10000 + 21000);
    expect(s.body.transactions[0]).toMatchObject({ type: 'VENDA', amount_cents: 21000, sale_id: r.body.id });
    const c = await admin.get(`/api/clients/${client.id}`);
    expect(c.body.sales).toHaveLength(1);
  });

  it('venda sem saldo exige autorização', async () => {
    const r = await func.post('/api/sales').send({ items: [{ product_id: prod.id, quantity: 50 }], payment_method: 'PIX' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NEEDS_AUTHORIZATION');
    expect((await admin.get(`/api/products/${prod.id}`)).body.quantity).toBe(8);
  });

  it('registra recebimento, despesa, reforço e sangria por forma de pagamento', async () => {
    const base = `/api/cash/sessions/${session.id}/transactions`;
    expect((await func.post(base).send({ type: 'RECEBIMENTO', amount_cents: 5000, payment_method: 'PIX', description: 'Fiado', client_id: client.id })).status).toBe(201);
    expect((await func.post(base).send({ type: 'RECEBIMENTO', amount_cents: 5000, payment_method: 'PIX', description: 'Sem cliente' })).status).toBe(400);
    expect((await func.post(base).send({ type: 'DESPESA', amount_cents: 2000, payment_method: 'DINHEIRO', description: 'Café' })).status).toBe(201);
    expect((await func.post(base).send({ type: 'REFORCO', amount_cents: 3000, payment_method: 'DINHEIRO', description: 'Troco' })).status).toBe(201);
    expect((await func.post(base).send({ type: 'SANGRIA', amount_cents: 1000, payment_method: 'PIX', description: 'x' })).status).toBe(400);
    const tooMuch = await func.post(base).send({ type: 'SANGRIA', amount_cents: 999999, payment_method: 'DINHEIRO', description: 'x' });
    expect(tooMuch.status).toBe(409);
    expect((await func.post(base).send({ type: 'SANGRIA', amount_cents: 20000, payment_method: 'DINHEIRO', description: 'Cofre' })).status).toBe(201);
    expect((await func.post(base).send({ type: 'ENTRADA', amount_cents: 0, payment_method: 'DINHEIRO', description: 'x' })).status).toBe(400);
    const s = await func.get(`/api/cash/sessions/${session.id}`);
    // 10000 + 21000 (venda) - 2000 + 3000 - 20000
    expect(s.body.expectedCash).toBe(12000);
    expect(s.body.byMethod.PIX).toMatchObject({ in: 5000, out: 0 });
  });

  it('outro operador não lança no caixa alheio', async () => {
    const r = await gerente.post(`/api/cash/sessions/${session.id}/transactions`).send({ type: 'ENTRADA', amount_cents: 100, payment_method: 'PIX', description: 'x' });
    expect(r.status).toBe(403);
  });

  it('cancelamento de venda exige justificativa, devolve estoque e estorna caixa', async () => {
    const sale = (await func.post('/api/sales').send({ items: [{ product_id: prod.id, quantity: 1 }], payment_method: 'DEBITO' })).body;
    expect((await admin.get(`/api/products/${prod.id}`)).body.quantity).toBe(7);
    expect((await func.post(`/api/sales/${sale.id}/cancel`).send({ reason: 'Desistência' })).status).toBe(403);
    expect((await gerente.post(`/api/sales/${sale.id}/cancel`).send({ reason: '' })).status).toBe(400);
    const c = await gerente.post(`/api/sales/${sale.id}/cancel`).send({ reason: 'Cliente desistiu' });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: 'CANCELADA', cancel_reason: 'Cliente desistiu', canceled_by_name: 'Gerente Teste' });
    expect((await admin.get(`/api/products/${prod.id}`)).body.quantity).toBe(8);
    const s = await func.get(`/api/cash/sessions/${session.id}`);
    expect(s.body.byMethod.DEBITO).toMatchObject({ in: 11000, out: 11000, net: 0 });
    expect((await gerente.post(`/api/sales/${sale.id}/cancel`).send({ reason: 'De novo aqui' })).status).toBe(409);
  });

  it('estorno de lançamento com justificativa (sem exclusão)', async () => {
    const s = await func.get(`/api/cash/sessions/${session.id}`);
    const despesa = s.body.transactions.find((t) => t.type === 'DESPESA');
    const sale = s.body.transactions.find((t) => t.type === 'VENDA');
    expect((await gerente.post(`/api/cash/transactions/${sale.id}/reverse`).send({ reason: 'Teste estorno' })).status).toBe(400);
    const r = await gerente.post(`/api/cash/transactions/${despesa.id}/reverse`).send({ reason: 'Despesa duplicada' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ type: 'ESTORNO', direction: 'E', amount_cents: 2000, reversal_of: despesa.id });
    const after = await func.get(`/api/cash/sessions/${session.id}`);
    expect(after.body.expectedCash).toBe(14000);
    expect(after.body.transactions.find((t) => t.id === despesa.id).reversed).toBe(1);
  });

  it('fecha caixa com esperado, contado, diferença e resumo', async () => {
    const r = await func.post(`/api/cash/sessions/${session.id}/close`).send({ counted_cents: 13500, notes: 'Faltou troco' });
    expect(r.status).toBe(200);
    expect(r.body.session).toMatchObject({ status: 'FECHADO', expected_cents: 14000, counted_cents: 13500, difference_cents: -500, closed_by_name: 'Func Teste' });
    expect(JSON.parse(r.body.session.summary_json).byMethod.DINHEIRO).toBeDefined();
    expect((await func.post(`/api/cash/sessions/${session.id}/close`).send({ counted_cents: 0 })).status).toBe(409);
    const tx = await func.post(`/api/cash/sessions/${session.id}/transactions`).send({ type: 'ENTRADA', amount_cents: 100, payment_method: 'PIX', description: 'x' });
    expect(tx.status).toBe(409);
  });

  it('relatório do caixa em PDF', async () => {
    const r = await func.get(`/api/cash/sessions/${session.id}/report?format=pdf`).buffer(true);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
  });

  it('funcionário só vê os próprios caixas; gerente vê todos', async () => {
    await gerente.post('/api/cash/sessions').send({ opening_cents: 500 });
    const f = await func.get('/api/cash/sessions');
    expect(f.body.every((s) => s.operator_name === 'Func Teste')).toBe(true);
    const g = await gerente.get('/api/cash/sessions');
    expect(g.body.some((s) => s.operator_name === 'Func Teste')).toBe(true);
  });

  it('registros financeiros não podem ser excluídos nem alterados no banco', () => {
    expect(() => db.prepare('DELETE FROM cash_transactions').run()).toThrow(/não podem ser excluídos/);
    expect(() => db.prepare('UPDATE cash_transactions SET amount_cents = 1').run()).toThrow(/não podem ser alterados/);
    expect(() => db.prepare('DELETE FROM sales').run()).toThrow();
    expect(() => db.prepare('UPDATE sales SET total_cents = 1').run()).toThrow();
    expect(() => db.prepare('DELETE FROM cash_sessions').run()).toThrow();
    expect(() => db.prepare('DELETE FROM audit_logs').run()).toThrow();
  });

  it('API não expõe rota de exclusão de registros financeiros', async () => {
    expect((await admin.del(`/api/sales/1`)).status).toBe(404);
    expect((await admin.del(`/api/cash/transactions/1`)).status).toBe(404);
  });

  it('consistência: estoque = soma das movimentações e caixa = soma dos lançamentos', () => {
    const p = db.prepare(
      `SELECT p.quantity, SUM(CASE WHEN m.type='ENTRADA' THEN m.quantity ELSE -m.quantity END) calc FROM products p
         JOIN stock_movements m ON m.product_id = p.id WHERE p.id = ?`
    ).get(prod.id);
    expect(p.quantity).toBe(p.calc);
    const sold = db.prepare(`SELECT SUM(i.quantity) q FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.status='CONCLUIDA' AND i.product_id=?`).get(prod.id).q;
    expect(p.quantity).toBe(10 - sold);
  });
});
