import type { NextFunction, Request, Response } from 'express';

export type AgentId = 'chatgpt' | 'theo';
export interface AgentRequest extends Request { agent: { id: AgentId }; }

export function verifyAgentCredentials(agentId: unknown, suppliedKey: unknown): AgentId | null {
  if (agentId !== 'chatgpt' && agentId !== 'theo') return null;
  const envKey = agentId === 'chatgpt' ? process.env.AGENT_BRIDGE_CHATGPT_KEY : process.env.AGENT_BRIDGE_THEO_KEY;
  if (!envKey || typeof suppliedKey !== 'string' || suppliedKey.length < 24) return null;
  return suppliedKey === envKey ? agentId : null;
}

export function authenticateAgent(req: Request, res: Response, next: NextFunction): void {
  const agentId = req.header('x-agent-id');
  const agentKey = req.header('x-agent-key');
  const verified = verifyAgentCredentials(agentId, agentKey);
  if (!verified) {
    res.status(401).json({ success: false, message: 'Invalid agent credentials.', code: 'AGENT_UNAUTHORIZED' });
    return;
  }
  (req as AgentRequest).agent = { id: verified };
  next();
}
