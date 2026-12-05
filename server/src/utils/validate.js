import { z } from 'zod';
import { badRequest } from './errors.js';

export { z };

export function validate(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const fields = {};
    for (const i of r.error.issues) {
      const k = i.path.join('.') || '_';
      if (!fields[k]) fields[k] = i.message;
    }
    const first = Object.entries(fields)[0];
    throw badRequest(first ? `${first[0] === '_' ? '' : first[0] + ': '}${first[1]}` : 'Dados inválidos', { fields });
  }
  return r.data;
}

// Helpers reutilizáveis
const emptyToNull = (v) => (typeof v === 'string' && v.trim() === '' ? null : v);
export const optStr = (max = 255) =>
  z.preprocess(emptyToNull, z.string().trim().max(max, `Máximo de ${max} caracteres`).nullable().optional());
export const reqStr = (max = 255, label = 'Campo') =>
  z.string({ error: `${label} é obrigatório` }).trim().min(1, `${label} é obrigatório`).max(max, `Máximo de ${max} caracteres`);
export const optDate = z.preprocess(
  emptyToNull,
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida').nullable().optional()
);
export const cents = (label = 'Valor') =>
  z.coerce.number({ error: `${label} inválido` }).int(`${label} inválido`).min(0, `${label} não pode ser negativo`).max(1e12, `${label} muito alto`);
export const positiveCents = (label = 'Valor') =>
  z.coerce.number({ error: `${label} inválido` }).int(`${label} inválido`).min(1, `${label} deve ser maior que zero`).max(1e12, `${label} muito alto`);
export const qty = (label = 'Quantidade') =>
  z.coerce.number({ error: `${label} inválida` }).int(`${label} deve ser um número inteiro`).min(1, `${label} deve ser maior que zero`).max(1e9, `${label} muito alta`);
export const id = z.coerce.number().int().positive();
export const paymentMethod = z.enum(['DINHEIRO', 'PIX', 'CREDITO', 'DEBITO'], { error: 'Forma de pagamento inválida' });
export const authorization = z
  .object({
    force: z.boolean().optional(),
    username: z.string().max(100).optional(),
    password: z.string().max(128).optional(),
  })
  .optional();

export function parseId(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw badRequest('Identificador inválido');
  return n;
}
/** Aceita true/false ou 1/0. */
export const bool = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Boolean).optional();
