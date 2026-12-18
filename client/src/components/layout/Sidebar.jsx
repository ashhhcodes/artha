import { NavLink } from 'react-router-dom';
import { Activity, AlertTriangle, Database, ShieldCheck, Table2, X } from 'lucide-react';
import { NAV_ITEMS } from '../../utils/constants.js';
import { API_BASE_URL } from '../../api/client.js';

const ICON_MAP = {
  '/': Activity,
  '/anomalies': AlertTriangle,
  '/budgets': ShieldCheck,
  '/ledger': Table2,
  '/ingest': Database,
};

function ArthaLogo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect x="0.5" y="0.5" width="23" height="23" rx="3.5" fill="#FFFFFF" stroke="#E2E8F0" />
        <path d="M5 17H19" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
        <path
          d="M5.5 14H10.5L13 8.5L15.5 14H18.5"
          stroke="#0F766E"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex items-baseline gap-1.5">
        <span className="text-[15px] font-semibold tracking-tight text-[#0F172A]">Artha</span>
        <span className="mono-tabular text-[10px] font-medium text-[#64748B]">FOCUS 1.2</span>
      </div>
    </div>
  );
}

function SidebarContent({ onNavigate, onCloseMobile }) {
  const openApiHref = `${API_BASE_URL}/openapi.yaml`;

  return (
    <div className="flex flex-col h-full bg-white border-r border-[#E2E8F0] w-56 shrink-0">
      <div className="h-12 px-4 border-b border-[#E2E8F0] flex items-center justify-between">
        <ArthaLogo />
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="lg:hidden p-1 text-[#64748B] hover:text-[#0F172A] rounded"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        )}
      </div>

      <nav className="flex-1 px-2.5 py-3 space-y-0.5" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = ICON_MAP[item.path] || Activity;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium rounded border transition-colors ${
                  isActive
                    ? 'bg-[#F0FDFA] text-[#0F766E] border-[#CCFBF1]'
                    : 'bg-transparent text-[#475569] border-transparent hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] text-[11px] text-[#64748B] space-y-1">
        <div className="font-medium text-[#475569]">Precision &amp; Spec</div>
        <div className="mono-tabular">Unit: micro-USD (10⁻⁶)</div>
        <div>
          <a
            href={openApiHref}
            target="_blank"
            rel="noreferrer"
            className="text-[#0F766E] hover:underline font-medium"
          >
            OpenAPI 3.1 YAML
          </a>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ mobileOpen, onCloseMobile }) {
  return (
    <>
      <div className="hidden lg:flex lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        <SidebarContent />
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#0F172A]/25"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full drawer-shadow">
            <SidebarContent onNavigate={onCloseMobile} onCloseMobile={onCloseMobile} />
          </div>
        </div>
      )}
    </>
  );
}
