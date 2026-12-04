const activeRequests = new Map();

export function jsonLog(level, message, fields = {}) {
  const entry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    service: 'storefront-vault-api',
    environment: process.env.NODE_ENV || 'development',
    ...fields
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();
  const requestId = req.get('X-Request-ID') || cryptoRandomId();
  res.setHeader('X-Request-ID', requestId);
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    jsonLog('info', 'http_request', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      ip: req.ip
    });
  });
  next();
}

function cryptoRandomId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function captureError(error, context = {}) {
  jsonLog('error', 'application_error', {
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
    ...context
  });

  const webhook = process.env.ERROR_TRACKING_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.ERROR_TRACKING_WEBHOOK_KEY
          ? { authorization: `Bearer ${process.env.ERROR_TRACKING_WEBHOOK_KEY}` }
          : {})
      },
      body: JSON.stringify({
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : null,
        timestamp: new Date().toISOString(),
        service: 'storefront-vault-api',
        ...context
      }),
      signal: AbortSignal.timeout(5000)
    });
  } catch (trackingError) {
    jsonLog('error', 'error_tracking_delivery_failed', {
      error: trackingError instanceof Error ? trackingError.message : String(trackingError)
    });
  }
}
