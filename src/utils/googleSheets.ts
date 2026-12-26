import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';
import type { Employee, IOURecord, OperatorUser, SheetConfig } from '../types/iou';
import { amountToTakaWords } from './numberToWords';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/contacts.other.readonly',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/directory.readonly',
  'https://www.googleapis.com/auth/user.addresses.read',
  'https://www.googleapis.com/auth/user.birthday.read',
  'https://www.googleapis.com/auth/user.emails.read',
  'https://www.googleapis.com/auth/user.gender.read',
  'https://www.googleapis.com/auth/user.organization.read',
  'https://www.googleapis.com/auth/user.phonenumbers.read',
];

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export const SHEET_HEADERS = [
  'IOU No',
  'Date',
  'Employee ID',
  'Employee Name',
  'Position',
  'Section',
  'Items JSON',
  'Purpose Summary',
  'Total Amount (Tk.)',
  'Amount In Words',
  'Status',
  'Redeemed Date',
  'Issued By',
  'Prepared By',
  'Created At',
  'Employee Mobile',
  'SMS Status',
];

export function initGoogleAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string } | null> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get Google Sheets access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCurrentGoogleUser(): User | null {
  return auth.currentUser;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([A-Za-z0-9-_]+)/);
  if (urlMatch) return urlMatch[1];
  return trimmed;
}

function encodeSheetRange(sheetName: string, range: string): string {
  const safeTab = `'${sheetName.replace(/'/g, "''")}'!${range}`;
  return encodeURIComponent(safeTab);
}

function recordToRow(rec: IOURecord): Array<string | number> {
  const purposeSummary = rec.items
    .map((it) => `${it.sl}. ${it.purpose} (Tk. ${it.amount})`)
    .join(' | ');
  return [
    rec.iouNumber,
    rec.date,
    rec.employeeId,
    rec.employeeName,
    rec.position,
    rec.section,
    JSON.stringify(rec.items),
    purposeSummary,
    rec.totalAmount,
    rec.amountInWords,
    rec.status,
    rec.redeemedDate || '',
    rec.issuedBy || '',
    rec.preparedBy || '',
    rec.createdAt,
    rec.employeeMobile || '',
    rec.smsStatus || '',
  ];
}

function rowToRecord(row: string[]): IOURecord | null {
  const iouNumber = (row[0] || '').trim();
  if (!iouNumber || iouNumber === 'IOU No') return null;

  let items: IOURecord['items'] = [];
  if (row[6]) {
    try {
      const parsed = JSON.parse(row[6]);
      if (Array.isArray(parsed)) {
        items = parsed.map((it, idx) => ({
          sl: Number(it.sl) || idx + 1,
          purpose: String(it.purpose || ''),
          amount: Number(it.amount) || 0,
        }));
      }
    } catch {
      items = [];
    }
  }
  if (items.length === 0 && row[7]) {
    items = [{ sl: 1, purpose: String(row[7]), amount: Number(row[8]) || 0 }];
  }

  const totalAmount = Number(row[8]) || items.reduce((s, it) => s + it.amount, 0);
  const rawSmsStatus = (row[16] || '').trim();
  const smsStatus: IOURecord['smsStatus'] =
    rawSmsStatus === 'sent' ||
    rawSmsStatus === 'failed' ||
    rawSmsStatus === 'skipped' ||
    rawSmsStatus === 'not_configured'
      ? rawSmsStatus
      : undefined;

  return {
    iouNumber,
    date: (row[1] || '').trim(),
    employeeId: (row[2] || '').trim(),
    employeeName: (row[3] || '').trim(),
    position: (row[4] || '').trim(),
    section: (row[5] || '').trim(),
    items,
    totalAmount,
    amountInWords: (row[9] || '').trim() || amountToTakaWords(totalAmount),
    status: row[10] === 'redeemed' ? 'redeemed' : 'pending',
    redeemedDate: row[11] ? String(row[11]).trim() : undefined,
    issuedBy: row[12] ? String(row[12]).trim() : undefined,
    preparedBy: row[13] ? String(row[13]).trim() : undefined,
    createdAt: row[14] ? String(row[14]).trim() : new Date().toISOString(),
    employeeMobile: row[15] ? String(row[15]).trim() : undefined,
    smsStatus,
  };
}

