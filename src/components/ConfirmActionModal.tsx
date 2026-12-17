import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => Promise<void> | void;
}

interface ConfirmActionModalProps {
  confirmation: PendingConfirmation | null;
  busy?: boolean;
  onCancel: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  confirmation,
  busy = false,
  onCancel,
}) => {
  if (!confirmation) return null;

  const isDanger = confirmation.variant === 'danger';

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${isDanger ? 'text-rose-600' : 'text-amber-600'}`}
            />
            <h3 className="text-sm font-bold text-slate-900">{confirmation.title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 text-xs text-slate-600 leading-relaxed">
          {confirmation.description}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => confirmation.onConfirm()}
            className={`px-4 py-2 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-50 ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {busy ? 'Updating Google Sheet...' : confirmation.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
