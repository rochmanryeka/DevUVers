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
  if (b >= 1099511627776) return (b / 1099511627776).toFixed(2) + ' TB';
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
  return b + ' B';
}

interface IndexInfo {
  index: string;
  health: string;
  status: string;
  docs_count: string;
  docs_deleted: string;
  store_size: string;
  pri_shards: string;
  rep_shards: string;
}

interface NodeInfo {
  name: string;
  ip: string;
  heap_percent: string;
  ram_percent: string;
  cpu: string;
  load_1m: string;
  load_5m: string;
  load_15m: string;
  role: string;
  master: string;
}

function healthColor(status: unknown): string {
  const s = String(status).toLowerCase();
  if (s === 'green') return 'green';
  if (s === 'yellow') return 'yellow';
  return 'red';
}

export function ElasticsearchDashboard({ data }: { data: ServerInfo }) {
  const indices = (data.indices ?? []) as IndexInfo[];
  const nodes = (data.nodes ?? []) as NodeInfo[];
  const status = String(data.status ?? 'unknown').toLowerCase();
  const shardsPercent = Number(data.active_shards_percent ?? 0);

  const heapUsed = Number(data.jvm_heap_used_bytes ?? 0);
  const heapMax = Number(data.jvm_heap_max_bytes ?? 1);
  const heapPercent = heapMax > 0 ? (heapUsed / heapMax) * 100 : 0;

  const fsTotal = Number(data.fs_total_bytes ?? 0);
  const fsAvail = Number(data.fs_available_bytes ?? 0);
  const fsUsedPercent = fsTotal > 0 ? ((fsTotal - fsAvail) / fsTotal) * 100 : 0;

  const memUsedPercent = Number(data.os_mem_used_percent ?? 0);

  return (
    <div className="dashboard-panel">
      <div className="dashboard-header">
        <div className="dashboard-header-left">
          <div className="db-icon" style={{ background: 'linear-gradient(135deg, #FEC514, #F0A500)' }}>Es</div>
          <div>
            <h2>Elasticsearch</h2>
            <div className="subtitle">Cluster: {String(data.cluster_name ?? 'Unknown')}</div>
          </div>
        </div>
        <div className={`dashboard-status-badge ${healthColor(status)}`}>
          <span className={`health-dot ${healthColor(status)}`} /> {status.toUpperCase()}
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="dash-card">
          <div className="card-label">Nodes</div>
          <div className="card-value">{formatNumber(data.number_of_nodes)}</div>
          <div className="card-sub">{formatNumber(data.number_of_data_nodes)} data nodes</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Indices</div>
          <div className="card-value">{formatNumber(data.indices_count)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Total Documents</div>
          <div className="card-value">{formatNumber(data.total_docs)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Store Size</div>
          <div className="card-value sm">{formatBytes(data.total_store_size_bytes)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Total Segments</div>
          <div className="card-value">{formatNumber(data.total_segments)}</div>
        </div>
        <div className="dash-card">
          <div className="card-label">Segment Memory</div>
          <div className="card-value sm">{formatBytes(data.total_memory_bytes)}</div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">🔶</span> Shards</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">Active Primary</div>
            <div className="card-value">{formatNumber(data.active_primary_shards)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Active Total</div>
            <div className="card-value">{formatNumber(data.active_shards)}</div>
          </div>
          <div className="dash-card">
            <div className="card-label">Relocating</div>
            <div className="card-value" style={{ color: Number(data.relocating_shards) > 0 ? 'var(--accent-yellow)' : undefined }}>
              {formatNumber(data.relocating_shards)}
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">Initializing</div>
            <div className="card-value" style={{ color: Number(data.initializing_shards) > 0 ? 'var(--accent-yellow)' : undefined }}>
              {formatNumber(data.initializing_shards)}
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">Unassigned</div>
            <div className="card-value" style={{ color: Number(data.unassigned_shards) > 0 ? 'var(--accent-red)' : 'var(--accent-green)' }}>
              {formatNumber(data.unassigned_shards)}
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">Active Shards %</div>
            <div className="card-value" style={{ color: shardsPercent === 100 ? 'var(--accent-green)' : 'var(--accent-yellow)' }}>
              {shardsPercent.toFixed(1)}%
            </div>
            <div className="dash-progress-bar">
              <div className={`fill ${shardsPercent === 100 ? 'green' : 'yellow'}`} style={{ width: `${shardsPercent}%` }} />
            </div>
          </div>
        </div>
      </div>

      <div className="dash-section">
        <div className="dash-section-title"><span className="section-icon">🖥️</span> Resource Usage</div>
        <div className="dashboard-grid">
          <div className="dash-card">
            <div className="card-label">JVM Heap ({heapPercent.toFixed(0)}%)</div>
            <div className="card-value sm">{formatBytes(heapUsed)} / {formatBytes(heapMax)}</div>
            <div className="dash-progress-bar">
              <div className={`fill ${heapPercent < 75 ? 'green' : heapPercent < 90 ? 'yellow' : 'red'}`} style={{ width: `${heapPercent}%` }} />
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">OS Memory ({memUsedPercent.toFixed(0)}%)</div>
            <div className="card-value sm">{formatBytes(data.os_mem_used_bytes)} / {formatBytes(data.os_mem_total_bytes)}</div>
            <div className="dash-progress-bar">
              <div className={`fill ${memUsedPercent < 75 ? 'green' : memUsedPercent < 90 ? 'yellow' : 'red'}`} style={{ width: `${memUsedPercent}%` }} />
            </div>
          </div>
          <div className="dash-card">
            <div className="card-label">Disk ({fsUsedPercent.toFixed(0)}% used)</div>
            <div className="card-value sm">{formatBytes(fsAvail)} free / {formatBytes(fsTotal)}</div>
            <div className="dash-progress-bar">
              <div className={`fill ${fsUsedPercent < 75 ? 'green' : fsUsedPercent < 90 ? 'yellow' : 'red'}`} style={{ width: `${fsUsedPercent}%` }} />
            </div>
          </div>
        </div>
      </div>

      {nodes.length > 0 && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">🖧</span> Nodes</div>
          <div className="dash-table-wrapper">
            <table className="dash-table">
              <thead>
                <tr><th>Name</th><th>IP</th><th>Role</th><th>Heap%</th><th>RAM%</th><th>CPU</th><th>Load 1m</th><th>Master</th></tr>
              </thead>
              <tbody>
                {nodes.map((n) => (
                  <tr key={String(n.name)}>
                    <td>{String(n.name)}</td>
                    <td style={{ fontFamily: 'monospace' }}>{String(n.ip)}</td>
                    <td><span className="tag blue">{String(n.role)}</span></td>
                    <td>{String(n.heap_percent)}%</td>
                    <td>{String(n.ram_percent)}%</td>
                    <td>{String(n.cpu)}%</td>
                    <td>{String(n.load_1m)}</td>
                    <td>{String(n.master) === '*' ? <span className="tag green">YES</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {indices.length > 0 && (
        <div className="dash-section">
          <div className="dash-section-title"><span className="section-icon">📚</span> Indices ({indices.length})</div>
          <div className="dash-table-wrapper" style={{ maxHeight: 400, overflow: 'auto' }}>
            <table className="dash-table">
              <thead>
                <tr><th>Index</th><th>Health</th><th>Status</th><th>Docs</th><th>Deleted</th><th>Size</th><th>Primary</th><th>Replicas</th></tr>
              </thead>
              <tbody>
                {indices.map((idx) => (
                  <tr key={String(idx.index)}>
                    <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(idx.index)}</td>
                    <td><span className={`health-dot ${healthColor(idx.health)}`} />{String(idx.health)}</td>
                    <td><span className={`tag ${String(idx.status) === 'open' ? 'green' : 'yellow'}`}>{String(idx.status)}</span></td>
                    <td>{formatNumber(idx.docs_count)}</td>
                    <td>{formatNumber(idx.docs_deleted)}</td>
                    <td>{String(idx.store_size)}</td>
                    <td>{String(idx.pri_shards)}</td>
                    <td>{String(idx.rep_shards)}</td>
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
