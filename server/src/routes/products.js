import { Router } from 'express';
import { requirePermission } from '../middleware/auth.js';
import { audit, diff } from '../services/audit.js';
import { applyMovement, findShortages, movementsQuery } from '../services/stock.js';
import { requireAuthorization } from '../services/auth.js';
import { badRequest, notFound, conflict } from '../utils/errors.js';
import { validate, z, optStr, reqStr, cents, qty, parseId, authorization, bool } from '../utils/validate.js';
import { now } from '../utils/time.js';

const productSchema = z.object({
  code: reqStr(50, 'Código'),
  description: reqStr(200, 'Descrição'),
  category_id: z.coerce.number().int().positive().nullable().optional(),
  unit: z.string().trim().min(1).max(10).default('UN'),
  min_stock: z.coerce.number({ error: 'Estoque mínimo inválido' }).int('Estoque mínimo deve ser inteiro').min(0, 'Estoque mínimo não pode ser negativo').max(1e9),
  cost_cents: cents('Custo'),
  price_cents: cents('Preço de venda'),
  active: bool,
});

const PRODUCT_SELECT = `SELECT p.*, c.name AS category_name,
  CASE WHEN p.quantity <= 0 THEN 'ZERADO' WHEN p.quantity <= p.min_stock THEN 'BAIXO' ELSE 'OK' END AS stock_status
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

export function categoryRoutes(db) {
  const r = Router();
  r.get('/', requirePermission('produtos.ver'), (_req, res) => {
    res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c ORDER BY name`).all());
  });
  r.post('/', requirePermission('produtos.editar'), (req, res) => {
    const { name } = validate(z.object({ name: reqStr(100, 'Nome') }), req.body);
    const c = db.transaction(() => {
      const info = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run(name, now());
      const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
      audit(db, req.ctx, 'CATEGORIA_CRIADA', 'category', c.id, null, c);
      return c;
    })();
    res.status(201).json(c);
  });
  r.put('/:id', requirePermission('produtos.editar'), (req, res) => {
    const id = parseId(req.params.id);
    const before = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!before) throw notFound('Categoria não encontrada');
    const data = validate(z.object({ name: reqStr(100, 'Nome'), active: bool }), req.body);
    db.transaction(() => {
      db.prepare('UPDATE categories SET name = ?, active = ? WHERE id = ?').run(data.name, data.active === undefined ? before.active : data.active ? 1 : 0, id);
      const [b, a] = diff(before, db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
      audit(db, req.ctx, 'CATEGORIA_ALTERADA', 'category', id, b, a);
    })();
    res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  });
  return r;
}

export function productRoutes(db) {
  const r = Router();
  const get = (id) => db.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).get(id);

  r.get('/', requirePermission('produtos.ver'), (req, res) => {
    const where = [], p = {};
    const q = req.query;
    if (q.q) { where.push('(p.code LIKE @q OR p.description LIKE @q)'); p.q = `%${q.q}%`; }
    if (q.category_id) { where.push('p.category_id = @cat'); p.cat = Number(q.category_id); }
    if (q.active === '1' || q.active === '0') { where.push('p.active = @a'); p.a = Number(q.active); }
    if (q.status === 'BAIXO') where.push('p.quantity <= p.min_stock AND p.quantity > 0');
    if (q.status === 'ZERADO') where.push('p.quantity <= 0');
    if (q.status === 'ALERTA') where.push('p.quantity <= p.min_stock');
    res.json(db.prepare(`${PRODUCT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.description LIMIT 5000`).all(p));
  });

  r.get('/:id', requirePermission('produtos.ver'), (req, res) => {
    const prod = get(parseId(req.params.id));
    if (!prod) throw notFound('Produto não encontrado');
    prod.movements = movementsQuery(db, { product_id: prod.id, limit: 200 });
    prod.history = db.prepare(
      `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.entity = 'product' AND a.entity_id = ? ORDER BY a.id DESC LIMIT 200`
    ).all(prod.id);
    res.json(prod);
  });

  r.post('/', requirePermission('produtos.editar'), (req, res) => {
    const data = validate(productSchema.extend({
      initial_quantity: z.coerce.number().int('Quantidade inicial deve ser inteira').min(0, 'Quantidade inicial não pode ser negativa').max(1e9).default(0),
    }), req.body);
    if (data.category_id && !db.prepare('SELECT 1 FROM categories WHERE id = ?').get(data.category_id)) throw badRequest('Categoria inválida');
    const ts = now();
    const id = db.transaction(() => {
      const info = db.prepare(
        `INSERT INTO products (code, description, category_id, unit, quantity, min_stock, cost_cents, price_cents, active, created_at, updated_at)
         VALUES (@code, @description, @category_id, @unit, 0, @min_stock, @cost_cents, @price_cents, 1, @ts, @ts)`
      ).run({ ...data, category_id: data.category_id ?? null, unit: data.unit.toUpperCase(), ts });
      const id = Number(info.lastInsertRowid);
      audit(db, req.ctx, 'PRODUTO_CRIADO', 'product', id, null, get(id));
      if (data.initial_quantity > 0) {
        applyMovement(db, req.ctx, { productId: id, type: 'ENTRADA', quantity: data.initial_quantity, reason: 'Saldo inicial' });
      }
      return id;
    })();
    res.status(201).json(get(id));
  });

  r.put('/:id', requirePermission('produtos.editar'), (req, res) => {
    const id = parseId(req.params.id);
    const before = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!before) throw notFound('Produto não encontrado');
    const data = validate(productSchema, req.body);
    if (data.category_id && !db.prepare('SELECT 1 FROM categories WHERE id = ?').get(data.category_id)) throw badRequest('Categoria inválida');
    db.transaction(() => {
      // A quantidade NÃO é editável aqui: só muda via movimentação.
      db.prepare(
        `UPDATE products SET code=@code, description=@description, category_id=@category_id, unit=@unit, min_stock=@min_stock,
           cost_cents=@cost_cents, price_cents=@price_cents, active=@active, updated_at=@ts WHERE id=@id`
      ).run({ ...data, category_id: data.category_id ?? null, unit: data.unit.toUpperCase(),
        active: data.active === undefined ? before.active : data.active ? 1 : 0, ts: now(), id });
      const [b, a] = diff(before, db.prepare('SELECT * FROM products WHERE id = ?').get(id));
      if (Object.keys(a).length) audit(db, req.ctx, 'PRODUTO_ALTERADO', 'product', id, b, a);
    })();
    res.json(get(id));
  });

  return r;
}

