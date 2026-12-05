import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Fuso horário único para todo o sistema (datas gravadas em horário local).
process.env.TZ = process.env.TZ || 'America/Sao_Paulo';

export const config = {
  root,
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  dbPath: process.env.DB_PATH || path.join(root, 'data', 'erp.db'),
  backupDir: process.env.BACKUP_DIR || path.join(root, 'data', 'backups'),
  backupKeep: Number(process.env.BACKUP_KEEP || 30),
  backupIntervalHours: Number(process.env.BACKUP_INTERVAL_HOURS || 24),
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES || 120),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
  maxFailedLogins: 5,
  lockMinutes: 15,
  clientDist: path.join(root, 'client', 'dist'),
};
