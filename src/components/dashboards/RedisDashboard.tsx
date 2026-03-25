import type { ServerInfo } from '../../types';

function formatNumber(val: unknown): string {
  const n = Number(val);
  if (isNaN(n)) return String(val ?? '—');
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toLocaleString();
}

function formatUptime(val: unknown): string {
  const s = Number(val);
  if (isNaN(s)) return String(val ?? '—');
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

function v(data: ServerInfo, key: string): string {
  return String(data[`_${key}`] ?? data[key] ?? '—');
}

export function RedisDashboard({ data }: { data: ServerInfo }) {
  const hits = Number(v(data, 'keyspace_hits'));
  const misses = Number(v(data, 'keyspace_misses'));
  const hitRate = (hits + misses > 0) ? (hits / (hits + misses) * 100) : 0;
  const fragRatio = Number(v(data, 'mem_fragmentation_ratio'));
  const role = v(data, 'role');

  return (
    <div className="dashboard-panel">
      <div className="dashboard-header">
        <div className="dashboard-header-left">
          <div className="db-icon" style={{ background: 'linear-gradient(135deg, #DC382D, #FF5544)' }}>Re</div>
          <div>
            <h2>Redis Server</h2>
            <div className="subtitle">Version {v(data, 'version')} · Role: {role}</div>
          </div>
        </div>
        <div className={`dashboard-status-badge ${role === 'master' ? 'green' : 'blue'}`}>
          <span className={`health-dot ${role === 'master' ? 'green' : 'yellow'}`} /> {role.toUpperCase()}
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="dash-card">
          <div className="card-label">Uptime</div>
          <div className="card-value sm">{formatUptime(v(data, 'uptime_seconds'))}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Connected Clients</div>
          <div className="card-value">{formatNumber(v(data, 'connected_clients'))}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Blocked Clients</div>
          <div className="card-value" style={{ color: Number(v(data, 'blocked_clients')) > 0 ? 'var(--accent-yellow)' : undefined }}>
            {formatNumber(v(data, 'blocked_clients'))}
          </div>
        </div>
        <div className="dash-card">
          <div className="card-label">Ops / sec</div>
          <div className="card-value">{formatNumber(v(data, 'ops_per_sec'))}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">DB Size (keys)</div>
          <div className="card-value">{formatNumber(v(data, 'dbsize'))}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Connected Slaves</div>
          <div className="card-value">{formatNumber(v(data, 'connected_slaves'))}</div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">💾</span> Memory</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Used Memory</div>
            <div className="card-value sm">{v(data, 'used_memory')}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Peak Memory</div>
            <div className="card-value sm">{v(data, 'peak_memory')}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Max Memory</div>
            <div className="card-value sm">{v(data, 'max_memory')}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Fragmentation Ratio</div>
            <div className="card-value" style={{ color: fragRatio > 1.5 ? 'var(--accent-yellow)' : fragRatio > 2 ? 'var(--accent-red)' : 'var(--accent-green)' }}>
              {fragRatio.toFixed(2)}
            </div>
            <div className="card-sub">{fragRatio < 1.5 ? 'Healthy' : fragRatio < 2 ? 'Moderate' : 'High fragmentation'}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Eviction Policy</div>
            <div className="card-value sm">{v(data, 'eviction_policy')}</div>
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">📊</span> Throughput</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Total Commands</div>
            <div className="card-value">{formatNumber(v(data, 'total_commands'))}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Total Connections</div>
            <div className="card-value">{formatNumber(v(data, 'total_connections'))}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Keyspace Hit Rate</div>
            <div className="card-value" style={{ color: hitRate >= 90 ? 'var(--accent-green)' : hitRate >= 70 ? 'var(--accent-yellow)' : 'var(--accent-red)' }}>
              {hitRate.toFixed(1)}%
            </div>
            <div className="dash-progress-bar">
              <div className={`fill ${hitRate >= 90 ? 'green' : hitRate >= 70 ? 'yellow' : 'red'}`} style={{ width: `${hitRate}%` }} />
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">Evicted Keys</div>
            <div className="card-value" style={{ color: Number(v(data, 'evicted_keys')) > 0 ? 'var(--accent-red)' : undefined }}>
              {formatNumber(v(data, 'evicted_keys'))}
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">Expired Keys</div>
            <div className="card-value">{formatNumber(v(data, 'expired_keys'))}</div>
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">💿</span> Persistence</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">RDB Last Save</div>
            <div className="card-value sm">{v(data, 'rdb_last_save')}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">AOF Enabled</div>
            <div className="card-value sm">
              <span className={`tag ${v(data, 'aof_enabled') === '1' ? 'green' : 'yellow'}`}>
                {v(data, 'aof_enabled') === '1' ? 'YES' : 'NO'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
