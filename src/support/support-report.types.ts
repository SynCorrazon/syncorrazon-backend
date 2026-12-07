*** Begin Patch
*** Add File: src/support/support-report.types.ts
+export const SUPPORT_REPORT_CATEGORIES = [
+  'bug',
+  'room',
+  'account',
+  'billing',
+  'other',
+] as const;
+
+export type SupportReportCategory = (typeof SUPPORT_REPORT_CATEGORIES)[number];
+
+export interface CreateSupportReportInput {
+  category: SupportReportCategory;
+  description: string;
+  pagePath?: string;
+  roomCode?: string;
+}
+
+export interface SupportReportReceipt {
+  reference: string;
+  status: 'received';
+  retentionDays: number;
+  createdAt: string;
+}
*** End Patch