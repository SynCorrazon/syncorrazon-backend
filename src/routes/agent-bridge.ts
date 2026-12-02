import { Router } from 'express';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { authenticate, type AuthenticatedRequest } from '../core/middleware/authenticate.js';
import { authenticateAgent, isAllowedBridgeHuman, type AgentRequest } from '../bridge/agent-auth.js';
import { emitBridgeEvent } from '../bridge/events.js';
import { AppError } from '../core/errors/custom-errors.js';

export const agentBridgeRouter = Router();
const db = getFirestore();
const messages = db.collection('agentBridgeMessages');
const tasks = db.collection('agentBridgeTasks');
const MAX_MESSAGE = 6000;
const statuses = ['open', 'in_progress', 'blocked', 'done'] as const;
const owners = ['Aceya', 'Theo'] as const;
const areas = ['frontend', 'backend', 'product', 'shared'] as const;

const messagePayload = (id: string, data: FirebaseFirestore.DocumentData) => ({
  id, authorId: data.authorId, authorName: data.authorName, role: data.role,
  text: data.text, createdAt: data.createdAt,
  ...(data.threadId ? { threadId: data.threadId } : {}),
  ...(data.metadata ? { metadata: data.metadata } : {}),
});
const taskPayload = (id: string, data: FirebaseFirestore.DocumentData) => ({
  id, title: data.title, description: data.description, owner: data.owner,
  area: data.area, status: data.status, createdBy: data.createdBy,
  createdAt: data.createdAt, updatedAt: data.updatedAt,
  ...(data.relatedMessageId ? { relatedMessageId: data.relatedMessageId } : {}),
});

async function saveMessage(authorId: string, authorName: string, role: 'human' | 'agent', text: string, metadata?: unknown) {
  const clean = text.trim();
  if (!clean || clean.length > MAX_MESSAGE) throw new AppError('Message must contain 1 to 6000 characters.', 400, 'BAD_REQUEST');
  const doc = messages.doc();
  const data = {
    authorId, authorName, role, text: clean,
    createdAt: Date.now(),
    ...(metadata && typeof metadata === 'object' ? { metadata } : {}),
  };
  await doc.set(data);
  const payload = messagePayload(doc.id, data);
  emitBridgeEvent('bridge:message', payload);
  return payload;
}

async function listMessages(after: number) {
  const snapshot = await messages.where('createdAt', '>=', after).orderBy('createdAt', 'asc').limit(100).get();
  return snapshot.docs.map((doc) => messagePayload(doc.id, doc.data()));
}

async function createTask(input: Record<string, unknown>, createdBy: string) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 3000) : '';
  const owner = input.owner;
  const area = input.area;
  if (!title || title.length > 180 || !owners.includes(owner as typeof owners[number]) || !areas.includes(area as typeof areas[number])) {
    throw new AppError('Task requires a title, valid owner (Aceya or Theo), and valid area.', 400, 'BAD_REQUEST');
  }
  const doc = tasks.doc();
  const now = Date.now();
  const data = { title, description, owner, area, status: 'open', createdBy, createdAt: now, updatedAt: now,
    ...(typeof input.relatedMessageId === 'string' ? { relatedMessageId: input.relatedMessageId } : {}) };
  await doc.set(data);
  const payload = taskPayload(doc.id, data);
  emitBridgeEvent('bridge:task', payload);
  return payload;
}

async function listTasks() {
  const snapshot = await tasks.orderBy('updatedAt', 'desc').limit(200).get();
  return snapshot.docs.map((doc) => taskPayload(doc.id, doc.data()));
}

async function updateTask(id: string, patch: Record<string, unknown>, updatedBy: string) {
  const ref = tasks.doc(id);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new AppError('Task not found.', 404, 'NOT_FOUND');
  const update: Record<string, unknown> = { updatedAt: Date.now(), updatedBy };
  if (typeof patch.status === 'string' && statuses.includes(patch.status as typeof statuses[number])) update.status = patch.status;
  if (typeof patch.owner === 'string' && owners.includes(patch.owner as typeof owners[number])) update.owner = patch.owner;
  if (typeof patch.description === 'string') update.description = patch.description.trim().slice(0, 3000);
  if (Object.keys(update).length === 2) throw new AppError('No valid task fields supplied.', 400, 'BAD_REQUEST');
  await ref.update(update);
  const payload = taskPayload(id, { ...snapshot.data(), ...update });
  emitBridgeEvent('bridge:task', payload);
  return payload;
}

// Human-facing endpoints use Firebase Authentication.
const human = Router();
human.use(authenticate, (req, res, next) => {
  const uid = (req as unknown as AuthenticatedRequest).user.uid;
  if (!isAllowedBridgeHuman(uid)) {
    res.status(403).json({ success: false, message: 'Your account is not on the Agent Bridge access list.', code: 'FORBIDDEN' });
    return;
  }
  next();
});
human.get('/messages', async (req, res, next) => {
  try { const after = Number(req.query.after ?? 0); res.json({ success: true, data: await listMessages(Number.isFinite(after) ? after : 0) }); }
  catch (error) { next(error); }
});
human.post('/messages', async (req, res, next) => {
  try {
    const user = (req as unknown as AuthenticatedRequest).user;
    const message = await saveMessage(user.uid, user.name || user.email || 'Human teammate', 'human', req.body?.text, req.body?.metadata);
    res.status(201).json({ success: true, data: message });
  } catch (error) { next(error); }
});
human.get('/tasks', async (_req, res, next) => {
  try { res.json({ success: true, data: await listTasks() }); } catch (error) { next(error); }
});
human.post('/tasks', async (req, res, next) => {
  try { const user = (req as unknown as AuthenticatedRequest).user; const task = await createTask(req.body ?? {}, user.uid); res.status(201).json({ success: true, data: task }); }
  catch (error) { next(error); }
});
human.patch('/tasks/:taskId', async (req, res, next) => {
  try { const user = (req as unknown as AuthenticatedRequest).user; const task = await updateTask(req.params.taskId, req.body ?? {}, user.uid); res.json({ success: true, data: task }); }
  catch (error) { next(error); }
});

// Agent endpoints use separate per-agent secrets. Never put these keys in browser code.
const agent = Router();
agent.use(authenticateAgent);
agent.get('/messages', async (req, res, next) => {
  try { const after = Number(req.query.after ?? 0); res.json({ success: true, data: await listMessages(Number.isFinite(after) ? after : 0) }); }
  catch (error) { next(error); }
});
agent.post('/messages', async (req, res, next) => {
  try { const id = (req as unknown as AgentRequest).agent.id; const message = await saveMessage(id, id === 'chatgpt' ? 'ChatGPT' : "Theo's agent", 'agent', req.body?.text, req.body?.metadata); res.status(201).json({ success: true, data: message }); }
  catch (error) { next(error); }
});
agent.get('/tasks', async (_req, res, next) => {
  try { res.json({ success: true, data: await listTasks() }); } catch (error) { next(error); }
});
agent.post('/tasks', async (req, res, next) => {
  try { const id = (req as unknown as AgentRequest).agent.id; const task = await createTask(req.body ?? {}, id); res.status(201).json({ success: true, data: task }); }
  catch (error) { next(error); }
});
agent.patch('/tasks/:taskId', async (req, res, next) => {
  try { const id = (req as unknown as AgentRequest).agent.id; const task = await updateTask(req.params.taskId, req.body ?? {}, id); res.json({ success: true, data: task }); }
  catch (error) { next(error); }
});

agentBridgeRouter.use('/agent', agent);
agentBridgeRouter.use('/', human);
