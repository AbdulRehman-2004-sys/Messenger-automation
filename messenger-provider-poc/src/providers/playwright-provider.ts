import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { MessengerProvider, MessengerConversation, MessengerMessage } from '../types';
import * as fs from 'fs';
import * as path from 'path';

export class PlaywrightMessengerProvider implements MessengerProvider {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private sessionPath: string = 'session.json';
  private messageCallback: ((msg: MessengerMessage) => void) | null = null;
  private isListening: boolean = false;

  public async login(credentials: { email?: string; password?: string; sessionPath?: string; headless?: boolean }): Promise<void> {
    if (credentials.sessionPath) {
      this.sessionPath = credentials.sessionPath;
    }

    const headless = credentials.headless !== false; // default to true
    
    console.log(`[Playwright] Launching Chromium browser (headless: ${headless})...`);
    this.browser = await chromium.launch({
      headless,
      args: ['--disable-blink-features=AutomationControlled'], // Bypass simple bot checks
    });

    // Determine if we have a saved session
    const hasSession = fs.existsSync(this.sessionPath);
    console.log(`[Playwright] Session file found: ${hasSession}`);

    if (hasSession) {
      console.log(`[Playwright] Restoring browser context from session file: ${this.sessionPath}`);
      this.context = await this.browser.newContext({
        storageState: this.sessionPath,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
    } else {
      console.log(`[Playwright] Creating fresh browser context...`);
      this.context = await this.browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
    }

    this.page = await this.context.newPage();
    console.log(`[Playwright] Navigating to Facebook Messages page...`);
    await this.page.goto('https://www.facebook.com/messages/', { waitUntil: 'load' });

    // Check if we are on login screen
    const isLoginPage = this.page.url().includes('login') || await this.page.locator('input[name="email"]').isVisible().catch(() => false);
    
    if (isLoginPage) {
      console.log(`[Playwright] Authentication required. Current URL: ${this.page.url()}`);
      if (!credentials.email || !credentials.password) {
        throw new Error('AUTH_FAILED: Session invalid/expired and no email/password credentials were provided.');
      }

      console.log(`[Playwright] Attempting credentials login for user: ${credentials.email}`);
      try {
        await this.page.fill('input[name="email"]', credentials.email);
        await this.page.fill('input[name="pass"]', credentials.password);
        
        // Look for submit buttons
        const loginBtn = this.page.locator('button[type="submit"], #loginbutton');
        await loginBtn.click({ timeout: 8000 }).catch(() => {
          console.log('[Playwright] Submit button click timed out, checking navigation status.');
        });
      } catch (err) {
        console.log('[Playwright] Form fill failed, checking if already navigated.');
      }

      console.log(`[Playwright] Awaiting navigation or manual login approval...`);
      // Wait up to 30 seconds for the user to complete login (e.g. 2FA or captcha)
      await this.page.waitForURL('**/messages/**', { timeout: 30000 }).catch(() => {
        console.log('[Playwright] Did not detect messages URL within 30s.');
      });

      // Check for security checkpoints / 2FA
      const currentUrl = this.page.url();
      if (currentUrl.includes('checkpoint') || currentUrl.includes('two_factor')) {
        console.error(`[Playwright] Security Checkpoint Triggered! URL: ${currentUrl}`);
        throw new Error('2FA_CHECKPOINT: Login blocked by Facebook security checkpoint (2FA, Device Approval, or Captcha required).');
      }

      // Re-verify login success
      const loggedIn = this.page.url().includes('/messages/');
      if (!loggedIn) {
        throw new Error('AUTH_FAILED: Login did not complete successfully.');
      }

      // Save state on success
      console.log(`[Playwright] Login successful! Saving storage state to: ${this.sessionPath}`);
      await this.context.storageState({ path: this.sessionPath });
    } else {
      console.log(`[Playwright] Session restored successfully. Bypassed login screen. Current URL: ${this.page.url()}`);
      // Save state to refresh cookie expiry
      await this.context.storageState({ path: this.sessionPath });
    }
  }

  public async getConversations(): Promise<MessengerConversation[]> {
    if (!this.page) throw new Error('Client not initialized');

    console.log('[Playwright] Fetching conversation threads from sidebar...');
    
    // Facebook Messenger threads typically sit under elements with role="gridcell" or standard message selectors.
    // Since Facebook CSS is dynamic (e.g. x1n2onr6 x1vjfegm), we look for accessible selectors first.
    // We search for elements with role="gridcell" or links matching "/messages/t/"
    const threadSelector = 'a[href*="/messages/t/"]';
    
    try {
      await this.page.waitForSelector(threadSelector, { timeout: 10000 });
    } catch {
      console.warn('[Playwright] Timeout waiting for thread links. DOM structure might be blocked or loaded differently.');
      return [];
    }

    const threadElements = await this.page.locator(threadSelector).all();
    console.log(`[Playwright] Found ${threadElements.length} conversation links in DOM.`);

    const conversations: MessengerConversation[] = [];

    for (const elem of threadElements) {
      const href = await elem.getAttribute('href') || '';
      const parts = href.split('/messages/t/');
      const threadId = parts[parts.length - 1].replace(/\//g, '');
      
      if (!threadId) continue;

      // Extract thread title (usually text in the link parent container)
      const title = await elem.innerText().catch(() => 'Unknown Participant');
      
      // Parse out multiple details from inner text
      const cleanTitle = title.split('\n')[0] || 'Unknown Conversation';

      conversations.push({
        id: threadId,
        title: cleanTitle,
        isGroup: false, // In a POC, assume simple chats unless checked
        updatedAt: new Date(),
      });
    }

    return conversations;
  }

  public async getMessages(threadId: string): Promise<MessengerMessage[]> {
    if (!this.page) throw new Error('Client not initialized');

    console.log(`[Playwright] Navigating to thread: ${threadId}`);
    await this.page.goto(`https://www.facebook.com/messages/t/${threadId}`, { waitUntil: 'load' });
    
    // Wait for the message container
    // Messenger chat bubbles usually have role="presentation" or live under a specific grid/list.
    // Chat bubbles typically have attributes or structures containing text.
    const bubbleSelector = '[role="presentation"] [dir="auto"], [data-testid="message-bubble"]';
    
    try {
      await this.page.waitForSelector(bubbleSelector, { timeout: 8000 });
    } catch {
      console.warn('[Playwright] Timeout waiting for chat bubbles. Timeline might be empty or selectors changed.');
      return [];
    }

    const bubbles = await this.page.locator('[role="presentation"]').all();
    console.log(`[Playwright] Scraped ${bubbles.length} presentation nodes in chat timeline.`);

    const messages: MessengerMessage[] = [];

    for (let i = 0; i < bubbles.length; i++) {
      const text = await bubbles[i].innerText().catch(() => '');
      if (!text || text.trim() === '') continue;

      // Determine sender (isFromMe)
      // Playwright can check parent attributes or computed style (e.g. flex direction or background color)
      // Usually, outgoing bubbles align to the right, or have specific indigo/blue classes.
      // We check alignment or sibling features:
      const isFromMe = await bubbles[i].evaluate((node) => {
        // Trace parent alignment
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

    console.log(`[Playwright] Checking active conversation frame for thread: ${threadId}`);
    if (!this.page.url().includes(threadId)) {
      await this.page.goto(`https://www.facebook.com/messages/t/${threadId}`, { waitUntil: 'load' });
    }

    // Locate Messenger text input box (typically a contenteditable element with role="textbox")
    const textboxSelector = '[role="textbox"][contenteditable="true"]';
    
    try {
      await this.page.waitForSelector(textboxSelector, { timeout: 8000 });
    } catch {
      throw new Error('SELECTOR_ERROR: Text input textbox [role="textbox"] not found in Messenger chat pane.');
    }

    console.log(`[Playwright] Focusing input textbox and sending text...`);
    await this.page.focus(textboxSelector);
    await this.page.fill(textboxSelector, text);
    
    // Press enter to send
    await this.page.keyboard.press('Enter');
    console.log(`[Playwright] Press entered. Message text dispatched.`);
    
    // Add brief delay to ensure network payload registers
    await this.page.waitForTimeout(2000);
  }

  public onMessage(callback: (message: MessengerMessage) => void): void {
    this.messageCallback = callback;
    
    if (this.isListening) return;
    this.isListening = true;

    // Start background check loop to poll messages in real-time
    this.startPollingRealTimeUpdates();
  }

  private async startPollingRealTimeUpdates() {
    console.log('[Playwright] Starting mutation polling for real-time messages...');
    let lastSeenText = '';

    while (this.isListening && this.page) {
      try {
        const bubbleSelector = '[role="presentation"] [dir="auto"]';
        const lastBubble = this.page.locator(bubbleSelector).last();
        
        if (await lastBubble.isVisible().catch(() => false)) {
          const text = await lastBubble.innerText().catch(() => '');
          
          if (text && text !== lastSeenText) {
            lastSeenText = text;
            
            // Check if it is incoming or outgoing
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

            // Trigger callback if we have one and it's incoming
            if (this.messageCallback && !isFromMe) {
              console.log(`[Playwright] New incoming message detected via polling: ${text}`);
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
      } catch (err) {
        // Suppress errors during navigation
      }
      
      // Wait 1.5 seconds between checks
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }

  public async disconnect(): Promise<void> {
    console.log('[Playwright] Disconnecting Playwright provider...');
    this.isListening = false;
    
    if (this.browser) {
      await this.browser.close().catch(() => {});
    }
    
    this.browser = null;
    this.context = null;
    this.page = null;
  }
}
