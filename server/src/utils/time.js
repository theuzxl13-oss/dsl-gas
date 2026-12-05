const pad = (n, l = 2) => String(n).padStart(l, '0');

/** Data/hora local no formato 'AAAA-MM-DD HH:MM:SS' (ordenável e filtrável por prefixo). */
export function now(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function today() {
  return now().slice(0, 10);
}
export function addMinutes(min, d = new Date()) {
  return now(new Date(d.getTime() + min * 60000));
}
/** AAAA-MM-DD -> DD/MM/AAAA */
export function brDate(s) {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
export function brDateTime(s) {
  if (!s) return '';
  return `${brDate(s)} ${s.slice(11, 16)}`;
}
