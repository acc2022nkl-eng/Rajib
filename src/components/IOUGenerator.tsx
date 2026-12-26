import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  History,
  MessageSquare,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { Employee, IOUItem, IOURecord, PrintMode } from '../types/iou';
import type { GoogleContactMatch } from '../utils/googleSheets';
import {
  EMPLOYEES,
  findEmployeeById,
  formatE164BDMobile,
  formatIOUAlertSms,
  formatIOUNumber,
  isOverdueIOU,
  isValidBDMobile,
  normalizeBDMobile,
  normalizeDepartment,
  parseIOUSequence,
  searchEmployees,
} from '../utils/iouStorage';
import { amountToTakaWords, formatTaka } from '../utils/numberToWords';
import { IOUSlipData } from './IOUSlip';
import { PrintSheet } from './PrintSheet';

export interface SmsDispatchFeedback {
  status: 'sent' | 'failed' | 'not_configured' | 'skipped';
  phone: string;
  messageText: string;
  detail?: string;
}

interface IOUGeneratorProps {
  iouNumber: string;
  onIouNumberChange: (val: string) => void;
  date: string;
  onDateChange: (val: string) => void;
  employeeId: string;
  onEmployeeIdChange: (val: string) => void;
  employeeName: string;
  onEmployeeNameChange: (val: string) => void;
  employeeMobile: string;
  onEmployeeMobileChange: (val: string) => void;
  position: string;
  onPositionChange: (val: string) => void;
  section: string;
  onSectionChange: (val: string) => void;
  items: IOUItem[];
  onItemsChange: (items: IOUItem[]) => void;
  preparedBy: string;
  onPreparedByChange: (val: string) => void;
  autoSendSms: boolean;
  onAutoSendSmsChange: (val: boolean) => void;
  smsGatewayConfigured: boolean;
  smsGatewayProvider: string | null;
  lastSmsResult: SmsDispatchFeedback | null;
  onOpenSmsModal: () => void;
  printMode: PrintMode;
  onPrintModeChange: (mode: PrintMode) => void;
  pairedRecordIou: string;
  onPairedRecordIouChange: (iou: string) => void;
  records: IOURecord[];
  nextSeq: number;
  onSaveAndIssue: () => void;
  onSaveAndPrint: () => void;
  onResetForm: () => void;
  onPrintNow: () => void;
  onLoadLastRecord: () => void;
  lastSavedMessage: string | null;
  googleConnected?: boolean;
  onLookupGoogleContacts?: (query: string) => Promise<GoogleContactMatch[]>;
}

const PURPOSE_PRESETS = [
  'Transport & Conveyance',
  'Yarn / Fabric Sample',
  'Machine Spare Parts',
  'Packing & Carton Materials',
  'Courier & Dispatch',
  'Store Hardware & Consumables',
];

