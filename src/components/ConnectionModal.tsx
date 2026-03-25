import React, { useState } from 'react';
import { useAppStore } from '../store';
import type { DatabaseType } from '../types';
import { X } from 'lucide-react';

const DEFAULT_PORTS: Record<DatabaseType, number> = {
  mysql: 3306,
  postgres: 5432,
  mongodb: 27017,
  redis: 6379,
  elasticsearch: 9200,
};

export const ConnectionModal: React.FC = () => {
  const { showConnectionModal, setShowConnectionModal, createConnection, testConnection } = useAppStore();
  const [name, setName] = useState('');
  const [dbType, setDbType] = useState<DatabaseType>('mysql');
  const [host, setHost] = useState('localhost');
  const [port, setPort] = useState(3306);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [database, setDatabase] = useState('');
  const [useSsl, setUseSsl] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (!showConnectionModal) return null;

  const handleDbTypeChange = (type: DatabaseType) => {
    setDbType(type);
    setPort(DEFAULT_PORTS[type]);
  };

  const resetForm = () => {
    setName('');
    setDbType('mysql');
    setHost('localhost');
    setPort(3306);
    setUsername('');
    setPassword('');
    setDatabase('');
    setUseSsl(false);
    setMessage(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setMessage(null);
    try {
      const ok = await testConnection({
        name,
        db_type: dbType,
        host,
        port,
        username,
        password,
        database: database || undefined,
        use_ssl: useSsl,
      });
      setMessage({ type: ok ? 'success' : 'error', text: ok ? 'Connection successful!' : 'Connection failed' });
    } catch (e) {
      setMessage({ type: 'error', text: String(e) });
    }
    setTesting(false);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setMessage({ type: 'error', text: 'Connection name is required' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await createConnection({
        name,
        db_type: dbType,
        host,
        port,
        username,
        password,
        database: database || undefined,
        use_ssl: useSsl,
      });
      resetForm();
      setShowConnectionModal(false);
    } catch (e) {
      setMessage({ type: 'error', text: String(e) });
    }
    setSaving(false);
  };

  const handleClose = () => {
    resetForm();
    setShowConnectionModal(false);
  };

  return (
    <div className="modal-overlay" onClick={handleClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h2>New Connection</h2>
          <button className="btn-icon" onClick={handleClose}><X size={18} /></button>
        </div>

        <div className="form-group">
          <label>Connection Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Database" />
        </div>

        <div className="form-group">
          <label>Database Type</label>
          <select value={dbType} onChange={(e) => handleDbTypeChange(e.target.value as DatabaseType)}>
            <option value="mysql">MySQL</option>
            <option value="postgres">PostgreSQL</option>
            <option value="mongodb">MongoDB</option>
            <option value="redis">Redis</option>
            <option value="elasticsearch">Elasticsearch</option>
          </select>
        </div>

        <div className="form-row">
          <div className="form-group" style={{ flex: 2 }}>
            <label>Host</label>
            <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="localhost" />
          </div>
          <div className="form-group" style={{ flex: 1 }}>
            <label>Port</label>
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>Username</label>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="root" />
          </div>
          <div className="form-group">
            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
            />
          </div>
        </div>

        {dbType !== 'redis' && (
          <div className="form-group">
            <label>Database</label>
            <input
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
              placeholder={dbType === 'elasticsearch' ? 'Index (optional)' : 'Database name (optional)'}
            />
          </div>
        )}

        <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            id="use-ssl"
            checked={useSsl}
            onChange={(e) => setUseSsl(e.target.checked)}
            style={{ width: 'auto', accentColor: 'var(--accent-orange)' }}
          />
          <label htmlFor="use-ssl" style={{ margin: 0, cursor: 'pointer', textTransform: 'none', letterSpacing: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            Use SSL / HTTPS
          </label>
        </div>

        {message && (
          <div className={message.type === 'success' ? 'success-message' : 'error-message'}>
            {message.text}
          </div>
        )}

        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={handleTest} disabled={testing}>
            {testing ? <span className="loading-spinner" /> : null}
            Test Connection
          </button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? <span className="loading-spinner" /> : null}
            Save & Connect
          </button>
        </div>
      </div>
    </div>
  );
};
