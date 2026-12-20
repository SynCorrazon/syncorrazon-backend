import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError } from '../core/errors/custom-errors.js';
import { getEntitlements } from '../plans/plans.config.js';
import type { PlanLookup } from '../plans/plans.service.js';
import {
  SessionLimitError,
  SessionRequiredError,
  SessionRevokedError,
  TakeoverCooldownError,
} from './sessions.errors.js';
import type {
  ClaimResult,
  Session,
  SessionNotifier,
  SessionStore,
  TakeoverRequest,
  TakeoverView,
} from './sessions.types.js';

export interface SessionsTuning {
  /** A device with no heartbeat for this long no longer counts towards the limit. */
  staleAfterMs: number;
  /** How long the signed-in device has to answer a takeover request. */
  takeoverTimeoutMs: number;
  /** Minimum gap between completed takeovers for one account. */
  takeoverCooldownMs: number;
  /** How long validation results are reused before re-reading the store. */
  validationCacheMs: number;
  /** Minimum gap between lastSeenAt writes. */
  touchEveryMs: number;
}

export const DEFAULT_TUNING: SessionsTuning = {
  staleAfterMs: 2 * 60_000,
  takeoverTimeoutMs: 30_000,
  takeoverCooldownMs: 60_000,
  validationCacheMs: 15_000,
  touchEveryMs: 30_000,
};

export interface SessionsServiceDeps {
  store: SessionStore;
  plans: PlanLookup;
  notifier: SessionNotifier;
  /** When false, nothing is enforced (staged rollout / local development). */
  enforce: boolean;
  tuning?: Partial<SessionsTuning>;
  now?: () => number;
}

const MAX_LABEL = 60;
const sanitizeLabel = (label: unknown): string => {
  const text = typeof label === 'string' ? label.replace(/[\u0000-\u001f]/g, '').trim() : '';
  return text.slice(0, MAX_LABEL) || 'Unknown device';
};

const brief = (session: Session) => ({ id: session.id, deviceLabel: session.deviceLabel });

/**
 * Enforces "at most N signed-in devices" where N comes from the user's plan.
 * State that must survive restarts lives in the store; takeover requests are
 * short-lived (seconds) and kept in memory alongside the socket connections they target.
 */
export class SessionsService {
  private readonly store: SessionStore;
  private readonly plans: PlanLookup;
  private readonly notifier: SessionNotifier;
  private readonly enforce: boolean;
  private readonly tuning: SessionsTuning;
  private readonly now: () => number;

  private readonly validationCache = new Map<string, { session: Session | null; at: number }>();
  private readonly takeovers = new Map<string, TakeoverRequest>();
  private readonly lastTakeoverAt = new Map<string, number>();
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(deps: SessionsServiceDeps) {
    this.store = deps.store;
    this.plans = deps.plans;
    this.notifier = deps.notifier;
    this.enforce = deps.enforce;
    this.tuning = { ...DEFAULT_TUNING, ...deps.tuning };
    this.now = deps.now ?? Date.now;
  }

  get enforcing(): boolean {
    return this.enforce;
  }

  // ---- request-time validation -------------------------------------------------

  /** Throws unless `sessionId` is an active session owned by `uid`. No-op when not enforcing. */
  async validate(uid: string, sessionId: string | undefined): Promise<void> {
    if (!this.enforce) return;
    if (!sessionId) throw new SessionRequiredError();

    const session = await this.lookup(sessionId);
    if (!session || session.uid !== uid) throw new SessionRequiredError();
    if (session.status !== 'active') throw new SessionRevokedError();

    this.touchThrottled(session);
  }

  private async lookup(sessionId: string): Promise<Session | null> {
    const cached = this.validationCache.get(sessionId);
    if (cached && this.now() - cached.at < this.tuning.validationCacheMs) return cached.session;
    const session = await this.store.findById(sessionId);
    this.validationCache.set(sessionId, { session, at: this.now() });
    return session;
  }

  private touchThrottled(session: Session): void {
    const now = this.now();
    if (now - session.lastSeenAt.getTime() < this.tuning.touchEveryMs) return;
    session.lastSeenAt = new Date(now);
    void this.store.touch(session.id, session.lastSeenAt).catch(() => undefined);
  }

  /** Explicit keep-alive from the device. */
  async heartbeat(uid: string, sessionId: string | undefined): Promise<void> {
    await this.validate(uid, sessionId);
    if (!this.enforce || !sessionId) return;
    const session = await this.lookup(sessionId);
    if (session) this.touchThrottled(session);
  }

