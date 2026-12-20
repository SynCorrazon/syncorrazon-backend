/**
 * Plan catalogue. This is the ONLY place that says what each plan may do.
 * Feature code must ask for an entitlement (see requireEntitlement) rather than
 * checking a plan name, so adding or changing a plan never touches feature code.
 */
export type PlanId = 'free' | 'pro';

export interface Entitlements {
  /** How many devices may be signed in at the same time. */
  maxConcurrentSessions: number;
}

export const DEFAULT_PLAN: PlanId = 'free';

export const PLANS: Record<PlanId, Entitlements> = {
  free: { maxConcurrentSessions: 1 },
  // Placeholder values for the future paid tier; adjust when pricing is decided.
  pro: { maxConcurrentSessions: 3 },
};

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && Object.hasOwn(PLANS, value);
}

export function getEntitlements(plan: PlanId): Entitlements {
  return PLANS[plan];
}
