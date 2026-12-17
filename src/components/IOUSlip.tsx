import React from 'react';
import { amountToTakaWords, formatTaka } from '../utils/numberToWords';

export interface SlipItemData {
  sl?: number;
  purpose: string;
  amount: number | '';
}

export interface IOUSlipData {
  iouNumber: string;
  date: string;
  employeeName: string;
  employeeId: string;
  position: string;
  section: string;
  items: SlipItemData[];
  preparedBy?: string;
}

interface IOUSlipProps {
  data: IOUSlipData;
  compact?: boolean;
}

const MAX_ROWS = 5;

export const IOUSlip: React.FC<IOUSlipProps> = ({ data, compact = false }) => {
  const validItems = data.items
    .filter((it) => it.purpose.trim() !== '' || (typeof it.amount === 'number' && it.amount > 0))
    .slice(0, MAX_ROWS);

  const totalAmount = validItems.reduce(
    (sum, it) => sum + (typeof it.amount === 'number' && Number.isFinite(it.amount) ? it.amount : 0),
    0
  );

  const amountInWords = totalAmount > 0 ? amountToTakaWords(totalAmount) : '';

  const paddedRows = Array.from({ length: MAX_ROWS }, (_, idx) => validItems[idx] ?? null);

  return (
    <div
      className={`iou-slip-paper print-break-avoid w-full bg-white text-black select-text ${
        compact ? 'px-5 py-4 text-[11px]' : 'px-7 py-5 text-[12px]'
      }`}
    >
      {/* Company Header */}
      <div className="grid grid-cols-[64px_1fr_64px] items-center gap-2 pb-2">
        <div className="flex items-center justify-start">
          <img
            src="/assets/company-logo.png"
            alt="Nayem Knit Wear Ltd. Logo"
            referrerPolicy="no-referrer"
            className={compact ? 'h-9 w-auto object-contain' : 'h-10 w-auto object-contain'}
          />
        </div>
        <div className="text-center">
          <h2 className="text-[20px] font-bold leading-tight tracking-tight text-black">
            Nayem Knit Wear Ltd.
          </h2>
          <p className="text-[11px] text-black mt-0.5">
            Address: 42 &amp; 44, Boro Rangamatia, Ashulia, Savar, Dhaka-1341
          </p>
        </div>
        <div aria-hidden="true" />
      </div>

      {/* Double divider line */}
      <div className="border-t-[2px] border-b border-black h-[4px] mb-2" />

      {/* Date / Title / IOU No. row */}
      <div className="flex items-baseline justify-between pb-1.5 border-b border-black">
        <div className="text-[11.5px] font-bold">
          <span>Date: </span>
          <span className="font-mono-num">{data.date}</span>
        </div>
        <div className="text-[15.5px] font-bold tracking-tight">I Owe You (IOU)</div>
        <div className="text-[12.5px] font-bold">
          <span>IOU No. </span>
          <span className="font-mono-num">{data.iouNumber}</span>
        </div>
      </div>

      {/* Employee Info Box */}
      <table className="w-full border-collapse border border-black mt-2 text-[11.5px]">
        <tbody>
          <tr>
            <td className="border border-black px-2 py-1 w-[64%] align-middle">
              <span className="font-bold">Employee Name : </span>
              <span className="font-semibold uppercase">{data.employeeName}</span>
            </td>
            <td className="border border-black px-2 py-1 w-[36%] align-middle">
              <span className="font-bold">ID No. : </span>
              <span className="font-mono-num font-semibold">{data.employeeId}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 align-middle">
              <span className="font-bold">Position: </span>
              <span className="font-medium uppercase">{data.position}</span>
            </td>
            <td className="border border-black px-2 py-1 align-middle">
              <span className="font-bold">Section : </span>
              <span className="font-medium uppercase">{data.section}</span>
            </td>
          </tr>
        </tbody>
      </table>

      {/* Purpose & Amount Table */}
      <table className="w-full border-collapse border border-black mt-2.5 text-[11.5px]">
        <thead>
          <tr className="bg-black text-white">
            <th className="border border-black px-2 py-1.5 text-center font-bold w-[10%]">
              SL No.
            </th>
            <th className="border border-black px-2 py-1.5 text-center font-bold w-[68%]">
              Purpose of Fund
            </th>
            <th className="border border-black px-2 py-1.5 text-center font-bold w-[22%]">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {paddedRows.map((row, idx) => {
            const hasRow = row !== null;
            const amountNum =
              hasRow && typeof row.amount === 'number' && row.amount > 0 ? row.amount : null;
            return (
              <tr key={idx} className="h-[24px]">
                <td className="border border-black px-2 py-0.5 text-center font-mono-num">
                  {hasRow ? idx + 1 : ''}
                </td>
                <td className="border border-black px-2 py-0.5 text-left">
                  {hasRow ? row.purpose : ''}
                </td>
                <td className="border border-black px-2 py-0.5 text-right font-mono-num">
                  {amountNum !== null ? `Tk. ${formatTaka(amountNum)}` : ''}
                </td>
              </tr>
            );
          })}
          {/* Total Row */}
          <tr className="h-[28px]">
            <td className="border border-black px-2 py-1" />
            <td className="border border-black px-2 py-1 text-left align-middle">
              <span className="font-bold">Total Amount In Words: </span>
              <span className="font-medium">{amountInWords}</span>
            </td>
            <td className="border border-black px-2 py-1 text-right font-bold font-mono-num align-middle">
              Tk. {formatTaka(totalAmount)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Signature Lines */}
      <div className="grid grid-cols-3 gap-6 mt-9 mb-2 text-[11px] font-medium text-center">
        <div>
          <div className="border-t border-black pt-1 mx-2">Borrower&apos;s Signature</div>
        </div>
        <div>
          <div className="border-t border-black pt-1 mx-2">Department Signature</div>
        </div>
        <div>
          <div className="border-t border-black pt-1 mx-2">Accounts Signature</div>
        </div>
      </div>

      {/* Terms */}
      <div className="flex items-start gap-2 text-[10px] leading-snug text-black mt-1.5">
        <span className="font-bold shrink-0">Terms:</span>
        <p>
          I hereby request an advance of funds against this my IOU for the purpose stated above,
          and undertake to redeem this IOU within 5 working days by refund or presentation of a
          Petty Cash Voucher or both.
        </p>
      </div>

      {/* Small Prepared-By / Data Entry Operator Name at Bottom */}
      {data.preparedBy && data.preparedBy.trim() !== '' && (
        <div className="mt-1.5 pt-1 border-t border-dotted border-black/40 flex items-center justify-between text-[9px] text-black/80">
          <span>Prepared by: {data.preparedBy}</span>
          <span className="font-mono-num">Nayem Knit Wear Ltd.</span>
        </div>
      )}
    </div>
  );
};