  // ---- claiming a session ------------------------------------------------------

  /**
   * Called right after Firebase login (and on every page load with the stored id).
   * Resumes the caller's own session, creates one if the plan allows, or throws
   * SessionLimitError so the client can offer to switch devices.
   */
  claim(uid: string, input: { deviceLabel?: unknown; sessionId?: unknown }): Promise<ClaimResult> {
    return this.withLock(uid, async () => {
      if (typeof input.sessionId === 'string' && input.sessionId) {
        const existing = await this.store.findById(input.sessionId);
        if (existing && existing.uid === uid && existing.status === 'active') {
          this.touchThrottled(existing);
          return { status: 'resumed', session: brief(existing) } as ClaimResult;
        }
      }

      const deviceLabel = sanitizeLabel(input.deviceLabel);
      const active = await this.activeSessions(uid);
      if (active.length < (await this.limitFor(uid))) {
        return { status: 'created', session: brief(await this.open(uid, deviceLabel)) } as ClaimResult;
      }
      throw new SessionLimitError(this.pickTarget(active));
    });
  }

  // ---- switching devices -------------------------------------------------------

  /** The new device asks the signed-in device for permission to take over. */
  requestTakeover(uid: string, deviceLabelInput: unknown): Promise<TakeoverView> {
    return this.withLock(uid, async () => {
      this.pruneTakeovers();
      const now = this.now();

      const pending = [...this.takeovers.values()].find(
        (request) => request.uid === uid && request.status === 'pending'
      );
      if (pending) {
        // One request at a time, so a second device can't ride on another device's approval.
        if (!(await this.resolveIfExpired(pending))) {
          throw new ConflictError('A request to switch devices is already waiting for approval.');
        }
      }

      const last = this.lastTakeoverAt.get(uid);
      if (last !== undefined && now - last < this.tuning.takeoverCooldownMs) {
        throw new TakeoverCooldownError(
          Math.ceil((this.tuning.takeoverCooldownMs - (now - last)) / 1000)
        );
      }

      const deviceLabel = sanitizeLabel(deviceLabelInput);
      const active = await this.activeSessions(uid);
      if (active.length < (await this.limitFor(uid))) {
        // Room opened up in the meantime (e.g. the other device went idle).
        const session = await this.open(uid, deviceLabel);
        return this.approvedView(session, 'approved');
      }

      const target = this.pickTarget(active);
      if (!(await this.notifier.isOnline(uid, target.id))) {
        // Nobody is there to answer, so waiting would only lock the owner out.
        return this.approvedView(await this.replace(uid, target, deviceLabel), 'timeout');
      }

      const request: TakeoverRequest = {
        id: randomUUID(),
        uid,
        deviceLabel,
        targetSessionId: target.id,
        status: 'pending',
        createdAt: now,
        expiresAt: now + this.tuning.takeoverTimeoutMs,
      };
      this.takeovers.set(request.id, request);
      this.notifier.requestTakeover(target.id, {
        requestId: request.id,
        deviceLabel,
        expiresAt: request.expiresAt,
      });
      return this.view(request);
    });
  }

  /** Polled by the waiting device. Also completes the handover if the other device never answered. */
  getTakeover(uid: string, requestId: string): Promise<TakeoverView> {
    return this.withLock(uid, async () => {
      const request = this.ownedTakeover(uid, requestId);
      await this.resolveIfExpired(request);
      return this.view(request);
    });
  }

  /** The waiting device gave up (cancelled or signed out), so the other device shouldn't be bothered or displaced. */
  cancelTakeover(uid: string, requestId: string): Promise<TakeoverView> {
    return this.withLock(uid, async () => {
      const request = this.ownedTakeover(uid, requestId);
      if (request.status === 'pending') {
        request.status = 'denied';
        request.resolution = 'cancelled';
        this.notifier.notifyTakeoverCancelled(request.targetSessionId, request.id);
      }
      return this.view(request);
    });
  }

  /** The signed-in device answers. Only the targeted session may do so. */
  respondToTakeover(
    uid: string,
    sessionId: string | undefined,
    requestId: string,
    approve: boolean
  ): Promise<TakeoverView> {
    return this.withLock(uid, async () => {
      if (!sessionId) throw new SessionRequiredError();
      const request = this.ownedTakeover(uid, requestId);
      if (request.targetSessionId !== sessionId) throw new NotFoundError('Takeover request not found');

      if (!(await this.resolveIfExpired(request)) && request.status === 'pending') {
        if (approve) {
          const target = await this.store.findById(request.targetSessionId);
          await this.completeTakeover(request, target, 'approved');
        } else {
          request.status = 'denied';
          request.resolution = 'denied';
        }
      }
      return this.view(request);
    });
  }

