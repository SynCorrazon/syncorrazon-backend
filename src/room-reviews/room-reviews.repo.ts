import admin from 'firebase-admin';
import type {
  CreateRoomReviewInput,
  ReviewReminderInterval,
  RoomReviewRecord,
  RoomReviewReminderStatus,
} from './room-review.types.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export class RoomReviewsRepository {
  private readonly reviews = admin.firestore().collection('roomReviews');

  private reminder(uid: string): FirebaseFirestore.DocumentReference {
    return admin.firestore().collection('userReviewReminders').doc(uid);
  }

  async getReminderStatus(uid: string): Promise<RoomReviewReminderStatus> {
    const snapshot = await this.reminder(uid).get();
    if (!snapshot.exists) return { shouldPrompt: true };

    const nextPromptAt = snapshot.data()?.nextPromptAt?.toDate?.();
    return {
      shouldPrompt: !(nextPromptAt instanceof Date) || nextPromptAt.getTime() <= Date.now(),
    };
  }

  async createReview(uid: string, input: CreateRoomReviewInput): Promise<RoomReviewRecord> {
    const now = new Date();
    const nextPromptAt = new Date(now.getTime() + 30 * DAY_IN_MS);
    const reviewRef = this.reviews.doc();
    const reminderRef = this.reminder(uid);
    const review = {
      roomId: input.roomId,
      userId: uid,
      rating: input.rating,
      comment: input.comment || '',
      createdAt: admin.firestore.Timestamp.fromDate(now),
    };

    await admin.firestore().runTransaction(async (transaction) => {
      transaction.create(reviewRef, review);
      transaction.set(
        reminderRef,
        {
          nextPromptAt: admin.firestore.Timestamp.fromDate(nextPromptAt),
          lastReviewedAt: admin.firestore.Timestamp.fromDate(now),
          updatedAt: admin.firestore.Timestamp.fromDate(now),
          remindInDays: 30,
        },
        { merge: true }
      );
    });

    return {
      id: reviewRef.id,
      roomId: input.roomId,
      userId: uid,
      rating: input.rating,
      comment: input.comment || '',
      createdAt: now.toISOString(),
      nextPromptAt: nextPromptAt.toISOString(),
    };
  }

  async setReminder(
    uid: string,
    remindInDays: ReviewReminderInterval
  ): Promise<{ nextPromptAt: string }> {
    const now = new Date();
    const nextPromptAt = new Date(now.getTime() + remindInDays * DAY_IN_MS);
    await this.reminder(uid).set(
      {
        nextPromptAt: admin.firestore.Timestamp.fromDate(nextPromptAt),
        remindInDays,
        updatedAt: admin.firestore.Timestamp.fromDate(now),
      },
      { merge: true }
    );

    return { nextPromptAt: nextPromptAt.toISOString() };
  }
}
