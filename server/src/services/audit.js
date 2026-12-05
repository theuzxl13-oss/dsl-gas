import { now } from '../utils/time.js';

const SENSITIVE = new Set(['password_hash', 'password', 'token_hash']);

function clean(obj) {
  if (obj == null) return null;
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (!SENSITIVE.has(k)) out[k] = v;
  return JSON.stringify(out);
}

/** Registra uma entrada de auditoria (imutável). ctx = { userId, ip } */
export function audit(db, ctx, action, entity, entityId, before = null, after = null) {
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, entity, entity_id, before_json, after_json, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(ctx?.userId ?? null, action, entity, entityId ?? null, clean(before), clean(after), ctx?.ip ?? null, now());
}

/** Retorna apenas os campos que mudaram (para histórico de alterações). */
export function diff(before, after) {
  const b = {}, a = {};
  for (const k of Object.keys(after)) {
    if (SENSITIVE.has(k) || k === 'updated_at') continue;
    if (before[k] !== after[k]) { b[k] = before[k]; a[k] = after[k]; }
  }
  return [b, a];
}
