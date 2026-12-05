import { Router } from 'express';
import { requirePermission, can } from '../middleware/auth.js';
import { requireAuthorization } from '../services/auth.js';
import { cancelSale, createSale, getSale } from '../services/sales.js';
import { findShortages } from '../services/stock.js';
import { forbidden } from '../utils/errors.js';
import { validate, z, optStr, reqStr, cents, qty, paymentMethod, parseId, authorization } from '../utils/validate.js';

export default function saleRoutes(db) {
  const r = Router();

  r.get('/', requirePermission('vendas.registrar'), (req, res) => {
    const where = [], p = {};
    const q = req.query;
    if (!can(req, 'caixa.ver_todos')) { where.push('s.user_id = @me'); p.me = req.user.id; }
    else if (q.user_id) { where.push('s.user_id = @uid'); p.uid = Number(q.user_id); }
    if (q.client_id) { where.push('s.client_id = @cid'); p.cid = Number(q.client_id); }
    if (q.status) { where.push('s.status = @st'); p.st = q.status; }
    if (q.payment_method) { where.push('s.payment_method = @pm'); p.pm = q.payment_method; }
    if (q.from) { where.push('s.created_at >= @from'); p.from = q.from; }
    if (q.to) { where.push('s.created_at <= @to'); p.to = `${q.to} 23:59:59`; }
    if (q.cash_session_id) { where.push('s.cash_session_id = @cs'); p.cs = Number(q.cash_session_id); }
    res.json(db.prepare(
      `SELECT s.*, c.name AS client_name, u.name AS user_name,
              (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS item_count
         FROM sales s LEFT JOIN clients c ON c.id = s.client_id JOIN users u ON u.id = s.user_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 2000`
    ).all(p));
  });

  r.get('/:id', requirePermission('vendas.registrar'), (req, res) => {
    const sale = getSale(db, parseId(req.params.id));
    if (sale.user_id !== req.user.id && !can(req, 'caixa.ver_todos')) throw forbidden();
    res.json(sale);
  });

  r.post('/', requirePermission('vendas.registrar', 'caixa.operar'), async (req, res) => {
    const data = validate(z.object({
      items: z.array(z.object({ product_id: z.coerce.number().int().positive(), quantity: qty() }), { error: 'Itens inválidos' })
        .min(1, 'Adicione ao menos um item').max(200),
      client_id: z.coerce.number().int().positive().nullable().optional(),
      discount_cents: cents('Desconto').default(0),
      payment_method: paymentMethod,
      notes: optStr(500),
      cash_session_id: z.coerce.number().int().positive().optional(),
      authorization,
    }), req.body);
    const items = data.items.map((i) => ({ productId: i.product_id, quantity: i.quantity }));
    let authorizedBy = null;
    const short = findShortages(db, items);
    if (short.length) {
      authorizedBy = await requireAuthorization(db, req.user, data.authorization, 'estoque.autorizar_negativo',
        `Saldo insuficiente: ${short.map((s) => `${s.description} (disp. ${s.quantity}, sol. ${s.requested})`).join('; ')}. É necessária autorização.`);
    }
    const sale = db.transaction(() => createSale(db, req.ctx, {
      items, clientId: data.client_id, discountCents: data.discount_cents, paymentMethod: data.payment_method,
      notes: data.notes, sessionId: data.cash_session_id, authorizedBy,
    }))();
    res.status(201).json(sale);
  });

  r.post('/:id/cancel', requirePermission('vendas.cancelar'), (req, res) => {
    const id = parseId(req.params.id);
    const data = validate(z.object({
      reason: reqStr(500, 'Justificativa').min(5, 'Justificativa deve ter ao menos 5 caracteres'),
      cash_session_id: z.coerce.number().int().positive().optional(),
    }), req.body);
    const sale = db.transaction(() => cancelSale(db, req.ctx, { saleId: id, reason: data.reason, sessionId: data.cash_session_id }))();
    res.json(sale);
  });

  return r;
}
