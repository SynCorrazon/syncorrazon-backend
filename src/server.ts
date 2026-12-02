import { createServer } from 'http';
import { Server } from 'socket.io';
import { getAuth } from 'firebase-admin/auth';
import './config/firebase-admin.js';
import app from './app.js';
import { config } from './config/env.js';
import { logger } from './utils/logger.js';
import { setBridgeIO } from './bridge/events.js';
import { isAllowedBridgeHuman, verifyAgentCredentials } from './bridge/agent-auth.js';

const httpServer = createServer(app);
const allowedOrigins = config.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
export const io = new Server(httpServer, { cors: { origin: allowedOrigins, methods: ['GET', 'POST'] } });
setBridgeIO(io);

io.use(async (socket, next) => {
  try {
    const { token, agentId, agentKey } = socket.handshake.auth ?? {};
    const verifiedAgent = verifyAgentCredentials(agentId, agentKey);
    if (verifiedAgent) {
      socket.data.bridgeActor = { id: verifiedAgent, role: 'agent' };
      next();
      return;
    }
    if (typeof token === 'string' && token.length > 20) {
      const decoded = await getAuth().verifyIdToken(token);
      if (!isAllowedBridgeHuman(decoded.uid)) {
        next(new Error('Forbidden: this account is not on the Agent Bridge access list.'));
        return;
      }
      socket.data.bridgeActor = { id: decoded.uid, role: 'human' };
      next();
      return;
    }
    next(new Error('Unauthorized: valid Firebase token or agent credentials required.'));
  } catch {
    next(new Error('Unauthorized: invalid bridge credentials.'));
  }
});

io.on('connection', (socket) => {
  socket.join('agent-bridge');
  socket.emit('bridge:ready', { connected: true, actor: socket.data.bridgeActor });
});

const PORT = config.port;
httpServer.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`📍 Environment: ${config.nodeEnv}`);
});

process.on('SIGTERM', () => {
  logger.info('SIGTERM signal received: closing HTTP server');
  io.close();
  httpServer.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});
