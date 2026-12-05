import { Router } from 'express';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS, ROLE_PERMISSIONS, ROLE_LABELS, effectivePermissions } from '../permissions.js';
import { audit, diff } from '../services/audit.js';
import { hashPassword, passwordPolicyError } from '../utils/password.js';
import { isValidCPF, onlyDigits } from '../utils/documents.js';
import { badRequest, notFound, forbidden } from '../utils/errors.js';
import { validate, z, optStr, reqStr, optDate, parseId, bool } from '../utils/validate.js';
import { now } from '../utils/time.js';

const FIELDS = 'id, name, cpf, birth_date, phone, email, address, position, admission_date, username, role, active, must_change_password, last_login_at, locked_until, created_at, updated_at';

const userSchema = z.object({
  name: reqStr(150, 'Nome'),
  cpf: optStr(20).refine((v) => !v || isValidCPF(v), 'CPF inválido').transform((v) => (v ? onlyDigits(v) : null)),
  birth_date: optDate,
  phone: optStr(30),
  email: optStr(150).refine((v) => !v || z.email().safeParse(v).success, 'E-mail inválido'),
  address: optStr(300),
  position: optStr(100),
  admission_date: optDate,
  username: reqStr(50, 'Usuário').regex(/^[a-zA-Z0-9._-]+$/, 'Usuário deve conter apenas letras, números, ponto, hífen ou sublinhado'),
  role: z.enum(['admin', 'gerente', 'funcionario'], { error: 'Nível de acesso inválido' }),
  active: bool,
});

