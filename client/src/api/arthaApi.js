import { PROBE_BASE_URL, apiRequest } from './client.js';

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