export function stockRoutes(db) {
  const r = Router();

  r.get('/movements', requirePermission('produtos.ver'), (req, res) => {
    res.json(movementsQuery(db, req.query));
  });

  r.post('/movements', requirePermission('estoque.movimentar'), async (req, res) => {
    const data = validate(z.object({
      product_id: z.coerce.number({ error: 'Produto é obrigatório' }).int().positive('Produto é obrigatório'),
      type: z.enum(['ENTRADA', 'SAIDA'], { error: 'Tipo inválido' }),
      quantity: qty(),
      reason: reqStr(200, 'Motivo'),
      notes: optStr(500),
      unit_cost_cents: cents('Custo unitário').nullable().optional(),
      authorization,
    }), req.body);
    let authorizedBy = null;
    if (data.type === 'SAIDA' && findShortages(db, [{ productId: data.product_id, quantity: data.quantity }]).length) {
      authorizedBy = await requireAuthorization(db, req.user, data.authorization, 'estoque.autorizar_negativo',
        'Saldo insuficiente para esta saída. É necessária autorização de um gerente ou administrador.');
    }
    const m = db.transaction(() => applyMovement(db, req.ctx, {
      productId: data.product_id, type: data.type, quantity: data.quantity, reason: data.reason, notes: data.notes,
      unitCostCents: data.type === 'ENTRADA' ? data.unit_cost_cents : null, authorizedBy,
    }))();
    res.status(201).json(m);
  });

  r.post('/movements/:id/reverse', requirePermission('estoque.estornar'), async (req, res) => {
    const id = parseId(req.params.id);
    const { reason, authorization: auth } = validate(z.object({ reason: reqStr(500, 'Justificativa').min(5, 'Justificativa deve ter ao menos 5 caracteres'), authorization }), req.body);
    const m = db.prepare('SELECT * FROM stock_movements WHERE id = ?').get(id);
    if (!m) throw notFound('Movimentação não encontrada');
    if (m.sale_id) throw badRequest('Movimentações de venda são estornadas pelo cancelamento da venda');
    if (m.reversal_of) throw badRequest('Não é possível estornar um estorno');
    if (m.reversed) throw conflict('Esta movimentação já foi estornada');
    const type = m.type === 'ENTRADA' ? 'SAIDA' : 'ENTRADA';
    let authorizedBy = null;
    if (type === 'SAIDA' && findShortages(db, [{ productId: m.product_id, quantity: m.quantity }]).length) {
      authorizedBy = await requireAuthorization(db, req.user, auth, 'estoque.autorizar_negativo', 'O estorno deixará o estoque negativo. É necessária autorização.');
    }
    const rev = db.transaction(() => {
      const fresh = db.prepare('SELECT reversed FROM stock_movements WHERE id = ?').get(id);
      if (fresh.reversed) throw conflict('Esta movimentação já foi estornada');
      const rev = applyMovement(db, req.ctx, {
        productId: m.product_id, type, quantity: m.quantity, reason: `Estorno da movimentação #${m.id}`, notes: reason,
        reversalOf: m.id, authorizedBy, allowInactive: true,
      });
      db.prepare('UPDATE stock_movements SET reversed = 1 WHERE id = ?').run(m.id);
      audit(db, req.ctx, 'ESTOQUE_ESTORNO', 'stock_movement', m.id, { reversed: 0 }, { reversed: 1, reason, reversal_id: rev.id });
      return rev;
    })();
    res.status(201).json(rev);
  });

  return r;
}
