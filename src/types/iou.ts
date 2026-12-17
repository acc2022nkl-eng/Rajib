export interface Employee {
  sl: number;
  id: string;
  name: string;
  department: string;
  designation: string;
  mobile?: string;
}

export interface IOUItem {
  id: string;
  purpose: string;
  amount: number | '';
}

export type IOUStatus = 'pending' | 'redeemed';

export type SmsDeliveryStatus = 'sent' | 'failed' | 'skipped' | 'not_configured';

export interface IOURecord {
  iouNumber: string;
  date: string; // YYYY-MM-DD
  employeeId: string;
  employeeName: string;
  employeeMobile?: string;
  position: string;
  section: string;
  items: {
    sl: number;
    purpose: string;
    amount: number;
  }[];
  totalAmount: number;
  amountInWords: string;
  status: IOUStatus;
  redeemedDate?: string;
  issuedBy?: string;
  preparedBy?: string;
  smsStatus?: SmsDeliveryStatus;
  smsNote?: string;
  createdAt: string;
}

export type AppView = 'dashboard' | 'generator' | 'summary';

export type PrintMode = 'dual-next' | 'single' | 'dual-pair';

export interface OperatorUser {
  id: string;
  name: string;
  role: 'admin' | 'operator';
}

export interface SheetConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetName: string;
  updatedAt?: string;
  updatedBy?: string;
}
