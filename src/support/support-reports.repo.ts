import admin from 'firebase-admin';
import { randomBytes } from 'node:crypto';
import type {
  CreateSupportReportInput,
  SupportReportReceipt,
} from './support-report.types.js';

export const SUPPORT_REPORT_RETENTION_DAYS = 90;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class SupportReportsRepository {
  private readonly collection = admin.firestore().collection('supportReports');

  private generateReference(): string {
    const bytes = randomBytes(10);
    let reference = 'SC-';
    for (let index = 0; index < 10; index += 1) {
      reference += REFERENCE_ALPHABET[bytes[index] % REFERENCE_ALPHABET.length];
      if (index === 4) reference += '-';
    }
    return reference;
  }

  async create(
    userId: string,
    input: CreateSupportReportInput
  ): Promise<SupportReportReceipt> {
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + SUPPORT_REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );

    // Use the reference as the document ID and Firestore create() so uniqueness
    // is enforced atomically, including concurrent submissions.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reference = this.generateReference();
      try {
        await this.collection.doc(reference).create({
          reference,
          userId,
          category: input.category,
          description: input.description,
          pagePath: input.pagePath || null,
          roomCode: input.roomCode || null,
          status: 'received',
          createdAt: admin.firestore.Timestamp.fromDate(now),
          expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
        });

        return {
          reference,
          status: 'received',
          retentionDays: SUPPORT_REPORT_RETENTION_DAYS,
          createdAt: now.toISOString(),
        };
      } catch (error) {
        const code = (error as { code?: number | string })?.code;
        if (code !== 6 && code !== 'already-exists') throw error;
      }
    }

    throw new Error('Unable to allocate a unique support reference');
  }

  async findByReferenceForUser(
    reference: string,
    userId: string
  ): Promise<SupportReportReceipt | null> {
    const document = await this.collection.doc(reference).get();
    if (!document.exists || document.data()?.userId !== userId) return null;

    const data = document.data()!;
    const createdAt = data.createdAt?.toDate?.() as Date | undefined;
    return {
      reference: String(data.reference),
      status: 'received',
      retentionDays: SUPPORT_REPORT_RETENTION_DAYS,
      createdAt: createdAt?.toISOString() || new Date().toISOString(),
    };
  }
}
