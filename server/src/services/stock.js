import { now } from '../utils/time.js';
import { conflict, notFound, badRequest } from '../utils/errors.js';
import { audit } from './audit.js';

/**
 * Aplica uma movimentação de estoque. DEVE ser chamada dentro de db.transaction().
 * Atualiza o saldo do produto e grava a movimentação com saldo anterior/posterior.
 */
export function applyMovement(db, ctx, m) {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(m.productId);
  if (!p) throw notFound(`Produto ${m.productId} não encontrado`);
  if (!p.active && m.type === 'SAIDA' && !m.reversalOf && !m.allowInactive) throw badRequest(`Produto "${p.description}" está inativo`);
  const before = p.quantity;
  const after = m.type === 'ENTRADA' ? before + m.quantity : before - m.quantity;
  if (after < 0 && !m.authorizedBy) {
    throw conflict(`Saldo insuficiente para "${p.description}" (disponível: ${before}, solicitado: ${m.quantity})`, {
      code: 'NEEDS_AUTHORIZATION', available: before,
    });
  }
  const ts = now();
  const updates = { quantity: after, updated_at: ts };
  // Custo médio ponderado nas entradas com custo informado.
  if (m.type === 'ENTRADA' && m.unitCostCents != null && !m.reversalOf) {
    const base = Math.max(before, 0);
    updates.cost_cents = base + m.quantity > 0
      ? Math.round((base * p.cost_cents + m.quantity * m.unitCostCents) / (base + m.quantity))
      : m.unitCostCents;
  }
  db.prepare(`UPDATE products SET ${Object.keys(updates).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`)
    .run({ ...updates, id: p.id });
  const info = db.prepare(
    `INSERT INTO stock_movements (product_id, type, quantity, balance_before, balance_after, unit_cost_cents, reason, notes,
       user_id, authorized_by, sale_id, reversal_of, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(p.id, m.type, m.quantity, before, after, m.unitCostCents ?? null, m.reason, m.notes ?? null,
    ctx.userId, m.authorizedBy ?? null, m.saleId ?? null, m.reversalOf ?? null, ts);
  const movement = db.prepare('SELECT * FROM stock_movements WHERE id = ?').get(info.lastInsertRowid);
  audit(db, ctx, m.type === 'ENTRADA' ? 'ESTOQUE_ENTRADA' : 'ESTOQUE_SAIDA', 'product', p.id,
    { quantity: before, cost_cents: p.cost_cents },
    { quantity: after, cost_cents: updates.cost_cents ?? p.cost_cents, movement_id: movement.id, reason: m.reason, authorized_by: m.authorizedBy ?? null });
  return movement;
}

/** Retorna os itens que ficariam com saldo negativo (pré-checagem para pedir autorização). */
export function findShortages(db, items) {
  const need = new Map();
  for (const it of items) need.set(it.productId, (need.get(it.productId) || 0) + it.quantity);
  const out = [];
  for (const [productId, q] of need) {
    const p = db.prepare('SELECT id, description, quantity FROM products WHERE id = ?').get(productId);
    if (!p) throw notFound(`Produto ${productId} não encontrado`);
    if (p.quantity - q < 0) out.push({ ...p, requested: q });
  }
  return out;
}

export function movementsQuery(db, f = {}) {
  const where = [], params = {};
  if (f.product_id) { where.push('m.product_id = @product_id'); params.product_id = Number(f.product_id); }
  if (f.type) { where.push('m.type = @type'); params.type = f.type; }
  if (f.user_id) { where.push('m.user_id = @user_id'); params.user_id = Number(f.user_id); }
  if (f.from) { where.push('m.created_at >= @from'); params.from = f.from; }
  if (f.to) { where.push('m.created_at <= @to'); params.to = `${f.to} 23:59:59`; }
  if (f.q) { where.push('(p.code LIKE @q OR p.description LIKE @q OR m.reason LIKE @q)'); params.q = `%${f.q}%`; }
  const limit = Math.max(1, Math.min(Math.floor(Number(f.limit)) || 500, 5000));
  return db.prepare(
    `SELECT m.*, p.code AS product_code, p.description AS product_description, p.unit,
            u.name AS user_name, a.name AS authorized_by_name
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN users a ON a.id = m.authorized_by
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY m.id DESC LIMIT ${limit}`
  ).all(params);
}
