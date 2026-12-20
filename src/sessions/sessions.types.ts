export type SessionStatus = 'active' | 'revoked';

export interface Session {
  id: string;
  uid: string;
  deviceLabel: string;
  status: SessionStatus;
  createdAt: Date;
  lastSeenAt: Date;
  revokedReason?: string;
}

export type TakeoverStatus = 'pending' | 'approved' | 'denied';

export interface TakeoverRequest {
  id: string;
  uid: string;
  /** The device that wants in. */
  deviceLabel: string;
  /** The signed-in device that must approve. */
  targetSessionId: string;
  status: TakeoverStatus;
  /** Why it resolved: the user's answer, or the target not answering in time. */
  resolution?: 'approved' | 'denied' | 'timeout' | 'cancelled';
  createdAt: number;
  expiresAt: number;
  /** Set once approved; only ever returned to the requesting user. */
  session?: Session;
}

export interface TakeoverView {
  requestId: string;
  status: TakeoverStatus;
  resolution?: TakeoverRequest['resolution'];
  expiresAt: number;
  session?: { id: string; deviceLabel: string };
}

export interface ClaimResult {
  status: 'created' | 'resumed';
  session: { id: string; deviceLabel: string };
}

/** Persistence port, so the rules can be tested without Firestore. */
export interface SessionStore {
  create(uid: string, deviceLabel: string, now: Date): Promise<Session>;
  findById(id: string): Promise<Session | null>;
  listActive(uid: string): Promise<Session[]>;
  touch(id: string, at: Date): Promise<void>;
  revoke(id: string, reason: string): Promise<void>;
}

/** Realtime port: pushes to a specific signed-in device. */
export interface SessionNotifier {
  isOnline(uid: string, sessionId: string): Promise<boolean>;
  requestTakeover(
    sessionId: string,
    payload: { requestId: string; deviceLabel: string; expiresAt: number }
  ): void;
  notifySessionRevoked(sessionId: string, reason: string): void;
  notifyTakeoverCancelled(sessionId: string, requestId: string): void;
}
