'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSocket } from '@/context/SocketContext';
import { useInbox } from '../layout';
import { Send, Terminal, X, ChevronRight, MessageSquareCode } from 'lucide-react';

interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  text: string;
  isFromMe: boolean;
  sentAt: string;
}


export default function ChatDetailPage() {
  const params = useParams();
  const router = useRouter();
  const chatId = params?.chatId as string;
  
  const { connection } = useInbox();
  const { socket, joinConversation, leaveConversation } = useSocket();

  const [messages, setMessages] = useState<Message[]>([]);
  const [chatTitle, setChatTitle] = useState('Conversation');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);

  // Simulator State
  const [showSimulator, setShowSimulator] = useState(false);
  const [simText, setSimText] = useState('');
  const [simSenderName, setSimSenderName] = useState('');
  const [simSenderId, setSimSenderId] = useState('alice_uid');
  const [simLoading, setSimLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Fetch initial messages & thread info
  useEffect(() => {
    if (!chatId) return;
    
    const fetchChatDetails = async () => {
      setLoading(true);
      const token = localStorage.getItem('token');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

      try {
        // Find chat title from shared layout conversations context
        // If not loaded, we can fetch all conversations or query details.
        // Let's query conversations first
        const convsRes = await fetch(`${apiUrl}/api/chat/conversations`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const convsData = await convsRes.json();
        const activeConv = convsData.conversations?.find((c: any) => c.id === chatId);
        if (activeConv) {
          setChatTitle(activeConv.title);
          setSimSenderName(activeConv.title); // Default simulator sender name
        }

        // Fetch messages
        const msgsRes = await fetch(`${apiUrl}/api/chat/conversations/${chatId}/messages`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const msgsData = await msgsRes.json();
        setMessages(msgsData.messages || []);
      } catch (err) {
        console.error('Failed to load chat details:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchChatDetails();

    // Socket Room Subscriptions
    joinConversation(chatId);

    return () => {
      leaveConversation(chatId);
    };
  }, [chatId, joinConversation, leaveConversation]);

  // Scroll on message updates
  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Listen for socket events
  useEffect(() => {
    if (!socket) return;

    socket.on('message:new', (newMsg: Message) => {
      console.log('Real-time socket message received:', newMsg);
      if (newMsg.conversationId === chatId) {
        // Prevent duplicate appending
        setMessages(prev => {
          if (prev.some(m => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
      }
    });

    return () => {
      socket.off('message:new');
    };
  }, [socket, chatId]);

  // Send message
  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || sending) return;

    const textToSend = inputText;
    setInputText('');
    setSending(true);

    const token = localStorage.getItem('token');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    try {
      const res = await fetch(`${apiUrl}/api/chat/conversations/${chatId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ text: textToSend })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send message');

      // Add outbound message optimistically (if socket hasn't caught it yet)
      setMessages(prev => {
        if (prev.some(m => m.id === data.message.id)) return prev;
        return [...prev, data.message];
      });
    } catch (err) {
      console.error('Failed to send message:', err);
      alert('Error sending message. Check connection.');
    } finally {
      setSending(false);
    }
  };

  // Trigger simulated incoming message
  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simText.trim() || simLoading) return;

    setSimLoading(true);
    const token = localStorage.getItem('token');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    try {
      const res = await fetch(`${apiUrl}/api/mock/incoming-message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          conversationId: chatId,
          senderId: simSenderId,
          senderName: simSenderName,
          text: simText
        })
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Simulate failed');
      }

      setSimText('');
    } catch (err: any) {
      console.error('Simulation error:', err);
      alert(`Simulation failed: ${err.message}`);
    } finally {
      setSimLoading(false);
    }
  };

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <div style={styles.spinner} />
        <p style={{ marginTop: '12px', color: 'var(--text-secondary)' }}>Syncing chat timeline...</p>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Active Chat Header */}
      <div style={styles.header}>
        <div style={styles.headerTitle}>
          <div style={styles.avatar}>
            {chatTitle.substring(0, 2).toUpperCase()}
          </div>
          <div>
            <h3 style={{ color: 'var(--text-primary)' }}>{chatTitle}</h3>
            <span style={styles.statusSubtitle}>Facebook Messenger Sync Active</span>
          </div>
        </div>
        <button 
          onClick={() => setShowSimulator(true)} 
          style={styles.simBtn}
          title="Open Simulation Panel"
        >
          <Terminal size={16} />
          Simulation
        </button>
      </div>

      {/* Messages Pane */}
      <div style={styles.messageList}>
        {messages.length === 0 ? (
          <div style={styles.emptyHistory}>
            <p>No message logs synced. Send a message below or trigger a simulation to generate logs.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const timeStr = new Date(msg.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            return (
              <div 
                key={msg.id} 
                style={{
                  ...styles.messageWrapper,
                  justifyContent: msg.isFromMe ? 'flex-end' : 'flex-start'
                }}
              >
                {!msg.isFromMe && (
                  <div style={styles.smallAvatar}>
                    {msg.senderName.substring(0, 1).toUpperCase()}
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', maxWidth: '70%' }}>
                  {!msg.isFromMe && <span style={styles.senderNameLabel}>{msg.senderName}</span>}
                  <div 
                    style={{
                      ...styles.bubble,
                      background: msg.isFromMe ? 'var(--bg-chat-bubble-me)' : 'var(--bg-chat-bubble-them)',
                      color: '#fff',
                      borderRadius: msg.isFromMe 
                        ? '16px 16px 4px 16px' 
                        : '16px 16px 16px 4px',
                    }}
                  >
                    <p style={styles.messageText}>{msg.text}</p>
                    <span style={styles.messageTime} suppressHydrationWarning>{timeStr}</span>

                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Input Bar */}
      <form onSubmit={handleSend} style={styles.inputBar}>
        <input
          type="text"
          placeholder={`Message ${chatTitle}...`}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          style={styles.chatInput}
          disabled={connection?.status !== 'CONNECTED'}
        />
        <button 
          type="submit" 
          disabled={!inputText.trim() || sending || connection?.status !== 'CONNECTED'}
          className="btn-primary" 
          style={styles.sendBtn}
        >
          <Send size={18} />
        </button>
      </form>

      {/* Slide-out Simulation Panel */}
      {showSimulator && (
        <div style={styles.simOverlay}>
          <div className="glass-panel animate-fade-in" style={styles.simCard}>
            <div style={styles.simHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Terminal size={18} color="#a855f7" />
                <h3 style={{ color: 'var(--text-primary)' }}>Messenger Simulation</h3>
              </div>
              <button onClick={() => setShowSimulator(false)} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>

            <p style={styles.simIntro}>
              Trigger a simulated message coming from Facebook. This will fire a background webhook to verify bridge sync and Socket.io events.
            </p>

            <form onSubmit={handleSimulate} style={styles.simForm}>
              <div style={styles.formGroup}>
                <label style={styles.formLabel}>Sender Name</label>
                <input
                  type="text"
                  required
                  placeholder="Sender Name"
                  value={simSenderName}
                  onChange={(e) => setSimSenderName(e.target.value)}
                  className="input-field"
                />
              </div>

              <div style={styles.formGroup}>
                <label style={styles.formLabel}>Facebook UID (Mock)</label>
                <input
                  type="text"
                  required
                  placeholder="alice_uid"
                  value={simSenderId}
                  onChange={(e) => setSimSenderId(e.target.value)}
                  className="input-field"
                />
              </div>

              <div style={styles.formGroup}>
                <label style={styles.formLabel}>Simulated Text Message</label>
                <textarea
                  required
                  placeholder="Type message here..."
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                  className="input-field"
                  style={{ minHeight: '80px', resize: 'none' }}
                />
              </div>

              <button 
                type="submit" 
                disabled={simLoading || !simText.trim()} 
                className="btn-primary" 
                style={{ width: '100%', padding: '12px' }}
              >
                {simLoading ? 'Simulating event...' : 'Trigger Incoming Event'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    width: '100%',
    position: 'relative',
    backgroundColor: 'rgba(9, 13, 22, 0.3)',
  },
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    width: '100%',
  },
  spinner: {
    width: '32px',
    height: '32px',
    border: '3px solid rgba(99, 102, 241, 0.1)',
    borderRadius: '50%',
    borderTopColor: 'var(--primary)',
    animation: 'spin 1s linear infinite',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 24px',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    backdropFilter: 'blur(8px)',
  },
  headerTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  avatar: {
    width: '40px',
    height: '40px',
    borderRadius: '10px',
    backgroundColor: 'rgba(168, 85, 247, 0.15)',
    border: '1px solid rgba(168, 85, 247, 0.25)',
    color: 'var(--accent)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: '700',
    fontSize: '14px',
  },
  statusSubtitle: {
    fontSize: '12px',
    color: 'var(--success)',
    fontWeight: '500',
  },
  simBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    background: 'rgba(168, 85, 247, 0.1)',
    border: '1px solid rgba(168, 85, 247, 0.2)',
    color: '#d8b4fe',
    padding: '8px 14px',
    borderRadius: 'var(--radius-md)',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '500',
    transition: 'background var(--transition-fast)',
  },
  messageList: {
    flex: 1,
    overflowY: 'auto',
    padding: '24px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  emptyHistory: {
    textAlign: 'center',
    color: 'var(--text-muted)',
    marginTop: '60px',
    padding: '0 40px',
    fontSize: '14px',
  },
  messageWrapper: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '10px',
  },
  smallAvatar: {
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    color: 'var(--text-primary)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '11px',
    fontWeight: '700',
    flexShrink: 0,
    marginBottom: '2px',
  },
  senderNameLabel: {
    fontSize: '11px',
    color: 'var(--text-secondary)',
    marginBottom: '4px',
    marginLeft: '4px',
  },
  bubble: {
    padding: '10px 14px',
    boxShadow: 'var(--shadow-sm)',
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  messageText: {
    fontSize: '14px',
    lineHeight: '1.4',
    wordBreak: 'break-word',
  },
  messageTime: {
    fontSize: '10px',
    color: 'rgba(255, 255, 255, 0.6)',
    alignSelf: 'flex-end',
  },
  inputBar: {
    display: 'flex',
    gap: '10px',
    padding: '20px 24px',
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    borderTop: '1px solid var(--border-color)',
  },
  chatInput: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-md)',
    padding: '12px 16px',
    color: '#fff',
    fontSize: '14px',
  },
  sendBtn: {
    width: '46px',
    height: '46px',
    borderRadius: '12px',
    flexShrink: 0,
  },
  simOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: '380px',
    height: '100%',
    backgroundColor: 'rgba(9, 13, 22, 0.95)',
    borderLeft: '1px solid var(--border-color)',
    zIndex: 20,
    display: 'flex',
    flexDirection: 'column',
    boxShadow: 'var(--shadow-lg)',
  },
  simCard: {
    padding: '24px',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    border: 'none',
    borderRadius: 0,
  },
  simHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '16px',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
  },
  simIntro: {
    fontSize: '13px',
    color: 'var(--text-secondary)',
    lineHeight: '1.5',
    marginBottom: '20px',
  },
  simForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  formLabel: {
    fontSize: '11px',
    color: 'var(--text-secondary)',
    fontWeight: '600',
    textTransform: 'uppercase',
  },
};
