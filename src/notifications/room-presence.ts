const activeRoomsByUser = new Map<string, Map<string, number>>();

export function addRoomPresence(userId: string, roomId: string): void {
  const rooms = activeRoomsByUser.get(userId) || new Map<string, number>();
  rooms.set(roomId, (rooms.get(roomId) || 0) + 1);
  activeRoomsByUser.set(userId, rooms);
}

export function removeRoomPresence(userId: string, roomId: string): void {
  const rooms = activeRoomsByUser.get(userId);
  if (!rooms) return;
  const remaining = (rooms.get(roomId) || 0) - 1;
  if (remaining > 0) rooms.set(roomId, remaining);
  else rooms.delete(roomId);
  if (rooms.size === 0) activeRoomsByUser.delete(userId);
}

export function isUserPresentInRoom(userId: string, roomId: string): boolean {
  return (activeRoomsByUser.get(userId)?.get(roomId) || 0) > 0;
}
