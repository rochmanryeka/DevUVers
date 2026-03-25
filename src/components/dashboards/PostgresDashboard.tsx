import type { ServerInfo } from '../../types';

function formatNumber(val: unknown): string {
  const n = Number(val);
  if (isNaN(n)) return String(val ?? '—');
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toLocaleString();
}

function formatBytes(val: unknown): string {
  const b = Number(val);
  if (isNaN(b)) return String(val ?? '—');
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
  return b + ' B';
}

interface TableInfo {
  table: string;
  total_size: string;
  live_rows: string;
  dead_rows: string;
}

interface RunningQuery {
  pid: string;
  state: string;
  query: string;
  duration_sec: string;
}

interface DbSize {
  name: string;
  size_bytes: string;
}

export function PostgresDashboard({ data }: { data: ServerInfo }) {
  const cacheHit = Number(data.cache_hit_ratio ?? 0);
  const topTables = (data.top_tables ?? []) as TableInfo[];
  const runningQueries = (data.running_queries ?? []) as RunningQuery[];
  const dbSizes = (data.database_sizes ?? []) as DbSize[];

  return (
    <div className="dashboard-panel">
      <div className="dashboard-header">
        <div className="dashboard-header-left">
          <div className="db-icon" style={{ background: 'linear-gradient(135deg, #336791, #5a8fbb)' }}>Pg</div>
          <div>
            <h2>PostgreSQL</h2>
            <div className="subtitle" style={{ maxWidth: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {String(data.version ?? 'Unknown').slice(0, 60)}
            </div>
          </div>
        </div>
        <div className="dashboard-status-badge green">
          <span className="health-dot green" /> Connected
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="dash-card">
          <div className="card-label">Active Connections</div>
          <div className="card-value">{formatNumber(data.active_connections)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Total Connections</div>
          <div className="card-value">{formatNumber(data.total_connections)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Max Connections</div>
          <div className="card-value">{formatNumber(data.max_connections)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Cache Hit Ratio</div>
          <div className="card-value" style={{ color: cacheHit >= 95 ? 'var(--accent-green)' : cacheHit >= 80 ? 'var(--accent-yellow)' : 'var(--accent-red)' }}>
            {cacheHit.toFixed(1)}%
          </div>
          <div className="dash-progress-bar">
            <div className={`fill ${cacheHit >= 95 ? 'green' : cacheHit >= 80 ? 'yellow' : 'red'}`} style={{ width: `${cacheHit}%` }} />
          </div>
        </div>
        <div className="dash-card">
          <div className="card-label">Replication Slots</div>
          <div className="card-value">{formatNumber(data.replication_slots)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Deadlocks</div>
          <div className="card-value" style={{ color: Number(data.deadlocks) > 0 ? 'var(--accent-red)' : undefined }}>
            {formatNumber(data.deadlocks)}
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">📈</span> Transaction Statistics</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Commits</div>
            <div className="card-value">{formatNumber(data.total_commits)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rollbacks</div>
            <div className="card-value" style={{ color: Number(data.total_rollbacks) > 0 ? 'var(--accent-yellow)' : undefined }}>{formatNumber(data.total_rollbacks)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rows Returned</div>
            <div className="card-value">{formatNumber(data.rows_returned)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rows Fetched</div>
            <div className="card-value">{formatNumber(data.rows_fetched)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rows Inserted</div>
            <div className="card-value">{formatNumber(data.rows_inserted)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rows Updated</div>
            <div className="card-value">{formatNumber(data.rows_updated)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Rows Deleted</div>
            <div className="card-value">{formatNumber(data.rows_deleted)}</div>
          </div>
        </div>
      </div>

      {dbSizes.length > 0 && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">💾</span> Database Sizes</div>
          <div className="dash-table-wrapper">
            <table className="dash-table">
              <thead><tr><th>Database</th><th>Size</th></tr></thead>
              <tbody>
                {dbSizes.map((d) => (
                  <tr key={d.name}><td>{d.name}</td><td>{formatBytes(d.size_bytes)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {topTables.length > 0 && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">📋</span> Top Tables by Size</div>
          <div className="dash-table-wrapper">
            <table className="dash-table">
              <thead><tr><th>Table</th><th>Size</th><th>Live Rows</th><th>Dead Rows</th></tr></thead>
              <tbody>
                {topTables.map((t) => (
                  <tr key={t.table}>
                    <td>{t.table}</td>
                    <td>{formatBytes(t.total_size)}</td>
                    <td>{formatNumber(t.live_rows)}</td>
                    <td style={{ color: Number(t.dead_rows) > 10000 ? 'var(--accent-yellow)' : undefined }}>{formatNumber(t.dead_rows)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {runningQueries.length > 0 && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">⚡</span> Running Queries</div>
          <div className="dash-table-wrapper">
            <table className="dash-table">
              <thead><tr><th>PID</th><th>State</th><th>Duration</th><th>Query</th></tr></thead>
              <tbody>
                {runningQueries.map((q) => (
                  <tr key={q.pid}>
                    <td>{q.pid}</td>
                    <td><span className={`tag ${q.state === 'active' ? 'green' : 'yellow'}`}>{q.state}</span></td>
                    <td>{q.duration_sec}s</td>
                    <td style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.query}</td>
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
