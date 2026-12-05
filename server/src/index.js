import { config } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';
import { ensureAdmin } from './bootstrap.js';
import { createBackup, scheduleBackups } from './services/backup.js';

const db = openDb(config.dbPath);
const admin = await ensureAdmin(db);
if (admin) {
  console.log('\n==============================================================');
  console.log(' Administrador inicial criado');
  console.log(`   usuário: ${admin.username}`);
  console.log(`   senha:   ${admin.password}`);
  console.log(' A troca de senha será exigida no primeiro acesso.');
  console.log('==============================================================\n');
}
scheduleBackups(db);
createBackup(db, 'inicio').catch((e) => console.error('Falha no backup inicial:', e.message));

const app = createApp(db);
const server = app.listen(config.port, () => console.log(`Gestor ERP rodando em http://localhost:${config.port}`));

const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
