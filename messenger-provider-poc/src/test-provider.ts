import { PlaywrightMessengerProvider } from './providers/playwright-provider';
import { FcaMessengerProvider } from './providers/fca-provider';
import { MessengerProvider } from './types';
import * as dotenv from 'dotenv';

dotenv.config();

const FB_EMAIL = process.env.FB_EMAIL;
const FB_PASSWORD = process.env.FB_PASSWORD;
const PROVIDER_TYPE = process.env.PROVIDER_TYPE || 'playwright'; // 'playwright' or 'fca'
const TEST_THREAD_ID = process.env.TEST_THREAD_ID || '100001234567890'; // optional test thread ID

async function run() {
  console.log(`=== Messenger Provider POC Test Suite ===`);
  console.log(`Provider Selected: ${PROVIDER_TYPE.toUpperCase()}`);
  console.log(`Credentials configured: ${FB_EMAIL ? 'YES (' + FB_EMAIL + ')' : 'NO'}`);
  console.log(`-----------------------------------------\n`);

  let provider: MessengerProvider;

  if (PROVIDER_TYPE.toLowerCase() === 'fca') {
    provider = new FcaMessengerProvider();
  } else {
    provider = new PlaywrightMessengerProvider();
  }

  // Helper function to print status
  const printStep = (step: string, success: boolean, reason?: string) => {
    if (success) {
      console.log(`✓ ${step}`);
    } else {
      console.log(`✗ ${step}`);
      if (reason) {
        console.log(`  └─ Failure Reason: ${reason}`);
      }
    }
  };

  let loginSuccess = false;
  let conversationsSuccess = false;
  let messagesSuccess = false;
  let sendSuccess = false;
  let receiveSuccess = false;
  let sessionRestoreSuccess = false;

  let activeThreadId = TEST_THREAD_ID;

  // 1. Test Login
  try {
    if (!FB_EMAIL || !FB_PASSWORD) {
      throw new Error('CONFIG_ERROR: FB_EMAIL or FB_PASSWORD environment variables are missing. Cannot test login.');
    }
    
    // Attempt login (headed mode so you can see browser and solve captchas/2FA)
    await provider.login({
      email: FB_EMAIL,
      password: FB_PASSWORD,
      headless: false
    });

    
    loginSuccess = true;
    printStep('Login successful', true);
  } catch (err: any) {
    printStep('Login successful', false, err.message);
    console.log('\n--- POC HALTED due to Login failure ---');
    console.log('Ensure credentials are correct in .env and no 2FA checkpoints block the browser.');
    process.exit(0);
  }

  // 2. Test Conversations Fetch
  try {
    const conversations = await provider.getConversations();
    conversationsSuccess = true;
    printStep('Conversations fetched', true);
    console.log(`  └─ Retrieved ${conversations.length} active threads.`);
    
    if (conversations.length > 0) {
      // Use the first active thread as our target for further tests if default isn't specified
      if (activeThreadId === '100001234567890') {
        activeThreadId = conversations[0].id;
        console.log(`  └─ Auto-selected target test thread ID: ${activeThreadId} (${conversations[0].title})`);
      }
    }
  } catch (err: any) {
    printStep('Conversations fetched', false, err.message);
  }

  // 3. Test Messages Fetch
  try {
    if (!conversationsSuccess) {
      throw new Error('PRECONDITION_FAILED: Conversation list could not be retrieved, skipping message history fetch.');
    }
    const messages = await provider.getMessages(activeThreadId);
    messagesSuccess = true;
    printStep('Messages fetched', true);
    console.log(`  └─ Retrieved ${messages.length} messages in thread: ${activeThreadId}`);
  } catch (err: any) {
    printStep('Messages fetched', false, err.message);
  }

  // 4. Test Message Send
  try {
    if (!conversationsSuccess) {
      throw new Error('PRECONDITION_FAILED: Target thread ID is unavailable, skipping message sending check.');
    }
    const testText = `Bridge POC test message sent at ${new Date().toLocaleTimeString()}`;
    await provider.sendMessage(activeThreadId, testText);
    sendSuccess = true;
    printStep('Message sent', true);
    console.log(`  └─ Outbound text sent successfully to: ${activeThreadId}`);
  } catch (err: any) {
    printStep('Message sent', false, err.message);
  }

  // 5. Test Real-time Message Receive
  try {
    if (!loginSuccess) {
      throw new Error('PRECONDITION_FAILED: Client offline, skipping listener test.');
    }
    
    console.log('\n[SYNC] Binding real-time message listener. Waiting up to 60 seconds for incoming messages...');
    console.log('[SYNC] To verify this step, send a message to this Facebook account from another account now.');
    
    await new Promise<void>((resolve) => {
      let resolved = false;

      // Set timeout
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          printStep('New message received', false, 'TIMED_OUT: No incoming message event detected within 60 seconds.');
          resolve();
        }
      }, 60000);

      provider.onMessage((msg) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          receiveSuccess = true;
          printStep('New message received', true);
          console.log(`  └─ Received text: "${msg.text}" from sender: ${msg.senderName} (${msg.senderId})`);
          resolve();
        }
      });
    });
  } catch (err: any) {
    printStep('New message received', false, err.message);
  }

  // 6. Test Session Restore
  try {
    console.log('\n[SESSION] Re-testing session restoration stability...');
    // Disconnect client
    await provider.disconnect();
    
    // Attempt login again using only stored session (null email/pass)
    await provider.login({
      headless: false
    });

    
    sessionRestoreSuccess = true;
    printStep('Session restored', true);
    console.log('  └─ Successfully authenticated using stored cookie storage state.');
  } catch (err: any) {
    printStep('Session restored', false, err.message);
  }

  // Keep browser open for inspection
  console.log('\n[PAUSE] Press ENTER key in this terminal to close the browser and end the test...');
  await new Promise<void>((resolve) => {
    process.stdin.once('data', () => {
      resolve();
    });
  });

  // Clean disconnect
  await provider.disconnect();
  console.log('\n=== Testing Session Concluded ===');
}

run().catch((err) => {
  console.error('Fatal execution error in test runner:', err);
});
