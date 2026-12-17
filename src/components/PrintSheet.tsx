import React from 'react';
import { PrintMode } from '../types/iou';
import { IOUSlip, IOUSlipData } from './IOUSlip';

interface PrintSheetProps {
  primarySlip: IOUSlipData;
  secondarySlip: IOUSlipData;
  mode: PrintMode;
}

export const PrintSheet: React.FC<PrintSheetProps> = ({
  primarySlip,
  secondarySlip,
  mode,
}) => {
  return (
    <div className="w-full bg-white border border-slate-200 shadow-sm print:border-0 print:shadow-none">
      <IOUSlip data={primarySlip} />

      {mode !== 'single' && (
        <>
          <div className="px-6 py-2 print:py-2.5 flex items-center gap-2">
            <div className="w-full border-t border-dashed border-slate-400 print:border-black" />
          </div>
          <IOUSlip data={secondarySlip} />
        </>
      )}
    </div>
  );
};
