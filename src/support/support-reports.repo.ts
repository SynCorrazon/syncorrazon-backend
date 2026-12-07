import admin from 'firebase-admin';
import { randomBytes } from 'node:crypto';
import type {
  CreateSupportReportInput,
  SupportReportReceipt,
} from './support-report.types.js';

export const SUPPORT_REPORT_RETENTION_DAYS = 90;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface StoredSupportReport extends SupportReportReceipt {
  userId: string;
  category: CreateSupportReportInput['category'];
  description: string;
  pagePath: string | null;
  roomCode: string | null;
  expiresAt: Date;
}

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

    // Firestore document IDs are random and the public reference is generated
    // independently. Retry on the extremely unlikely reference collision.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reference = this.generateReference();
      const existing = await this.collection
        .where('reference', '==', reference)
        .limit(1)
        .get();
      if (!existing.empty) continue;

      const document = this.collection.doc();
      await document.create({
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
    }

    throw new Error('Unable to allocate a support reference');
  }

  async findByReferenceForUser(
    reference: string,
    userId: string
  ): Promise<SupportReportReceipt | null> {
    const snapshot = await this.collection
      .where('reference', '==', reference)
      .where('userId', '==', userId)
      .limit(1)
      .get();
    if (snapshot.empty) return null;

    const data = snapshot.docs[0].data();
    const createdAt = data.createdAt?.toDate?.() as Date | undefined;
    return {
      reference: String(data.reference),
      status: data.status === 'received' ? 'received' : 'received',
      retentionDays: SUPPORT_REPORT_RETENTION_DAYS,
      createdAt: createdAt?.toISOString() || new Date().toISOString(),
    };
  }
}
