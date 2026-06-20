import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma } from '../db';
import { mockMessenger } from '../services/mock-messenger';

export const triggerIncomingMessage = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const { conversationId, senderId, senderName, text } = req.body;

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!conversationId || !senderId || !senderName || !text) {
    return res.status(400).json({ error: 'conversationId, senderId, senderName, and text are required' });
  }

  try {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        messengerConnection: { userId },
      },
      include: {
        messengerConnection: true,
      },
    });

    if (!conversation || conversation.messengerConnection.status !== 'CONNECTED') {
      return res.status(400).json({ error: 'Active Messenger connection required' });
    }

    // Trigger in mock Messenger (which fires an event -> bridge handles sync & Socket.io broadcast)
    const mockMsg = mockMessenger.triggerIncomingMessage(
      conversation.messengerConnectionId,
      conversation.fbThreadId,
      { senderId, senderName, text }
    );

    return res.status(200).json({ success: true, message: mockMsg });
  } catch (err) {
    console.error('Failed to trigger mock incoming message:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
