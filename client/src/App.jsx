import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/layout/ErrorBoundary.jsx';
import { AppShell } from './components/layout/AppShell.jsx';
import { OverviewPage } from './pages/OverviewPage.jsx';
import { AnomaliesPage } from './pages/AnomaliesPage.jsx';
import { BudgetsPage } from './pages/BudgetsPage.jsx';
import { LedgerPage } from './pages/LedgerPage.jsx';
import { IngestPage } from './pages/IngestPage.jsx';

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/anomalies" element={<AnomaliesPage />} />
            <Route path="/budgets" element={<BudgetsPage />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/ingest" element={<IngestPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
export default App;
