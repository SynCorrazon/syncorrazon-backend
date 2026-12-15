import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../core/errors/custom-errors.js';
import type { RoomsRepository } from './rooms.repo.js';
import type { RoomsChatRepository } from './rooms.chat.repo.js';
import type { Room, CreateRoomDTO, RoomResponse } from './rooms.types.js';
import { sendRoomJoinPush } from '../notifications/room-push.js';

export class RoomsService {
  constructor(
    private readonly roomsRepository: RoomsRepository,
    private readonly roomsChatRepository: RoomsChatRepository
  ) {}

  private toResponse(room: Room): RoomResponse {
    return {
      id: room.id,
      roomCode: room.roomCode,
      creatorUid: room.creatorUid,
      participants: room.participants,
      videoUrl: room.videoUrl,
      isActive: room.isActive,
      participantCount: room.participants.length,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  }

  // The frontend routes by the 6-char room code, so accept either a document id or a code
  private async findByIdOrCode(idOrCode: string): Promise<Room | null> {
    return (
      (await this.roomsRepository.findById(idOrCode)) ??
      (await this.roomsRepository.findByRoomCode(idOrCode.toUpperCase()))
    );
  }

  async createRoom(uid: string, data: CreateRoomDTO): Promise<RoomResponse> {
    // A creator may own only one active room. Participant memberships do not
    // prevent a user from joining additional rooms.
    const roomCode = await this.roomsRepository.generateUniqueRoomCode();
    const result = await this.roomsRepository.createIfNoActiveRoomOwned({
      ...data,
      roomCode,
      creatorUid: uid,
    });
    if (!result.created) {
      throw new ConflictError('You already own an active room', {
        activeRoom: this.toResponse(result.room),
      });
    }
    return this.toResponse(result.room);
  }

  async getRoom(roomId: string, uid: string): Promise<RoomResponse> {
    const room = await this.findByIdOrCode(roomId);

    if (!room) {
      throw new NotFoundError('Room not found');
    }

    if (!room.isActive) {
      throw new BadRequestError('Room is no longer active');
    }

    // Check if user is a participant
    if (!room.participants.includes(uid)) {
      throw new ForbiddenError('You are not a participant of this room');
    }

    return this.toResponse(room);
  }

  async joinRoom(roomCode: string, uid: string, participantName = 'Someone'): Promise<RoomResponse> {
    // Find room by code
    const room = await this.roomsRepository.findByRoomCode(roomCode);

    if (!room) {
      throw new NotFoundError('Room not found');
    }

    if (!room.isActive) {
      throw new BadRequestError('Room is no longer active');
    }

    // Check if user is already in this room
    // Joining a room you're already in (e.g. the creator) is idempotent
    if (room.participants.includes(uid)) {
      return this.toResponse(room);
    }

    // Add user to participants
    const updatedRoom = await this.roomsRepository.addParticipant(room.id, uid);

    if (!updatedRoom) {
      throw new NotFoundError('Failed to update room');
    }
    if (!updatedRoom.isActive) {
      throw new BadRequestError('Room is no longer active');
    }

    // Push delivery is best-effort and must never prevent a successful room join.
    void sendRoomJoinPush(room.creatorUid, room.id, room.roomCode, participantName).catch((error) => {
      console.error('Unable to send room-join push notification:', error);
    });

    return this.toResponse(updatedRoom);
  }

  async leaveRoom(roomId: string, uid: string): Promise<RoomResponse> {
    const room = await this.findByIdOrCode(roomId);

    if (!room) {
      throw new NotFoundError('Room not found');
    }

    if (!room.participants.includes(uid)) {
      throw new BadRequestError('You are not in this room');
    }

    const updatedRoom = await this.roomsRepository.removeParticipant(room.id, uid);

    if (!updatedRoom) {
      throw new NotFoundError('Failed to update room');
    }

    return this.toResponse(updatedRoom);
  }

  async deleteRoom(roomId: string, uid: string): Promise<void> {
    const room = await this.findByIdOrCode(roomId);

    if (!room) {
      throw new NotFoundError('Room not found');
    }

    // Only creator can delete
    if (room.creatorUid !== uid) {
      throw new ForbiddenError('Only the room creator can delete this room');
    }

    // Soft delete by marking as inactive
    await this.roomsRepository.update(room.id, {
      isActive: false,
      participants: [],
    });
  }

  async getUserRooms(uid: string): Promise<RoomResponse[]> {
    const rooms = await this.roomsRepository.findByParticipant(uid);
    return rooms.map((room) => this.toResponse(room));
  }

  async getUnreadChatCount(roomId: string, uid: string): Promise<number> {
    const room = await this.getRoom(roomId, uid);
    return this.roomsChatRepository.getUnreadCount(room.id, uid);
  }

  async markChatRead(roomId: string, uid: string): Promise<void> {
    const room = await this.getRoom(roomId, uid);
    await this.roomsChatRepository.markRead(room.id, uid);
  }
}
