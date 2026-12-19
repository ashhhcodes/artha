import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Database, RotateCcw, Upload } from 'lucide-react';
import { arthaApi } from '../api/arthaApi.js';
import { useApiQuery } from '../hooks/useApiQuery.js';
import { BREAKDOWN_DIMENSIONS, PROVIDER_COLORS } from '../utils/constants.js';
import {
  formatInteger,
  formatMicrosUsd,
  formatPct,
  formatUsdAxisTick,
  formatUtcDate,
} from '../utils/formatters.js';
import { ErrorBanner, EmptyState, LoadingSkeleton } from '../components/common/DataState.jsx';
import { MetricCell } from '../components/common/MetricCell.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';

function SpendTooltip({ active, payload, label, anomaliesByDate, trendMode }) {
  if (!active || !payload || payload.length === 0) return null;

  const dayAnomalies = anomaliesByDate.get(label) || [];
  const dataItems = payload.filter((entry) => entry.dataKey !== 'anomalyMarkerUsd');

  return (
    <div className="bg-white border border-[#E2E8F0] rounded p-2.5 text-xs drawer-shadow min-w-[210px]">
      <div className="mono-tabular font-semibold text-[#0F172A] pb-1.5 mb-1.5 border-b border-[#E2E8F0]">
        {label} UTC
      </div>
      <div className="space-y-1">
        {dataItems.map((entry) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[#475569]">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: entry.color || '#0F766E' }}
              />
              {trendMode === 'total' ? 'Effective Spend' : entry.name}
            </span>
            <span className="mono-tabular font-medium text-[#0F172A]">
              ${Number(entry.value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        ))}
      </div>
      {dayAnomalies.length > 0 && (
        <div className="mt-2 pt-2 border-t border-[#FECACA] space-y-1">
          {dayAnomalies.map((anom) => (
            <div key={anom.id} className="text-[11px]">
              <div className="font-semibold text-[#B91C1C]">
                Flagged: {anom.serviceName}
              </div>
              <div className="mono-tabular text-[#475569]">
                {formatMicrosUsd(anom.observedCostMicros)} |{' '}
                {anom.zScore !== null ? `Z=${anom.zScore}` : 'Flat step'} |{' '}
                {anom.severity}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function OverviewPage() {
  const navigate = useNavigate();
  const {
    globalSummary,
    globalSummaryLoading,
    globalSummaryError,
    refreshGlobalMeta,
    setFilterDateLabel,
  } = useOutletContext();

  const [filters, setFilters] = useState({
    from: '',
    to: '',
    provider: '',
    chargeCategory: '',
  });
  const [trendMode, setTrendMode] = useState('total');
  const [dimension, setDimension] = useState('service');
  const [knownProviders, setKnownProviders] = useState([]);
  const [loadingSample, setLoadingSample] = useState(false);
  const [sampleError, setSampleError] = useState(null);

  const activeCostFilters = useMemo(() => {
    const out = {};
    if (filters.from) out.from = filters.from;
    if (filters.to) out.to = filters.to;
    if (filters.provider) out.provider = filters.provider;
    if (filters.chargeCategory) out.chargeCategory = filters.chargeCategory;
    return out;
  }, [filters]);

  const hasActiveFilters = Boolean(
    filters.from || filters.to || filters.provider || filters.chargeCategory
  );

  useEffect(() => {
    if (filters.from || filters.to) {
      setFilterDateLabel(`${filters.from || '...'} to ${filters.to || '...'} UTC`);
    } else {
      setFilterDateLabel(null);
    }
  }, [filters.from, filters.to, setFilterDateLabel]);

  const summaryQuery = useApiQuery(
    ({ signal }) => arthaApi.getCostSummary(activeCostFilters, { signal }),
    [JSON.stringify(activeCostFilters)],
    { enabled: hasActiveFilters }
  );

  const summary = hasActiveFilters ? summaryQuery.data : globalSummary;
  const summaryLoading = hasActiveFilters ? summaryQuery.loading : globalSummaryLoading;
  const summaryError = hasActiveFilters ? summaryQuery.error : globalSummaryError;

  const trendQuery = useApiQuery(
    ({ signal }) =>
      arthaApi.getCostTrend(
        {
          ...activeCostFilters,
          groupBy: trendMode === 'provider' ? 'provider' : 'none',
        },
        { signal }
      ),
    [JSON.stringify(activeCostFilters), trendMode]
  );

  const breakdownQuery = useApiQuery(
    ({ signal }) =>
      arthaApi.getCostBreakdown(
        {
          ...activeCostFilters,
          dimension,
        },
        { signal }
      ),
    [JSON.stringify(activeCostFilters), dimension]
  );

  const openAnomaliesQuery = useApiQuery(
    ({ signal }) => arthaApi.listAnomalies({ status: 'open', limit: 1 }, { signal }),
    []
  );

  const openAlertsQuery = useApiQuery(
    ({ signal }) => arthaApi.listAlerts({ status: 'open', limit: 1 }, { signal }),
    []
  );

  const recentAnomaliesQuery = useApiQuery(
    ({ signal }) =>
      arthaApi.listAnomalies(
        {
          from: filters.from || undefined,
          to: filters.to || undefined,
          provider: filters.provider || undefined,
          limit: 100,
          sortBy: 'utcDate',
          sortOrder: 'desc',
        },
        { signal }
      ),
    [filters.from, filters.to, filters.provider]
  );

  const forecastQuery = useApiQuery(
    ({ signal }) =>
      arthaApi.getCostForecast(
        {
          provider: filters.provider || undefined,
        },
        { signal }
      ),
    [filters.provider]
  );

  useEffect(() => {
    if (!filters.provider && summary?.providers?.length) {
      setKnownProviders(summary.providers);
    }
  }, [filters.provider, summary]);

  const refetchAll = () => {
    if (hasActiveFilters) {
      summaryQuery.refetch();
    }
    trendQuery.refetch();
    breakdownQuery.refetch();
    openAnomaliesQuery.refetch();
    openAlertsQuery.refetch();
    recentAnomaliesQuery.refetch();
    forecastQuery.refetch();
    refreshGlobalMeta();
  };

  const handleLoadSample = async () => {
    setLoadingSample(true);
    setSampleError(null);
    try {
      await arthaApi.ingestSample();
      await arthaApi.scanAnomalies({});
      refetchAll();
    } catch (err) {
      setSampleError(err);
    } finally {
      setLoadingSample(false);
    }
  };

  const anomaliesList = recentAnomaliesQuery.data?.items || [];

  const anomaliesByDate = useMemo(() => {
    const map = new Map();
    for (const item of anomaliesList) {
      if (!map.has(item.utcDate)) map.set(item.utcDate, []);
      map.get(item.utcDate).push(item);
    }
    return map;
  }, [anomaliesList]);

  const providerKeys = useMemo(() => {
    if (trendMode !== 'provider') return [];
    const set = new Set();
    for (const pt of trendQuery.data?.series || []) {
      if (pt.group) set.add(pt.group);
    }
    return Array.from(set).sort();
  }, [trendMode, trendQuery.data]);

  const chartData = useMemo(() => {
    const series = trendQuery.data?.series || [];
    if (series.length === 0) return [];

    if (trendMode === 'total') {
      return series.map((pt) => {
        const hasAnom = anomaliesByDate.has(pt.date);
        return {
          date: pt.date,
          effectiveCostUsd: pt.effectiveCostUsd,
          anomalyMarkerUsd: hasAnom ? pt.effectiveCostUsd : null,
          anomalies: anomaliesByDate.get(pt.date) || [],
        };
      });
    }

    const byDate = new Map();
    for (const pt of series) {
      if (!byDate.has(pt.date)) {
        byDate.set(pt.date, { date: pt.date });
      }
      const row = byDate.get(pt.date);
      if (pt.group) {
        row[pt.group] = pt.effectiveCostUsd;
      }
    }

    return Array.from(byDate.values()).map((row) => {
      const dayAnoms = anomaliesByDate.get(row.date) || [];
      let markerUsd = null;
      if (dayAnoms.length > 0) {
        const primary = dayAnoms[0];
        markerUsd =
          row[primary.providerName] ??
          Math.max(...providerKeys.map((k) => row[k] || 0), 0);
      }
      return {
        ...row,
        anomalyMarkerUsd: markerUsd,
        anomalies: dayAnoms,
      };
    });
  }, [trendQuery.data, trendMode, anomaliesByDate, providerKeys]);

  const isEmptyWorkspace =
    !summaryLoading && summary && summary.recordCount === 0 && !hasActiveFilters;

  if (summaryLoading && !summary) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <LoadingSkeleton key={i} rows={2} />
          ))}
        </div>
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (summaryError) {
    return <ErrorBanner error={summaryError} onRetry={refetchAll} />;
  }

  if (isEmptyWorkspace) {
    return (
      <div className="space-y-4">
        {sampleError && <ErrorBanner error={sampleError} />}
        <div className="bg-white border border-[#E2E8F0] rounded-md p-6 max-w-2xl">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Empty Ledger
          </div>
          <h2 className="mt-1 text-base font-semibold text-[#0F172A]">
            No FOCUS billing records ingested yet
          </h2>
          <p className="mt-1.5 text-xs text-[#475569] leading-5">
            Load the bundled 45-day synthetic multi-cloud fixture (AWS + Azure FOCUS 1.2 with
            planted spikes and 4 quarantine test rows) or upload your own normalized CSV/JSON
            billing export.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loadingSample}
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded disabled:opacity-50"
            >
              <Database className="w-3.5 h-3.5" strokeWidth={1.5} />
              {loadingSample ? 'Loading Sample CSV...' : 'Load 45-Day Sample CSV'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/ingest')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded"
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              Upload Billing File
            </button>
          </div>
        </div>
      </div>
    );
  }

  const openAnomaliesCount = openAnomaliesQuery.data?.pagination?.total ?? 0;
  const openAlertsCount = openAlertsQuery.data?.pagination?.total ?? 0;
  const dateRangeSubtitle =
    summary?.dateRangeStart && summary?.dateRangeEnd
      ? `${formatUtcDate(summary.dateRangeStart)} to ${formatUtcDate(summary.dateRangeEnd)}`
      : 'No records in filter';

  return (
    <div className="space-y-4">
      {/* Compact Filter Strip */}
      <section className="bg-white border border-[#E2E8F0] rounded-md px-4 py-2.5 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">From (UTC)</label>
          <input
            type="date"
            value={filters.from}
            onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0F766E]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">To (UTC)</label>
          <input
            type="date"
            value={filters.to}
            onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0F766E]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Provider</label>
          <select
            value={filters.provider}
            onChange={(e) => setFilters((f) => ({ ...f, provider: e.target.value }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded text-[#0F172A] focus:outline-none focus:border-[#0F766E] min-w-[120px]"
          >
            <option value="">All Providers</option>
            {knownProviders.map((prov) => (
              <option key={prov} value={prov}>
                {prov}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Charge Category</label>
          <select
            value={filters.chargeCategory}
            onChange={(e) => setFilters((f) => ({ ...f, chargeCategory: e.target.value }))}
            className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded text-[#0F172A] focus:outline-none focus:border-[#0F766E] min-w-[130px]"
          >
            <option value="">All Categories</option>
            <option value="Usage">Usage</option>
            <option value="Purchase">Purchase</option>
            <option value="Tax">Tax</option>
            <option value="Credit">Credit</option>
            <option value="Adjustment">Adjustment</option>
          </select>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => setFilters({ from: '', to: '', provider: '', chargeCategory: '' })}
            className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            Reset
          </button>
        )}
      </section>

      {/* 4 Flat Hairline KPI Tiles */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-md px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Effective Cost
          </div>
          <div className="mt-1 text-xl font-semibold text-[#0F172A]">
            <MetricCell>{formatMicrosUsd(summary?.effectiveCostMicros)}</MetricCell>
          </div>
          <div className="mt-1 text-[11px] text-[#64748B] mono-tabular">
            {dateRangeSubtitle} · {formatInteger(summary?.recordCount)} rows
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-md px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Savings vs. List Cost
          </div>
          <div className="mt-1 text-xl font-semibold text-[#047857]">
            <MetricCell>{formatMicrosUsd(summary?.savingsVsListMicros)}</MetricCell>
          </div>
          <div className="mt-1 text-[11px] text-[#64748B] mono-tabular">
            {formatPct(summary?.savingsVsListPct)} vs {formatMicrosUsd(summary?.listCostMicros)} list
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/anomalies')}
          className="text-left bg-white border border-[#E2E8F0] rounded-md px-4 py-3 hover:bg-[#F8FAFC] transition-colors"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Open Anomalies
          </div>
          <div
            className={`mt-1 text-xl font-semibold ${
              openAnomaliesCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F172A]'
            }`}
          >
            <MetricCell>{openAnomaliesQuery.loading ? '—' : formatInteger(openAnomaliesCount)}</MetricCell>
          </div>
          <div className="mt-1 text-[11px] text-[#0F766E] font-medium">
            Inspect rolling Z-score queue
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/budgets')}
          className="text-left bg-white border border-[#E2E8F0] rounded-md px-4 py-3 hover:bg-[#F8FAFC] transition-colors"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Open Budget Alerts
          </div>
          <div
            className={`mt-1 text-xl font-semibold ${
              openAlertsCount > 0 ? 'text-[#92400E]' : 'text-[#0F172A]'
            }`}
          >
            <MetricCell>{openAlertsQuery.loading ? '—' : formatInteger(openAlertsCount)}</MetricCell>
          </div>
          <div className="mt-1 text-[11px] text-[#0F766E] font-medium">
            View guardrails &amp; cooldowns
          </div>
        </button>
      </section>

      {/* EOM Linear Run-Rate Forecast Strip */}
      {forecastQuery.data && forecastQuery.data.month && (
        <section className="bg-white border border-[#E2E8F0] rounded-md px-4 py-3 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                EOM Run-Rate Forecast
              </span>
              <span className="mono-tabular text-[11px] text-[#475569] bg-[#F1F5F9] border border-[#E2E8F0] px-1.5 py-0.5 rounded">
                {forecastQuery.data.month} UTC
              </span>
              {forecastQuery.data.isPartialMonth && (
                <StatusBadge
                  tone="warning"
                  label={`Partial month (${forecastQuery.data.daysElapsed}/${forecastQuery.data.daysInMonth}d)`}
                />
              )}
              {filters.provider && (
                <StatusBadge tone="neutral" label={filters.provider} />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
              <div>
                <span className="text-[#64748B] mr-1.5">MTD:</span>
                <MetricCell className="font-semibold text-[#0F172A]">
                  {formatMicrosUsd(forecastQuery.data.mtdMicros)}
                </MetricCell>
              </div>
              <div>
                <span className="text-[#64748B] mr-1.5">Daily Avg:</span>
                <MetricCell className="font-semibold text-[#0F172A]">
                  {formatMicrosUsd(forecastQuery.data.dailyAvgMicros)}/d
                </MetricCell>
              </div>
              <div>
                <span className="text-[#64748B] mr-1.5">Projected EOM:</span>
                <MetricCell className="font-semibold text-[#0F766E]">
                  {formatMicrosUsd(forecastQuery.data.projectedEomMicros)}
                </MetricCell>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#64748B] leading-4">
            {forecastQuery.data.disclaimer}
          </p>
        </section>
      )}

      {/* Primary Chart: Daily Effective Spend (UTC) */}
      <section className="bg-white border border-[#E2E8F0] rounded-md">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Daily Effective Spend (UTC)</h2>
            <p className="text-[11px] text-[#64748B]">
              Solid UTC-day ledger totals; red markers indicate flagged anomalies
            </p>
          </div>

          <div className="inline-flex border border-[#E2E8F0] rounded overflow-hidden">
            <button
              type="button"
              onClick={() => setTrendMode('total')}
              className={`px-2.5 py-1 text-xs font-medium ${
                trendMode === 'total'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white text-[#475569] hover:bg-[#F1F5F9]'
              }`}
            >
              Total
            </button>
            <button
              type="button"
              onClick={() => setTrendMode('provider')}
              className={`px-2.5 py-1 text-xs font-medium border-l border-[#E2E8F0] ${
                trendMode === 'provider'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white text-[#475569] hover:bg-[#F1F5F9]'
              }`}
            >
              By Provider
            </button>
          </div>
        </div>

        <div className="p-4">
          {trendQuery.loading ? (
            <LoadingSkeleton rows={5} />
          ) : trendQuery.error ? (
            <ErrorBanner error={trendQuery.error} onRetry={trendQuery.refetch} />
          ) : chartData.length === 0 ? (
            <EmptyState
              title="No daily spend points match the selected filters"
              description="Widen the UTC date range or reset provider/category filters."
            />
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
                  onClick={(state) => {
                    const clickedDate = state?.activeLabel;
                    if (!clickedDate) return;
                    const dayAnoms = anomaliesByDate.get(clickedDate);
                    if (dayAnoms && dayAnoms.length > 0) {
                      navigate(`/anomalies?selected=${dayAnoms[0].id}`);
                    }
                  }}
                >
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={formatUsdAxisTick}
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip
                    content={
                      <SpendTooltip
                        anomaliesByDate={anomaliesByDate}
                        trendMode={trendMode}
                      />
                    }
                  />

                  {trendMode === 'total' ? (
                    <Area
                      type="monotone"
                      dataKey="effectiveCostUsd"
                      name="Total Effective Spend"
                      stroke="#0F766E"
                      strokeWidth={1.75}
                      fill="#0F766E"
                      fillOpacity={0.07}
                      isAnimationActive={false}
                      activeDot={{ r: 4, fill: '#0F766E', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                    />
                  ) : (
                    providerKeys.map((prov, idx) => (
                      <Line
                        key={prov}
                        type="monotone"
                        dataKey={prov}
                        name={prov}
                        stroke={PROVIDER_COLORS[prov] || (idx % 2 === 0 ? '#0F766E' : '#475569')}
                        strokeWidth={1.75}
                        dot={false}
                        isAnimationActive={false}
                        activeDot={{ r: 4 }}
                      />
                    ))
                  )}

                  <Scatter
                    name="Flagged Anomaly"
                    dataKey="anomalyMarkerUsd"
                    fill="#B91C1C"
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Secondary 2-Column Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Cost Breakdown */}
        <div className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F172A]">Cost Breakdown</h2>
            <select
              aria-label="Breakdown dimension"
              value={dimension}
              onChange={(e) => setDimension(e.target.value)}
              className="h-7 px-2 text-xs bg-white border border-[#E2E8F0] rounded text-[#0F172A]"
            >
              {BREAKDOWN_DIMENSIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  By {d.label}
                </option>
              ))}
            </select>
          </div>

          {breakdownQuery.loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={4} />
            </div>
          ) : breakdownQuery.error ? (
            <div className="p-4">
              <ErrorBanner error={breakdownQuery.error} onRetry={breakdownQuery.refetch} />
            </div>
          ) : (breakdownQuery.data?.items || []).length === 0 ? (
            <div className="p-4">
              <EmptyState title="No breakdown items" description="No cost records match filters." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                  <tr>
                    <th className="text-left font-medium px-4 py-2">{dimension}</th>
                    <th className="text-right font-medium px-3 py-2">Effective Cost</th>
                    <th className="text-right font-medium px-4 py-2 w-36">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {breakdownQuery.data.items.map((row) => (
                    <tr key={row.key} className="hover:bg-[#F8FAFC] h-9">
                      <td className="px-4 py-1.5 font-medium text-[#0F172A] truncate max-w-[200px]">
                        {row.key}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <MetricCell>{formatMicrosUsd(row.effectiveCostMicros)}</MetricCell>
                      </td>
                      <td className="px-4 py-1.5">
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-16 h-1.5 bg-[#F1F5F9] rounded overflow-hidden">
                            <div
                              className="h-full bg-[#0F766E]"
                              style={{ width: `${Math.min(100, Math.max(0, row.sharePct))}%` }}
                            />
                          </div>
                          <MetricCell className="text-[#475569] w-12 text-right">
                            {formatPct(row.sharePct, 1)}
                          </MetricCell>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent Flagged Anomalies */}
        <div className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0F172A]">Recent Flagged Anomalies</h2>
            <button
              type="button"
              onClick={() => navigate('/anomalies')}
              className="text-xs font-medium text-[#0F766E] hover:underline"
            >
              View all
            </button>
          </div>

          {recentAnomaliesQuery.loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={4} />
            </div>
          ) : recentAnomaliesQuery.error ? (
            <div className="p-4">
              <ErrorBanner error={recentAnomaliesQuery.error} onRetry={recentAnomaliesQuery.refetch} />
            </div>
          ) : anomaliesList.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title="No flagged anomalies persisted"
                description="Run an anomaly scan from the Anomalies workbench to evaluate rolling Z-scores."
                action={
                  <button
                    type="button"
                    onClick={() => navigate('/anomalies')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded"
                  >
                    Go to Anomalies
                  </button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                  <tr>
                    <th className="text-left font-medium px-4 py-2">Date</th>
                    <th className="text-left font-medium px-3 py-2">Service</th>
                    <th className="text-right font-medium px-3 py-2">Z-Score</th>
                    <th className="text-right font-medium px-3 py-2">Delta</th>
                    <th className="text-right font-medium px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {anomaliesList.slice(0, 6).map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => navigate(`/anomalies?selected=${item.id}`)}
                      className="hover:bg-[#F8FAFC] cursor-pointer h-9"
                    >
                      <td className="px-4 py-1.5">
                        <MetricCell className="text-[#475569]">{item.utcDate}</MetricCell>
                      </td>
                      <td className="px-3 py-1.5 font-medium text-[#0F172A]">
                        <div>{item.serviceName}</div>
                        <div className="text-[10px] text-[#64748B] font-normal">
                          {item.providerName}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <MetricCell className="font-semibold text-[#B91C1C]">
                          {item.zScore !== null ? item.zScore.toFixed(2) : 'Flat'}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <MetricCell className="text-[#0F172A]">
                          +{formatMicrosUsd(item.deltaMicros)}
                        </MetricCell>
                      </td>
                      <td className="px-4 py-1.5 text-right">
                        <StatusBadge tone={item.status} label={item.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
