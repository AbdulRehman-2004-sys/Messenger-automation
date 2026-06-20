# Messenger Provider POC

This is a standalone module designed to validate the technical feasibility of programmatically connecting to and syncing with a **personal Facebook Messenger user account** (not a Business Page).

It implements a unified interface abstracting two distinct integration approaches:
1.  **Playwright Scraper Client (`src/providers/playwright-provider.ts`)**: Browser automation mimicking a user logging in and scraping web elements.
2.  **FCA Client (`src/providers/fca-provider.ts`)**: Protocol-level communication using reverse-engineered Facebook MQTT WebSocket streams.

---

## Prerequisites

*   Node.js (v20+)
*   Playwright browser binaries (e.g. Chromium)

---

## Configuration

1.  Create a `.env` file in this directory based on the `.env.example` template:
    ```env
    FB_EMAIL=your_facebook_email@gmail.com
    FB_PASSWORD=your_facebook_password
    PROVIDER_TYPE=playwright
    TEST_THREAD_ID=100001234567890
    ```
2.  *(Optional)* If testing the **FCA (Protocol)** client, make sure to install a compatible fork:
    ```bash
    npm install @dongdev/fca-unofficial
    ```

---

## Running the POC Tests

Run the CLI validation test script:
```bash
npm run test-provider
```

### Expected Flow Checked by Harness:
1.  **Login:** Connects via username/password or restores saved storage state cookies.
2.  **Conversations Sync:** Fetches active chat threads from Facebook.
3.  **Messages Sync:** Queries historical messages from the active target thread.
4.  **Send Message:** Sends a mock text test message to the target thread.
5.  **Real-Time Sync:** Binds dynamic event listeners and polls for new incoming messages.
6.  **Session Restoration:** Disconnects and attempts to log back in using only cached cookie storage state.
