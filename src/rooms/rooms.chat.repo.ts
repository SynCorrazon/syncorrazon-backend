import admin from 'firebase-admin';

export interface ChatMessage {
  id: string;
  text: string;
  userId: string;
  userName: string;
  timestamp: string | null;
}

export interface NewChatMessage {
  text: string;
  userId: string;
  userName: string;
}

export class RoomsChatRepository {
  private messagesCollection(roomId: string): FirebaseFirestore.CollectionReference {
    return admin.firestore().collection('rooms').doc(roomId).collection('messages');
  }

  private toMessage(document: FirebaseFirestore.DocumentSnapshot): ChatMessage {
    const data = document.data() || {};
    const timestamp = data.timestamp?.toDate?.();
    return {
      id: document.id,
      text: String(data.text || ''),
      userId: String(data.userId || ''),
      userName: String(data.userName || 'Participant'),
      timestamp: timestamp ? timestamp.toISOString() : null,
    };
  }

  async listRecent(roomId: string, limit = 100): Promise<ChatMessage[]> {
    const snapshot = await this.messagesCollection(roomId)
      .orderBy('timestamp', 'asc')
      .limitToLast(limit)
      .get();
    return snapshot.docs.map((document) => this.toMessage(document));
  }

  async create(roomId: string, message: NewChatMessage): Promise<ChatMessage> {
    const reference = await this.messagesCollection(roomId).add({
      ...message,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
    });
    const document = await reference.get();
    if (!document.exists) throw new Error('Chat message was not persisted');
    return this.toMessage(document);
  }
}

