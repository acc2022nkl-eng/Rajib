import employeesData from '../data/employees.json';
import { Employee, IOURecord } from '../types/iou';
import { amountToTakaWords } from './numberToWords';

export const EMPLOYEES: Employee[] = employeesData as Employee[];

const STORAGE_KEY_RECORDS = 'nkw_iou_records_v1';
const STORAGE_KEY_NEXT_SEQ = 'nkw_iou_next_seq_v1';
export const DEFAULT_START_SEQUENCE = 202; // Matches Nayem_Knit_Wear_IOU_Slips.pdf (IOU-00202)

export function formatIOUNumber(seq: number): string {
  const safeSeq = Math.max(1, Math.floor(seq));
  return `IOU-${String(safeSeq).padStart(5, '0')}`;
}

export function parseIOUSequence(iouNumber: string): number | null {
  const match = iouNumber.match(/(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return Number.isFinite(num) ? num : null;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function offsetDateISO(daysAgo: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysAgo);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Counts working days (excluding Friday, Bangladesh weekend) between issue date and today.
 */
export function getWorkingDaysElapsed(issueDateISO: string): number {
  const start = new Date(`${issueDateISO}T00:00:00`);
  const end = new Date(`${getTodayISO()}T00:00:00`);
  if (Number.isNaN(start.getTime()) || start >= end) return 0;

  let workingDays = 0;
  const cursor = new Date(start);
  while (cursor < end) {
    cursor.setDate(cursor.getDate() + 1);
    // Friday is day 5 in JS Date.getDay()
    if (cursor.getDay() !== 5) {
      workingDays++;
    }
  }
  return workingDays;
}

export function isOverdueIOU(record: IOURecord): boolean {
  if (record.status === 'redeemed') return false;
  return getWorkingDaysElapsed(record.date) > 5;
}

export function normalizeDepartment(dept: string): string {
  if (dept === 'MAINTEANCE') return 'MAINTENANCE';
  return dept;
}

export function findEmployeeById(queryId: string): Employee | undefined {
  const trimmed = queryId.trim().toLowerCase();
  if (!trimmed) return undefined;
  return EMPLOYEES.find((e) => e.id.toLowerCase() === trimmed);
}

/**
 * Normalizes a raw Bangladesh mobile string into 11-digit local format (01XXXXXXXXX) when possible.
 */
export function normalizeBDMobile(raw: string | undefined | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/[^\d]/g, '');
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

export function isValidBDMobile(raw: string | undefined | null): boolean {
  const normalized = normalizeBDMobile(raw);
  return /^01[3-9]\d{8}$/.test(normalized);
}

export function formatE164BDMobile(raw: string | undefined | null): string {
  const normalized = normalizeBDMobile(raw);
  if (!isValidBDMobile(normalized)) return '';
  return `+88${normalized}`;
}

export function formatIOUAlertSms(params: {
  iouNumber: string;
  date: string;
  totalAmount: number;
  employeeName?: string;
  eventType?: 'issued' | 'redeemed' | 'reopened';
  statusDate?: string;
}): string {
  const formattedAmt = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(params.totalAmount);
  const namePart = params.employeeName?.trim() ? ` (${params.employeeName.trim()})` : '';
  if (params.eventType === 'redeemed') {
    const settledOn = params.statusDate ? ` on ${params.statusDate}` : '';
    return `Nayem Knit Wear Ltd.: IOU Settled/Redeemed${namePart}. IOU No: ${params.iouNumber}, Date: ${params.date}, Value: Tk. ${formattedAmt}. Status: Redeemed${settledOn}. Thank you.`;
  }
  if (params.eventType === 'reopened') {
    return `Nayem Knit Wear Ltd.: IOU Status Changed to Pending${namePart}. IOU No: ${params.iouNumber}, Date: ${params.date}, Value: Tk. ${formattedAmt}. Please redeem within 5 working days.`;
  }
  return `Nayem Knit Wear Ltd.: IOU Issued${namePart}. IOU No: ${params.iouNumber}, Date: ${params.date}, Value: Tk. ${formattedAmt}. Please redeem within 5 working days.`;
}

export function searchEmployees(query: string, limit = 12): Employee[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact: Employee[] = [];
  const prefix: Employee[] = [];
  const contains: Employee[] = [];

  for (const emp of EMPLOYEES) {
    const idLower = emp.id.toLowerCase();
    const nameLower = emp.name.toLowerCase();
    if (idLower === q) {
      exact.push(emp);
    } else if (idLower.startsWith(q) || idLower.endsWith(q)) {
      prefix.push(emp);
    } else if (idLower.includes(q) || nameLower.includes(q)) {
      contains.push(emp);
    }
    if (exact.length + prefix.length + contains.length >= limit * 2) {
      // Keep scanning for exact matches if needed, otherwise enough candidates
      if (exact.length > 0 && prefix.length >= limit) break;
    }
  }

  return [...exact, ...prefix, ...contains].slice(0, limit);
}

function buildSeedRecords(): IOURecord[] {
  const seedSpecs: Array<{
    seq: number;
    daysAgo: number;
    empId: string;
    items: Array<{ purpose: string; amount: number }>;
    status: 'pending' | 'redeemed';
    redeemedDaysAgo?: number;
  }> = [
    {
      seq: 198,
      daysAgo: 8,
      empId: '03-000165',
      items: [
        { purpose: 'Store carton tape & poly packaging emergency purchase', amount: 3500 },
        { purpose: 'Local transport fare for urgent yarn sample pickup', amount: 650 },
      ],
      status: 'redeemed',
      redeemedDaysAgo: 5,
    },
    {
      seq: 199,
      daysAgo: 7,
      empId: '06-000277',
      items: [{ purpose: 'Hardware consumables & pallet repair materials', amount: 4800 }],
      status: 'pending',
    },
    {
      seq: 200,
      daysAgo: 3,
      empId: '03-004865',
      items: [
        { purpose: 'Buyer sample courier & Dhaka office conveyance', amount: 2200 },
        { purpose: 'Fabric swatch binding & dispatch materials', amount: 850 },
      ],
      status: 'redeemed',
      redeemedDaysAgo: 1,
    },
    {
      seq: 201,
      daysAgo: 2,
      empId: '06-002156',
      items: [{ purpose: 'Sewing machine spare parts & timing belt replacement', amount: 6500 }],
      status: 'pending',
    },
  ];

  return seedSpecs.map((spec) => {
    const emp = findEmployeeById(spec.empId) ?? EMPLOYEES[0];
    const total = spec.items.reduce((acc, item) => acc + item.amount, 0);
    const issueDate = offsetDateISO(spec.daysAgo);
    return {
      iouNumber: formatIOUNumber(spec.seq),
      date: issueDate,
      employeeId: emp.id,
      employeeName: emp.name,
      employeeMobile: normalizeBDMobile(emp.mobile) || undefined,
      position: emp.designation,
      section: normalizeDepartment(emp.department),
      items: spec.items.map((it, idx) => ({
        sl: idx + 1,
        purpose: it.purpose,
        amount: it.amount,
      })),
      totalAmount: total,
      amountInWords: amountToTakaWords(total),
      status: spec.status,
      redeemedDate:
        spec.status === 'redeemed' && spec.redeemedDaysAgo !== undefined
          ? offsetDateISO(spec.redeemedDaysAgo)
          : undefined,
      createdAt: new Date().toISOString(),
    };
  });
}

export function loadIOURecords(): IOURecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RECORDS);
    if (!raw) {
      const seeded = buildSeedRecords();
      localStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return [];
  } catch {
    return buildSeedRecords();
  }
}

export function saveIOURecords(records: IOURecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadNextSequence(records: IOURecord[]): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_NEXT_SEQ);
    if (raw) {
      const num = parseInt(raw, 10);
      if (Number.isFinite(num) && num >= 1) return num;
    }
  } catch {
    // fallback
  }

  let maxSeq = DEFAULT_START_SEQUENCE - 1;
  for (const r of records) {
    const seq = parseIOUSequence(r.iouNumber);
    if (seq !== null && seq > maxSeq) maxSeq = seq;
  }
  return Math.max(DEFAULT_START_SEQUENCE, maxSeq + 1);
}

export function saveNextSequence(seq: number): void {
  try {
    localStorage.setItem(STORAGE_KEY_NEXT_SEQ, String(Math.max(1, Math.floor(seq))));
  } catch {
    // ignore
  }
}
