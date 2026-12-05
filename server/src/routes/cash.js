import { Router } from 'express';
import { requirePermission, can } from '../middleware/auth.js';
import { requireAuthorization } from '../services/auth.js';
import {
  addTransaction, closeSession, openSession, openSessionsOf, reverseTransaction, sessionSummary, resolveSession,
} from '../services/cash.js';
import { sendReport } from '../services/export.js';
import { cashSessionReport } from '../services/reports.js';
import { forbidden, notFound, badRequest } from '../utils/errors.js';
import { validate, z, optStr, reqStr, cents, positiveCents, paymentMethod, parseId, authorization } from '../utils/validate.js';

export default function cashRoutes(db) {
  const r = Router();

  const loadSession = (req, id) => {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(id);
    if (!s) throw notFound('Caixa não encontrado');
    if (s.operator_id !== req.user.id && !can(req, 'caixa.ver_todos')) throw forbidden('Você só pode acessar o seu próprio caixa');
    return s;
  };
  const detail = (id) => {
    const sum = sessionSummary(db, id);
    const names = db.prepare(
      `SELECT o.name AS operator_name, ob.name AS opened_by_name, a.name AS authorized_by_name, cb.name AS closed_by_name
         FROM cash_sessions s JOIN users o ON o.id = s.operator_id JOIN users ob ON ob.id = s.opened_by
         LEFT JOIN users a ON a.id = s.authorized_by LEFT JOIN users cb ON cb.id = s.closed_by WHERE s.id = ?`
    ).get(id);
    const transactions = db.prepare(
      `SELECT t.*, u.name AS user_name, c.name AS client_name FROM cash_transactions t JOIN users u ON u.id = t.user_id
         LEFT JOIN clients c ON c.id = t.client_id WHERE t.cash_session_id = ? ORDER BY t.id DESC`
    ).all(id);
    return { ...sum, session: { ...sum.session, ...names }, transactions };
  };

  // Caixas abertos do usuário logado.
  r.get('/current', requirePermission('caixa.operar'), (req, res) => {
    res.json(openSessionsOf(db, req.user.id).map((s) => detail(s.id)));
  });

  r.get('/sessions', requirePermission('caixa.operar'), (req, res) => {
    const where = [], p = {};
    if (!can(req, 'caixa.ver_todos')) { where.push('s.operator_id = @me'); p.me = req.user.id; }
    else if (req.query.operator_id) { where.push('s.operator_id = @op'); p.op = Number(req.query.operator_id); }
    if (req.query.status) { where.push('s.status = @st'); p.st = req.query.status; }
    if (req.query.from) { where.push('s.opened_at >= @from'); p.from = req.query.from; }
    if (req.query.to) { where.push('s.opened_at <= @to'); p.to = `${req.query.to} 23:59:59`; }
    res.json(db.prepare(
      `SELECT s.*, o.name AS operator_name, cb.name AS closed_by_name FROM cash_sessions s JOIN users o ON o.id = s.operator_id
         LEFT JOIN users cb ON cb.id = s.closed_by ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 1000`
    ).all(p));
  });

  r.get('/sessions/:id', requirePermission('caixa.operar'), (req, res) => {
    const s = loadSession(req, parseId(req.params.id));
    res.json(detail(s.id));
  });

  r.get('/sessions/:id/report', requirePermission('caixa.operar'), async (req, res) => {
    const s = loadSession(req, parseId(req.params.id));
    await sendReport(res, cashSessionReport(db, s.id), req.query.format || 'pdf');
  });

  r.post('/sessions', requirePermission('caixa.operar'), async (req, res) => {
    const data = validate(z.object({
      opening_cents: cents('Valor inicial'),
      operator_id: z.coerce.number().int().positive().optional(),
      notes: optStr(500),
      authorization,
    }), req.body);
    const operatorId = data.operator_id || req.user.id;
    if (operatorId !== req.user.id && !can(req, 'caixa.ver_todos')) throw forbidden('Você só pode abrir o seu próprio caixa');
    let authorizedBy = null;
    if (openSessionsOf(db, operatorId).length > 0) {
      authorizedBy = await requireAuthorization(db, req.user, data.authorization, 'caixa.autorizar_multiplo',
        'O operador já possui um caixa aberto. É necessária autorização para abrir outro caixa simultâneo.');
    }
    const s = db.transaction(() => openSession(db, req.ctx, { operatorId, openingCents: data.opening_cents, authorizedBy, notes: data.notes }))();
    res.status(201).json(detail(s.id));
  });

  r.post('/sessions/:id/transactions', requirePermission('caixa.operar'), (req, res) => {
    const id = parseId(req.params.id);
    const data = validate(z.object({
      type: z.enum(['RECEBIMENTO', 'ENTRADA', 'DESPESA', 'SAIDA', 'SANGRIA', 'REFORCO'], { error: 'Tipo de lançamento inválido' }),
      amount_cents: positiveCents('Valor'),
      payment_method: paymentMethod,
      description: reqStr(300, 'Descrição'),
      client_id: z.coerce.number().int().positive().nullable().optional(),
    }), req.body);
    if (data.type === 'RECEBIMENTO' && !data.client_id) throw badRequest('Informe o cliente do recebimento');
    const tx = db.transaction(() => {
      const s = resolveSession(db, req.user.id, id);
      return addTransaction(db, req.ctx, {
        sessionId: s.id, type: data.type, amountCents: data.amount_cents, paymentMethod: data.payment_method,
        description: data.description, clientId: data.client_id,
      });
    })();
    res.status(201).json(tx);
  });

  r.post('/transactions/:id/reverse', requirePermission('caixa.estornar'), (req, res) => {
    const id = parseId(req.params.id);
    const data = validate(z.object({
      reason: reqStr(500, 'Justificativa').min(5, 'Justificativa deve ter ao menos 5 caracteres'),
      session_id: z.coerce.number().int().positive().optional(),
    }), req.body);
    const rev = db.transaction(() => reverseTransaction(db, req.ctx, { txId: id, reason: data.reason, sessionId: data.session_id }))();
    res.status(201).json(rev);
  });

  r.post('/sessions/:id/close', requirePermission('caixa.operar'), (req, res) => {
    const s = loadSession(req, parseId(req.params.id));
    const data = validate(z.object({ counted_cents: cents('Valor contado'), notes: optStr(500) }), req.body);
    db.transaction(() => closeSession(db, req.ctx, { sessionId: s.id, countedCents: data.counted_cents, notes: data.notes }))();
    res.json(detail(s.id));
  });

  return r;
}
