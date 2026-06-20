import { prisma } from '../db';
import { PlaywrightMessengerProvider } from './playwright-provider';
import { MessengerConversation, MessengerMessage } from './types';
import { Server } from 'socket.io';

class BridgeService {
  private ioServer: Server | null = null;
  private syncInterval: NodeJS.Timeout | null = null;
  private activeProviders = new Map<string, PlaywrightMessengerProvider>();

  constructor() {}

  public setIoServer(io: Server) {
    this.ioServer = io;
  }

  public getActiveProvider(connectionId: string): PlaywrightMessengerProvider | undefined {
    return this.activeProviders.get(connectionId);
  }

  public registerProvider(connectionId: string, provider: PlaywrightMessengerProvider) {
    this.activeProviders.set(connectionId, provider);
    
    // Bind event listener for real-time messages
    provider.onMessage(async (msg) => {
      console.log(`[Bridge] Received real-time incoming message: ${msg.text}`);
      await this.syncIncomingMessage(connectionId, msg);
    });
  }

  public async removeProvider(connectionId: string) {
    const provider = this.activeProviders.get(connectionId);
    if (provider) {
      await provider.disconnect();
      this.activeProviders.delete(connectionId);
      console.log(`[Bridge] Terminated browser session for connection ${connectionId}`);
    }
  }

  // Starts the background bridge sync loop
  public async startSync() {
    console.log('Starting background bridge service with Playwright provider...');
    
    // Initial sync (may fail if DB is offline)
    try {
      await this.syncAllConnections();
    } catch (err: any) {
      console.warn('Initial database sync warning:', err.message);
    }

    // Setup periodic polling sync
    this.syncInterval = setInterval(async () => {
      try {
        await this.syncAllConnections();
      } catch (err: any) {
        console.error('Error in periodic sync:', err.message);
      }
    }, 15000); // Poll threads every 15 seconds to avoid rate limiting
  }

  public stopSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
    }
    // Disconnect all browsers on stop
    for (const [connId, provider] of this.activeProviders.entries()) {
      provider.disconnect();
    }
    this.activeProviders.clear();
  }

  // Force sync all active connections
  private async syncAllConnections() {
    const activeConnections = await prisma.messengerConnection.findMany({
      where: { status: 'CONNECTED' },
    });

    for (const conn of activeConnections) {
      try {
        let provider = this.activeProviders.get(conn.id);
        
        if (!provider) {
          console.log(`[Bridge] Resuming browser context for connection ID: ${conn.id}...`);
          provider = new PlaywrightMessengerProvider();
          
          // Re-establish using cookies saved in database sessionData column
          await provider.login({
            connectionId: conn.id,
            sessionData: conn.sessionData,
            headless: false // Headed mode so Captchas can be solved manually
          });
          
          this.registerProvider(conn.id, provider);
        }

        await this.syncThreadsForConnection(conn.id, provider);
      } catch (err) {
        console.error(`Failed to sync connection ${conn.id}:`, err);
      }
    }
  }

  private async syncThreadsForConnection(connectionId: string, provider: PlaywrightMessengerProvider) {
    try {
      const threads = await provider.getConversations();

      for (const thread of threads) {
        // 1. Sync Conversation
        let conversation = await prisma.conversation.findUnique({
          where: {
            messengerConnectionId_fbThreadId: {
              messengerConnectionId: connectionId,
              fbThreadId: thread.id,
            },
          },
        });

        if (!conversation) {
          conversation = await prisma.conversation.create({
            data: {
              messengerConnectionId: connectionId,
              fbThreadId: thread.id,
              title: thread.title,
              isGroup: thread.isGroup,
            },
          });
          console.log(`Synced new conversation: ${thread.title}`);
          
          // Notify client
          if (this.ioServer) {
            this.ioServer.to(`connection:${connectionId}`).emit('conversation:new', conversation);
          }
        }

        // 2. Sync Messages in this thread (but only scrape if active chat URL matches, to avoid UI jumps)
        // Usually, getMessages navigates the browser, which causes a jump if multiple threads sync.
        // For a simple scraper, we only fetch messages for active threads to minimize jumping.
        const messages = await provider.getMessages(thread.id).catch(() => []);
        for (const msg of messages) {
          await this.saveMessageToDb(conversation.id, connectionId, msg);
        }
      }
    } catch (err) {
      console.error(`Error syncing threads for connection ${connectionId}:`, err);
    }
  }

  private async syncIncomingMessage(connectionId: string, msg: MessengerMessage) {
    // Find matching conversation in DB
    let conversation = await prisma.conversation.findUnique({
      where: {
        messengerConnectionId_fbThreadId: {
          messengerConnectionId: connectionId,
          fbThreadId: msg.threadId,
        },
      },
    });

    if (!conversation) {
      // Create conversation
      conversation = await prisma.conversation.create({
        data: {
          messengerConnectionId: connectionId,
          fbThreadId: msg.threadId,
          title: msg.senderName || 'New Conversation',
          isGroup: false,
        },
      });
      
      // Notify client
      if (this.ioServer) {
        this.ioServer.to(`connection:${connectionId}`).emit('conversation:new', conversation);
      }
    }

    await this.saveMessageToDb(conversation.id, connectionId, msg);
  }

  private async saveMessageToDb(conversationId: string, connectionId: string, msg: MessengerMessage) {
    const existingMsg = await prisma.message.findUnique({
      where: { fbMessageId: msg.id },
    });

    if (!existingMsg) {
      const conn = await prisma.messengerConnection.findUnique({
        where: { id: connectionId },
      });
      const isFromMe = msg.senderId === 'me' || msg.senderId === conn?.fbAccountId;

      const newMsg = await prisma.message.create({
        data: {
          conversationId,
          fbMessageId: msg.id,
          senderId: msg.senderId,
          senderName: msg.senderName,
          text: msg.text,
          isFromMe,
          sentAt: msg.sentAt,
        },
      });

      console.log(`Saved message to DB: ${newMsg.text}`);

      // Broadcast to client
      if (this.ioServer) {
        this.ioServer.to(`conversation:${conversationId}`).emit('message:new', newMsg);
        this.ioServer.to(`connection:${connectionId}`).emit('conversation:updated', {
          conversationId,
          lastMessage: newMsg,
        });
      }
    }
  }
}

export const bridgeService = new BridgeService();
