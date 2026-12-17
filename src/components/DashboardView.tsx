import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  MessageSquare,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { IOURecord, OperatorUser } from '../types/iou';
import {
  formatE164BDMobile,
  getTodayISO,
  getWorkingDaysElapsed,
  isOverdueIOU,
} from '../utils/iouStorage';
import { formatTaka } from '../utils/numberToWords';
import type { SmsDispatchFeedback } from './IOUGenerator';

interface DashboardViewProps {
  records: IOURecord[];
  currentUser: OperatorUser;
  operatorAccounts: OperatorUser[];
  selectedDashboardUserId: string;
  onSelectDashboardUser: (userId: string) => void;
  onOpenAccountModal: () => void;
  onToggleStatus: (iouNumber: string) => void;
  onDeleteRecord: (iouNumber: string) => void;
  onLoadRecordToGenerator: (record: IOURecord, autoPrint?: boolean) => void;
  onPairTwoRecordsForPrint: (firstIou: string, secondIou: string) => void;
  onImportRecords: (imported: IOURecord[]) => void;
  onNewIou: () => void;
  onClearAllRecords: () => void;
  lastStatusSmsResult?: SmsDispatchFeedback | null;
  onDismissStatusSms?: () => void;
  onOpenSmsModal?: () => void;
}

type StatusFilter = 'all' | 'pending' | 'redeemed' | 'overdue' | 'aging-0-2' | 'aging-3-5';

