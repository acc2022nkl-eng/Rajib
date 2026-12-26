/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ConfirmActionModal, type PendingConfirmation } from './components/ConfirmActionModal';
import { DashboardView } from './components/DashboardView';
import { IOUGenerator, type SmsDispatchFeedback } from './components/IOUGenerator';
import { StickySummaryBar } from './components/StickySummaryBar';
import { SummaryView } from './components/SummaryView';
import { WorkspaceSheetModal } from './components/WorkspaceSheetModal';
import type {
  AppView,
  IOUItem,
  IOURecord,
  OperatorUser,
  PrintMode,
  SheetConfig,
  SmsDeliveryStatus,
} from './types/iou';
import { FIREBASE_PROJECT_ID } from './firebase';
import {
  deleteIouFromFirestore,
  saveIouToFirestore,
  saveWorkspaceConfigToFirestore,
  syncUserProfileToFirestore,
  updateIouSmsInFirestore,
} from './utils/firestoreSync';
import {
  appendRecordToSheet,
  backupAllTabsToSheet,
  createIOUSpreadsheet,
  deleteDriveBackupFile,
  downloadDriveBackupRecords,
  DRIVE_BACKUP_FOLDER_NAME,
  type DriveBackupFile,
  extractSpreadsheetId,
  fetchRecordsFromSheet,
  getGoogleAccessToken,
  type GoogleContactMatch,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
  inspectSpreadsheet,
  listDriveIouBackups,
  overwriteAllRecordsInSheet,
  searchGoogleContacts,
  type SiteFullBackupPayload,
  type SmsLogEntry,
  updateSingleRecordInSheet,
  uploadFullSiteBackupToDrive,
} from './utils/googleSheets';
import {
  DEFAULT_START_SEQUENCE,
  EMPLOYEES,
  findEmployeeById,
  formatIOUAlertSms,
  formatIOUNumber,
  getTodayISO,
  isValidBDMobile,
  normalizeBDMobile,
  parseIOUSequence,
} from './utils/iouStorage';
import { amountToTakaWords } from './utils/numberToWords';

function createBlankItem(): IOUItem {
  return {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    purpose: '',
    amount: '',
  };
}