async function sheetsFetch(url: string, accessToken: string, options: RequestInit = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string } })?.error?.message ||
      `Google Sheets request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export async function inspectSpreadsheet(
  spreadsheetId: string,
  accessToken: string
): Promise<SheetConfig> {
  const data = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets.properties.title`,
    accessToken
  )) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const firstSheetTitle = data.sheets?.[0]?.properties?.title;
  if (!firstSheetTitle) {
    throw new Error('Could not detect any worksheet tab in this spreadsheet.');
  }

  return {
    spreadsheetId,
    spreadsheetTitle: data.properties?.title || 'Nayem Knit Wear Ltd. - IOU Ledger',
    sheetName: firstSheetTitle,
  };
}

export async function createIOUSpreadsheet(
  accessToken: string,
  initialRecords: IOURecord[]
): Promise<SheetConfig> {
  const created = (await sheetsFetch('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: 'Nayem Knit Wear Ltd. - IOU Ledger' },
      sheets: [{ properties: { title: 'IOU_Records' } }],
    }),
  })) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const spreadsheetId = created.spreadsheetId;
  const sheetName = created.sheets?.[0]?.properties?.title || 'IOU_Records';

  const values = [SHEET_HEADERS, ...initialRecords.map(recordToRow)];
  const range = encodeSheetRange(sheetName, `A1:Q${values.length}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetTitle: created.properties?.title || 'Nayem Knit Wear Ltd. - IOU Ledger',
    sheetName,
  };
}

export async function fetchRecordsFromSheet(
  spreadsheetId: string,
  sheetName: string,
  accessToken: string
): Promise<IOURecord[]> {
  const range = encodeSheetRange(sheetName, 'A1:Q');
  const data = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}`,
    accessToken
  )) as { values?: string[][] };

  const rows = data.values || [];
  if (rows.length === 0) {
    // Initialize header row on empty sheet
    const headerRange = encodeSheetRange(sheetName, 'A1:Q1');
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${headerRange}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [SHEET_HEADERS] }),
      }
    );
    return [];
  }

  const parsed: IOURecord[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (i === 0 && rows[0][0] === 'IOU No') continue;
    const rec = rowToRecord(rows[i]);
    if (rec) parsed.push(rec);
  }
  return parsed;
}

export async function appendRecordToSheet(
  spreadsheetId: string,
  sheetName: string,
  record: IOURecord,
  accessToken: string
): Promise<void> {
  const range = encodeSheetRange(sheetName, 'A:Q');
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ values: [recordToRow(record)] }),
    }
  );
}

export async function updateSingleRecordInSheet(
  spreadsheetId: string,
  sheetName: string,
  record: IOURecord,
  accessToken: string
): Promise<void> {
  // Fetch ONLY Column A (IOU No.) to locate the row index without reading any other user's data
  const colRange = encodeSheetRange(sheetName, 'A1:A');
  const data = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${colRange}`,
    accessToken
  )) as { values?: string[][] };

  const rows = data.values || [];
  const targetLower = record.iouNumber.trim().toLowerCase();
  const matchIdx = rows.findIndex((r) => (r[0] || '').trim().toLowerCase() === targetLower);

  if (matchIdx >= 0) {
    const rowNum = matchIdx + 1;
    const rowRange = encodeSheetRange(sheetName, `A${rowNum}:Q${rowNum}`);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${rowRange}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [recordToRow(record)] }),
      }
    );
  } else {
    await appendRecordToSheet(spreadsheetId, sheetName, record, accessToken);
  }
}

export async function overwriteAllRecordsInSheet(
  spreadsheetId: string,
  sheetName: string,
  records: IOURecord[],
  accessToken: string
): Promise<void> {
  const clearRange = encodeSheetRange(sheetName, 'A2:Q');
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${clearRange}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const values = [SHEET_HEADERS, ...records.map(recordToRow)];
  const writeRange = encodeSheetRange(sheetName, `A1:Q${values.length}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${writeRange}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );
}

export interface SmsLogEntry {
  id: string;
  iouNumber: string;
  phone: string;
  eventType: string;
  status: string;
  detail: string;
  createdAt: string;
}

export interface SiteFullBackupPayload {
  schemaVersion: 2;
  appName: string;
  exportedAt: string;
  exportedBy: OperatorUser;
  scope: 'all_users' | 'operator_only';
  sheetConfig: SheetConfig | null;
  iouRecords: IOURecord[];
  smsLogs: SmsLogEntry[];
  operatorAccounts: OperatorUser[];
  employeeDirectory?: Employee[];
}

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export const DRIVE_BACKUP_FOLDER_NAME = 'Nayem Knit Wear Ltd - IOU Backups';

