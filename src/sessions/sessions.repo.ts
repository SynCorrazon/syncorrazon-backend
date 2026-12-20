import admin from 'firebase-admin';
import type { Session, SessionStore } from './sessions.types.js';

const toDate = (value: unknown): Date =>
  (value as { toDate?: () => Date })?.toDate?.() ?? new Date(0);

export class SessionsRepository implements SessionStore {
  private get collection() {
    return admin.firestore().collection('sessions');
  }

  private toEntity(doc: FirebaseFirestore.DocumentSnapshot): Session {
    const data = doc.data()!;
    return {
      id: doc.id,
      uid: data.uid,
      deviceLabel: data.deviceLabel,
      status: data.status,
      createdAt: toDate(data.createdAt),
      lastSeenAt: toDate(data.lastSeenAt),
      revokedReason: data.revokedReason,
    };
  }

  async create(uid: string, deviceLabel: string, now: Date): Promise<Session> {
    const ref = this.collection.doc();
    await ref.set({ uid, deviceLabel, status: 'active', createdAt: now, lastSeenAt: now });
    return { id: ref.id, uid, deviceLabel, status: 'active', createdAt: now, lastSeenAt: now };
  }

  async findById(id: string): Promise<Session | null> {
    const doc = await this.collection.doc(id).get();
    return doc.exists ? this.toEntity(doc) : null;
  }

  async listActive(uid: string): Promise<Session[]> {
    const snapshot = await this.collection
      .where('uid', '==', uid)
      .where('status', '==', 'active')
      .get();
    return snapshot.docs.map((doc) => this.toEntity(doc));
  }

  async touch(id: string, at: Date): Promise<void> {
    await this.collection.doc(id).update({ lastSeenAt: at });
  }

  async revoke(id: string, reason: string): Promise<void> {
    await this.collection
      .doc(id)
      .update({ status: 'revoked', revokedReason: reason, revokedAt: new Date() });
  }
}
