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

export function MysqlDashboard({ data }: { data: ServerInfo }) {
  const totalPages = Number(data.innodb_buffer_pool_pages_total ?? 0);
  const freePages = Number(data.innodb_buffer_pool_pages_free ?? 0);
  const usedPercent = totalPages > 0 ? ((totalPages - freePages) / totalPages) * 100 : 0;

  return (
    <div className="dashboard-panel">
      <div className="dashboard-header">
        <div className="dashboard-header-left">
          <div className="db-icon" style={{ background: 'linear-gradient(135deg, #00758f, #00b8d4)' }}>My</div>
          <div>
            <h2>MySQL Server</h2>
            <div className="subtitle">Version {String(data.version ?? 'Unknown')}</div>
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
          <div className="card-label">Threads Connected</div>
          <div className="card-value">{formatNumber(data.threads_connected)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Total Queries</div>
          <div className="card-value">{formatNumber(data.total_queries)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Slow Queries</div>
          <div className="card-value" style={{ color: Number(data.slow_queries) > 0 ? 'var(--accent-yellow)' : undefined }}>{formatNumber(data.slow_queries)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Active Processes</div>
          <div className="card-value">{formatNumber(data.active_processes)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Open Tables</div>
          <div className="card-value">{formatNumber(data.open_tables)}</div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">🔌</span> Connections</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Total Connections</div>
            <div className="card-value">{formatNumber(data.total_connections)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Aborted Connections</div>
            <div className="card-value" style={{ color: Number(data.aborted_connections) > 0 ? 'var(--accent-red)' : undefined }}>{formatNumber(data.aborted_connections)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Query Cache Hits</div>
            <div className="card-value">{formatNumber(data.query_cache_hits)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Full Table Scans</div>
            <div className="card-value" style={{ color: Number(data.full_table_scans) > 100000 ? 'var(--accent-yellow)' : undefined }}>{formatNumber(data.full_table_scans)}</div>
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">💾</span> InnoDB Engine</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Rows Read</div>
            <div className="card-value">{formatNumber(data.innodb_rows_read)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rows Inserted</div>
            <div className="card-value">{formatNumber(data.innodb_rows_inserted)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Buffer Pool Reads</div>
            <div className="card-value">{formatNumber(data.innodb_buffer_pool_reads)}</div>
          </div>
        </div>
        <div className="dash-card" style={{ marginTop: 8 }}>
          <div className="card-label">Buffer Pool Usage ({usedPercent.toFixed(1)}%)</div>
          <div className="card-sub">{formatNumber(totalPages - freePages)} / {formatNumber(totalPages)} pages</div>
          <div className="dash-progress-bar">
            <div className="fill" style={{ width: `${usedPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">📊</span> Network</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Bytes Received</div>
            <div className="card-value sm">{formatBytes(data.bytes_received)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Bytes Sent</div>
            <div className="card-value sm">{formatBytes(data.bytes_sent)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
