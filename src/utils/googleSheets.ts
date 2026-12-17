import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { IOURecord, SheetConfig } from '../types/iou';
import { amountToTakaWords } from './numberToWords';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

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
