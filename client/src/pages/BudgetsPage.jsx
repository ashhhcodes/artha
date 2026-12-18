import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Edit2, Info, Play, Plus, Trash2 } from 'lucide-react';
import { arthaApi } from '../api/arthaApi.js';
import { useApiQuery } from '../hooks/useApiQuery.js';
import {
  formatMicrosUsd,
  formatPct,
  formatUtcDate,
  formatUtcTimestamp,
  getCalendarDaysInMonth,
  usdInputToMicros,
} from '../utils/formatters.js';
import { ErrorBanner, EmptyState, LoadingSkeleton } from '../components/common/DataState.jsx';
import { MetricCell } from '../components/common/MetricCell.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { Drawer } from '../components/common/Drawer.jsx';
import { ConfirmDialog } from '../components/common/ConfirmDialog.jsx';
import { Pagination } from '../components/common/Pagination.jsx';

const EMPTY_FORM = {
  name: '',
  scopeType: 'global',
  providerName: '',
  serviceName: '',
  limitUsd: '',
  warningThresholdPct: '80',
  cooldownHours: '24',
  isActive: true,
};

export function BudgetsPage() {
  const { globalMeta } = useOutletContext();

  const [yearMonth, setYearMonth] = useState('');
  const [yearMonthInitialized, setYearMonthInitialized] = useState(false);

  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState(null);
  const [evalResult, setEvalResult] = useState(null);

  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [ruleForm, setRuleForm] = useState(EMPTY_FORM);
  const [ruleFormError, setRuleFormError] = useState(null);
  const [savingRule, setSavingRule] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingRule, setDeletingRule] = useState(false);
  const [togglingRuleId, setTogglingRuleId] = useState(null);

  const [alertFilters, setAlertFilters] = useState({
    status: '',
    severity: '',
    page: 1,
    limit: 25,
  });
  const [updatingAlertId, setUpdatingAlertId] = useState(null);
  const [alertActionError, setAlertActionError] = useState(null);

  const summaryQuery = useApiQuery(
    ({ signal }) => arthaApi.getCostSummary({}, { signal }),
    []
  );

  useEffect(() => {
    if (yearMonthInitialized) return;
    const endIso = summaryQuery.data?.dateRangeEnd || globalMeta?.dateRangeEnd;
    if (endIso) {
      setYearMonth(formatUtcDate(endIso).slice(0, 7));
      setYearMonthInitialized(true);
    }
  }, [yearMonthInitialized, summaryQuery.data, globalMeta]);

  const validMonthRange = useMemo(() => {
    const days = getCalendarDaysInMonth(yearMonth);
    if (!days) return null;
    return {
      totalDays: days,
      from: `${yearMonth}-01`,
      to: `${yearMonth}-${String(days).padStart(2, '0')}`,
    };
  }, [yearMonth]);

  const monthCoverageQuery = useApiQuery(
    ({ signal }) =>
      arthaApi.getCostTrend(
        {
          from: validMonthRange.from,
          to: validMonthRange.to,
          groupBy: 'none',
        },
        { signal }
      ),
    [validMonthRange?.from, validMonthRange?.to],
    { enabled: Boolean(validMonthRange) }
  );

  const budgetsQuery = useApiQuery(
    ({ signal }) => arthaApi.listBudgets({ page: 1, limit: 100 }, { signal }),
    []
  );

  const alertsQuery = useApiQuery(
    ({ signal }) =>
      arthaApi.listAlerts(
        {
          status: alertFilters.status || undefined,
          severity: alertFilters.severity || undefined,
          page: alertFilters.page,
          limit: alertFilters.limit,
        },
        { signal }
      ),
    [alertFilters.status, alertFilters.severity, alertFilters.page, alertFilters.limit]
  );

  const evalTraceByRuleId = useMemo(() => {
    const map = new Map();
    if (!evalResult?.results) return map;
    for (const r of evalResult.results) {
      map.set(r.budgetRuleId, r);
    }
    return map;
  }, [evalResult]);

  const handleEvaluate = async () => {
    setEvaluating(true);
    setEvalError(null);
    try {
      const payload = validMonthRange ? { yearMonth } : {};
      const res = await arthaApi.evaluateBudgets(payload);
      setEvalResult(res);
      if (res.yearMonth && !yearMonth) {
        setYearMonth(res.yearMonth);
      }
      await alertsQuery.refetch();
    } catch (err) {
      setEvalError(err);
    } finally {
      setEvaluating(false);
    }
  };

  const openCreateDrawer = () => {
    setEditingRule(null);
    setRuleForm(EMPTY_FORM);
    setRuleFormError(null);
    setRuleDrawerOpen(true);
  };

  const openEditDrawer = (rule) => {
    setEditingRule(rule);
    setRuleForm({
      name: rule.name,
      scopeType: rule.scopeType,
      providerName: rule.providerName || '',
      serviceName: rule.serviceName || '',
      limitUsd: String(rule.limitUsd),
      warningThresholdPct: String(rule.warningThresholdPct),
      cooldownHours: String(rule.cooldownHours),
      isActive: Boolean(rule.isActive),
    });
    setRuleFormError(null);
    setRuleDrawerOpen(true);
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    setRuleFormError(null);

    let limitMicros;
    try {
      limitMicros = usdInputToMicros(ruleForm.limitUsd);
    } catch (err) {
      setRuleFormError({ code: 'VALIDATION_ERROR', message: err.message });
      return;
    }

    const payload = {
      name: ruleForm.name.trim(),
      scopeType: ruleForm.scopeType,
      providerName:
        ruleForm.scopeType === 'global' ? null : ruleForm.providerName.trim() || null,
      serviceName:
        ruleForm.scopeType === 'service' ? ruleForm.serviceName.trim() || null : null,
      periodType: 'monthly',
      limitMicros,
      warningThresholdPct: Number.parseInt(ruleForm.warningThresholdPct, 10),
      cooldownHours: Number.parseInt(ruleForm.cooldownHours, 10),
      isActive: Boolean(ruleForm.isActive),
    };

    setSavingRule(true);
    try {
      if (editingRule) {
        await arthaApi.updateBudget(editingRule.id, payload);
      } else {
        await arthaApi.createBudget(payload);
      }
      setRuleDrawerOpen(false);
      await budgetsQuery.refetch();
    } catch (err) {
      setRuleFormError(err);
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleActive = async (rule) => {
    setTogglingRuleId(rule.id);
    try {
      await arthaApi.updateBudget(rule.id, { isActive: !rule.isActive });
      await budgetsQuery.refetch();
    } catch (err) {
      setEvalError(err);
    } finally {
      setTogglingRuleId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingRule(true);
    try {
      await arthaApi.deleteBudget(deleteTarget.id);
      setDeleteTarget(null);
      await Promise.all([budgetsQuery.refetch(), alertsQuery.refetch()]);
    } catch (err) {
      setEvalError(err);
    } finally {
      setDeletingRule(false);
    }
  };

  const handleAlertStatus = async (alertId, status) => {
    setUpdatingAlertId(alertId);
    setAlertActionError(null);
    try {
      await arthaApi.updateAlertStatus(alertId, { status });
      await alertsQuery.refetch();
    } catch (err) {
      setAlertActionError(err);
    } finally {
      setUpdatingAlertId(null);
    }
  };

  const rules = budgetsQuery.data?.items || [];
  const alerts = alertsQuery.data?.items || [];
  const alertsPagination = alertsQuery.data?.pagination;
  const knownProviders = summaryQuery.data?.providers || [];
  const knownServices = summaryQuery.data?.services || [];

  const coverageSeries = monthCoverageQuery.data?.series || [];
  const ingestedDaysCount = coverageSeries.length;
  const showCoverageNotice =
    validMonthRange &&
    !monthCoverageQuery.loading &&
    !monthCoverageQuery.error &&
    ingestedDaysCount < validMonthRange.totalDays;

  return (
    <div className="space-y-4">
      {/* Top Bar: New Rule + Evaluate Controls */}
      <section className="bg-white border border-[#E2E8F0] rounded-md px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                Evaluation Month (UTC)
              </label>
              <input
                type="month"
                value={yearMonth}
                onChange={(e) => {
                  setYearMonthInitialized(true);
                  setYearMonth(e.target.value);
                }}
                className="h-8 px-2 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <button
              type="button"
              disabled={evaluating}
              onClick={handleEvaluate}
              className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              {evaluating ? 'Evaluating...' : 'Evaluate Budgets'}
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateDrawer}
            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            New Budget Rule
          </button>
        </div>

        {showCoverageNotice && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-[#FFFBEB] border border-[#FDE68A] rounded text-[11px] text-[#92400E]">
            <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            <span className="mono-tabular">
              Coverage: {ingestedDaysCount} of {validMonthRange.totalDays} calendar days ingested
              {ingestedDaysCount > 0
                ? ` (${coverageSeries[0].date} to ${coverageSeries[ingestedDaysCount - 1].date})`
                : ` in ${yearMonth}`}
              . Spend utilization reflects ingested days only.
            </span>
          </div>
        )}

        {evalError && <ErrorBanner error={evalError} />}

        {evalResult && (
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2 text-xs flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="font-semibold text-[#0F172A]">
              Evaluation ({evalResult.yearMonth || 'No data'}):
            </span>
            <span className="text-[#475569]">
              Rules Evaluated:{' '}
              <MetricCell className="font-semibold text-[#0F172A]">
                {evalResult.evaluatedRules}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              Created Alerts:{' '}
              <MetricCell className="font-semibold text-[#B91C1C]">
                {evalResult.createdAlerts}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              Suppressed in Cooldown:{' '}
              <MetricCell className="font-semibold text-[#92400E]">
                {evalResult.suppressedInCooldown}
              </MetricCell>
            </span>
            <span className="text-[#475569]">
              OK Rules:{' '}
              <MetricCell className="font-semibold text-[#047857]">
                {evalResult.okRules}
              </MetricCell>
            </span>
          </div>
        )}
      </section>

      {/* Budget Rules Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Budget Guardrail Rules</h2>
            <p className="text-[11px] text-[#64748B]">
              Monthly EffectiveCost ceilings with configurable warning thresholds and cooldown
              windows
            </p>
          </div>
        </div>

        {budgetsQuery.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={4} />
          </div>
        ) : budgetsQuery.error ? (
          <div className="p-4">
            <ErrorBanner error={budgetsQuery.error} onRetry={budgetsQuery.refetch} />
          </div>
        ) : rules.length === 0 ? (
          <EmptyState
            title="No budget guardrails defined"
            description="Create a global, provider, or service monthly budget rule to track utilization and generate deduplicated alerts."
            action={
              <button
                type="button"
                onClick={openCreateDrawer}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded"
              >
                New Budget Rule
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Rule Name</th>
                  <th className="text-left font-medium px-3 py-2.5">Scope</th>
                  <th className="text-right font-medium px-3 py-2.5">Monthly Limit</th>
                  <th className="text-right font-medium px-3 py-2.5">Warning</th>
                  <th className="text-right font-medium px-3 py-2.5">Cooldown</th>
                  <th className="text-left font-medium px-3 py-2.5 w-44">Latest Utilization</th>
                  <th className="text-left font-medium px-3 py-2.5">Active</th>
                  <th className="text-right font-medium px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {rules.map((rule) => {
                  const trace = evalTraceByRuleId.get(rule.id);
                  const pct = trace ? trace.utilizationPct : null;
                  const barTone =
                    pct === null
                      ? 'bg-[#CBD5E1]'
                      : pct >= 100
                        ? 'bg-[#B91C1C]'
                        : pct >= rule.warningThresholdPct
                          ? 'bg-[#D97706]'
                          : 'bg-[#0F766E]';

                  return (
                    <tr key={rule.id} className="hover:bg-[#F8FAFC] h-10">
                      <td className="px-4 py-2 font-medium text-[#0F172A]">{rule.name}</td>
                      <td className="px-3 py-2 text-[#475569]">
                        <span className="capitalize font-medium text-[#0F172A]">
                          {rule.scopeType}
                        </span>
                        {rule.providerName && (
                          <span className="text-[#64748B]">
                            {' · '}
                            {rule.providerName}
                            {rule.serviceName ? ` / ${rule.serviceName}` : ''}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="font-medium text-[#0F172A]">
                          {formatMicrosUsd(rule.limitMicros)}
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#475569]">
                          {rule.warningThresholdPct}%
                        </MetricCell>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <MetricCell className="text-[#475569]">{rule.cooldownHours}h</MetricCell>
                      </td>
                      <td className="px-3 py-2">
                        {trace ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] mono-tabular">
                              <span className="text-[#0F172A] font-medium">
                                {formatPct(trace.utilizationPct, 1)}
                              </span>
                              <span className="text-[#64748B]">
                                {formatMicrosUsd(trace.observedSpendMicros)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full bg-[#F1F5F9] rounded overflow-hidden">
                              <div
                                className={`h-full ${barTone}`}
                                style={{ width: `${Math.min(100, Math.max(0, trace.utilizationPct))}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#94A3B8]">Run Evaluate</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          disabled={togglingRuleId === rule.id}
                          onClick={() => handleToggleRuleActive(rule)}
                          className={`px-2 py-0.5 text-[11px] font-medium border rounded ${
                            rule.isActive
                              ? 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]'
                              : 'text-[#64748B] bg-[#F1F5F9] border-[#E2E8F0]'
                          }`}
                        >
                          {rule.isActive ? 'Enabled' : 'Paused'}
                        </button>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditDrawer(rule)}
                            title="Edit rule"
                            aria-label={`Edit ${rule.name}`}
                            className="p-1 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded"
                          >
                            <Edit2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(rule)}
                            title="Delete rule"
                            aria-label={`Delete ${rule.name}`}
                            className="p-1 text-[#475569] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Alert Events Ledger */}
      <section className="bg-white border border-[#E2E8F0] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Alert Events</h2>
            <p className="text-[11px] text-[#64748B]">
              Deduplicated threshold breaches; repeated triggers inside cooldown increment the
              occurrence counter
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Alert status filter"
              value={alertFilters.status}
              onChange={(e) =>
                setAlertFilters((f) => ({ ...f, status: e.target.value, page: 1 }))
              }
              className="h-7 px-2 text-xs bg-white border border-[#E2E8F0] rounded"
            >
              <option value="">All Statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
            </select>
            <select
              aria-label="Alert severity filter"
              value={alertFilters.severity}
              onChange={(e) =>
                setAlertFilters((f) => ({ ...f, severity: e.target.value, page: 1 }))
              }
              className="h-7 px-2 text-xs bg-white border border-[#E2E8F0] rounded"
            >
              <option value="">All Severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
            </select>
          </div>
        </div>

        {alertActionError && (
          <div className="p-4 border-b border-[#E2E8F0]">
            <ErrorBanner error={alertActionError} />
          </div>
        )}

        {alertsQuery.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={4} />
          </div>
        ) : alertsQuery.error ? (
          <div className="p-4">
            <ErrorBanner error={alertsQuery.error} onRetry={alertsQuery.refetch} />
          </div>
        ) : alerts.length === 0 ? (
          <EmptyState
            title="No alert events recorded"
            description="Run Evaluate Budgets above to check active monthly rules against ingested spend."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Severity</th>
                    <th className="text-left font-medium px-3 py-2.5">Rule &amp; Month</th>
                    <th className="text-right font-medium px-3 py-2.5">Observed / Limit</th>
                    <th className="text-center font-medium px-3 py-2.5">Occurrences</th>
                    <th className="text-left font-medium px-3 py-2.5">First / Last Triggered</th>
                    <th className="text-left font-medium px-3 py-2.5">Status</th>
                    <th className="text-right font-medium px-4 py-2.5">Triage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {alerts.map((al) => (
                    <tr key={al.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 align-top">
                        <StatusBadge tone={al.severity} label={al.severity} />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-medium text-[#0F172A]">
                          {al.budgetName || al.budgetRuleId}
                        </div>
                        <div className="mono-tabular text-[11px] text-[#64748B]">
                          {al.yearMonth}
                          {al.providerName ? ` · ${al.providerName}` : ''}
                          {al.serviceName ? ` / ${al.serviceName}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right align-top">
                        <div className="mono-tabular font-medium text-[#0F172A]">
                          {formatMicrosUsd(al.observedSpendMicros)} /{' '}
                          {formatMicrosUsd(al.limitMicros)}
                        </div>
                        <div className="mono-tabular text-[11px] text-[#64748B]">
                          {formatPct(al.utilizationPct, 2)} (threshold {al.thresholdPct}%)
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center align-top">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded mono-tabular ${
                            al.occurrenceCount > 1
                              ? 'text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]'
                              : 'text-[#475569] bg-[#F1F5F9] border-[#E2E8F0]'
                          }`}
                        >
                          x{al.occurrenceCount}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="mono-tabular text-[11px] text-[#475569]">
                          1st: {formatUtcTimestamp(al.firstTriggeredAt)}
                        </div>
                        <div className="mono-tabular text-[11px] text-[#64748B]">
                          Last: {formatUtcTimestamp(al.lastTriggeredAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <StatusBadge tone={al.status} label={al.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          {al.status === 'open' && (
                            <button
                              type="button"
                              disabled={updatingAlertId === al.id}
                              onClick={() => handleAlertStatus(al.id, 'acknowledged')}
                              className="px-2 py-1 text-[11px] font-medium text-[#0F766E] bg-white border border-[#99F6E4] rounded hover:bg-[#F0FDFA] disabled:opacity-50"
                            >
                              Acknowledge
                            </button>
                          )}
                          {al.status !== 'resolved' && (
                            <button
                              type="button"
                              disabled={updatingAlertId === al.id}
                              onClick={() => handleAlertStatus(al.id, 'resolved')}
                              className="px-2 py-1 text-[11px] font-medium text-[#047857] bg-white border border-[#A7F3D0] rounded hover:bg-[#ECFDF5] disabled:opacity-50"
                            >
                              Resolve
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {alertsPagination && (
              <Pagination
                page={alertsPagination.page}
                totalPages={alertsPagination.totalPages}
                total={alertsPagination.total}
                limit={alertsPagination.limit}
                onPageChange={(nextPage) => setAlertFilters((f) => ({ ...f, page: nextPage }))}
              />
            )}
          </>
        )}
      </section>

      {/* Create / Edit Rule Drawer */}
      <Drawer
        open={ruleDrawerOpen}
        onClose={() => setRuleDrawerOpen(false)}
        title={editingRule ? 'Edit Budget Rule' : 'New Budget Rule'}
        subtitle={editingRule ? `id: ${editingRule.id}` : 'Monthly EffectiveCost guardrail'}
      >
        <form onSubmit={handleSaveRule} className="space-y-4">
          {ruleFormError && <ErrorBanner error={ruleFormError} />}

          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Rule Name</label>
            <input
              type="text"
              required
              maxLength={120}
              value={ruleForm.name}
              onChange={(e) => setRuleForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g., AWS EC2 Monthly Cap"
              className="h-8 w-full px-2.5 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Scope Type</label>
            <select
              value={ruleForm.scopeType}
              onChange={(e) =>
                setRuleForm((f) => ({
                  ...f,
                  scopeType: e.target.value,
                  providerName: e.target.value === 'global' ? '' : f.providerName,
                  serviceName: e.target.value === 'service' ? f.serviceName : '',
                }))
              }
              className="h-8 w-full px-2 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
            >
              <option value="global">Global (all providers &amp; services)</option>
              <option value="provider">Provider (single cloud provider)</option>
              <option value="service">Service (single provider + service)</option>
            </select>
          </div>

          {(ruleForm.scopeType === 'provider' || ruleForm.scopeType === 'service') && (
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Provider Name
              </label>
              <input
                type="text"
                required
                list="artha-provider-suggestions"
                value={ruleForm.providerName}
                onChange={(e) => setRuleForm((f) => ({ ...f, providerName: e.target.value }))}
                placeholder="e.g., AWS or Azure"
                className="h-8 w-full px-2.5 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
              />
              <datalist id="artha-provider-suggestions">
                {knownProviders.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          )}

          {ruleForm.scopeType === 'service' && (
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Service Name
              </label>
              <input
                type="text"
                required
                list="artha-service-suggestions"
                value={ruleForm.serviceName}
                onChange={(e) => setRuleForm((f) => ({ ...f, serviceName: e.target.value }))}
                placeholder="e.g., Amazon EC2"
                className="h-8 w-full px-2.5 text-xs bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#0F766E]"
              />
              <datalist id="artha-service-suggestions">
                {knownServices.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">
              Monthly Limit (USD)
            </label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={ruleForm.limitUsd}
              onChange={(e) => setRuleForm((f) => ({ ...f, limitUsd: e.target.value }))}
              placeholder="2500.00"
              className="h-8 w-full px-2.5 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
            />
            <p className="mt-1 text-[11px] text-[#64748B]">
              Converted to exact integer micro-USD using string parsing (up to 6 decimal places).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Warning Threshold (%)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={ruleForm.warningThresholdPct}
                onChange={(e) =>
                  setRuleForm((f) => ({ ...f, warningThresholdPct: e.target.value }))
                }
                className="h-8 w-full px-2.5 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Cooldown (1–168 hrs)
              </label>
              <input
                type="number"
                min={1}
                max={168}
                required
                value={ruleForm.cooldownHours}
                onChange={(e) => setRuleForm((f) => ({ ...f, cooldownHours: e.target.value }))}
                className="h-8 w-full px-2.5 text-xs bg-white border border-[#E2E8F0] rounded mono-tabular focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#0F172A]">
            <input
              type="checkbox"
              checked={ruleForm.isActive}
              onChange={(e) => setRuleForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="rounded border-[#CBD5E1]"
            />
            Rule active during monthly evaluations
          </label>

          <div className="pt-3 border-t border-[#E2E8F0] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRuleDrawerOpen(false)}
              className="px-3 py-1.5 text-xs font-medium text-[#475569] bg-white border border-[#E2E8F0] rounded hover:bg-[#F1F5F9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRule}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded disabled:opacity-50"
            >
              {savingRule ? 'Saving...' : editingRule ? 'Save Changes' : 'Create Rule'}
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Budget Rule"
        message={
          deleteTarget
            ? `Deleting "${deleteTarget.name}" will permanently remove this budget rule and cascade-delete all associated AlertEvents.`
            : ''
        }
        confirmLabel="Delete Rule"
        busy={deletingRule}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
