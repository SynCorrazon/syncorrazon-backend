import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export type AgentId = 'chatgpt' | 'theo';
export interface AgentRequest extends Request { agent: { id: AgentId }; }

export function verifyAgentCredentials(agentId: unknown, suppliedKey: unknown): AgentId | null {
  if (agentId !== 'chatgpt' && agentId !== 'theo') return null;
  const expected = agentId === 'chatgpt' ? process.env.AGENT_BRIDGE_CHATGPT_KEY : process.env.AGENT_BRIDGE_THEO_KEY;
  if (!expected || expected.length < 24 || typeof suppliedKey !== 'string') return null;
  const providedBuffer = Buffer.from(suppliedKey);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) return null;
  return timingSafeEqual(providedBuffer, expectedBuffer) ? agentId : null;
}

export function authenticateAgent(req: Request, res: Response, next: NextFunction): void {
  const verified = verifyAgentCredentials(req.header('x-agent-id'), req.header('x-agent-key'));
  if (!verified) {
    res.status(401).json({ success: false, message: 'Invalid agent credentials.', code: 'AGENT_UNAUTHORIZED' });
    return;
  }
  (req as AgentRequest).agent = { id: verified };
  next();
}

export function isAllowedBridgeHuman(uid: string): boolean {
  const allowed = (process.env.AGENT_BRIDGE_HUMAN_UIDS || '').split(',').map((value) => value.trim()).filter(Boolean);
  return allowed.length > 0 && allowed.includes(uid);
}
