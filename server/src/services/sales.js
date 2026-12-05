import { now } from '../utils/time.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { audit } from './audit.js';
import { applyMovement } from './stock.js';
import { addTransaction, resolveSession } from './cash.js';

/** Registra venda: baixa estoque + venda + lançamento no caixa, atomicamente (chamar em transação). */
export function createSale(db, ctx, input) {
  const session = resolveSession(db, ctx.userId, input.sessionId);
  if (input.clientId && !db.prepare('SELECT 1 FROM clients WHERE id = ? AND active = 1').get(input.clientId)) {
    throw badRequest('Cliente não encontrado ou inativo');
  }
  const lines = input.items.map((it) => {
    const p = db.prepare('SELECT * FROM products WHERE id = ?').get(it.productId);
    if (!p) throw notFound(`Produto ${it.productId} não encontrado`);
    if (!p.active) throw badRequest(`Produto "${p.description}" está inativo`);
    return { p, quantity: it.quantity, unit: p.price_cents, total: p.price_cents * it.quantity };
  });
  const subtotal = lines.reduce((a, l) => a + l.total, 0);
  const discount = input.discountCents || 0;
  if (discount > subtotal) throw badRequest('Desconto maior que o subtotal');
  const total = subtotal - discount;
  if (total <= 0) throw badRequest('O total da venda deve ser maior que zero');

  const info = db.prepare(
    `INSERT INTO sales (cash_session_id, client_id, user_id, subtotal_cents, discount_cents, total_cents, payment_method, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(session.id, input.clientId ?? null, ctx.userId, subtotal, discount, total, input.paymentMethod, input.notes ?? null, now());
  const saleId = Number(info.lastInsertRowid);
  for (const l of lines) {
    db.prepare(
      `INSERT INTO sale_items (sale_id, product_id, quantity, unit_price_cents, unit_cost_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(saleId, l.p.id, l.quantity, l.unit, l.p.cost_cents, l.total);
    applyMovement(db, ctx, {
      productId: l.p.id, type: 'SAIDA', quantity: l.quantity, reason: `Venda #${saleId}`,
      saleId, authorizedBy: input.authorizedBy,
    });
  }
  addTransaction(db, ctx, {
    sessionId: session.id, type: 'VENDA', amountCents: total, paymentMethod: input.paymentMethod,
    description: `Venda #${saleId}`, clientId: input.clientId, saleId,
  });
  const sale = getSale(db, saleId);
  audit(db, ctx, 'VENDA_REGISTRADA', 'sale', saleId, null, { total_cents: total, items: sale.items.length, payment_method: input.paymentMethod });
  return sale;
}

/** Cancela venda com justificativa: devolve estoque e estorna o valor no caixa aberto. */
export function cancelSale(db, ctx, { saleId, reason, sessionId }) {
  const sale = getSale(db, saleId);
  if (sale.status === 'CANCELADA') throw conflict('Esta venda já foi cancelada');
  const origin = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(sale.cash_session_id);
  const target = origin.status === 'ABERTO' && !sessionId ? origin : resolveSession(db, ctx.userId, sessionId);
  for (const it of sale.items) {
    applyMovement(db, ctx, {
      productId: it.product_id, type: 'ENTRADA', quantity: it.quantity,
      reason: `Estorno da venda #${saleId}`, notes: reason, saleId, allowInactive: true,
    });
  }
  const tx = db.prepare(`SELECT * FROM cash_transactions WHERE sale_id = ? AND type = 'VENDA'`).get(saleId);
  addTransaction(db, ctx, {
    sessionId: target.id, type: 'ESTORNO', direction: 'S', amountCents: sale.total_cents,
    paymentMethod: sale.payment_method, description: `Cancelamento da venda #${saleId}`,
    clientId: sale.client_id, saleId, reversalOf: tx?.id, reversalReason: reason,
  });
  if (tx) db.prepare('UPDATE cash_transactions SET reversed = 1, reversal_reason = ? WHERE id = ?').run(reason, tx.id);
  db.prepare(`UPDATE sales SET status = 'CANCELADA', canceled_at = ?, canceled_by = ?, cancel_reason = ? WHERE id = ?`)
    .run(now(), ctx.userId, reason, saleId);
  audit(db, ctx, 'VENDA_CANCELADA', 'sale', saleId, { status: 'CONCLUIDA' }, { status: 'CANCELADA', reason });
  return getSale(db, saleId);
}

export function getSale(db, id) {
  const sale = db.prepare(
    `SELECT s.*, c.name AS client_name, u.name AS user_name, cu.name AS canceled_by_name
       FROM sales s LEFT JOIN clients c ON c.id = s.client_id JOIN users u ON u.id = s.user_id
       LEFT JOIN users cu ON cu.id = s.canceled_by WHERE s.id = ?`
  ).get(id);
  if (!sale) throw notFound('Venda não encontrada');
  sale.items = db.prepare(
    `SELECT i.*, p.code, p.description, p.unit FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = ?`
  ).all(id);
  return sale;
}
