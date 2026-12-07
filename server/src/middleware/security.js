import { AppError } from '../utils/errors.js';

/** Proteção CSRF: requisições que alteram dados precisam do cabeçalho X-Requested-With. */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'XMLHttpRequest') {
    return next(new AppError(403, 'Requisição bloqueada (CSRF)'));
  }
  next();
}

/** Limitador simples em memória (por chave/IP). */
export function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const t = Date.now();
    for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
  }, windowMs);
  timer.unref?.();
  return (req, _res, next) => {
    const key = req.ip;
    const t = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < t) h = { count: 0, reset: t + windowMs };
    h.count++;
    hits.set(key, h);
    if (h.count > max) return next(new AppError(429, message || 'Muitas requisições. Aguarde e tente novamente.'));
    next();
  };
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError || (err.status && err.status < 500)) {
    const body = { error: err.message };
    for (const k of ['code', 'fields', 'permission', 'canSelfAuthorize', 'available']) if (err[k] !== undefined) body[k] = err[k];
    return res.status(err.status).json(body);
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Registro duplicado: já existe um cadastro com este valor único' });
  if (String(err.code || '').startsWith('SQLITE_CONSTRAINT')) return res.status(400).json({ error: `Operação não permitida: ${err.message}` });
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor' });
}
