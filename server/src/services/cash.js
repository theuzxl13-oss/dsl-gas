import { now } from '../utils/time.js';
import { badRequest, conflict, notFound, forbidden } from '../utils/errors.js';
import { audit } from './audit.js';

export const METHODS = ['DINHEIRO', 'PIX', 'CREDITO', 'DEBITO'];
export const METHOD_LABELS = { DINHEIRO: 'Dinheiro', PIX: 'PIX', CREDITO: 'Cartão de crédito', DEBITO: 'Cartão de débito' };
export const TYPE_DIRECTION = { VENDA: 'E', RECEBIMENTO: 'E', ENTRADA: 'E', REFORCO: 'E', DESPESA: 'S', SAIDA: 'S', SANGRIA: 'S' };
export const TYPE_LABELS = {
  VENDA: 'Venda', RECEBIMENTO: 'Recebimento', ENTRADA: 'Entrada', REFORCO: 'Reforço',
  DESPESA: 'Despesa', SAIDA: 'Saída', SANGRIA: 'Sangria', ESTORNO: 'Estorno',
};

export function openSessionsOf(db, operatorId) {
  return db.prepare(`SELECT * FROM cash_sessions WHERE operator_id = ? AND status = 'ABERTO' ORDER BY id`).all(operatorId);
}

/** Resolve o caixa em que o usuário vai lançar. */
export function resolveSession(db, userId, sessionId) {
  if (sessionId) {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(sessionId);
    if (!s) throw notFound('Caixa não encontrado');
    if (s.status !== 'ABERTO') throw conflict('Este caixa está fechado');
    if (s.operator_id !== userId) throw forbidden('Você só pode lançar no seu próprio caixa');
    return s;
  }
  const open = openSessionsOf(db, userId);
  if (open.length === 0) throw conflict('Você não possui caixa aberto. Abra o caixa para continuar.', { code: 'NO_CASH_SESSION' });
  if (open.length > 1) throw badRequest('Você possui mais de um caixa aberto: selecione o caixa');
  return open[0];
}

