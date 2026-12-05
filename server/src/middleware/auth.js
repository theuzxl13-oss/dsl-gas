import { COOKIE, getSessionUser } from '../services/auth.js';
import { effectivePermissions } from '../permissions.js';
import { forbidden, unauthorized } from '../utils/errors.js';

export const authenticate = (db) => (req, _res, next) => {
  const r = getSessionUser(db, req.cookies?.[COOKIE]);
  if (r) {
    req.user = r.user;
    req.session = r.session;
    req.permissions = new Set(effectivePermissions(db, r.user));
    req.ctx = { userId: r.user.id, ip: req.ip };
  } else {
    req.ctx = { userId: null, ip: req.ip };
  }
  next();
};

export const requireAuth = (req, _res, next) => {
  if (!req.user) return next(unauthorized('Sessão expirada. Faça login novamente.'));
  if (req.user.must_change_password) {
    const e = forbidden('É necessário alterar sua senha antes de continuar');
    e.code = 'PASSWORD_CHANGE_REQUIRED';
    return next(e);
  }
  next();
};

export const requirePermission = (...perms) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  for (const p of perms) if (!req.permissions.has(p)) return next(forbidden());
  next();
};

export const can = (req, p) => req.permissions?.has(p);
