import admin from 'firebase-admin';
import { getAuth } from 'firebase-admin/auth';

export function initializeFirebase() {
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID!,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
        privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, '\n'),
      }),
    });
    // Optional fields (displayName, videoUrl, ...) may be undefined; skip them instead of throwing
    admin.firestore().settings({ ignoreUndefinedProperties: true });
  }
}

initializeFirebase();

export const auth = getAuth();
