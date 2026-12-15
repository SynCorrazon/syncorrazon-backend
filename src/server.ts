import { createServer } from 'http';
import { Server } from 'socket.io';
import app from './app.js';
import { config, isAllowedCorsOrigin } from './config/env.js';
import { logger } from './utils/logger.js';
import { auth } from './config/firebase.js';
import { RoomsRepository } from './rooms/rooms.repo.js';
import { RoomsChatRepository } from './rooms/rooms.chat.repo.js';
import type { ChatMessage } from './rooms/rooms.chat.repo.js';
import type { Room } from './rooms/rooms.types.js';
import type { Socket } from 'socket.io';
import { addRoomPresence, removeRoomPresence } from './notifications/room-presence.js';

const httpServer = createServer(app);
export const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => callback(null, isAllowedCorsOrigin(origin)),
    methods: ['GET', 'POST'],
  },
});

type AuthenticatedSocket = Socket & {
  data: { userId: string; userName: string; roomId?: string; isLeader?: boolean };
};
type Participant = { userId: string; userName: string };

const roomsRepository = new RoomsRepository();
const roomsChatRepository = new RoomsChatRepository();
const liveParticipants = new Map<string, Map<string, Participant>>();

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) return next(new Error('Authentication required'));
    const decoded = await auth.verifyIdToken(token);
    (socket as AuthenticatedSocket).data.userId = decoded.uid;
    (socket as AuthenticatedSocket).data.userName =
      decoded.name || decoded.email?.split('@')[0] || 'Participant';
    next();
  } catch {
    next(new Error('Invalid or expired session'));
  }
});

const findActiveRoom = async (roomIdOrCode: string): Promise<Room | null> => {
  const room = (await roomsRepository.findById(roomIdOrCode)) ||
    (await roomsRepository.findByRoomCode(roomIdOrCode.toUpperCase()));
  return room?.isActive ? room : null;
};

