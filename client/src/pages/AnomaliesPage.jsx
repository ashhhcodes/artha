import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useOutletContext } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronRight, Play, RotateCcw } from 'lucide-react';
import { arthaApi } from '../api/arthaApi.js';
import { useApiQuery } from '../hooks/useApiQuery.js';
import { ANOMALY_DETECTORS, DEFAULT_ANOMALY_SCAN_CONFIG } from '../utils/constants.js';
import {
  formatInteger,
  formatMicrosSignedDelta,
  formatMicrosUsd,
  formatPct,
  formatUsdAxisTick,
  formatUtcTimestamp,
} from '../utils/formatters.js';
import { ErrorBanner, EmptyState, LoadingSkeleton } from '../components/common/DataState.jsx';
import { MetricCell } from '../components/common/MetricCell.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { Drawer } from '../components/common/Drawer.jsx';
import { Pagination } from '../components/common/Pagination.jsx';

export function AnomaliesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { refreshGlobalMeta } = useOutletContext();

  const [detector, setDetector] = useState(DEFAULT_ANOMALY_SCAN_CONFIG.detector);
  const [scanForm, setScanForm] = useState({
    windowDays: String(DEFAULT_ANOMALY_SCAN_CONFIG.windowDays),
    zThreshold: String(DEFAULT_ANOMALY_SCAN_CONFIG.zThreshold),
    minDollarDeltaUsd: String(DEFAULT_ANOMALY_SCAN_CONFIG.minDollarDeltaUsd),
  });
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [lastScanResult, setLastScanResult] = useState(null);
  const [suppressedOpen, setSuppressedOpen] = useState(false);

  const isMad = detector === 'modified_zscore_mad';

  const handleDetectorChange = (nextDetector) => {
    if (nextDetector === detector) return;
    setDetector(nextDetector);
    setSelectedAnomaly(null);
    setLastScanResult(null);
    setSuppressedOpen(false);
    setScanError(null);
    setScanForm((s) => ({
      ...s,
      zThreshold: String(
        nextDetector === 'modified_zscore_mad'
          ? DEFAULT_ANOMALY_SCAN_CONFIG.madThreshold
          : DEFAULT_ANOMALY_SCAN_CONFIG.zThreshold
      ),
    }));
    setFilters((f) => ({ ...f, page: 1 }));
    if (searchParams.has('selected')) {
      setSearchParams({}, { replace: true });
    }
  };

  const [filters, setFilters] = useState({
    status: '',
    severity: '',
    provider: '',
    service: '',
    sortBy: 'utcDate',
    sortOrder: 'desc',
    page: 1,
    limit: 25,
  });

  const [selectedAnomaly, setSelectedAnomaly] = useState(null);
  const [triageForm, setTriageForm] = useState({ status: 'open', note: '' });
  const [savingTriage, setSavingTriage] = useState(false);
  const [triageError, setTriageError] = useState(null);

  const queryParams = useMemo(() => {
    const out = {
      detector,
      page: filters.page,
      limit: filters.limit,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
    };
    if (filters.status) out.status = filters.status;
    if (filters.severity) out.severity = filters.severity;
    if (filters.provider) out.provider = filters.provider;
    if (filters.service) out.service = filters.service;
    return out;
  }, [detector, filters]);

  const anomaliesQuery = useApiQuery(
    ({ signal }) => arthaApi.listAnomalies(queryParams, { signal }),
    [JSON.stringify(queryParams)]
  );

  const summaryQuery = useApiQuery(
    ({ signal }) => arthaApi.getCostSummary({}, { signal }),
    []
  );

  const selectedIdFromUrl = searchParams.get('selected');

  useEffect(() => {
    if (!selectedIdFromUrl) return undefined;
    let active = true;
    arthaApi
      .getAnomalyById(selectedIdFromUrl)
      .then((doc) => {
        if (!active) return;
        setSelectedAnomaly(doc);
        setTriageForm({ status: doc.status, note: doc.note || '' });
        setTriageError(null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedIdFromUrl]);

  const openDrawer = (item) => {
    setSelectedAnomaly(item);
    setTriageForm({ status: item.status, note: item.note || '' });
    setTriageError(null);
    setSearchParams({ selected: item.id }, { replace: true });
  };

  const closeDrawer = () => {
    setSelectedAnomaly(null);
    setTriageError(null);
    if (searchParams.has('selected')) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleRunScan = async (e) => {
    e.preventDefault();
    setScanning(true);
    setScanError(null);
    try {
      const payload = {
        detector,
        windowDays: Number(scanForm.windowDays),
        zThreshold: Number(scanForm.zThreshold),
        minDollarDeltaUsd: Number(scanForm.minDollarDeltaUsd),
      };
      const result = await arthaApi.scanAnomalies(payload);
      setLastScanResult(result);
      if ((result.suppressedByDollarFloorSamples || []).length > 0) {
        setSuppressedOpen(true);
      }
      await anomaliesQuery.refetch();
      refreshGlobalMeta();
    } catch (err) {
      setScanError(err);
    } finally {
      setScanning(false);
    }
  };

  const handleSaveTriage = async (e) => {
    e.preventDefault();
    if (!selectedAnomaly) return;
    setSavingTriage(true);
    setTriageError(null);
    try {
      const updated = await arthaApi.updateAnomalyStatus(selectedAnomaly.id, {
        status: triageForm.status,
        note: triageForm.note,
      });
      setSelectedAnomaly(updated);
      setTriageForm({ status: updated.status, note: updated.note || '' });
      await anomaliesQuery.refetch();
    } catch (err) {
      setTriageError(err);
    } finally {
      setSavingTriage(false);
    }
  };

  const items = anomaliesQuery.data?.items || [];
  const pagination = anomaliesQuery.data?.pagination;
  const knownProviders = summaryQuery.data?.providers || [];
  const knownServices = summaryQuery.data?.services || [];

  const selectedIsMad = selectedAnomaly?.detector === 'modified_zscore_mad';
  const comparisonData = selectedAnomaly
    ? [
        {
          label: selectedIsMad ? 'Baseline Median' : 'Baseline Mean',
          usd: selectedIsMad
            ? selectedAnomaly.baselineMedianUsd
            : selectedAnomaly.baselineMeanUsd,
          fill: '#64748B',
        },
        {
          label: 'Observed Spend',
          usd: selectedAnomaly.observedCostUsd,
          fill: '#B91C1C',
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Detector Switcher + Scan Controls Bar */}
      <section className="bg-white border border-[#E2E8F0] rounded-md px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
          <div className="inline-flex border border-[#E2E8F0] rounded overflow-hidden">
            {ANOMALY_DETECTORS.map((d, idx) => (
              <button
                key={d.value}
                type="button"
                onClick={() => handleDetectorChange(d.value)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                  idx > 0 ? 'border-l border-[#E2E8F0]' : ''
                } ${
                  detector === d.value
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white text-[#475569] hover:bg-[#F1F5F9]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <span className="mono-tabular text-[11px] text-[#64748B]">
            {isMad
              ? 'Formula: M = 0.6745 * (x - median) / MAD'
              : 'Formula: Z = (x - mean) / stdDev(n-1)'}
          </span>
        </div>

        <form onSubmit={handleRunScan} className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Window Days (3–30)
            </label>
            <input
              type="number"
              min={3}
              max={30}
              step={1}
              value={scanForm.windowDays}
              onChange={(e) => setScanForm((s) => ({ ...s, windowDays: e.target.value }))}
              className="h-8 w-28 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              {isMad ? 'Mod Z Threshold (1.5–10.0)' : 'Z-Threshold (1.5–10.0)'}
            </label>
            <input
              type="number"
              min={1.5}
              max={10.0}
              step={0.1}
              value={scanForm.zThreshold}
              onChange={(e) => setScanForm((s) => ({ ...s, zThreshold: e.target.value }))}
              className="h-8 w-36 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Min Dollar Delta ($)
            </label>
            <input
              type="number"
              min={0}
              max={10000}
              step={1}
              value={scanForm.minDollarDeltaUsd}
              onChange={(e) =>
                setScanForm((s) => ({ ...s, minDollarDeltaUsd: e.target.value }))
              }
              className="h-8 w-32 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
            />
          </div>
          <button
            type="submit"
            disabled={scanning}
            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            {scanning ? 'Scanning...' : `Run ${isMad ? 'MAD' : 'Classic'} Scan`}
          </button>
          <button
            type="button"
            onClick={() =>
              setScanForm({
                windowDays: String(DEFAULT_ANOMALY_SCAN_CONFIG.windowDays),
                zThreshold: String(
                  isMad
                    ? DEFAULT_ANOMALY_SCAN_CONFIG.madThreshold
                    : DEFAULT_ANOMALY_SCAN_CONFIG.zThreshold
                ),
                minDollarDeltaUsd: String(DEFAULT_ANOMALY_SCAN_CONFIG.minDollarDeltaUsd),
              })
            }
            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded hover:bg-[#F1F5F9]"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            Defaults
          </button>
        </form>

        <p className="text-[11px] text-[#64748B]">
          {isMad
            ? 'Iglewicz & Hoaglin (1993) Modified Z-Score using trailing median and MAD (> 3.5 default) with minimum dollar-delta floor. Resistant to multi-day spike masking.'
            : 'Rolling sample Z-score (n-1) with trailing window (>= 3.0 default) and minimum dollar-delta floor. Sustained multi-day spikes can inflate trailing stdDev (masking effect).'}
        </p>

        {scanError && <ErrorBanner error={scanError} />}

        {lastScanResult && (
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2 text-xs flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="font-semibold text-[#0F172A]">Latest Scan Summary:</span>
            <span className="text-[#475569]">
              Created:{' '}
              <MetricCell className="font-semibold text-[#0F172A]">
                {lastScanResult.summary.createdCount}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              Updated:{' '}
              <MetricCell className="font-semibold text-[#0F172A]">
                {lastScanResult.summary.updatedCount}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              Evaluated:{' '}
              <MetricCell className="font-semibold text-[#0F172A]">
                {lastScanResult.summary.evaluatedPoints}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              Cold-Start Skipped:{' '}
              <MetricCell className="font-semibold text-[#0F172A]">
                {lastScanResult.summary.skippedColdStart}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              Suppressed by Floor:{' '}
              <MetricCell className="font-semibold text-[#92400E]">
                {lastScanResult.summary.suppressedByDollarFloorCount}
              </MetricCell>
            </span>
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <section className="bg-white border border-[#E2E8F0] rounded-md px-4 py-2.5 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Status</label>
          <select
            value={filters.status}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded min-w-[125px]"
          >
            <option value="">All Statuses</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="dismissed">Dismissed</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Severity</label>
          <select
            value={filters.severity}
            onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value, page: 1 }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded min-w-[120px]"
          >
            <option value="">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Provider</label>
          <select
            value={filters.provider}
            onChange={(e) => setFilters((f) => ({ ...f, provider: e.target.value, page: 1 }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded min-w-[115px]"
          >
            <option value="">All Providers</option>
            {knownProviders.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Service</label>
          <select
            value={filters.service}
            onChange={(e) => setFilters((f) => ({ ...f, service: e.target.value, page: 1 }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded min-w-[170px]"
          >
            <option value="">All Services</option>
            {knownServices.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {(filters.status || filters.severity || filters.provider || filters.service) && (
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({
                ...f,
                status: '',
                severity: '',
                provider: '',
                service: '',
                page: 1,
              }))
            }
            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded hover:bg-[#F1F5F9]"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            Reset
          </button>
        )}
      </section>

      {/* Anomalies Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
        {anomaliesQuery.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={5} />
          </div>
        ) : anomaliesQuery.error ? (
          <div className="p-4">
            <ErrorBanner error={anomaliesQuery.error} onRetry={anomaliesQuery.refetch} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No anomalies found"
            description="Adjust filters above or click Run Scan to evaluate loaded FOCUS billing records."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Date</th>
                    <th className="text-left font-medium px-3 py-2.5">Service</th>
                    <th className="text-left font-medium px-3 py-2.5">Provider</th>
                    <th className="text-right font-medium px-3 py-2.5">Observed</th>
                    <th className="text-right font-medium px-3 py-2.5">
                      {isMad ? 'Baseline Median' : 'Baseline Mean'}
                    </th>
                    <th className="text-right font-medium px-3 py-2.5">
                      {isMad ? 'MAD' : 'Std Dev'}
                    </th>
                    <th className="text-right font-medium px-3 py-2.5">
                      {isMad ? 'Mod Z' : 'Z-Score'}
                    </th>
                    <th className="text-right font-medium px-3 py-2.5">Delta</th>
                    <th className="text-left font-medium px-3 py-2.5">Severity</th>
                    <th className="text-left font-medium px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {items.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => openDrawer(item)}
                      className={`hover:bg-[#F8FAFC] cursor-pointer h-10 ${
                        selectedAnomaly?.id === item.id ? 'bg-[#F0FDFA]' : ''
                      }`}
                    >
                      <td className="px-4 py-2">
                        <MetricCell className="text-[#475569]">{item.utcDate}</MetricCell>
                      </td>
                      <td className="px-3 py-2 font-medium text-[#0F172A]">{item.serviceName}</td>
                      <td className="px-3 py-2 text-[#475569]">{item.providerName}</td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="font-medium text-[#0F172A]">
                          {formatMicrosUsd(item.observedCostMicros)}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#475569]">
                          {formatMicrosUsd(
                            isMad ? item.baselineMedianMicros : item.baselineMeanMicros
                          )}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#475569]">
                          {formatMicrosUsd(
                            isMad ? item.baselineMadMicros : item.baselineStdDevMicros
                          )}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="font-semibold text-[#B91C1C]">
                          {item.zScore !== null ? item.zScore.toFixed(4) : 'Flat'}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#0F172A]">
                          {formatMicrosSignedDelta(item.deltaMicros)}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge tone={item.severity} label={item.severity} />
                      </td>
                      <td className="px-4 py-2">
                        <StatusBadge tone={item.status} label={item.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pagination && (
              <Pagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                total={pagination.total}
                limit={pagination.limit}
                onPageChange={(nextPage) => setFilters((f) => ({ ...f, page: nextPage }))}
              />
            )}
          </>
        )}
      </section>

      {/* Collapsible Suppressed By Dollar Floor Panel */}
      <section className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
        <button
          type="button"
          onClick={() => setSuppressedOpen((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[#F8FAFC]"
        >
          <div className="flex items-center gap-2">
            {suppressedOpen ? (
              <ChevronDown className="w-4 h-4 text-[#64748B]" strokeWidth={1.5} />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#64748B]" strokeWidth={1.5} />
            )}
            <span className="text-xs font-semibold text-[#0F172A]">
              Suppressed by Dollar Floor
            </span>
            {lastScanResult && (
              <StatusBadge
                tone="warning"
                label={`${lastScanResult.summary.suppressedByDollarFloorCount} suppressed in latest scan`}
              />
            )}
          </div>
          <span className="text-[11px] text-[#64748B]">
            High Z-score spikes below the minimum dollar-delta guardrail
          </span>
        </button>

        {suppressedOpen && (
          <div className="border-t border-[#E2E8F0]">
            {!lastScanResult ? (
              <div className="px-4 py-4 text-xs text-[#64748B]">
                No scan has been executed in this browser session yet. Click{' '}
                <strong className="text-[#0F172A]">Run Scan</strong> above to inspect points
                suppressed by the minimum dollar-delta floor.
              </div>
            ) : (lastScanResult.suppressedByDollarFloorSamples || []).length === 0 ? (
              <div className="px-4 py-4 text-xs text-[#64748B]">
                Zero points were suppressed by the dollar floor during the latest scan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                    <tr>
                      <th className="text-left font-medium px-4 py-2">Date</th>
                      <th className="text-left font-medium px-3 py-2">Service</th>
                      <th className="text-right font-medium px-3 py-2">Observed</th>
                      <th className="text-right font-medium px-3 py-2">
                        {isMad ? 'Baseline Median' : 'Baseline Mean'}
                      </th>
                      <th className="text-right font-medium px-3 py-2">
                        {isMad ? 'Mod Z' : 'Z-Score'}
                      </th>
                      <th className="text-right font-medium px-4 py-2">Dollar Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {lastScanResult.suppressedByDollarFloorSamples.map((s) => (
                      <tr key={s.anomalyKey} className="h-9">
                        <td className="px-4 py-1.5">
                          <MetricCell className="text-[#475569]">{s.utcDate}</MetricCell>
                        </td>
                        <td className="px-3 py-1.5">
                          <div className="font-medium text-[#0F172A]">{s.serviceName}</div>
                          <div className="text-[10px] text-[#64748B]">{s.providerName}</div>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <MetricCell>{formatMicrosUsd(s.observedCostMicros, 4)}</MetricCell>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <MetricCell className="text-[#475569]">
                            {formatMicrosUsd(
                              isMad ? s.baselineMedianMicros : s.baselineMeanMicros,
                              4
                            )}
                          </MetricCell>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <MetricCell className="text-[#92400E] font-medium">
                            {s.zScore.toFixed(2)}
                          </MetricCell>
                        </td>
                        <td className="px-4 py-1.5 text-right">
                          <MetricCell className="text-[#047857]">
                            {formatMicrosSignedDelta(s.deltaMicros, 4)}
                          </MetricCell>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Right-Hand Inspection Drawer */}
      <Drawer
        open={Boolean(selectedAnomaly)}
        onClose={closeDrawer}
        title={selectedAnomaly ? `${selectedAnomaly.serviceName} (${selectedAnomaly.providerName})` : ''}
        subtitle={selectedAnomaly ? selectedAnomaly.anomalyKey : ''}
      >
        {selectedAnomaly && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={selectedAnomaly.severity} label={`Severity: ${selectedAnomaly.severity}`} />
              <StatusBadge tone={selectedAnomaly.status} label={`Status: ${selectedAnomaly.status}`} />
              {selectedAnomaly.isSynthetic && (
                <StatusBadge tone="synthetic" label="SYNTHETIC" />
              )}
            </div>

            {/* Plain-English Reason Verbatim */}
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 text-xs text-[#0F172A] leading-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                Explainability Summary
              </div>
              {selectedAnomaly.reason}
            </div>

            {/* Baseline vs Observed Bar Chart */}
            <div className="border border-[#E2E8F0] rounded p-3 bg-white">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0F172A]">
                  {selectedIsMad ? 'Baseline Median' : 'Baseline Mean'} vs. Observed Spend
                </span>
                <MetricCell className="text-xs font-semibold text-[#B91C1C]">
                  {formatMicrosSignedDelta(selectedAnomaly.deltaMicros)}
                </MetricCell>
              </div>
              <div className="h-36 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={formatUsdAxisTick}
                      tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      formatter={(value) => [
                        `$${Number(value).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 6,
                        })}`,
                        'USD',
                      ]}
                    />
                    <Bar dataKey="usd" radius={[3, 3, 0, 0]} barSize={44} isAnimationActive={false}>
                      {comparisonData.map((entry) => (
                        <Cell key={entry.label} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Exact Math Grid */}
            <div>
              <h3 className="text-xs font-semibold text-[#0F172A] mb-2">Statistical Breakdown</h3>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">Observed Spend</dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>{formatMicrosUsd(selectedAnomaly.observedCostMicros, 6)}</MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">
                    {selectedIsMad ? 'Baseline Median' : 'Baseline Mean'}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>
                      {formatMicrosUsd(
                        selectedIsMad
                          ? selectedAnomaly.baselineMedianMicros
                          : selectedAnomaly.baselineMeanMicros,
                        6
                      )}
                    </MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">
                    {selectedIsMad ? 'MAD (Median Abs Dev)' : 'Sample Std Dev (n-1)'}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>
                      {formatMicrosUsd(
                        selectedIsMad
                          ? selectedAnomaly.baselineMadMicros
                          : selectedAnomaly.baselineStdDevMicros,
                        6
                      )}
                    </MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">Baseline Days</dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>{formatInteger(selectedAnomaly.baselineSampleCount)} days</MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">
                    {selectedIsMad ? 'Modified Z-Score' : 'Z-Score'}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#B91C1C]">
                    <MetricCell>
                      {selectedAnomaly.zScore !== null ? selectedAnomaly.zScore.toFixed(4) : 'Flat baseline step'}
                    </MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">Dollar Delta</dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>{formatMicrosSignedDelta(selectedAnomaly.deltaMicros, 6)}</MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">Delta %</dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>{formatPct(selectedAnomaly.deltaPct)}</MetricCell>
                  </dd>
                </div>
                <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                  <dt className="text-[11px] text-[#64748B]">Ratio vs. Baseline</dt>
                  <dd className="mt-0.5 font-semibold text-[#0F172A]">
                    <MetricCell>
                      {selectedAnomaly.ratioVsBaseline !== null
                        ? `${selectedAnomaly.ratioVsBaseline.toFixed(4)}x`
                        : '—'}
                    </MetricCell>
                  </dd>
                </div>
              </dl>
            </div>

            {/* Config Snapshot */}
            <div className="border border-[#E2E8F0] rounded p-3 text-xs space-y-1 bg-white">
              <div className="font-semibold text-[#0F172A]">Scan Configuration Snapshot</div>
              <div className="mono-tabular text-[11px] text-[#475569] flex flex-wrap gap-x-4 gap-y-1">
                <span>windowDays={selectedAnomaly.windowDays}</span>
                <span>zThreshold={selectedAnomaly.zThreshold}</span>
                <span>minDollarDelta=${selectedAnomaly.minDollarDeltaUsd}</span>
                <span>method={selectedAnomaly.stdDevMethod}</span>
              </div>
              <div className="mono-tabular text-[11px] text-[#64748B]">
                Last evaluated: {formatUtcTimestamp(selectedAnomaly.lastEvaluatedAt)}
              </div>
            </div>

            {/* Triage Form */}
            <form onSubmit={handleSaveTriage} className="border-t border-[#E2E8F0] pt-4 space-y-3">
              <h3 className="text-xs font-semibold text-[#0F172A]">Human Triage</h3>
              {triageError && <ErrorBanner error={triageError} />}

              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Triage Status
                </label>
                <select
                  value={triageForm.status}
                  onChange={(e) => setTriageForm((f) => ({ ...f, status: e.target.value }))}
                  className="h-8 w-full px-2 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="open">open</option>
                  <option value="acknowledged">acknowledged</option>
                  <option value="dismissed">dismissed</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Investigation Note (max 500 chars)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={triageForm.note}
                  onChange={(e) => setTriageForm((f) => ({ ...f, note: e.target.value }))}
                  placeholder="Document root cause, owner verification, or expected batch workload..."
                  className="w-full p-2 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <button
                type="submit"
                disabled={savingTriage}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded disabled:opacity-50"
              >
                {savingTriage ? 'Saving...' : 'Save Triage'}
              </button>
            </form>
          </div>
        )}
      </Drawer>
    </div>
  );
}
