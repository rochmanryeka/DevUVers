import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useAppStore } from '../store';
import { Send, Loader2, Bookmark, Database, Sparkles, Copy, Check, X, ArrowRight, Play } from 'lucide-react';import { DataTable } from './DataTable';
import { invoke } from '@tauri-apps/api/core';

const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL',
  'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'ON', 'AS',
  'DISTINCT', 'ALL', 'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE',
  'DROP', 'ALTER', 'ADD', 'COLUMN', 'INDEX', 'PRIMARY', 'KEY', 'UNIQUE',
  'DEFAULT', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'IFNULL',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'LIKE', 'BETWEEN', 'EXISTS',
  'UNION', 'INTERSECT', 'EXCEPT', 'WITH', 'RETURNING', 'TRUE', 'FALSE',
  'DESC', 'ASC', 'NULLS', 'FIRST', 'LAST', 'SHOW', 'USE', 'DESCRIBE',
  'EXPLAIN', 'ANALYZE', 'VACUUM', 'TRUNCATE', 'COMMIT', 'ROLLBACK',
];

type AcType = 'keyword' | 'database' | 'table' | 'column';
interface AcItem { label: string; type: AcType; }
interface AcState {
  visible: boolean;
  items: AcItem[];
  idx: number;
  wordStart: number;
  x: number;
  y: number;
}

const EMPTY_AC: AcState = { visible: false, items: [], idx: 0, wordStart: 0, x: 0, y: 0 };

/** Estimate viewport coordinates of caret in a textarea */
function caretCoords(ta: HTMLTextAreaElement, pos: number) {
  const rect = ta.getBoundingClientRect();
  const cs = window.getComputedStyle(ta);
  const lh = parseFloat(cs.lineHeight) || 20;
  const pt = parseFloat(cs.paddingTop) || 14;
  const pl = parseFloat(cs.paddingLeft) || 16;
  const cw = parseFloat(cs.fontSize) * 0.6;

  const before = ta.value.substring(0, pos);
  const lines = before.split('\n');
  const lineNum = lines.length - 1;
  const col = lines[lineNum].length;

  const rawX = rect.left + pl + col * cw;
  const rawY = rect.top + pt + lineNum * lh - ta.scrollTop;

  return {
    x: Math.max(rect.left + 8, Math.min(rawX, rect.right - 250)),
    y: rawY + lh + 4, // position below current line
  };
}

type RequestTab = 'query' | 'info';
type ResponseTab = 'body' | 'raw';

