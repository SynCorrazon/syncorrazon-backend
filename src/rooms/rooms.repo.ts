import admin from 'firebase-admin';
import { FirestoreRepository } from '../core/repository/firestore.repo.js';
import type { Room, CreateRoomDTO, CreateRoomData } from './rooms.types.js';

export class RoomsRepository extends FirestoreRepository<Room, CreateRoomData, Partial<Room>> {
  protected readonly collectionName = 'rooms';

  protected toEntity(doc: any): Room {
    const data = doc.data();
    return {
      id: doc.id,
      roomCode: data.roomCode,
      creatorUid: data.creatorUid,
      participants: data.participants || [],
      videoUrl: data.videoUrl || null,
      isActive: data.isActive ?? true,
      createdAt: data.createdAt?.toDate?.() || new Date(),
      updatedAt: data.updatedAt?.toDate?.() || new Date(),
    };
  }

  protected toCreateData(data: CreateRoomDTO & { roomCode: string; creatorUid: string }): any {
    return {
      ...data,
      participants: [data.creatorUid],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  protected toUpdateData(data: Partial<Room>): any {
    return {
      ...data,
      updatedAt: new Date(),
    };
  }

  async findByRoomCode(roomCode: string): Promise<Room | null> {
    const results = await this.query((collection) =>
      collection.where('roomCode', '==', roomCode).limit(1)
    );
    return results.length > 0 ? results[0] : null;
  }

  async findByParticipant(uid: string): Promise<Room[]> {
    return this.query((collection) =>
      collection.where('participants', 'array-contains', uid).where('isActive', '==', true)
    );
  }

  async addParticipant(roomId: string, uid: string): Promise<Room | null> {
    const roomRef = this.collection.doc(roomId);
    return admin.firestore().runTransaction(async (transaction) => {
      const snapshot = await transaction.get(roomRef);
      if (!snapshot.exists) return null;

      const room = this.toEntity(snapshot);
      if (!room.isActive || room.participants.includes(uid)) return room;

      const participants = [...room.participants, uid];
      const updatedAt = new Date();
      transaction.update(roomRef, { participants, updatedAt });
      return { ...room, participants, updatedAt };
    });
  }

  async removeParticipant(roomId: string, uid: string): Promise<Room | null> {
    const roomRef = this.collection.doc(roomId);
    return admin.firestore().runTransaction(async (transaction) => {
      const snapshot = await transaction.get(roomRef);
      if (!snapshot.exists) return null;

      const room = this.toEntity(snapshot);
      if (!room.participants.includes(uid)) return room;

      const participants = room.participants.filter((participant) => participant !== uid);
      const updatedAt = new Date();
      // Leaving only changes membership. Room closure is an explicit creator action.
      const isActive = room.isActive;
      transaction.update(roomRef, { participants, isActive, updatedAt });
      return { ...room, participants, isActive, updatedAt };
    });
  }

  async createIfNoActiveRoomOwned(
    data: CreateRoomDTO & { roomCode: string; creatorUid: string }
  ): Promise<{ room: Room; created: boolean }> {
    const db = admin.firestore();
    const activeRoomsQuery = this.collection
      .where('creatorUid', '==', data.creatorUid)
      .where('isActive', '==', true)
      .limit(1);
    // Every creation by the same creator reads and writes one lock document.
    // This prevents two concurrent empty-result queries from creating two rooms.
    const ownerLockRef = db.collection('activeRoomOwners').doc(data.creatorUid);
    const newRoomRef = this.collection.doc();
    const createdAt = new Date();
    const room: Room = {
      ...data,
      id: newRoomRef.id,
      participants: [data.creatorUid],
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    };

    return db.runTransaction(async (transaction) => {
      await transaction.get(ownerLockRef);
      const activeRooms = await transaction.get(activeRoomsQuery);
      if (!activeRooms.empty) {
        return { room: this.toEntity(activeRooms.docs[0]), created: false };
      }

      transaction.create(newRoomRef, this.toCreateData(data));
      transaction.set(ownerLockRef, { roomId: newRoomRef.id, updatedAt: createdAt });
      return { room, created: true };
    });
  }

  async generateUniqueRoomCode(): Promise<string> {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let attempts = 0;
    const maxAttempts = 10;

    while (attempts < maxAttempts) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += characters.charAt(Math.floor(Math.random() * characters.length));
      }

      const existing = await this.findByRoomCode(code);
      if (!existing) {
        return code;
      }
      attempts++;
    }

    throw new Error('Failed to generate unique room code');
  }
}

