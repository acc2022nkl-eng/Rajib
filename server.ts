import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, '.data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SHEET_CONFIG_FILE = path.join(DATA_DIR, 'sheet-config.json');
const SMS_LOG_FILE = path.join(DATA_DIR, 'sms-log.json');
const IOUS_FILE = path.join(DATA_DIR, 'ious.json');

// Session signing secret: use process.env if provided, otherwise ephemeral random 32-byte key in memory
const SESSION_SECRET: Buffer = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

interface StoredUser {
  id: string;
  name: string;
  role: 'admin' | 'operator';
  salt: string;
  hash: string;
}

interface SessionUser {
  id: string;
  name: string;
  role: 'admin' | 'operator';
}

interface SheetConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetName: string;
  updatedAt: string;
  updatedBy: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: SessionUser;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasswordHash(password: string, salt: string, expectedHashHex: string): boolean {
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

interface EnvUserEntry {
  id: string;
  password: string;
  name: string;
  role: 'admin' | 'operator';
}

function getEnvUsers(): EnvUserEntry[] | null {
  const u1Id = (process.env.USER_1_ID || '').trim();
  const u1Pw = process.env.USER_1_PASSWORD || '';
  const u2Id = (process.env.USER_2_ID || '').trim();
  const u2Pw = process.env.USER_2_PASSWORD || '';
  const u3Id = (process.env.USER_3_ID || '').trim();
  const u3Pw = process.env.USER_3_PASSWORD || '';

  if (u1Id && u1Pw && u2Id && u2Pw && u3Id && u3Pw) {
    return [
      { id: u1Id, password: u1Pw, name: 'Accounts Manager (Admin)', role: 'admin' },
      { id: u2Id, password: u2Pw, name: 'Accounts Officer 1', role: 'operator' },
      { id: u3Id, password: u3Pw, name: 'Accounts Officer 2', role: 'operator' },
    ];
  }
  return null;
}

function readStoredUsersFile(): StoredUser[] | null {
  try {
    if (!fs.existsSync(USERS_FILE)) return null;
    const raw = fs.readFileSync(USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 3) {
      return parsed as StoredUser[];
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredUsersFile(users: StoredUser[]): void {
  ensureDataDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function readSheetConfigFile(): SheetConfig | null {
  try {
    if (!fs.existsSync(SHEET_CONFIG_FILE)) return null;
    const raw = fs.readFileSync(SHEET_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as SheetConfig;
    if (parsed && typeof parsed.spreadsheetId === 'string' && parsed.spreadsheetId.trim()) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeSheetConfigFile(config: SheetConfig): void {
  ensureDataDir();
  fs.writeFileSync(SHEET_CONFIG_FILE, JSON.stringify(config, null, 2), { encoding: 'utf8' });
}

interface SmsLogEntry {
  id: string;
  iouNumber: string;
  date: string;
  totalAmount: number;
  employeeName: string;
  phone: string;
  eventType: 'issued' | 'redeemed' | 'reopened';
  messageText: string;
  provider: string;
  status: 'sent' | 'failed' | 'not_configured';
  detail: string;
  triggeredBy: string;
  createdAt: string;
}

function readSmsLogsFile(): SmsLogEntry[] {
  try {
    if (!fs.existsSync(SMS_LOG_FILE)) return [];
    const raw = fs.readFileSync(SMS_LOG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SmsLogEntry[]) : [];
  } catch {
    return [];
  }
}

function appendSmsLogFile(entry: SmsLogEntry): void {
  ensureDataDir();
  const existing = readSmsLogsFile();
  const next = [entry, ...existing].slice(0, 200);
  fs.writeFileSync(SMS_LOG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf8' });
}

interface ServerIOUItem {
  sl: number;
  purpose: string;
  amount: number;
}

interface ServerIOURecord {
  iouNumber: string;
  date: string;
  employeeId: string;
  employeeName: string;
  employeeMobile?: string;
  position: string;
  section: string;
  items: ServerIOUItem[];
  totalAmount: number;
  amountInWords: string;
  status: 'pending' | 'redeemed';
  redeemedDate?: string;
  issuedBy?: string;
  preparedBy?: string;
  smsStatus?: 'sent' | 'failed' | 'skipped' | 'not_configured';
  smsNote?: string;
  createdAt: string;
}

function readStoredIousFile(): ServerIOURecord[] {
  try {
    if (!fs.existsSync(IOUS_FILE)) return [];
    const raw = fs.readFileSync(IOUS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ServerIOURecord[]) : [];
  } catch {
    return [];
  }
}

function writeStoredIousFile(records: ServerIOURecord[]): void {
  ensureDataDir();
  fs.writeFileSync(IOUS_FILE, JSON.stringify(records, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function parseIOUSequenceServer(iouNumber: string): number | null {
  const match = String(iouNumber || '').match(/(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return Number.isFinite(num) ? num : null;
}

function computeNextSeqServer(records: ServerIOURecord[]): number {
  let maxSeq = 201;
  for (const r of records) {
    const seq = parseIOUSequenceServer(r.iouNumber);
    if (seq !== null && seq > maxSeq) maxSeq = seq;
  }
  return Math.max(202, maxSeq + 1);
}

function isRecordOwner(record: ServerIOURecord, user: SessionUser): boolean {
  const owner = (record.issuedBy || '').trim().toLowerCase();
  const actor = user.id.trim().toLowerCase();
  return Boolean(owner && actor && owner === actor);
}

function canReadRecord(record: ServerIOURecord, user: SessionUser): boolean {
  return user.role === 'admin' || isRecordOwner(record, user);
}

function canWriteRecord(record: ServerIOURecord, user: SessionUser): boolean {
  return user.role === 'admin' || isRecordOwner(record, user);
}

function getTodayISOServer(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function validateAndBuildRecord(
  raw: Record<string, unknown>,
  actor: SessionUser,
  existing?: ServerIOURecord
): ServerIOURecord | { error: string } {
  const iouNumber = typeof raw.iouNumber === 'string' ? raw.iouNumber.trim() : '';
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const employeeId = typeof raw.employeeId === 'string' ? raw.employeeId.trim() : '';
  const employeeName = typeof raw.employeeName === 'string' ? raw.employeeName.trim() : '';
  const position = typeof raw.position === 'string' ? raw.position.trim() : '';
  const section = typeof raw.section === 'string' ? raw.section.trim() : '';
  const amountInWords = typeof raw.amountInWords === 'string' ? raw.amountInWords.trim() : '';
  const rawMobile = typeof raw.employeeMobile === 'string' ? raw.employeeMobile.trim() : '';
  const employeeMobile = rawMobile ? normalizeBDMobileServer(rawMobile) || rawMobile : undefined;

  if (!iouNumber || !/^[A-Za-z0-9-_]{3,32}$/.test(iouNumber)) {
    return { error: 'Valid IOU Number is required.' };
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: 'Valid IOU Date (YYYY-MM-DD) is required.' };
  }
  if (!employeeId || !employeeName) {
    return { error: 'Employee ID and Employee Name are required.' };
  }

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: ServerIOUItem[] = rawItems
    .slice(0, 5)
    .map((it, idx) => {
      const entry = it as { sl?: unknown; purpose?: unknown; amount?: unknown };
      return {
        sl: Number(entry?.sl) || idx + 1,
        purpose: typeof entry?.purpose === 'string' ? entry.purpose.trim() : '',
        amount: Number(entry?.amount) || 0,
      };
    })
    .filter((it) => it.purpose !== '' && Number.isFinite(it.amount) && it.amount > 0);

  if (items.length === 0) {
    return { error: 'At least one Purpose of Fund and positive Amount is required.' };
  }

  const totalAmount = items.reduce((sum, it) => sum + it.amount, 0);
  const status: 'pending' | 'redeemed' = raw.status === 'redeemed' ? 'redeemed' : 'pending';
  const redeemedDate =
    status === 'redeemed'
      ? typeof raw.redeemedDate === 'string' && raw.redeemedDate.trim()
        ? raw.redeemedDate.trim()
        : getTodayISOServer()
      : undefined;

  const rawSmsStatus = typeof raw.smsStatus === 'string' ? raw.smsStatus : undefined;
  const smsStatus: ServerIOURecord['smsStatus'] =
    rawSmsStatus === 'sent' ||
    rawSmsStatus === 'failed' ||
    rawSmsStatus === 'skipped' ||
    rawSmsStatus === 'not_configured'
      ? rawSmsStatus
      : existing?.smsStatus;

  // Strict ownership: non-admin operators can ONLY stamp their own User ID
  const resolvedIssuedBy =
    actor.role === 'admin'
      ? existing?.issuedBy ||
        (typeof raw.issuedBy === 'string' && raw.issuedBy.trim() ? raw.issuedBy.trim() : actor.id)
      : actor.id;

  const preparedBy =
    typeof raw.preparedBy === 'string' && raw.preparedBy.trim()
      ? raw.preparedBy.trim()
      : existing?.preparedBy || `${actor.name} (${actor.id})`;

  return {
    iouNumber,
    date,
    employeeId,
    employeeName,
    employeeMobile,
    position,
    section,
    items,
    totalAmount,
    amountInWords,
    status,
    redeemedDate,
    issuedBy: resolvedIssuedBy,
    preparedBy,
    smsStatus,
    smsNote: typeof raw.smsNote === 'string' ? raw.smsNote : existing?.smsNote,
    createdAt: existing?.createdAt || (typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()),
  };
}

function normalizeBDMobileServer(raw: string): string {
  let digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    digits = digits.slice(2);
  } else if (digits.startsWith('008801') && digits.length === 15) {
    digits = digits.slice(4);
  } else if (digits.startsWith('001') && digits.length === 12) {
    digits = digits.slice(1);
  } else if (digits.startsWith('1') && digits.length === 10) {
    digits = `0${digits}`;
  }
  return digits;
}

function isValidBDMobileServer(normalized: string): boolean {
  return /^01[3-9]\d{8}$/.test(normalized);
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^127\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface SmsGatewayInfo {
  configured: boolean;
  provider: 'bulksmsbd' | 'greenweb' | 'twilio' | 'webhook' | null;
  senderId: string | null;
}

function getSmsGatewayInfo(): SmsGatewayInfo {
  const providerRaw = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
  const apiKey = (process.env.SMS_API_KEY || '').trim();
  const senderId = (process.env.SMS_SENDER_ID || '').trim() || null;
  const gatewayUrl = (process.env.SMS_GATEWAY_URL || '').trim();
  const twilioSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = (process.env.TWILIO_FROM_NUMBER || '').trim();

  if (providerRaw === 'twilio' || (!providerRaw && twilioSid && twilioToken && twilioFrom)) {
    return {
      configured: Boolean(twilioSid && twilioToken && twilioFrom),
      provider: 'twilio',
      senderId: twilioFrom || senderId,
    };
  }

  if (providerRaw === 'greenweb') {
    return { configured: Boolean(apiKey), provider: 'greenweb', senderId };
  }

  if (providerRaw === 'webhook' || (!providerRaw && gatewayUrl && apiKey)) {
    return {
      configured: Boolean(apiKey && isSafeExternalHttpsUrl(gatewayUrl)),
      provider: 'webhook',
      senderId,
    };
  }

  if (providerRaw === 'bulksmsbd' || apiKey) {
    return { configured: Boolean(apiKey), provider: 'bulksmsbd', senderId };
  }

  return { configured: false, provider: null, senderId: null };
}

function signSessionToken(user: SessionUser): string {
  const payload = {
    sub: user.id,
    name: user.name,
    role: user.role,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token: string): SessionUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  if (!safeCompareStrings(sigB64, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (typeof parsed.sub !== 'string' || typeof parsed.name !== 'string') return null;
    return {
      id: parsed.sub,
      name: parsed.name,
      role: parsed.role === 'admin' ? 'admin' : 'operator',
    };
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  req.authUser = user;
  next();
}


// ---------------------------------------------------------------------------
// Persistent storage: Supabase Postgres (when SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are set), with the original local .data files as a
// development fallback. Data is loaded into memory at startup; every write
// updates memory at once and is then saved through a serialized, retrying queue.
// ---------------------------------------------------------------------------
let supabase: SupabaseClient | null = null;
let cacheUsers: StoredUser[] | null = null;
let cacheSheet: SheetConfig | null = null;
let cacheSms: SmsLogEntry[] = [];
let cacheIous: ServerIOURecord[] = [];
let cacheIouJson = new Map<string, string>(); // row id -> JSON of last saved record
let writeChain: Promise<void> = Promise.resolve();

function iouRowId(iouNumber: string): string {
  return String(iouNumber).trim().toLowerCase() || 'unknown';
}

function cleanForDb<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function enqueueWrite(label: string, task: () => Promise<void>): void {
  writeChain = writeChain.then(async () => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        await task();
        return;
      } catch (err) {
        console.error(`[supabase] ${label} failed (attempt ${attempt}/4):`, err);
        if (attempt < 4) await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  });
}

async function initStorage(): Promise<void> {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    console.warn(
      '[storage] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set: using local .data files. ' +
        'Data will be LOST on Render restarts/redeploys.'
    );
    return;
  }

  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const kvRes = await sb.from('nkl_kv').select('key,value');
  if (kvRes.error) {
    throw new Error(`Supabase: cannot read table nkl_kv (${kvRes.error.message}). Did you run the SQL setup?`);
  }
  const kv = new Map<string, unknown>();
  for (const row of kvRes.data ?? []) kv.set(String(row.key), row.value);

  const usersVal = kv.get('users');
  cacheUsers = Array.isArray(usersVal) && usersVal.length === 3 ? (usersVal as StoredUser[]) : null;

  const sheetVal = kv.get('sheetConfig') as SheetConfig | undefined;
  cacheSheet =
    sheetVal && typeof sheetVal.spreadsheetId === 'string' && sheetVal.spreadsheetId.trim() ? sheetVal : null;

  const smsVal = kv.get('smsLogs');
  cacheSms = Array.isArray(smsVal) ? (smsVal as SmsLogEntry[]) : [];

  const records: ServerIOURecord[] = [];
  cacheIouJson = new Map();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const res = await sb
      .from('nkl_ious')
      .select('id,data')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (res.error) {
      throw new Error(`Supabase: cannot read table nkl_ious (${res.error.message}). Did you run the SQL setup?`);
    }
    const rows = res.data ?? [];
    for (const row of rows) {
      const rec = row.data as ServerIOURecord;
      records.push(rec);
      cacheIouJson.set(String(row.id), JSON.stringify(rec));
    }
    if (rows.length < PAGE) break;
  }
  records.sort((a, b) => {
    const byDate = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    if (byDate !== 0) return byDate;
    return (parseIOUSequenceServer(b.iouNumber) ?? 0) - (parseIOUSequenceServer(a.iouNumber) ?? 0);
  });
  cacheIous = records;

  supabase = sb;
  console.log(
    `[storage] Supabase connected: users=${cacheUsers ? 3 : 0}, ious=${cacheIous.length}, smsLogs=${cacheSms.length}`
  );
}

function saveKv(sb: SupabaseClient, label: string, key: string, value: unknown): void {
  enqueueWrite(label, async () => {
    const { error } = await sb
      .from('nkl_kv')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) throw new Error(error.message);
  });
}

function readStoredUsers(): StoredUser[] | null {
  return supabase ? cacheUsers : readStoredUsersFile();
}

function writeStoredUsers(users: StoredUser[]): void {
  if (!supabase) return writeStoredUsersFile(users);
  cacheUsers = users;
  saveKv(supabase, 'users', 'users', cleanForDb(users));
}

function readSheetConfig(): SheetConfig | null {
  return supabase ? cacheSheet : readSheetConfigFile();
}

function writeSheetConfig(config: SheetConfig): void {
  if (!supabase) return writeSheetConfigFile(config);
  cacheSheet = config;
  saveKv(supabase, 'sheetConfig', 'sheetConfig', cleanForDb(config));
}

function readSmsLogs(): SmsLogEntry[] {
  return supabase ? cacheSms : readSmsLogsFile();
}

function appendSmsLog(entry: SmsLogEntry): void {
  if (!supabase) return appendSmsLogFile(entry);
  cacheSms = [entry, ...cacheSms].slice(0, 200);
  saveKv(supabase, 'smsLogs', 'smsLogs', cleanForDb(cacheSms));
}

function readStoredIous(): ServerIOURecord[] {
  return supabase ? cacheIous : readStoredIousFile();
}

function writeStoredIous(records: ServerIOURecord[]): void {
  if (!supabase) return writeStoredIousFile(records);
  const sb = supabase;
  const nextJson = new Map<string, string>();
  const toUpsert: Array<{ id: string; data: ServerIOURecord }> = [];
  for (const rec of records) {
    const id = iouRowId(rec.iouNumber);
    const clean = cleanForDb(rec);
    const json = JSON.stringify(clean);
    nextJson.set(id, json);
    if (cacheIouJson.get(id) !== json) toUpsert.push({ id, data: clean });
  }
  const toDelete: string[] = [];
  for (const id of cacheIouJson.keys()) {
    if (!nextJson.has(id)) toDelete.push(id);
  }

  cacheIous = records;
  cacheIouJson = nextJson;

  if (toUpsert.length === 0 && toDelete.length === 0) return;
  enqueueWrite('ious', async () => {
    for (let i = 0; i < toUpsert.length; i += 500) {
      const chunk = toUpsert.slice(i, i + 500).map((r) => ({
        id: r.id,
        data: r.data,
        updated_at: new Date().toISOString(),
      }));
      const { error } = await sb.from('nkl_ious').upsert(chunk, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    for (let i = 0; i < toDelete.length; i += 200) {
      const { error } = await sb.from('nkl_ious').delete().in('id', toDelete.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
  });
}

async function startServer() {
  await initStorage();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Check setup & auth status
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envUsers = getEnvUsers();
    if (envUsers) {
      res.json({
        initialized: true,
        envManaged: true,
        accounts: envUsers.map((u) => ({ id: u.id, name: u.name, role: u.role })),
      });
      return;
    }

    const stored = readStoredUsers();
    if (stored) {
      res.json({
        initialized: true,
        envManaged: false,
        accounts: stored.map((u) => ({ id: u.id, name: u.name, role: u.role })),
      });
      return;
    }

    res.json({
      initialized: false,
      envManaged: false,
      accounts: [
        { id: 'nkw-admin', name: 'Accounts Manager (Admin)', role: 'admin' },
        { id: 'nkw-user1', name: 'Accounts Officer 1', role: 'operator' },
        { id: 'nkw-user2', name: 'Accounts Officer 2', role: 'operator' },
      ],
    });
  });

  // One-time first-run setup for the 3 user accounts
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (getEnvUsers() || readStoredUsers()) {
      res.status(409).json({ error: 'Accounts are already configured.' });
      return;
    }

    const body = req.body as {
      users?: Array<{ id?: string; name?: string; role?: string; password?: string }>;
    };
    if (!body || !Array.isArray(body.users) || body.users.length !== 3) {
      res.status(400).json({ error: 'Exactly 3 user accounts must be provided.' });
      return;
    }

    const seenIds = new Set<string>();
    const prepared: StoredUser[] = [];

    for (let i = 0; i < body.users.length; i++) {
      const entry = body.users[i];
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      const password = typeof entry.password === 'string' ? entry.password : '';
      const role: 'admin' | 'operator' = i === 0 ? 'admin' : 'operator';

      if (!id || id.length < 3 || !/^[A-Za-z0-9._-]+$/.test(id)) {
        res.status(400).json({
          error: `User ${i + 1} ID must be at least 3 characters (letters, numbers, ., _, -).`,
        });
        return;
      }
      const lowerId = id.toLowerCase();
      if (seenIds.has(lowerId)) {
        res.status(400).json({ error: 'All 3 User IDs must be unique.' });
        return;
      }
      seenIds.add(lowerId);

      if (!name) {
        res.status(400).json({ error: `User ${i + 1} display name is required.` });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ error: `Password for ${id} must be at least 6 characters.` });
        return;
      }

      const { salt, hash } = hashPassword(password);
      prepared.push({ id, name, role, salt, hash });
    }

    writeStoredUsers(prepared);
    const firstUser: SessionUser = {
      id: prepared[0].id,
      name: prepared[0].name,
      role: prepared[0].role,
    };
    const token = signSessionToken(firstUser);
    res.status(201).json({ token, user: firstUser });
  });

  // Login endpoint
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = req.body as { userId?: string; password?: string };
    const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!userId || !password) {
      res.status(400).json({ error: 'User ID and Password are required.' });
      return;
    }

    const envUsers = getEnvUsers();
    if (envUsers) {
      const matched = envUsers.find((u) => u.id.toLowerCase() === userId.toLowerCase());
      if (!matched || !safeCompareStrings(password, matched.password)) {
        res.status(401).json({ error: 'Invalid User ID or Password.' });
        return;
      }
      const user: SessionUser = { id: matched.id, name: matched.name, role: matched.role };
      res.json({ token: signSessionToken(user), user });
      return;
    }

    const stored = readStoredUsers();
    if (!stored) {
      res.status(400).json({ error: 'Accounts have not been set up yet.' });
      return;
    }

    const matched = stored.find((u) => u.id.toLowerCase() === userId.toLowerCase());
    if (!matched || !verifyPasswordHash(password, matched.salt, matched.hash)) {
      res.status(401).json({ error: 'Invalid User ID or Password.' });
      return;
    }

    const user: SessionUser = { id: matched.id, name: matched.name, role: matched.role };
    res.json({ token: signSessionToken(user), user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  // Admin sees all 3 operator accounts; non-admin operators see strictly their own profile
  app.get('/api/auth/users', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const isAdmin = actor.role === 'admin';
    const envUsers = getEnvUsers();
    if (envUsers) {
      const visible = isAdmin
        ? envUsers.map((u) => ({ id: u.id, name: u.name, role: u.role }))
        : envUsers
            .filter((u) => u.id.toLowerCase() === actor.id.toLowerCase())
            .map((u) => ({ id: u.id, name: u.name, role: u.role }));
      res.json({
        envManaged: true,
        users: visible,
        currentUserRole: actor.role,
      });
      return;
    }
    const stored = readStoredUsers() || [];
    const visible = isAdmin
      ? stored.map((u) => ({ id: u.id, name: u.name, role: u.role }))
      : stored
          .filter((u) => u.id.toLowerCase() === actor.id.toLowerCase())
          .map((u) => ({ id: u.id, name: u.name, role: u.role }));
    res.json({
      envManaged: false,
      users: visible,
      currentUserRole: actor.role,
    });
  });

  app.post('/api/auth/update-user', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'Only Admin can update operator credentials.' });
      return;
    }
    if (getEnvUsers()) {
      res.status(400).json({ error: 'Accounts are managed via environment variables.' });
      return;
    }
    const stored = readStoredUsers();
    if (!stored) {
      res.status(400).json({ error: 'No stored accounts found.' });
      return;
    }

    const body = req.body as { targetId?: string; newName?: string; newPassword?: string };
    const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : '';
    const idx = stored.findIndex((u) => u.id.toLowerCase() === targetId.toLowerCase());
    if (idx < 0) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    if (typeof body.newName === 'string' && body.newName.trim()) {
      stored[idx].name = body.newName.trim();
    }
    if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
      if (body.newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }
      const { salt, hash } = hashPassword(body.newPassword);
      stored[idx].salt = salt;
      stored[idx].hash = hash;
    }

    writeStoredUsers(stored);
    res.json({
      users: stored.map((u) => ({ id: u.id, name: u.name, role: u.role })),
    });
  });

  // Self-service password change for any signed-in user
  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (getEnvUsers()) {
      res.status(400).json({ error: 'Passwords are managed via environment variables.' });
      return;
    }
    const stored = readStoredUsers();
    if (!stored) {
      res.status(400).json({ error: 'No stored accounts found.' });
      return;
    }

    const body = req.body as { currentPassword?: string; newPassword?: string };
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Current password and new password are required.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }

    const idx = stored.findIndex(
      (u) => u.id.toLowerCase() === (req.authUser?.id || '').toLowerCase()
    );
    if (idx < 0) {
      res.status(404).json({ error: 'Authenticated user not found.' });
      return;
    }

    if (!verifyPasswordHash(currentPassword, stored[idx].salt, stored[idx].hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const { salt, hash } = hashPassword(newPassword);
    stored[idx].salt = salt;
    stored[idx].hash = hash;
    writeStoredUsers(stored);

    res.json({ ok: true, message: 'Password updated successfully.' });
  });

  // Shared Google Sheet reference: Admin configures; operators only receive active config for writing their own rows
  app.get('/api/config/sheet', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ config: readSheetConfig() });
  });

  app.post('/api/config/sheet', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'Only Admin can configure or change the Google Sheet link.' });
      return;
    }
    const body = req.body as {
      spreadsheetId?: string;
      spreadsheetTitle?: string;
      sheetName?: string;
    };
    const spreadsheetId = typeof body?.spreadsheetId === 'string' ? body.spreadsheetId.trim() : '';
    const spreadsheetTitle =
      typeof body?.spreadsheetTitle === 'string' ? body.spreadsheetTitle.trim() : '';
    const sheetName = typeof body?.sheetName === 'string' ? body.sheetName.trim() : '';

    if (!spreadsheetId || !/^[A-Za-z0-9-_]{10,128}$/.test(spreadsheetId)) {
      res.status(400).json({ error: 'Invalid Google Spreadsheet ID.' });
      return;
    }
    if (!sheetName) {
      res.status(400).json({ error: 'Sheet tab name is required.' });
      return;
    }

    const nextConfig: SheetConfig = {
      spreadsheetId,
      spreadsheetTitle: spreadsheetTitle || 'Nayem Knit Wear Ltd. - IOU Ledger',
      sheetName,
      updatedAt: new Date().toISOString(),
      updatedBy: req.authUser?.id || 'unknown',
    };
    writeSheetConfig(nextConfig);
    res.json({ config: nextConfig });
  });

  // Strict Per-User & Admin-Only IOU Ledger APIs
  app.get('/api/ious', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const allRecords = readStoredIous();
    const visibleRecords = allRecords.filter((rec) => canReadRecord(rec, actor));
    res.json({
      records: visibleRecords,
      nextSeq: computeNextSeqServer(allRecords),
    });
  });

  app.post('/api/ious', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const body = (req.body || {}) as Record<string, unknown>;
    const rawIouNumber = typeof body.iouNumber === 'string' ? body.iouNumber.trim() : '';

    const allRecords = readStoredIous();
    const existingIdx = allRecords.findIndex(
      (r) => r.iouNumber.toLowerCase() === rawIouNumber.toLowerCase()
    );
    const existing = existingIdx >= 0 ? allRecords[existingIdx] : undefined;

    if (existing && !canWriteRecord(existing, actor)) {
      res.status(403).json({
        error: 'Access denied: You cannot read or overwrite another user’s IOU voucher.',
      });
      return;
    }

    const built = validateAndBuildRecord(body, actor, existing);
    if ('error' in built) {
      res.status(400).json({ error: built.error });
      return;
    }

    const nextAll = [...allRecords];
    if (existingIdx >= 0) {
      nextAll[existingIdx] = built;
    } else {
      nextAll.unshift(built);
    }
    writeStoredIous(nextAll);

    res.status(existingIdx >= 0 ? 200 : 201).json({
      record: built,
      nextSeq: computeNextSeqServer(nextAll),
    });
  });

  app.patch('/api/ious/:iouNumber/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const targetIou = String(req.params.iouNumber || '').trim();
    const allRecords = readStoredIous();
    const idx = allRecords.findIndex((r) => r.iouNumber.toLowerCase() === targetIou.toLowerCase());

    if (idx < 0) {
      res.status(404).json({ error: 'IOU voucher not found.' });
      return;
    }

    const existing = allRecords[idx];
    if (!canWriteRecord(existing, actor)) {
      res.status(403).json({
        error: 'Access denied: You cannot modify the status of another user’s IOU voucher.',
      });
      return;
    }

    const nextStatus: 'pending' | 'redeemed' =
      existing.status === 'redeemed' ? 'pending' : 'redeemed';
    const updated: ServerIOURecord = {
      ...existing,
      status: nextStatus,
      redeemedDate: nextStatus === 'redeemed' ? getTodayISOServer() : undefined,
    };

    const nextAll = [...allRecords];
    nextAll[idx] = updated;
    writeStoredIous(nextAll);

    res.json({ record: updated });
  });

  app.delete('/api/ious/:iouNumber', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const targetIou = String(req.params.iouNumber || '').trim();
    const allRecords = readStoredIous();
    const idx = allRecords.findIndex((r) => r.iouNumber.toLowerCase() === targetIou.toLowerCase());

    if (idx < 0) {
      res.status(404).json({ error: 'IOU voucher not found.' });
      return;
    }

    const existing = allRecords[idx];
    if (!canWriteRecord(existing, actor)) {
      res.status(403).json({
        error: 'Access denied: You cannot delete another user’s IOU voucher.',
      });
      return;
    }

    const nextAll = allRecords.filter((_, i) => i !== idx);
    writeStoredIous(nextAll);

    res.json({ ok: true, nextSeq: computeNextSeqServer(nextAll) });
  });

  app.post('/api/ious/import', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({
        error: 'Access denied: Only Admin can import or restore full ledger records.',
      });
      return;
    }
    const body = req.body as { records?: unknown };
    if (!Array.isArray(body?.records)) {
      res.status(400).json({ error: 'Invalid records payload.' });
      return;
    }

    const sanitized: ServerIOURecord[] = [];
    for (const item of body.records) {
      if (!item || typeof item !== 'object') continue;
      const built = validateAndBuildRecord(item as Record<string, unknown>, actor);
      if (!('error' in built)) {
        sanitized.push(built);
      }
    }

    writeStoredIous(sanitized);
    res.json({
      records: sanitized,
      nextSeq: computeNextSeqServer(sanitized),
    });
  });

  app.post('/api/ious/clear', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const allRecords = readStoredIous();
    if (actor.role === 'admin') {
      writeStoredIous([]);
      res.json({ ok: true, records: [], nextSeq: 202 });
      return;
    }

    // Non-admin operator can clear strictly their own records; other users' records remain intact
    const remainingOthers = allRecords.filter((rec) => !isRecordOwner(rec, actor));
    writeStoredIous(remainingOthers);
    res.json({
      ok: true,
      records: [],
      nextSeq: computeNextSeqServer(remainingOthers),
    });
  });

  // SMS Gateway status & audit logs (never exposes API keys; scoped by role)
  app.get('/api/sms/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json(getSmsGatewayInfo());
  });

  app.get('/api/sms/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const allLogs = readSmsLogs();
    const visibleLogs =
      actor.role === 'admin'
        ? allLogs
        : allLogs.filter((l) => (l.triggeredBy || '').trim().toLowerCase() === actor.id.toLowerCase());
    res.json({ logs: visibleLogs.slice(0, 50) });
  });

  // Automatic IOU SMS Dispatch (on issue AND on status change)
  app.post('/api/sms/send', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const actor = req.authUser!;
    const body = req.body as {
      phone?: string;
      iouNumber?: string;
      date?: string;
      totalAmount?: number;
      employeeName?: string;
      eventType?: string;
      statusDate?: string;
    };

    const normalizedPhone = normalizeBDMobileServer(body?.phone || '');
    const iouNumber = typeof body?.iouNumber === 'string' ? body.iouNumber.trim() : '';
    const date = typeof body?.date === 'string' ? body.date.trim() : '';
    const employeeName = typeof body?.employeeName === 'string' ? body.employeeName.trim() : '';
    const statusDate = typeof body?.statusDate === 'string' ? body.statusDate.trim() : '';
    const eventType: 'issued' | 'redeemed' | 'reopened' =
      body?.eventType === 'redeemed' || body?.eventType === 'reopened'
        ? body.eventType
        : 'issued';
    const totalAmount = Number(body?.totalAmount);

    if (!isValidBDMobileServer(normalizedPhone)) {
      res.status(400).json({
        error: 'Invalid Bangladesh mobile number. Expected 11 digits starting with 01 (e.g. 017XXXXXXXX).',
      });
      return;
    }
    if (!iouNumber || !date || !Number.isFinite(totalAmount) || totalAmount <= 0) {
      res.status(400).json({ error: 'Valid IOU No., Date, and Amount (> 0) are required for SMS.' });
      return;
    }

    // Enforce IOU ownership before allowing SMS dispatch or status logging
    const existingRecord = readStoredIous().find(
      (r) => r.iouNumber.toLowerCase() === iouNumber.toLowerCase()
    );
    if (existingRecord && !canWriteRecord(existingRecord, actor)) {
      res.status(403).json({
        error: 'Access denied: You cannot dispatch SMS for another user’s IOU voucher.',
      });
      return;
    }

    const formattedAmt = new Intl.NumberFormat('en-IN', {
      maximumFractionDigits: 2,
    }).format(totalAmount);
    const namePart = employeeName ? ` (${employeeName})` : '';
    let messageText: string;
    if (eventType === 'redeemed') {
      const settledOn = statusDate ? ` on ${statusDate}` : '';
      messageText = `Nayem Knit Wear Ltd.: IOU Settled/Redeemed${namePart}. IOU No: ${iouNumber}, Date: ${date}, Value: Tk. ${formattedAmt}. Status: Redeemed${settledOn}. Thank you.`;
    } else if (eventType === 'reopened') {
      messageText = `Nayem Knit Wear Ltd.: IOU Status Changed to Pending${namePart}. IOU No: ${iouNumber}, Date: ${date}, Value: Tk. ${formattedAmt}. Please redeem within 5 working days.`;
    } else {
      messageText = `Nayem Knit Wear Ltd.: IOU Issued${namePart}. IOU No: ${iouNumber}, Date: ${date}, Value: Tk. ${formattedAmt}. Please redeem within 5 working days.`;
    }

    const gateway = getSmsGatewayInfo();
    const triggeredBy = req.authUser?.id || 'unknown';

    if (!gateway.configured || !gateway.provider) {
      appendSmsLog({
        id: `sms-${Date.now()}`,
        iouNumber,
        date,
        totalAmount,
        employeeName,
        phone: normalizedPhone,
        eventType,
        messageText,
        provider: 'none',
        status: 'not_configured',
        detail: 'SMS gateway secrets are not configured on the server.',
        triggeredBy,
        createdAt: new Date().toISOString(),
      });
      res.json({
        ok: false,
        configured: false,
        status: 'not_configured',
        provider: null,
        normalizedPhone,
        eventType,
        messageText,
        error: 'Server SMS gateway is not configured yet (add SMS_API_KEY in Secrets).',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      let ok = false;
      let detail = '';

      if (gateway.provider === 'bulksmsbd') {
        const apiKey = (process.env.SMS_API_KEY || '').trim();
        const senderId = (process.env.SMS_SENDER_ID || '8809617613541').trim();
        const params = new URLSearchParams({
          api_key: apiKey,
          type: 'text',
          number: `88${normalizedPhone}`,
          senderid: senderId,
          message: messageText,
        });
        const resp = await fetch(`https://bulksmsbd.net/api/smsapi?${params.toString()}`, {
          method: 'POST',
          signal: controller.signal,
        });
        const json = (await resp.json().catch(() => null)) as {
          response_code?: number;
          success_message?: string;
          error_message?: string;
        } | null;
        if (resp.ok && json && (json.response_code === 202 || json.success_message)) {
          ok = true;
          detail = json.success_message || 'Accepted by BulkSMSBD';
        } else {
          detail = json?.error_message || `BulkSMSBD HTTP ${resp.status}`;
        }
      } else if (gateway.provider === 'greenweb') {
        const token = (process.env.SMS_API_KEY || '').trim();
        const form = new URLSearchParams({
          token,
          to: normalizedPhone,
          message: messageText,
        });
        const resp = await fetch('https://api.bdbulksms.net/api.php?json', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
          signal: controller.signal,
        });
        const text = await resp.text();
        if (resp.ok && /"status"\s*:\s*"SENT"/i.test(text)) {
          ok = true;
          detail = 'Accepted by GreenWeb SMS';
        } else {
          detail = text.slice(0, 180) || `GreenWeb HTTP ${resp.status}`;
        }
      } else if (gateway.provider === 'twilio') {
        const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
        const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
        const from = (process.env.TWILIO_FROM_NUMBER || '').trim();
        const authBasic = Buffer.from(`${sid}:${token}`, 'utf8').toString('base64');
        const form = new URLSearchParams({
          To: `+88${normalizedPhone}`,
          From: from,
          Body: messageText,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${authBasic}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: form.toString(),
            signal: controller.signal,
          }
        );
        const json = (await resp.json().catch(() => null)) as {
          sid?: string;
          message?: string;
        } | null;
        if (resp.ok && json?.sid) {
          ok = true;
          detail = `Twilio SID ${json.sid}`;
        } else {
          detail = json?.message || `Twilio HTTP ${resp.status}`;
        }
      } else if (gateway.provider === 'webhook') {
        const gatewayUrl = (process.env.SMS_GATEWAY_URL || '').trim();
        const apiKey = (process.env.SMS_API_KEY || '').trim();
        if (!isSafeExternalHttpsUrl(gatewayUrl)) {
          throw new Error('SMS_GATEWAY_URL must be a valid public HTTPS URL.');
        }
        const resp = await fetch(gatewayUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            to: `+88${normalizedPhone}`,
            localPhone: normalizedPhone,
            senderId: gateway.senderId,
            iouNumber,
            date,
            totalAmount,
            employeeName,
            eventType,
            statusDate: statusDate || undefined,
            message: messageText,
          }),
          signal: controller.signal,
        });
        if (resp.ok) {
          ok = true;
          detail = `Webhook HTTP ${resp.status}`;
        } else {
          detail = `Webhook HTTP ${resp.status}`;
        }
      }

      appendSmsLog({
        id: `sms-${Date.now()}`,
        iouNumber,
        date,
        totalAmount,
        employeeName,
        phone: normalizedPhone,
        eventType,
        messageText,
        provider: gateway.provider,
        status: ok ? 'sent' : 'failed',
        detail,
        triggeredBy,
        createdAt: new Date().toISOString(),
      });

      // Persist SMS status on the server IOU record if owned/allowed
      const currentIous = readStoredIous();
      const targetIdx = currentIous.findIndex(
        (r) => r.iouNumber.toLowerCase() === iouNumber.toLowerCase()
      );
      if (targetIdx >= 0 && canWriteRecord(currentIous[targetIdx], actor)) {
        currentIous[targetIdx] = {
          ...currentIous[targetIdx],
          employeeMobile: normalizedPhone || currentIous[targetIdx].employeeMobile,
          smsStatus: ok ? 'sent' : 'failed',
          smsNote: detail || undefined,
        };
        writeStoredIous(currentIous);
      }

      res.json({
        ok,
        configured: true,
        status: ok ? 'sent' : 'failed',
        provider: gateway.provider,
        normalizedPhone,
        eventType,
        messageText,
        detail,
        error: ok ? undefined : detail,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMS gateway request failed.';
      appendSmsLog({
        id: `sms-${Date.now()}`,
        iouNumber,
        date,
        totalAmount,
        employeeName,
        phone: normalizedPhone,
        eventType,
        messageText,
        provider: gateway.provider,
        status: 'failed',
        detail: msg,
        triggeredBy,
        createdAt: new Date().toISOString(),
      });
      res.status(502).json({
        ok: false,
        configured: true,
        status: 'failed',
        provider: gateway.provider,
        normalizedPhone,
        eventType,
        messageText,
        error: msg,
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Vite dev middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
