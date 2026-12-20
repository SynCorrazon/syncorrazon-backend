import { jest } from '@jest/globals';
import { SessionsService } from '../sessions/sessions.service.js';
import type { Session, SessionNotifier, SessionStore } from '../sessions/sessions.types.js';
import type { PlanId } from '../plans/plans.config.js';

class FakeStore implements SessionStore {
  sessions = new Map<string, Session>();
  private n = 0;
  async create(uid: string, deviceLabel: string, now: Date) {
    const session: Session = {
      id: `s${++this.n}`, uid, deviceLabel, status: 'active', createdAt: now, lastSeenAt: now,
    };
    this.sessions.set(session.id, { ...session });
    return session;
  }
  async findById(id: string) {
    const s = this.sessions.get(id);
    return s ? { ...s } : null;
  }
  async listActive(uid: string) {
    return [...this.sessions.values()]
      .filter((s) => s.uid === uid && s.status === 'active')
      .map((s) => ({ ...s }));
  }
  async touch(id: string, at: Date) {
    this.sessions.get(id)!.lastSeenAt = at;
  }
  async revoke(id: string, reason: string) {
    Object.assign(this.sessions.get(id)!, { status: 'revoked', revokedReason: reason });
  }
}

const UID = 'user-1';

function setup(options: { plan?: PlanId; enforce?: boolean; online?: boolean } = {}) {
  let clock = 1_000_000;
  const store = new FakeStore();
  const online = { value: options.online ?? true };
  const notifier = {
    isOnline: jest.fn(async () => online.value),
    requestTakeover: jest.fn(),
    notifySessionRevoked: jest.fn(),
    notifyTakeoverCancelled: jest.fn(),
  };
  const service = new SessionsService({
    store,
    plans: { getPlan: async () => options.plan ?? 'free' },
    notifier: notifier as unknown as SessionNotifier,
    enforce: options.enforce ?? true,
    now: () => clock,
  });
  return { service, store, notifier, online, advance: (ms: number) => { clock += ms; } };
}

