const API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_PROTECTED_GETS = new Set(['/prices']);
let csrfToken;
let csrfRequest;

async function getCsrfToken() {
  if (csrfToken) return csrfToken;
  if (!csrfRequest) {
    csrfRequest = fetch(`${API_BASE}/api/csrf`, { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) throw new Error(data.error || 'Could not initialize request security.');
        csrfToken = data.token;
        return csrfToken;
      })
      .finally(() => { csrfRequest = null; });
  }
  return csrfRequest;
}

async function request(path, method = 'GET', body, retryCsrf = true) {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (!SAFE_METHODS.has(method) || CSRF_PROTECTED_GETS.has(path)) headers['X-CSRF-Token'] = await getCsrfToken();
  const res = await fetch(`${API_BASE}/api${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (
    res.status === 403 &&
    retryCsrf &&
    data.error?.startsWith('CSRF validation failed')
  ) {
    csrfToken = null;
    return request(path, method, body, false);
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
export const api = {
  get: (p) => request(p),
  post: (p, b = {}) => request(p, 'POST', b),
  patch: (p, b) => request(p, 'PATCH', b),
  del: (p) => request(p, 'DELETE'),
  events: (p) => new EventSource(`${API_BASE}/api${p}`, { withCredentials: true })
};
export async function encodeAttachments(files) {
  return Promise.all(Array.from(files || []).map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      filename: file.name,
      mimeType: file.type,
      contentBase64: reader.result
    });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  })));
}
export const money = (minor, cur = 'GBP') =>
  (cur === 'USD' ? '$' : '£') + (minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const when = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
