// Versão de demonstração do serviço de backup: mantém cópias apenas na memória do navegador.
const store = [];

export async function createBackup(db, tag = 'manual') {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const name = `erp-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${tag}.db`;
  const bytes = db.exportBytes();
  store.unshift({ name, bytes, size: bytes.length, created_at: d.toISOString() });
  return { name, size: bytes.length };
}
export function listBackups() {
  return store.map(({ name, size, created_at }) => ({ name, size, created_at }));
}
export function backupPath(name) {
  return store.find((b) => b.name === name) || null;
}
export function scheduleBackups() { return null; }
