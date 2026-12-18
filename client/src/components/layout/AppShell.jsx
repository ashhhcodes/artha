import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.jsx';
import { TopBar } from './TopBar.jsx';
import { arthaApi } from '../../api/arthaApi.js';
import { NAV_ITEMS } from '../../utils/constants.js';
import { formatUtcDate } from '../../utils/formatters.js';

export function AppShell() {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiState, setApiState] = useState({ checked: false, connected: false });
  const [globalMeta, setGlobalMeta] = useState({
    hasSyntheticData: false,
    dateRangeStart: null,
    dateRangeEnd: null,
    recordCount: 0,
  });
  const [filterDateLabel, setFilterDateLabel] = useState(null);

  const refreshGlobalMeta = useCallback(async () => {
    try {
      const [readyRes, summaryRes] = await Promise.allSettled([
        arthaApi.getReadyStatus(),
        arthaApi.getCostSummary({}),
      ]);

      const readyOk =
        readyRes.status === 'fulfilled' && readyRes.value?.status === 'ready';
      setApiState({ checked: true, connected: readyOk });

      if (summaryRes.status === 'fulfilled' && summaryRes.value) {
        setGlobalMeta({
          hasSyntheticData: Boolean(summaryRes.value.hasSyntheticData),
          dateRangeStart: summaryRes.value.dateRangeStart,
          dateRangeEnd: summaryRes.value.dateRangeEnd,
          recordCount: summaryRes.value.recordCount ?? 0,
        });
      }
    } catch {
      setApiState({ checked: true, connected: false });
    }
  }, []);

  useEffect(() => {
    refreshGlobalMeta();
  }, [refreshGlobalMeta]);

  useEffect(() => {
    setFilterDateLabel(null);
  }, [location.pathname]);

  const currentNav = NAV_ITEMS.find((n) => n.path === location.pathname) || NAV_ITEMS[0];

  const defaultDateRange =
    globalMeta.dateRangeStart && globalMeta.dateRangeEnd
      ? `${formatUtcDate(globalMeta.dateRangeStart)} to ${formatUtcDate(globalMeta.dateRangeEnd)} UTC`
      : null;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          title={currentNav.title}
          activeDateRange={filterDateLabel || defaultDateRange}
          hasSyntheticData={globalMeta.hasSyntheticData}
          apiConnected={apiState.connected}
          apiChecked={apiState.checked}
          onOpenMobileMenu={() => setMobileOpen(true)}
        />

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet
            context={{
              globalMeta,
              refreshGlobalMeta,
              setFilterDateLabel,
            }}
          />
        </main>
      </div>
    </div>
  );
}