describe('SessionsService', () => {
  describe('claim', () => {
    it('lets the first device in', async () => {
      const { service } = setup();
      const result = await service.claim(UID, { deviceLabel: 'Chrome on Mac' });
      expect(result.status).toBe('created');
      expect(result.session.deviceLabel).toBe('Chrome on Mac');
    });

    it('blocks a second device on the free plan and names the active one', async () => {
      const { service } = setup();
      await service.claim(UID, { deviceLabel: 'Chrome on Mac' });
      await expect(service.claim(UID, { deviceLabel: 'Safari on iPhone' })).rejects.toMatchObject({
        statusCode: 409,
        code: 'SESSION_LIMIT_REACHED',
        details: { activeDevice: { deviceLabel: 'Chrome on Mac' } },
      });
    });

    it('resumes the same device instead of counting it twice (page reload)', async () => {
      const { service } = setup();
      const first = await service.claim(UID, { deviceLabel: 'Chrome' });
      const again = await service.claim(UID, { deviceLabel: 'Chrome', sessionId: first.session.id });
      expect(again).toMatchObject({ status: 'resumed', session: { id: first.session.id } });
    });

    it('allows several devices when the plan permits (pro)', async () => {
      const { service } = setup({ plan: 'pro' });
      await service.claim(UID, { deviceLabel: 'A' });
      await service.claim(UID, { deviceLabel: 'B' });
      await service.claim(UID, { deviceLabel: 'C' });
      await expect(service.claim(UID, { deviceLabel: 'D' })).rejects.toMatchObject({ statusCode: 409 });
    });

    it('does not let accounts share a limit', async () => {
      const { service } = setup();
      await service.claim(UID, {});
      await expect(service.claim('someone-else', {})).resolves.toMatchObject({ status: 'created' });
    });

    it('does not let simultaneous logins both squeeze under the limit', async () => {
      const { service } = setup();
      const results = await Promise.allSettled([
        service.claim(UID, { deviceLabel: 'A' }),
        service.claim(UID, { deviceLabel: 'B' }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('frees the slot when the other device has gone idle', async () => {
      const { service, advance } = setup();
      const first = await service.claim(UID, { deviceLabel: 'Old' });
      advance(3 * 60_000);
      await expect(service.claim(UID, { deviceLabel: 'New' })).resolves.toMatchObject({ status: 'created' });
      await expect(service.validate(UID, first.session.id)).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    });

    it('frees the slot after sign-out', async () => {
      const { service } = setup();
      const first = await service.claim(UID, {});
      await service.endSession(UID, first.session.id);
      await expect(service.claim(UID, {})).resolves.toMatchObject({ status: 'created' });
    });
  });

  describe('validate', () => {
    it('requires a session id', async () => {
      const { service } = setup();
      await expect(service.validate(UID, undefined)).rejects.toMatchObject({ code: 'SESSION_REQUIRED' });
    });

    it('rejects an unknown session and another account\'s session', async () => {
      const { service } = setup();
      const mine = await service.claim(UID, {});
      await expect(service.validate(UID, 'nope')).rejects.toMatchObject({ code: 'SESSION_REQUIRED' });
      await expect(service.validate('intruder', mine.session.id)).rejects.toMatchObject({ code: 'SESSION_REQUIRED' });
    });

    it('accepts an active session', async () => {
      const { service } = setup();
      const mine = await service.claim(UID, {});
      await expect(service.validate(UID, mine.session.id)).resolves.toBeUndefined();
    });

    it('does nothing when enforcement is off', async () => {
      const { service } = setup({ enforce: false });
      await expect(service.validate(UID, undefined)).resolves.toBeUndefined();
    });
  });

  describe('switching devices', () => {
    async function withTwoDevices(options = {}) {
      const ctx = setup(options);
      const a = await ctx.service.claim(UID, { deviceLabel: 'Laptop' });
      const takeover = await ctx.service.requestTakeover(UID, 'Phone');
      return { ...ctx, a: a.session, takeover };
    }

    it('asks the signed-in device and waits for its answer', async () => {
      const { takeover, notifier, a } = await withTwoDevices();
      expect(takeover.status).toBe('pending');
      expect(notifier.requestTakeover).toHaveBeenCalledWith(
        a.id,
        expect.objectContaining({ requestId: takeover.requestId, deviceLabel: 'Phone' })
      );
    });

    it('hands over when the signed-in device approves', async () => {
      const { service, takeover, a, notifier } = await withTwoDevices();
      await service.respondToTakeover(UID, a.id, takeover.requestId, true);
      const result = await service.getTakeover(UID, takeover.requestId);
      expect(result).toMatchObject({ status: 'approved', resolution: 'approved' });
      await expect(service.validate(UID, a.id)).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
      await expect(service.validate(UID, result.session!.id)).resolves.toBeUndefined();
      expect(notifier.notifySessionRevoked).toHaveBeenCalledWith(a.id, 'takeover');
    });

    it('keeps the signed-in device when it denies', async () => {
      const { service, takeover, a } = await withTwoDevices();
      await service.respondToTakeover(UID, a.id, takeover.requestId, false);
      const result = await service.getTakeover(UID, takeover.requestId);
      expect(result).toMatchObject({ status: 'denied' });
      expect(result.session).toBeUndefined();
      await expect(service.validate(UID, a.id)).resolves.toBeUndefined();
    });

    it('hands over automatically if the signed-in device never answers', async () => {
      const { service, takeover, a, advance } = await withTwoDevices();
      advance(31_000);
      const result = await service.getTakeover(UID, takeover.requestId);
      expect(result).toMatchObject({ status: 'approved', resolution: 'timeout' });
      await expect(service.validate(UID, a.id)).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    });

    it('treats a late denial as too late', async () => {
      const { service, takeover, a, advance } = await withTwoDevices();
      advance(31_000);
      const result = await service.respondToTakeover(UID, a.id, takeover.requestId, false);
      expect(result).toMatchObject({ status: 'approved', resolution: 'timeout' });
    });

    it('hands over immediately when the signed-in device is offline', async () => {
      const ctx = setup({ online: false });
      const a = await ctx.service.claim(UID, { deviceLabel: 'Laptop' });
      const result = await ctx.service.requestTakeover(UID, 'Phone');
      expect(result).toMatchObject({ status: 'approved', resolution: 'timeout' });
      await expect(ctx.service.validate(UID, a.session.id)).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    });

    it('only lets the targeted device answer', async () => {
      const { service, takeover } = await withTwoDevices();
      await expect(
        service.respondToTakeover(UID, 'some-other-session', takeover.requestId, true)
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it('hides a request from other accounts', async () => {
      const { service, takeover } = await withTwoDevices();
      await expect(service.getTakeover('intruder', takeover.requestId)).rejects.toMatchObject({ statusCode: 404 });
    });

    it('allows only one waiting request at a time', async () => {
      const { service } = await withTwoDevices();
      await expect(service.requestTakeover(UID, 'Tablet')).rejects.toMatchObject({ statusCode: 409 });
    });

    it('leaves the signed-in device alone when the waiting device cancels', async () => {
      const { service, takeover, a, notifier, advance } = await withTwoDevices();
      await service.cancelTakeover(UID, takeover.requestId);
      expect(notifier.notifyTakeoverCancelled).toHaveBeenCalledWith(a.id, takeover.requestId);
      advance(31_000);
      const result = await service.getTakeover(UID, takeover.requestId);
      expect(result).toMatchObject({ status: 'denied', resolution: 'cancelled' });
      await expect(service.validate(UID, a.id)).resolves.toBeUndefined();
    });

    it('makes people wait between switches', async () => {
      const { service, takeover, a, advance } = await withTwoDevices();
      await service.respondToTakeover(UID, a.id, takeover.requestId, true);
      await expect(service.requestTakeover(UID, 'Laptop again')).rejects.toMatchObject({
        statusCode: 429,
        code: 'TAKEOVER_COOLDOWN',
      });
      advance(61_000);
      await expect(service.requestTakeover(UID, 'Laptop again')).resolves.toMatchObject({ status: 'pending' });
    });
  });
});
