// Inicialização do modo demonstração (GitHub Pages / navegador): banco SQLite local + API real do servidor.
import './polyfills.js';
import { Database } from './sqlite.js';
import { migrations } from '../../server/src/db/migrations.js';
import { createDemoApi, installFetch, store } from './server.js';
import { seedDemo } from './seed.js';

const DB_KEY = 'erp_demo_db_v1';

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function resetDemo() {
  store.del(DB_KEY);
  store.del('erp_demo_cookies');
  location.reload();
}

export async function boot(onProgress) {
  let saved = null;
  try { const s = store.get(DB_KEY); if (s) saved = fromB64(s); } catch { saved = null; }
  const db = await Database.open(saved);
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < migrations.length; v++) {
    db.transaction(() => { db.exec(migrations[v]); db.pragma(`user_version = ${v + 1}`); })();
  }
  if (!saved) {
    onProgress?.('Gerando 30 dias de dados de demonstração…');
    store.del('erp_demo_cookies');
    await seedDemo(db);
  }
  let timer = null;
  const flush = () => { clearTimeout(timer); timer = null; store.set(DB_KEY, toB64(db.exportBytes())); };
  // Alterações são gravadas na hora; consultas (que também geram auditoria) com pequeno atraso.
  const save = (method) => {
    if (method !== 'GET') return flush();
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
  };
  window.addEventListener('pagehide', () => timer && flush());
  if (!saved) store.set(DB_KEY, toB64(db.exportBytes()));
  installFetch(createDemoApi(db), save);
  window.__erpDemo = { reset: resetDemo };
}