const DEPT_COLORS = [
  '#4F46E5', // Indigo
  '#0EA5E9', // Sky Blue
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#8B5CF6', // Violet
  '#EC4899', // Pink
  '#14B8A6', // Teal
  '#F97316', // Orange
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  records,
  currentUser,
  operatorAccounts,
  selectedDashboardUserId,
  onSelectDashboardUser,
  onOpenAccountModal,
  onToggleStatus,
  onDeleteRecord,
  onLoadRecordToGenerator,
  onPairTwoRecordsForPrint,
  onImportRecords,
  onNewIou,
  onClearAllRecords,
  lastStatusSmsResult,
  onDismissStatusSms,
  onOpenSmsModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [hoveredBarIou, setHoveredBarIou] = useState<string | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [selectedForPair, setSelectedForPair] = useState<string[]>([]);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const isAdmin = currentUser.role === 'admin';
  const effectiveDashboardUserId = isAdmin ? selectedDashboardUserId : currentUser.id;

  const accountsList = useMemo(() => {
    if (!isAdmin) return [currentUser];
    if (operatorAccounts.length > 0) return operatorAccounts;
    return [currentUser];
  }, [isAdmin, operatorAccounts, currentUser]);

  const scopedRecords = useMemo(() => {
    if (!isAdmin) {
      const meLower = currentUser.id.trim().toLowerCase();
      return records.filter((r) => (r.issuedBy || '').trim().toLowerCase() === meLower);
    }
    if (effectiveDashboardUserId === 'ALL') return records;
    const targetLower = effectiveDashboardUserId.toLowerCase();
    return records.filter((r) => (r.issuedBy || '').trim().toLowerCase() === targetLower);
  }, [isAdmin, currentUser.id, records, effectiveDashboardUserId]);

  const operatorBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        count: number;
        total: number;
        settled: number;
        pending: number;
      }
    >();

    for (const acc of accountsList) {
      map.set(acc.id.toLowerCase(), {
        id: acc.id,
        name: acc.name,
        count: 0,
        total: 0,
        settled: 0,
        pending: 0,
      });
    }

    let unassignedCount = 0;
    let unassignedTotal = 0;
    let unassignedSettled = 0;
    let unassignedPending = 0;

    for (const r of records) {
      const key = (r.issuedBy || '').trim().toLowerCase();
      const target = key ? map.get(key) : undefined;
      if (target) {
        target.count += 1;
        target.total += r.totalAmount;
        if (r.status === 'redeemed') target.settled += r.totalAmount;
        else target.pending += r.totalAmount;
      } else if (key) {
        map.set(key, {
          id: r.issuedBy || key,
          name: r.preparedBy || r.issuedBy || key,
          count: 1,
          total: r.totalAmount,
          settled: r.status === 'redeemed' ? r.totalAmount : 0,
          pending: r.status === 'pending' ? r.totalAmount : 0,
        });
      } else {
        unassignedCount += 1;
        unassignedTotal += r.totalAmount;
        if (r.status === 'redeemed') unassignedSettled += r.totalAmount;
        else unassignedPending += r.totalAmount;
      }
    }

    const rows = Array.from(map.values());
    const maxTotal = Math.max(...rows.map((r) => r.total), unassignedTotal, 1);
    return {
      rows,
      maxTotal,
      unassigned:
        unassignedCount > 0
          ? {
              count: unassignedCount,
              total: unassignedTotal,
              settled: unassignedSettled,
              pending: unassignedPending,
            }
          : null,
    };
  }, [accountsList, records]);

  const activeScopeAccount = useMemo(() => {
    if (isAdmin && effectiveDashboardUserId === 'ALL') return null;
    if (!isAdmin) return currentUser;
    return (
      accountsList.find((a) => a.id.toLowerCase() === effectiveDashboardUserId.toLowerCase()) || {
        id: effectiveDashboardUserId,
        name: effectiveDashboardUserId,
        role: 'operator' as const,
      }
    );
  }, [isAdmin, accountsList, effectiveDashboardUserId, currentUser]);

  const metrics = useMemo(() => {
    let totalAmount = 0;
    let pendingWithinLimitAmount = 0;
    let overdueAmount = 0;
    let redeemedAmount = 0;
    let pendingCount = 0;
    let redeemedCount = 0;
    let overdueCount = 0;

    for (const r of scopedRecords) {
      totalAmount += r.totalAmount;
      if (r.status === 'redeemed') {
        redeemedAmount += r.totalAmount;
        redeemedCount++;
      } else {
        pendingCount++;
        if (isOverdueIOU(r)) {
          overdueCount++;
          overdueAmount += r.totalAmount;
        } else {
          pendingWithinLimitAmount += r.totalAmount;
        }
      }
    }

    const totalPendingAmount = pendingWithinLimitAmount + overdueAmount;
    const settlementRate =
      scopedRecords.length > 0 ? Math.round((redeemedCount / scopedRecords.length) * 100) : 100;

    return {
      totalCount: scopedRecords.length,
      totalAmount,
      totalPendingAmount,
      pendingWithinLimitAmount,
      overdueAmount,
      redeemedAmount,
      pendingCount,
      redeemedCount,
      overdueCount,
      settlementRate,
    };
  }, [scopedRecords]);

  const deptBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { section: string; count: number; amount: number; redeemed: number; pending: number }
    >();
    for (const r of scopedRecords) {
      const sec = r.section || 'UNASSIGNED';
      const existing = map.get(sec) ?? {
        section: sec,
        count: 0,
        amount: 0,
        redeemed: 0,
        pending: 0,
      };
      existing.count += 1;
      existing.amount += r.totalAmount;
      if (r.status === 'redeemed') existing.redeemed += r.totalAmount;
      else existing.pending += r.totalAmount;
      map.set(sec, existing);
    }
    const list = Array.from(map.values()).sort((a, b) => b.amount - a.amount);
    const maxAmount = list.length > 0 ? Math.max(...list.map((d) => d.amount)) : 1;
    return { list, maxAmount };
  }, [scopedRecords]);

  const recentTrendBars = useMemo(() => {
    const sorted = [...scopedRecords]
      .sort((a, b) => a.iouNumber.localeCompare(b.iouNumber))
      .slice(-8);
    const maxVal = sorted.length > 0 ? Math.max(...sorted.map((r) => r.totalAmount)) : 1;
    return { items: sorted, maxVal };
  }, [scopedRecords]);

  // Cumulative Cash Flow Area/Line Series by Date
  const cumulativeSeries = useMemo(() => {
    const dateMap = new Map<string, { date: string; issued: number; settled: number }>();
    for (const r of scopedRecords) {
      const entry = dateMap.get(r.date) ?? { date: r.date, issued: 0, settled: 0 };
      entry.issued += r.totalAmount;
      if (r.status === 'redeemed') entry.settled += r.totalAmount;
      dateMap.set(r.date, entry);
    }
    const sorted = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    let cumIssued = 0;
    let cumSettled = 0;
    const points = sorted.map((d) => {
      cumIssued += d.issued;
      cumSettled += d.settled;
      return {
        date: d.date,
        dayIssued: d.issued,
        cumIssued,
        cumSettled,
      };
    });
    const maxY = points.length > 0 ? Math.max(...points.map((p) => p.cumIssued), 1) : 1;
    return { points, maxY };
  }, [scopedRecords]);

  // 5-Working-Day Aging Buckets
  const agingBuckets = useMemo(() => {
    const buckets = [
      {
        id: 'aging-0-2' as StatusFilter,
        label: '0–2 Days',
        sub: 'Fresh',
        count: 0,
        amount: 0,
        color: '#0EA5E9',
        barBg: 'bg-sky-500',
      },
      {
        id: 'aging-3-5' as StatusFilter,
        label: '3–5 Days',
        sub: 'Due Soon',
        count: 0,
        amount: 0,
        color: '#F59E0B',
        barBg: 'bg-amber-500',
      },
      {
        id: 'overdue' as StatusFilter,
        label: '> 5 Days',
        sub: 'Overdue',
        count: 0,
        amount: 0,
        color: '#F43F5E',
        barBg: 'bg-rose-500',
      },
      {
        id: 'redeemed' as StatusFilter,
        label: 'Settled',
        sub: 'Cleared',
        count: 0,
        amount: 0,
        color: '#10B981',
        barBg: 'bg-emerald-500',
      },
    ];

    for (const r of scopedRecords) {
      if (r.status === 'redeemed') {
        buckets[3].count += 1;
        buckets[3].amount += r.totalAmount;
      } else {
        const d = getWorkingDaysElapsed(r.date);
        if (d <= 2) {
          buckets[0].count += 1;
          buckets[0].amount += r.totalAmount;
        } else if (d <= 5) {
          buckets[1].count += 1;
          buckets[1].amount += r.totalAmount;
        } else {
          buckets[2].count += 1;
          buckets[2].amount += r.totalAmount;
        }
      }
    }

    const maxAmount = Math.max(...buckets.map((b) => b.amount), 1);
    return { buckets, maxAmount };
  }, [scopedRecords]);

  // Top Borrowers by Amount
  const topBorrowers = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; section: string; total: number; pending: number; count: number }
    >();
    for (const r of scopedRecords) {
      const row = map.get(r.employeeId) ?? {
        id: r.employeeId,
        name: r.employeeName,
        section: r.section,
        total: 0,
        pending: 0,
        count: 0,
      };
      row.total += r.totalAmount;
      row.count += 1;
      if (r.status === 'pending') row.pending += r.totalAmount;
      map.set(r.employeeId, row);
    }
    const list = Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
    const maxTotal = list.length > 0 ? Math.max(...list.map((b) => b.total), 1) : 1;
    return { list, maxTotal };
  }, [scopedRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRecords
      .filter((r) => {
        if (statusFilter === 'pending') return r.status === 'pending';
        if (statusFilter === 'redeemed') return r.status === 'redeemed';
        if (statusFilter === 'overdue') return isOverdueIOU(r);
        if (statusFilter === 'aging-0-2') {
          return r.status === 'pending' && getWorkingDaysElapsed(r.date) <= 2;
        }
        if (statusFilter === 'aging-3-5') {
          const d = getWorkingDaysElapsed(r.date);
          return r.status === 'pending' && d >= 3 && d <= 5;
        }
        return true;
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.iouNumber.toLowerCase().includes(q) ||
          r.employeeId.toLowerCase().includes(q) ||
          r.employeeName.toLowerCase().includes(q) ||
          r.section.toLowerCase().includes(q) ||
          (r.issuedBy || '').toLowerCase().includes(q) ||
          (r.preparedBy || '').toLowerCase().includes(q) ||
          r.items.some((it) => it.purpose.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.iouNumber.localeCompare(a.iouNumber));
  }, [scopedRecords, searchQuery, statusFilter]);

  // SVG Donut Geometry
  const donutSegments = useMemo(() => {
    const total = metrics.totalAmount;
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    if (total <= 0) {
      return {
        radius,
        circumference,
        segments: [] as Array<{
          label: string;
          amount: number;
          pct: number;
          color: string;
          dashArray: string;
          dashOffset: number;
        }>,
      };
    }

    const raw = [
      { label: 'Redeemed', amount: metrics.redeemedAmount, color: '#10B981' },
      { label: 'Pending (<= 5d)', amount: metrics.pendingWithinLimitAmount, color: '#F59E0B' },
      { label: 'Overdue (> 5d)', amount: metrics.overdueAmount, color: '#F43F5E' },
    ].filter((s) => s.amount > 0);

    let cumulativeLength = 0;
    const segments = raw.map((seg) => {
      const ratio = seg.amount / total;
      const segLength = ratio * circumference;
      const item = {
        label: seg.label,
        amount: seg.amount,
        pct: Math.round(ratio * 100),
        color: seg.color,
        dashArray: `${segLength} ${circumference - segLength}`,
        dashOffset: -cumulativeLength,
      };
      cumulativeLength += segLength;
      return item;
    });

    return { radius, circumference, segments };
  }, [metrics]);

  const togglePairSelection = (iouNumber: string) => {
    setSelectedForPair((prev) => {
      if (prev.includes(iouNumber)) return prev.filter((id) => id !== iouNumber);
      if (prev.length >= 2) return [prev[1], iouNumber];
      return [...prev, iouNumber];
    });
  };

  const handleBackupJson = () => {
    const exportRecords = isAdmin ? scopedRecords : scopedRecords;
    const blob = new Blob([JSON.stringify(exportRecords, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Nayem_IOU_Backup_${isAdmin ? effectiveDashboardUserId : currentUser.id}_${getTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) {
          onImportRecords(parsed);
          setImportNotice(`Restored ${parsed.length} IOU record(s) from backup.`);
        } else {
          setImportNotice('Invalid backup file format.');
        }
      } catch {
        setImportNotice('Could not read JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Build SVG path coordinates for cumulative area/line chart
  const chartW = 360;
  const chartH = 140;
  const padX = 16;
  const padY = 14;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const trendCoords = useMemo(() => {
    const pts = cumulativeSeries.points;
    if (pts.length === 0) return { issuedPts: '', settledPts: '', issuedArea: '', coords: [] as Array<{ x: number; yIssued: number; ySettled: number; date: string; cumIssued: number; cumSettled: number }> };

    const coords = pts.map((p, idx) => {
      const x =
        pts.length === 1 ? padX + plotW / 2 : padX + (idx / (pts.length - 1)) * plotW;
      const yIssued = padY + plotH - (p.cumIssued / cumulativeSeries.maxY) * plotH;
      const ySettled = padY + plotH - (p.cumSettled / cumulativeSeries.maxY) * plotH;
      return { x, yIssued, ySettled, ...p };
    });

    const issuedPts = coords.map((c) => `${c.x},${c.yIssued}`).join(' ');
    const settledPts = coords.map((c) => `${c.x},${c.ySettled}`).join(' ');
    const baseLineY = padY + plotH;
    const issuedArea =
      coords.length > 0
        ? `${coords[0].x},${baseLineY} ${issuedPts} ${coords[coords.length - 1].x},${baseLineY}`
        : '';

    return { issuedPts, settledPts, issuedArea, coords };
  }, [cumulativeSeries, plotH, plotW]);

  return (
    <div className="no-print max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Page Title & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {isAdmin && effectiveDashboardUserId === 'ALL'
              ? 'IOU Operations Dashboard — All Users'
              : `${activeScopeAccount?.name || effectiveDashboardUserId} — Personal Dashboard`}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isAdmin
              ? effectiveDashboardUserId === 'ALL'
                ? 'Combined cash-advance analytics across all 3 operators, 5-working-day aging compliance, and batch 2-up printing'
                : `Showing IOU analytics and vouchers issued by ${activeScopeAccount?.id} · Switch tabs below to inspect other users or combined ledger`
              : `Private workspace for ${currentUser.id} · Only you and Admin can view or modify your issued IOUs`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {selectedForPair.length === 2 && (
            <button
              type="button"
              onClick={() => onPairTwoRecordsForPrint(selectedForPair[0], selectedForPair[1])}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print 2-Up ({selectedForPair[0]} + {selectedForPair[1]})
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAccountModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Change Password
          </button>

          <button
            type="button"
            onClick={handleBackupJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Backup JSON
          </button>

          {isAdmin && (
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Restore
              <input type="file" accept=".json" onChange={handleRestoreJson} className="hidden" />
            </label>
          )}

          {scopedRecords.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-700 border border-slate-200 bg-white rounded-md hover:bg-rose-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {isAdmin ? 'Clear Ledger' : 'Clear My Ledger'}
            </button>
          )}
          {confirmClear && (
            <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-md text-xs">
              <span className="text-rose-800 font-medium">
                {isAdmin ? 'Clear all?' : 'Clear your slips?'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClearAllRecords();
                  setConfirmClear(false);
                }}
                className="font-semibold text-rose-700 underline cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onNewIou}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New IOU Slip
          </button>
        </div>
      </div>

      {/* Separate User Dashboard Switcher (Admin only) */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-lg p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600 px-1 shrink-0">
            <Users className="w-4 h-4 text-indigo-600" />
            <span className="font-semibold text-slate-800">User Dashboard View:</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-md">
            <button
              type="button"
              onClick={() => onSelectDashboardUser('ALL')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                effectiveDashboardUserId === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>All Users (Combined)</span>
              <span className="font-mono-num text-[11px] text-slate-400">({records.length})</span>
            </button>

            {accountsList.map((acc) => {
              const isSelected =
                effectiveDashboardUserId.toLowerCase() === acc.id.toLowerCase();
              const isMe = acc.id.toLowerCase() === currentUser.id.toLowerCase();
              const userCount =
                operatorBreakdown.rows.find(
                  (row) => row.id.toLowerCase() === acc.id.toLowerCase()
                )?.count ?? 0;

              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectDashboardUser(acc.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white text-indigo-700 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{isMe ? `My Dashboard (${acc.id})` : acc.id}</span>
                  <span className="font-mono-num text-[11px] text-slate-400">({userCount})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {importNotice && (
        <div className="flex items-center justify-between px-4 py-2.5 bg-indigo-50 border border-indigo-200 rounded-md text-xs text-indigo-900">
          <span>{importNotice}</span>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {lastStatusSmsResult && lastStatusSmsResult.status !== 'skipped' && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            lastStatusSmsResult.status === 'sent'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : lastStatusSmsResult.status === 'not_configured'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="min-w-0">
            <div className="font-semibold flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              {lastStatusSmsResult.status === 'sent'
                ? `Status-change SMS sent to ${lastStatusSmsResult.phone}`
                : lastStatusSmsResult.status === 'not_configured'
                  ? `Status SMS ready for ${lastStatusSmsResult.phone} (gateway API key needed for auto-send)`
                  : `Status-change SMS could not send (${lastStatusSmsResult.phone})`}
            </div>
            {lastStatusSmsResult.detail && (
              <div className="text-[11px] opacity-85 mt-0.5 truncate">
                {lastStatusSmsResult.detail}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {lastStatusSmsResult.status !== 'sent' &&
              lastStatusSmsResult.phone &&
              lastStatusSmsResult.phone !== 'N/A' && (
                <a
                  href={`sms:${
                    formatE164BDMobile(lastStatusSmsResult.phone) || lastStatusSmsResult.phone
                  }?body=${encodeURIComponent(lastStatusSmsResult.messageText)}`}
                  className="px-2.5 py-1 rounded bg-white border border-current text-[11px] font-semibold whitespace-nowrap hover:bg-slate-50"
                >
                  Open Phone SMS
                </a>
              )}
            {lastStatusSmsResult.status === 'not_configured' && onOpenSmsModal && (
              <button
                type="button"
                onClick={onOpenSmsModal}
                className="px-2.5 py-1 rounded bg-white border border-current text-[11px] font-semibold whitespace-nowrap hover:bg-slate-50 cursor-pointer"
              >
                SMS Setup
              </button>
            )}
            {onDismissStatusSms && (
              <button
                type="button"
                onClick={onDismissStatusSms}
                className="font-semibold underline whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Standard 4-Column KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">Total Issued Advances</div>
            <div className="text-2xl font-bold font-mono-num text-slate-900 mt-1.5">
              Tk. {formatTaka(metrics.totalAmount)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-num">
              {metrics.totalCount} total voucher{metrics.totalCount === 1 ? '' : 's'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Banknote className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">Pending Redemption</div>
            <div className="text-2xl font-bold font-mono-num text-amber-600 mt-1.5">
              Tk. {formatTaka(metrics.totalPendingAmount)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-num">
              {metrics.pendingCount} open advance{metrics.pendingCount === 1 ? '' : 's'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">Redeemed / Settled</div>
            <div className="text-2xl font-bold font-mono-num text-emerald-600 mt-1.5">
              Tk. {formatTaka(metrics.redeemedAmount)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-num">
              {metrics.redeemedCount} cleared · {metrics.settlementRate}% rate
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">Overdue (&gt; 5 Working Days)</div>
            <div
              className={`text-2xl font-bold font-mono-num mt-1.5 ${
                metrics.overdueCount > 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {metrics.overdueCount}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-num">
              {metrics.overdueCount > 0
                ? `Tk. ${formatTaka(metrics.overdueAmount)} due`
                : 'Within 5-day policy'}
            </div>
          </div>
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
              metrics.overdueCount > 0
                ? 'bg-rose-50 text-rose-600'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Primary Diagrams Row 1 (3 Panels) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Diagram 1: Settlement Mix Donut */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Settlement &amp; Compliance Mix</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Share of total cash disbursed by redemption status
            </p>
          </div>

          {metrics.totalAmount <= 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No IOU values recorded yet
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 py-4">
              <div className="relative w-36 h-36 shrink-0">
                <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90">
                  <circle
                    cx="72"
                    cy="72"
                    r={donutSegments.radius}
                    fill="none"
                    stroke="#F1F5F9"
                    strokeWidth="18"
                  />
                  {donutSegments.segments.map((seg) => (
                    <circle
                      key={seg.label}
                      cx="72"
                      cy="72"
                      r={donutSegments.radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="18"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      className="transition-all duration-300"
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xl font-bold font-mono-num text-slate-900">
                    {metrics.settlementRate}%
                  </span>
                  <span className="text-[10px] font-medium text-slate-500">Settled</span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2.5 text-xs">
                {[
                  {
                    label: 'Redeemed',
                    amount: metrics.redeemedAmount,
                    color: 'bg-emerald-500',
                    textColor: 'text-emerald-700',
                  },
                  {
                    label: 'Pending (<= 5d)',
                    amount: metrics.pendingWithinLimitAmount,
                    color: 'bg-amber-500',
                    textColor: 'text-amber-700',
                  },
                  {
                    label: 'Overdue (> 5d)',
                    amount: metrics.overdueAmount,
                    color: 'bg-rose-500',
                    textColor: 'text-rose-700',
                  },
                ].map((item) => {
                  const pct =
                    metrics.totalAmount > 0
                      ? Math.round((item.amount / metrics.totalAmount) * 100)
                      : 0;
                  return (
                    <div key={item.label} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${item.color}`} />
                        <span className="text-slate-700 truncate">{item.label}</span>
                      </div>
                      <div className="font-mono-num text-right shrink-0">
                        <span className={`font-semibold ${item.textColor}`}>
                          Tk. {formatTaka(item.amount)}
                        </span>
                        <span className="text-slate-400 ml-1">({pct}%)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Diagram 2: Cumulative Disbursed vs Settled Trend Area Graph */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="border-b border-slate-100 pb-3 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Cumulative Cash Flow Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Disbursed vs. settled trajectory across dates
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-[10px] text-slate-500 shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-indigo-500" />
                Issued
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-emerald-500" />
                Settled
              </span>
            </div>
          </div>

          {trendCoords.coords.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Issue IOUs to track cumulative cash flow
            </div>
          ) : (
            <div className="pt-4 space-y-2">
              <div className="relative">
                <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-36 overflow-visible">
                  <defs>
                    <linearGradient id="issuedAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366F1" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#6366F1" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Grid Lines */}
                  {[0.25, 0.5, 0.75, 1].map((step) => {
                    const y = padY + plotH - step * plotH;
                    return (
                      <line
                        key={step}
                        x1={padX}
                        x2={chartW - padX}
                        y1={y}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                    );
                  })}

                  {/* Baseline */}
                  <line
                    x1={padX}
                    x2={chartW - padX}
                    y1={padY + plotH}
                    y2={padY + plotH}
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />

                  {trendCoords.coords.length > 1 && (
                    <>
                      <polygon points={trendCoords.issuedArea} fill="url(#issuedAreaGrad)" />
                      <polyline
                        fill="none"
                        stroke="#4F46E5"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={trendCoords.issuedPts}
                      />
                      <polyline
                        fill="none"
                        stroke="#10B981"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={trendCoords.settledPts}
                      />
                    </>
                  )}

                  {trendCoords.coords.map((pt, idx) => (
                    <g
                      key={pt.date}
                      onMouseEnter={() => setHoveredTrendIdx(idx)}
                      onMouseLeave={() => setHoveredTrendIdx(null)}
                      className="cursor-pointer"
                    >
                      <circle cx={pt.x} cy={pt.yIssued} r="4.5" fill="#4F46E5" stroke="#fff" strokeWidth="1.5" />
                      <circle cx={pt.x} cy={pt.ySettled} r="4.5" fill="#10B981" stroke="#fff" strokeWidth="1.5" />
                    </g>
                  ))}
                </svg>

                {hoveredTrendIdx !== null && trendCoords.coords[hoveredTrendIdx] && (
                  <div className="mt-1 px-2.5 py-1.5 bg-slate-900 text-white rounded text-[11px] font-mono-num flex items-center justify-between">
                    <span>{trendCoords.coords[hoveredTrendIdx].date}</span>
                    <span>
                      Issued Tk. {formatTaka(trendCoords.coords[hoveredTrendIdx].cumIssued)} · Settled Tk.{' '}
                      {formatTaka(trendCoords.coords[hoveredTrendIdx].cumSettled)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-400 px-2">
                <span>{trendCoords.coords[0]?.date}</span>
                <span>
                  {trendCoords.coords.length > 1
                    ? trendCoords.coords[trendCoords.coords.length - 1]?.date
                    : 'Single Day'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Diagram 3: Voucher Amount Column Bar Diagram */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="border-b border-slate-100 pb-3 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent IOU Amount Diagram</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Latest {recentTrendBars.items.length} slips by value &amp; state
              </p>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-slate-500 shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-emerald-500" />
                Settled
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-indigo-500" />
                Open
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-rose-500" />
                Due
              </span>
            </div>
          </div>

          {recentTrendBars.items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Issue IOUs to view voucher bar diagram
            </div>
          ) : (
            <div className="pt-5 pb-1">
              <div className="h-36 flex items-end justify-between gap-2 border-b border-slate-200 pb-2 px-1">
                {recentTrendBars.items.map((rec) => {
                  const pct = Math.max(10, Math.round((rec.totalAmount / recentTrendBars.maxVal) * 100));
                  const overdue = isOverdueIOU(rec);
                  const barColor =
                    rec.status === 'redeemed'
                      ? 'bg-emerald-500 hover:bg-emerald-600'
                      : overdue
                        ? 'bg-rose-500 hover:bg-rose-600'
                        : 'bg-indigo-500 hover:bg-indigo-600';
                  const isHovered = hoveredBarIou === rec.iouNumber;

                  return (
                    <div
                      key={rec.iouNumber}
                      onMouseEnter={() => setHoveredBarIou(rec.iouNumber)}
                      onMouseLeave={() => setHoveredBarIou(null)}
                      onClick={() => onLoadRecordToGenerator(rec, false)}
                      className="flex-1 h-full flex flex-col items-center justify-end relative cursor-pointer"
                      title={`Click to load ${rec.iouNumber} (${rec.employeeName})`}
                    >
                      {isHovered && (
                        <div className="absolute -top-8 z-20 px-2 py-1 bg-slate-900 text-white text-[10px] font-mono-num rounded whitespace-nowrap shadow-md pointer-events-none">
                          Tk. {formatTaka(rec.totalAmount)}
                        </div>
                      )}
                      <div className="text-[10px] font-mono-num text-slate-500 mb-1 truncate max-w-full">
                        {rec.totalAmount >= 1000
                          ? `${(rec.totalAmount / 1000).toFixed(1)}k`
                          : rec.totalAmount}
                      </div>
                      <div
                        className={`w-full max-w-[34px] rounded-t-md transition-all duration-200 ${barColor}`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 px-1">
                {recentTrendBars.items.map((rec) => (
                  <div
                    key={rec.iouNumber}
                    className="flex-1 text-center text-[10px] font-mono-num text-slate-500 truncate"
                    title={rec.iouNumber}
                  >
                    #{rec.iouNumber.replace('IOU-00', '')}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Secondary Diagrams Row 2 (3 Panels: Aging Buckets + Department Bars + Top Borrowers) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Diagram 4: Interactive 5-Day Aging & Policy Histogram */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">5-Day Policy Aging Breakdown</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any bucket to filter the register below
            </p>
          </div>

          <div className="space-y-3">
            {agingBuckets.buckets.map((bucket) => {
              const widthPct =
                bucket.amount > 0
                  ? Math.max(8, Math.round((bucket.amount / agingBuckets.maxAmount) * 100))
                  : 0;
              const isSelected = statusFilter === bucket.id;
              return (
                <button
                  key={bucket.id}
                  type="button"
                  onClick={() => setStatusFilter(isSelected ? 'all' : bucket.id)}
                  className={`w-full text-left p-2 rounded-md border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-baseline justify-between text-xs gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: bucket.color }}
                      />
                      <span className="font-semibold text-slate-800">{bucket.label}</span>
                      <span className="text-[11px] text-slate-400">· {bucket.sub}</span>
                    </div>
                    <span className="font-mono-num text-slate-900 font-semibold">
                      Tk. {formatTaka(bucket.amount)} ({bucket.count})
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${bucket.barBg}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Diagram 5: Department Disbursement Breakdown */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Department Disbursement Diagram</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Color-indexed IOU volume by factory section
            </p>
          </div>

          {deptBreakdown.list.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Department metrics will appear once IOUs are issued
            </div>
          ) : (
            <div className="space-y-3">
              {deptBreakdown.list.slice(0, 6).map((dept, idx) => {
                const widthPct = Math.max(8, Math.round((dept.amount / deptBreakdown.maxAmount) * 100));
                const color = DEPT_COLORS[idx % DEPT_COLORS.length];
                return (
                  <div key={dept.section} className="space-y-1">
                    <div className="flex items-baseline justify-between text-xs gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-medium text-slate-800 truncate">{dept.section}</span>
                      </div>
                      <span className="font-mono-num text-slate-900 font-semibold shrink-0">
                        Tk. {formatTaka(dept.amount)} · {dept.count}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${widthPct}%`, backgroundColor: color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Diagram 6: Top Advance Holders */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Top Advance Holders</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Employees ranked by cumulative IOU value
            </p>
          </div>

          {topBorrowers.list.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No borrower data yet
            </div>
          ) : (
            <div className="space-y-3">
              {topBorrowers.list.map((b, idx) => {
                const totalPct = Math.max(10, Math.round((b.total / topBorrowers.maxTotal) * 100));
                const settledRatio = b.total > 0 ? ((b.total - b.pending) / b.total) * 100 : 100;
                return (
                  <div key={b.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-mono-num text-slate-400 mr-1.5">0{idx + 1}.</span>
                        <span className="font-semibold text-slate-800 truncate">{b.name}</span>
                      </div>
                      <span className="font-mono-num font-semibold text-slate-900 shrink-0">
                        Tk. {formatTaka(b.total)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-400 rounded-full flex overflow-hidden"
                          style={{ width: `${totalPct}%` }}
                        >
                          <div
                            className="h-full bg-emerald-500"
                            style={{ width: `${settledRatio}%` }}
                          />
                        </div>
                      </div>
                      <span className="text-[10px] font-mono-num text-slate-500 shrink-0">
                        {b.pending > 0 ? `Tk. ${formatTaka(b.pending)} open` : 'All settled'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 3-User Operator Activity Breakdown (Admin Combined View only) */}
      {isAdmin && effectiveDashboardUserId === 'ALL' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Operator Activity Comparison (3 Users)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any user card to open their separate dashboard
              </p>
            </div>
            {operatorBreakdown.unassigned && (
              <div className="text-[11px] font-mono-num text-slate-500">
                Pre-login legacy records: {operatorBreakdown.unassigned.count} (Tk.{' '}
                {formatTaka(operatorBreakdown.unassigned.total)})
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {operatorBreakdown.rows.map((op, idx) => {
              const barPct =
                op.total > 0
                  ? Math.max(8, Math.round((op.total / operatorBreakdown.maxTotal) * 100))
                  : 0;
              const color = DEPT_COLORS[idx % DEPT_COLORS.length];
              const isCurrent = op.id.toLowerCase() === currentUser.id.toLowerCase();

              return (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => onSelectDashboardUser(op.id)}
                  className="text-left p-4 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-slate-50/70 transition-colors space-y-2.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {op.name} {isCurrent ? '(You)' : ''}
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-500">{op.id}</div>
                    </div>
                    <span className="font-mono-num text-xs font-semibold text-indigo-700 shrink-0">
                      {op.count} IOU{op.count === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${barPct}%`, backgroundColor: color }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono-num">
                    <span className="text-slate-700 font-semibold">
                      Total: Tk. {formatTaka(op.total)}
                    </span>
                    <span className="text-amber-700">
                      Pending: Tk. {formatTaka(op.pending)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Full-Width Standard Issued IOU Register */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Issued IOU Register</h2>
            <p className="text-[11px] text-slate-500">
              Select any 2 slips to print together on one A4 page, or settle/reprint individual vouchers
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search IOU no, ID, name, purpose..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md text-xs shrink-0">
              {(['all', 'pending', 'redeemed', 'overdue'] as StatusFilter[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 rounded font-medium capitalize transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {scopedRecords.length === 0
                ? isAdmin && effectiveDashboardUserId === 'ALL'
                  ? 'No IOU vouchers issued yet'
                  : `No IOU vouchers issued by ${effectiveDashboardUserId} yet`
                : 'No matching IOU records found'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {scopedRecords.length === 0
                ? isAdmin
                  ? 'Create an IOU slip in the Generator by typing an employee ID, or switch to All Users.'
                  : 'Create your first IOU slip in the Generator by typing an employee ID.'
                : 'Try clearing the search query or switching the status filter.'}
            </p>
            {scopedRecords.length === 0 && (
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onNewIou}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-md hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create IOU Slip
                </button>
                {isAdmin && effectiveDashboardUserId !== 'ALL' && records.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectDashboardUser('ALL')}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    View All Users ({records.length})
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-3 w-10 text-center">2-Up</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">IOU No.</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3">Employee &amp; Section</th>
                  <th className="py-2.5 px-3">Purpose of Fund</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Prepared By</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">5-Day Policy</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((rec) => {
                  const overdue = isOverdueIOU(rec);
                  const daysElapsed = getWorkingDaysElapsed(rec.date);
                  const policyPct =
                    rec.status === 'redeemed'
                      ? 100
                      : Math.min(100, Math.round((daysElapsed / 5) * 100));
                  const isPicked = selectedForPair.includes(rec.iouNumber);

                  return (
                    <tr
                      key={rec.iouNumber}
                      className={`transition-colors ${
                        isPicked ? 'bg-indigo-50/60' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isPicked}
                          onChange={() => togglePairSelection(rec.iouNumber)}
                          aria-label={`Select ${rec.iouNumber} for 2-up print`}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono-num font-semibold text-indigo-700 whitespace-nowrap">
                        {rec.iouNumber}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-slate-600 whitespace-nowrap">
                        {rec.date}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{rec.employeeName}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono-num">{rec.employeeId}</span> · {rec.section}
                          {rec.employeeMobile ? (
                            <span className="font-mono-num text-slate-400">
                              {' '}
                              · {rec.employeeMobile}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 max-w-[260px]">
                        <div
                          className="truncate text-slate-700"
                          title={rec.items.map((i) => i.purpose).join('; ')}
                        >
                          {rec.items[0]?.purpose || '—'}
                        </div>
                        {rec.items.length > 1 && (
                          <div className="text-[11px] text-slate-400">
                            +{rec.items.length - 1} more item{rec.items.length - 1 > 1 ? 's' : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-slate-700 font-medium">
                          {rec.preparedBy || rec.issuedBy || 'Legacy / Unassigned'}
                        </div>
                        {rec.issuedBy && rec.preparedBy && rec.preparedBy !== rec.issuedBy && (
                          <div className="text-[10px] font-mono-num text-slate-400">
                            Account: {rec.issuedBy}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        Tk. {formatTaka(rec.totalAmount)}
                      </td>
                      <td className="py-2.5 px-3 w-32">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                rec.status === 'redeemed'
                                  ? 'bg-emerald-500'
                                  : overdue
                                    ? 'bg-rose-500'
                                    : 'bg-amber-500'
                              }`}
                              style={{ width: `${policyPct}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-[11px] text-slate-500">
                            {rec.status === 'redeemed' ? 'Done' : `${daysElapsed}/5d`}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {rec.status === 'redeemed' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Redeemed
                          </span>
                        ) : overdue ? (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Overdue
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            Pending
                          </span>
                        )}
                        {rec.smsStatus && rec.smsStatus !== 'skipped' && (
                          <div
                            className={`text-[10px] mt-0.5 ${
                              rec.smsStatus === 'sent'
                                ? 'text-emerald-600'
                                : rec.smsStatus === 'not_configured'
                                  ? 'text-amber-600'
                                  : 'text-rose-600'
                            }`}
                            title={rec.smsNote || undefined}
                          >
                            {rec.smsStatus === 'sent'
                              ? 'SMS sent'
                              : rec.smsStatus === 'not_configured'
                                ? 'SMS awaiting key'
                                : 'SMS failed'}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleStatus(rec.iouNumber)}
                            title={
                              rec.status === 'redeemed'
                                ? 'Reopen as Pending'
                                : 'Mark as Redeemed'
                            }
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 border border-slate-200 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            {rec.status === 'redeemed' ? (
                              <span className="inline-flex items-center gap-1">
                                <RotateCcw className="w-3 h-3" />
                                Reopen
                              </span>
                            ) : (
                              'Settle'
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadRecordToGenerator(rec, true)}
                            title="Load and print IOU slip"
                            className="p-1.5 text-slate-600 hover:text-indigo-700 border border-slate-200 rounded hover:bg-indigo-50 transition-colors cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRecord(rec.iouNumber)}
                            title="Delete IOU record"
                            className="p-1.5 text-slate-400 hover:text-rose-600 border border-slate-200 rounded hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
      </div>
    </div>
  );
};
