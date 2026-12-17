import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  MessageSquare,
  RefreshCw,
  X,
} from 'lucide-react';
import type { OperatorUser, SheetConfig } from '../types/iou';

interface WorkspaceSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: OperatorUser;
  authToken: string;
  googleConnected: boolean;
  googleEmail: string | null;
  sheetConfig: SheetConfig | null;
  isSyncing: boolean;
  sheetError: string | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onCreateNewSheet: () => Promise<void>;
  onConnectExistingSheet: (urlOrId: string) => Promise<void>;
  onSyncFromSheet: () => Promise<void>;
  onRequestPushToSheet: () => void;
  onOperatorLogout: () => void;
  onAccountsUpdated?: (users: OperatorUser[]) => void;
}

export const WorkspaceSheetModal: React.FC<WorkspaceSheetModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  authToken,
  googleConnected,
  googleEmail,
  sheetConfig,
  isSyncing,
  sheetError,
  onGoogleSignIn,
  onGoogleSignOut,
  onCreateNewSheet,
  onConnectExistingSheet,
  onSyncFromSheet,
  onRequestPushToSheet,
  onOperatorLogout,
  onAccountsUpdated,
}) => {
  const [existingInput, setExistingInput] = useState('');
  const [accounts, setAccounts] = useState<OperatorUser[]>([]);
  const [envManaged, setEnvManaged] = useState(false);
  const [editingUserId, setEditingUserId] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [adminMsg, setAdminMsg] = useState<string | null>(null);

  // Self-service password change state (available to all 3 users)
  const [currentPassword, setCurrentPassword] = useState('');
  const [selfNewPassword, setSelfNewPassword] = useState('');
  const [confirmSelfPassword, setConfirmSelfPassword] = useState('');
  const [selfPassMsg, setSelfPassMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [selfPassBusy, setSelfPassBusy] = useState(false);

  // SMS Gateway status & logs
  const [smsStatus, setSmsStatus] = useState<{
    configured: boolean;
    provider: string | null;
    senderId: string | null;
  }>({ configured: false, provider: null, senderId: null });
  const [smsLogs, setSmsLogs] = useState<
    Array<{
      id: string;
      iouNumber: string;
      phone: string;
      eventType: string;
      status: string;
      detail: string;
      createdAt: string;
    }>
  >([]);

  useEffect(() => {
    if (!isOpen) return;
    setSelfPassMsg(null);
    setAdminMsg(null);
    fetch('/api/auth/users', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.users)) {
          setAccounts(data.users);
          setEnvManaged(Boolean(data.envManaged));
          onAccountsUpdated?.(data.users);
        }
      })
      .catch(() => {
        // ignore
      });

    fetch('/api/sms/status', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.configured === 'boolean') {
          setSmsStatus(data);
        }
      })
      .catch(() => {
        // ignore
      });

    fetch('/api/sms/logs', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.logs)) {
          setSmsLogs(data.logs.slice(0, 8));
        }
      })
      .catch(() => {
        // ignore
      });
  }, [isOpen, authToken, onAccountsUpdated]);

  if (!isOpen) return null;

  const handleSelfChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSelfPassMsg(null);
    if (!currentPassword) {
      setSelfPassMsg({ type: 'error', text: 'Please enter your current password.' });
      return;
    }
    if (selfNewPassword.length < 6) {
      setSelfPassMsg({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (selfNewPassword !== confirmSelfPassword) {
      setSelfPassMsg({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setSelfPassBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          currentPassword,
          newPassword: selfNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSelfPassMsg({
          type: 'error',
          text: data.error || 'Could not update password.',
        });
        return;
      }
      setCurrentPassword('');
      setSelfNewPassword('');
      setConfirmSelfPassword('');
      setSelfPassMsg({
        type: 'success',
        text: data.message || `Password updated for ${currentUser.id}.`,
      });
    } catch {
      setSelfPassMsg({ type: 'error', text: 'Network error while updating password.' });
    } finally {
      setSelfPassBusy(false);
    }
  };

  const handleAdminUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId) return;
    setAdminMsg(null);
    const res = await fetch('/api/auth/update-user', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        targetId: editingUserId,
        newName: newName.trim() || undefined,
        newPassword: newPassword || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAdminMsg(data.error || 'Could not update account.');
      return;
    }
    if (Array.isArray(data.users)) {
      setAccounts(data.users);
      onAccountsUpdated?.(data.users);
    }
    setNewName('');
    setNewPassword('');
    setAdminMsg(`Updated credentials for ${editingUserId}.`);
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Google Sheets Sync &amp; Operator Accounts
            </h2>
            <p className="text-xs text-slate-500">
              Signed in as <span className="font-mono-num font-semibold">{currentUser.id}</span> (
              {currentUser.name})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-800 rounded hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {/* Google Sheets Connection Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                Google Sheets Storage
              </div>
              {googleConnected ? (
                <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected ({googleEmail || 'Google Account'})
                </span>
              ) : (
                <span className="text-xs text-amber-700">Not connected</span>
              )}
            </div>

            {sheetError && (
              <div className="flex items-center gap-2 px-3 py-2 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{sheetError}</span>
              </div>
            )}

            {!googleConnected ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <p className="text-xs text-slate-600">
                  {currentUser.role === 'admin'
                    ? 'Connect your Google account so all issued and settled IOUs across your team sync with your Google Sheet.'
                    : 'Optionally sign in with Google so the IOUs you issue are appended directly to your Admin-configured spreadsheet. You cannot view other users’ rows.'}
                </p>

                {/* Official Google Sign-In Button */}
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  className="inline-flex items-center gap-3 px-4 py-2 bg-white border border-slate-300 rounded shadow-xs hover:bg-slate-50 text-xs font-medium text-slate-800 transition-colors cursor-pointer"
                >
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="w-4 h-4 shrink-0"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>Sign in with Google</span>
                </button>
              </div>
            ) : currentUser.role !== 'admin' ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2.5 text-xs text-slate-600">
                <div className="font-semibold text-slate-900">
                  {sheetConfig
                    ? `Write-only row sync active (${sheetConfig.sheetName})`
                    : 'Waiting for Admin to configure the Google Sheet'}
                </div>
                <p>
                  For data privacy, only Admin can open the shared spreadsheet, pull rows, or
                  modify sheet configuration. Your own issued and updated IOUs are saved securely
                  under your account.
                </p>
                <button
                  type="button"
                  onClick={onGoogleSignOut}
                  className="text-xs text-slate-500 hover:text-rose-700 underline cursor-pointer"
                >
                  Disconnect Google
                </button>
              </div>
            ) : (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                {sheetConfig ? (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 rounded p-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {sheetConfig.spreadsheetTitle}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-num truncate">
                          Tab: {sheetConfig.sheetName} · ID: {sheetConfig.spreadsheetId}
                        </div>
                      </div>
                      <a
                        href={`https://docs.google.com/spreadsheets/d/${sheetConfig.spreadsheetId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline shrink-0"
                      >
                        Open Sheet
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={onSyncFromSheet}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        Pull Latest from Sheet
                      </button>

                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={onRequestPushToSheet}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer disabled:opacity-50"
                      >
                        Push Local Records to Sheet
                      </button>

                      <button
                        type="button"
                        onClick={onGoogleSignOut}
                        className="ml-auto text-xs text-slate-500 hover:text-rose-700 underline cursor-pointer"
                      >
                        Disconnect Google
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={onCreateNewSheet}
                      className="w-full py-2 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {isSyncing
                        ? 'Creating Spreadsheet...'
                        : 'Create New "Nayem Knit Wear Ltd. - IOU Ledger" Google Sheet'}
                    </button>

                    <div className="text-center text-[11px] text-slate-400">
                      or paste an existing Google Sheet URL / ID
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        value={existingInput}
                        onChange={(e) => setExistingInput(e.target.value)}
                        className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                      <button
                        type="button"
                        disabled={isSyncing || !existingInput.trim()}
                        onClick={() => onConnectExistingSheet(existingInput)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
                      >
                        Connect
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Automatic IOU SMS Gateway Section */}
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <MessageSquare className="w-4 h-4 text-indigo-600" />
                Automatic IOU SMS Alerts
              </div>
              {smsStatus.configured ? (
                <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Active ({smsStatus.provider}
                  {smsStatus.senderId ? ` · ${smsStatus.senderId}` : ''})
                </span>
              ) : (
                <span className="text-xs text-amber-700">Gateway secret not configured</span>
              )}
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs text-slate-600">
              {smsStatus.configured ? (
                <p>
                  Automatic SMS notifications are active. Whenever an IOU is issued or its status
                  changes (Settled / Reopened), an SMS with IOU No., Date, and Value is dispatched
                  to the employee&apos;s mobile number.
                </p>
              ) : (
                <p>
                  To send server-side SMS automatically without opening your phone&apos;s SMS app,
                  add <span className="font-mono-num font-semibold">SMS_PROVIDER</span> (
                  <span className="font-mono-num">bulksmsbd</span>,{' '}
                  <span className="font-mono-num">greenweb</span>,{' '}
                  <span className="font-mono-num">twilio</span>, or{' '}
                  <span className="font-mono-num">webhook</span>) and{' '}
                  <span className="font-mono-num font-semibold">SMS_API_KEY</span> in your
                  environment Secrets. Until then, you can still tap{' '}
                  <span className="font-semibold">Open Phone SMS</span> on any issued or updated IOU.
                </p>
              )}

              {smsLogs.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-800">
                    Recent SMS Dispatch Log
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {smsLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono-num font-semibold text-indigo-700">
                            {log.iouNumber}
                          </span>{' '}
                          · <span className="capitalize">{log.eventType}</span> ·{' '}
                          <span className="font-mono-num">{log.phone}</span>
                        </div>
                        <span
                          className={`font-semibold shrink-0 capitalize ${
                            log.status === 'sent'
                              ? 'text-emerald-700'
                              : log.status === 'not_configured'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {log.status === 'not_configured' ? 'awaiting key' : log.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 3 Operator Accounts Section */}
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <KeyRound className="w-4 h-4 text-indigo-600" />
                3 Operator Accounts
              </div>
              <button
                type="button"
                onClick={onOperatorLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out ({currentUser.id})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`p-3 rounded border ${
                    acc.id === currentUser.id
                      ? 'border-indigo-600 bg-indigo-50/40'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="font-mono-num font-semibold text-slate-900">{acc.id}</div>
                  <div className="text-[11px] text-slate-600 truncate mt-0.5">{acc.name}</div>
                  <div className="text-[10px] text-slate-400 uppercase mt-1">{acc.role}</div>
                </div>
              ))}
            </div>

            {/* Self-Service Password Change (available to all 3 users) */}
            {!envManaged ? (
              <form
                onSubmit={handleSelfChangePassword}
                className="p-3.5 bg-indigo-50/40 border border-indigo-200 rounded-md space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">
                    Change My Password ({currentUser.id})
                  </div>
                  <span className="text-[11px] text-slate-500">Minimum 6 characters</span>
                </div>

                {selfPassMsg && (
                  <div
                    className={`px-2.5 py-1.5 rounded text-xs font-medium ${
                      selfPassMsg.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border border-rose-200'
                    }`}
                  >
                    {selfPassMsg.text}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="password"
                    placeholder="Current password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <input
                    type="password"
                    placeholder="New password"
                    autoComplete="new-password"
                    value={selfNewPassword}
                    onChange={(e) => setSelfNewPassword(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <input
                    type="password"
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    value={confirmSelfPassword}
                    onChange={(e) => setConfirmSelfPassword(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={selfPassBusy}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer disabled:opacity-50"
                >
                  {selfPassBusy ? 'Updating...' : 'Change My Password'}
                </button>
              </form>
            ) : (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
                Operator passwords are managed via environment configuration (`USER_1_PASSWORD`–`USER_3_PASSWORD`).
              </div>
            )}

            {currentUser.role === 'admin' && !envManaged && (
              <form
                onSubmit={handleAdminUpdateUser}
                className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5 text-xs"
              >
                <div className="font-semibold text-slate-800">
                  Admin: Update Any Operator Name or Password
                </div>
                {adminMsg && <div className="text-indigo-700 font-medium">{adminMsg}</div>}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={editingUserId}
                    onChange={(e) => setEditingUserId(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  >
                    <option value="">-- Select User --</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.id}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="New display name (optional)"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                  <input
                    type="password"
                    placeholder="New password (min 6 chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!editingUserId}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer disabled:opacity-40"
                >
                  Update Operator
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
