import { useEffect, useRef, useState } from 'react';
import { useAppStore } from './store';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { ConnectionModal } from './components/ConnectionModal';
import { QueryEditor } from './components/QueryEditor';
import { Explorer } from './components/Explorer';
import { Visualization } from './components/Visualization';
import { History } from './components/History';
import { Metrics } from './components/Metrics';
import { Dashboard } from './components/dashboards/Dashboard';
import { SettingsPanel } from './components/Settings';
import { ApiClient } from './components/ApiClient';
import { ContainerManager } from './components/ContainerManager';
import { DevUtils } from './components/DevUtils';
import {
  Settings, Database, Globe, Container, Wrench,
} from 'lucide-react';
import type { AppModule } from './types';
import './styles/global.css';

function App() {
  const { tabs, activeTabId, fetchConnections, connections, activeConnectionId, setShowConnectionModal, addTab } = useAppStore();

  const [activeModule, setActiveModule] = useState<AppModule>('database');
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(260);

  useEffect(() => {
    fetchConnections();
  }, []);

  // Cmd+W / Ctrl+W → close active tab instead of closing the app
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'w') {
        e.preventDefault();
        const { activeTabId: id, tabs: t, removeTab } = useAppStore.getState();
        // keep at least one tab open
        if (id && t.length > 1) removeTab(id);
      }
    };
    document.addEventListener('keydown', handle, true);
    return () => document.removeEventListener('keydown', handle, true);
  }, []);

  // Sidebar resize drag
  const onResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = sidebarWidth;

    const onMove = (me: MouseEvent) => {
      if (!draggingRef.current) return;
      const delta = me.clientX - startXRef.current;
      const newWidth = Math.min(480, Math.max(180, startWidthRef.current + delta));
      setSidebarWidth(newWidth);
    };
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeConnection = connections.find((c) => c.id === activeConnectionId);

  const renderTabContent = () => {
    if (!activeTab) {
      return (
        <div className="empty-state">
          <div className="icon">🚀</div>
          <div className="message">Open a tab to get started</div>
        </div>
      );
    }

    switch (activeTab.type) {
      case 'query':
        return <QueryEditor />;
      case 'explorer':
        return <Explorer />;
      case 'visualization':
        return <Visualization />;
      case 'history':
        return <History />;
      case 'metrics':
        return <Metrics />;
      case 'dashboard':
        return <Dashboard />;
      case 'settings':
        return <SettingsPanel />;
      default:
        return null;
    }
  };

  const modules: { id: AppModule; label: string; icon: React.ReactNode }[] = [
    { id: 'database', label: 'Database', icon: <Database size={18} /> },
    { id: 'api-client', label: 'API Client', icon: <Globe size={18} /> },
    { id: 'containers', label: 'Containers', icon: <Container size={18} /> },
    { id: 'dev-utils', label: 'Dev Utils', icon: <Wrench size={18} /> },
  ];

  const renderModuleContent = () => {
    switch (activeModule) {
      case 'database':
        return (
          <>
            <Sidebar style={{ width: sidebarWidth, minWidth: sidebarWidth }} />
            <div className="resize-handle-v" onMouseDown={onResizeMouseDown} title="Drag to resize" />
            <div className="main-content">
              <TabBar />
              <div className="tab-content">{renderTabContent()}</div>
            </div>
          </>
        );
      case 'api-client':
        return (
          <div className="main-content full-width">
            <ApiClient />
          </div>
        );
      case 'containers':
        return (
          <div className="main-content full-width">
            <ContainerManager />
          </div>
        );
      case 'dev-utils':
        return (
          <div className="main-content full-width">
            <DevUtils />
          </div>
        );
    }
  };

  return (
    <div className="app-layout">
      {/* Top header bar */}
      <div className="app-topbar">
        <div className="topbar-brand">
          <div className="brand-icon">DU</div>
          <span className="brand-name">DevUVers</span>
        </div>
        <div className="topbar-modules">
          {modules.map(m => (
            <button
              key={m.id}
              className={`module-btn ${activeModule === m.id ? 'active' : ''}`}
              onClick={() => setActiveModule(m.id)}
              title={m.label}
            >
              {m.icon}
              <span className="module-label">{m.label}</span>
            </button>
          ))}
        </div>
        <div className="topbar-actions">
          {activeModule === 'database' && (
            <button className="btn btn-sm btn-primary" onClick={() => setShowConnectionModal(true)}>
              + New
            </button>
          )}
          <button className="btn-icon" onClick={() => { setActiveModule('database'); addTab('settings', 'Settings', true); }}>
            <Settings size={16} />
          </button>
        </div>
      </div>

      {/* Main body */}
      <div className="app-body">
        {renderModuleContent()}
      </div>

      {/* Footer */}
      <div className="app-footer">
        <div className="footer-section">
          <span className="footer-item">
            {activeModule === 'database' && activeConnection
              ? `${activeConnection.db_type.toUpperCase()} — ${activeConnection.name}`
              : modules.find(m => m.id === activeModule)?.label || ''}
          </span>
        </div>
        <div className="footer-section">
          <span className="footer-item">DevUVers v1.0</span>
        </div>
      </div>

      <ConnectionModal />
    </div>
  );
}

export default App;
