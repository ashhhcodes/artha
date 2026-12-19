import { API_BASE_URL, ApiError, PROBE_BASE_URL, apiRequest, buildQueryString } from './client.js';

export const arthaApi = {
  getReadyStatus: ({ signal } = {}) =>
    apiRequest('/readyz', { baseUrl: PROBE_BASE_URL, signal }),

  getHealthStatus: ({ signal } = {}) =>
    apiRequest('/healthz', { baseUrl: PROBE_BASE_URL, signal }),

  ingestSample: async () => {
    const res = await apiRequest('/ingest/sample', { method: 'POST' });
    return res.data;
  },

  uploadBillingFile: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiRequest('/ingest/upload', { method: 'POST', body: formData });
    return res.data;
  },

  listBatches: async (params, { signal } = {}) => {
    const res = await apiRequest('/batches', { params, signal });
    return res.data;
  },

  getBatchById: async (id, { signal } = {}) => {
    const res = await apiRequest(`/batches/${id}`, { signal });
    return res.data;
  },

  deleteBatch: async (id) => {
    const res = await apiRequest(`/batches/${id}`, { method: 'DELETE' });
    return res.data;
  },

  getCostSummary: async (params, { signal } = {}) => {
    const res = await apiRequest('/costs/summary', { params, signal });
    return res.data;
  },

  getCostTrend: async (params, { signal } = {}) => {
    const res = await apiRequest('/costs/trend', { params, signal });
    return res.data;
  },

  getCostBreakdown: async (params, { signal } = {}) => {
    const res = await apiRequest('/costs/breakdown', { params, signal });
    return res.data;
  },

  getCostRecords: async (params, { signal } = {}) => {
    const res = await apiRequest('/costs/records', { params, signal });
    return res.data;
  },

  getCostForecast: async (params, { signal } = {}) => {
    const res = await apiRequest('/costs/forecast', { params, signal });
    return res.data;
  },

  exportCosts: async (params) => {
    const url = `${API_BASE_URL}/costs/export${buildQueryString(params)}`;
    let res;
    try {
      res = await fetch(url, { method: 'GET' });
    } catch {
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Unable to reach Artha API server for export.',
      });
    }

    if (!res.ok) {
      let payload = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      const errObj = payload?.error;
      throw new ApiError({
        status: res.status,
        code: errObj?.code || `HTTP_${res.status}`,
        message: errObj?.message || `Export failed with HTTP ${res.status}`,
        details: errObj?.details ?? null,
        requestId: errObj?.requestId || res.headers.get('x-request-id') || null,
      });
    }

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const filenameMatch = /filename="?([^";]+)"?/i.exec(disposition);
    const filename =
      filenameMatch?.[1] ||
      `artha-costs.${params?.format === 'json' ? 'json' : 'csv'}`;
    const truncated = res.headers.get('x-export-truncated') === 'true';
    const rowCount = Number(res.headers.get('x-export-row-count') || 0);

    return { blob, filename, truncated, rowCount };
  },

  scanAnomalies: async (body = {}) => {
    const res = await apiRequest('/anomalies/scan', { method: 'POST', body });
    return res.data;
  },

  listAnomalies: async (params, { signal } = {}) => {
    const res = await apiRequest('/anomalies', { params, signal });
    return res.data;
  },

  getAnomalyById: async (id, { signal } = {}) => {
    const res = await apiRequest(`/anomalies/${id}`, { signal });
    return res.data;
  },

  updateAnomalyStatus: async (id, body) => {
    const res = await apiRequest(`/anomalies/${id}/status`, { method: 'PATCH', body });
    return res.data;
  },

  listBudgets: async (params, { signal } = {}) => {
    const res = await apiRequest('/budgets', { params, signal });
    return res.data;
  },

  createBudget: async (body) => {
    const res = await apiRequest('/budgets', { method: 'POST', body });
    return res.data;
  },

  updateBudget: async (id, body) => {
    const res = await apiRequest(`/budgets/${id}`, { method: 'PATCH', body });
    return res.data;
  },

  deleteBudget: async (id) => {
    const res = await apiRequest(`/budgets/${id}`, { method: 'DELETE' });
    return res.data;
  },

  evaluateBudgets: async (body = {}) => {
    const res = await apiRequest('/budgets/evaluate', { method: 'POST', body });
    return res.data;
  },

  listAlerts: async (params, { signal } = {}) => {
    const res = await apiRequest('/alerts', { params, signal });
    return res.data;
  },

  updateAlertStatus: async (id, body) => {
    const res = await apiRequest(`/alerts/${id}/status`, { method: 'PATCH', body });
    return res.data;
  },
};
