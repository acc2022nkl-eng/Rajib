import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { IOURecord, OperatorUser } from '../types/iou';
import { getTodayISO, getWorkingDaysElapsed, isOverdueIOU } from '../utils/iouStorage';
import { formatTaka } from '../utils/numberToWords';

interface SummaryViewProps {
  records: IOURecord[];
  currentUser?: OperatorUser;
}

export const SummaryView: React.FC<SummaryViewProps> = ({ records, currentUser }) => {
  const isAdmin = currentUser?.role === 'admin';
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (fromDate && r.date < fromDate) return false;
      if (toDate && r.date > toDate) return false;
      return true;
    });
  }, [records, fromDate, toDate]);

  const totals = useMemo(() => {
    let gross = 0;
    let redeemed = 0;
    let pending = 0;
    let overdue = 0;
    let redeemedCount = 0;

    for (const r of filtered) {
      gross += r.totalAmount;
      if (r.status === 'redeemed') {
        redeemed += r.totalAmount;
        redeemedCount++;
      } else {
        pending += r.totalAmount;
        if (isOverdueIOU(r)) overdue += r.totalAmount;
      }
    }

    const score = filtered.length > 0 ? Math.round((redeemedCount / filtered.length) * 100) : 100;
    return { gross, redeemed, pending, overdue, redeemedCount, count: filtered.length, score };
  }, [filtered]);

  const byDepartment = useMemo(() => {
    const map = new Map<
      string,
      {
        section: string;
        slips: number;
        total: number;
        redeemed: number;
        pending: number;
        redeemedCount: number;
      }
    >();

    for (const r of filtered) {
      const sec = r.section || 'UNASSIGNED';
      const row = map.get(sec) ?? {
        section: sec,
        slips: 0,
        total: 0,
        redeemed: 0,
        pending: 0,
        redeemedCount: 0,
      };
      row.slips += 1;
      row.total += r.totalAmount;
      if (r.status === 'redeemed') {
        row.redeemed += r.totalAmount;
        row.redeemedCount += 1;
      } else {
        row.pending += r.totalAmount;
      }
      map.set(sec, row);
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filtered]);

  const byEmployee = useMemo(() => {
    const map = new Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        section: string;
        position: string;
        slips: number;
        total: number;
        pending: number;
        maxOpenDays: number;
      }
    >();

    for (const r of filtered) {
      const row = map.get(r.employeeId) ?? {
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        section: r.section,
        position: r.position,
        slips: 0,
        total: 0,
        pending: 0,
        maxOpenDays: 0,
      };
      row.slips += 1;
      row.total += r.totalAmount;
      if (r.status === 'pending') {
        row.pending += r.totalAmount;
        row.maxOpenDays = Math.max(row.maxOpenDays, getWorkingDaysElapsed(r.date));
      }
      map.set(r.employeeId, row);
    }

    return Array.from(map.values()).sort((a, b) => b.pending - a.pending || b.total - a.total);
  }, [filtered]);

  const applyQuickPreset = (preset: 'all' | 'today' | 'month') => {
    const today = getTodayISO();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
    } else {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'IOU No',
      'Date',
      'Employee ID',
      'Employee Name',
      'Position',
      'Section',
      'Purpose of Fund',
      'Total Amount (Tk.)',
      'Amount In Words',
      'Status',
      'Redeemed Date',
    ];
    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = filtered.map((r) => [
      r.iouNumber,
      r.date,
      r.employeeId,
      r.employeeName,
      r.position,
      r.section,
      r.items.map((it) => `${it.sl}. ${it.purpose} (Tk. ${it.amount})`).join(' | '),
      r.totalAmount,
      r.amountInWords,
      r.status,
      r.redeemedDate ?? '',
    ]);

    const csv = [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join(
      '\n'
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Nayem_Knit_Wear_IOU_Summary_${getTodayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Controls */}
      <div className="no-print rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 text-white p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            IOU Summary &amp; Accounts Report
          </h1>
          <p className="text-xs text-indigo-100/85 mt-1">
            {currentUser && !isAdmin
              ? `Private IOU summary for ${currentUser.name} (${currentUser.id}) · Only your own vouchers are included`
              : 'Section-wise and employee-wise advance reconciliation for Nayem Knit Wear Ltd.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-white/10 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => applyQuickPreset('all')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                !fromDate && !toDate
                  ? 'bg-indigo-500 text-white shadow-xs'
                  : 'text-indigo-100 hover:bg-white/10'
              }`}
            >
              All Time
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('month')}
              className="px-2.5 py-1 rounded-md font-medium text-indigo-100 hover:bg-white/10 cursor-pointer transition-colors"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('today')}
              className="px-2.5 py-1 rounded-md font-medium text-indigo-100 hover:bg-white/10 cursor-pointer transition-colors"
            >
              Today
            </button>
          </div>

          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono-num bg-white text-slate-900 border border-slate-200 rounded-md"
          />
          <span className="text-xs text-indigo-200">to</span>
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono-num bg-white text-slate-900 border border-slate-200 rounded-md"
          />

          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-100 bg-white/10 border border-white/20 rounded-md hover:bg-white/20 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-gradient-to-r from-emerald-400 to-teal-300 rounded-md hover:from-emerald-300 hover:to-teal-200 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Summary
          </button>
        </div>
      </div>

      {/* Printable Report Header */}
      <div className="print-only-container space-y-6">
        <div className="hidden print:block border-b-2 border-black pb-3 mb-4">
          <div className="grid grid-cols-[72px_1fr_72px] items-center gap-2">
            <img
              src="/assets/company-logo.png"
              alt="Nayem Knit Wear Ltd. Logo"
              referrerPolicy="no-referrer"
              className="h-10 w-auto object-contain"
            />
            <div className="text-center">
              <h2 className="text-xl font-bold text-black">Nayem Knit Wear Ltd.</h2>
              <p className="text-xs text-black">
                Address: 42 &amp; 44, Boro Rangamatia, Ashulia, Savar, Dhaka-1341
              </p>
            </div>
            <div aria-hidden="true" />
          </div>
          <p className="text-sm font-bold mt-2 text-center">
            IOU Summary Report ({fromDate || 'All Time'} — {toDate || getTodayISO()})
          </p>
          {currentUser && !isAdmin && (
            <p className="text-xs text-center mt-0.5">
              Account Scope: {currentUser.name} ({currentUser.id})
            </p>
          )}
        </div>

        {/* Summary Totals Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-gradient-to-br from-white to-slate-50 border border-slate-200 border-t-2 border-t-slate-600 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-semibold text-slate-600">Total Vouchers</div>
            <div className="text-xl font-bold font-mono-num text-slate-900 mt-1">{totals.count}</div>
          </div>
          <div className="bg-gradient-to-br from-white to-indigo-50/70 border border-indigo-200/75 border-t-2 border-t-indigo-600 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-semibold text-indigo-900/80">Gross Disbursed</div>
            <div className="text-xl font-bold font-mono-num text-indigo-950 mt-1">
              Tk. {formatTaka(totals.gross)}
            </div>
          </div>
          <div className="bg-gradient-to-br from-white to-emerald-50/70 border border-emerald-200/75 border-t-2 border-t-emerald-500 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-semibold text-emerald-900/80">Settled / Redeemed</div>
            <div className="text-xl font-bold font-mono-num text-emerald-600 mt-1">
              Tk. {formatTaka(totals.redeemed)}
            </div>
          </div>
          <div className="bg-gradient-to-br from-white to-amber-50/70 border border-amber-200/75 border-t-2 border-t-amber-500 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-semibold text-amber-900/80">Outstanding Pending</div>
            <div className="text-xl font-bold font-mono-num text-amber-600 mt-1">
              Tk. {formatTaka(totals.pending)}
            </div>
          </div>
          <div className="bg-gradient-to-br from-white to-sky-50/70 border border-sky-200/75 border-t-2 border-t-sky-500 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-semibold text-sky-900/80">Settlement Score</div>
            <div className="text-xl font-bold font-mono-num text-sky-700 mt-1">
              {totals.score}%
            </div>
          </div>
        </div>

        {/* Department-Wise Summary Table */}
        <div className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-gradient-to-r from-white to-indigo-50/50">
            <h2 className="text-sm font-bold text-slate-900">Department-Wise IOU Summary</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gradient-to-r from-slate-800 via-indigo-950 to-slate-800 text-slate-100 font-semibold print:bg-slate-100 print:text-black">
                  <th className="py-3 px-4">Section / Department</th>
                  <th className="py-3 px-4 text-right">Slips</th>
                  <th className="py-3 px-4 text-right">Total Disbursed</th>
                  <th className="py-3 px-4 text-right">Redeemed</th>
                  <th className="py-3 px-4 text-right">Pending Balance</th>
                  <th className="py-3 px-4 text-right">Settlement %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byDepartment.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No IOU records in the selected period.
                    </td>
                  </tr>
                ) : (
                  byDepartment.map((d) => {
                    const rate = Math.round((d.redeemedCount / d.slips) * 100);
                    return (
                      <tr key={d.section} className="even:bg-slate-50/55 hover:bg-indigo-50/40 transition-colors">
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{d.section}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num">{d.slips}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                          Tk. {formatTaka(d.total)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-emerald-700">
                          Tk. {formatTaka(d.redeemed)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-amber-700">
                          Tk. {formatTaka(d.pending)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-medium">
                          {rate}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Employee-Wise Summary Table */}
        <div className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-gradient-to-r from-white to-indigo-50/50">
            <h2 className="text-sm font-bold text-slate-900">Employee-Wise Advance Summary</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gradient-to-r from-slate-800 via-indigo-950 to-slate-800 text-slate-100 font-semibold print:bg-slate-100 print:text-black">
                  <th className="py-3 px-4">ID No.</th>
                  <th className="py-3 px-4">Employee Name</th>
                  <th className="py-3 px-4">Section</th>
                  <th className="py-3 px-4 text-right">Slips</th>
                  <th className="py-3 px-4 text-right">Total Drawn</th>
                  <th className="py-3 px-4 text-right">Pending Balance</th>
                  <th className="py-3 px-4 text-right">Max Open Working Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byEmployee.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No employee IOU summary available.
                    </td>
                  </tr>
                ) : (
                  byEmployee.map((e) => (
                    <tr key={e.employeeId} className="even:bg-slate-50/55 hover:bg-indigo-50/40 transition-colors">
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                        {e.employeeId}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{e.employeeName}</div>
                        <div className="text-[11px] text-slate-500">{e.position}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{e.section}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{e.slips}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                        Tk. {formatTaka(e.total)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num font-semibold ${
                          e.pending > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        Tk. {formatTaka(e.pending)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num ${
                          e.maxOpenDays > 5 ? 'text-rose-700 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        {e.pending > 0 ? `${e.maxOpenDays} days` : 'Cleared'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
