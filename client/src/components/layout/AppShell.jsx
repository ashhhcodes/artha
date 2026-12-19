import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [globalSummary, setGlobalSummary] = useState(null);
  const [globalSummaryLoading, setGlobalSummaryLoading] = useState(true);
  const [globalSummaryError, setGlobalSummaryError] = useState(null);
  const [globalMeta, setGlobalMeta] = useState({
    hasSyntheticData: false,
    dateRangeStart: null,
    dateRangeEnd: null,
    recordCount: 0,
  });
  const [filterDateLabel, setFilterDateLabel] = useState(null);
  const abortRef = useRef(null);
  const requestSeqRef = useRef(0);
  const hasLoadedSummaryRef = useRef(false);

  const refreshGlobalMeta = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    if (!hasLoadedSummaryRef.current) {
      setGlobalSummaryLoading(true);
    }

    try {
      const [readyRes, summaryRes] = await Promise.allSettled([
        arthaApi.getReadyStatus({ signal: controller.signal }),
        arthaApi.getCostSummary({}, { signal: controller.signal }),
      ]);

      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      const readyOk =
        readyRes.status === 'fulfilled' && readyRes.value?.status === 'ready';
      setApiState({ checked: true, connected: readyOk });

      if (summaryRes.status === 'fulfilled' && summaryRes.value) {
        hasLoadedSummaryRef.current = true;
        setGlobalSummary(summaryRes.value);
        setGlobalSummaryError(null);
        setGlobalSummaryLoading(false);
        setGlobalMeta({
          hasSyntheticData: Boolean(summaryRes.value.hasSyntheticData),
          dateRangeStart: summaryRes.value.dateRangeStart,
          dateRangeEnd: summaryRes.value.dateRangeEnd,
          recordCount: summaryRes.value.recordCount ?? 0,
        });
      } else if (summaryRes.status === 'rejected') {
        if (summaryRes.reason?.name !== 'AbortError') {
          setGlobalSummaryError(summaryRes.reason);
          setGlobalSummaryLoading(false);
        }
      }
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') {
        return;
      }
      if (seq === requestSeqRef.current) {
        setApiState({ checked: true, connected: false });
        setGlobalSummaryError(err);
        setGlobalSummaryLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    refreshGlobalMeta();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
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
              globalSummary,
              globalSummaryLoading,
              globalSummaryError,
              refreshGlobalMeta,
              setFilterDateLabel,
            }}
          />
        </main>
      </div>
    </div>
  );
}
