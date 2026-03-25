import React, { useEffect } from 'react';
import { useAppStore } from '../store';
import { Clock, CheckCircle, XCircle, Trash2 } from 'lucide-react';

export const History: React.FC = () => {
  const { history, activeConnectionId, fetchHistory, clearHistory } = useAppStore();

  useEffect(() => {
    fetchHistory(activeConnectionId || undefined);
  }, [activeConnectionId]);

  return (
    <div className="history-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h3 style={{ fontSize: 16, color: 'var(--text-primary)' }}>Query History</h3>
        {history.length > 0 && (
          <button className="btn btn-sm btn-secondary" onClick={clearHistory}>
            <Trash2 size={12} /> Clear
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="empty-state" style={{ minHeight: 200 }}>
          <div className="icon">📜</div>
          <div className="message">No query history yet</div>
        </div>
      ) : (
        history.map((entry) => (
          <div key={entry.id} className="history-item">
            <div className="query-text">{entry.query}</div>
            <div className="meta">
              <span>
                {entry.success ? (
                  <CheckCircle size={12} style={{ color: 'var(--accent-green)', verticalAlign: 'middle', marginRight: 4 }} />
                ) : (
                  <XCircle size={12} style={{ color: 'var(--accent-red)', verticalAlign: 'middle', marginRight: 4 }} />
                )}
                <span className={entry.success ? 'success' : 'error'}>
                  {entry.success ? 'Success' : 'Failed'}
                </span>
              </span>
              <span>
                <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                {entry.execution_time_ms}ms
              </span>
              <span>{entry.row_count} rows</span>
              <span>{new Date(entry.executed_at).toLocaleString()}</span>
            </div>
            {entry.error && (
              <div className="error-message" style={{ marginTop: 8 }}>
                {entry.error}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
};
