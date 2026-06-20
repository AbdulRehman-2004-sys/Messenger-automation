import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma } from '../db';
import { bridgeService } from '../services/bridge.service';

export const getConversations = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const connection = await prisma.messengerConnection.findFirst({
      where: { userId },
    });

    if (!connection) {
      return res.status(200).json({ conversations: [] });
    }

    const conversations = await prisma.conversation.findMany({
      where: { messengerConnectionId: connection.id },
      include: {
        messages: {
          orderBy: { sentAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return res.status(200).json({ conversations });
  } catch (err) {
    console.error('Failed to get conversations:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

export const getMessages = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const { conversationId } = req.params;

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        messengerConnection: { userId },
      },
    });

    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    const messages = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { sentAt: 'asc' },
    });

    return res.status(200).json({ messages });
  } catch (err) {
    console.error('Failed to get messages:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

export const sendMessage = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const { conversationId } = req.params;
  const { text } = req.body;

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!text || text.trim() === '') {
    return res.status(400).json({ error: 'Message text is required' });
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

    // Get the active browser provider for this connection
    const provider = bridgeService.getActiveProvider(conversation.messengerConnectionId);
    if (!provider) {
      return res.status(400).json({ error: 'Messenger browser session is not active. Try reconnecting.' });
    }

    console.log(`[ChatController] Automating send to thread: ${conversation.fbThreadId}`);
    // 1. Send via Playwright (automates typing on the actual Facebook tab)
    await provider.sendMessage(conversation.fbThreadId, text);

    // 2. Save outbound message details to database
    const message = await prisma.message.create({
      data: {
        conversationId,
        fbMessageId: `msg_outbound_${Date.now()}`,
        senderId: 'me',
        senderName: 'Me',
        text,
        isFromMe: true,
        sentAt: new Date(),
      },
    });

    // 3. Update conversation's timestamp
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    return res.status(201).json({ message });
  } catch (err: any) {
    console.error('Failed to send message via browser:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to dispatch message.' });
  }
};

export const createMockConversation = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const { title, threadId } = req.body; // Allow manual threadId input for custom links

  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!title) {
    return res.status(400).json({ error: 'Conversation title/recipient is required' });
  }

  try {
    const connection = await prisma.messengerConnection.findFirst({
      where: { userId },
    });

    if (!connection || connection.status !== 'CONNECTED') {
      return res.status(400).json({ error: 'Active Messenger connection required' });
    }

    const activeThreadId = threadId || `thread_${Math.floor(100000 + Math.random() * 900000)}`;

    const conversation = await prisma.conversation.create({
      data: {
        messengerConnectionId: connection.id,
        fbThreadId: activeThreadId,
        title,
        isGroup: false,
      },
    });

    return res.status(201).json({ conversation });
  } catch (err) {
    console.error('Failed to create conversation link:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
