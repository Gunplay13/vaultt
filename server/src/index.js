import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { CSRF_COOKIE, makeCsrfToken } from './auth.js';
import { csrfProtection } from './csrf.js';
import { ensureAdmin } from './seed.js';
import { connectRateLimitStore, createRateLimiter } from './services/rate-limits.js';
import { validateKycStorageConfig } from './services/kyc-storage.js';
import { validateNotificationConfig } from './notifications.js';
import { validateKycProviderConfig } from './services/kyc-provider.js';
import { captureError, jsonLog, requestLogger } from './services/observability.js';
import authRoutes from './routes/auth.js';
import portalRoutes from './routes/portal.js';
import adminRoutes from './routes/admin.js';
import publicRoutes from './routes/public.js';
import webhookRoutes from './routes/webhooks.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const production = process.env.NODE_ENV === 'production';
  const directives = {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    connectSrc: ["'self'", ...(process.env.API_URL ? [new URL(process.env.API_URL).origin] : [])],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    mediaSrc: ["'self'", 'blob:'],
    objectSrc: ["'none'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", 'https://fonts.googleapis.com'],
    styleSrcAttr: ["'unsafe-inline'"]
  };
  if (production) directives.upgradeInsecureRequests = [];
  app.use(helmet({
    contentSecurityPolicy: { directives },
    hsts: production ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false
  }));
  app.use(requestLogger);

  app.get('/healthz', (req, res) => res.status(200).json({
    status: 'ok',
    checkedAt: new Date().toISOString()
  }));
  app.get('/readyz', async (req, res) => {
    try {
      await db.ping();
      res.status(200).json({ status: 'ready', checkedAt: new Date().toISOString() });
    } catch (error) {
      captureError(error, { probe: 'readyz' });
      res.status(503).json({ status: 'not_ready', checkedAt: new Date().toISOString() });
    }
  });

  const allowedOrigins = new Set([
    ...(process.env.APP_URL ? [new URL(process.env.APP_URL).origin] : []),
    ...String(process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
      .map((origin) => new URL(origin).origin)
  ]);
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    const sameOrigin = origin && origin === `${req.protocol}://${req.get('host')}`;
    if (origin && !sameOrigin && !allowedOrigins.has(origin)) {
      return res.status(403).json({ error: 'Origin is not allowed.' });
    }
    if (origin && !sameOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.vary('Origin');
    }
    if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token,Last-Event-ID');
      return res.sendStatus(204);
    }
    next();
  });

  // Webhooks need the raw body, so they are mounted before express.json().
  app.use('/api/webhooks', webhookRoutes);
  app.use(cookieParser());
  app.use(csrfProtection);
  app.use(express.json({ limit: '6mb' }));
  app.get('/api/csrf', (req, res) => {
    const token = makeCsrfToken();
    res.cookie(CSRF_COOKIE, token, {
      httpOnly: true,
      sameSite: process.env.SESSION_COOKIE_SAMESITE === 'none' && production ? 'none' : 'lax',
      secure: production,
      maxAge: 8 * 60 * 60 * 1000
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ token });
  });

  app.use('/api/auth', createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }, 'rl:auth:'), authRoutes);
  app.use('/api/support', createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }, 'rl:support:'));
  app.use('/api/contact', createRateLimiter({ windowMs: 60 * 60 * 1000, limit: 20 }, 'rl:contact:'));
  app.use('/api/admin', adminRoutes);
  app.use('/api', publicRoutes);
  app.use('/api', portalRoutes);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // Serve the built React app in production.
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(dist, 'index.html')) : next()));
  }

  app.use((err, req, res, next) => {
    captureError(err, { requestId: req.get('X-Request-ID'), method: req.method, path: req.originalUrl });
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.env.NODE_ENV === 'production' && process.env.DB_DRIVER !== 'pg') {
    throw new Error('DB_DRIVER=pg is required in production.');
  }
  validateKycStorageConfig();
  validateNotificationConfig();
  validateKycProviderConfig();
  await connectRateLimitStore();
  await db.init();
  await ensureAdmin();
  const app = createApp();
  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => jsonLog('info', 'api_started', {
    port,
    db: db.driver,
    paymentsMode: process.env.PAYMENTS_MODE || 'mock'
  }));
}
