import type { Server } from 'socket.io';
import type { SessionNotifier } from './sessions.types.js';

/** Every socket opened by a signed-in device joins this room, so a session can be addressed directly. */
export const sessionRoom = (sessionId: string): string => `session:${sessionId}`;

// Give the 'session:revoked' event time to reach the client before the transport is closed.
const DISCONNECT_DELAY_MS = 500;

/**
 * Socket.IO-backed notifier. The Server is created in server.ts, so it is attached
 * after construction. Until then (e.g. in HTTP-only tests) every device counts as offline.
 */
export class SocketSessionNotifier implements SessionNotifier {
  private io?: Server;

  attach(io: Server): void {
    this.io = io;
  }

  async isOnline(_uid: string, sessionId: string): Promise<boolean> {
    if (!this.io) return false;
    const sockets = await this.io.in(sessionRoom(sessionId)).fetchSockets();
    return sockets.length > 0;
  }

  requestTakeover(
    sessionId: string,
    payload: { requestId: string; deviceLabel: string; expiresAt: number }
  ): void {
    this.io?.to(sessionRoom(sessionId)).emit('session:takeover-request', payload);
  }

  notifyTakeoverCancelled(sessionId: string, requestId: string): void {
    this.io?.to(sessionRoom(sessionId)).emit('session:takeover-cancelled', { requestId });
  }

  notifySessionRevoked(sessionId: string, reason: string): void {
    const io = this.io;
    if (!io) return;
    io.to(sessionRoom(sessionId)).emit('session:revoked', { reason });
    setTimeout(() => io.in(sessionRoom(sessionId)).disconnectSockets(true), DISCONNECT_DELAY_MS).unref();
  }
}

export const sessionNotifier = new SocketSessionNotifier();
