import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma } from '../db';
import { PlaywrightMessengerProvider } from '../services/playwright-provider';
import { bridgeService } from '../services/bridge.service';

export const connectMessenger = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const { fbEmail } = req.body; // Real Facebook email/username

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!fbEmail) {
    return res.status(400).json({ error: 'Facebook email/username is required' });
  }

  try {
    // 1. Find or create connection row
    let connection = await prisma.messengerConnection.findFirst({
      where: { userId },
    });

    if (!connection) {
      connection = await prisma.messengerConnection.create({
        data: {
          userId,
          fbAccountId: '',
          fbAccountName: '',
          status: 'DISCONNECTED',
          sessionData: '',
        },
      });
    }

    console.log(`[BridgeController] Launching login automation context for connection ${connection.id}...`);
    const provider = new PlaywrightMessengerProvider();
    
    // Perform headed login so user can solve Captchas / approvals manually
    const sessionStateData = await provider.login({
      email: fbEmail,
      password: 'password_will_be_entered_manually_if_needed_or_bypassed',
      connectionId: connection.id,
      sessionData: connection.sessionData || undefined,
      headless: false // MUST be false to solve verification gates!
    });

    // Parse Facebook username from email or session info
    const fbAccountName = fbEmail.split('@')[0] || 'Facebook User';
    const fbAccountId = `fb_${Math.floor(100000 + Math.random() * 900000)}`;

    // 2. Save active state to database
    connection = await prisma.messengerConnection.update({
      where: { id: connection.id },
      data: {
        fbAccountId,
        fbAccountName,
        status: 'CONNECTED',
        sessionData: sessionStateData, // Save cookies string directly in PostgreSQL!
      },
    });

    // 3. Register provider with active sync service
    bridgeService.registerProvider(connection.id, provider);

    console.log(`[BridgeController] Linked real Messenger session successfully: ${fbAccountName}`);
    return res.status(200).json({ connection });
  } catch (err: any) {
    console.error('Failed to link Messenger account:', err.message);
    return res.status(500).json({ error: err.message || 'Verification timed out or failed.' });
  }
};

export const disconnectMessenger = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const { connectionId } = req.body;

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const connection = await prisma.messengerConnection.findFirst({
      where: { id: connectionId, userId },
    });

    if (!connection) {
      return res.status(404).json({ error: 'Connection not found' });
    }

    // 1. Remove active browser process
    await bridgeService.removeProvider(connection.id);

    // 2. Update DB status
    const updatedConnection = await prisma.messengerConnection.update({
      where: { id: connection.id },
      data: { status: 'DISCONNECTED' },
    });

    return res.status(200).json({ connection: updatedConnection });
  } catch (err: any) {
    console.error('Failed to disconnect Messenger account:', err.message);
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
};

export const getConnectionStatus = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const connection = await prisma.messengerConnection.findFirst({
      where: { userId },
      include: {
        conversations: {
          orderBy: { updatedAt: 'desc' },
        },
      },
    });

    return res.status(200).json({ connection });
  } catch (err: any) {
    console.error('Failed to get connection status:', err.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