export const QueryEditor: React.FC = () => {
  const {
    activeConnectionId,
    connections,
    databases,
    tables,
    schema,
    queryResult,
    queryLoading,
    queryError,
    executeQuery,
    fetchTables,
    activeQueryDatabase,
    setActiveQueryDatabase,
    saveQuery,
    groqApiKey,
  } = useAppStore();

  const [query, setQuery] = useState('SELECT 1');
  const [requestTab, setRequestTab] = useState<RequestTab>('query');
  const [responseTab, setResponseTab] = useState<ResponseTab>('body');
  const [ac, setAc] = useState<AcState>(EMPTY_AC);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [queryHeight, setQueryHeight] = useState(220);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const selectedItemRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ dragging: boolean; startY: number; startH: number }>({ dragging: false, startY: 0, startH: 220 });

  // AI panel state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const aiScrollRef = useRef<HTMLDivElement>(null);
  const aiInputRef = useRef<HTMLTextAreaElement>(null);

  const onSplitMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = { dragging: true, startY: e.clientY, startH: queryHeight };
    const onMove = (me: MouseEvent) => {
      if (!dragRef.current.dragging) return;
      const delta = me.clientY - dragRef.current.startY;
      setQueryHeight(_h => Math.min(600, Math.max(80, dragRef.current.startH + delta)));
    };
    const onUp = () => {
      dragRef.current.dragging = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeConnection = connections.find((c) => c.id === activeConnectionId);

  // Scroll selected item into view when navigating
  useEffect(() => {
    selectedItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [ac.idx]);

  // Close dropdown on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        e.target !== textareaRef.current
      ) {
        setAc(EMPTY_AC);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const getSuggestions = useCallback((word: string): AcItem[] => {
    const low = word.toLowerCase();
    const items: AcItem[] = [];

    // Tables first when a word is being typed (most useful match)
    tables
      .filter(t => t.toLowerCase().startsWith(low) && t.toLowerCase() !== low)
      .slice(0, 12)
      .forEach(t => items.push({ label: t, type: 'table' }));

    // Columns from the last-fetched schema
    schema?.columns
      .filter(c => c.name.toLowerCase().startsWith(low) && c.name.toLowerCase() !== low)
      .slice(0, 8)
      .forEach(c => items.push({ label: c.name, type: 'column' }));

    // Databases (only if they match the partial word, so they don't crowd out tables)
    databases
      .filter(d => d.toLowerCase().startsWith(low) && d.toLowerCase() !== low)
      .slice(0, 4)
      .forEach(d => items.push({ label: d, type: 'database' }));

    // SQL keywords
    SQL_KEYWORDS
      .filter(k => k.toLowerCase().startsWith(low) && k.toLowerCase() !== low)
      .slice(0, 6)
      .forEach(k => items.push({ label: k, type: 'keyword' }));

    return items.slice(0, 20);
  }, [databases, tables, schema]);

  // Forced autocomplete (Ctrl+Space) — shows all items filtered by current partial word
  const triggerAcForced = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const cursorPos = ta.selectionStart ?? 0;
    const m = ta.value.slice(0, cursorPos).match(/\w+$/);
    const word = m ? m[0] : '';
    const wordStart = cursorPos - word.length;
    const low = word.toLowerCase();

    const items: AcItem[] = [
      // Tables first (most useful)
      ...tables
        .filter(t => !word || t.toLowerCase().startsWith(low))
        .slice(0, 12)
        .map(t => ({ label: t, type: 'table' as AcType })),
      ...(schema?.columns
        .filter(c => !word || c.name.toLowerCase().startsWith(low))
        .slice(0, 8)
        .map(c => ({ label: c.name, type: 'column' as AcType })) ?? []),
      ...databases
        .filter(d => !word || d.toLowerCase().startsWith(low))
        .slice(0, 4)
        .map(d => ({ label: d, type: 'database' as AcType })),
      ...SQL_KEYWORDS
        .filter(k => !word || k.toLowerCase().startsWith(low))
        .slice(0, 6)
        .map(k => ({ label: k, type: 'keyword' as AcType })),
    ].slice(0, 20);

    if (items.length === 0) return;
    const { x, y } = caretCoords(ta, cursorPos);
    setAc({ visible: true, items, idx: 0, wordStart, x, y });
  }, [databases, tables, schema]);

  const triggerAc = useCallback((value: string, cursorPos: number) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const m = value.slice(0, cursorPos).match(/\w+$/);
    if (!m || m[0].length < 1) { setAc(EMPTY_AC); return; }

    const word = m[0];
    const wordStart = cursorPos - word.length;
    const items = getSuggestions(word);
    if (items.length === 0) { setAc(EMPTY_AC); return; }

    const { x, y } = caretCoords(ta, cursorPos);
    setAc({ visible: true, items, idx: 0, wordStart, x, y });
  }, [getSuggestions]);

  const applyAc = useCallback((item: AcItem) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const cursorPos = ta.selectionStart ?? 0;
    const newQuery = query.slice(0, ac.wordStart) + item.label + query.slice(cursorPos);
    const newCursor = ac.wordStart + item.label.length;
    setQuery(newQuery);
    setAc(EMPTY_AC);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(newCursor, newCursor);
    });
  }, [query, ac.wordStart]);

  /** Run all statements in the editor */
  const handleExecute = async () => {
    if (!activeConnectionId || !query.trim()) return;
    setAc(EMPTY_AC);
    await executeQuery(activeConnectionId, query);
  };

  /** Run only the statement where the cursor currently sits (DBeaver: Cmd+Enter) */
  const handleExecuteAtCursor = async () => {
    if (!activeConnectionId) return;
    const cursorPos = textareaRef.current?.selectionStart ?? query.length;
    let start = 0;
    let target = '';
    for (let i = 0; i <= query.length; i++) {
      if (i === query.length || query[i] === ';') {
        const stmt = query.slice(start, i).trim();
        if (stmt && cursorPos >= start && cursorPos <= i + 1) {
          target = stmt;
          break;
        }
        start = i + 1;
      }
    }
    if (!target) target = query.trim();
    if (!target) return;
    setAc(EMPTY_AC);
    await executeQuery(activeConnectionId, target);
  };

  // --- AI functions ---
  const buildDbContext = useCallback(() => {
    const parts: string[] = [];
    if (activeQueryDatabase) parts.push(`Current database: ${activeQueryDatabase}`);
    if (tables.length > 0) parts.push(`Tables: ${tables.join(', ')}`);
    if (schema) {
      const cols = schema.columns.map(c => `${c.name} (${c.data_type}${c.is_primary_key ? ', PK' : ''}${c.is_nullable ? ', nullable' : ''})`);
      parts.push(`Table "${schema.table_name}" columns: ${cols.join(', ')}`);
    }
    return parts.join('\n') || 'No schema context available';
  }, [activeQueryDatabase, tables, schema]);

  const aiSend = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt || aiLoading) return;
    const dbType = activeConnection?.db_type || 'mysql';
    const context = buildDbContext();
    const userMsg = { role: 'user' as const, content: prompt };
    const newMessages = [...aiMessages, userMsg];
    setAiMessages(newMessages);
    setAiPrompt('');
    setAiLoading(true);
    setTimeout(() => aiScrollRef.current?.scrollTo({ top: aiScrollRef.current.scrollHeight, behavior: 'smooth' }), 50);
    try {
      const conversation = aiMessages.map(m => ({ role: m.role, content: m.content }));
      const result = await invoke<string>('ai_generate_query', {
        prompt,
        dbType,
        context,
        conversation,
        apiKey: groqApiKey || null,
      });
      setAiMessages(prev => [...prev, { role: 'assistant', content: result }]);
    } catch (e) {
      setAiMessages(prev => [...prev, { role: 'assistant', content: `Error: ${String(e)}` }]);
    }
    setAiLoading(false);
    setTimeout(() => aiScrollRef.current?.scrollTo({ top: aiScrollRef.current.scrollHeight, behavior: 'smooth' }), 50);
  };

  const extractSql = (text: string): string | null => {
    // Any fenced code block (sql, json, redis commands, etc.)
    const m = text.match(/```(?:\w+)?\s*([\s\S]*?)```/);
    if (m) return m[1].trim();
    // JSON command (MongoDB / Elasticsearch)
    const jsonM = text.trim().match(/^(\{[\s\S]*\})$/);
    if (jsonM) {
      try { JSON.parse(jsonM[1]); return jsonM[1]; } catch { /* not valid json */ }
    }
    const lines = text.trim().split('\n');
    const sqlLines = lines.filter(l => /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH|SHOW|DESCRIBE|EXPLAIN|USE|SET|GRANT|REVOKE|TRUNCATE|BEGIN|COMMIT|ROLLBACK)/i.test(l.trim()));
    if (sqlLines.length > 0) {
      const startIdx = lines.indexOf(sqlLines[0]);
      let endIdx = startIdx;
      for (let i = startIdx; i < lines.length; i++) {
        const l = lines[i].trim();
        if (l === '' && i > startIdx + 1) break;
        if (l.endsWith(';') || /^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|GROUP|ORDER|HAVING|LIMIT|ON|AND|OR|SET|VALUES|INTO|AS|CASE|WHEN|THEN|ELSE|END|UNION)/i.test(l)) {
          endIdx = i;
        }
      }
      return lines.slice(startIdx, endIdx + 1).join('\n').trim();
    }
    if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH|SHOW|DESCRIBE|EXPLAIN)\s/i.test(text.trim())) {
      return text.trim();
    }
    return null;
  };

  const useInEditor = (text: string) => {
    const sql = extractSql(text);
    if (sql) setQuery(sql);
  };

  const copyToClipboard = (text: string, idx: number) => {
    const sql = extractSql(text) || text;
    navigator.clipboard.writeText(sql);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  const runFromAi = (text: string) => {
    const sql = extractSql(text);
    if (sql && activeConnectionId) {
      setQuery(sql);
      executeQuery(activeConnectionId, sql);
    }
  };

  const renderAiContent = (text: string) => {
    const parts = text.split(/(```(?:\w+)?\n?[\s\S]*?```)/g);
    return (
      <>
        {parts.map((part, i) => {
          const codeMatch = part.match(/```(?:\w+)?\n?([\s\S]*?)```/);
          if (codeMatch) {
            return <pre key={i} className="ai-code-block">{codeMatch[1].trim()}</pre>;
          }
          const trimmed = part.trim();
          return trimmed ? <div key={i} className="ai-msg-text">{trimmed}</div> : null;
        })}
      </>
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (ac.visible) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAc(p => ({ ...p, idx: Math.min(p.idx + 1, p.items.length - 1) })); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAc(p => ({ ...p, idx: Math.max(p.idx - 1, 0) })); return; }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); applyAc(ac.items[ac.idx]); return; }
      if (e.key === 'Escape') { setAc(EMPTY_AC); return; }
    }
    // Ctrl+Space → force-open autocomplete
    if (e.ctrlKey && e.key === ' ') { e.preventDefault(); triggerAcForced(); return; }
    // Cmd/Ctrl+Enter → run statement at cursor (DBeaver style)
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); handleExecuteAtCursor(); return; }
    // Option/Alt+X → run all statements
    if (e.altKey && e.key === 'x') { e.preventDefault(); handleExecute(); return; }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setQuery(val);
    triggerAc(val, e.target.selectionStart ?? val.length);
  };

  return (
    <div className="query-panel">
      {/* Postman-style URL/Connection bar */}
      <div className="query-url-bar">
        <select
          className="connection-selector"
          value={activeConnectionId || ''}
          onChange={() => {}}
          style={{
            color: activeConnection
              ? getDbColor(activeConnection.db_type)
              : 'var(--text-muted)',
          }}
        >
          {!activeConnection && <option value="">Select connection</option>}
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.db_type.toUpperCase()} — {c.name}
            </option>
          ))}
        </select>
        <input
          className="query-input"
          value={activeConnection ? `${activeConnection.host}:${activeConnection.port}${activeConnection.database ? '/' + activeConnection.database : ''}` : 'No connection selected'}
          readOnly
          style={{ cursor: 'default', color: 'var(--text-secondary)' }}
        />
        <button
          className="btn-send"
          onClick={handleExecuteAtCursor}
          title="Run statement at cursor (⌘↵) · Run all: ⌥X"
          disabled={queryLoading || !activeConnectionId}
        >
          {queryLoading ? <Loader2 size={12} className="loading-spinner" /> : <Send size={12} />}
          {queryLoading ? 'Running...' : 'Send'}
        </button>
      </div>

      {/* Request tabs */}
      <div className="request-tabs">
        <button
          className={`request-tab ${requestTab === 'query' ? 'active' : ''}`}
          onClick={() => setRequestTab('query')}
        >
          Query
        </button>
        <button
          className={`request-tab ${requestTab === 'info' ? 'active' : ''}`}
          onClick={() => setRequestTab('info')}
        >
          Connection Info
        </button>

        {/* Database selector */}
        {databases.length > 0 && (
          <div className="db-selector-wrapper">
            <Database size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <select
              className="db-selector"
              value={activeQueryDatabase || ''}
              onChange={(e) => {
                const db = e.target.value || null;
                setActiveQueryDatabase(db);
                if (db && activeConnectionId) {
                  fetchTables(activeConnectionId, db);
                }
              }}
            >
              <option value="">Select database…</option>
              {databases.map((db) => (
                <option key={db} value={db}>{db}</option>
              ))}
            </select>
          </div>
        )}

        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Save Query button */}
          <button
            className="btn-save-query"
            title="Save Query (Ctrl+S)"
            onClick={() => { setSaveName(''); setShowSaveModal(true); }}
            disabled={!query.trim()}
          >
            <Bookmark size={12} />
            Save
          </button>
          <button
            className={`btn-ai-toggle${aiOpen ? ' active' : ''}`}
            title="AI Query Assistant"
            onClick={() => setAiOpen(!aiOpen)}
          >
            <Sparkles size={12} />
            AI
          </button>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', padding: '0 8px' }}>
            ⌘+Enter to execute · Ctrl+Space for autocomplete
          </span>
        </span>
      </div>

      {/* Request body */}
      {requestTab === 'query' ? (
        <div className="query-editor-wrapper" style={{ height: queryHeight }}>
          <textarea
            ref={textareaRef}
            value={query}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={getPlaceholder(activeConnection?.db_type)}
            spellCheck={false}
            style={{
              width: '100%',
              height: '100%',
              padding: '14px 16px',
              background: 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
              border: 'none',
              resize: 'none',
              fontFamily: "'SF Mono', 'Fira Code', 'JetBrains Mono', monospace",
              fontSize: 13,
              lineHeight: 1.6,
              outline: 'none',
            }}
          />
          {/* Autocomplete dropdown — fixed-positioned to viewport coords */}
          {ac.visible && (
            <div
              ref={dropdownRef}
              className="autocomplete-dropdown"
              style={{ top: ac.y, left: ac.x }}
            >
              {ac.items.map((item, i) => (
                <div
                  key={`${item.type}-${item.label}-${i}`}
                  ref={i === ac.idx ? selectedItemRef : null}
                  className={`ac-item${i === ac.idx ? ' selected' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); applyAc(item); }}
                >
                  <span className={`ac-badge ${item.type}`}>
                    {item.type === 'database' ? 'DB' : item.type === 'keyword' ? 'KW' : item.type === 'table' ? 'TBL' : 'COL'}
                  </span>
                  <span className="ac-label">{item.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="query-editor-wrapper" style={{ height: queryHeight, padding: 16, overflow: 'auto' }}>
          {activeConnection ? (
            <div style={{ display: 'grid', gap: 8, fontSize: 12 }}>
              {[
                ['Name', activeConnection.name],
                ['Type', activeConnection.db_type.toUpperCase()],
                ['Host', activeConnection.host],
                ['Port', String(activeConnection.port)],
                ['Database', activeConnection.database || '—'],
                ['Username', activeConnection.username || '—'],
              ].map(([label, val]) => (
                <div key={label} style={{ display: 'flex', gap: 12 }}>
                  <span style={{ color: 'var(--text-muted)', minWidth: 80, fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</span>
                  <span style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>{val}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)' }}>No connection selected</div>
          )}
        </div>
      )}

      {/* Vertical split drag handle */}
      <div className="resize-handle-h" onMouseDown={onSplitMouseDown} title="Drag to resize" />

      {/* Response section */}
      <div className="response-section">
        <div className="response-header">
          <div className="response-tabs">
            <button
              className={`response-tab ${responseTab === 'body' ? 'active' : ''}`}
              onClick={() => setResponseTab('body')}
            >
              Body
            </button>
            <button
              className={`response-tab ${responseTab === 'raw' ? 'active' : ''}`}
              onClick={() => setResponseTab('raw')}
            >
              Raw
            </button>
          </div>
          {queryResult && (
            <div className="response-meta">
              <span className={`status-badge ${queryError ? 'error' : 'success'}`}>
                {queryError ? 'Error' : 'Success'}
              </span>
              <span className="meta-item">
                Time: <span>{queryResult.execution_time_ms}ms</span>
              </span>
              <span className="meta-item">
                Rows: <span>{queryResult.rows.length}</span>
              </span>
              {queryResult.affected_rows > 0 && (
                <span className="meta-item">
                  Affected: <span>{queryResult.affected_rows}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="response-body">
          {queryError && (
            <div className="error-message" style={{ margin: 12 }}>{queryError}</div>
          )}
          {queryResult && responseTab === 'body' && queryResult.columns.length > 0 && (
            <DataTable columns={queryResult.columns} rows={queryResult.rows} />
          )}
          {queryResult && responseTab === 'raw' && (
            <pre style={{
              padding: 16,
              fontFamily: "'SF Mono', 'Fira Code', monospace",
              fontSize: 12,
              color: 'var(--text-primary)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
            }}>
              {JSON.stringify(
                { columns: queryResult.columns, rows: queryResult.rows, affected_rows: queryResult.affected_rows, execution_time_ms: queryResult.execution_time_ms },
                null,
                2
              )}
            </pre>
          )}
          {!queryResult && !queryError && !queryLoading && (
            <div className="empty-state">
              <div className="icon">⚡</div>
              <div className="message">
                {activeConnectionId
                  ? 'Write a query and click Send or ⌘+Enter'
                  : 'Select a connection from the sidebar to get started'}
              </div>
            </div>
          )}
          {queryLoading && (
            <div className="empty-state">
              <div className="loading-spinner" style={{ width: 24, height: 24 }} />
              <div className="message">Executing query...</div>
            </div>
          )}
        </div>
      </div>

      {/* Save Query Modal */}
      {showSaveModal && (
        <div className="modal-overlay" onClick={() => setShowSaveModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">Save Query</div>
            <input
              className="modal-input"
              placeholder="Query name…"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && saveName.trim()) {
                  saveQuery(saveName.trim(), query, activeConnectionId || undefined);
                  setShowSaveModal(false);
                }
                if (e.key === 'Escape') setShowSaveModal(false);
              }}
            />
            <div className="modal-actions">
              <button className="btn btn-sm" onClick={() => setShowSaveModal(false)}>Cancel</button>
              <button
                className="btn btn-sm btn-primary"
                disabled={!saveName.trim()}
                onClick={() => {
                  saveQuery(saveName.trim(), query, activeConnectionId || undefined);
                  setShowSaveModal(false);
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Assistant Panel */}
      {aiOpen && (
        <div className="ai-panel">
          <div className="ai-panel-header">
            <div className="ai-panel-title"><Sparkles size={14} /> AI Assistant</div>
            <button className="btn-icon" onClick={() => setAiOpen(false)}><X size={14} /></button>
          </div>
          <div className="ai-messages" ref={aiScrollRef}>
            {aiMessages.length === 0 && (
              <div className="ai-welcome">
                <Sparkles size={24} style={{ color: 'var(--accent-purple)', marginBottom: 8 }} />
                <div style={{ fontWeight: 600, marginBottom: 4 }}>AI Query Assistant</div>
                <div style={{ color: 'var(--text-muted)', fontSize: 11, lineHeight: 1.5 }}>
                  Describe what you need in natural language and I'll generate the SQL query for you.
                </div>
                <div className="ai-suggestions">
                  {[
                    'Show all tables with row counts',
                    'Find duplicate records',
                    'Top 10 largest tables',
                  ].map((s) => (
                    <button key={s} className="ai-suggestion-chip" onClick={() => { setAiPrompt(s); setTimeout(() => aiInputRef.current?.focus(), 50); }}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {aiMessages.map((msg, i) => (
              <div key={i} className={`ai-msg ai-msg-${msg.role}`}>
                {msg.role === 'assistant' ? (
                  <div className="ai-msg-content">
                    {renderAiContent(msg.content)}
                    <div className="ai-msg-actions">
                      {extractSql(msg.content) && (
                        <>
                          <button className="ai-action-btn ai-action-run" onClick={() => runFromAi(msg.content)} title="Run query">
                            <Play size={11} /> Run
                          </button>
                          <button className="ai-action-btn" onClick={() => useInEditor(msg.content)} title="Use in editor">
                            <ArrowRight size={11} /> Use
                          </button>
                        </>
                      )}
                      <button className="ai-action-btn" onClick={() => copyToClipboard(msg.content, i)} title="Copy">
                        {copiedIdx === i ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="ai-msg-content">{msg.content}</div>
                )}
              </div>
            ))}
            {aiLoading && (
              <div className="ai-msg ai-msg-assistant">
                <div className="ai-msg-content ai-typing">
                  <span className="ai-dot" /><span className="ai-dot" /><span className="ai-dot" />
                </div>
              </div>
            )}
          </div>
          <div className="ai-input-area">
            <textarea
              ref={aiInputRef}
              className="ai-input"
              placeholder="Describe the query you need..."
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); }
              }}
              rows={2}
            />
            <button className="ai-send-btn" onClick={aiSend} disabled={aiLoading || !aiPrompt.trim()}>
              {aiLoading ? <Loader2 size={14} className="loading-spinner" /> : <Send size={14} />}
            </button>
          </div>
          {aiMessages.length > 0 && (
            <button className="ai-clear-btn" onClick={() => setAiMessages([])}>Clear conversation</button>
          )}
        </div>
      )}
    </div>
  );
};

function getDbColor(dbType: string): string {
  switch (dbType) {
    case 'mysql': return '#61affe';
    case 'postgres': return '#49cc90';
    case 'mongodb': return '#49cc90';
    case 'redis': return '#f93e3e';
    case 'elasticsearch': return '#fca130';
    default: return '#61affe';
  }
}

function getPlaceholder(dbType?: string): string {
  switch (dbType) {
    case 'mysql':
    case 'postgres':
      return 'SELECT * FROM table_name LIMIT 100;';
    case 'mongodb':
      return '{"database": "mydb", "collection": "mycol", "operation": "find", "filter": {}}';
    case 'redis':
      return 'KEYS *';
    case 'elasticsearch':
      return '{"index": "my_index", "body": {"query": {"match_all": {}}}}';
    default:
      return 'SELECT * FROM table_name LIMIT 100;';
  }
}