export default function App() {
  // Operator Session (held strictly in React memory — never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<OperatorUser | null>(null);
  const [operatorAccounts, setOperatorAccounts] = useState<OperatorUser[]>([]);
  const [selectedDashboardUserId, setSelectedDashboardUserId] = useState<string>('ALL');

  // App Navigation: Dashboard opens FIRST after login, followed by Generator, then Summary
  const [activeView, setActiveView] = useState<AppView>('dashboard');

  // IOU Ledger State (loaded per authenticated user from server — never shared cross-user localStorage)
  const [records, setRecords] = useState<IOURecord[]>([]);
  const recordsRef = useRef<IOURecord[]>([]);
  const [nextSeq, setNextSeq] = useState<number>(DEFAULT_START_SEQUENCE);

  // Google Sheets Sync State
  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [sheetConfig, setSheetConfig] = useState<SheetConfig | null>(null);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [driveBusy, setDriveBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'success' | 'error';
    text: string;
    sheetUrl?: string;
    driveUrl?: string;
  } | null>(null);

  // Generator Form State
  const [iouNumber, setIouNumber] = useState<string>(() => formatIOUNumber(nextSeq));
  const [date, setDate] = useState<string>(() => getTodayISO());
  const [employeeId, setEmployeeId] = useState<string>('');
  const [employeeName, setEmployeeName] = useState<string>('');
  const [employeeMobile, setEmployeeMobile] = useState<string>('');
  const [position, setPosition] = useState<string>('');
  const [section, setSection] = useState<string>('');
  const [items, setItems] = useState<IOUItem[]>(() => [createBlankItem()]);
  const [preparedBy, setPreparedBy] = useState<string>('');
  const [autoSendSms, setAutoSendSms] = useState<boolean>(true);
  const [smsGatewayInfo, setSmsGatewayInfo] = useState<{
    configured: boolean;
    provider: string | null;
  }>({ configured: false, provider: null });
  const [lastSmsResult, setLastSmsResult] = useState<SmsDispatchFeedback | null>(null);
  const [dashboardSmsResult, setDashboardSmsResult] = useState<SmsDispatchFeedback | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('dual-next');
  const [pairedRecordIou, setPairedRecordIou] = useState<string>('');
  const [lastSavedMessage, setLastSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    recordsRef.current = records;
  }, [records]);

  // Monitor Firebase Google OAuth state
  useEffect(() => {
    const unsub = initGoogleAuth(
      (user) => {
        setGoogleConnected(true);
        setGoogleEmail(user.email || user.displayName || null);
      },
      () => {
        setGoogleConnected(false);
        setGoogleEmail(null);
      }
    );
    return () => unsub();
  }, []);

  const syncSequenceFromRecords = useCallback((recs: IOURecord[]) => {
    let maxSeq = 201;
    for (const r of recs) {
      const seq = parseIOUSequence(r.iouNumber);
      if (seq !== null && seq > maxSeq) maxSeq = seq;
    }
    const next = Math.max(202, maxSeq + 1);
    setNextSeq(next);
    setIouNumber(formatIOUNumber(next));
  }, []);

  const refreshDriveBackups = useCallback(async (silent = false) => {
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setDriveBackups([]);
      return;
    }
    setDriveBusy(true);
    try {
      const files = await listDriveIouBackups(accessToken);
      setDriveBackups(files);
    } catch (err) {
      if (!silent) {
        setSheetError(err instanceof Error ? err.message : 'Failed to load Google Drive backups.');
      }
    } finally {
      setDriveBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!googleConnected || !currentUser) return;
    syncUserProfileToFirestore(currentUser).catch(() => {
      // Non-blocking Firestore profile sync
    });
    void refreshDriveBackups(true);
  }, [googleConnected, currentUser, refreshDriveBackups]);

  const persistSheetConfigOnServer = useCallback(
    async (cfg: SheetConfig) => {
      if (!authToken) return;
      await fetch('/api/config/sheet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(cfg),
      });
      if (getGoogleAccessToken()) {
        saveWorkspaceConfigToFirestore(cfg).catch(() => {
          // Non-blocking Firestore config mirror
        });
      }
    },
    [authToken]
  );

  // Load role-scoped IOU records, shared Google Sheet config, operator profile(s), and SMS status once authenticated
  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;

    fetch('/api/ious', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.records)) return;
        recordsRef.current = data.records;
        setRecords(data.records);
        const seq = Number(data.nextSeq) || DEFAULT_START_SEQUENCE;
        setNextSeq(seq);
        setIouNumber(formatIOUNumber(seq));
      })
      .catch(() => {
        // ignore
      });

    fetch('/api/config/sheet', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.config?.spreadsheetId) {
          setSheetConfig(data.config);
        }
      })
      .catch(() => {
        // ignore
      });

    fetch('/api/auth/users', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data?.users)) {
          setOperatorAccounts(data.users);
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
        if (cancelled) return;
        setSmsGatewayInfo({
          configured: Boolean(data?.configured),
          provider: data?.provider || null,
        });
      })
      .catch(() => {
        // ignore
      });

    return () => {
      cancelled = true;
    };
  }, [authToken]);

  const dispatchIouSms = useCallback(
    async (params: {
      phone: string;
      iouNumber: string;
      date: string;
      totalAmount: number;
      employeeName: string;
      eventType: 'issued' | 'redeemed' | 'reopened';
      statusDate?: string;
    }): Promise<SmsDispatchFeedback> => {
      const fallbackMsg = formatIOUAlertSms(params);
      if (!authToken) {
        return {
          status: 'failed',
          phone: params.phone,
          messageText: fallbackMsg,
          detail: 'Operator session expired. Please sign in again.',
        };
      }

      try {
        const res = await fetch('/api/sms/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(params),
        });
        const data = await res.json();
        const smsStatus: SmsDeliveryStatus =
          data?.status === 'sent'
            ? 'sent'
            : data?.status === 'not_configured'
              ? 'not_configured'
              : 'failed';
        const resolvedPhone = data?.normalizedPhone || normalizeBDMobile(params.phone) || params.phone;
        const resolvedMsg = data?.messageText || fallbackMsg;
        const detail: string | undefined = data?.error || undefined;

        const nextSnapshot = recordsRef.current.map((rec) =>
          rec.iouNumber === params.iouNumber
            ? {
                ...rec,
                employeeMobile: resolvedPhone || rec.employeeMobile,
                smsStatus,
                smsNote: detail,
              }
            : rec
        );
        recordsRef.current = nextSnapshot;
        setRecords(nextSnapshot);

        const updatedRec = nextSnapshot.find((rec) => rec.iouNumber === params.iouNumber);
        const accessToken = getGoogleAccessToken();
        if (accessToken && updatedRec) {
          if (sheetConfig) {
            updateSingleRecordInSheet(
              sheetConfig.spreadsheetId,
              sheetConfig.sheetName,
              updatedRec,
              accessToken
            ).catch(() => {
              // Non-blocking SMS metadata sync (updates strictly this single row)
            });
          }
          updateIouSmsInFirestore(params.iouNumber, smsStatus, detail, resolvedPhone).catch(() => {
            // Non-blocking Firestore SMS status sync
          });
        }

        return {
          status: smsStatus,
          phone: resolvedPhone,
          messageText: resolvedMsg,
          detail,
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'SMS request failed.';
        return {
          status: 'failed',
          phone: params.phone,
          messageText: fallbackMsg,
          detail,
        };
      }
    },
    [authToken, sheetConfig]
  );

  const handlePullFromSheet = useCallback(
    async (cfgOverride?: SheetConfig) => {
      if (currentUser?.role !== 'admin') return;
      const targetCfg = cfgOverride || sheetConfig;
      const accessToken = getGoogleAccessToken();
      if (!targetCfg || !accessToken) return;

      setIsSyncingSheet(true);
      setSheetError(null);
      try {
        const sheetRecords = await fetchRecordsFromSheet(
          targetCfg.spreadsheetId,
          targetCfg.sheetName,
          accessToken
        );
        if (authToken) {
          const res = await fetch('/api/ious/import', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({ records: sheetRecords }),
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data && Array.isArray(data.records)) {
            recordsRef.current = data.records;
            setRecords(data.records);
            const seq = Number(data.nextSeq) || DEFAULT_START_SEQUENCE;
            setNextSeq(seq);
            setIouNumber(formatIOUNumber(seq));
            return;
          }
        }
        setRecords(sheetRecords);
        syncSequenceFromRecords(sheetRecords);
      } catch (err) {
        setSheetError(err instanceof Error ? err.message : 'Failed to sync from Google Sheet.');
      } finally {
        setIsSyncingSheet(false);
      }
    },
    [authToken, currentUser?.role, sheetConfig, syncSequenceFromRecords]
  );

  const handleGoogleSignIn = async () => {
    setSheetError(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleConnected(true);
        setGoogleEmail(res.user.email || res.user.displayName || null);
        if (sheetConfig && currentUser?.role === 'admin') {
          await handlePullFromSheet(sheetConfig);
        }
      }
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleGoogleSignOut = async () => {
    await googleSignOut();
    setGoogleConnected(false);
    setGoogleEmail(null);
    setDriveBackups([]);
  };

  const handleLookupGoogleContacts = useCallback(
    async (queryText: string): Promise<GoogleContactMatch[]> => {
      const accessToken = getGoogleAccessToken();
      if (!accessToken) {
        throw new Error('Sign in with Google first to look up Contacts.');
      }
      return searchGoogleContacts(queryText, accessToken);
    },
    []
  );

  const buildFullSiteBackupPayload = useCallback(async (): Promise<SiteFullBackupPayload> => {
    let smsLogs: SmsLogEntry[] = [];
    let accounts: OperatorUser[] = operatorAccounts;
    if (authToken) {
      const [logsRes, usersRes] = await Promise.all([
        fetch('/api/sms/logs', { headers: { Authorization: `Bearer ${authToken}` } }).catch(() => null),
        fetch('/api/auth/users', { headers: { Authorization: `Bearer ${authToken}` } }).catch(() => null),
      ]);
      if (logsRes && logsRes.ok) {
        const logsData = await logsRes.json().catch(() => null);
        if (Array.isArray(logsData?.logs)) {
          smsLogs = logsData.logs;
        }
      }
      if (usersRes && usersRes.ok) {
        const usersData = await usersRes.json().catch(() => null);
        if (Array.isArray(usersData?.users)) {
          accounts = usersData.users;
        }
      }
    }
    const isAdminUser = currentUser?.role === 'admin';
    return {
      schemaVersion: 2,
      appName: 'Nayem Knit Wear Ltd. - IOU Management Portal',
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser || { id: 'unknown', name: 'Unknown', role: 'operator' },
      scope: isAdminUser ? 'all_users' : 'operator_only',
      sheetConfig,
      iouRecords: recordsRef.current,
      smsLogs,
      operatorAccounts: accounts.map((u) => ({ id: u.id, name: u.name, role: u.role })),
      employeeDirectory: isAdminUser ? EMPLOYEES : undefined,
    };
  }, [authToken, currentUser, operatorAccounts, sheetConfig]);

  const makeBackupFileName = (userId: string) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `Nayem_IOU_Backup_FULL_${userId}_${getTodayISO()}_${hh}${mm}.json`;
  };

  const handleRequestDriveBackup = () => {
    if (!currentUser) return;
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setSheetError('Sign in with Google first to save backups to Google Drive.');
      return;
    }
    const isAdminUser = currentUser.role === 'admin';
    const fileName = makeBackupFileName(currentUser.id);
    setPendingConfirmation({
      title: 'Save Full Site Backup to Google Drive?',
      description: isAdminUser
        ? `This will upload "${fileName}" into folder "${DRIVE_BACKUP_FOLDER_NAME}" containing all ${recordsRef.current.length} IOU record(s), SMS dispatch logs, operator profiles (no passwords), sheet config, and all ${EMPLOYEES.length} employees.`
        : `This will upload "${fileName}" into folder "${DRIVE_BACKUP_FOLDER_NAME}" containing your ${recordsRef.current.length} scoped IOU record(s) and SMS logs.`,
      confirmLabel: 'Upload Full Backup',
      variant: 'primary',
      onConfirm: async () => {
        setConfirmBusy(true);
        setSheetError(null);
        setBackupNotice(null);
        try {
          const payload = await buildFullSiteBackupPayload();
          const uploaded = await uploadFullSiteBackupToDrive(fileName, payload, accessToken);
          await refreshDriveBackups(true);
          setBackupNotice({
            type: 'success',
            text: `Full site backup saved to Google Drive folder "${uploaded.folderName}" (${uploaded.file.name}).`,
            driveUrl: uploaded.folderLink || uploaded.file.webViewLink,
          });
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Failed to upload backup to Google Drive.';
          setSheetError(msg);
          setBackupNotice({ type: 'error', text: msg });
        } finally {
          setConfirmBusy(false);
          setPendingConfirmation(null);
        }
      },
    });
  };

  const handleRequestFullBackupAll = () => {
    if (!currentUser) return;
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setSheetError('Sign in with Google first to run full Drive & Google Sheet backup.');
      return;
    }
    const isAdminUser = currentUser.role === 'admin';
    const fileName = makeBackupFileName(currentUser.id);
    const sheetActionDesc = isAdminUser
      ? sheetConfig
        ? `update all tabs (IOU_Records, SMS_Logs, Operators, Employees, Summary_Report) in "${sheetConfig.spreadsheetTitle}"`
        : 'create a new "Nayem Knit Wear Ltd. - IOU Ledger" Google Sheet and populate all backup tabs (IOU_Records, SMS_Logs, Operators, Employees, Summary_Report)'
      : 'save your scoped records to Google Drive (only Admin can overwrite shared Google Sheet backup tabs)';

    setPendingConfirmation({
      title: 'Backup All Site Data to Drive & Google Sheet?',
      description: `This will save "${fileName}" to Google Drive folder "${DRIVE_BACKUP_FOLDER_NAME}" and ${sheetActionDesc}. Passwords and API secrets are never included.`,
      confirmLabel: 'Backup All Now',
      variant: 'primary',
      onConfirm: async () => {
        setConfirmBusy(true);
        setDriveBusy(true);
        setIsSyncingSheet(true);
        setSheetError(null);
        setBackupNotice(null);
        try {
          const payload = await buildFullSiteBackupPayload();

          // 1. Upload full site JSON backup to Google Drive folder
          const uploaded = await uploadFullSiteBackupToDrive(fileName, payload, accessToken);

          let sheetUrl: string | undefined;
          let tabsSummary = '';

          // 2. For Admin: create sheet if needed, then write ALL tabs
          if (isAdminUser) {
            let activeCfg = sheetConfig;
            if (!activeCfg) {
              activeCfg = await createIOUSpreadsheet(accessToken, payload.iouRecords);
              setSheetConfig(activeCfg);
              await persistSheetConfigOnServer(activeCfg);
            }
            const result = await backupAllTabsToSheet(
              activeCfg.spreadsheetId,
              activeCfg.sheetName,
              payload,
              accessToken
            );
            sheetUrl = `https://docs.google.com/spreadsheets/d/${activeCfg.spreadsheetId}`;
            tabsSummary = ` and Google Sheet (${result.updatedTabs.join(', ')})`;
          }

          await refreshDriveBackups(true);
          setBackupNotice({
            type: 'success',
            text: `All site data backed up to Google Drive ("${uploaded.file.name}")${tabsSummary}.`,
            driveUrl: uploaded.folderLink || uploaded.file.webViewLink,
            sheetUrl,
          });
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Full backup to Drive & Sheet failed.';
          setSheetError(msg);
          setBackupNotice({ type: 'error', text: msg });
        } finally {
          setConfirmBusy(false);
          setDriveBusy(false);
          setIsSyncingSheet(false);
          setPendingConfirmation(null);
        }
      },
    });
  };

  const handleRequestRestoreDriveBackup = (file: DriveBackupFile) => {
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setSheetError('Sign in with Google first to restore a Google Drive backup.');
      return;
    }
    setPendingConfirmation({
      title: 'Restore IOU Records from Google Drive?',
      description: `This will download "${file.name}" from Google Drive and import its IOU records into your account ledger (matching existing IOU numbers will be updated).`,
      confirmLabel: 'Restore Backup',
      variant: 'primary',
      onConfirm: async () => {
        setConfirmBusy(true);
        setDriveBusy(true);
        setSheetError(null);
        setBackupNotice(null);
        try {
          const restored = await downloadDriveBackupRecords(file.id, accessToken);
          await handleImportRecords(restored.records);
          setBackupNotice({
            type: 'success',
            text: `Restored ${restored.records.length} IOU record(s) from "${file.name}".`,
          });
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Failed to restore backup from Google Drive.';
          setSheetError(msg);
          setBackupNotice({ type: 'error', text: msg });
        } finally {
          setConfirmBusy(false);
          setDriveBusy(false);
          setPendingConfirmation(null);
        }
      },
    });
  };

  const handleRequestDeleteDriveBackup = (file: DriveBackupFile) => {
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setSheetError('Sign in with Google first to manage Google Drive backups.');
      return;
    }
    setPendingConfirmation({
      title: 'Delete Backup from Google Drive?',
      description: `This will permanently delete "${file.name}" from your Google Drive.`,
      confirmLabel: 'Delete Backup',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmBusy(true);
        setSheetError(null);
        try {
          await deleteDriveBackupFile(file.id, accessToken);
          await refreshDriveBackups(true);
        } catch (err) {
          setSheetError(
            err instanceof Error ? err.message : 'Failed to delete backup from Google Drive.'
          );
        } finally {
          setConfirmBusy(false);
          setPendingConfirmation(null);
        }
      },
    });
  };

  const handleCreateNewSheet = async () => {
    if (currentUser?.role !== 'admin') {
      setSheetError('Only Admin can create or configure the Google Sheet.');
      return;
    }
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setSheetError('Please sign in with Google first.');
      return;
    }
    setIsSyncingSheet(true);
    setSheetError(null);
    try {
      const created = await createIOUSpreadsheet(accessToken, records);
      setSheetConfig(created);
      await persistSheetConfigOnServer(created);
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Could not create Google Sheet.');
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const handleConnectExistingSheet = async (urlOrId: string) => {
    if (currentUser?.role !== 'admin') {
      setSheetError('Only Admin can connect or change the Google Sheet.');
      return;
    }
    const accessToken = getGoogleAccessToken();
    if (!accessToken) {
      setSheetError('Please sign in with Google first.');
      return;
    }
    const id = extractSpreadsheetId(urlOrId);
    if (!id) {
      setSheetError('Please enter a valid Google Spreadsheet ID or URL.');
      return;
    }
    setIsSyncingSheet(true);
    setSheetError(null);
    try {
      const cfg = await inspectSpreadsheet(id, accessToken);
      setSheetConfig(cfg);
      await persistSheetConfigOnServer(cfg);
      await handlePullFromSheet(cfg);
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Could not connect to Google Sheet.');
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const runConfirmedSheetSync = async (nextRecords: IOURecord[]) => {
    if (currentUser?.role !== 'admin') return;
    const accessToken = getGoogleAccessToken();
    if (accessToken && sheetConfig) {
      setConfirmBusy(true);
      setSheetError(null);
      try {
        await overwriteAllRecordsInSheet(
          sheetConfig.spreadsheetId,
          sheetConfig.sheetName,
          nextRecords,
          accessToken
        );
      } catch (err) {
        setSheetError(
          err instanceof Error ? err.message : 'Could not update Google Sheet rows.'
        );
      } finally {
        setConfirmBusy(false);
      }
    }
  };

  const handleRequestPushToSheet = () => {
    if (currentUser?.role !== 'admin') {
      setSheetError('Only Admin can overwrite the full Google Sheet.');
      return;
    }
    if (!sheetConfig || !getGoogleAccessToken()) {
      setSheetError('Connect Google Sheets first.');
      return;
    }
    setPendingConfirmation({
      title: 'Update Google Sheet with Local Records?',
      description: `This will replace the rows in "${sheetConfig.spreadsheetTitle}" (${sheetConfig.sheetName}) with your ${records.length} current IOU record(s).`,
      confirmLabel: 'Update Google Sheet',
      variant: 'primary',
      onConfirm: async () => {
        await runConfirmedSheetSync(records);
        setPendingConfirmation(null);
      },
    });
  };

  const handlePrintNow = () => {
    if (activeView !== 'generator' && activeView !== 'summary') {
      setActiveView('generator');
      setTimeout(() => {
        window.print();
      }, 80);
      return;
    }
    window.print();
  };

  const handleHeaderPrintIOU = () => {
    if (activeView !== 'generator') {
      setActiveView('generator');
      setTimeout(() => {
        window.print();
      }, 80);
      return;
    }
    window.print();
  };

  const commitCurrentRecord = async (): Promise<{
    newRecord: IOURecord;
    issuedNumber: string;
    incrementedSeq: number;
  } | null> => {
    if (!authToken || !currentUser) return null;
    setSheetError(null);

    const validItems = items
      .filter((it) => it.purpose.trim() !== '' && typeof it.amount === 'number' && it.amount > 0)
      .slice(0, 5)
      .map((it, idx) => ({
        sl: idx + 1,
        purpose: it.purpose.trim(),
        amount: Number(it.amount),
      }));

    const totalAmount = validItems.reduce((sum, it) => sum + it.amount, 0);
    const issuedNumber = iouNumber.trim() || formatIOUNumber(nextSeq);
    const resolvedMobile =
      normalizeBDMobile(employeeMobile) ||
      employeeMobile.trim() ||
      normalizeBDMobile(findEmployeeById(employeeId)?.mobile) ||
      undefined;

    const defaultPreparedBy = `${currentUser.name} (${currentUser.id})`;
    const candidateRecord: IOURecord = {
      iouNumber: issuedNumber,
      date: date || getTodayISO(),
      employeeId: employeeId.trim(),
      employeeName: employeeName.trim(),
      employeeMobile: resolvedMobile,
      position: position.trim(),
      section: section.trim(),
      items: validItems,
      totalAmount,
      amountInWords: amountToTakaWords(totalAmount),
      status: 'pending',
      issuedBy: currentUser.id,
      preparedBy: preparedBy.trim() || defaultPreparedBy,
      smsStatus: autoSendSms ? undefined : 'skipped',
      createdAt: new Date().toISOString(),
    };

    try {
      const res = await fetch('/api/ious', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(candidateRecord),
      });
      const data = (await res.json().catch(() => ({}))) as {
        record?: IOURecord;
        nextSeq?: number;
        error?: string;
      };
      if (!res.ok || !data.record) {
        setSheetError(data.error || 'Could not save IOU voucher on the server.');
        return null;
      }

      const savedRecord = data.record;
      const existingIdx = recordsRef.current.findIndex(
        (r) => r.iouNumber.toLowerCase() === savedRecord.iouNumber.toLowerCase()
      );
      const updatedRecords =
        existingIdx >= 0
          ? recordsRef.current.map((r, i) => (i === existingIdx ? savedRecord : r))
          : [savedRecord, ...recordsRef.current];
      recordsRef.current = updatedRecords;
      setRecords(updatedRecords);

      // Sync ONLY this row to Google Sheets & Firestore
      const accessToken = getGoogleAccessToken();
      if (accessToken) {
        saveIouToFirestore(savedRecord).catch(() => {
          // Non-blocking Firestore mirror
        });
        if (sheetConfig) {
          if (existingIdx >= 0) {
            updateSingleRecordInSheet(
              sheetConfig.spreadsheetId,
              sheetConfig.sheetName,
              savedRecord,
              accessToken
            ).catch((err) => {
              setSheetError(err instanceof Error ? err.message : 'Google Sheets row update failed.');
            });
          } else {
            appendRecordToSheet(
              sheetConfig.spreadsheetId,
              sheetConfig.sheetName,
              savedRecord,
              accessToken
            ).catch((err) => {
              setSheetError(err instanceof Error ? err.message : 'Google Sheets append failed.');
            });
          }
        }
      }

      // Automatically trigger SMS on IOU issue
      setLastSmsResult(null);
      if (autoSendSms) {
        if (resolvedMobile && isValidBDMobile(resolvedMobile)) {
          void dispatchIouSms({
            phone: resolvedMobile,
            iouNumber: savedRecord.iouNumber,
            date: savedRecord.date,
            totalAmount: savedRecord.totalAmount,
            employeeName: savedRecord.employeeName,
            eventType: 'issued',
          }).then((feedback) => {
            setLastSmsResult(feedback);
          });
        } else {
          setLastSmsResult({
            status: 'failed',
            phone: resolvedMobile || 'N/A',
            messageText: formatIOUAlertSms({
              iouNumber: savedRecord.iouNumber,
              date: savedRecord.date,
              totalAmount: savedRecord.totalAmount,
              employeeName: savedRecord.employeeName,
              eventType: 'issued',
            }),
            detail: 'Missing or invalid 11-digit BD mobile number (01XXXXXXXXX).',
          });
        }
      }

      const issuedSeq = parseIOUSequence(savedRecord.iouNumber);
      const incrementedSeq = Math.max(
        Number(data.nextSeq) || DEFAULT_START_SEQUENCE,
        issuedSeq !== null ? issuedSeq + 1 : nextSeq + 1
      );
      return { newRecord: savedRecord, issuedNumber: savedRecord.iouNumber, incrementedSeq };
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Failed to save IOU voucher.');
      return null;
    }
  };

  const advanceToNextForm = (incrementedSeq: number, issuedNumber: string, empName: string) => {
    setNextSeq(incrementedSeq);
    setIouNumber(formatIOUNumber(incrementedSeq));
    setDate(getTodayISO());
    setEmployeeId('');
    setEmployeeName('');
    setEmployeeMobile('');
    setPosition('');
    setSection('');
    setItems([createBlankItem()]);
    setLastSavedMessage(`Saved ${issuedNumber} for ${empName}`);
  };

  const handleSaveAndIssue = async () => {
    const result = await commitCurrentRecord();
    if (!result) return;
    advanceToNextForm(result.incrementedSeq, result.issuedNumber, result.newRecord.employeeName);
  };

  const handleSaveAndPrint = async () => {
    const result = await commitCurrentRecord();
    if (!result) return;
    let cleanedUp = false;
    const finalizeAfterPrint = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      window.removeEventListener('afterprint', finalizeAfterPrint);
      advanceToNextForm(result.incrementedSeq, result.issuedNumber, result.newRecord.employeeName);
    };
    window.addEventListener('afterprint', finalizeAfterPrint);
    setTimeout(() => {
      window.print();
      setTimeout(finalizeAfterPrint, 600);
    }, 60);
  };

  const handleResetForm = () => {
    setIouNumber(formatIOUNumber(nextSeq));
    setDate(getTodayISO());
    setEmployeeId('');
    setEmployeeName('');
    setEmployeeMobile('');
    setPosition('');
    setSection('');
    setItems([createBlankItem()]);
    if (!preparedBy.trim() && currentUser) {
      setPreparedBy(`${currentUser.name} (${currentUser.id})`);
    }
    setLastSavedMessage(null);
    setLastSmsResult(null);
  };

  const handleToggleStatus = async (targetIou: string) => {
    if (!authToken) return;
    const target = records.find((r) => r.iouNumber === targetIou);
    if (!target) return;
    const nextStatus = target.status === 'redeemed' ? 'pending' : 'redeemed';
    const eventType: 'redeemed' | 'reopened' = nextStatus === 'redeemed' ? 'redeemed' : 'reopened';
    const targetPhone = normalizeBDMobile(
      target.employeeMobile || findEmployeeById(target.employeeId)?.mobile || ''
    );

    const triggerStatusChangeSms = (updatedRec: IOURecord) => {
      if (!autoSendSms) return;
      if (isValidBDMobile(targetPhone)) {
        void dispatchIouSms({
          phone: targetPhone,
          iouNumber: updatedRec.iouNumber,
          date: updatedRec.date,
          totalAmount: updatedRec.totalAmount,
          employeeName: updatedRec.employeeName,
          eventType,
          statusDate: updatedRec.redeemedDate,
        }).then((feedback) => {
          setDashboardSmsResult(feedback);
        });
      } else {
        setDashboardSmsResult({
          status: 'failed',
          phone: targetPhone || 'N/A',
          messageText: formatIOUAlertSms({
            iouNumber: updatedRec.iouNumber,
            date: updatedRec.date,
            totalAmount: updatedRec.totalAmount,
            employeeName: updatedRec.employeeName,
            eventType,
            statusDate: updatedRec.redeemedDate,
          }),
          detail: `No valid 11-digit BD mobile number on file for ${updatedRec.employeeName} (${updatedRec.employeeId}).`,
        });
      }
    };

    const executeStatusUpdate = async () => {
      const res = await fetch(`/api/ious/${encodeURIComponent(targetIou)}/status`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        record?: IOURecord;
        error?: string;
      };
      if (!res.ok || !data.record) {
        setSheetError(data.error || 'Could not update IOU status.');
        return null;
      }
      const updated = {
        ...data.record,
        employeeMobile: targetPhone || data.record.employeeMobile,
      };
      const nextRecords = recordsRef.current.map((r) =>
        r.iouNumber.toLowerCase() === targetIou.toLowerCase() ? updated : r
      );
      recordsRef.current = nextRecords;
      setRecords(nextRecords);
      if (getGoogleAccessToken()) {
        saveIouToFirestore(updated).catch(() => {
          // Non-blocking Firestore status sync
        });
      }
      return updated;
    };

    const accessToken = getGoogleAccessToken();
    if (googleConnected && sheetConfig && accessToken) {
      setPendingConfirmation({
        title: `Mark ${targetIou} as ${nextStatus === 'redeemed' ? 'Redeemed' : 'Pending'}?`,
        description: `This will update ${targetIou} (${target.employeeName}) in your connected Google Sheet "${sheetConfig.spreadsheetTitle}" and send a status SMS alert.`,
        confirmLabel: 'Confirm & Sync Sheet',
        variant: 'primary',
        onConfirm: async () => {
          setConfirmBusy(true);
          try {
            const updated = await executeStatusUpdate();
            if (updated) {
              await updateSingleRecordInSheet(
                sheetConfig.spreadsheetId,
                sheetConfig.sheetName,
                updated,
                accessToken
              ).catch((err) => {
                setSheetError(err instanceof Error ? err.message : 'Could not update Google Sheet row.');
              });
              triggerStatusChangeSms(updated);
            }
          } finally {
            setConfirmBusy(false);
            setPendingConfirmation(null);
          }
        },
      });
    } else {
      const updated = await executeStatusUpdate();
      if (updated) {
        triggerStatusChangeSms(updated);
      }
    }
  };

  const handleDeleteRecord = async (targetIou: string) => {
    if (!authToken) return;
    const target = records.find((r) => r.iouNumber === targetIou);
    const executeDelete = async () => {
      const res = await fetch(`/api/ious/${encodeURIComponent(targetIou)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        nextSeq?: number;
        error?: string;
      };
      if (!res.ok) {
        setSheetError(data.error || 'Could not delete IOU record.');
        return null;
      }
      const nextRecords = recordsRef.current.filter((r) => r.iouNumber !== targetIou);
      recordsRef.current = nextRecords;
      setRecords(nextRecords);
      if (data.nextSeq) {
        setNextSeq(Number(data.nextSeq));
        setIouNumber(formatIOUNumber(Number(data.nextSeq)));
      }
      if (getGoogleAccessToken()) {
        deleteIouFromFirestore(targetIou).catch(() => {
          // Non-blocking Firestore delete mirror
        });
      }
      return nextRecords;
    };

    if (currentUser?.role === 'admin' && googleConnected && sheetConfig && getGoogleAccessToken()) {
      setPendingConfirmation({
        title: `Delete ${targetIou} from Google Sheet?`,
        description: `This will permanently remove ${targetIou}${
          target ? ` (${target.employeeName})` : ''
        } from "${sheetConfig.spreadsheetTitle}" and the ledger.`,
        confirmLabel: 'Delete Record',
        variant: 'danger',
        onConfirm: async () => {
          const nextRecords = await executeDelete();
          if (nextRecords) {
            await runConfirmedSheetSync(nextRecords);
          }
          setPendingConfirmation(null);
        },
      });
    } else {
      await executeDelete();
    }
  };

  const handleClearAllRecords = async () => {
    if (!authToken) return;
    const executeClear = async () => {
      const res = await fetch('/api/ious/clear', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        nextSeq?: number;
        error?: string;
      };
      if (!res.ok) {
        setSheetError(data.error || 'Could not clear records.');
        return false;
      }
      recordsRef.current = [];
      setRecords([]);
      const seq = Number(data.nextSeq) || DEFAULT_START_SEQUENCE;
      setNextSeq(seq);
      setIouNumber(formatIOUNumber(seq));
      setLastSavedMessage(null);
      return true;
    };

    if (currentUser?.role === 'admin' && googleConnected && sheetConfig && getGoogleAccessToken()) {
      setPendingConfirmation({
        title: 'Clear All IOU Rows from Google Sheet?',
        description: `This will delete all ${records.length} record(s) from "${sheetConfig.spreadsheetTitle}" (${sheetConfig.sheetName}) and reset the next IOU number to IOU-00202.`,
        confirmLabel: 'Clear Google Sheet & Ledger',
        variant: 'danger',
        onConfirm: async () => {
          const ok = await executeClear();
          if (ok) {
            await runConfirmedSheetSync([]);
          }
          setPendingConfirmation(null);
        },
      });
    } else {
      await executeClear();
    }
  };

  const handleLoadRecordToGenerator = (record: IOURecord, autoPrint = false) => {
    if (
      currentUser &&
      currentUser.role !== 'admin' &&
      (record.issuedBy || '').trim().toLowerCase() !== currentUser.id.trim().toLowerCase()
    ) {
      setSheetError('Access denied: You can only view or print your own IOU vouchers.');
      return;
    }
    setIouNumber(record.iouNumber);
    setDate(record.date);
    setEmployeeId(record.employeeId);
    setEmployeeName(record.employeeName);
    setEmployeeMobile(
      record.employeeMobile || normalizeBDMobile(findEmployeeById(record.employeeId)?.mobile) || ''
    );
    setPosition(record.position);
    setSection(record.section);
    setItems(
      record.items.map((it) => ({
        id: `loaded-${it.sl}-${Date.now()}`,
        purpose: it.purpose,
        amount: it.amount,
      }))
    );
    const fallbackPreparedBy = currentUser ? `${currentUser.name} (${currentUser.id})` : '';
    setPreparedBy(record.preparedBy || record.issuedBy || fallbackPreparedBy);
    setLastSavedMessage(null);
    setLastSmsResult(null);
    setActiveView('generator');

    if (autoPrint) {
      setTimeout(() => {
        window.print();
      }, 90);
    }
  };

  const handleLoadLastRecord = () => {
    if (records.length === 0) return;
    handleLoadRecordToGenerator(records[0], false);
  };

  const handlePairTwoRecordsForPrint = (firstIou: string, secondIou: string) => {
    const first = records.find((r) => r.iouNumber === firstIou);
    if (!first) return;
    setPrintMode('dual-pair');
    setPairedRecordIou(secondIou);
    handleLoadRecordToGenerator(first, true);
  };

  const handleImportRecords = async (imported: IOURecord[]) => {
    if (!authToken || currentUser?.role !== 'admin') {
      setSheetError('Only Admin can restore or import ledger backups.');
      return;
    }

    const executeImport = async () => {
      const res = await fetch('/api/ious/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ records: imported }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        records?: IOURecord[];
        nextSeq?: number;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.records)) {
        setSheetError(data.error || 'Could not import records.');
        return null;
      }
      recordsRef.current = data.records;
      setRecords(data.records);
      const seq = Number(data.nextSeq) || DEFAULT_START_SEQUENCE;
      setNextSeq(seq);
      setIouNumber(formatIOUNumber(seq));
      return data.records;
    };

    if (googleConnected && sheetConfig && getGoogleAccessToken()) {
      setPendingConfirmation({
        title: 'Restore Backup & Overwrite Google Sheet?',
        description: `This will replace "${sheetConfig.spreadsheetTitle}" rows with ${imported.length} imported record(s).`,
        confirmLabel: 'Restore & Sync Sheet',
        variant: 'primary',
        onConfirm: async () => {
          const saved = await executeImport();
          if (saved) {
            await runConfirmedSheetSync(saved);
          }
          setPendingConfirmation(null);
        },
      });
    } else {
      await executeImport();
    }
  };

  const handleAuthenticated = (token: string, user: OperatorUser) => {
    recordsRef.current = [];
    setRecords([]);
    setAuthToken(token);
    setCurrentUser(user);
    setSelectedDashboardUserId(user.role === 'admin' ? 'ALL' : user.id);
    setPreparedBy(`${user.name} (${user.id})`);
    setActiveView('dashboard'); // Open Dashboard first upon login
  };

  const handleOperatorLogout = () => {
    setAuthToken(null);
    setCurrentUser(null);
    setOperatorAccounts([]);
    setSelectedDashboardUserId('ALL');
    recordsRef.current = [];
    setRecords([]);
    setNextSeq(DEFAULT_START_SEQUENCE);
    setIouNumber(formatIOUNumber(DEFAULT_START_SEQUENCE));
    setEmployeeId('');
    setEmployeeName('');
    setEmployeeMobile('');
    setPosition('');
    setSection('');
    setItems([createBlankItem()]);
    setSheetConfig(null);
    setSheetError(null);
    setDriveBackups([]);
    setPreparedBy('');
    setLastSavedMessage(null);
    setLastSmsResult(null);
    setDashboardSmsResult(null);
    setSheetModalOpen(false);
  };

  if (!authToken || !currentUser) {
    return <AuthGate onAuthenticated={handleAuthenticated} />;
  }

  // Exact navigation order requested: Dashboard -> Generator -> Summary
  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'generator', label: 'Generator' },
    { id: 'summary', label: 'Summary' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-100/75 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="no-print bg-white border-b border-slate-200/90 shadow-xs">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveView('dashboard')}
            className="inline-flex items-center gap-2.5 text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
          >
            <img
              src="/assets/company-logo.png"
              alt="Nayem Knit Wear Ltd. Logo"
              referrerPolicy="no-referrer"
              className="h-8 w-auto object-contain shrink-0"
            />
            <span className="bg-gradient-to-r from-slate-900 via-indigo-900 to-blue-800 bg-clip-text text-transparent">
              Nayem Knit Wear Ltd.
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium h-full">
            {navItems.map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveView(nav.id)}
                className={`h-full px-1 inline-flex items-center transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                  activeView === nav.id
                    ? 'text-indigo-700 border-indigo-600 font-semibold'
                    : 'text-slate-600 border-transparent hover:text-indigo-700 hover:border-indigo-200'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleHeaderPrintIOU}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-slate-900 to-indigo-900 hover:from-indigo-700 hover:to-blue-700 rounded-md shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print IOU
            </button>
          </div>
        </div>

        {/* Mobile Secondary Nav */}
        <div className="md:hidden border-t border-slate-100 px-4 py-1.5 flex items-center gap-5 overflow-x-auto text-xs font-medium bg-slate-50/60">
          {navItems.map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => setActiveView(nav.id)}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 ${
                activeView === nav.id
                  ? 'text-indigo-700 border-indigo-600 font-semibold'
                  : 'text-slate-600 border-transparent'
              }`}
            >
              {nav.label}
            </button>
          ))}
        </div>
      </header>

      {/* Always-Visible Sticky Scoring & Summary Bar */}
      <StickySummaryBar
        records={records}
        nextIouNumber={formatIOUNumber(nextSeq)}
        currentUser={currentUser}
        googleConnected={googleConnected}
        sheetConfig={sheetConfig}
        onNavigateSummary={() => setActiveView('summary')}
        onOpenSheetModal={() => setSheetModalOpen(true)}
      />

      {/* Google Sheets Prompt / Status Bar */}
      {(!googleConnected || !sheetConfig || sheetError) && (
        <div
          className={`no-print border-b px-4 sm:px-6 py-2.5 ${
            sheetError
              ? 'bg-gradient-to-r from-rose-50 via-rose-50/90 to-orange-50/70 border-rose-200'
              : 'bg-gradient-to-r from-indigo-50 via-sky-50/90 to-emerald-50/70 border-indigo-200/80'
          }`}
        >
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-indigo-950 min-w-0">
              <FileSpreadsheet
                className={`w-4 h-4 shrink-0 ${sheetError ? 'text-rose-600' : 'text-emerald-600'}`}
              />
              {sheetError ? (
                <span className="text-rose-800 font-semibold truncate">{sheetError}</span>
              ) : currentUser.role !== 'admin' && !sheetConfig ? (
                <span>
                  Waiting for Admin to link the Google Spreadsheet. Your issued IOUs remain private
                  to your account.
                </span>
              ) : !googleConnected ? (
                <span>
                  {currentUser.role === 'admin'
                    ? 'Connect Google Sheets so all IOU data saves automatically to your Google Spreadsheet.'
                    : 'Sign in with Google so your own issued IOU rows auto-append to the company spreadsheet.'}
                </span>
              ) : (
                <span>
                  Google connected ({googleEmail}). Create or select a Google Sheet to start saving
                  rows.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {currentUser.role === 'admin' && googleConnected && sheetConfig && (
                <button
                  type="button"
                  onClick={() => handlePullFromSheet()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-indigo-300 rounded-md font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheet ? 'animate-spin' : ''}`} />
                  Retry Sync
                </button>
              )}
              <button
                type="button"
                onClick={() => setSheetModalOpen(true)}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                {currentUser.role !== 'admin' && !sheetConfig
                  ? 'Account & SMS'
                  : googleConnected
                    ? 'Configure Google Sheet'
                    : 'Connect Google Sheets'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {activeView === 'dashboard' && (
          <DashboardView
            records={records}
            currentUser={currentUser}
            operatorAccounts={operatorAccounts}
            selectedDashboardUserId={selectedDashboardUserId}
            onSelectDashboardUser={setSelectedDashboardUserId}
            onOpenAccountModal={() => setSheetModalOpen(true)}
            onToggleStatus={handleToggleStatus}
            onDeleteRecord={handleDeleteRecord}
            onLoadRecordToGenerator={handleLoadRecordToGenerator}
            onPairTwoRecordsForPrint={handlePairTwoRecordsForPrint}
            onImportRecords={handleImportRecords}
            onNewIou={() => {
              handleResetForm();
              setActiveView('generator');
            }}
            onClearAllRecords={handleClearAllRecords}
            lastStatusSmsResult={dashboardSmsResult}
            onDismissStatusSms={() => setDashboardSmsResult(null)}
            onOpenSmsModal={() => setSheetModalOpen(true)}
          />
        )}

        {activeView === 'generator' && (
          <IOUGenerator
            iouNumber={iouNumber}
            onIouNumberChange={setIouNumber}
            date={date}
            onDateChange={setDate}
            employeeId={employeeId}
            onEmployeeIdChange={setEmployeeId}
            employeeName={employeeName}
            onEmployeeNameChange={setEmployeeName}
            employeeMobile={employeeMobile}
            onEmployeeMobileChange={setEmployeeMobile}
            position={position}
            onPositionChange={setPosition}
            section={section}
            onSectionChange={setSection}
            items={items}
            onItemsChange={setItems}
            preparedBy={preparedBy}
            onPreparedByChange={setPreparedBy}
            autoSendSms={autoSendSms}
            onAutoSendSmsChange={setAutoSendSms}
            smsGatewayConfigured={smsGatewayInfo.configured}
            smsGatewayProvider={smsGatewayInfo.provider}
            lastSmsResult={lastSmsResult}
            onOpenSmsModal={() => setSheetModalOpen(true)}
            printMode={printMode}
            onPrintModeChange={setPrintMode}
            pairedRecordIou={pairedRecordIou}
            onPairedRecordIouChange={setPairedRecordIou}
            records={records}
            nextSeq={nextSeq}
            onSaveAndIssue={handleSaveAndIssue}
            onSaveAndPrint={handleSaveAndPrint}
            onResetForm={handleResetForm}
            onPrintNow={handlePrintNow}
            onLoadLastRecord={handleLoadLastRecord}
            lastSavedMessage={lastSavedMessage}
            googleConnected={googleConnected}
            onLookupGoogleContacts={handleLookupGoogleContacts}
          />
        )}

        {activeView === 'summary' && <SummaryView records={records} currentUser={currentUser} />}
      </main>

      {/* Google Sheets, Drive, Firestore & 3-User Account Modal */}
      <WorkspaceSheetModal
        isOpen={sheetModalOpen}
        onClose={() => setSheetModalOpen(false)}
        currentUser={currentUser}
        authToken={authToken}
        googleConnected={googleConnected}
        googleEmail={googleEmail}
        sheetConfig={sheetConfig}
        isSyncing={isSyncingSheet}
        sheetError={sheetError}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={handleGoogleSignOut}
        onCreateNewSheet={handleCreateNewSheet}
        onConnectExistingSheet={handleConnectExistingSheet}
        onSyncFromSheet={() => handlePullFromSheet()}
        onRequestPushToSheet={handleRequestPushToSheet}
        onOperatorLogout={handleOperatorLogout}
        onAccountsUpdated={setOperatorAccounts}
        firebaseProjectId={FIREBASE_PROJECT_ID}
        driveBackups={driveBackups}
        driveBusy={driveBusy}
        backupNotice={backupNotice}
        onDismissBackupNotice={() => setBackupNotice(null)}
        onRefreshDriveBackups={() => refreshDriveBackups(false)}
        onRequestDriveBackup={handleRequestDriveBackup}
        onRequestFullBackupAll={handleRequestFullBackupAll}
        onRequestRestoreDriveBackup={handleRequestRestoreDriveBackup}
        onRequestDeleteDriveBackup={handleRequestDeleteDriveBackup}
      />

      {/* Explicit Confirmation Dialog for Mutating/Destructive Google Sheets Operations */}
      <ConfirmActionModal
        confirmation={pendingConfirmation}
        busy={confirmBusy}
        onCancel={() => setPendingConfirmation(null)}
      />
    </div>
  );
}
