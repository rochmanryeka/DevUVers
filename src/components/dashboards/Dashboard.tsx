import { useEffect } from 'react';
import { useAppStore } from '../../store';
import { MysqlDashboard } from './MysqlDashboard';
import { PostgresDashboard } from './PostgresDashboard';
import { MongoDashboard } from './MongoDashboard';
import { RedisDashboard } from './RedisDashboard';
import { ElasticsearchDashboard } from './ElasticsearchDashboard';

export function Dashboard() {
  const {
    activeConnectionId,
    connections,
    serverInfo,
    serverInfoLoading,
    serverInfoError,
    fetchServerInfo,
  } = useAppStore();

  const conn = connections.find((c) => c.id === activeConnectionId);

  useEffect(() => {
    if (activeConnectionId) {
      fetchServerInfo(activeConnectionId);
    }
  }, [activeConnectionId]);

  if (!conn || !activeConnectionId) {
    return (
      <div className="empty-state">
        <div className="icon">📊</div>
        <div className="message">Select a connection to view dashboard</div>
      </div>
    );
  }

  if (serverInfoLoading) {
    return (
      <div className="dashboard-loading">
        <div className="loading-spinner" />
        <div>Loading {conn.db_type} server info...</div>
      </div>
    );
  }

  if (serverInfoError) {
    return (
      <div style={{ padding: 16 }}>
        <div className="error-message">{serverInfoError}</div>
        <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => fetchServerInfo(activeConnectionId)}>
          Retry
        </button>
      </div>
    );
  }

  if (!serverInfo) {
    return (
      <div className="empty-state">
        <div className="icon">📊</div>
        <div className="message">No data available</div>
      </div>
    );
  }

  switch (conn.db_type) {
    case 'mysql':
      return <MysqlDashboard data={serverInfo} />;
    case 'postgres':
      return <PostgresDashboard data={serverInfo} />;
    case 'mongodb':
      return <MongoDashboard data={serverInfo} />;
    case 'redis':
      return <RedisDashboard data={serverInfo} />;
    case 'elasticsearch':
      return <ElasticsearchDashboard data={serverInfo} />;
    default:
      return <div className="empty-state"><div className="message">Unsupported database type</div></div>;
  }
}
