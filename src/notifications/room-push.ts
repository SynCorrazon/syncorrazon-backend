import admin from 'firebase-admin';
import { isUserPresentInRoom } from './room-presence.js';

const db = admin.firestore();
const TOKEN_COLLECTION = 'pushTokens';

export async function sendRoomJoinPush(
  creatorUid: string,
  roomId: string,
  roomCode: string,
  participantName: string
): Promise<void> {
  // The existing in-room toast is sufficient when the host is already there.
  if (isUserPresentInRoom(creatorUid, roomId)) return;

  const tokenSnapshot = await db.collection('users').doc(creatorUid).collection(TOKEN_COLLECTION).get();
  if (tokenSnapshot.empty) return;

  const tokenDocuments = tokenSnapshot.docs;
  for (let offset = 0; offset < tokenDocuments.length; offset += 500) {
    const batch = tokenDocuments.slice(offset, offset + 500);
    const tokens = batch.map((document) => String(document.data().token || '')).filter(Boolean);
    if (tokens.length === 0) continue;

    const response = await admin.messaging().sendEachForMulticast({
      tokens,
      data: {
        title: 'Someone joined your room',
        body: `${participantName} has joined your room.`,
        roomId,
        roomCode,
        url: `/watch/${encodeURIComponent(roomCode)}`,
      },
      webpush: {
        headers: { Urgency: 'high' },
        fcmOptions: { link: `/watch/${encodeURIComponent(roomCode)}` },
      },
    });

    const staleTokens = response.responses
      .map((result, index) => ({
        token: tokens[index],
        errorCode: result.error?.code,
      }))
      .filter(({ errorCode }) =>
        errorCode === 'messaging/registration-token-not-registered' ||
        errorCode === 'messaging/invalid-registration-token'
      )
      .map(({ token }) => token);

    if (staleTokens.length) {
      const staleSet = new Set(staleTokens);
      const deletes = tokenDocuments.filter((document) => staleSet.has(String(document.data().token || '')));
      await Promise.all(deletes.map((document) => document.ref.delete()));
    }
  }
}
