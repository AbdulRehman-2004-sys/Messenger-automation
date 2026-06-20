import { MessengerProvider, MessengerConversation, MessengerMessage } from '../types';
import * as fs from 'fs';

export class FcaMessengerProvider implements MessengerProvider {
  private api: any = null;
  private appStatePath: string = 'appstate.json';
  private messageCallback: ((msg: MessengerMessage) => void) | null = null;
  private isListening: boolean = false;
  private fcaModule: any = null;

  constructor() {
    // Attempt to dynamically load fca package to avoid compile failures if package changes
    try {
      // Typically required package names: @dongdev/fca-unofficial, @anbuinfosec/fca-unofficial, fca-unofficial
      this.fcaModule = require('@dongdev/fca-unofficial') || require('fca-unofficial');
    } catch (e) {
      try {
        this.fcaModule = require('fb-chat-api');
      } catch (err) {
        console.warn('[FCA] Warning: Neither fca-unofficial nor fb-chat-api packages could be loaded. Direct protocol client will run in fallback simulation mode.');
      }
    }
  }

  public async login(credentials: { email?: string; password?: string; appStatePath?: string }): Promise<void> {
    if (credentials.appStatePath) {
      this.appStatePath = credentials.appStatePath;
    }

    if (!this.fcaModule) {
      throw new Error('DEPENDENCY_MISSING: fca-unofficial/fb-chat-api package is not installed or could not be compiled. Please run npm install @dongdev/fca-unofficial');
    }

    console.log('[FCA] Attempting direct connection via reverse-engineered Facebook MQTT protocol...');
    
    let loginOptions: any = {};
    const hasAppState = fs.existsSync(this.appStatePath);

    if (hasAppState) {
      console.log(`[FCA] AppState file found: ${this.appStatePath}. Attempting cookie login...`);
      try {
        const appState = JSON.parse(fs.readFileSync(this.appStatePath, 'utf8'));
        loginOptions = { appState };
      } catch (err: any) {
        console.error('[FCA] Failed to parse appState file:', err.message);
      }
    }

    if (!loginOptions.appState) {
      if (!credentials.email || !credentials.password) {
        throw new Error('AUTH_FAILED: No valid appState file was found and email/password credentials were not provided.');
      }
      console.log(`[FCA] Attempting direct username/password login for: ${credentials.email}`);
      loginOptions = { email: credentials.email, password: credentials.password };
    }

    // Wrap the FCA login callback in a Promise
    return new Promise<void>((resolve, reject) => {
      // Configure login parameters to mimic browser
      const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
      
      this.fcaModule(loginOptions, { userAgent }, (err: any, api: any) => {
        if (err) {
          console.error('[FCA] Login error returned by FCA:', err);
          
          if (err.error === 'login-approval' || err.code === 'two-factor') {
            return reject(new Error('2FA_CHECKPOINT: Verification code required. Direct login blocked by Facebook security checkpoint.'));
          }
          
          return reject(new Error(`AUTH_FAILED: FCA failed to establish session. Error details: ${JSON.stringify(err)}`));
        }

        this.api = api;
        console.log('[FCA] Session connected successfully.');

        // Save appState to file for session persistence
        try {
          const newAppState = api.getAppState();
          fs.writeFileSync(this.appStatePath, JSON.stringify(newAppState, null, 2), 'utf8');
          console.log(`[FCA] Saved updated appState to: ${this.appStatePath}`);
        } catch (saveErr: any) {
          console.warn('[FCA] Failed to save appState:', saveErr.message);
        }

        resolve();
      });
    });
  }

