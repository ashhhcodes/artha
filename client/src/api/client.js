const rawBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_BASE_URL = rawBase.replace(/\/+$/, '');
export const PROBE_BASE_URL = API_BASE_URL.replace(/\/api\/v1$/, '');

export class ApiError extends Error {
  constructor({ status, code, message, details = null, requestId = null }) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'REQUEST_FAILED';
    this.details = details;
    this.requestId = requestId;
  }
}

export function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    searchParams.set(key, String(value));
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

async function parseResponseBody(res) {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }
  const text = await res.text();
  return text ? { message: text } : null;
}

export async function apiRequest(path, { method = 'GET', params, body, signal, baseUrl = API_BASE_URL } = {}) {
  const url = `${baseUrl}${path}${params ? buildQueryString(params) : ''}`;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const headers = {};
  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
      signal,
    });
  } catch (networkErr) {
    if (networkErr?.name === 'AbortError') {
      throw networkErr;
    }
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach Artha API server. Confirm the backend is running.',
      details: null,
      requestId: null,
    });
  }

  const payload = await parseResponseBody(res);

  if (!res.ok) {
    const errObj = payload?.error;
    throw new ApiError({
      status: res.status,
      code: errObj?.code || `HTTP_${res.status}`,
      message: errObj?.message || payload?.message || `HTTP ${res.status}`,
      details: errObj?.details ?? null,
      requestId: errObj?.requestId || res.headers.get('x-request-id') || null,
    });
  }

  return payload;
}
