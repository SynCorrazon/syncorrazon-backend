export const SUPPORT_REPORT_CATEGORIES = [
  'bug',
  'room',
  'account',
  'billing',
  'other',
] as const;

export type SupportReportCategory = (typeof SUPPORT_REPORT_CATEGORIES)[number];

export interface CreateSupportReportInput {
  category: SupportReportCategory;
  description: string;
  pagePath?: string;
  roomCode?: string;
}

export interface SupportReportReceipt {
  reference: string;
  status: SupportReportStatus;
  retentionDays: number;
  createdAt: string;
}

export const SUPPORT_REPORT_STATUSES = ['received', 'in_review', 'resolved', 'closed'] as const;
export type SupportReportStatus = (typeof SUPPORT_REPORT_STATUSES)[number];

export interface SupportReportNote {
  id: string;
  note: string;
  adminUid: string;
  adminEmail?: string;
  createdAt: string;
}

export interface SupportReportRecord extends SupportReportReceipt {
  userId: string;
  category: SupportReportCategory;
  description: string;
  pagePath?: string | null;
  roomCode?: string | null;
  updatedAt?: string;
  notes?: SupportReportNote[];
}