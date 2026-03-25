import type { ServerInfo } from '../../types';

function formatNumber(val: unknown): string {
  const n = Number(val);
  if (isNaN(n)) return String(val ?? '—');
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toLocaleString();
}

function formatUptime(seconds: unknown): string {
  const s = Number(seconds);
  if (isNaN(s)) return String(seconds ?? '—');
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

function formatBytes(val: unknown): string {
  const b = Number(val);
  if (isNaN(b)) return String(val ?? '—');
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
  return b + ' B';
}

interface DbStats {
  name: string;
  collections: number;
  objects: number;
  data_size: number;
  storage_size: number;
  indexes: number;
  index_size: number;
}

interface ReplicaMember {
  name: string;
  state: number;
  state_str: string;
}

export function MongoDashboard({ data }: { data: ServerInfo }) {
  const dbStats = (data.database_stats ?? []) as DbStats[];
  const replicaMembers = (data.replica_members ?? []) as ReplicaMember[];

  return (
    <div className="dashboard-panel">
      <div className="dashboard-header">
        <div className="dashboard-header-left">
          <div className="db-icon" style={{ background: 'linear-gradient(135deg, #4DB33D, #3FA037)' }}>Mo</div>
          <div>
            <h2>MongoDB</h2>
            <div className="subtitle">
              Version {String(data.version ?? 'Unknown')} · {String(data.storage_engine ?? 'WiredTiger')}
            </div>
          </div>
        </div>
        <div className="dashboard-status-badge green">
          <span className="health-dot green" /> Connected
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="dash-card">
          <div className="card-label">Uptime</div>
          <div className="card-value sm">{formatUptime(data.uptime_seconds)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Current Connections</div>
          <div className="card-value">{formatNumber(data.current_connections)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Available Connections</div>
          <div className="card-value">{formatNumber(data.available_connections)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Total Created</div>
          <div className="card-value">{formatNumber(data.total_connections_created)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Resident Memory</div>
          <div className="card-value sm">{formatNumber(data.mem_resident_mb)} MB</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Virtual Memory</div>
          <div className="card-value sm">{formatNumber(data.mem_virtual_mb)} MB</div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">⚙️</span> Operations Counters</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Inserts</div>
            <div className="card-value">{formatNumber(data.ops_insert)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Queries</div>
            <div className="card-value">{formatNumber(data.ops_query)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Updates</div>
            <div className="card-value">{formatNumber(data.ops_update)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Deletes</div>
            <div className="card-value">{formatNumber(data.ops_delete)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Commands</div>
            <div className="card-value">{formatNumber(data.ops_command)}</div>
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">📡</span> Network</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Bytes In</div>
            <div className="card-value sm">{formatBytes(data.net_bytes_in)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Bytes Out</div>
            <div className="card-value sm">{formatBytes(data.net_bytes_out)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Requests</div>
            <div className="card-value">{formatNumber(data.net_requests)}</div>
          </div>
        </div>
      </div>

      {data.replica_set != null && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">🔄</span> Replica Set: {String(data.replica_set)}</div>
          {replicaMembers.length > 0 && (
            <div className="dash-table-wrapper">
              <table className="dash-table">
                <thead><tr><th>Member</th><th>State</th><th>Role</th></tr></thead>
                <tbody>
                  {replicaMembers.map((m) => (
                    <tr key={m.name}>
                      <td>{m.name}</td>
                      <td>{m.state}</td>
                      <td><span className={`tag ${m.state_str === 'PRIMARY' ? 'green' : 'blue'}`}>{m.state_str}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {dbStats.length > 0 && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">💾</span> Database Statistics</div>
          <div className="dash-table-wrapper">
            <table className="dash-table">
              <thead>
                <tr><th>Database</th><th>Collections</th><th>Objects</th><th>Data Size</th><th>Storage</th><th>Indexes</th><th>Index Size</th></tr>
              </thead>
              <tbody>
                {dbStats.map((d) => (
                  <tr key={d.name}>
                    <td>{d.name}</td>
                    <td>{d.collections}</td>
                    <td>{formatNumber(d.objects)}</td>
                    <td>{formatBytes(d.data_size)}</td>
                    <td>{formatBytes(d.storage_size)}</td>
                    <td>{d.indexes}</td>
                    <td>{formatBytes(d.index_size)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
