import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import type { Express } from 'express';
import { errorHandler } from '../core/middleware/error-handler.js';

const mockVerifyIdToken = jest.fn();
const mockRepository = {
  getReminderStatus: jest.fn(),
  createReview: jest.fn(),
  setReminder: jest.fn(),
};

jest.unstable_mockModule('../config/firebase.js', () => ({
  auth: {
    verifyIdToken: mockVerifyIdToken,
  },
}));

jest.unstable_mockModule('../room-reviews/room-reviews.repo.js', () => ({
  RoomReviewsRepository: jest.fn().mockImplementation(() => mockRepository),
}));

const { createRoomReviewsRouter } = await import('../room-reviews/room-reviews.route.js');

describe('Room reviews endpoints', () => {
  let app: Express;
  const uid = 'verified-firebase-uid';
  const token = 'valid-firebase-token';

  beforeEach(() => {
    jest.clearAllMocks();
    mockVerifyIdToken.mockResolvedValue({ uid });
    mockRepository.getReminderStatus.mockResolvedValue({ shouldPrompt: true });
    mockRepository.createReview.mockResolvedValue({
      id: 'review-1',
      roomId: 'room-123',
      userId: uid,
      rating: 5,
      comment: 'Great room',
      createdAt: '2026-12-14T12:00:00.000Z',
      nextPromptAt: '2027-01-13T12:00:00.000Z',
    });
    mockRepository.setReminder.mockResolvedValue({
      nextPromptAt: '2026-12-21T12:00:00.000Z',
    });

    app = express();
    app.use(express.json());
    app.use('/api/v1/room-reviews', createRoomReviewsRouter());
    app.use(errorHandler);
  });

  it('requires authentication to check the reminder', async () => {
    await request(app).get('/api/v1/room-reviews/reminder').expect(401);
    expect(mockRepository.getReminderStatus).not.toHaveBeenCalled();
  });

  it('returns the authenticated user reminder status', async () => {
    const response = await request(app)
      .get('/api/v1/room-reviews/reminder')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body).toEqual({
      success: true,
      data: { shouldPrompt: true },
    });
    expect(mockRepository.getReminderStatus).toHaveBeenCalledWith(uid);
  });

  it('creates a review using the verified Firebase UID, not a body UID', async () => {
    const response = await request(app)
      .post('/api/v1/room-reviews')
      .set('Authorization', `Bearer ${token}`)
      .send({
        roomId: 'room-123',
        rating: 5,
        comment: 'Great room',
        userId: 'forged-client-uid',
      })
      .expect(201);

    expect(response.body).toMatchObject({
      success: true,
      data: { roomId: 'room-123', userId: uid, rating: 5 },
    });
    expect(mockRepository.createReview).toHaveBeenCalledWith(uid, {
      roomId: 'room-123',
      rating: 5,
      comment: 'Great room',
    });
  });

  it('rejects ratings outside the 1–5 integer range', async () => {
    await request(app)
      .post('/api/v1/room-reviews')
      .set('Authorization', `Bearer ${token}`)
      .send({ roomId: 'room-123', rating: 6, comment: 'Invalid rating' })
      .expect(400);

    expect(mockRepository.createReview).not.toHaveBeenCalled();
  });

  it('rejects comments longer than 1000 characters', async () => {
    await request(app)
      .post('/api/v1/room-reviews')
      .set('Authorization', `Bearer ${token}`)
      .send({ roomId: 'room-123', rating: 4, comment: 'x'.repeat(1001) })
      .expect(400);

    expect(mockRepository.createReview).not.toHaveBeenCalled();
  });

  it('rejects a missing or invalid room ID', async () => {
    await request(app)
      .post('/api/v1/room-reviews')
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 4 })
      .expect(400);

    expect(mockRepository.createReview).not.toHaveBeenCalled();
  });

  it.each([7, 30])('saves an account-wide reminder for %i days', async (remindInDays) => {
    const response = await request(app)
      .post('/api/v1/room-reviews/reminder')
      .set('Authorization', `Bearer ${token}`)
      .send({ remindInDays })
      .expect(200);

    expect(response.body).toMatchObject({
      success: true,
      data: { nextPromptAt: expect.any(String) },
    });
    expect(mockRepository.setReminder).toHaveBeenCalledWith(uid, remindInDays);
  });

  it('rejects reminder intervals other than 7 or 30 days', async () => {
    await request(app)
      .post('/api/v1/room-reviews/reminder')
      .set('Authorization', `Bearer ${token}`)
      .send({ remindInDays: 14 })
      .expect(400);

    expect(mockRepository.setReminder).not.toHaveBeenCalled();
  });

  it('requires authentication to submit a review or change the reminder', async () => {
    await request(app)
      .post('/api/v1/room-reviews')
      .send({ roomId: 'room-123', rating: 4 })
      .expect(401);
    await request(app).post('/api/v1/room-reviews/reminder').send({ remindInDays: 7 }).expect(401);

    expect(mockRepository.createReview).not.toHaveBeenCalled();
    expect(mockRepository.setReminder).not.toHaveBeenCalled();
  });
});
