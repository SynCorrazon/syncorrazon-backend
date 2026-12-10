import admin from 'firebase-admin';
import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CreateSupportReportInput,
  SupportReportNote,
  SupportReportReceipt,
  SupportReportRecord,
  SupportReportStatus,
} from './support-report.types.js';

export const SUPPORT_REPORT_RETENTION_DAYS = 90;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const toIso = (value: any): string | undefined => value?.toDate?.()?.toISOString();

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

  private mapRecord(data: FirebaseFirestore.DocumentData): SupportReportRecord {
    return {
      reference: String(data.reference),
      userId: String(data.userId),
      category: data.category,
      description: String(data.description || ''),
      pagePath: data.pagePath || undefined,
      roomCode: data.roomCode || undefined,
      status: data.status || 'received',
      retentionDays: SUPPORT_REPORT_RETENTION_DAYS,
      createdAt: toIso(data.createdAt) || new Date().toISOString(),
      updatedAt: toIso(data.updatedAt),
      notes: (data.notes || []).map((note: any) => ({
        id: String(note.id),
        note: String(note.note),
        adminUid: String(note.adminUid),
        adminEmail: note.adminEmail || undefined,
        createdAt: toIso(note.createdAt) || new Date().toISOString(),
      })),
    };
  }

  async create(userId: string, input: CreateSupportReportInput): Promise<SupportReportReceipt> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SUPPORT_REPORT_RETENTION_DAYS * 86400000);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reference = this.generateReference();
      try {
        await this.collection.doc(reference).create({
          reference, userId, category: input.category, description: input.description,
          pagePath: input.pagePath || null, roomCode: input.roomCode || null,
          status: 'received', notes: [],
          createdAt: admin.firestore.Timestamp.fromDate(now),
          updatedAt: admin.firestore.Timestamp.fromDate(now),
          expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
        });
        return { reference, status: 'received', retentionDays: SUPPORT_REPORT_RETENTION_DAYS, createdAt: now.toISOString() };
      } catch (error) {
        const code = (error as { code?: number | string })?.code;
        if (code !== 6 && code !== 'already-exists') throw error;
      }
    }
    throw new Error('Unable to allocate a unique support reference');
  }

  async findByReferenceForUser(reference: string, userId: string): Promise<SupportReportReceipt | null> {
    const document = await this.collection.doc(reference).get();
    if (!document.exists || document.data()?.userId !== userId) return null;
    const record = this.mapRecord(document.data()!);
    return { reference: record.reference, status: record.status, retentionDays: record.retentionDays, createdAt: record.createdAt };
  }

  async findAllForUser(userId: string): Promise<SupportReportReceipt[]> {
    const snapshot = await this.collection.where('userId', '==', userId).orderBy('createdAt', 'desc').limit(100).get();
    return snapshot.docs.map((doc) => {
      const record = this.mapRecord(doc.data());
      return { reference: record.reference, status: record.status, retentionDays: record.retentionDays, createdAt: record.createdAt, updatedAt: record.updatedAt } as SupportReportReceipt & { updatedAt?: string };
    });
  }

  async listForAdmin(filters: { search?: string; category?: string; status?: string; userId?: string }): Promise<Array<Omit<SupportReportRecord, 'description' | 'notes'>>> {
    const snapshot = await this.collection.orderBy('createdAt', 'desc').limit(300).get();
    const search = filters.search?.toLowerCase();
    return snapshot.docs.map((doc) => this.mapRecord(doc.data())).filter((report) => {
      if (filters.category && report.category !== filters.category) return false;
      if (filters.status && report.status !== filters.status) return false;
      if (filters.userId && report.userId !== filters.userId) return false;
      if (search && !report.reference.toLowerCase().includes(search) && !report.userId.toLowerCase().includes(search)) return false;
      const { description: _description, notes: _notes, ...summary } = report;
      return true;
    }).map(({ description: _description, notes: _notes, ...summary }) => summary);
  }

  async findForAdmin(reference: string): Promise<SupportReportRecord | null> {
    const document = await this.collection.doc(reference).get();
    return document.exists ? this.mapRecord(document.data()!) : null;
  }

  async updateStatus(reference: string, status: SupportReportStatus): Promise<SupportReportRecord | null> {
    const ref = this.collection.doc(reference);
    const document = await ref.get();
    if (!document.exists) return null;
    await ref.update({ status, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    const updated = await ref.get();
    return this.mapRecord(updated.data()!);
  }

  async addNote(reference: string, note: string, adminUid: string, adminEmail?: string): Promise<SupportReportNote[] | null> {
    const ref = this.collection.doc(reference);
    const document = await ref.get();
    if (!document.exists) return null;
    const entry = {
      id: randomUUID(), note, adminUid, adminEmail: adminEmail || null,
      createdAt: admin.firestore.Timestamp.now(),
    };
    await ref.update({ notes: admin.firestore.FieldValue.arrayUnion(entry), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    const updated = await ref.get();
    return (updated.data()?.notes || []).map((item: any) => ({
      id: item.id, note: item.note, adminUid: item.adminUid, adminEmail: item.adminEmail || undefined,
      createdAt: toIso(item.createdAt) || new Date().toISOString(),
    }));
  }
}