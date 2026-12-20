import type { PlanId } from '../plans/plans.config.js';

export interface User {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  plan: PlanId;
  createdAt: Date;
}

export interface AuthResponse {
  user: User;
}
