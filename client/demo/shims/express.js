// Implementação mínima do Router do Express para rodar as rotas reais do servidor no navegador.
function compile(path) {
  if (!path || path === '/') return { prefix: true, segs: [] };
  return { segs: path.split('/').filter(Boolean) };
}

function match(segs, pathSegs, prefix) {
  if (prefix ? pathSegs.length < segs.length : pathSegs.length !== segs.length) return null;
  const params = {};
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].startsWith(':')) params[segs[i].slice(1)] = decodeURIComponent(pathSegs[i]);
    else if (segs[i] !== pathSegs[i]) return null;
  }
  return params;
}

async function call(fn, req, res, next) {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.then === 'function') await r;
  } catch (e) {
    next(e);
  }
}

export function Router() {
  const layers = [];
  const add = (method) => (path, ...fns) => {
    if (typeof path === 'function' || path?.handle) { fns.unshift(path); path = '/'; }
    const c = compile(path);
    for (const fn of fns) layers.push({ method, segs: c.segs, prefix: method === 'USE', fn });
    return router;
  };
  const router = {
    use: add('USE'), get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE'),
    handle(req, res, out) {
      let i = 0;
      const base = req.path;
      const next = (err) => {
        req.path = base;
        if (err === 'router') return out();
        while (i < layers.length) {
          const l = layers[i++];
          if (l.method !== 'USE' && l.method !== req.method) continue;
          const pathSegs = base.split('/').filter(Boolean);
          const params = match(l.segs, pathSegs, l.prefix);
          if (!params) continue;
          if (err) continue; // erros sobem até o tratador global
          req.params = { ...req.params, ...params };
          if (l.fn.handle) {
            req.path = '/' + pathSegs.slice(l.segs.length).join('/');
            return l.fn.handle(req, res, next);
          }
          return call(l.fn, req, res, next);
        }
        out(err);
      };
      next();
    },
  };
  return router;
}

const express = { Router };
export default express;