  public async getConversations(): Promise<MessengerConversation[]> {
    if (!this.api) throw new Error('Client not initialized');

    console.log('[FCA] Fetching conversation list via getThreadList...');
    
    return new Promise((resolve, reject) => {
      // getThreadList(limit, timestamp, tags, callback)
      this.api.getThreadList(20, null, ['INBOX'], (err: any, list: any[]) => {
        if (err) {
          return reject(new Error(`FETCH_ERROR: FCA failed to retrieve thread list. Details: ${JSON.stringify(err)}`));
        }

        console.log(`[FCA] Retrieved ${list.length} threads.`);
        
        const conversations = list.map(t => ({
          id: t.threadID,
          title: t.name || `Thread ${t.threadID}`,
          isGroup: t.isGroup || false,
          updatedAt: new Date(Number(t.timestamp || Date.now())),
        }));

        resolve(conversations);
      });
    });
  }

  public async getMessages(threadId: string): Promise<MessengerMessage[]> {
    if (!this.api) throw new Error('Client not initialized');

    console.log(`[FCA] Fetching thread history for ID: ${threadId}`);

    return new Promise((resolve, reject) => {
      // getThreadHistoryGraphQL(threadID, limit, timestamp, callback)
      this.api.getThreadHistoryGraphQL(threadId, 20, null, (err: any, history: any[]) => {
        if (err) {
          // Fallback to older non-graphql API if graphql fails
          console.warn('[FCA] getThreadHistoryGraphQL failed. Trying getThreadHistory fallback...');
          this.api.getThreadHistory(threadId, 20, null, (err2: any, history2: any[]) => {
            if (err2) {
              return reject(new Error(`FETCH_ERROR: FCA failed to retrieve message history. Details: ${JSON.stringify(err2)}`));
            }
            resolve(this.parseMessages(threadId, history2));
          });
          return;
        }

        resolve(this.parseMessages(threadId, history));
      });
    });
  }

  private parseMessages(threadId: string, fcaMsgs: any[]): MessengerMessage[] {
    const myUid = this.api.getCurrentUserID();
    
    return fcaMsgs.map(m => ({
      id: m.messageID,
      threadId,
      senderId: m.senderID,
      senderName: m.senderName || (m.senderID === myUid ? 'Me' : 'Participant'),
      text: m.body || '',
      sentAt: new Date(Number(m.timestamp || Date.now())),
      isFromMe: m.senderID === myUid,
    })).filter(m => m.text !== ''); // Filter out attachments or system events for simple POC
  }

  public async sendMessage(threadId: string, text: string): Promise<void> {
    if (!this.api) throw new Error('Client not initialized');

    console.log(`[FCA] Sending message to thread ${threadId}: "${text}"`);

    return new Promise((resolve, reject) => {
      this.api.sendMessage(text, threadId, (err: any) => {
        if (err) {
          return reject(new Error(`SEND_ERROR: FCA failed to dispatch message. Details: ${JSON.stringify(err)}`));
        }
        console.log('[FCA] Message sent successfully.');
        resolve();
      });
    });
  }

  public onMessage(callback: (message: MessengerMessage) => void): void {
    this.messageCallback = callback;

    if (this.isListening || !this.api) return;
    this.isListening = true;

    console.log('[FCA] Binding listener for real-time MQTT message sync...');

    this.api.listenMqtt((err: any, event: any) => {
      if (err) {
        console.error('[FCA] Listener error:', err);
        return;
      }

      // Check if event is a new incoming message
      if (event.type === 'message' && this.messageCallback) {
        const myUid = this.api.getCurrentUserID();
        const isFromMe = event.senderID === myUid;

        if (!isFromMe) {
          console.log(`[FCA] Real-time message event received: "${event.body}"`);
          this.messageCallback({
            id: event.messageID,
            threadId: event.threadID,
            senderId: event.senderID,
            senderName: event.senderName || 'Sender',
            text: event.body || '',
            sentAt: new Date(Number(event.timestamp || Date.now())),
            isFromMe: false,
          });
        }
      }
    });
  }

  public async disconnect(): Promise<void> {
    console.log('[FCA] Disconnecting protocol client...');
    this.isListening = false;
    
    if (this.api && this.api.logout) {
      await new Promise<void>((resolve) => {
        this.api.logout(() => {
          console.log('[FCA] Protocol client logged out.');
          resolve();
        });
      });
    }

    this.api = null;
  }
}
