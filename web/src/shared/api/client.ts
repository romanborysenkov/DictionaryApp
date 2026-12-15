// Fetch wrapper for the C++ API.
// - Cookies (httpOnly) carry the session; every mutating request sends X-Dict-CSRF.
// - On 401 "unauthenticated" it tries POST /auth/refresh once and repeats the request.
// - Errors follow the server shape {"error": {"code", "message"}}.
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/v1/auth/refresh', { method: 'POST', headers: { 'X-Dict-CSRF': '1' } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

// A Blob is sent as raw bytes (file upload); anything else as JSON.
async function send(path: string, method: string, body?: unknown): Promise<Response> {
  if (import.meta.env.VITE_DEMO === '1') return (await import('../../demo/mockApi')).demoFetch(path, method, body);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-Dict-CSRF'] = '1';
  const raw = body instanceof Blob;
  if (body !== undefined) headers['Content-Type'] = raw ? (body.type || 'application/octet-stream') : 'application/json';
  try {
    return await fetch(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network', 'network');
  }
}

export const upload = <T>(path: string, file: Blob) => api<T>(path, { method: 'POST', body: file });

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? 'GET';
  let res = await send(path, method, options.body);
  if (res.status === 401 && !path.startsWith('/auth/') && (await refreshSession())) {
    res = await send(path, method, options.body);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code ?? `http_${res.status}`, data?.error?.message ?? res.statusText);
  }
  return data as T;
}
