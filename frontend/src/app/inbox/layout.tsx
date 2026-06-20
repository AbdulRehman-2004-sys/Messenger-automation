'use client';

import React, { useEffect, useState, useCallback, createContext, useContext } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useSocket } from '@/context/SocketContext';
import { 
  MessageSquare, 
  Link2, 
  Link2Off, 
  LogOut, 
  Search, 
  MessageCircleCode, 
  Plus,
  FolderOpen
} from 'lucide-react';

interface Conversation {
  id: string;
  title: string;
  isGroup: boolean;
  updatedAt: string;
  messages: Array<{
    text: string;
    sentAt: string;
    senderName: string;
  }>;
}

interface Connection {
  id: string;
  fbAccountId: string;
  fbAccountName: string;
  status: 'CONNECTED' | 'DISCONNECTED';
}

interface InboxContextType {
  connection: Connection | null;
  conversations: Conversation[];
  loadData: () => Promise<void>;
  isSocketConnected: boolean;
}

const InboxContext = createContext<InboxContextType>({
  connection: null,
  conversations: [],
  loadData: async () => {},
  isSocketConnected: false,
});

export const useInbox = () => useContext(InboxContext);

export default function InboxLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const params = useParams();
  const activeChatId = params?.chatId as string;
  const { socket, isConnected: isSocketConnected, joinConnection } = useSocket();

  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Connection Form State
  const [fbEmail, setFbEmail] = useState('');
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState('');

  // Mock Conversation State
  const [newChatTitle, setNewChatTitle] = useState('');
  const [createChatLoading, setCreateChatLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Authenticate user & load initial stats
  const loadData = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }

    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
    try {
      // 1. Get Connection status
      const connRes = await fetch(`${apiUrl}/api/bridge/status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const connData = await connRes.json();
      
      if (connRes.status === 401) {
        localStorage.removeItem('token');
        router.push('/login');
        return;
      }

      setConnection(connData.connection);

      if (connData.connection && connData.connection.status === 'CONNECTED') {
        // 2. Join Socket room for connection
        joinConnection(connData.connection.id);

        // 3. Get Conversations
        const convsRes = await fetch(`${apiUrl}/api/chat/conversations`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const convsData = await convsRes.json();
        setConversations(convsData.conversations || []);
      }
    } catch (err) {
      console.error('Failed to load data:', err);
    } finally {
      setLoading(false);
    }
  }, [router, joinConnection]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Set up socket listeners for real-time events
  useEffect(() => {
    if (!socket || !connection || connection.status !== 'CONNECTED') return;

    // Listen to newly created conversations
    socket.on('conversation:new', (newConv: Conversation) => {
      console.log('Real-time: new conversation synced', newConv);
      setConversations(prev => {
        // Avoid duplicates
        if (prev.some(c => c.id === newConv.id)) return prev;
        return [newConv, ...prev];
      });
    });

    // Listen to messages to update last message preview and re-order
    socket.on('conversation:updated', (data: { conversationId: string; lastMessage: any }) => {
      console.log('Real-time: conversation last message updated', data);
      setConversations(prev => {
        const updated = prev.map(c => {
          if (c.id === data.conversationId) {
            return {
              ...c,
              updatedAt: data.lastMessage.sentAt,
              messages: [{
                text: data.lastMessage.text,
                sentAt: data.lastMessage.sentAt,
                senderName: data.lastMessage.senderName
              }]
            };
          }
          return c;
        });

        // Re-sort conversations by last update time
        return [...updated].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      });
    });

    return () => {
      socket.off('conversation:new');
      socket.off('conversation:updated');
    };
  }, [socket, connection]);

  // Connect Messenger account
  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectError('');
    setConnectLoading(true);

    const token = localStorage.getItem('token');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    try {
      const res = await fetch(`${apiUrl}/api/bridge/connect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ fbEmail })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to connect');

      setConnection(data.connection);
      setFbEmail('');
      
      // Reload page data to start socket subscription
      loadData();
    } catch (err: any) {
      setConnectError(err.message);
    } finally {
      setConnectLoading(false);
    }
  };

  // Disconnect Messenger account
  const handleDisconnect = async () => {
    if (!connection) return;
    if (!confirm('Disconnect this Messenger profile? Synchronization logs will pause.')) return;

    const token = localStorage.getItem('token');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    try {
      const res = await fetch(`${apiUrl}/api/bridge/disconnect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ connectionId: connection.id })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to disconnect');

      setConnection(data.connection);
      setConversations([]);
      router.push('/inbox');
    } catch (err) {
      console.error('Failed to disconnect:', err);
    }
  };

  // Create mock new chat
  const handleCreateMockChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatTitle.trim()) return;

    setCreateChatLoading(true);
    const token = localStorage.getItem('token');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    try {
      const res = await fetch(`${apiUrl}/api/chat/conversations/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ title: newChatTitle })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create chat');

      setNewChatTitle('');
      setShowCreateModal(false);
      
      // Update UI list and navigate
      setConversations(prev => [data.conversation, ...prev]);
      router.push(`/inbox/${data.conversation.id}`);
    } catch (err) {
      console.error('Error creating mock conversation:', err);
    } finally {
      setCreateChatLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  const filteredConversations = conversations.filter(c => 
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <div style={styles.spinner} />
        <p style={{ marginTop: '16px', color: 'var(--text-secondary)' }}>Syncing bridge environment...</p>
      </div>
    );
  }

  const isConnected = connection && connection.status === 'CONNECTED';

  return (
    <InboxContext.Provider value={{ connection, conversations, loadData, isSocketConnected }}>
      <div style={styles.container}>
        {/* Top Navbar */}
        <header style={styles.navbar}>
          <div style={styles.navBrand}>
            <MessageCircleCode size={24} color="#6366f1" />
            <span style={styles.navTitle}>BridgeInbox</span>
            {isConnected && (
              <div style={styles.badgeContainer}>
                <span className={`glow-dot ${isSocketConnected ? 'syncing' : ''}`} />
                <span style={styles.badgeText}>Connected: {connection.fbAccountName}</span>
              </div>
            )}
          </div>
          <div style={styles.navActions}>
            {isConnected && (
              <button 
                onClick={handleDisconnect} 
                style={styles.disconnectBtn}
                title="Disconnect Messenger Account"
              >
                <Link2Off size={16} />
                Disconnect
              </button>
            )}
            <button onClick={handleLogout} style={styles.logoutBtn} title="Sign Out">
              <LogOut size={16} />
              Logout
            </button>
          </div>
        </header>

        {/* Main Panel */}
        <main style={styles.main}>
          {!isConnected ? (
            /* Connect Account Portal */
            <div style={styles.connectPanelContainer}>
              <div className="glass-panel animate-fade-in" style={styles.connectCard}>
                <div style={styles.connectCardHeader}>
                  <Link2 size={36} color="#6366f1" style={{ marginBottom: '12px' }} />
                  <h2>Link Messenger Account</h2>
                  <p>Link a simulated Facebook Messenger profile to start fetching threads and updating in real time.</p>
                </div>

                {connectError && (
                  <div style={styles.errorAlert}>
                    <p>{connectError}</p>
                  </div>
                )}

                <form onSubmit={handleConnect} style={styles.connectForm}>
                  <div style={styles.formGroup}>
                    <label style={styles.formLabel}>Facebook Username / Email</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. alice_smith@gmail.com"
                      value={fbEmail}
                      onChange={(e) => setFbEmail(e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <div style={styles.formGroup}>
                    <label style={styles.formLabel}>Password / Session Token</label>
                    <input
                      type="password"
                      required
                      placeholder="••••••••"
                      defaultValue="password123"
                      className="input-field"
                    />
                  </div>
                  <button type="submit" disabled={connectLoading} className="btn-primary" style={{ width: '100%', padding: '12px', marginTop: '10px' }}>
                    {connectLoading ? 'Establishing session...' : 'Connect Workspace'}
                  </button>
                </form>
              </div>
            </div>
          ) : (
            /* Main Inbox Interface */
            <div style={styles.inboxLayout}>
              {/* Sidebar with Search and Create */}
              <div className="glass-panel" style={styles.sidebar}>
                <div style={styles.sidebarHeader}>
                  <h2>Conversations</h2>
                  <button 
                    onClick={() => setShowCreateModal(true)} 
                    style={styles.addBtn}
                    title="Create Simulated Chat"
                  >
                    <Plus size={18} />
                  </button>
                </div>

                <div style={styles.searchContainer}>
                  <Search size={16} style={styles.searchIcon} />
                  <input
                    type="text"
                    placeholder="Search threads..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={styles.searchInput}
                  />
                </div>

                {/* Conversations List */}
                <div style={styles.convList}>
                  {filteredConversations.length === 0 ? (
                    <div style={styles.emptyState}>
                      <MessageSquare size={36} color="var(--text-muted)" style={{ marginBottom: '12px' }} />
                      <p>No active conversations found.</p>
                      <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Click the '+' icon to simulate a new thread.</p>
                    </div>
                  ) : (
                    filteredConversations.map((conv) => {
                      const lastMsg = conv.messages[0];
                      const timeStr = lastMsg 
                        ? new Date(lastMsg.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : new Date(conv.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                      const isActive = activeChatId === conv.id;

                      return (
                        <div 
                          key={conv.id} 
                          onClick={() => router.push(`/inbox/${conv.id}`)}
                          className="animate-fade-in"
                          style={{
                            ...styles.convItem,
                            ...(isActive ? styles.convItemActive : {})
                          }}
                        >
                          <div style={styles.avatar}>
                            {conv.title.substring(0, 2).toUpperCase()}
                          </div>
                          <div style={styles.convBody}>
                            <div style={styles.convHeader}>
                              <span style={styles.convTitleText}>{conv.title}</span>
                              <span style={styles.convTime} suppressHydrationWarning>{timeStr}</span>

                            </div>
                            <p style={styles.convPreview}>
                              {lastMsg 
                                ? `${lastMsg.senderName}: ${lastMsg.text}`
                                : 'No messages synced yet.'}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Chat View Panel */}
              <div style={styles.chatPaneContainer}>
                {children}
              </div>
            </div>
          )}
        </main>

        {/* Create Mock Conversation Modal */}
        {showCreateModal && (
          <div style={styles.modalOverlay}>
            <div className="glass-panel animate-fade-in" style={styles.modalCard}>
              <h3 style={{ marginBottom: '16px', color: 'var(--text-primary)' }}>Create Mock Conversation</h3>
              <form onSubmit={handleCreateMockChat} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={styles.formGroup}>
                  <label style={styles.formLabel}>Participant Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. John Doe"
                    value={newChatTitle}
                    onChange={(e) => setNewChatTitle(e.target.value)}
                    className="input-field"
                    autoFocus
                  />
                </div>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '10px' }}>
                  <button 
                    type="button" 
                    onClick={() => setShowCreateModal(false)} 
                    className="btn-secondary"
                    style={{ padding: '8px 16px' }}
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    disabled={createChatLoading} 
                    className="btn-primary"
                    style={{ padding: '8px 16px' }}
                  >
                    {createChatLoading ? 'Creating...' : 'Create Thread'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </InboxContext.Provider>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    width: '100vw',
    backgroundColor: 'var(--bg-main)',
    overflow: 'hidden',
  },
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100vh',
    backgroundColor: 'var(--bg-main)',
  },
  spinner: {
    width: '40px',
    height: '40px',
    border: '3px solid rgba(99, 102, 241, 0.1)',
    borderRadius: '50%',
    borderTopColor: 'var(--primary)',
    animation: 'spin 1s linear infinite',
  },
  navbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 24px',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    backdropFilter: 'blur(10px)',
    zIndex: 10,
  },
  navBrand: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  navTitle: {
    fontSize: '20px',
    fontWeight: '700',
    color: 'var(--text-primary)',
    letterSpacing: '-0.5px',
  },
  badgeContainer: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    padding: '4px 12px',
    borderRadius: '20px',
    border: '1px solid var(--border-color)',
  },
  badgeText: {
    fontSize: '12px',
    color: 'var(--text-secondary)',
    fontWeight: '500',
  },
  navActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  disconnectBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    background: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    color: '#f87171',
    padding: '8px 14px',
    borderRadius: 'var(--radius-md)',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '500',
    transition: 'background var(--transition-fast)',
  },
  logoutBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    background: 'none',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    padding: '8px 14px',
    borderRadius: 'var(--radius-md)',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '500',
    transition: 'background var(--transition-fast)',
  },
  main: {
    flex: 1,
    display: 'flex',
    overflow: 'hidden',
    position: 'relative',
  },
  connectPanelContainer: {
    flex: 1,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: '24px',
  },
  connectCard: {
    width: '100%',
    maxWidth: '460px',
    padding: '36px',
    textAlign: 'center',
  },
  connectCardHeader: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    marginBottom: '28px',
  },
  errorAlert: {
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    color: '#f87171',
    padding: '10px 14px',
    borderRadius: 'var(--radius-md)',
    fontSize: '13px',
    marginBottom: '16px',
    textAlign: 'left',
  },
  connectForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    textAlign: 'left',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  formLabel: {
    fontSize: '12px',
    color: 'var(--text-secondary)',
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  inboxLayout: {
    flex: 1,
    display: 'flex',
    height: '100%',
    width: '100%',
  },
  sidebar: {
    width: '380px',
    borderRight: '1px solid var(--border-color)',
    display: 'flex',
    flexDirection: 'column',
    borderRadius: '0',
    backgroundColor: 'rgba(15, 23, 42, 0.3)',
    flexShrink: 0,
  },
  sidebarHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '20px',
  },
  addBtn: {
    width: '32px',
    height: '32px',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    background: 'none',
    color: 'var(--text-primary)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transition: 'background var(--transition-fast)',
  },
  searchContainer: {
    position: 'relative',
    margin: '0 20px 16px 20px',
  },
  searchIcon: {
    position: 'absolute',
    left: '12px',
    top: '50%',
    transform: 'translateY(-50%)',
    color: 'var(--text-muted)',
  },
  searchInput: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-md)',
    padding: '10px 12px 10px 38px',
    color: '#fff',
    fontSize: '14px',
  },
  convList: {
    flex: 1,
    overflowY: 'auto',
    padding: '0 10px 20px 10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  convItem: {
    display: 'flex',
    gap: '12px',
    padding: '12px 14px',
    borderRadius: 'var(--radius-md)',
    cursor: 'pointer',
    transition: 'background var(--transition-fast), border-color var(--transition-fast)',
    border: '1px solid transparent',
  },
  convItemActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.1)',
    border: '1px solid rgba(99, 102, 241, 0.15)',
  },
  avatar: {
    width: '46px',
    height: '46px',
    borderRadius: '12px',
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    border: '1px solid rgba(99, 102, 241, 0.25)',
    color: 'var(--primary)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: '700',
    fontSize: '16px',
    flexShrink: 0,
  },
  convBody: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
  },
  convHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: '4px',
  },
  convTitleText: {
    fontWeight: '600',
    color: 'var(--text-primary)',
    fontSize: '15px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  convTime: {
    fontSize: '11px',
    color: 'var(--text-muted)',
    flexShrink: 0,
  },
  convPreview: {
    fontSize: '13px',
    color: 'var(--text-secondary)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  chatPaneContainer: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minWidth: 0,
  },
  emptyState: {
    textAlign: 'center',
    padding: '40px 20px',
    color: 'var(--text-secondary)',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
    backdropFilter: 'blur(4px)',
  },
  modalCard: {
    width: '100%',
    maxWidth: '400px',
    padding: '24px',
    boxShadow: 'var(--shadow-lg)',
  },
};
