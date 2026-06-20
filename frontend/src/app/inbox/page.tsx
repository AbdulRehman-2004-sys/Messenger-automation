'use client';

import React from 'react';
import { FolderOpen } from 'lucide-react';

export default function InboxLandingPage() {
  return (
    <div style={styles.chatPlaceholder}>
      <FolderOpen size={48} color="var(--text-muted)" style={{ marginBottom: '16px' }} />
      <h3>Select a Conversation</h3>
      <p>Choose an active Facebook thread on the left pane to view message logs, send texts, and run live message simulations.</p>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  chatPlaceholder: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px',
    textAlign: 'center',
    color: 'var(--text-secondary)',
    backgroundColor: 'rgba(9, 13, 22, 0.3)',
    height: '100%',
  },
};