export function sessionSummary(db, sessionId) {
  const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(sessionId);
  if (!s) throw notFound('Caixa não encontrado');
  const rows = db.prepare(
    `SELECT payment_method, direction, type, SUM(amount_cents) AS total, COUNT(*) AS n
       FROM cash_transactions WHERE cash_session_id = ? GROUP BY payment_method, direction, type`
  ).all(sessionId);
  const byMethod = Object.fromEntries(METHODS.map((m) => [m, { in: 0, out: 0, net: 0 }]));
  const byType = {};
  let totalIn = 0, totalOut = 0;
  for (const r of rows) {
    const k = r.direction === 'E' ? 'in' : 'out';
    byMethod[r.payment_method][k] += r.total;
    byMethod[r.payment_method].net += r.direction === 'E' ? r.total : -r.total;
    byType[r.type] = byType[r.type] || { in: 0, out: 0, count: 0 };
    byType[r.type][k] += r.total;
    byType[r.type].count += r.n;
    if (r.direction === 'E') totalIn += r.total; else totalOut += r.total;
  }
  const expectedCash = s.opening_cents + byMethod.DINHEIRO.net;
  const sales = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS total FROM sales WHERE cash_session_id = ? AND status = 'CONCLUIDA'`
  ).get(sessionId);
  return { session: s, byMethod, byType, totalIn, totalOut, expectedCash, sales };
}

export function cashBalance(db, sessionId) {
  return sessionSummary(db, sessionId).expectedCash;
}

/** Abre caixa. Deve ser chamada em transação; a autorização para múltiplos caixas é verificada antes. */
export function openSession(db, ctx, { operatorId, openingCents, authorizedBy, notes }) {
  const open = openSessionsOf(db, operatorId);
  if (open.length > 0 && !authorizedBy) {
    throw conflict('O operador já possui um caixa aberto. É necessária autorização para abrir outro.', { code: 'NEEDS_AUTHORIZATION' });
  }
  const operator = db.prepare('SELECT id, active FROM users WHERE id = ?').get(operatorId);
  if (!operator || !operator.active) throw badRequest('Operador inválido ou inativo');
  const info = db.prepare(
    `INSERT INTO cash_sessions (operator_id, opened_by, authorized_by, opened_at, opening_cents, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(operatorId, ctx.userId, open.length > 0 ? authorizedBy : null, now(), openingCents, notes ?? null);
  const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(info.lastInsertRowid);
  audit(db, ctx, 'CAIXA_ABERTURA', 'cash_session', s.id, null, s);
  return s;
}

/** Lança uma transação no caixa (dentro de transação). */
export function addTransaction(db, ctx, t) {
  const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(t.sessionId);
  if (!s || s.status !== 'ABERTO') throw conflict('Caixa fechado ou inexistente');
  const direction = t.direction || TYPE_DIRECTION[t.type];
  if (!direction) throw badRequest('Tipo de lançamento inválido');
  if (['SANGRIA', 'REFORCO'].includes(t.type) && t.paymentMethod !== 'DINHEIRO') {
    throw badRequest('Sangria e reforço devem ser em dinheiro');
  }
  if (direction === 'S' && t.paymentMethod === 'DINHEIRO') {
    const bal = cashBalance(db, s.id);
    if (t.amountCents > bal) {
      throw conflict(`Saldo em dinheiro insuficiente no caixa (disponível: R$ ${(bal / 100).toFixed(2).replace('.', ',')})`);
    }
  }
  if (t.clientId && !db.prepare('SELECT 1 FROM clients WHERE id = ?').get(t.clientId)) throw badRequest('Cliente não encontrado');
  const info = db.prepare(
    `INSERT INTO cash_transactions (cash_session_id, type, direction, amount_cents, payment_method, description,
       client_id, sale_id, user_id, reversal_of, reversal_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(s.id, t.type, direction, t.amountCents, t.paymentMethod, t.description, t.clientId ?? null, t.saleId ?? null,
    ctx.userId, t.reversalOf ?? null, t.reversalReason ?? null, now());
  const tx = db.prepare('SELECT * FROM cash_transactions WHERE id = ?').get(info.lastInsertRowid);
  audit(db, ctx, `CAIXA_${t.type}`, 'cash_transaction', tx.id, null, tx);
  return tx;
}

/** Estorna um lançamento avulso: cria lançamento inverso no caixa aberto do usuário. */
export function reverseTransaction(db, ctx, { txId, reason, sessionId }) {
  const tx = db.prepare('SELECT * FROM cash_transactions WHERE id = ?').get(txId);
  if (!tx) throw notFound('Lançamento não encontrado');
  if (tx.type === 'ESTORNO') throw badRequest('Não é possível estornar um estorno');
  if (tx.sale_id) throw badRequest('Lançamentos de venda devem ser estornados pelo cancelamento da venda');
  if (tx.reversed) throw conflict('Este lançamento já foi estornado');
  const origin = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(tx.cash_session_id);
  const target = origin.status === 'ABERTO' && !sessionId ? origin : resolveSession(db, ctx.userId, sessionId);
  const rev = addTransaction(db, ctx, {
    sessionId: target.id, type: 'ESTORNO', direction: tx.direction === 'E' ? 'S' : 'E',
    amountCents: tx.amount_cents, paymentMethod: tx.payment_method,
    description: `Estorno do lançamento #${tx.id}: ${tx.description}`, clientId: tx.client_id,
    reversalOf: tx.id, reversalReason: reason,
  });
  db.prepare('UPDATE cash_transactions SET reversed = 1, reversal_reason = ? WHERE id = ?').run(reason, tx.id);
  audit(db, ctx, 'CAIXA_ESTORNO', 'cash_transaction', tx.id, { reversed: 0 }, { reversed: 1, reason, reversal_id: rev.id });
  return rev;
}

export function closeSession(db, ctx, { sessionId, countedCents, notes }) {
  const sum = sessionSummary(db, sessionId);
  const s = sum.session;
  if (s.status !== 'ABERTO') throw conflict('Este caixa já está fechado');
  const difference = countedCents - sum.expectedCash;
  const summary = { byMethod: sum.byMethod, byType: sum.byType, totalIn: sum.totalIn, totalOut: sum.totalOut, sales: sum.sales };
  db.prepare(
    `UPDATE cash_sessions SET status = 'FECHADO', closed_at = ?, closed_by = ?, expected_cents = ?, counted_cents = ?,
       difference_cents = ?, summary_json = ?, notes = COALESCE(?, notes) WHERE id = ?`
  ).run(now(), ctx.userId, sum.expectedCash, countedCents, difference, JSON.stringify(summary), notes ?? null, s.id);
  const closed = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(s.id);
  audit(db, ctx, 'CAIXA_FECHAMENTO', 'cash_session', s.id, { status: 'ABERTO' }, closed);
  return closed;
}
