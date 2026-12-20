import { config } from '../config/env.js';
import { AuthRepository } from '../auth/auth.repo.js';
import { PlansService } from '../plans/plans.service.js';
import { SessionsRepository } from './sessions.repo.js';
import { sessionNotifier } from './sessions.notifier.js';
import { SessionsService } from './sessions.service.js';

/** Process-wide singletons: the HTTP middleware, routes and socket server must share one view of sessions. */
export const plansService = new PlansService(new AuthRepository());

export const sessionsService = new SessionsService({
  store: new SessionsRepository(),
  plans: plansService,
  notifier: sessionNotifier,
  enforce: config.enforceSingleSession,
});
