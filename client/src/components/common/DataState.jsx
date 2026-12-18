import { AlertCircle, RefreshCw } from 'lucide-react';

export function LoadingSkeleton({ rows = 5 }) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-md p-4 space-y-3" aria-busy="true">
      <div className="h-4 w-40 bg-[#F1F5F9] rounded animate-pulse" />
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="h-8 bg-[#F8FAFC] border border-[#F1F5F9] rounded animate-pulse" />
        ))}
      </div>
    </div>
  );
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="bg-[#FEF2F2] border border-[#FECACA] rounded-md px-4 py-3 text-sm text-[#0F172A]"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" strokeWidth={1.5} />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#B91C1C]">
                {error.code || 'REQUEST_ERROR'}
              </span>
              {error.requestId && (
                <span className="mono-tabular text-[11px] text-[#475569] bg-white border border-[#FECACA] px-1.5 py-0.5 rounded">
                  req:{error.requestId}
                </span>
              )}
            </div>
            <p className="text-[#475569] text-xs leading-5">{error.message}</p>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded hover:bg-[#F1F5F9] shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action = null }) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-md px-6 py-10 text-center">
      <h3 className="text-sm font-semibold text-[#0F172A]">{title}</h3>
      {description && (
        <p className="mt-1 text-xs text-[#64748B] max-w-md mx-auto leading-5">{description}</p>
      )}
      {action && <div className="mt-4 flex items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
