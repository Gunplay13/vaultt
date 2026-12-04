import { CSRF_COOKIE, verifyCsrfToken } from './auth.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function csrfProtection(req, res, next) {
  const pricesReadHasSideEffects = req.method === 'GET' && req.path === '/api/prices';
  if ((SAFE_METHODS.has(req.method) && !pricesReadHasSideEffects) || req.path.startsWith('/api/webhooks/')) return next();
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.get('x-csrf-token');
  if (!verifyCsrfToken(cookieToken, headerToken)) {
    return res.status(403).json({ error: 'CSRF validation failed. Refresh the page and try again.' });
  }
  next();
}
