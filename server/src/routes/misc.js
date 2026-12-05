import { Router } from 'express';
import { requirePermission, can } from '../middleware/auth.js';
import { buildReport, financialTotals } from '../services/reports.js';
import { sendReport } from '../services/export.js';
import { openSessionsOf, sessionSummary } from '../services/cash.js';
import { createBackup, listBackups, backupPath } from '../services/backup.js';
import { audit } from '../services/audit.js';
import { notFound } from '../utils/errors.js';
import { today, now } from '../utils/time.js';

export function dashboardRoutes(db) {
  const r = Router();
  r.get('/', requirePermission('dashboard.ver'), (req, res) => {
    const d = today();
    const month = d.slice(0, 7);
    const c = (sql, ...a) => db.prepare(sql).get(...a);
    const out = {
      products: c('SELECT COUNT(*) n FROM products WHERE active = 1').n,
      lowStock: c('SELECT COUNT(*) n FROM products WHERE active = 1 AND quantity <= min_stock').n,
      clients: c('SELECT COUNT(*) n FROM clients WHERE active = 1').n,
      employees: c('SELECT COUNT(*) n FROM users WHERE active = 1').n,
      stockValue: c('SELECT COALESCE(SUM(MAX(quantity,0) * cost_cents),0) v FROM products WHERE active = 1').v,
      openCashSessions: c(`SELECT COUNT(*) n FROM cash_sessions WHERE status = 'ABERTO'`).n,
    };
    const showFin = can(req, 'relatorios.ver') || can(req, 'caixa.ver_todos');
    out.lowStockList = db.prepare(
      `SELECT id, code, description, quantity, min_stock, unit FROM products WHERE active = 1 AND quantity <= min_stock ORDER BY quantity - min_stock LIMIT 10`
    ).all();
    out.myCash = can(req, 'caixa.operar')
      ? openSessionsOf(db, req.user.id).map((s) => {
        const sm = sessionSummary(db, s.id);
        return { id: s.id, opened_at: s.opened_at, expectedCash: sm.expectedCash, totalIn: sm.totalIn, totalOut: sm.totalOut, sales: sm.sales };
      })
      : [];
    out.stockToday = db.prepare(
      `SELECT type, COALESCE(SUM(quantity),0) q, COUNT(*) n FROM stock_movements WHERE created_at >= ? GROUP BY type`
    ).all(d);
    out.lastMovements = db.prepare(
      `SELECT m.id, m.type, m.quantity, m.reason, m.created_at, p.description, u.name AS user_name
         FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN users u ON u.id = m.user_id ORDER BY m.id DESC LIMIT 8`
    ).all();
    if (showFin) {
      out.financial = {
        today: financialTotals(db, { from: d, to: d }),
        month: financialTotals(db, { from: `${month}-01`, to: d }),
      };
      const from = new Date(); from.setDate(from.getDate() - 29);
      const fromStr = now(from).slice(0, 10);
      const daily = db.prepare(
        `SELECT substr(created_at,1,10) day, SUM(total_cents) total, COUNT(*) n FROM sales
          WHERE status = 'CONCLUIDA' AND created_at >= ? GROUP BY day ORDER BY day`
      ).all(fromStr);
      const map = Object.fromEntries(daily.map((x) => [x.day, x.total]));
      out.revenue30 = [];
      for (let i = 0; i < 30; i++) {
        const dt = new Date(from); dt.setDate(from.getDate() + i);
        const k = now(dt).slice(0, 10);
        out.revenue30.push({ day: k, total: map[k] || 0 });
      }
      out.lastTransactions = db.prepare(
        `SELECT t.id, t.type, t.direction, t.amount_cents, t.payment_method, t.description, t.created_at, u.name AS user_name
           FROM cash_transactions t JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT 8`
      ).all();
      out.topProducts = db.prepare(
        `SELECT p.description, SUM(i.quantity) q, SUM(i.total_cents) total FROM sale_items i JOIN sales s ON s.id = i.sale_id
           JOIN products p ON p.id = i.product_id WHERE s.status = 'CONCLUIDA' AND s.created_at >= ? GROUP BY p.id ORDER BY total DESC LIMIT 5`
      ).all(`${month}-01`);
    }
    res.json(out);
  });
  return r;
}

export function reportRoutes(db) {
  const r = Router();
  r.get('/:type', requirePermission('relatorios.ver'), async (req, res) => {
    const report = buildReport(db, req.params.type, req.query);
    const format = ['pdf', 'xlsx'].includes(req.query.format) ? req.query.format : 'json';
    if (format !== 'json') audit(db, req.ctx, 'RELATORIO_EXPORTADO', 'report', null, null, { type: req.params.type, format, filters: req.query });
    await sendReport(res, report, format);
  });
  return r;
}

export function auditRoutes(db) {
  const r = Router();
  r.get('/', requirePermission('auditoria.ver'), (req, res) => {
    const where = [], p = {};
    const q = req.query;
    if (q.user_id) { where.push('a.user_id = @uid'); p.uid = Number(q.user_id); }
    if (q.entity) { where.push('a.entity = @entity'); p.entity = q.entity; }
    if (q.action) { where.push('a.action LIKE @action'); p.action = `%${q.action}%`; }
    if (q.from) { where.push('a.created_at >= @from'); p.from = q.from; }
    if (q.to) { where.push('a.created_at <= @to'); p.to = `${q.to} 23:59:59`; }
    res.json(db.prepare(
      `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT 2000`
    ).all(p));
  });
  return r;
}

export function backupRoutes(db) {
  const r = Router();
  r.get('/', requirePermission('backup.gerenciar'), (_req, res) => res.json(listBackups()));
  r.post('/', requirePermission('backup.gerenciar'), async (req, res) => {
    const b = await createBackup(db, 'manual');
    audit(db, req.ctx, 'BACKUP_CRIADO', 'backup', null, null, b);
    res.status(201).json(b);
  });
  r.get('/:name', requirePermission('backup.gerenciar'), (req, res) => {
    const f = backupPath(req.params.name);
    if (!f) throw notFound('Backup não encontrado');
    audit(db, req.ctx, 'BACKUP_BAIXADO', 'backup', null, null, { name: req.params.name });
    res.download(f);
  });
  return r;
}
