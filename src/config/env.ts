import dotenv from 'dotenv';

dotenv.config();

export interface Config {
  nodeEnv: string;
  port: number;
  corsOrigin: string;
  resendApiKey?: string;
  emailFrom?: string;
  frontendUrl?: string;
  /** Limit signed-in devices per plan. Set ENFORCE_SINGLE_SESSION=false to disable (staged rollout). */
  enforceSingleSession: boolean;
  firebase: {
    projectId: string;
    privateKey: string;
    clientEmail: string;
  };
}

// These three settings have safe defaults. Only Firebase Admin credentials
// are required to start the API.
const requiredEnvVars = [
  'FIREBASE_PROJECT_ID',
  'FIREBASE_PRIVATE_KEY',
  'FIREBASE_CLIENT_EMAIL',
];

for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
}

export const config: Config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  resendApiKey: process.env.RESEND_API_KEY,
  emailFrom: process.env.EMAIL_FROM,
  frontendUrl: process.env.FRONTEND_URL,
  enforceSingleSession: process.env.ENFORCE_SINGLE_SESSION !== 'false',
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID!,
    privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, '\n'),
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
  },
};

const configuredCorsOrigins = config.corsOrigin
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export function isAllowedCorsOrigin(origin?: string): boolean {
  if (!origin || configuredCorsOrigins.includes(origin)) return true;
  // Allow previews for this frontend project only, not arbitrary Vercel apps.
  return /^https:\/\/syncorrazon-frontend-[a-z0-9-]+\.vercel\.app$/i.test(origin);
}

export default config;