export async function ensureDriveBackupFolder(
  accessToken: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const safeName = DRIVE_BACKUP_FOLDER_NAME.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const fields = encodeURIComponent('files(id,name,webViewLink)');
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=1&fields=${fields}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const listData = (await listRes.json().catch(() => ({}))) as {
    files?: Array<{ id: string; name: string; webViewLink?: string }>;
    error?: { message?: string };
  };
  if (!listRes.ok) {
    throw new Error(listData.error?.message || `Google Drive folder lookup failed (${listRes.status})`);
  }
  if (listData.files && listData.files[0]?.id) {
    return listData.files[0];
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: DRIVE_BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  const created = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    webViewLink?: string;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.id) {
    throw new Error(created.error?.message || `Could not create Drive backup folder (${createRes.status})`);
  }
  return {
    id: created.id,
    name: created.name || DRIVE_BACKUP_FOLDER_NAME,
    webViewLink: created.webViewLink,
  };
}

export async function listDriveIouBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const q = encodeURIComponent("name contains 'Nayem_IOU_Backup_' and trashed = false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink,size)');
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=15&fields=${fields}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    files?: DriveBackupFile[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Drive request failed (${res.status})`);
  }
  return Array.isArray(data.files) ? data.files : [];
}

export async function uploadFullSiteBackupToDrive(
  fileName: string,
  payload: SiteFullBackupPayload,
  accessToken: string
): Promise<{ file: DriveBackupFile; folderName: string; folderLink?: string }> {
  const folder = await ensureDriveBackupFolder(accessToken);
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folder.id],
  };
  const boundary = `nkw_boundary_${Date.now()}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(payload, null, 2)}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const data = (await res.json().catch(() => ({}))) as DriveBackupFile & {
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message || `Google Drive upload failed (${res.status})`);
  }
  return { file: data, folderName: folder.name, folderLink: folder.webViewLink };
}

export async function uploadIouBackupToDrive(
  fileName: string,
  records: IOURecord[],
  accessToken: string
): Promise<DriveBackupFile> {
  const folder = await ensureDriveBackupFolder(accessToken);
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folder.id],
  };
  const boundary = `nkw_boundary_${Date.now()}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(records, null, 2)}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const data = (await res.json().catch(() => ({}))) as DriveBackupFile & {
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message || `Google Drive upload failed (${res.status})`);
  }
  return data;
}

export async function downloadDriveBackupRecords(
  fileId: string,
  accessToken: string
): Promise<{ records: IOURecord[]; exportedAt?: string; schemaVersion: 1 | 2 }> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Failed to download backup (${res.status})`);
  }
  const parsed = await res.json();
  if (Array.isArray(parsed)) {
    return { records: parsed as IOURecord[], schemaVersion: 1 };
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { iouRecords?: unknown }).iouRecords)) {
    const full = parsed as SiteFullBackupPayload;
    return {
      records: full.iouRecords,
      exportedAt: full.exportedAt,
      schemaVersion: 2,
    };
  }
  throw new Error('This backup file does not contain a valid IOU backup format.');
}

