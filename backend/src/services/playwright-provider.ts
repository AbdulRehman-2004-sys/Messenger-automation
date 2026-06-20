import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { MessengerProvider, MessengerConversation, MessengerMessage } from './types';
import * as fs from 'fs';
import * as path from 'path';

export class PlaywrightMessengerProvider implements MessengerProvider {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private sessionPath: string = '';
  private messageCallback: ((msg: MessengerMessage) => void) | null = null;
  private isListening: boolean = false;

  public async login(credentials: { email?: string; password?: string; connectionId: string; sessionData?: string; headless?: boolean }): Promise<string> {
    this.sessionPath = path.resolve(__dirname, `../../session_${credentials.connectionId}.json`);
    const headless = credentials.headless !== false; // default to true

    // Write sessionData to temp file if exists
    if (credentials.sessionData && credentials.sessionData.trim() !== '') {
      fs.writeFileSync(this.sessionPath, credentials.sessionData, 'utf8');
    }

    console.log(`[Playwright-${credentials.connectionId}] Launching Chromium (headless: ${headless})...`);
    this.browser = await chromium.launch({
      headless,
      args: ['--disable-blink-features=AutomationControlled'],
    });

    const hasSession = fs.existsSync(this.sessionPath);

    if (hasSession) {
      console.log(`[Playwright-${credentials.connectionId}] Restoring session storage state from db cache.`);
      this.context = await this.browser.newContext({
        storageState: this.sessionPath,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
    } else {
      console.log(`[Playwright-${credentials.connectionId}] Creating fresh browser context.`);
      this.context = await this.browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
    }

    this.page = await this.context.newPage();
    console.log(`[Playwright-${credentials.connectionId}] Navigating to Facebook messages...`);
    await this.page.goto('https://www.facebook.com/messages/', { waitUntil: 'load' });

    const isLoginPage = this.page.url().includes('login') || await this.page.locator('input[name="email"]').isVisible().catch(() => false);

    if (isLoginPage) {
      console.log(`[Playwright-${credentials.connectionId}] Authentication required. URL: ${this.page.url()}`);
      if (!credentials.email || !credentials.password) {
        throw new Error('AUTH_FAILED: Session expired and no email/password credentials were provided.');
      }

      console.log(`[Playwright-${credentials.connectionId}] Attempting credentials login...`);
      try {
        await this.page.fill('input[name="email"]', credentials.email);
        await this.page.fill('input[name="pass"]', credentials.password);
        
        const loginBtn = this.page.locator('button[type="submit"], #loginbutton');
        await loginBtn.click({ timeout: 8000 }).catch(() => {
          console.log(`[Playwright-${credentials.connectionId}] Submit click timeout, checking navigation status.`);
        });
      } catch (err) {
        console.log(`[Playwright-${credentials.connectionId}] Form fill failed, checking URL.`);
      }

      console.log(`[Playwright-${credentials.connectionId}] Awaiting navigation or manual login approval...`);
      await this.page.waitForURL('**/messages/**', { timeout: 30000 }).catch(() => {
        console.log(`[Playwright-${credentials.connectionId}] Did not detect messages URL within 30s.`);
      });

      // Check checkpoints
      const currentUrl = this.page.url();
      if (currentUrl.includes('checkpoint') || currentUrl.includes('two_factor')) {
        throw new Error('2FA_CHECKPOINT: Login blocked by Facebook security verification.');
      }

      const loggedIn = this.page.url().includes('/messages/');
      if (!loggedIn) {
        throw new Error('AUTH_FAILED: Login did not complete successfully.');
      }

      console.log(`[Playwright-${credentials.connectionId}] Login successful! Caching cookies.`);
      await this.context.storageState({ path: this.sessionPath });
    } else {
      console.log(`[Playwright-${credentials.connectionId}] Session restored successfully. Bypassing login.`);
      await this.context.storageState({ path: this.sessionPath });
    }

    // Read saved state to return to caller
    const sessionStateString = fs.readFileSync(this.sessionPath, 'utf8');

    // Clean up temporary session file
    try {
      fs.unlinkSync(this.sessionPath);
    } catch {}

    return sessionStateString;
  }

  public async getConversations(): Promise<MessengerConversation[]> {
    if (!this.page) throw new Error('Client not initialized');

    console.log('[Playwright] Fetching threads from sidebar...');
    const threadSelector = 'a[href*="/messages/t/"]';
    
    try {
      await this.page.waitForSelector(threadSelector, { timeout: 10000 });
    } catch {
      console.warn('[Playwright] Timeout waiting for thread links.');
      return [];
    }

    const threadElements = await this.page.locator(threadSelector).all();
    const conversations: MessengerConversation[] = [];

    for (const elem of threadElements) {
      const href = await elem.getAttribute('href') || '';
      const parts = href.split('/messages/t/');
      const threadId = parts[parts.length - 1].replace(/\//g, '');
      
      if (!threadId) continue;
      const title = await elem.innerText().catch(() => 'Unknown Participant');
      const cleanTitle = title.split('\n')[0] || 'Unknown Conversation';

      conversations.push({
        id: threadId,
        title: cleanTitle,
        isGroup: false,
        updatedAt: new Date(),
      });
    }

    return conversations;
  }

  public async getMessages(threadId: string): Promise<MessengerMessage[]> {
    if (!this.page) throw new Error('Client not initialized');

    console.log(`[Playwright] Navigating to thread: ${threadId}`);
    
    // Only navigate if we are not already on it
    if (!this.page.url().includes(`/t/${threadId}`)) {
      await this.page.goto(`https://www.facebook.com/messages/t/${threadId}`, { waitUntil: 'load' });
    }

    const bubbleSelector = '[role="presentation"] [dir="auto"], [data-testid="message-bubble"]';
    
    try {
      await this.page.waitForSelector(bubbleSelector, { timeout: 8000 });
    } catch {
      console.warn('[Playwright] Timeout waiting for message bubbles.');
      return [];
    }

    const bubbles = await this.page.locator('[role="presentation"]').all();
    const messages: MessengerMessage[] = [];

    for (let i = 0; i < bubbles.length; i++) {
      const text = await bubbles[i].innerText().catch(() => '');
      if (!text || text.trim() === '') continue;

      const isFromMe = await bubbles[i].evaluate((node) => {
        let current: HTMLElement | null = node as HTMLElement;
        for (let depth = 0; depth < 5; depth++) {
          if (!current) break;
          const styles = window.getComputedStyle(current);
          if (styles.justifyContent === 'flex-end' || styles.alignItems === 'flex-end') {
            return true;
          }
          current = current.parentElement;
        }
        return false;
      }).catch(() => false);

      messages.push({
        id: `msg_scraped_${i}`,
        threadId,
        senderId: isFromMe ? 'me' : 'them',
        senderName: isFromMe ? 'Me' : 'Them',
        text,
        sentAt: new Date(),
        isFromMe,
      });
    }

    return messages;
  }

  public async sendMessage(threadId: string, text: string): Promise<void> {
    if (!this.page) throw new Error('Client not initialized');

    if (!this.page.url().includes(`/t/${threadId}`)) {
      await this.page.goto(`https://www.facebook.com/messages/t/${threadId}`, { waitUntil: 'load' });
    }

    const textboxSelector = '[role="textbox"][contenteditable="true"]';
    
    try {
      await this.page.waitForSelector(textboxSelector, { timeout: 8000 });
    } catch {
      throw new Error('SELECTOR_ERROR: Message text input box not found.');
    }

    await this.page.focus(textboxSelector);
    await this.page.fill(textboxSelector, text);
    await this.page.keyboard.press('Enter');
    
    await this.page.waitForTimeout(2000);
  }

  public onMessage(callback: (message: MessengerMessage) => void): void {
    this.messageCallback = callback;
    
    if (this.isListening) return;
    this.isListening = true;

    this.startPollingRealTimeUpdates();
  }

  private async startPollingRealTimeUpdates() {
    let lastSeenText = '';

    while (this.isListening && this.page) {
      try {
        const bubbleSelector = '[role="presentation"] [dir="auto"]';
        const lastBubble = this.page.locator(bubbleSelector).last();
        
        if (await lastBubble.isVisible().catch(() => false)) {
          const text = await lastBubble.innerText().catch(() => '');
          
          if (text && text !== lastSeenText) {
            lastSeenText = text;
            
            const isFromMe = await lastBubble.evaluate((node) => {
              let current: HTMLElement | null = node as HTMLElement;
              for (let depth = 0; depth < 5; depth++) {
                if (!current) break;
                const styles = window.getComputedStyle(current);
                if (styles.justifyContent === 'flex-end' || styles.alignItems === 'flex-end') {
                  return true;
                }
                current = current.parentElement;
              }
              return false;
            }).catch(() => false);

            if (this.messageCallback && !isFromMe) {
              console.log(`[Playwright] Real-time incoming message: ${text}`);
              this.messageCallback({
                id: `msg_poll_${Date.now()}`,
                threadId: this.page.url().split('/t/')[1]?.replace(/\//g, '') || '',
                senderId: 'them',
                senderName: 'Them',
                text,
                sentAt: new Date(),
                isFromMe: false,
              });
            }
          }
        }
      } catch (err) {}
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }

  public async disconnect(): Promise<void> {
    console.log('[Playwright] Disconnecting browser session...');
    this.isListening = false;
    
    if (this.browser) {
      await this.browser.close().catch(() => {});
    }
    
    this.browser = null;
    this.context = null;
    this.page = null;
  }
}
