import { FirestoreRepository } from '../core/repository/firestore.repo.js';
import type { User } from './auth.types.js';
import { DEFAULT_PLAN, isPlanId } from '../plans/plans.config.js';

export class AuthRepository extends FirestoreRepository<User, any, any> {
  protected readonly collectionName = 'users';

  protected toEntity(doc: any): User {
    const data = doc.data();
    return {
      uid: data.uid,
      email: data.email,
      displayName: data.displayName,
      photoURL: data.photoURL,
      plan: isPlanId(data.plan) ? data.plan : DEFAULT_PLAN,
      createdAt: data.createdAt?.toDate?.() || new Date(),
    };
  }

  protected toCreateData(data: any): any {
    // Firestore rejects undefined values (e.g. displayName/photoURL missing on email signups)
    const defined = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    return {
      ...defined,
      plan: DEFAULT_PLAN,
      createdAt: new Date(),
    };
  }

  protected toUpdateData(data: any): any {
    return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
  }

  async findByUid(uid: string): Promise<User | null> {
    const results = await this.query((collection) => collection.where('uid', '==', uid).limit(1));
    return results.length > 0 ? results[0] : null;
  }
}
