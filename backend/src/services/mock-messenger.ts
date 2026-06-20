import { EventEmitter } from 'events';

export interface MockThread {
  id: string;
  title: string;
  isGroup: boolean;
  participants: string[];
}

export interface MockMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAt: Date;
}

class MockMessengerService extends EventEmitter {
  // Keyed by connectionId -> Array of Threads / Messages
  private connections: Map<string, {
    fbAccountId: string;
    fbAccountName: string;
    threads: MockThread[];
    messages: MockMessage[];
  }> = new Map();

  constructor() {
    super();
  }

  // Connects a user's Facebook account
  public connect(connectionId: string, email: string): { fbAccountId: string; fbAccountName: string } {
    const fbAccountId = `fb_${Math.floor(100000 + Math.random() * 900000)}`;
    const fbAccountName = email.split('@')[0];

    // Seed mock data
    const threads: MockThread[] = [
      { id: 'thread_1', title: 'Alice Smith', isGroup: false, participants: ['Alice Smith', fbAccountName] },
      { id: 'thread_2', title: 'Bob Jones', isGroup: false, participants: ['Bob Jones', fbAccountName] },
      { id: 'thread_3', title: 'Developer Group', isGroup: true, participants: ['Alice Smith', 'Bob Jones', 'Charlie Brown', fbAccountName] },
    ];

    const messages: MockMessage[] = [
      { id: 'msg_101', threadId: 'thread_1', senderId: 'alice_uid', senderName: 'Alice Smith', text: 'Hey there! How is the bridge POC going?', sentAt: new Date(Date.now() - 3600000 * 2) },
      { id: 'msg_102', threadId: 'thread_1', senderId: fbAccountId, senderName: fbAccountName, text: 'Getting there! Setting up PostgreSQL right now.', sentAt: new Date(Date.now() - 3600000) },
      { id: 'msg_201', threadId: 'thread_2', senderId: 'bob_uid', senderName: 'Bob Jones', text: 'Are we still meeting at 3 PM today?', sentAt: new Date(Date.now() - 3600000 * 5) },
      { id: 'msg_301', threadId: 'thread_3', senderId: 'charlie_uid', senderName: 'Charlie Brown', text: 'Code review is ready.', sentAt: new Date(Date.now() - 3600000 * 10) },
    ];

    this.connections.set(connectionId, {
      fbAccountId,
      fbAccountName,
      threads,
      messages,
    });

    return { fbAccountId, fbAccountName };
  }

  public disconnect(connectionId: string): void {
    this.connections.delete(connectionId);
  }

  public getThreads(connectionId: string): MockThread[] {
    const conn = this.connections.get(connectionId);
    if (!conn) throw new Error('Account not connected');
    return conn.threads;
  }

  public getMessages(connectionId: string, threadId: string): MockMessage[] {
    const conn = this.connections.get(connectionId);
    if (!conn) throw new Error('Account not connected');
    return conn.messages.filter(m => m.threadId === threadId);
  }

  // Sends message from our UI to "Facebook"
  public sendMessage(connectionId: string, threadId: string, text: string): MockMessage {
    const conn = this.connections.get(connectionId);
    if (!conn) throw new Error('Account not connected');

    const outboundMsg: MockMessage = {
      id: `msg_${Math.floor(1000000 + Math.random() * 9000000)}`,
      threadId,
      senderId: conn.fbAccountId,
      senderName: conn.fbAccountName,
      text,
      sentAt: new Date(),
    };

    conn.messages.push(outboundMsg);

    // Simulate auto-reply after 2 seconds to make the UI look alive
    setTimeout(() => {
      this.triggerIncomingMessage(connectionId, threadId, {
        senderId: 'alice_uid',
        senderName: 'Alice Smith',
        text: `Echo back: "${text}"`,
      });
    }, 2000);

    return outboundMsg;
  }

  // Triggers mock message coming in from "Facebook" (for simulation dashboard)
  public triggerIncomingMessage(
    connectionId: string,
    threadId: string,
    payload: { senderId: string; senderName: string; text: string }
  ): MockMessage {
    const conn = this.connections.get(connectionId);
    if (!conn) throw new Error('Account not connected');

    const incomingMsg: MockMessage = {
      id: `msg_${Math.floor(1000000 + Math.random() * 9000000)}`,
      threadId,
      senderId: payload.senderId,
      senderName: payload.senderName,
      text: payload.text,
      sentAt: new Date(),
    };

    conn.messages.push(incomingMsg);

    // Emit event that the bridge service listens to
    this.emit('message', {
      connectionId,
      message: incomingMsg,
    });

    return incomingMsg;
  }
}

export const mockMessenger = new MockMessengerService();
