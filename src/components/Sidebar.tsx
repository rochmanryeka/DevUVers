import React, { useState } from 'react';
import { useAppStore } from '../store';
import {
  Plus, Search, X, Code, FolderTree,
  BarChart3, Clock, Activity, LayoutDashboard, Settings,
} from 'lucide-react';
import type { DatabaseType } from '../types';

const DB_TYPE_COLORS: Record<string, string> = {
  mysql: '#00758f',
  postgres: '#336791',
  mongodb: '#4DB33D',
  redis: '#DC382D',
  elasticsearch: '#FEC514',
};

/** Inline SVG icons per DB type */
const DbIcon: React.FC<{ dbType: DatabaseType; size?: number }> = ({ dbType, size = 16 }) => {
  const color = DB_TYPE_COLORS[dbType] || '#888';
  switch (dbType) {
    case 'mysql':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          {/* Dolphin-inspired simple MySQL icon */}
          <ellipse cx="12" cy="8" rx="7" ry="5" fill={color} opacity="0.9"/>
          <rect x="5" y="12" width="14" height="3" rx="1.5" fill={color} opacity="0.7"/>
          <rect x="7" y="17" width="10" height="2.5" rx="1.25" fill={color} opacity="0.5"/>
        </svg>
      );
    case 'postgres':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          {/* Elephant silhouette */}
          <circle cx="12" cy="11" r="6" fill={color} opacity="0.9"/>
          <path d="M16 9 Q20 7 19 13 Q18 16 16 15" fill={color} opacity="0.8"/>
          <ellipse cx="12" cy="18" rx="3" ry="1.5" fill={color} opacity="0.6"/>
        </svg>
      );
    case 'mongodb':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          {/* Leaf */}
          <path d="M12 3 C12 3 5 8 5 14 C5 18 8 21 12 21 C16 21 19 18 19 14 C19 8 12 3 12 3Z" fill={color} opacity="0.85"/>
          <line x1="12" y1="21" x2="12" y2="12" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity="0.6"/>
        </svg>
      );
    case 'redis':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          {/* Stack of discs */}
          <ellipse cx="12" cy="7" rx="7" ry="2.5" fill={color} opacity="0.9"/>
          <rect x="5" y="7" width="14" height="4" fill={color} opacity="0.75"/>
          <ellipse cx="12" cy="11" rx="7" ry="2.5" fill={color} opacity="0.75"/>
          <rect x="5" y="11" width="14" height="4" fill={color} opacity="0.55"/>
          <ellipse cx="12" cy="15" rx="7" ry="2.5" fill={color} opacity="0.55"/>
        </svg>
      );
    case 'elasticsearch':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          {/* Magnifying glass with stack lines */}
          <circle cx="10" cy="10" r="5.5" stroke={color} strokeWidth="2" fill="none"/>
          <line x1="14.3" y1="14.3" x2="19" y2="19" stroke={color} strokeWidth="2.5" strokeLinecap="round"/>
          <line x1="7" y1="9" x2="13" y2="9" stroke={color} strokeWidth="1.5" strokeLinecap="round" opacity="0.7"/>
          <line x1="7" y1="11.5" x2="12" y2="11.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" opacity="0.7"/>
        </svg>
      );
    default:
      return <div className="dot" style={{ background: color }} />;
  }
};

export const Sidebar: React.FC<{ style?: React.CSSProperties }> = ({ style }) => {
  const {
    connections,
    activeConnectionId,
    setActiveConnection,
    removeConnection,
    setShowConnectionModal,
    addTab,
  } = useAppStore();

  const [filter, setFilter] = useState('');

  const filteredConnections = connections.filter(
    (c) => c.name.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <div className="sidebar" style={style}>
      <div className="sidebar-search">
        <div className="search-wrapper">
          <Search size={13} className="search-icon" />
          <input
            placeholder="Filter connections..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-section-title">
          <span>Connections</span>
          <button
            className="btn-icon"
            onClick={() => setShowConnectionModal(true)}
            title="New Connection"
            style={{ padding: 2 }}
          >
            <Plus size={14} />
          </button>
        </div>
        {filteredConnections.length === 0 ? (
          <div style={{ padding: '16px 8px', color: 'var(--text-muted)', fontSize: 12, textAlign: 'center' }}>
            {connections.length === 0 ? (
              <>No connections yet.<br /><button className="btn btn-sm btn-primary" style={{ marginTop: 8 }} onClick={() => setShowConnectionModal(true)}><Plus size={12} /> New Connection</button></>
            ) : 'No matches'}
          </div>
        ) : (
          filteredConnections.map((conn) => (
            <div
              key={conn.id}
              className={`connection-item ${activeConnectionId === conn.id ? 'active' : ''}`}
              onClick={() => setActiveConnection(conn.id)}
            >
              <DbIcon dbType={conn.db_type} size={16} />
              <span className="name">{conn.name}</span>
              <span className="type-badge">{conn.db_type}</span>
              <button
                className="remove-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  removeConnection(conn.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          ))
        )}
      </div>

      <div className="sidebar-nav">
        <div className="nav-item" onClick={() => addTab('query', 'Query', true)}>
          <Code size={14} className="nav-icon" />
          <span>New Query</span>
        </div>
        <div className="nav-item" onClick={() => addTab('explorer', 'Explorer', true)}>
          <FolderTree size={14} className="nav-icon" />
          <span>Explorer</span>
        </div>
        <div className="nav-item" onClick={() => addTab('visualization', 'Charts', true)}>
          <BarChart3 size={14} className="nav-icon" />
          <span>Visualization</span>
        </div>
        <div className="nav-item" onClick={() => addTab('history', 'History', true)}>
          <Clock size={14} className="nav-icon" />
          <span>History</span>
        </div>
        <div className="nav-item" onClick={() => addTab('metrics', 'Metrics', true)}>
          <Activity size={14} className="nav-icon" />
          <span>Metrics</span>
        </div>
        <div className="nav-item" onClick={() => addTab('dashboard', 'Dashboard', true)}>
          <LayoutDashboard size={14} className="nav-icon" />
          <span>Dashboard</span>
        </div>
        <div className="nav-item" onClick={() => addTab('settings', 'Settings', true)}>
          <Settings size={14} className="nav-icon" />
          <span>Settings</span>
        </div>
      </div>
    </div>
  );
};
