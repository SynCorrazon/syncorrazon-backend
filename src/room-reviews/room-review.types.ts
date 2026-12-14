export interface CreateRoomReviewInput {
  roomId: string;
  rating: number;
  comment?: string;
}

export type ReviewReminderInterval = 7 | 30;

export interface RoomReviewRecord extends CreateRoomReviewInput {
  id: string;
  userId: string;
  createdAt: string;
  nextPromptAt: string;
}

export interface RoomReviewReminderStatus {
  shouldPrompt: boolean;
}
