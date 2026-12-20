import { DEFAULT_PLAN, getEntitlements } from './plans.config.js';
import type { Entitlements, PlanId } from './plans.config.js';

export interface PlanLookup {
  getPlan(uid: string): Promise<PlanId>;
}

interface UserPlanSource {
  findByUid(uid: string): Promise<{ plan?: PlanId } | null>;
}

const CACHE_TTL_MS = 60_000;

/** Resolves a user's plan (cached briefly) and the entitlements that plan grants. */
export class PlansService implements PlanLookup {
  private readonly cache = new Map<string, { plan: PlanId; expiresAt: number }>();

  constructor(
    private readonly users: UserPlanSource,
    private readonly now: () => number = Date.now
  ) {}

  async getPlan(uid: string): Promise<PlanId> {
    const cached = this.cache.get(uid);
    if (cached && cached.expiresAt > this.now()) return cached.plan;
    const user = await this.users.findByUid(uid);
    const plan = user?.plan ?? DEFAULT_PLAN;
    this.cache.set(uid, { plan, expiresAt: this.now() + CACHE_TTL_MS });
    return plan;
  }

  async getEntitlements(uid: string): Promise<Entitlements> {
    return getEntitlements(await this.getPlan(uid));
  }

  /** Call after a plan change (e.g. a billing webhook) so it takes effect immediately. */
  invalidate(uid: string): void {
    this.cache.delete(uid);
  }
}
