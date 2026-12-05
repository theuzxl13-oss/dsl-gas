export function brl(cents) {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
export function num(n) {
  return Number(n || 0).toLocaleString('pt-BR');
}
