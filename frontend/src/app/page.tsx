'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { 
  MessageSquareCode, 
  Database, 
  Zap, 
  Layers, 
  ArrowRight,
  ShieldCheck
} from 'lucide-react';

export default function LandingPage() {
  const router = useRouter();

  return (
    <div style={styles.container}>
      <div style={styles.glowBg1} />
      <div style={styles.glowBg2} />

      <main style={styles.main}>
        <div style={styles.heroSection}>
          <div style={styles.logoContainer}>
            <MessageSquareCode size={40} color="#6366f1" />
          </div>
          
          <h1 style={styles.title}>
            Messenger Bridge <span style={styles.gradientText}>Workspace</span>
          </h1>
          
          <p style={styles.subtitle}>
            A proof-of-concept platform syncing Facebook Messenger conversations into a custom inbox interface. Powered by Next.js, Express, PostgreSQL, and Socket.io.
          </p>

          <button onClick={() => router.push('/login')} className="btn-primary" style={styles.ctaBtn}>
            Enter Workspace
            <ArrowRight size={18} />
          </button>
        </div>

        {/* Feature Grid */}
        <div style={styles.grid}>
          <div className="glass-panel" style={styles.card}>
            <Zap size={24} color="#6366f1" style={{ marginBottom: '12px' }} />
            <h3 style={styles.cardTitle}>Background Sync Service</h3>
            <p style={styles.cardText}>
              A background daemon process queries Messenger states and syncs new threads/conversations into the database continuously.
            </p>
          </div>

          <div className="glass-panel" style={styles.card}>
            <Database size={24} color="#a855f7" style={{ marginBottom: '12px' }} />
            <h3 style={styles.cardTitle}>Neon PostgreSQL Storage</h3>
            <p style={styles.cardText}>
              Uses Prisma ORM mapping to store users, connections, threads, and complete chat history in relational tables.
            </p>
          </div>

          <div className="glass-panel" style={styles.card}>
            <Layers size={24} color="#10b981" style={{ marginBottom: '12px' }} />
            <h3 style={styles.cardTitle}>Clean REST/WS API</h3>
            <p style={styles.cardText}>
              Architected cleanly as a decoupled backend, preparing it to power future iOS and Apple Watch companions.
            </p>
          </div>

          <div className="glass-panel" style={styles.card}>
            <ShieldCheck size={24} color="#ef4444" style={{ marginBottom: '12px' }} />
            <h3 style={styles.cardTitle}>JWT Session Auth</h3>
            <p style={styles.cardText}>
              Protects API endpoints and authenticates Socket.io websocket handshakes using jsonweb-tokens.
            </p>
          </div>
        </div>
      </main>

      <footer style={styles.footer}>
        <p>© 2026 Messenger Bridge POC. All rights reserved.</p>
      </footer>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    minHeight: '100vh',
    width: '100%',
    position: 'relative',
    overflowX: 'hidden',
    justifyContent: 'space-between',
    padding: '40px 24px',
  },
  glowBg1: {
    position: 'absolute',
    width: '600px',
    height: '600px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(99, 102, 241, 0.1) 0%, transparent 70%)',
    top: '-10%',
    left: '-5%',
    zIndex: 0,
  },
  glowBg2: {
    position: 'absolute',
    width: '600px',
    height: '600px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(168, 85, 247, 0.08) 0%, transparent 70%)',
    bottom: '-10%',
    right: '-5%',
    zIndex: 0,
  },
  main: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
    maxWidth: '1200px',
    margin: '0 auto',
    width: '100%',
  },
  heroSection: {
    textAlign: 'center',
    maxWidth: '800px',
    marginBottom: '60px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
  },
  logoContainer: {
    width: '72px',
    height: '72px',
    borderRadius: '20px',
    backgroundColor: 'rgba(99, 102, 241, 0.1)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: '24px',
    border: '1px solid rgba(99, 102, 241, 0.2)',
  },
  title: {
    fontSize: '52px',
    fontWeight: '800',
    letterSpacing: '-1.5px',
    color: 'var(--text-primary)',
    marginBottom: '20px',
    lineHeight: '1.1',
  },
  gradientText: {
    background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  },
  subtitle: {
    fontSize: '18px',
    color: 'var(--text-secondary)',
    lineHeight: '1.6',
    marginBottom: '32px',
  },
  ctaBtn: {
    padding: '14px 28px',
    fontSize: '16px',
    fontWeight: '600',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
    gap: '20px',
    width: '100%',
    marginTop: '20px',
  },
  card: {
    padding: '24px',
    boxShadow: 'var(--shadow-md)',
  },
  cardTitle: {
    fontSize: '16px',
    fontWeight: '600',
    color: 'var(--text-primary)',
    marginBottom: '8px',
  },
  cardText: {
    fontSize: '14px',
    color: 'var(--text-secondary)',
    lineHeight: '1.5',
  },
  footer: {
    textAlign: 'center',
    color: 'var(--text-muted)',
    fontSize: '13px',
    marginTop: '40px',
    zIndex: 1,
  },
};