async function ensureSheetTabsExist(
  spreadsheetId: string,
  requiredTitles: string[],
  accessToken: string
): Promise<void> {
  const meta = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=sheets.properties.title`,
    accessToken
  )) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const existing = new Set(
    (meta.sheets || []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
  );
  const requests = requiredTitles
    .filter((title) => !existing.has(title))
    .map((title) => ({
      addSheet: {
        properties: { title },
      },
    }));
  if (requests.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
  }
}

async function writeSheetTabValues(
  spreadsheetId: string,
  sheetName: string,
  endCol: string,
  values: Array<Array<string | number>>,
  accessToken: string
): Promise<void> {
  const clearRange = encodeSheetRange(sheetName, `A:${endCol}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${clearRange}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );
  if (values.length === 0) return;
  const writeRange = encodeSheetRange(sheetName, `A1:${endCol}${values.length}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${writeRange}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );
}

export async function backupAllTabsToSheet(
  spreadsheetId: string,
  mainSheetName: string,
  payload: SiteFullBackupPayload,
  accessToken: string
): Promise<{ updatedTabs: string[] }> {
  const tabTitles = [mainSheetName, 'SMS_Logs', 'Operators', 'Summary_Report'];
  if (payload.employeeDirectory && payload.employeeDirectory.length > 0) {
    tabTitles.push('Employees');
  }

  await ensureSheetTabsExist(spreadsheetId, tabTitles, accessToken);

  // 1. Primary IOU ledger tab (keeps exact A:Q schema compatible with live sync/pull)
  await overwriteAllRecordsInSheet(spreadsheetId, mainSheetName, payload.iouRecords, accessToken);

  // 2. SMS Dispatch Logs tab
  const smsValues: Array<Array<string | number>> = [
    ['Log ID', 'IOU No', 'Phone', 'Event Type', 'Status', 'Detail', 'Created At'],
    ...payload.smsLogs.map((l) => [
      l.id,
      l.iouNumber,
      l.phone,
      l.eventType,
      l.status,
      l.detail || '',
      l.createdAt,
    ]),
  ];
  await writeSheetTabValues(spreadsheetId, 'SMS_Logs', 'G', smsValues, accessToken);

  // 3. Operator Accounts metadata tab (no passwords/hashes ever)
  const opValues: Array<Array<string | number>> = [
    ['User ID', 'Display Name', 'Role'],
    ...payload.operatorAccounts.map((u) => [u.id, u.name, u.role]),
  ];
  await writeSheetTabValues(spreadsheetId, 'Operators', 'C', opValues, accessToken);

  // 4. Department Summary & Backup Metadata tab
  const deptMap = new Map<
    string,
    { slips: number; total: number; redeemed: number; pending: number }
  >();
  let totalGross = 0;
  let totalRedeemed = 0;
  let totalPending = 0;
  for (const r of payload.iouRecords) {
    totalGross += r.totalAmount;
    const isRedeemed = r.status === 'redeemed';
    if (isRedeemed) totalRedeemed += r.totalAmount;
    else totalPending += r.totalAmount;
    const cur = deptMap.get(r.section) || { slips: 0, total: 0, redeemed: 0, pending: 0 };
    cur.slips += 1;
    cur.total += r.totalAmount;
    if (isRedeemed) cur.redeemed += r.totalAmount;
    else cur.pending += r.totalAmount;
    deptMap.set(r.section, cur);
  }
  const summaryValues: Array<Array<string | number>> = [
    ['Nayem Knit Wear Ltd. — Full Site Backup Summary'],
    ['Backup Timestamp', payload.exportedAt],
    ['Exported By', `${payload.exportedBy.name} (${payload.exportedBy.id})`],
    ['Scope', payload.scope],
    ['Total IOU Vouchers', payload.iouRecords.length],
    ['Gross Disbursed (Tk.)', totalGross],
    ['Redeemed / Settled (Tk.)', totalRedeemed],
    ['Pending Balance (Tk.)', totalPending],
    ['SMS Logs Backed Up', payload.smsLogs.length],
    ['Employees Backed Up', payload.employeeDirectory?.length || 0],
    [],
    ['Department / Section', 'Slips', 'Total Disbursed (Tk.)', 'Redeemed (Tk.)', 'Pending (Tk.)', 'Settlement %'],
    ...Array.from(deptMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .map(([section, d]) => [
        section,
        d.slips,
        d.total,
        d.redeemed,
        d.pending,
        d.total > 0 ? `${Math.round((d.redeemed / d.total) * 100)}%` : '0%',
      ]),
  ];
  await writeSheetTabValues(spreadsheetId, 'Summary_Report', 'F', summaryValues, accessToken);

  // 5. Full Employee Directory tab (Admin backup)
  if (payload.employeeDirectory && payload.employeeDirectory.length > 0) {
    const empValues: Array<Array<string | number>> = [
      ['SL', 'Employee ID', 'Name', 'Department', 'Designation', 'Mobile'],
      ...payload.employeeDirectory.map((e) => [
        e.sl,
        e.id,
        e.name,
        e.department,
        e.designation,
        e.mobile || '',
      ]),
    ];
    await writeSheetTabValues(spreadsheetId, 'Employees', 'F', empValues, accessToken);
  }

  return { updatedTabs: tabTitles };
}

export async function deleteDriveBackupFile(fileId: string, accessToken: string): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || `Google Drive delete failed (${res.status})`);
  }
}

export interface GoogleContactMatch {
  name: string;
  phone: string;
}

export async function searchGoogleContacts(
  queryText: string,
  accessToken: string
): Promise<GoogleContactMatch[]> {
  const q = queryText.trim();
  if (!q) return [];
  const res = await fetch(
    `https://people.googleapis.com/v1/people:searchContacts?query=${encodeURIComponent(
      q
    )}&readMask=names,phoneNumbers&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    results?: Array<{
      person?: {
        names?: Array<{ displayName?: string }>;
        phoneNumbers?: Array<{ value?: string }>;
      };
    }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Contacts lookup failed (${res.status})`);
  }

  const matches: GoogleContactMatch[] = [];
  for (const item of data.results || []) {
    const name = item.person?.names?.[0]?.displayName?.trim() || q;
    const phone = item.person?.phoneNumbers?.[0]?.value?.trim() || '';
    if (phone) {
      matches.push({ name, phone });
    }
  }
  return matches;
}

