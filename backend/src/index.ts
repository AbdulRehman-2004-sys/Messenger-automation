import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { PORT, JWT_SECRET } from './config';
import { register, login, me } from './controllers/auth.controller';
import { connectMessenger, disconnectMessenger, getConnectionStatus } from './controllers/bridge.controller';
import { getConversations, getMessages, sendMessage, createMockConversation } from './controllers/chat.controller';
import { triggerIncomingMessage } from './controllers/mock.controller';
import { authenticateJwt } from './middleware/auth.middleware';
import { bridgeService } from './services/bridge.service';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*', // Adjust to frontend url in production
    methods: ['GET', 'POST'],
  },
});

// Middlewares
app.use(cors());
app.use(express.json());

// Routes
// 1. Auth Endpoints
app.post('/api/auth/register', register);
app.post('/api/auth/login', login);
app.get('/api/auth/me', authenticateJwt, me);

// 2. Bridge Endpoints
app.post('/api/bridge/connect', authenticateJwt, connectMessenger);
app.post('/api/bridge/disconnect', authenticateJwt, disconnectMessenger);
app.get('/api/bridge/status', authenticateJwt, getConnectionStatus);

// 3. Chat Endpoints
app.get('/api/chat/conversations', authenticateJwt, getConversations);
app.post('/api/chat/conversations/create', authenticateJwt, createMockConversation);
app.get('/api/chat/conversations/:conversationId/messages', authenticateJwt, getMessages);
app.post('/api/chat/conversations/:conversationId/messages', authenticateJwt, sendMessage);

// 4. Simulator Endpoint
app.post('/api/mock/incoming-message', authenticateJwt, triggerIncomingMessage);

// Set up Socket.io connection logic with JWT auth
io.use((socket, next) => {
  const token = socket.handshake.auth.token || socket.handshake.query.token;

  if (!token) {
    return next(new Error('Authentication error: Token missing'));
  }

  try {
    const decoded = jwt.verify(token as string, JWT_SECRET) as { id: string; email: string };
    (socket as any).user = decoded;
    next();
  } catch (err) {
    return next(new Error('Authentication error: Invalid token'));
  }
});

io.on('connection', (socket) => {
  const user = (socket as any).user;
  console.log(`User socket connected: ${user.email} (${socket.id})`);

  // Allow client to join rooms for real-time notifications
  socket.on('join:connection', (connectionId: string) => {
    socket.join(`connection:${connectionId}`);
    console.log(`Socket ${socket.id} joined connection room: ${connectionId}`);
  });

  socket.on('join:conversation', (conversationId: string) => {
    socket.join(`conversation:${conversationId}`);
    console.log(`Socket ${socket.id} joined conversation room: ${conversationId}`);
  });

  socket.on('leave:conversation', (conversationId: string) => {
    socket.leave(`conversation:${conversationId}`);
    console.log(`Socket ${socket.id} left conversation room: ${conversationId}`);
  });

  socket.on('disconnect', () => {
    console.log(`User socket disconnected: ${user.email} (${socket.id})`);
  });
});

// Connect socket.io server to bridge service
bridgeService.setIoServer(io);

// Start Express server
server.listen(PORT, () => {
  console.log(`Express Backend Server is running on port ${PORT}`);
  
  // Start background bridge service
  bridgeService.startSync().catch(err => {
    console.error('Failed to start bridge service:', err);
  });
});

