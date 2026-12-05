import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const NAME_RE = /^erp-\d{8}-\d{6}(-[a-z]+)?\.db$/;

export async function createBackup(db, tag = 'manual') {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const name = `erp-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${tag}.db`;
  const file = path.join(config.backupDir, name);
  await db.backup(file); // backup online e consistente (API de backup do SQLite)
  prune();
  return { name, size: fs.statSync(file).size };
}

export function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir).filter((f) => NAME_RE.test(f)).map((name) => {
    const st = fs.statSync(path.join(config.backupDir, name));
    return { name, size: st.size, created_at: st.mtime.toISOString() };
  }).sort((a, b) => b.name.localeCompare(a.name));
}

export function backupPath(name) {
  if (!NAME_RE.test(name)) return null; // impede path traversal
  const f = path.join(config.backupDir, name);
  return fs.existsSync(f) ? f : null;
}

function prune() {
  const all = listBackups();
  for (const b of all.slice(config.backupKeep)) fs.unlinkSync(path.join(config.backupDir, b.name));
}

export function scheduleBackups(db) {
  if (!config.backupIntervalHours) return null;
  const t = setInterval(() => createBackup(db, 'auto').catch((e) => console.error('Falha no backup automático:', e)),
    config.backupIntervalHours * 3600 * 1000);
  t.unref();
  return t;
}
