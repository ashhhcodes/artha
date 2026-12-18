import { ChevronLeft, ChevronRight } from 'lucide-react';

export function Pagination({ page, totalPages, total, limit, onPageChange }) {
  if (!total || total <= 0) return null;
  const start = (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] text-xs text-[#475569]">
      <div className="mono-tabular">
        Showing <span className="font-medium text-[#0F172A]">{start}</span>–
        <span className="font-medium text-[#0F172A]">{end}</span> of{' '}
        <span className="font-medium text-[#0F172A]">{total}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-[#E2E8F0] rounded text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          Prev
        </button>
        <span className="px-2 mono-tabular text-[#475569]">
          Page <span className="font-medium text-[#0F172A]">{page}</span> / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-[#E2E8F0] rounded text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
