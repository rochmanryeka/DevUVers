import React, { useState, useEffect, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Box, Image, HardDrive, Network, Play, Square, Trash2,
  RefreshCw, Terminal, AlertCircle, Loader2, Search, RotateCcw,
} from 'lucide-react';
import type { DockerContainer, DockerImage, DockerVolume, DockerNetwork } from '../types';

type ContainerTab = 'containers' | 'images' | 'volumes' | 'networks';

export const ContainerManager: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ContainerTab>('containers');
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [volumes, setVolumes] = useState<DockerVolume[]>([]);
  const [networks, setNetworks] = useState<DockerNetwork[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  // Logs
  const [logContainer, setLogContainer] = useState<string | null>(null);
  const [logs, setLogs] = useState('');
  const [logsLoading, setLogsLoading] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      switch (activeTab) {
        case 'containers': setContainers(await invoke<DockerContainer[]>('docker_list_containers')); break;
        case 'images': setImages(await invoke<DockerImage[]>('docker_list_images')); break;
        case 'volumes': setVolumes(await invoke<DockerVolume[]>('docker_list_volumes')); break;
        case 'networks': setNetworks(await invoke<DockerNetwork[]>('docker_list_networks')); break;
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => { refresh(); }, [refresh]);

  const containerAction = async (id: string, action: 'start' | 'stop' | 'restart' | 'remove') => {
    try {
      await invoke('docker_container_action', { containerId: id, action });
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  const viewLogs = async (id: string) => {
    setLogContainer(id);
    setLogsLoading(true);
    try {
      const l = await invoke<string>('docker_container_logs', { containerId: id, tail: 200 });
      setLogs(l);
      setTimeout(() => logRef.current?.scrollTo(0, logRef.current.scrollHeight), 50);
    } catch (e) {
      setLogs(`Error: ${e}`);
    } finally {
      setLogsLoading(false);
    }
  };

  const stateColor = (state: string) => {
    if (state === 'running') return 'var(--accent-green)';
    if (state === 'exited') return 'var(--accent-red)';
    if (state === 'paused') return 'var(--accent-yellow)';
    return 'var(--text-muted)';
  };

  const tabs: { id: ContainerTab; label: string; icon: React.ReactNode; count: number }[] = [
    { id: 'containers', label: 'Containers', icon: <Box size={14} />, count: containers.length },
    { id: 'images', label: 'Images', icon: <Image size={14} />, count: images.length },
    { id: 'volumes', label: 'Volumes', icon: <HardDrive size={14} />, count: volumes.length },
    { id: 'networks', label: 'Networks', icon: <Network size={14} />, count: networks.length },
  ];

  return (
    <div className="container-mgmt-layout">
      {/* Top bar */}
      <div className="container-topbar">
        <div className="container-tabs">
          {tabs.map(t => (
            <button
              key={t.id}
              className={`container-tab ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => { setActiveTab(t.id); setLogContainer(null); }}
            >
              {t.icon} {t.label}
              <span className="badge">{t.count}</span>
            </button>
          ))}
        </div>
        <div className="container-actions-bar">
          <div className="search-input-wrap">
            <Search size={12} />
            <input className="search-sm" placeholder="Filter..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <button className="btn btn-sm btn-secondary" onClick={refresh} disabled={loading}>
            <RefreshCw size={12} className={loading ? 'loading-spinner' : ''} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="container-error">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      {/* Main content */}
      <div className="container-main">
        <div className={`container-list-area ${logContainer ? 'with-logs' : ''}`}>
          {/* Containers */}
          {activeTab === 'containers' && (
            <table className="container-table">
              <thead>
                <tr>
                  <th>Name</th><th>Image</th><th>State</th><th>Status</th><th>Ports</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {containers.filter(c => !search || c.name.includes(search) || c.image.includes(search)).map(c => (
                  <tr key={c.id}>
                    <td className="container-name">{c.name}</td>
                    <td className="text-muted">{c.image}</td>
                    <td><span className="state-dot" style={{ background: stateColor(c.state) }} />{c.state}</td>
                    <td className="text-muted">{c.status}</td>
                    <td className="text-muted mono">{c.ports || '-'}</td>
                    <td className="container-cell-actions">
                      {c.state === 'running' ? (
                        <button className="btn-icon-sm" onClick={() => containerAction(c.id, 'stop')} title="Stop"><Square size={12} /></button>
                      ) : (
                        <button className="btn-icon-sm success" onClick={() => containerAction(c.id, 'start')} title="Start"><Play size={12} /></button>
                      )}
                      <button className="btn-icon-sm" onClick={() => containerAction(c.id, 'restart')} title="Restart"><RotateCcw size={12} /></button>
                      <button className="btn-icon-sm" onClick={() => viewLogs(c.id)} title="Logs"><Terminal size={12} /></button>
                      <button className="btn-icon-sm danger" onClick={() => {
                        if (confirm(`Remove container ${c.name}?`)) containerAction(c.id, 'remove');
                      }} title="Remove"><Trash2 size={12} /></button>
                    </td>
                  </tr>
                ))}
                {containers.length === 0 && !loading && (
                  <tr><td colSpan={6} className="empty-text">No containers found. Is Docker running?</td></tr>
                )}
              </tbody>
            </table>
          )}

          {/* Images */}
          {activeTab === 'images' && (
            <table className="container-table">
              <thead>
                <tr><th>Repository</th><th>Tag</th><th>ID</th><th>Size</th><th>Created</th></tr>
              </thead>
              <tbody>
                {images.filter(i => !search || i.repository.includes(search)).map(i => (
                  <tr key={i.id}>
                    <td>{i.repository}</td>
                    <td><span className="tag-badge">{i.tag}</span></td>
                    <td className="text-muted mono">{i.id.slice(0, 12)}</td>
                    <td className="text-muted">{i.size}</td>
                    <td className="text-muted">{i.created}</td>
                  </tr>
                ))}
                {images.length === 0 && !loading && (
                  <tr><td colSpan={5} className="empty-text">No images found</td></tr>
                )}
              </tbody>
            </table>
          )}

          {/* Volumes */}
          {activeTab === 'volumes' && (
            <table className="container-table">
              <thead>
                <tr><th>Name</th><th>Driver</th><th>Mount Point</th></tr>
              </thead>
              <tbody>
                {volumes.filter(v => !search || v.name.includes(search)).map(v => (
                  <tr key={v.name}>
                    <td>{v.name}</td>
                    <td>{v.driver}</td>
                    <td className="text-muted mono">{v.mountpoint}</td>
                  </tr>
                ))}
                {volumes.length === 0 && !loading && (
                  <tr><td colSpan={3} className="empty-text">No volumes found</td></tr>
                )}
              </tbody>
            </table>
          )}

          {/* Networks */}
          {activeTab === 'networks' && (
            <table className="container-table">
              <thead>
                <tr><th>Name</th><th>ID</th><th>Driver</th><th>Scope</th></tr>
              </thead>
              <tbody>
                {networks.filter(n => !search || n.name.includes(search)).map(n => (
                  <tr key={n.id}>
                    <td>{n.name}</td>
                    <td className="text-muted mono">{n.id.slice(0, 12)}</td>
                    <td>{n.driver}</td>
                    <td className="text-muted">{n.scope}</td>
                  </tr>
                ))}
                {networks.length === 0 && !loading && (
                  <tr><td colSpan={4} className="empty-text">No networks found</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Log viewer */}
        {logContainer && (
          <div className="container-logs-panel">
            <div className="log-panel-header">
              <Terminal size={14} />
              <span>Logs: {containers.find(c => c.id === logContainer)?.name || logContainer.slice(0, 12)}</span>
              <button className="btn-icon-sm" onClick={() => viewLogs(logContainer)} title="Refresh logs"><RefreshCw size={12} /></button>
              <button className="btn-icon-sm" onClick={() => setLogContainer(null)} title="Close">×</button>
            </div>
            {logsLoading ? (
              <div className="log-loading"><Loader2 size={16} className="loading-spinner" /> Loading logs...</div>
            ) : (
              <pre className="log-content" ref={logRef}>{logs || 'No logs available'}</pre>
            )}
          </div>
        )}
      </div>

      {loading && <div className="container-loading"><Loader2 size={20} className="loading-spinner" /></div>}
    </div>
  );
};
