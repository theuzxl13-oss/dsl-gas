import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { authenticate, requireAuth } from './middleware/auth.js';
import { csrfGuard, errorHandler } from './middleware/security.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import { productRoutes, categoryRoutes, stockRoutes } from './routes/products.js';
import clientRoutes from './routes/clients.js';
import cashRoutes from './routes/cash.js';
import saleRoutes from './routes/sales.js';
import { dashboardRoutes, reportRoutes, auditRoutes, backupRoutes } from './routes/misc.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.cookieSecure ? [] : null,
      },
    },
    hsts: config.cookieSecure,
  }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(csrfGuard);
  api.use(authenticate(db));
  api.get('/health', (_req, res) => res.json({ ok: true }));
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
  app.use('/api', api);

  // Frontend compilado (produção)
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