export default function userRoutes(db) {
  const r = Router();
  const get = (id) => db.prepare(`SELECT ${FIELDS} FROM users WHERE id = ?`).get(id);
  const activeAdmins = () => db.prepare(`SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1`).get().n;

  r.get('/permissions/catalog', requirePermission('funcionarios.ver'), (_req, res) => {
    res.json({ permissions: PERMISSIONS, roles: ROLE_PERMISSIONS, roleLabels: ROLE_LABELS });
  });

  r.get('/', requirePermission('funcionarios.ver'), (req, res) => {
    const where = [], p = {};
    if (req.query.q) { where.push('(name LIKE @q OR username LIKE @q OR position LIKE @q)'); p.q = `%${req.query.q}%`; }
    if (req.query.role) { where.push('role = @role'); p.role = req.query.role; }
    if (req.query.active === '1' || req.query.active === '0') { where.push('active = @a'); p.a = Number(req.query.active); }
    res.json(db.prepare(`SELECT ${FIELDS} FROM users ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name`).all(p));
  });

  // Lista resumida para selects (operadores, responsáveis) — qualquer usuário autenticado.
  r.get('/options', (_req, res) => {
    res.json(db.prepare('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name').all());
  });

  r.get('/:id', requirePermission('funcionarios.ver'), (req, res) => {
    const u = get(parseId(req.params.id));
    if (!u) throw notFound('Funcionário não encontrado');
    const full = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    u.permissions = effectivePermissions(db, full);
    u.overrides = db.prepare('SELECT permission, granted FROM user_permissions WHERE user_id = ?').all(u.id);
    u.history = db.prepare(
      `SELECT a.*, us.name AS user_name FROM audit_logs a LEFT JOIN users us ON us.id = a.user_id
        WHERE (a.entity = 'user' AND a.entity_id = ?) OR a.user_id = ? ORDER BY a.id DESC LIMIT 200`
    ).all(u.id, u.id);
    res.json(u);
  });

  r.post('/', requirePermission('funcionarios.editar'), async (req, res) => {
    const data = validate(userSchema.extend({ password: z.string().max(128) }), req.body);
    const err = passwordPolicyError(data.password);
    if (err) throw badRequest(err);
    const hash = await hashPassword(data.password);
    const ts = now();
    const id = db.transaction(() => {
      const info = db.prepare(
        `INSERT INTO users (name, cpf, birth_date, phone, email, address, position, admission_date, username, password_hash, role,
           active, must_change_password, created_at, updated_at)
         VALUES (@name, @cpf, @birth_date, @phone, @email, @address, @position, @admission_date, @username, @hash, @role, 1, 1, @ts, @ts)`
      ).run({ ...data, hash, ts, cpf: data.cpf ?? null, birth_date: data.birth_date ?? null, phone: data.phone ?? null, email: data.email ?? null,
        address: data.address ?? null, position: data.position ?? null, admission_date: data.admission_date ?? null });
      audit(db, req.ctx, 'FUNCIONARIO_CRIADO', 'user', info.lastInsertRowid, null, get(info.lastInsertRowid));
      return info.lastInsertRowid;
    })();
    res.status(201).json(get(id));
  });

  r.put('/:id', requirePermission('funcionarios.editar'), (req, res) => {
    const id = parseId(req.params.id);
    const before = get(id);
    if (!before) throw notFound('Funcionário não encontrado');
    const data = validate(userSchema, req.body);
    const active = data.active === undefined ? before.active : data.active ? 1 : 0;
    if (id === req.user.id && (!active || data.role !== before.role)) throw forbidden('Você não pode desativar ou alterar o nível do seu próprio usuário');
    if (before.role === 'admin' && before.active && (data.role !== 'admin' || !active) && activeAdmins() <= 1) {
      throw badRequest('Deve existir pelo menos um administrador ativo');
    }
    db.transaction(() => {
      db.prepare(
        `UPDATE users SET name=@name, cpf=@cpf, birth_date=@birth_date, phone=@phone, email=@email, address=@address, position=@position,
           admission_date=@admission_date, username=@username, role=@role, active=@active, updated_at=@ts WHERE id=@id`
      ).run({ name: data.name, cpf: data.cpf ?? null, birth_date: data.birth_date ?? null, phone: data.phone ?? null, email: data.email ?? null,
        address: data.address ?? null, position: data.position ?? null, admission_date: data.admission_date ?? null,
        username: data.username, role: data.role, active, ts: now(), id });
      if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      const [b, a] = diff(before, get(id));
      audit(db, req.ctx, 'FUNCIONARIO_ALTERADO', 'user', id, b, a);
    })();
    res.json(get(id));
  });

  r.post('/:id/reset-password', requirePermission('funcionarios.editar'), async (req, res) => {
    const id = parseId(req.params.id);
    if (!get(id)) throw notFound('Funcionário não encontrado');
    const { password } = validate(z.object({ password: z.string().max(128) }), req.body);
    const err = passwordPolicyError(password);
    if (err) throw badRequest(err);
    const hash = await hashPassword(password);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?')
        .run(hash, now(), id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      audit(db, req.ctx, 'SENHA_REDEFINIDA', 'user', id);
    })();
    res.json({ ok: true });
  });

  r.put('/:id/permissions', requirePermission('funcionarios.editar'), (req, res) => {
    const id = parseId(req.params.id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) throw notFound('Funcionário não encontrado');
    const { permissions } = validate(z.object({ permissions: z.array(z.string()).max(100) }), req.body);
    const wanted = new Set(permissions.filter((p) => PERMISSIONS[p]));
    const base = new Set(ROLE_PERMISSIONS[user.role]);
    const before = effectivePermissions(db, user);
    db.transaction(() => {
      db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(id);
      const ins = db.prepare('INSERT INTO user_permissions (user_id, permission, granted) VALUES (?, ?, ?)');
      for (const p of Object.keys(PERMISSIONS)) {
        if (wanted.has(p) && !base.has(p)) ins.run(id, p, 1);
        if (!wanted.has(p) && base.has(p)) ins.run(id, p, 0);
      }
      audit(db, req.ctx, 'PERMISSOES_ALTERADAS', 'user', id, { permissions: before }, { permissions: effectivePermissions(db, user) });
    })();
    res.json({ permissions: effectivePermissions(db, user) });
  });

  return r;
}
