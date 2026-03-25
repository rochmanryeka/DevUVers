import React, { useEffect } from 'react';
import { useAppStore } from '../store';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';

export const Metrics: React.FC = () => {
  const { metrics, activeConnectionId, fetchMetrics, connections } = useAppStore();

  useEffect(() => {
    fetchMetrics(activeConnectionId || undefined);
  }, [activeConnectionId]);

  const getConnectionName = (id: string) => {
    return connections.find((c) => c.id === id)?.name || id.slice(0, 8);
  };

  const totalQueries = metrics.reduce((sum, m) => sum + m.total_queries, 0);
  const totalSuccess = metrics.reduce((sum, m) => sum + m.successful_queries, 0);
  const totalFailed = metrics.reduce((sum, m) => sum + m.failed_queries, 0);
  const avgTime = metrics.length > 0
    ? metrics.reduce((sum, m) => sum + m.avg_execution_time_ms, 0) / metrics.length
    : 0;
  const totalRows = metrics.reduce((sum, m) => sum + m.total_rows_returned, 0);

  const chartData = metrics.map((m) => ({
    name: getConnectionName(m.connection_id),
    queries: m.total_queries,
    success: m.successful_queries,
    failed: m.failed_queries,
    avgTime: Math.round(m.avg_execution_time_ms),
  }));

  return (
    <div className="metrics-panel">
      <h3 style={{ fontSize: 16, color: 'var(--text-primary)', marginBottom: 16 }}>Metrics Overview</h3>

      <div className="metrics-grid">
        <div className="metric-card">
          <div className="label">Total Queries</div>
          <div className="value">{totalQueries}</div>
        </div>
        <div className="metric-card">
          <div className="label">Successful</div>
          <div className="value success">{totalSuccess}</div>
        </div>
        <div className="metric-card">
          <div className="label">Failed</div>
          <div className="value error">{totalFailed}</div>
        </div>
        <div className="metric-card">
          <div className="label">Avg Execution Time</div>
          <div className="value">{avgTime.toFixed(1)}ms</div>
        </div>
        <div className="metric-card">
          <div className="label">Total Rows Returned</div>
          <div className="value">{totalRows.toLocaleString()}</div>
        </div>
        <div className="metric-card">
          <div className="label">Active Connections</div>
          <div className="value">{metrics.length}</div>
        </div>
      </div>

      {chartData.length > 0 && (
        <>
          <h4 style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 12 }}>Queries per Connection</h4>
          <div style={{ background: 'var(--bg-secondary)', borderRadius: 8, padding: 16, height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#313244" />
                <XAxis dataKey="name" stroke="#6c7086" fontSize={11} />
                <YAxis stroke="#6c7086" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    background: '#1e1e2e',
                    border: '1px solid #313244',
                    borderRadius: 6,
                    color: '#cdd6f4',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="success" fill="#a6e3a1" name="Successful" radius={[4, 4, 0, 0]} />
                <Bar dataKey="failed" fill="#f38ba8" name="Failed" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      {metrics.length === 0 && (
        <div className="empty-state" style={{ minHeight: 200 }}>
          <div className="icon">📈</div>
          <div className="message">No metrics data yet. Execute some queries first.</div>
        </div>
      )}
    </div>
  );
};
