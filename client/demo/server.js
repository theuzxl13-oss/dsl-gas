// Executa as rotas REAIS do servidor dentro do navegador e intercepta fetch('/api/...').
import express from 'express';
import { authenticate, requireAuth } from '../../server/src/middleware/auth.js';
import { csrfGuard, errorHandler } from '../../server/src/middleware/security.js';
import authRoutes from '../../server/src/routes/auth.js';
import userRoutes from '../../server/src/routes/users.js';
import { productRoutes, categoryRoutes, stockRoutes } from '../../server/src/routes/products.js';
import clientRoutes from '../../server/src/routes/clients.js';
import cashRoutes from '../../server/src/routes/cash.js';
import saleRoutes from '../../server/src/routes/sales.js';
import { dashboardRoutes, reportRoutes, auditRoutes, backupRoutes } from '../../server/src/routes/misc.js';

const COOKIE_KEY = 'erp_demo_cookies';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* armazenamento indisponível */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
export { store };

function loadCookies() { try { return JSON.parse(store.get(COOKIE_KEY) || '{}'); } catch { return {}; } }

export function createDemoApi(db) {
  const api = express.Router();
  api.use(csrfGuard);
  api.use(authenticate(db));
  api.get('/health', (_req, res) => res.json({ ok: true, demo: true }));
  api.use('/auth', authRoutes(db));
  api.use(requireAuth);
  api.use('/users', userRoutes(db));
  api.use('/categories', categoryRoutes(db));
  api.use('/products', productRoutes(db));
  api.use('/stock', stockRoutes(db));
  api.use('/clients', clientRoutes(db));
  api.use('/cash', cashRoutes(db));
  api.use('/sales', saleRoutes(db));
  api.use('/dashboard', dashboardRoutes(db));
  api.use('/reports', reportRoutes(db));
  api.use('/audit', auditRoutes(db));
  api.use('/backups', backupRoutes(db));
  api.use((_req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

  let cookies = loadCookies();

  return function handle(method, url, headers, body) {
    return new Promise((resolve) => {
      const u = new URL(url, 'http://demo.local');
      const hdr = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      const req = {
        method, url: u.pathname + u.search, path: u.pathname.replace(/^\/api/, '') || '/',
        query: Object.fromEntries(u.searchParams), body: body ?? {}, params: {}, cookies,
        ip: 'navegador (demo)', headers: hdr, get: (h) => hdr[h.toLowerCase()],
      };
      const out = { status: 200, headers: {}, body: null, done: false };
      const finish = () => { if (!out.done) { out.done = true; resolve(out); } };
      const res = {
        status(c) { out.status = c; return res; },
        set(k, v) { if (typeof k === 'object') Object.assign(out.headers, k); else out.headers[k.toLowerCase()] = v; return res; },
        setHeader(k, v) { out.headers[k.toLowerCase()] = v; return res; },
        json(o) { out.headers['content-type'] = 'application/json'; out.body = JSON.stringify(o); finish(); return res; },
        send(b) { out.body = b; finish(); return res; },
        cookie(n, v) { cookies = { ...cookies, [n]: v }; req.cookies = cookies; store.set(COOKIE_KEY, JSON.stringify(cookies)); return res; },
        clearCookie(n) { const c = { ...cookies }; delete c[n]; cookies = c; store.set(COOKIE_KEY, JSON.stringify(cookies)); return res; },
        download(f) {
          if (!f?.bytes) { res.status(404).json({ error: 'Backup não encontrado' }); return res; }
          out.headers['content-type'] = 'application/octet-stream';
          out.headers['content-disposition'] = `attachment; filename="${f.name}"`;
          out.body = f.bytes; finish(); return res;
        },
      };
      const fail = (err) => {
        if (!err) return res.status(404).json({ error: 'Rota não encontrada' });
        try { errorHandler(err, req, res, () => {}); } catch (e) { res.status(500).json({ error: String(e.message || e) }); }
      };
      try { api.handle(req, res, fail); } catch (e) { fail(e); }
    });
  };
}

/** Substitui window.fetch para as chamadas /api, mantendo o fetch original para o resto. */
export function installFetch(handle, onAfter) {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const apiPath = url.startsWith('/api') ? url : null;
    if (!apiPath) return original(input, init);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const r = await handle(method, apiPath, init.headers, body);
    onAfter?.(method);
    let payload = r.body;
    if (payload && typeof payload !== 'string') payload = new Blob([payload]);
    return new Response(r.status === 204 ? null : payload, { status: r.status, headers: r.headers });
  };
  return original;
}
