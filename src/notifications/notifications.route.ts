import { createHash } from 'node:crypto';
import { Router } from 'express';
import admin from 'firebase-admin';
import { authMiddleware } from '../core/middleware/auth.js';

const router = Router();
const db = admin.firestore();
const tokenId = (token: string) => createHash('sha256').update(token).digest('hex');

router.put('/push-token', authMiddleware, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (token.length < 100 || token.length > 4096) {
      res.status(400).json({ success: false, message: 'A valid push notification token is required.' });
      return;
    }

    const uid = req.user!.uid;
    await db.collection('users').doc(uid).collection('pushTokens').doc(tokenId(token)).set({
      token,
      platform: 'web',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    res.status(200).json({ success: true, data: { registered: true } });
  } catch (error) {
    next(error);
  }
});

router.delete('/push-token', authMiddleware, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (token.length < 100 || token.length > 4096) {
      res.status(400).json({ success: false, message: 'A valid push notification token is required.' });
      return;
    }

    await db.collection('users').doc(req.user!.uid).collection('pushTokens').doc(tokenId(token)).delete();
    res.status(200).json({ success: true, data: { removed: true } });
  } catch (error) {
    next(error);
  }
});

export function createNotificationsRouter(): Router {
  return router;
}
