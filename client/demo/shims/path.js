const join = (...p) => p.filter(Boolean).join('/').replace(/\/+/g, '/');
export default { join, resolve: join, dirname: (p) => p.split('/').slice(0, -1).join('/') || '/' };
export { join };
