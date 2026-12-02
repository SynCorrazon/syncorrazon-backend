import type { Server } from 'socket.io';

let bridgeIO: Server | null = null;
export const setBridgeIO = (io: Server) => { bridgeIO = io; };
export const emitBridgeEvent = (event: 'bridge:message' | 'bridge:task', payload: unknown) => {
  bridgeIO?.to('agent-bridge').emit(event, payload);
};
