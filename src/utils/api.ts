const RAW_API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export const API_BASE_URL = RAW_API_BASE_URL;

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (!API_BASE_URL) return pathOrUrl;
  if (pathOrUrl.startsWith('/api/') || pathOrUrl.startsWith('/uploads/')) {
    return `${API_BASE_URL}${pathOrUrl}`;
  }
  return pathOrUrl;
}

let fetchPatched = false;

export function installApiBaseFetch(): void {
  if (fetchPatched || !API_BASE_URL || typeof window === 'undefined') return;
  fetchPatched = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && (input.startsWith('/api/') || input.startsWith('/uploads/'))) {
      return nativeFetch(`${API_BASE_URL}${input}`, init);
    }
    if (input instanceof Request) {
      const reqUrl = new URL(input.url, window.location.origin);
      if (
        reqUrl.origin === window.location.origin &&
        (reqUrl.pathname.startsWith('/api/') || reqUrl.pathname.startsWith('/uploads/'))
      ) {
        return nativeFetch(new Request(`${API_BASE_URL}${reqUrl.pathname}${reqUrl.search}`, input), init);
      }
    }
    return nativeFetch(input, init);
  };
}

export async function fetchWithRetry(
  input: string,
  init: RequestInit = {},
  options: { retries?: number; timeoutMs?: number; retryDelaysMs?: number[] } = {}
): Promise<Response> {
  const maxRetries = options.retries ?? 3;
  const timeoutMs = options.timeoutMs ?? 15000;
  const delays = options.retryDelaysMs ?? [700, 1600, 3200];

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), timeoutMs)
        : setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetch(input, {
        ...init,
        signal: init.signal || controller.signal,
      });
      if (typeof window !== 'undefined') window.clearTimeout(timer);
      else clearTimeout(timer);

      if (resp.status >= 502 && resp.status <= 504 && attempt < maxRetries) {
        const waitMs = delays[Math.min(attempt, delays.length - 1)] ?? 1500;
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      return resp;
    } catch (err) {
      if (typeof window !== 'undefined') window.clearTimeout(timer);
      else clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries && !init.signal?.aborted) {
        const waitMs = delays[Math.min(attempt, delays.length - 1)] ?? 1500;
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to fetch');
}

export async function parseJsonSafe<T = Record<string, unknown>>(
  resp: Response
): Promise<{ ok: boolean; status: number; data: T | null; rawText: string; htmlFallback?: boolean; errorMessage?: string }> {
  const rawText = await resp.text();
  if (!rawText) {
    return { ok: resp.ok, status: resp.status, data: null, rawText: '' };
  }
  const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
  const trimmed = rawText.trimStart().toLowerCase();
  if (contentType.includes('text/html') || trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
    return {
      ok: false,
      status: resp.status,
      data: null,
      rawText,
      htmlFallback: true,
      errorMessage:
        'Backend API unreachable: server returned frontend HTML instead of JSON. Ensure Render runs the Node Web Service (npm start), not a Static Site.',
    };
  }
  try {
    return {
      ok: resp.ok,
      status: resp.status,
      data: JSON.parse(rawText) as T,
      rawText,
    };
  } catch {
    return { ok: resp.ok, status: resp.status, data: null, rawText };
  }
}
