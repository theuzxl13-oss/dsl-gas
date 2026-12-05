import { Router } from 'express';
import { requirePermission } from '../middleware/auth.js';
import { audit, diff } from '../services/audit.js';
import { isValidCPF, isValidCNPJ, onlyDigits } from '../utils/documents.js';
import { notFound } from '../utils/errors.js';
import { validate, z, optStr, reqStr, parseId, bool } from '../utils/validate.js';
import { now } from '../utils/time.js';

const schema = z.object({
  type: z.enum(['PF', 'PJ'], { error: 'Tipo deve ser PF ou PJ' }),
  name: reqStr(200, 'Nome/Razão social'),
  document: optStr(20),
  phone: optStr(30),
  whatsapp: optStr(30),
  email: optStr(150).refine((v) => !v || z.email().safeParse(v).success, 'E-mail inválido'),
  cep: optStr(10),
  street: optStr(200),
  number: optStr(20),
  complement: optStr(100),
  district: optStr(100),
  city: optStr(100),
  state: optStr(2),
  notes: optStr(2000),
  active: bool,
}).superRefine((d, ctx) => {
  if (!d.document) return;
  const ok = d.type === 'PF' ? isValidCPF(d.document) : isValidCNPJ(d.document);
  if (!ok) ctx.addIssue({ code: 'custom', path: ['document'], message: d.type === 'PF' ? 'CPF inválido' : 'CNPJ inválido' });
});

const COLS = ['type', 'name', 'document', 'phone', 'whatsapp', 'email', 'cep', 'street', 'number', 'complement', 'district', 'city', 'state', 'notes'];

export default function clientRoutes(db) {
  const r = Router();
  const get = (id) => db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  const norm = (d) => {
    const o = {};
    for (const c of COLS) o[c] = d[c] ?? null;
    o.document = d.document ? onlyDigits(d.document) : null;
    o.state = d.state ? d.state.toUpperCase() : null;
    return o;
  };

  r.get('/', requirePermission('clientes.ver'), (req, res) => {
    const where = [], p = {};
    if (req.query.q) {
      where.push('(c.name LIKE @q OR c.document LIKE @qd OR c.phone LIKE @q OR c.whatsapp LIKE @q OR c.email LIKE @q OR c.city LIKE @q)');
      p.q = `%${req.query.q}%`; p.qd = `%${onlyDigits(req.query.q) || req.query.q}%`;
    }
    if (req.query.type) { where.push('c.type = @type'); p.type = req.query.type; }
    if (req.query.active === '1' || req.query.active === '0') { where.push('c.active = @a'); p.a = Number(req.query.active); }
    res.json(db.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM sales s WHERE s.client_id = c.id AND s.status = 'CONCLUIDA') AS purchases,
              (SELECT COALESCE(SUM(total_cents),0) FROM sales s WHERE s.client_id = c.id AND s.status = 'CONCLUIDA') AS purchases_total
         FROM clients c ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.name LIMIT 5000`
    ).all(p));
  });

  r.get('/:id', requirePermission('clientes.ver'), (req, res) => {
    const c = get(parseId(req.params.id));
    if (!c) throw notFound('Cliente não encontrado');
    c.sales = db.prepare(
      `SELECT s.*, u.name AS user_name FROM sales s JOIN users u ON u.id = s.user_id WHERE s.client_id = ? ORDER BY s.id DESC LIMIT 200`
    ).all(c.id);
    c.transactions = db.prepare(
      `SELECT t.*, u.name AS user_name FROM cash_transactions t JOIN users u ON u.id = t.user_id
        WHERE t.client_id = ? AND t.sale_id IS NULL ORDER BY t.id DESC LIMIT 200`
    ).all(c.id);
    c.history = db.prepare(
      `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.entity = 'client' AND a.entity_id = ? ORDER BY a.id DESC LIMIT 200`
    ).all(c.id);
    res.json(c);
  });

  r.post('/', requirePermission('clientes.editar'), (req, res) => {
    const d = norm(validate(schema, req.body));
    const ts = now();
    const id = db.transaction(() => {
      const info = db.prepare(
        `INSERT INTO clients (${COLS.join(', ')}, active, created_at, updated_at) VALUES (${COLS.map((c) => '@' + c).join(', ')}, 1, @ts, @ts)`
      ).run({ ...d, ts });
      audit(db, req.ctx, 'CLIENTE_CRIADO', 'client', info.lastInsertRowid, null, get(info.lastInsertRowid));
      return info.lastInsertRowid;
    })();
    res.status(201).json(get(id));
  });

  r.put('/:id', requirePermission('clientes.editar'), (req, res) => {
    const id = parseId(req.params.id);
    const before = get(id);
    if (!before) throw notFound('Cliente não encontrado');
    const raw = validate(schema, req.body);
    const d = norm(raw);
    db.transaction(() => {
      db.prepare(`UPDATE clients SET ${COLS.map((c) => `${c} = @${c}`).join(', ')}, active = @active, updated_at = @ts WHERE id = @id`)
        .run({ ...d, active: raw.active === undefined ? before.active : raw.active ? 1 : 0, ts: now(), id });
      const [b, a] = diff(before, get(id));
      if (Object.keys(a).length) audit(db, req.ctx, 'CLIENTE_ALTERADO', 'client', id, b, a);
    })();
    res.json(get(id));
  });

  return r;
}
