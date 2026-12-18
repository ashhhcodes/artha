import { Menu } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge.jsx';

export function TopBar({
  title,
  activeDateRange,
  hasSyntheticData,
  apiConnected,
  apiChecked,
  onOpenMobileMenu,
}) {
  return (
    <header className="h-12 bg-white border-b border-[#E2E8F0] px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
          className="lg:hidden p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded border border-[#E2E8F0]"
        >
          <Menu className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <h1 className="text-sm font-semibold text-[#0F172A] truncate">{title}</h1>
        {activeDateRange && (
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 text-[11px] text-[#475569] bg-[#F1F5F9] border border-[#E2E8F0] rounded mono-tabular">
            {activeDateRange}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {hasSyntheticData === true && (
          <StatusBadge tone="synthetic" label="SYNTHETIC SAMPLE DATA" />
        )}

        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium border rounded ${
            !apiChecked
              ? 'text-[#475569] bg-[#F1F5F9] border-[#E2E8F0]'
              : apiConnected
                ? 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]'
                : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              !apiChecked ? 'bg-[#94A3B8]' : apiConnected ? 'bg-[#047857]' : 'bg-[#B91C1C]'
            }`}
            aria-hidden="true"
          />
          {!apiChecked ? 'Checking API' : apiConnected ? 'API Connected' : 'API Unavailable'}
        </span>
      </div>
    </header>
  );
}