io.on('connection', (untypedSocket) => {
  const socket = untypedSocket as AuthenticatedSocket;

  socket.on('join-room', async (request: { roomId?: string } = {}) => {
    try {
      if (typeof request.roomId !== 'string' || !request.roomId) {
        socket.emit('room-error', { message: 'A room code is required.' });
        return;
      }
      const room = await findActiveRoom(request.roomId);
      if (!room || !room.participants.includes(socket.data.userId)) {
        socket.emit('room-error', { message: 'You are not an active participant in this room.' });
        return;
      }

      const channel = `room:${room.id}`;
      if (socket.data.roomId && socket.data.roomId !== room.id) {
        removeRoomPresence(socket.data.userId, socket.data.roomId);
      }
      const roster = liveParticipants.get(room.id) || new Map<string, Participant>();
      const alreadyOnline = [...roster.values()].some((person) => person.userId === socket.data.userId);
      const participant = { userId: socket.data.userId, userName: socket.data.userName };
      roster.set(socket.id, participant);
      liveParticipants.set(room.id, roster);
      if (socket.data.roomId !== room.id) addRoomPresence(socket.data.userId, room.id);
      socket.data.roomId = room.id;
      socket.data.isLeader = room.creatorUid === socket.data.userId;
      await socket.join(channel);

      const others = [...roster.values()].filter((person) => person.userId !== socket.data.userId);
      socket.emit('room-joined', {
        roomId: room.id,
        peerId: others[0]?.userId || null,
        isLeader: room.creatorUid === socket.data.userId,
        leaderId: room.creatorUid,
        participants: [
          ...new Map<string, Participant>(
            [...roster.values()].map(
              (person): [string, Participant] => [person.userId, person]
            )
          ).values(),
        ],
      });
      // Always announce a fresh socket: a refreshed tab must re-establish its
      // peer connections even if the old socket for the same user is still listed.
      socket.to(channel).emit('participant-joined', participant);
      logger.info(
        `join-room ${room.roomCode}: ${participant.userName} (${alreadyOnline ? 'rejoin' : 'new'}), online=${roster.size}`
      );

      try {
        const messages = await roomsChatRepository.listRecent(room.id);
        socket.emit('chat:history', messages);
      } catch (error) {
        logger.error('Unable to load room chat history', error);
        socket.emit('chat:error', { message: 'Chat history is temporarily unavailable.' });
      }
    } catch (error) {
      logger.error('Socket room join failed', error);
      socket.emit('room-error', { message: 'Unable to join room presence.' });
    }
  });

  socket.on('signal', (request: { signal?: unknown; to?: unknown } = {}) => {
    const roomId = socket.data.roomId;
    // The room comes from the authenticated socket's validated membership, never
    // from client-provided identifiers. The target must be in that same room.
    if (!roomId || !request.signal || typeof request.to !== 'string') return;
    const roster = liveParticipants.get(roomId);
    if (!roster) return;
    let delivered = 0;
    for (const [socketId, person] of roster) {
      if (person.userId === request.to) {
        io.to(socketId).emit('signal', {
          signal: request.signal,
          userId: socket.data.userId,
        });
        delivered++;
      }
    }
    const kind = (request.signal as { type?: string }).type || 'candidate';
    logger.info(`signal ${kind} ${socket.data.userName} -> ${request.to} delivered=${delivered}`);
  });

  // Playback sync commands (play/pause/seek/heartbeat) are relayed by the server
  // so sync works on every network, with no peer-to-peer/NAT traversal needed.
  // Only the room leader may drive playback.
  const SYNC_TYPES = new Set(['play', 'pause', 'seek', 'heartbeat']);
  socket.on('sync:command', (command: { type?: unknown; timestamp?: unknown } = {}) => {
    const roomId = socket.data.roomId;
    if (!roomId || !socket.data.isLeader) return;
    if (
      typeof command?.type !== 'string' ||
      !SYNC_TYPES.has(command.type) ||
      typeof command.timestamp !== 'number' ||
      !Number.isFinite(command.timestamp)
    ) {
      return;
    }
    const message = { type: command.type, timestamp: command.timestamp };
    const channel = socket.to(`room:${roomId}`);
    // Heartbeats are disposable; play/pause/seek must arrive.
    if (command.type === 'heartbeat') channel.volatile.emit('sync:command', message);
    else channel.emit('sync:command', message);
  });

  socket.on(
    'chat:send',
    async (
      request: { text?: unknown } = {},
      acknowledge?: (response: {
        success: boolean;
        message?: ChatMessage;
        error?: string;
      }) => void
    ) => {
      const reply = (response: {
        success: boolean;
        message?: ChatMessage;
        error?: string;
      }) => acknowledge?.(response);

      try {
        const roomId = socket.data.roomId;
        const text = typeof request.text === 'string' ? request.text.trim() : '';
        if (!roomId || !text || text.length > 500) {
          reply({ success: false, error: 'Enter a message up to 500 characters.' });
          return;
        }

        const room = await roomsRepository.findById(roomId);
        if (!room?.isActive || !room.participants.includes(socket.data.userId)) {
          reply({ success: false, error: 'You are no longer a participant in this room.' });
          return;
        }

        const message = await roomsChatRepository.create(room.id, {
          text,
          userId: socket.data.userId,
          userName: socket.data.userName,
        });
        io.to(`room:${room.id}`).emit('chat:message', message);
        reply({ success: true, message });
      } catch (error) {
        logger.error('Unable to send room chat message', error);
        reply({ success: false, error: 'Message could not be sent. Please try again.' });
      }
    }
  );

  const leavePresence = async () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    removeRoomPresence(socket.data.userId, roomId);
    const roster = liveParticipants.get(roomId);
    const participant = roster?.get(socket.id);
    roster?.delete(socket.id);
    socket.data.roomId = undefined;
    await socket.leave(`room:${roomId}`);
    if (roster?.size === 0) liveParticipants.delete(roomId);
    else if (participant && ![...(roster?.values() || [])].some((person) => person.userId === participant.userId)) {
      io.to(`room:${roomId}`).emit('participant-left', participant);
    }
  };

  socket.on('leave-room', () => { void leavePresence(); });
  socket.on('disconnect', () => { void leavePresence(); });
});
const PORT = config.port;

httpServer.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`📍 Environment: ${config.nodeEnv}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM signal received: closing HTTP server');
  httpServer.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});


