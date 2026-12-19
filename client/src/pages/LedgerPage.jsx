import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, RotateCcw, Search } from 'lucide-react';
import { arthaApi } from '../api/arthaApi.js';
import { useApiQuery } from '../hooks/useApiQuery.js';
import { useDebouncedValue } from '../hooks/useDebouncedValue.js';
import { LEDGER_LIMIT_OPTIONS } from '../utils/constants.js';
import { formatInteger, formatMicrosUsd, formatUtcDate } from '../utils/formatters.js';
import { ErrorBanner, EmptyState, LoadingSkeleton } from '../components/common/DataState.jsx';
import { MetricCell } from '../components/common/MetricCell.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { Drawer } from '../components/common/Drawer.jsx';
import { Pagination } from '../components/common/Pagination.jsx';

const SORTABLE_COLUMNS = [
  { key: 'chargePeriodStart', label: 'UTC Date', align: 'left' },
  { key: 'providerName', label: 'Provider', align: 'left' },
  { key: 'serviceName', label: 'Service', align: 'left' },
  { key: 'billedCostMicros', label: 'Billed Cost', align: 'right' },
  { key: 'effectiveCostMicros', label: 'Effective Cost', align: 'right' },
];

export function LedgerPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { setFilterDateLabel } = useOutletContext();

  const initialBatchId = searchParams.get('batchId') || '';

  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebouncedValue(searchText.trim(), 300);

  const [filters, setFilters] = useState({
    from: '',
    to: '',
    provider: '',
    service: '',
    chargeCategory: '',
    batchId: initialBatchId,
    sortBy: 'chargePeriodStart',
    sortOrder: 'desc',
    page: 1,
    limit: 20,
  });

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [exportingFormat, setExportingFormat] = useState(null);
  const [exportNotice, setExportNotice] = useState(null);
  const [exportError, setExportError] = useState(null);

  useEffect(() => {
    const paramBatch = searchParams.get('batchId') || '';
    setFilters((f) => (f.batchId === paramBatch ? f : { ...f, batchId: paramBatch, page: 1 }));
  }, [searchParams]);

  useEffect(() => {
    if (filters.from || filters.to) {
      setFilterDateLabel(`${filters.from || '...'} to ${filters.to || '...'} UTC`);
    } else {
      setFilterDateLabel(null);
    }
  }, [filters.from, filters.to, setFilterDateLabel]);

  const queryParams = useMemo(() => {
    const out = {
      page: filters.page,
      limit: filters.limit,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
    };
    if (filters.from) out.from = filters.from;
    if (filters.to) out.to = filters.to;
    if (filters.provider) out.provider = filters.provider;
    if (filters.service) out.service = filters.service;
    if (filters.chargeCategory) out.chargeCategory = filters.chargeCategory;
    if (filters.batchId) out.batchId = filters.batchId;
    if (debouncedSearch) out.search = debouncedSearch;
    return out;
  }, [filters, debouncedSearch]);

  const summaryQuery = useApiQuery(
    ({ signal }) => arthaApi.getCostSummary({}, { signal }),
    []
  );

  const recordsQuery = useApiQuery(
    ({ signal }) => arthaApi.getCostRecords(queryParams, { signal }),
    [JSON.stringify(queryParams)]
  );

  const toggleSort = (colKey) => {
    setFilters((f) => {
      if (f.sortBy === colKey) {
        return { ...f, sortOrder: f.sortOrder === 'desc' ? 'asc' : 'desc', page: 1 };
      }
      return { ...f, sortBy: colKey, sortOrder: 'desc', page: 1 };
    });
  };

  const resetAllFilters = () => {
    setSearchText('');
    if (searchParams.has('batchId')) {
      setSearchParams({}, { replace: true });
    }
    setFilters((f) => ({
      ...f,
      from: '',
      to: '',
      provider: '',
      service: '',
      chargeCategory: '',
      batchId: '',
      page: 1,
    }));
  };

  const handleExport = async (format) => {
    setExportingFormat(format);
    setExportError(null);
    setExportNotice(null);
    try {
      const exportParams = {
        format,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      };
      if (filters.from) exportParams.from = filters.from;
      if (filters.to) exportParams.to = filters.to;
      if (filters.provider) exportParams.provider = filters.provider;
      if (filters.service) exportParams.service = filters.service;
      if (filters.chargeCategory) exportParams.chargeCategory = filters.chargeCategory;
      if (filters.batchId) exportParams.batchId = filters.batchId;
      if (debouncedSearch) exportParams.search = debouncedSearch;

      const { blob, filename, truncated, rowCount } = await arthaApi.exportCosts(exportParams);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);

      setExportNotice(
        truncated
          ? `Exported ${formatInteger(rowCount)} rows to ${filename} (truncated at 10,000 row cap).`
          : `Exported ${formatInteger(rowCount)} rows to ${filename}.`
      );
    } catch (err) {
      setExportError(err);
    } finally {
      setExportingFormat(null);
    }
  };

  const items = recordsQuery.data?.items || [];
  const pagination = recordsQuery.data?.pagination;
  const knownProviders = summaryQuery.data?.providers || [];
  const knownServices = summaryQuery.data?.services || [];

  const hasFilters = Boolean(
    filters.from ||
      filters.to ||
      filters.provider ||
      filters.service ||
      filters.chargeCategory ||
      filters.batchId ||
      debouncedSearch
  );

  return (
    <div className="space-y-4">
      {/* Filter Controls */}
      <section className="bg-white border border-[#E2E8F0] rounded-md px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Search Resource / Service / Region
            </label>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setFilters((f) => ({ ...f, page: 1 }));
                }}
                placeholder="Filter by service, resource name, ARN..."
                className="h-8 w-full pl-8 pr-2.5 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Provider</label>
            <select
              value={filters.provider}
              onChange={(e) =>
                setFilters((f) => ({ ...f, provider: e.target.value, page: 1 }))
              }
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
              className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded min-w-[165px]"
            >
              <option value="">All Services</option>
              {knownServices.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Category</label>
            <select
              value={filters.chargeCategory}
              onChange={(e) =>
                setFilters((f) => ({ ...f, chargeCategory: e.target.value, page: 1 }))
              }
              className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded min-w-[115px]"
            >
              <option value="">All Categories</option>
              <option value="Usage">Usage</option>
              <option value="Purchase">Purchase</option>
              <option value="Tax">Tax</option>
              <option value="Credit">Credit</option>
              <option value="Adjustment">Adjustment</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">From</label>
            <input
              type="date"
              value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value, page: 1 }))}
              className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">To</label>
            <input
              type="date"
              value={filters.to}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value, page: 1 }))}
              className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Rows</label>
            <select
              aria-label="Rows per page"
              value={filters.limit}
              onChange={(e) =>
                setFilters((f) => ({ ...f, limit: Number(e.target.value), page: 1 }))
              }
              className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular"
            >
              {LEDGER_LIMIT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / page
                </option>
              ))}
            </select>
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded hover:bg-[#F1F5F9]"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Reset
            </button>
          )}

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              disabled={Boolean(exportingFormat)}
              onClick={() => handleExport('csv')}
              className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded hover:bg-[#F1F5F9] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#0F766E]" strokeWidth={1.5} />
              {exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}
            </button>
            <button
              type="button"
              disabled={Boolean(exportingFormat)}
              onClick={() => handleExport('json')}
              className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded hover:bg-[#F1F5F9] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#475569]" strokeWidth={1.5} />
              {exportingFormat === 'json' ? 'Exporting...' : 'Export JSON'}
            </button>
          </div>
        </div>

        {exportError && <ErrorBanner error={exportError} />}

        {exportNotice && (
          <div className="text-[11px] text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded px-3 py-1.5 mono-tabular">
            {exportNotice}
          </div>
        )}

        {filters.batchId && (
          <div className="text-[11px] text-[#475569] flex items-center gap-2">
            <span>Filtering by batch:</span>
            <span className="mono-tabular px-1.5 py-0.5 bg-[#F1F5F9] border border-[#E2E8F0] rounded text-[#0F172A]">
              {filters.batchId}
            </span>
          </div>
        )}
      </section>

      {/* Ledger Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
        {recordsQuery.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={6} />
          </div>
        ) : recordsQuery.error ? (
          <div className="p-4">
            <ErrorBanner error={recordsQuery.error} onRetry={recordsQuery.refetch} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No FOCUS cost records found"
            description="Adjust search/date filters or ingest a FOCUS 1.2 dataset under Data & Batches."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                  <tr>
                    {SORTABLE_COLUMNS.slice(0, 3).map((col) => {
                      const isActive = filters.sortBy === col.key;
                      const SortIcon = !isActive
                        ? ArrowUpDown
                        : filters.sortOrder === 'asc'
                          ? ArrowUp
                          : ArrowDown;
                      return (
                        <th key={col.key} className="text-left font-medium px-3 first:px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => toggleSort(col.key)}
                            className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                          >
                            <span>{col.label}</span>
                            <SortIcon className="w-3 h-3" strokeWidth={1.5} />
                          </button>
                        </th>
                      );
                    })}
                    <th className="text-left font-medium px-3 py-2.5">Resource</th>
                    <th className="text-left font-medium px-3 py-2.5">Region</th>
                    <th className="text-left font-medium px-3 py-2.5">Category</th>
                    {SORTABLE_COLUMNS.slice(3).map((col) => {
                      const isActive = filters.sortBy === col.key;
                      const SortIcon = !isActive
                        ? ArrowUpDown
                        : filters.sortOrder === 'asc'
                          ? ArrowUp
                          : ArrowDown;
                      return (
                        <th key={col.key} className="text-right font-medium px-3 last:px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => toggleSort(col.key)}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#0F172A]"
                          >
                            <span>{col.label}</span>
                            <SortIcon className="w-3 h-3" strokeWidth={1.5} />
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {items.map((rec) => (
                    <tr
                      key={rec.id}
                      onClick={() => setSelectedRecord(rec)}
                      className={`hover:bg-[#F8FAFC] cursor-pointer h-10 ${
                        selectedRecord?.id === rec.id ? 'bg-[#F0FDFA]' : ''
                      }`}
                    >
                      <td className="px-4 py-2">
                        <MetricCell className="text-[#475569]">
                          {formatUtcDate(rec.chargePeriodStart)}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-[#0F172A] font-medium">{rec.providerName}</td>
                      <td className="px-3 py-2 text-[#0F172A]">{rec.serviceName}</td>
                      <td className="px-3 py-2 text-[#475569] truncate max-w-[180px]">
                        {rec.resourceName || rec.resourceId}
                      </td>
                      <td className="px-3 py-2">
                        <MetricCell className="text-[#64748B]">{rec.regionId}</MetricCell>
                      </td>
                      <td className="px-3 py-2 text-[#475569]">{rec.chargeCategory}</td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#475569]">
                          {formatMicrosUsd(rec.billedCostMicros, 4)}
                        </MetricCell>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <MetricCell className="font-medium text-[#0F172A]">
                          {formatMicrosUsd(rec.effectiveCostMicros, 4)}
                        </MetricCell>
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

      {/* Record Detail Drawer */}
      <Drawer
        open={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        title={selectedRecord ? selectedRecord.resourceName || selectedRecord.serviceName : ''}
        subtitle={
          selectedRecord
            ? `${selectedRecord.providerName} · ${formatUtcDate(selectedRecord.chargePeriodStart)}`
            : ''
        }
      >
        {selectedRecord && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="neutral" label={selectedRecord.billingCurrency} />
              <StatusBadge tone="neutral" label={selectedRecord.chargeCategory} />
              {selectedRecord.isSynthetic && (
                <StatusBadge tone="synthetic" label="SYNTHETIC RECORD" />
              )}
            </div>

            {/* Monetary Micro-USD Table */}
            <div>
              <h3 className="font-semibold text-[#0F172A] mb-2">
                Normalized Cost Amounts (micro-USD Ledger)
              </h3>
              <div className="border border-[#E2E8F0] rounded overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                    <tr>
                      <th className="text-left font-medium px-3 py-1.5">Column</th>
                      <th className="text-right font-medium px-3 py-1.5">USD (6dp)</th>
                      <th className="text-right font-medium px-3 py-1.5">Integer Micros</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {[
                      ['EffectiveCost', selectedRecord.effectiveCostMicros],
                      ['BilledCost', selectedRecord.billedCostMicros],
                      ['ContractedCost', selectedRecord.contractedCostMicros],
                      ['ListCost', selectedRecord.listCostMicros],
                    ].map(([label, micros]) => (
                      <tr key={label} className="h-8">
                        <td className="px-3 py-1 font-medium text-[#0F172A]">{label}</td>
                        <td className="px-3 py-1 text-right">
                          <MetricCell className="text-[#0F172A]">
                            {formatMicrosUsd(micros, 6)}
                          </MetricCell>
                        </td>
                        <td className="px-3 py-1 text-right">
                          <MetricCell className="text-[#64748B]">
                            {formatInteger(micros)}
                          </MetricCell>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* FOCUS Metadata */}
            <div>
              <h3 className="font-semibold text-[#0F172A] mb-2">FOCUS 1.2 Attributes</h3>
              <dl className="border border-[#E2E8F0] rounded divide-y divide-[#E2E8F0] bg-white">
                {[
                  ['ProviderName', selectedRecord.providerName],
                  ['InvoiceIssuerName', selectedRecord.invoiceIssuerName],
                  ['BillingAccountId', selectedRecord.billingAccountId],
                  ['BillingAccountName', selectedRecord.billingAccountName],
                  ['ServiceCategory', selectedRecord.serviceCategory],
                  ['ServiceName', selectedRecord.serviceName],
                  ['RegionId', selectedRecord.regionId],
                  ['ResourceId', selectedRecord.resourceId],
                  ['ResourceName', selectedRecord.resourceName],
                  ['ChargePeriodStart', formatUtcDate(selectedRecord.chargePeriodStart)],
                  ['ChargePeriodEnd', formatUtcDate(selectedRecord.chargePeriodEnd)],
                  ['ChargeFrequency', selectedRecord.chargeFrequency],
                  ['ChargeClass', selectedRecord.chargeClass || '—'],
                  [
                    'Consumed',
                    selectedRecord.consumedQuantity !== null
                      ? `${selectedRecord.consumedQuantity} ${selectedRecord.consumedUnit}`
                      : '—',
                  ],
                ].map(([k, v]) => (
                  <div key={k} className="px-3 py-1.5 flex items-start justify-between gap-4">
                    <dt className="text-[#64748B] shrink-0">{k}</dt>
                    <dd className="text-right text-[#0F172A] mono-tabular break-all">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Sanitized Tags */}
            <div>
              <h3 className="font-semibold text-[#0F172A] mb-2">Sanitized Resource Tags</h3>
              {selectedRecord.tags && Object.keys(selectedRecord.tags).length > 0 ? (
                <div className="border border-[#E2E8F0] rounded overflow-hidden">
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {Object.entries(selectedRecord.tags).map(([k, v]) => (
                        <tr key={k} className="h-8">
                          <td className="px-3 py-1 font-medium text-[#475569] bg-[#F8FAFC] w-1/3 mono-tabular">
                            {k}
                          </td>
                          <td className="px-3 py-1 text-[#0F172A] mono-tabular">
                            {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-[#64748B]">No resource tags attached to this record.</div>
              )}
            </div>

            {/* Lineage & Fingerprint */}
            <div className="border border-[#E2E8F0] rounded p-3 bg-[#F8FAFC] space-y-2">
              <div>
                <div className="text-[11px] text-[#64748B]">Row Fingerprint (SHA-256)</div>
                <div className="mono-tabular text-[11px] text-[#0F172A] break-all">
                  {selectedRecord.rowHash}
                </div>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[#E2E8F0]">
                <div>
                  <div className="text-[11px] text-[#64748B]">Ingest Batch</div>
                  <div className="mono-tabular text-[11px] text-[#0F172A]">
                    {selectedRecord.ingestBatchId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const batchId = selectedRecord.ingestBatchId;
                    setSelectedRecord(null);
                    navigate(`/ingest?batchId=${batchId}`);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#0F766E] bg-white border border-[#99F6E4] rounded hover:bg-[#F0FDFA]"
                >
                  Inspect Batch
                </button>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
