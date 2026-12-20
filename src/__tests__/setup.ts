import { jest } from '@jest/globals';

// Test-only Firebase configuration. Controller tests mock Firebase and must
// never depend on credentials from a real Firebase project.
process.env.FIREBASE_PROJECT_ID = 'test-project';
process.env.FIREBASE_CLIENT_EMAIL = 'test@test-project.iam.gserviceaccount.com';
process.env.FIREBASE_PRIVATE_KEY =
  '-----BEGIN PRIVATE KEY-----\\ntest-private-key\\n-----END PRIVATE KEY-----';

// Existing controller tests predate device sessions; the sessions suite enables enforcement itself.
process.env.ENFORCE_SINGLE_SESSION = 'false';

// Mock Firebase
jest.mock('../config/firebase.js', () => ({
  auth: {
    verifyIdToken: jest.fn(),
  },
}));

// Mock Firestore (if needed)
jest.mock('firebase-admin/firestore', () => ({
  getFirestore: jest.fn(),
}));

// Global test timeout
jest.setTimeout(30000);
