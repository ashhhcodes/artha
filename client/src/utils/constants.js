export const DEFAULT_ANOMALY_SCAN_CONFIG = {
  windowDays: 7,
  zThreshold: 3.0,
  minDollarDeltaUsd: 10,
};

export const PROVIDER_COLORS = {
  AWS: '#0F766E',
  Azure: '#334155',
  GCP: '#475569',
};

export const NAV_ITEMS = [
  { path: '/', label: 'Overview', title: 'Cost Overview' },
  { path: '/anomalies', label: 'Anomalies', title: 'Spend Anomalies' },
  { path: '/budgets', label: 'Budgets & Alerts', title: 'Budgets & Alerts' },
  { path: '/ledger', label: 'Cost Ledger', title: 'FOCUS Cost Ledger' },
  { path: '/ingest', label: 'Data & Batches', title: 'Data & Batches' },
];

export const BREAKDOWN_DIMENSIONS = [
  { value: 'service', label: 'Service' },
  { value: 'provider', label: 'Provider' },
  { value: 'region', label: 'Region' },
  { value: 'chargeCategory', label: 'Charge Category' },
];

export const LEDGER_LIMIT_OPTIONS = [20, 50, 100];