export const IOUGenerator: React.FC<IOUGeneratorProps> = ({
  iouNumber,
  onIouNumberChange,
  date,
  onDateChange,
  employeeId,
  onEmployeeIdChange,
  employeeName,
  onEmployeeNameChange,
  employeeMobile,
  onEmployeeMobileChange,
  position,
  onPositionChange,
  section,
  onSectionChange,
  items,
  onItemsChange,
  preparedBy,
  onPreparedByChange,
  autoSendSms,
  onAutoSendSmsChange,
  smsGatewayConfigured,
  smsGatewayProvider,
  lastSmsResult,
  onOpenSmsModal,
  printMode,
  onPrintModeChange,
  pairedRecordIou,
  onPairedRecordIouChange,
  records,
  nextSeq,
  onSaveAndIssue,
  onSaveAndPrint,
  onResetForm,
  onPrintNow,
  onLoadLastRecord,
  lastSavedMessage,
  googleConnected = false,
  onLookupGoogleContacts,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [contactMatches, setContactMatches] = useState<GoogleContactMatch[]>([]);
  const [contactLookupBusy, setContactLookupBusy] = useState(false);
  const [contactLookupNote, setContactLookupNote] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const firstPurposeRef = useRef<HTMLInputElement>(null);
  const amountRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const matchedEmployee = useMemo(() => findEmployeeById(employeeId), [employeeId]);

  const employeeExposure = useMemo(() => {
    const idTrim = employeeId.trim().toLowerCase();
    if (!idTrim) return null;
    const open = records.filter(
      (r) => r.employeeId.toLowerCase() === idTrim && r.status === 'pending'
    );
    if (open.length === 0) return { count: 0, amount: 0, hasOverdue: false };
    const amount = open.reduce((s, r) => s + r.totalAmount, 0);
    const hasOverdue = open.some((r) => isOverdueIOU(r));
    return { count: open.length, amount, hasOverdue };
  }, [employeeId, records]);

  const suggestions = useMemo(() => {
    if (employeeId.trim().length < 2) return [];
    return searchEmployees(employeeId, 10);
  }, [employeeId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const applyEmployee = (emp: Employee) => {
    onEmployeeIdChange(emp.id);
    onEmployeeNameChange(emp.name);
    onPositionChange(emp.designation);
    onSectionChange(normalizeDepartment(emp.department));
    const normalizedPhone = normalizeBDMobile(emp.mobile);
    onEmployeeMobileChange(normalizedPhone || emp.mobile || '');
    setContactMatches([]);
    setContactLookupNote(null);
    setDropdownOpen(false);
    setFormError(null);
    setTimeout(() => {
      firstPurposeRef.current?.focus();
    }, 20);
  };

  const handleContactLookup = async () => {
    if (!onLookupGoogleContacts) return;
    const queryText = employeeName.trim() || employeeMobile.trim() || employeeId.trim();
    if (!queryText) {
      setContactLookupNote('Enter an employee name, ID, or phone fragment to search Contacts.');
      return;
    }
    setContactLookupBusy(true);
    setContactLookupNote(null);
    setContactMatches([]);
    try {
      const results = await onLookupGoogleContacts(queryText);
      if (results.length === 0) {
        setContactLookupNote(`No Google Contact phone found matching "${queryText}".`);
      } else {
        setContactMatches(results);
      }
    } catch (err) {
      setContactLookupNote(
        err instanceof Error ? err.message : 'Google Contacts lookup failed.'
      );
    } finally {
      setContactLookupBusy(false);
    }
  };

  const handleIdInputChange = (val: string) => {
    onEmployeeIdChange(val);
    setDropdownOpen(true);
    setActiveIndex(0);
    setFormError(null);

    const exact = findEmployeeById(val);
    if (exact) {
      onEmployeeNameChange(exact.name);
      onPositionChange(exact.designation);
      onSectionChange(normalizeDepartment(exact.department));
      const normalizedPhone = normalizeBDMobile(exact.mobile);
      onEmployeeMobileChange(normalizedPhone || exact.mobile || '');
    } else if (val.trim() === '') {
      onEmployeeNameChange('');
      onPositionChange('');
      onSectionChange('');
      onEmployeeMobileChange('');
    }
  };

  const handleIdKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      if (suggestions[activeIndex]) {
        e.preventDefault();
        applyEmployee(suggestions[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const handleItemChange = (id: string, field: 'purpose' | 'amount', value: string) => {
    setFormError(null);
    const updated = items.map((it) => {
      if (it.id !== id) return it;
      if (field === 'purpose') return { ...it, purpose: value };
      if (value === '') return { ...it, amount: '' as const };
      const parsed = parseFloat(value);
      return { ...it, amount: Number.isFinite(parsed) && parsed >= 0 ? parsed : ('' as const) };
    });
    onItemsChange(updated);
  };

  const applyPresetPurpose = (preset: string) => {
    setFormError(null);
    const emptyRow = items.find((it) => it.purpose.trim() === '');
    if (emptyRow) {
      const updated = items.map((it) => (it.id === emptyRow.id ? { ...it, purpose: preset } : it));
      onItemsChange(updated);
      setTimeout(() => {
        amountRefs.current[emptyRow.id]?.focus();
      }, 20);
      return;
    }

    if (items.length < 5) {
      const newId = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      onItemsChange([...items, { id: newId, purpose: preset, amount: '' }]);
      setTimeout(() => {
        amountRefs.current[newId]?.focus();
      }, 20);
    }
  };

  const handleAddRow = () => {
    if (items.length >= 5) return;
    onItemsChange([
      ...items,
      { id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, purpose: '', amount: '' },
    ]);
  };

  const handleRemoveRow = (id: string) => {
    if (items.length <= 1) {
      onItemsChange([{ id: items[0].id, purpose: '', amount: '' }]);
      return;
    }
    onItemsChange(items.filter((it) => it.id !== id));
  };

  const totalAmount = items.reduce(
    (sum, it) => sum + (typeof it.amount === 'number' && Number.isFinite(it.amount) ? it.amount : 0),
    0
  );

  const amountInWords = amountToTakaWords(totalAmount);

  const normalizedMobile = normalizeBDMobile(employeeMobile);
  const mobileValid = isValidBDMobile(employeeMobile);

  const liveSmsPreview = formatIOUAlertSms({
    iouNumber: iouNumber.trim() || formatIOUNumber(nextSeq),
    date,
    totalAmount,
    employeeName,
    eventType: 'issued',
  });

  const validateForm = (): boolean => {
    if (!employeeId.trim() || !employeeName.trim()) {
      setFormError('Please enter a valid Employee ID or Employee Name first.');
      return false;
    }
    const validRows = items.filter(
      (it) => it.purpose.trim() !== '' && typeof it.amount === 'number' && it.amount > 0
    );
    if (validRows.length === 0) {
      setFormError('Please add at least one Purpose of Fund and Amount greater than 0.');
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleIssueClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    onSaveAndIssue();
  };

  const handleSaveAndPrintClick = () => {
    if (!validateForm()) return;
    onSaveAndPrint();
  };

  const primarySlipData: IOUSlipData = {
    iouNumber,
    date,
    employeeName,
    employeeId,
    position,
    section,
    items,
    preparedBy,
  };

  const secondarySlipData: IOUSlipData = useMemo(() => {
    if (printMode === 'dual-pair' && pairedRecordIou) {
      const found = records.find((r) => r.iouNumber === pairedRecordIou);
      if (found) {
        return {
          iouNumber: found.iouNumber,
          date: found.date,
          employeeName: found.employeeName,
          employeeId: found.employeeId,
          position: found.position,
          section: found.section,
          items: found.items.map((it) => ({
            sl: it.sl,
            purpose: it.purpose,
            amount: it.amount,
          })),
          preparedBy: found.preparedBy || found.issuedBy || preparedBy,
        };
      }
    }
    const currentNum = parseIOUSequence(iouNumber);
    const secondNum =
      currentNum !== null ? formatIOUNumber(currentNum + 1) : formatIOUNumber(nextSeq + 1);
    return {
      iouNumber: secondNum,
      date,
      employeeName: '',
      employeeId: '',
      position: '',
      section: '',
      items: [],
      preparedBy,
    };
  }, [printMode, pairedRecordIou, records, iouNumber, nextSeq, date, preparedBy]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Entry Form */}
        <form
          onSubmit={handleIssueClick}
          className="no-print xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <h1 className="text-lg font-bold text-slate-900">Create IOU Voucher</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Type Employee ID to auto-fill details from {EMPLOYEES.length.toLocaleString()} active staff
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {records.length > 0 && (
                <button
                  type="button"
                  onClick={onLoadLastRecord}
                  title="Load latest saved voucher"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  Last
                </button>
              )}
              <button
                type="button"
                onClick={onResetForm}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>

          {lastSavedMessage && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{lastSavedMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={onLoadLastRecord}
                  className="font-semibold underline hover:no-underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Reload
                </button>
              </div>

              {lastSmsResult && lastSmsResult.status !== 'skipped' && (
                <div
                  className={`px-3 py-2 rounded-md border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    lastSmsResult.status === 'sent'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : lastSmsResult.status === 'not_configured'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                      {lastSmsResult.status === 'sent'
                        ? `Auto SMS sent to ${lastSmsResult.phone}`
                        : lastSmsResult.status === 'not_configured'
                          ? `SMS ready for ${lastSmsResult.phone} (gateway API key needed for auto-send)`
                          : `Auto SMS failed for ${lastSmsResult.phone}`}
                    </div>
                    {lastSmsResult.detail && (
                      <div className="text-[11px] opacity-80 mt-0.5 truncate">
                        {lastSmsResult.detail}
                      </div>
                    )}
                  </div>
                  {lastSmsResult.status !== 'sent' && lastSmsResult.phone && (
                    <a
                      href={`sms:${formatE164BDMobile(lastSmsResult.phone) || lastSmsResult.phone}?body=${encodeURIComponent(
                        lastSmsResult.messageText
                      )}`}
                      className="px-2.5 py-1 rounded bg-white border border-current text-[11px] font-semibold whitespace-nowrap shrink-0 hover:bg-slate-50"
                    >
                      Open Phone SMS
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {formError && (
            <div className="flex items-center gap-2 px-3 py-2 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* IOU Number & Date Row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="iou-number-input" className="block text-xs font-medium text-slate-700 mb-1">
                IOU No. (Auto)
              </label>
              <input
                id="iou-number-input"
                type="text"
                value={iouNumber}
                onChange={(e) => onIouNumberChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num font-semibold text-indigo-700 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="iou-date-input" className="block text-xs font-medium text-slate-700 mb-1">
                Date (Auto)
              </label>
              <input
                id="iou-date-input"
                type="date"
                value={date}
                onChange={(e) => onDateChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>
          </div>

          {/* Employee ID Lookup */}
          <div ref={dropdownRef} className="relative">
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="emp-id-input" className="block text-xs font-medium text-slate-700">
                ID No. (Type Employee ID)
              </label>
              {matchedEmployee ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <UserCheck className="w-3.5 h-3.5" />
                  SL #{matchedEmployee.sl} matched
                </span>
              ) : employeeId.trim().length > 0 ? (
                <span className="text-[11px] text-amber-700">Select match or enter manually</span>
              ) : null}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="emp-id-input"
                type="text"
                autoComplete="off"
                placeholder="Type ID (e.g. 03-000165, 06-000017, 3004368)..."
                value={employeeId}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => handleIdInputChange(e.target.value)}
                onKeyDown={handleIdKeyDown}
                className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-num font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            {dropdownOpen && suggestions.length > 0 && !matchedEmployee && (
              <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-40 max-h-60 overflow-y-auto divide-y divide-slate-100">
                {suggestions.map((emp, idx) => (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => applyEmployee(emp)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      idx === activeIndex ? 'bg-indigo-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{emp.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {normalizeDepartment(emp.department)} · {emp.designation}
                        {emp.mobile ? ` · ${emp.mobile}` : ''}
                      </div>
                    </div>
                    <span className="font-mono-num font-semibold text-indigo-700 shrink-0">
                      {emp.id}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Live Open Advance Verification Alert */}
            {employeeExposure && employeeName.trim() !== '' && (
              <div
                className={`mt-2 px-3 py-1.5 rounded-md border text-[11px] flex items-center justify-between gap-2 ${
                  employeeExposure.hasOverdue
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : employeeExposure.count > 0
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {employeeExposure.count > 0 ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {employeeExposure.count === 0
                    ? 'Clear account: 0 open advances'
                    : `${employeeExposure.count} open IOU${
                        employeeExposure.count > 1 ? 's' : ''
                      } pending${employeeExposure.hasOverdue ? ' (Overdue > 5d)' : ''}`}
                </span>
                {employeeExposure.count > 0 && (
                  <span className="font-mono-num font-semibold">
                    Tk. {formatTaka(employeeExposure.amount)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Auto-Filled Employee Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="emp-name-input" className="block text-xs font-medium text-slate-700 mb-1">
                Employee Name
              </label>
              <input
                id="emp-name-input"
                type="text"
                placeholder="Auto-fills when ID is entered"
                value={employeeName}
                onChange={(e) => onEmployeeNameChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="emp-pos-input" className="block text-xs font-medium text-slate-700 mb-1">
                Position (Designation)
              </label>
              <input
                id="emp-pos-input"
                type="text"
                placeholder="Auto-fills"
                value={position}
                onChange={(e) => onPositionChange(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="emp-sec-input" className="block text-xs font-medium text-slate-700 mb-1">
                Section (Department)
              </label>
              <input
                id="emp-sec-input"
                type="text"
                placeholder="Auto-fills"
                value={section}
                onChange={(e) => onSectionChange(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="emp-mobile-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Employee Mobile (Auto-fills for SMS)
                </label>
                {mobileValid ? (
                  <span className="text-[11px] font-medium text-emerald-700">
                    SMS Ready ({normalizedMobile})
                  </span>
                ) : employeeMobile.trim().length > 0 ? (
                  <span className="text-[11px] font-medium text-amber-700">
                    Enter 11-digit BD number (01XXXXXXXXX)
                  </span>
                ) : matchedEmployee ? (
                  <span className="text-[11px] text-amber-700">
                    No mobile on file — enter manually if needed
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="emp-mobile-input"
                    type="tel"
                    placeholder="e.g. 017XXXXXXXX"
                    value={employeeMobile}
                    onChange={(e) => onEmployeeMobileChange(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono-num text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
                  />
                </div>
                {googleConnected && onLookupGoogleContacts && (
                  <button
                    type="button"
                    disabled={contactLookupBusy}
                    onClick={handleContactLookup}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {contactLookupBusy ? 'Searching...' : 'Lookup Contact'}
                  </button>
                )}
              </div>

              {contactLookupNote && (
                <p className="mt-1.5 text-[11px] text-slate-600">{contactLookupNote}</p>
              )}

              {contactMatches.length > 0 && (
                <div className="mt-1.5 bg-white border border-indigo-200 rounded-md shadow-xs divide-y divide-slate-100">
                  {contactMatches.map((match, idx) => (
                    <button
                      key={`${match.name}-${match.phone}-${idx}`}
                      type="button"
                      onClick={() => {
                        const normalized = normalizeBDMobile(match.phone);
                        onEmployeeMobileChange(normalized || match.phone);
                        setContactMatches([]);
                        setContactLookupNote(null);
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 text-xs hover:bg-indigo-50 cursor-pointer"
                    >
                      <span className="font-medium text-slate-800 truncate">{match.name}</span>
                      <span className="font-mono-num font-semibold text-indigo-700 shrink-0">
                        {match.phone}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="prepared-by-input" className="block text-xs font-medium text-slate-700 mb-1">
                Prepared By (Data Entry Operator Name — printed at bottom)
              </label>
              <input
                id="prepared-by-input"
                type="text"
                placeholder="Operator name..."
                value={preparedBy}
                onChange={(e) => onPreparedByChange(e.target.value)}
                className="w-full px-3 py-2 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
              />
            </div>
          </div>

          {/* Purpose of Fund & Quick Presets */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Purpose of Fund &amp; Amount (Max 5 rows)
              </span>
              {items.length < 5 && (
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:text-indigo-900 px-2 py-1 rounded hover:bg-indigo-50 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Row
                </button>
              )}
            </div>

            {/* Interactive Quick Purpose Buttons */}
            <div className="flex flex-wrap gap-1.5">
              {PURPOSE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPresetPurpose(preset)}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 rounded transition-colors cursor-pointer"
                >
                  + {preset}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={item.id} className="flex items-center gap-2">
                  <span className="w-5 text-center text-xs font-mono-num text-slate-400 shrink-0">
                    {idx + 1}
                  </span>
                  <input
                    ref={idx === 0 ? firstPurposeRef : undefined}
                    type="text"
                    placeholder="Purpose of fund..."
                    value={item.purpose}
                    onChange={(e) => handleItemChange(item.id, 'purpose', e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <input
                    ref={(el) => {
                      amountRefs.current[item.id] = el;
                    }}
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Tk."
                    value={item.amount}
                    onChange={(e) => handleItemChange(item.id, 'amount', e.target.value)}
                    className="w-28 px-2.5 py-2 text-sm font-mono-num text-right text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(item.id)}
                    aria-label={`Remove row ${idx + 1}`}
                    className="p-2 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Live Total & In Words */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-slate-600">Total Amount</span>
              <span className="text-lg font-bold font-mono-num text-slate-900">
                Tk. {formatTaka(totalAmount)}
              </span>
            </div>
            <div className="text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold">In Words: </span>
              <span>{amountInWords}</span>
            </div>
          </div>

          {/* Automatic SMS Notification Control & Preview */}
          <div className="bg-indigo-50/40 border border-indigo-200 rounded-md p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSendSms}
                  onChange={(e) => onAutoSendSmsChange(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                />
                <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />
                <span>Auto-send SMS on Issue &amp; Status Change</span>
              </label>
              <button
                type="button"
                onClick={onOpenSmsModal}
                className={`text-[11px] font-medium underline cursor-pointer ${
                  smsGatewayConfigured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {smsGatewayConfigured
                  ? `Gateway: ${smsGatewayProvider}`
                  : 'Gateway Status'}
              </button>
            </div>

            {autoSendSms && (
              <div className="bg-white border border-indigo-100 rounded p-2 text-[11px] text-slate-600 leading-relaxed">
                <span className="font-semibold text-slate-800">SMS Preview: </span>
                <span className="font-mono-num">{liveSmsPreview}</span>
              </div>
            )}
          </div>

          {/* Print Layout Selector */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <span className="block text-xs font-medium text-slate-700">A4 Print Sheet Mode</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => onPrintModeChange('dual-next')}
                className={`py-1.5 px-2 rounded font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                  printMode === 'dual-next'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                2-Up (+ Next)
              </button>
              <button
                type="button"
                onClick={() => onPrintModeChange('single')}
                className={`py-1.5 px-2 rounded font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                  printMode === 'single'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Single Slip
              </button>
              <button
                type="button"
                onClick={() => onPrintModeChange('dual-pair')}
                className={`py-1.5 px-2 rounded font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                  printMode === 'dual-pair'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pair Saved IOU
              </button>
            </div>

            {printMode === 'dual-pair' && (
              <div className="pt-1">
                <label htmlFor="pair-select" className="block text-[11px] text-slate-500 mb-1">
                  Select second saved IOU for bottom half of A4 page
                </label>
                <select
                  id="pair-select"
                  value={pairedRecordIou}
                  onChange={(e) => onPairedRecordIouChange(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  <option value="">-- Select issued IOU --</option>
                  {records.map((rec) => (
                    <option key={rec.iouNumber} value={rec.iouNumber}>
                      {rec.iouNumber} — {rec.employeeName} (Tk. {formatTaka(rec.totalAmount)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Primary Actions: Save & Issue | Save & Print | Print Only */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleSaveAndPrintClick}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Save &amp; Print
            </button>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Save &amp; Next
            </button>
            <button
              type="button"
              onClick={onPrintNow}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print Only
            </button>
          </div>
        </form>

        {/* Right: Live Printable Preview on Drafting Surface */}
        <div className="xl:col-span-7 space-y-3">
          <div className="no-print flex items-center justify-between text-xs text-slate-500 px-1">
            <div>
              Live A4 Slip Preview · Matches{' '}
              <span className="font-medium text-slate-800">Nayem Knit Wear Ltd. IOU Slip</span>
            </div>
            <div className="font-mono-num text-slate-700 font-medium">
              {printMode === 'single'
                ? `A4 1-Up (${iouNumber})`
                : `A4 2-Up (${primarySlipData.iouNumber} + ${secondarySlipData.iouNumber})`}
            </div>
          </div>

          <div className="print-only-container bg-slate-200/60 p-3 sm:p-5 rounded-lg border border-slate-200 print:bg-white print:p-0 print:border-0">
            <PrintSheet
              primarySlip={primarySlipData}
              secondarySlip={secondarySlipData}
              mode={printMode}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
