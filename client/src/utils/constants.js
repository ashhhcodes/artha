export const DEFAULT_ANOMALY_SCAN_CONFIG = {
  detector: 'classic_zscore',
  windowDays: 7,
  zThreshold: 3.0,
  madThreshold: 3.5,
  minDollarDeltaUsd: 10,
};

export const ANOMALY_DETECTORS = [
  { value: 'classic_zscore', label: 'Classic Z-Score', defaultThreshold: 3.0 },
  { value: 'modified_zscore_mad', label: 'Modified Z-Score (MAD)', defaultThreshold: 3.5 },
];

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
