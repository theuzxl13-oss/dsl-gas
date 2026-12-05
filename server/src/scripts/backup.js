import { config } from '../config.js';
import { openDb } from '../db/index.js';
import { createBackup } from '../services/backup.js';

const db = openDb(config.dbPath);
const b = await createBackup(db, 'cli');
console.log(`Backup criado: ${config.backupDir}/${b.name} (${b.size} bytes)`);
db.close();
