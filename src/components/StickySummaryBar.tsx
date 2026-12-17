import React from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { IOURecord, OperatorUser, SheetConfig } from '../types/iou';
import { isOverdueIOU } from '../utils/iouStorage';
import { formatTaka } from '../utils/numberToWords';

interface StickySummaryBarProps {
  records: IOURecord[];
  nextIouNumber: string;
  currentUser: OperatorUser;
  googleConnected: boolean;
  sheetConfig: SheetConfig | null;
  onNavigateSummary: () => void;
  onOpenSheetModal: () => void;
}

export const StickySummaryBar: React.FC<StickySummaryBarProps> = ({
  records,
  nextIouNumber,
  currentUser,
  googleConnected,
  sheetConfig,
  onNavigateSummary,
  onOpenSheetModal,
}) => {
  const totalCount = records.length;
  const redeemedRecords = records.filter((r) => r.status === 'redeemed');
  const pendingRecords = records.filter((r) => r.status === 'pending');
  const overdueRecords = pendingRecords.filter((r) => isOverdueIOU(r));

  const totalDisbursed = records.reduce((acc, r) => acc + r.totalAmount, 0);
  const pendingAmount = pendingRecords.reduce((acc, r) => acc + r.totalAmount, 0);
  const redemptionRate =
    totalCount > 0 ? Math.round((redeemedRecords.length / totalCount) * 100) : 100;

  return (
    <div
      className="no-print sticky top-0 z-30 bg-slate-900 text-slate-100 border-b border-slate-800"
      aria-label="Live IOU Scoring and Summary Bar"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-11 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-4 text-xs whitespace-nowrap shrink-0">
          <button
            type="button"
            onClick={onOpenSheetModal}
            className="flex items-center gap-1.5 text-slate-200 hover:text-white cursor-pointer"
            title="Account & Google Sheets settings"
          >
            <span className="text-slate-400">User:</span>
            <span className="font-mono-num font-semibold text-white">{currentUser.id}</span>
          </button>

          <span className="text-slate-700" aria-hidden="true">
            |
          </span>

          <button
            type="button"
            onClick={onOpenSheetModal}
            className={`inline-flex items-center gap-1.5 font-medium cursor-pointer ${
              googleConnected && sheetConfig
                ? 'text-emerald-400 hover:text-emerald-300'
                : 'text-amber-400 hover:text-amber-300'
            }`}
            title="Manage Google Sheets sync"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>
              {googleConnected && sheetConfig
                ? `Sheet: ${sheetConfig.sheetName}`
                : 'Connect Google Sheet'}
            </span>
          </button>

          <span className="text-slate-700" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Next:</span>
            <span className="font-mono-num font-semibold text-white">{nextIouNumber}</span>
          </div>

          <span className="text-slate-700" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Disbursed:</span>
            <span className="font-mono-num font-semibold text-white">
              Tk. {formatTaka(totalDisbursed)}
            </span>
          </div>

          <span className="text-slate-700" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Pending:</span>
            <span className="font-mono-num font-semibold text-amber-400">
              Tk. {formatTaka(pendingAmount)}
            </span>
            {overdueRecords.length > 0 && (
              <span className="font-mono-num text-rose-400 font-medium">
                ({overdueRecords.length} overdue)
              </span>
            )}
          </div>
        </div>

        {/* Scoring / Redemption Progress Bar */}
        <button
          type="button"
          onClick={onNavigateSummary}
          className="flex items-center gap-3 shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded px-1.5 py-1 hover:bg-slate-800/70 transition-colors cursor-pointer"
          title="View full IOU settlement summary"
        >
          <span className="text-xs text-slate-400 whitespace-nowrap">Settlement Score</span>
          <div className="w-24 sm:w-28 h-2 bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                redemptionRate >= 75
                  ? 'bg-emerald-500'
                  : redemptionRate >= 40
                    ? 'bg-amber-500'
                    : 'bg-rose-500'
              }`}
              style={{ width: `${redemptionRate}%` }}
            />
          </div>
          <span className="font-mono-num text-xs font-semibold text-white">
            {redemptionRate}%
          </span>
        </button>
      </div>
    </div>
  );
};