  /** Normal sign-out from this device frees its slot. */
  async endSession(uid: string, sessionId: string | undefined): Promise<void> {
    if (!sessionId) return;
    const session = await this.store.findById(sessionId);
    if (!session || session.uid !== uid || session.status !== 'active') return;
    await this.revoke(session, 'logout');
  }

  // ---- internals ---------------------------------------------------------------

  private async limitFor(uid: string): Promise<number> {
    return getEntitlements(await this.plans.getPlan(uid)).maxConcurrentSessions;
  }

  /** Active sessions that are still in use; idle ones are retired so they can't linger as a second device. */
  private async activeSessions(uid: string): Promise<Session[]> {
    const now = this.now();
    const fresh: Session[] = [];
    for (const session of await this.store.listActive(uid)) {
      if (now - session.lastSeenAt.getTime() > this.tuning.staleAfterMs) {
        await this.revoke(session, 'expired');
      } else {
        fresh.push(session);
      }
    }
    return fresh;
  }

  /** The device that has been quiet longest is the one asked to step aside. */
  private pickTarget(active: Session[]): Session {
    return [...active].sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime())[0]!;
  }

  private async open(uid: string, deviceLabel: string): Promise<Session> {
    const session = await this.store.create(uid, deviceLabel, new Date(this.now()));
    this.validationCache.set(session.id, { session, at: this.now() });
    return session;
  }

  private async revoke(session: Session, reason: string): Promise<void> {
    await this.store.revoke(session.id, reason);
    session.status = 'revoked';
    session.revokedReason = reason;
    this.validationCache.set(session.id, { session, at: this.now() });
    if (reason !== 'logout') this.notifier.notifySessionRevoked(session.id, reason);
  }

  private async replace(uid: string, target: Session, deviceLabel: string): Promise<Session> {
    await this.revoke(target, 'takeover');
    const session = await this.open(uid, deviceLabel);
    this.lastTakeoverAt.set(uid, this.now());
    return session;
  }

  private async completeTakeover(
    request: TakeoverRequest,
    target: Session | null,
    resolution: 'approved' | 'timeout'
  ): Promise<void> {
    request.session =
      target && target.status === 'active'
        ? await this.replace(request.uid, target, request.deviceLabel)
        : await this.open(request.uid, request.deviceLabel);
    request.status = 'approved';
    request.resolution = resolution;
  }

  /** Returns true if the request had expired and was settled as a timeout. */
  private async resolveIfExpired(request: TakeoverRequest): Promise<boolean> {
    if (request.status !== 'pending' || this.now() < request.expiresAt) return false;
    const target = await this.store.findById(request.targetSessionId);
    await this.completeTakeover(request, target, 'timeout');
    return true;
  }

  private ownedTakeover(uid: string, requestId: string): TakeoverRequest {
    const request = this.takeovers.get(requestId);
    if (!request || request.uid !== uid) throw new NotFoundError('Takeover request not found');
    return request;
  }

  private approvedView(session: Session, resolution: 'approved' | 'timeout'): TakeoverView {
    return {
      requestId: '',
      status: 'approved',
      resolution,
      expiresAt: this.now(),
      session: brief(session),
    };
  }

  private view(request: TakeoverRequest): TakeoverView {
    return {
      requestId: request.id,
      status: request.status,
      resolution: request.resolution,
      expiresAt: request.expiresAt,
      session: request.session ? brief(request.session) : undefined,
    };
  }

  private pruneTakeovers(): void {
    const cutoff = this.now() - 10 * 60_000;
    for (const [id, request] of this.takeovers) {
      if (request.createdAt < cutoff) this.takeovers.delete(id);
    }
  }

  /** Serialises work per account so two simultaneous logins can't both squeeze under the limit. */
  private withLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(uid) ?? Promise.resolve();
    const run = previous.then(task);
    const tail = run.catch(() => undefined);
    this.locks.set(uid, tail);
    void tail.then(() => {
      if (this.locks.get(uid) === tail) this.locks.delete(uid);
    });
    return run;
  }
}
