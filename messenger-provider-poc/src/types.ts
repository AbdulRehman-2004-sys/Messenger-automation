export interface MessengerConversation {
  id: string;
  title: string;
  isGroup: boolean;
  updatedAt: Date;
}

export interface MessengerMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAt: Date;
  isFromMe: boolean;
}

export interface MessengerProvider {
  login(credentials: any): Promise<void>;
  getConversations(): Promise<MessengerConversation[]>;
  getMessages(threadId: string): Promise<MessengerMessage[]>;
  sendMessage(threadId: string, text: string): Promise<void>;
  onMessage(callback: (message: MessengerMessage) => void): void;
  disconnect(): Promise<void>;
}
