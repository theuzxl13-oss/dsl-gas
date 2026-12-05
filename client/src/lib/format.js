export const brl = (cents) =>
  (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const num = (n) => Number(n || 0).toLocaleString('pt-BR');

/** 'AAAA-MM-DD...' -> 'DD/MM/AAAA' */
export function date(s) {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
export function datetime(s) {
  if (!s) return '';
  return `${date(s)} ${s.slice(11, 16)}`;
}
export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function monthStartISO() {
  return `${todayISO().slice(0, 7)}-01`;
}
export const onlyDigits = (s) => String(s || '').replace(/\D/g, '');
export function doc(v) {
  const c = onlyDigits(v);
  if (c.length === 11) return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (c.length === 14) return c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return v || '';
}
export function phone(v) {
  const c = onlyDigits(v);
  if (c.length === 11) return c.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (c.length === 10) return c.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return v || '';
}
export function maskDoc(v, type) {
  const c = onlyDigits(v).slice(0, type === 'PJ' ? 14 : 11);
  if (type === 'PJ') {
    return c.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
  }
  return c.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}
export function maskPhone(v) {
  const c = onlyDigits(v).slice(0, 11);
  if (c.length <= 10) return c.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
  return c.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
}

export const ROLE_LABELS = { admin: 'Administrador', gerente: 'Gerente', funcionario: 'Funcionário' };
export const METHOD_LABELS = { DINHEIRO: 'Dinheiro', PIX: 'PIX', CREDITO: 'Crédito', DEBITO: 'Débito' };
export const TYPE_LABELS = {
  VENDA: 'Venda', RECEBIMENTO: 'Recebimento', ENTRADA: 'Entrada', REFORCO: 'Reforço',
  DESPESA: 'Despesa', SAIDA: 'Saída', SANGRIA: 'Sangria', ESTORNO: 'Estorno',
};
