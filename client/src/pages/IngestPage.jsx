import { useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Database, Eye, FileUp, Trash2, Upload } from 'lucide-react';
import { arthaApi } from '../api/arthaApi.js';
import { useApiQuery } from '../hooks/useApiQuery.js';
import {
  formatInteger,
  formatUtcDate,
  formatUtcTimestamp,
} from '../utils/formatters.js';
import { ErrorBanner, EmptyState, LoadingSkeleton } from '../components/common/DataState.jsx';
import { MetricCell } from '../components/common/MetricCell.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { Drawer } from '../components/common/Drawer.jsx';
import { ConfirmDialog } from '../components/common/ConfirmDialog.jsx';
import { Pagination } from '../components/common/Pagination.jsx';

export function IngestPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { refreshGlobalMeta } = useOutletContext();
  const fileInputRef = useRef(null);

  const [page, setPage] = useState(1);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  const [ingestFeedback, setIngestFeedback] = useState(null);
  const [duplicateInfo, setDuplicateInfo] = useState(null);
  const [uploadError, setUploadError] = useState(null);

  const [inspectedBatch, setInspectedBatch] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const batchesQuery = useApiQuery(
    ({ signal }) => arthaApi.listBatches({ page, limit: 20 }, { signal }),
    [page]
  );

  const batchIdParam = searchParams.get('batchId');

  useEffect(() => {
    if (!batchIdParam) return undefined;
    let active = true;
    arthaApi
      .getBatchById(batchIdParam)
      .then((batch) => {
        if (active) setInspectedBatch(batch);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [batchIdParam]);

  const closeInspectDrawer = () => {
    setInspectedBatch(null);
    if (searchParams.has('batchId')) {
      setSearchParams({}, { replace: true });
    }
  };

  const resetFeedback = () => {
    setIngestFeedback(null);
    setDuplicateInfo(null);
    setUploadError(null);
  };

  const processFile = async (file) => {
    if (!file) return;
    resetFeedback();
    setUploading(true);
    try {
      const result = await arthaApi.uploadBillingFile(file);
      setIngestFeedback(result);
      await batchesQuery.refetch();
      refreshGlobalMeta();
    } catch (err) {
      if (err?.status === 409 && err?.code === 'DUPLICATE_BATCH') {
        setDuplicateInfo({
          message: err.message,
          existingBatchId: err.details?.existingBatchId || null,
          contentHash: err.details?.contentHash || null,
          requestId: err.requestId || null,
        });
      } else {
        setUploadError(err);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleLoadSample = async () => {
    resetFeedback();
    setLoadingSample(true);
    try {
      const result = await arthaApi.ingestSample();
      setIngestFeedback(result);
      await batchesQuery.refetch();
      refreshGlobalMeta();
    } catch (err) {
      if (err?.status === 409 && err?.code === 'DUPLICATE_BATCH') {
        setDuplicateInfo({
          message: err.message,
          existingBatchId: err.details?.existingBatchId || null,
          contentHash: err.details?.contentHash || null,
          requestId: err.requestId || null,
        });
      } else {
        setUploadError(err);
      }
    } finally {
      setLoadingSample(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await arthaApi.deleteBatch(deleteTarget.id);
      if (inspectedBatch?.id === deleteTarget.id) {
        closeInspectDrawer();
      }
      if (ingestFeedback?.id === deleteTarget.id) {
        setIngestFeedback(null);
      }
      setDeleteTarget(null);
      await batchesQuery.refetch();
      refreshGlobalMeta();
    } catch (err) {
      setUploadError(err);
    } finally {
      setDeleting(false);
    }
  };

  const batches = batchesQuery.data?.items || [];
  const pagination = batchesQuery.data?.pagination;
  const lastQuarantinedRows =
    ingestFeedback?.quarantinedDetails || ingestFeedback?.quarantineSamples || [];

  return (
    <div className="space-y-4">
      {/* Upload & Sample Ingestion Panel */}
      <section className="bg-white border border-[#E2E8F0] rounded-md p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              FOCUS 1.2 Dataset Ingestion
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Upload normalized AWS/Azure FOCUS 1.2 billing exports (.csv or .json, 10 MB limit).
              Invalid rows are quarantined with line numbers and exact reason codes.
            </p>
          </div>

          <button
            type="button"
            disabled={loadingSample || uploading}
            onClick={handleLoadSample}
            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded hover:bg-[#F1F5F9] disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5 text-[#0F766E]" strokeWidth={1.5} />
            {loadingSample
              ? 'Loading Sample...'
              : 'Load Bundled 45-Day Sample Dataset (Synthetic)'}
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const droppedFile = e.dataTransfer?.files?.[0];
            if (droppedFile) processFile(droppedFile);
          }}
          className={`border border-dashed rounded-md px-6 py-7 text-center transition-colors ${
            dragActive
              ? 'border-[#0F766E] bg-[#F0FDFA]'
              : 'border-[#CBD5E1] bg-[#F8FAFC]'
          }`}
        >
          <FileUp className="w-6 h-6 text-[#64748B] mx-auto mb-2" strokeWidth={1.5} />
          <div className="text-xs font-medium text-[#0F172A]">
            Drag and drop a FOCUS 1.2 CSV or JSON file here
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            USD-only without FX conversion · SHA-256 content-hash deduplicated · Max 10 MB
          </div>
          <div className="mt-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(e) => processFile(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading || loadingSample}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              {uploading ? 'Ingesting File...' : 'Select File to Upload'}
            </button>
          </div>
        </div>

        {uploadError && <ErrorBanner error={uploadError} />}

        {/* Calm 409 Duplicate Handling */}
        {duplicateInfo && (
          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-4 py-3 text-xs text-[#92400E]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <div>
                  <div className="font-semibold">
                    Duplicate Dataset Detected (409 DUPLICATE_BATCH)
                  </div>
                  <p className="mt-0.5 text-[#78350F]">
                    This file matches an existing batch SHA-256 digest and was skipped
                    idempotently without duplicating records.
                  </p>
                  <div className="mt-1 mono-tabular text-[11px] space-x-3">
                    {duplicateInfo.existingBatchId && (
                      <span>existingBatchId: {duplicateInfo.existingBatchId}</span>
                    )}
                    {duplicateInfo.contentHash && (
                      <span>sha256: {duplicateInfo.contentHash.slice(0, 16)}...</span>
                    )}
                  </div>
                </div>
              </div>
              {duplicateInfo.existingBatchId && (
                <button
                  type="button"
                  onClick={() => setSearchParams({ batchId: duplicateInfo.existingBatchId })}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#92400E] bg-white border border-[#FDE68A] rounded hover:bg-[#FEF3C7]"
                >
                  Inspect Existing Batch
                </button>
              )}
            </div>
          </div>
        )}

        {/* Last Upload Result & Quarantined Rows */}
        {ingestFeedback && (
          <div className="border border-[#E2E8F0] rounded-md overflow-hidden bg-white">
            <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#047857]" strokeWidth={1.5} />
                <span className="text-xs font-semibold text-[#0F172A]">
                  Last Upload Result: {ingestFeedback.filename}
                </span>
                <StatusBadge tone={ingestFeedback.status} label={ingestFeedback.status} />
                {ingestFeedback.isSynthetic && (
                  <StatusBadge tone="synthetic" label="SYNTHETIC SAMPLE DATA" />
                )}
              </div>
              <div className="flex items-center gap-4 text-xs mono-tabular">
                <span>
                  Total: <strong>{formatInteger(ingestFeedback.totalRows)}</strong>
                </span>
                <span className="text-[#047857]">
                  Accepted: <strong>{formatInteger(ingestFeedback.acceptedRows)}</strong>
                </span>
                <span className={ingestFeedback.quarantinedRows > 0 ? 'text-[#B91C1C]' : 'text-[#475569]'}>
                  Quarantined: <strong>{formatInteger(ingestFeedback.quarantinedRows)}</strong>
                </span>
              </div>
            </div>

            {lastQuarantinedRows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                    <tr>
                      <th className="text-left font-medium px-4 py-2">CSV Row</th>
                      <th className="text-left font-medium px-3 py-2">Reason Code</th>
                      <th className="text-left font-medium px-3 py-2">Message</th>
                      <th className="text-left font-medium px-4 py-2">Raw Sample</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {lastQuarantinedRows.map((q, idx) => (
                      <tr key={`${q.rowNumber}-${idx}`} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-2">
                          <MetricCell className="font-semibold text-[#B91C1C]">
                            Line {q.rowNumber}
                          </MetricCell>
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge tone="critical" label={q.reasonCode} />
                        </td>
                        <td className="px-3 py-2 text-[#0F172A]">{q.message}</td>
                        <td className="px-4 py-2 mono-tabular text-[11px] text-[#475569] max-w-xs truncate">
                          {JSON.stringify(q.rawSample)}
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

      {/* Batch History Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Ingest Batch History</h2>
            <p className="text-[11px] text-[#64748B]">
              Idempotent SHA-256 ingestion log with bounded quarantine samples
            </p>
          </div>
        </div>

        {batchesQuery.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={4} />
          </div>
        ) : batchesQuery.error ? (
          <div className="p-4">
            <ErrorBanner error={batchesQuery.error} onRetry={batchesQuery.refetch} />
          </div>
        ) : batches.length === 0 ? (
          <EmptyState
            title="No batches ingested yet"
            description="Upload a FOCUS 1.2 CSV/JSON file or load the bundled 45-day synthetic sample dataset above."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Filename</th>
                    <th className="text-left font-medium px-3 py-2.5">Source / Format</th>
                    <th className="text-right font-medium px-3 py-2.5">Total</th>
                    <th className="text-right font-medium px-3 py-2.5">Accepted</th>
                    <th className="text-right font-medium px-3 py-2.5">Quarantined</th>
                    <th className="text-left font-medium px-3 py-2.5">Date Range (UTC)</th>
                    <th className="text-left font-medium px-3 py-2.5">Status</th>
                    <th className="text-right font-medium px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {batches.map((b) => (
                    <tr key={b.id} className="hover:bg-[#F8FAFC] h-10">
                      <td className="px-4 py-2">
                        <div className="font-medium text-[#0F172A] flex items-center gap-2">
                          <span>{b.filename}</span>
                          {b.isSynthetic && <StatusBadge tone="synthetic" label="SYNTHETIC" />}
                        </div>
                        <div className="mono-tabular text-[10px] text-[#64748B]">
                          {formatUtcTimestamp(b.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[#475569] uppercase mono-tabular text-[11px]">
                        {b.sourceType} · {b.format}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell>{formatInteger(b.totalRows)}</MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#047857] font-medium">
                          {formatInteger(b.acceptedRows)}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell
                          className={
                            b.quarantinedRows > 0
                              ? 'text-[#B91C1C] font-semibold'
                              : 'text-[#64748B]'
                          }
                        >
                          {formatInteger(b.quarantinedRows)}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2">
                        <MetricCell className="text-[#475569]">
                          {b.dateRangeStart && b.dateRangeEnd
                            ? `${formatUtcDate(b.dateRangeStart)} – ${formatUtcDate(b.dateRangeEnd)}`
                            : '—'}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge tone={b.status} label={b.status} />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedBatch(b);
                              setSearchParams({ batchId: b.id }, { replace: true });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded hover:bg-[#F1F5F9]"
                          >
                            <Eye className="w-3 h-3" strokeWidth={1.5} />
                            Inspect Quarantine
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(b)}
                            aria-label={`Delete batch ${b.filename}`}
                            className="p-1 text-[#475569] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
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
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </section>

      {/* Inspect Batch / Quarantine Drawer */}
      <Drawer
        open={Boolean(inspectedBatch)}
        onClose={closeInspectDrawer}
        title={inspectedBatch ? inspectedBatch.filename : ''}
        subtitle={inspectedBatch ? `Batch ID: ${inspectedBatch.id}` : ''}
        widthClass="max-w-xl"
      >
        {inspectedBatch && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={inspectedBatch.status} label={inspectedBatch.status} />
              <StatusBadge
                tone="neutral"
                label={`${inspectedBatch.sourceType} / ${inspectedBatch.format}`}
              />
              {inspectedBatch.isSynthetic && (
                <StatusBadge tone="synthetic" label="SYNTHETIC SAMPLE DATA" />
              )}
            </div>

            <dl className="grid grid-cols-3 gap-2">
              <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                <dt className="text-[11px] text-[#64748B]">Total Rows</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#0F172A]">
                  <MetricCell>{formatInteger(inspectedBatch.totalRows)}</MetricCell>
                </dd>
              </div>
              <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                <dt className="text-[11px] text-[#64748B]">Accepted</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#047857]">
                  <MetricCell>{formatInteger(inspectedBatch.acceptedRows)}</MetricCell>
                </dd>
              </div>
              <div className="border border-[#E2E8F0] rounded p-2.5 bg-[#F8FAFC]">
                <dt className="text-[11px] text-[#64748B]">Quarantined</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#B91C1C]">
                  <MetricCell>{formatInteger(inspectedBatch.quarantinedRows)}</MetricCell>
                </dd>
              </div>
            </dl>

            <div className="border border-[#E2E8F0] rounded p-3 bg-[#F8FAFC] space-y-1">
              <div className="text-[11px] text-[#64748B]">SHA-256 Content Hash</div>
              <div className="mono-tabular text-[11px] text-[#0F172A] break-all">
                {inspectedBatch.contentHash}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-[#0F172A]">
                Quarantined Row Samples ({inspectedBatch.quarantineSamples?.length || 0})
              </h3>
              <button
                type="button"
                onClick={() => {
                  const id = inspectedBatch.id;
                  closeInspectDrawer();
                  navigate(`/ledger?batchId=${id}`);
                }}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Open Accepted Records in Ledger
              </button>
            </div>

            {inspectedBatch.quarantineTruncated && (
              <div className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded px-3 py-1.5">
                Quarantine sample list truncated to first 100 entries in batch storage.
              </div>
            )}

            {(inspectedBatch.quarantineSamples || []).length === 0 ? (
              <div className="border border-[#E2E8F0] rounded p-4 text-[#64748B]">
                Zero quarantined rows in this batch.
              </div>
            ) : (
              <div className="space-y-2.5">
                {inspectedBatch.quarantineSamples.map((q, idx) => (
                  <div
                    key={`${q.rowNumber}-${idx}`}
                    className="border border-[#FECACA] bg-[#FEF2F2]/40 rounded p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <MetricCell className="font-semibold text-[#B91C1C]">
                        Row / Line {q.rowNumber}
                      </MetricCell>
                      <StatusBadge tone="critical" label={q.reasonCode} />
                    </div>
                    <p className="text-[#0F172A]">{q.message}</p>
                    <pre className="p-2 bg-white border border-[#E2E8F0] rounded text-[11px] mono-tabular text-[#475569] overflow-x-auto">
                      {JSON.stringify(q.rawSample, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Ingestion Batch"
        message={
          deleteTarget
            ? `Deleting "${deleteTarget.filename}" will permanently remove ${formatInteger(
                deleteTarget.acceptedRows
              )} normalized CostRecord documents from MongoDB.`
            : ''
        }
        confirmLabel="Delete Batch"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
