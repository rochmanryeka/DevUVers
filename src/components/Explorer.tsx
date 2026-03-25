import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useAppStore } from '../store';
import { invoke } from '@tauri-apps/api/core';
import {
  ChevronRight, ChevronDown, Database, Table, Columns,
  Search, Key, Link2, Plus, Pencil, Trash2, X, Eye, TableProperties,
} from 'lucide-react';
import type { IndexInfo, ForeignKeyInfo, QueryResult } from '../types';

interface ColDef {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  defaultVal: string;
}

type ModalState =
  | { kind: 'none' }
  | { kind: 'createTable'; db: string }
  | { kind: 'addColumn'; db: string; table: string }
  | { kind: 'editColumn'; db: string; table: string; col: ColDef }
  | { kind: 'addIndex'; db: string; table: string }
  | { kind: 'dropConfirm'; db: string; table: string; target: string; ddl: string };

const EMPTY_COL: ColDef = { name: '', type: 'VARCHAR(255)', nullable: true, primaryKey: false, defaultVal: '' };

export const Explorer: React.FC = () => {
  const {
    activeConnectionId,
    connections,
    databases,
    tables,
    schema,
    indexes,
    foreignKeys,
    selectedDatabase,
    fetchDatabases,
    fetchTables,
    fetchSchema,
    fetchIndexes,
    fetchForeignKeys,
    setSelectedDatabase,
  } = useAppStore();

  const [expandedDbs, setExpandedDbs] = useState<Set<string>>(new Set());
  const [expandedTables, setExpandedTables] = useState<Set<string>>(new Set());
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState('');
  const [modal, setModal] = useState<ModalState>({ kind: 'none' });
  const [ddlLoading, setDdlLoading] = useState(false);
  const [ddlMessage, setDdlMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [newTableName, setNewTableName] = useState('');
  const [newTableCols, setNewTableCols] = useState<ColDef[]>([{ ...EMPTY_COL }]);
  const [addCol, setAddCol] = useState<ColDef>({ ...EMPTY_COL });
  const [editCol, setEditCol] = useState<ColDef>({ ...EMPTY_COL });
  const [editColOrigName, setEditColOrigName] = useState('');
  const [indexName, setIndexName] = useState('');
  const [indexCols, setIndexCols] = useState('');
  const [indexUnique, setIndexUnique] = useState(false);

  const [treePanelWidth, setTreePanelWidth] = useState(280);
  const dragRef = useRef<{ dragging: boolean; startX: number; startW: number }>({ dragging: false, startX: 0, startW: 280 });

  const [rightPanelView, setRightPanelView] = useState<'schema' | 'data'>('schema');
  const [tableData, setTableData] = useState<QueryResult | null>(null);
  const [tableDataLoading, setTableDataLoading] = useState(false);
  const [tableDataError, setTableDataError] = useState<string | null>(null);
  const [tableDataLimit, setTableDataLimit] = useState(200);

  const activeConnection = connections.find((c) => c.id === activeConnectionId);

  useEffect(() => {
    if (activeConnectionId) {
      fetchDatabases(activeConnectionId);
    }
  }, [activeConnectionId]);

  const onResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = { dragging: true, startX: e.clientX, startW: treePanelWidth };
    const onMove = (me: MouseEvent) => {
      if (!dragRef.current.dragging) return;
      const delta = me.clientX - dragRef.current.startX;
      setTreePanelWidth(Math.min(600, Math.max(200, dragRef.current.startW + delta)));
    };
    const onUp = () => {
      dragRef.current.dragging = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [treePanelWidth]);

  const toggleDb = (db: string) => {
    const newExpanded = new Set(expandedDbs);
    if (newExpanded.has(db)) {
      newExpanded.delete(db);
    } else {
      newExpanded.add(db);
      if (activeConnectionId) {
        setSelectedDatabase(db);
        fetchTables(activeConnectionId, db);
      }
    }
    setExpandedDbs(newExpanded);
  };

  const toggleTable = (db: string, table: string) => {
    const key = `${db}.${table}`;
    const newExpanded = new Set(expandedTables);
    if (newExpanded.has(key)) {
      newExpanded.delete(key);
    } else {
      newExpanded.add(key);
      if (activeConnectionId) {
        setSelectedTable(table);
        fetchSchema(activeConnectionId, db, table);
        fetchIndexes(activeConnectionId, db, table);
        fetchForeignKeys(activeConnectionId, db, table);
      }
    }
    setExpandedTables(newExpanded);
  };

  const viewTableData = async (db: string, table: string, limit = tableDataLimit) => {
    if (!activeConnectionId) return;
    setRightPanelView('data');
    setTableDataLoading(true);
    setTableDataError(null);
    setSelectedTable(table);
    setSelectedDatabase(db);
    try {
      const conn = connections.find((c) => c.id === activeConnectionId);
      let q: string;
      if (conn?.db_type === 'mongodb') {
        q = JSON.stringify({ database: db, collection: table, operation: 'find', filter: {}, limit });
      } else if (conn?.db_type === 'elasticsearch') {
        q = JSON.stringify({ index: table, body: { query: { match_all: {} }, size: limit } });
      } else if (conn?.db_type === 'postgres') {
        q = `SELECT * FROM "${table}" LIMIT ${limit}`;
      } else {
        q = `SELECT * FROM \`${table}\` LIMIT ${limit}`;
      }
      const result = await invoke<QueryResult>('run_query', {
        connectionId: activeConnectionId,
        query: q,
        database: db,
      });
      setTableData(result);
    } catch (e) {
      setTableDataError(String(e));
      setTableData(null);
    }
    setTableDataLoading(false);
  };

  const toggleSection = (key: string) => {
    const newExpanded = new Set(expandedSections);
    if (newExpanded.has(key)) newExpanded.delete(key);
    else newExpanded.add(key);
    setExpandedSections(newExpanded);
  };

  const filteredTables = tableFilter
    ? tables.filter((t) => t.toLowerCase().includes(tableFilter.toLowerCase()))
    : tables;

  const executeDdl = async (ddl: string, db: string) => {
    if (!activeConnectionId) return;
    setDdlLoading(true);
    setDdlMessage(null);
    try {
      await invoke('run_query', { connectionId: activeConnectionId, query: ddl, database: db });
      setDdlMessage({ type: 'success', text: 'Operation completed successfully' });
      fetchTables(activeConnectionId, db);
      if (selectedTable) {
        fetchSchema(activeConnectionId, db, selectedTable);
        fetchIndexes(activeConnectionId, db, selectedTable);
        fetchForeignKeys(activeConnectionId, db, selectedTable);
      }
      setTimeout(() => { setModal({ kind: 'none' }); setDdlMessage(null); }, 800);
    } catch (e) {
      setDdlMessage({ type: 'error', text: String(e) });
    }
    setDdlLoading(false);
  };

  const handleCreateTable = () => {
    if (!newTableName.trim() || newTableCols.length === 0 || modal.kind !== 'createTable') return;
    const cols = newTableCols.filter((c) => c.name.trim()).map((c) => {
      let def = `\`${c.name}\` ${c.type}`;
      if (!c.nullable) def += ' NOT NULL';
      if (c.defaultVal) def += ` DEFAULT ${c.defaultVal}`;
      return def;
    });
    const pks = newTableCols.filter((c) => c.primaryKey && c.name.trim()).map((c) => `\`${c.name}\``);
    if (pks.length > 0) cols.push(`PRIMARY KEY (${pks.join(', ')})`);
    executeDdl(`CREATE TABLE \`${newTableName}\` (\n  ${cols.join(',\n  ')}\n)`, modal.db);
  };

  const handleAddColumn = () => {
    if (!addCol.name.trim() || modal.kind !== 'addColumn') return;
    let ddl = `ALTER TABLE \`${modal.table}\` ADD COLUMN \`${addCol.name}\` ${addCol.type}`;
    if (!addCol.nullable) ddl += ' NOT NULL';
    if (addCol.defaultVal) ddl += ` DEFAULT ${addCol.defaultVal}`;
    executeDdl(ddl, modal.db);
  };

  const handleEditColumn = () => {
    if (!editCol.name.trim() || modal.kind !== 'editColumn') return;
    const conn = connections.find((c) => c.id === activeConnectionId);
    const isPostgres = conn?.db_type === 'postgres';
    let ddl: string;
    if (isPostgres) {
      const parts: string[] = [];
      if (editColOrigName !== editCol.name) parts.push(`ALTER TABLE "${modal.table}" RENAME COLUMN "${editColOrigName}" TO "${editCol.name}"`);
      parts.push(`ALTER TABLE "${modal.table}" ALTER COLUMN "${editCol.name}" TYPE ${editCol.type}`);
      parts.push(editCol.nullable ? `ALTER TABLE "${modal.table}" ALTER COLUMN "${editCol.name}" DROP NOT NULL` : `ALTER TABLE "${modal.table}" ALTER COLUMN "${editCol.name}" SET NOT NULL`);
      ddl = parts.join(';\n');
    } else {
      ddl = `ALTER TABLE \`${modal.table}\` CHANGE COLUMN \`${editColOrigName}\` \`${editCol.name}\` ${editCol.type}`;
      if (!editCol.nullable) ddl += ' NOT NULL';
      if (editCol.defaultVal) ddl += ` DEFAULT ${editCol.defaultVal}`;
    }
    executeDdl(ddl, modal.db);
  };

  const handleAddIndex = () => {
    if (!indexName.trim() || !indexCols.trim() || modal.kind !== 'addIndex') return;
    const cols = indexCols.split(',').map((c) => `\`${c.trim()}\``).join(', ');
    executeDdl(`CREATE ${indexUnique ? 'UNIQUE ' : ''}INDEX \`${indexName}\` ON \`${modal.table}\` (${cols})`, modal.db);
  };

  const openCreateTable = (db: string) => { setNewTableName(''); setNewTableCols([{ ...EMPTY_COL }]); setDdlMessage(null); setModal({ kind: 'createTable', db }); };
  const openAddColumn = (db: string, table: string) => { setAddCol({ ...EMPTY_COL }); setDdlMessage(null); setModal({ kind: 'addColumn', db, table }); };
  const openEditColumn = (db: string, table: string, col: ColDef) => { setEditCol({ ...col }); setEditColOrigName(col.name); setDdlMessage(null); setModal({ kind: 'editColumn', db, table, col }); };
  const openAddIndex = (db: string, table: string) => { setIndexName(''); setIndexCols(''); setIndexUnique(false); setDdlMessage(null); setModal({ kind: 'addIndex', db, table }); };
  const openDropConfirm = (db: string, table: string, target: string, ddl: string) => { setDdlMessage(null); setModal({ kind: 'dropConfirm', db, table, target, ddl }); };

  if (!activeConnectionId) {
    return (
      <div className="empty-state">
        <div className="icon">🔍</div>
        <div className="message">Select a connection to explore</div>
      </div>
    );
  }

  return (
    <div className="explorer-panel">
      <div className="tree-panel" style={{ width: treePanelWidth, minWidth: 200 }}>
        <div style={{ padding: '4px 8px', fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>
          {activeConnection?.name || 'Explorer'}
        </div>
        <div className="tree-search">
          <div className="tree-search-wrapper">
            <Search size={12} className="search-icon" />
            <input placeholder="Filter tables..." value={tableFilter} onChange={(e) => setTableFilter(e.target.value)} />
          </div>
        </div>
        <div className="tree-panel-scroll">
          {databases.map((db) => (
            <div key={db}>
              <div className={`tree-item ${selectedDatabase === db ? 'active' : ''}`} onClick={() => toggleDb(db)}>
                {expandedDbs.has(db) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <Database size={14} className="icon" />
                <span className="tree-item-label">{db}</span>
                <div className="tree-actions">
                  <button className="tree-action-btn" onClick={(e) => { e.stopPropagation(); openCreateTable(db); }} title="Create Table"><Plus size={12} /></button>
                </div>
              </div>
              {expandedDbs.has(db) && selectedDatabase === db && (
                <div className="tree-children">
                  {filteredTables.map((table) => {
                    const tKey = `${db}.${table}`;
                    const isExpanded = expandedTables.has(tKey);
                    const isSelected = selectedTable === table;
                    const colsKey = `${tKey}.cols`;
                    const idxKey = `${tKey}.idx`;
                    const fkKey = `${tKey}.fk`;
                    return (
                      <div key={table}>
                        <div className={`tree-item ${isSelected ? 'active' : ''}`} onClick={() => toggleTable(db, table)}>
                          {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <Table size={12} style={{ color: 'var(--accent-secondary)', flexShrink: 0 }} />
                          <span className="tree-item-label">{table}</span>
                          <div className="tree-actions">
                            <button className="tree-action-btn" onClick={(e) => { e.stopPropagation(); openAddColumn(db, table); }} title="Add Column"><Plus size={10} /></button>
                            <button className="tree-action-btn" onClick={(e) => { e.stopPropagation(); openAddIndex(db, table); }} title="Add Index"><Key size={10} /></button>
                            <button className="tree-action-btn danger" onClick={(e) => { e.stopPropagation(); openDropConfirm(db, table, `table "${table}"`, `DROP TABLE \`${table}\``); }} title="Drop Table"><Trash2 size={10} /></button>
                          </div>
                        </div>
                        {isExpanded && (
                          <div className="tree-children">
                            {/* Columns */}
                            <div className="tree-section-label" onClick={() => toggleSection(colsKey)}>
                              {expandedSections.has(colsKey) ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                              <Columns size={10} /> Columns ({schema && schema.table_name === table ? schema.columns.length : 0})
                            </div>
                            {expandedSections.has(colsKey) && schema && schema.table_name === table && (
                              <div className="tree-children">
                                {schema.columns.map((col) => (
                                  <div key={col.name} className="tree-item" style={{ cursor: 'default' }}>
                                    <Columns size={10} style={{ color: 'var(--accent-purple)' }} />
                                    <span>{col.name}</span>
                                    <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 'auto' }}>{col.data_type}{col.is_primary_key ? ' 🔑' : ''}</span>
                                    <div className="tree-actions" style={{ marginLeft: 4 }}>
                                      <button className="tree-action-btn" onClick={() => openEditColumn(db, table, { name: col.name, type: col.data_type, nullable: col.is_nullable, primaryKey: col.is_primary_key, defaultVal: col.default_value || '' })} title="Edit"><Pencil size={9} /></button>
                                      <button className="tree-action-btn danger" onClick={() => openDropConfirm(db, table, `column "${col.name}"`, `ALTER TABLE \`${table}\` DROP COLUMN \`${col.name}\``)} title="Drop"><Trash2 size={9} /></button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {/* Indexes */}
                            <div className="tree-section-label" onClick={() => toggleSection(idxKey)}>
                              {expandedSections.has(idxKey) ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                              <Key size={10} /> Indexes ({isSelected ? indexes.length : 0})
                            </div>
                            {expandedSections.has(idxKey) && isSelected && indexes.map((idx: IndexInfo) => (
                              <div key={idx.name} className="tree-children">
                                <div className="tree-item" style={{ cursor: 'default' }}>
                                  <Key size={10} style={{ color: idx.is_unique ? 'var(--accent-yellow)' : 'var(--text-muted)' }} />
                                  <span style={{ fontSize: 11 }}>{idx.name}</span>
                                  <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 'auto' }}>{idx.columns.join(', ')} · {idx.index_type}{idx.is_unique ? ' · UQ' : ''}</span>
                                  <div className="tree-actions" style={{ marginLeft: 4 }}>
                                    <button className="tree-action-btn danger" onClick={() => openDropConfirm(db, table, `index "${idx.name}"`, `DROP INDEX \`${idx.name}\` ON \`${table}\``)} title="Drop Index"><Trash2 size={9} /></button>
                                  </div>
                                </div>
                              </div>
                            ))}
                            {expandedSections.has(idxKey) && isSelected && indexes.length === 0 && (
                              <div className="tree-children"><div style={{ padding: '4px 8px', fontSize: 11, color: 'var(--text-muted)' }}>No indexes</div></div>
                            )}
                            {/* Foreign Keys */}
                            <div className="tree-section-label" onClick={() => toggleSection(fkKey)}>
                              {expandedSections.has(fkKey) ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                              <Link2 size={10} /> Foreign Keys ({isSelected ? foreignKeys.length : 0})
                            </div>
                            {expandedSections.has(fkKey) && isSelected && foreignKeys.map((fk: ForeignKeyInfo, i: number) => (
                              <div key={`${fk.name}-${i}`} className="tree-children">
                                <div className="tree-item" style={{ cursor: 'default' }}>
                                  <Link2 size={10} style={{ color: 'var(--accent-cyan)' }} />
                                  <span style={{ fontSize: 11 }}>{fk.name}</span>
                                  <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 'auto' }}>{fk.column} → {fk.referenced_table}.{fk.referenced_column}</span>
                                </div>
                              </div>
                            ))}
                            {expandedSections.has(fkKey) && isSelected && foreignKeys.length === 0 && (
                              <div className="tree-children"><div style={{ padding: '4px 8px', fontSize: 11, color: 'var(--text-muted)' }}>No foreign keys</div></div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {filteredTables.length === 0 && tables.length > 0 && (
                    <div style={{ padding: '4px 8px', fontSize: 11, color: 'var(--text-muted)' }}>No tables match filter</div>
                  )}
                  {tables.length === 0 && (
                    <div style={{ padding: '4px 8px', fontSize: 11, color: 'var(--text-muted)' }}>No tables found</div>
                  )}
                </div>
              )}
            </div>
          ))}
          {databases.length === 0 && (
            <div style={{ padding: '8px', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>No databases found</div>
          )}
        </div>
      </div>

      <div className="explorer-resize-handle" onMouseDown={onResizeMouseDown} title="Drag to resize" />

      <div className="schema-panel">
        {selectedTable && selectedDatabase ? (
          <>
            {/* Right-panel toolbar */}
            <div className="explorer-toolbar">
              <div className="explorer-toolbar-title">
                <Table size={14} style={{ color: 'var(--accent-secondary)', flexShrink: 0 }} />
                <span className="explorer-toolbar-table-name" title={selectedTable}>{selectedTable}</span>
              </div>
              <div className="explorer-toolbar-actions">
                <button className={`explorer-toolbar-btn${rightPanelView === 'data' ? ' active' : ''}`} onClick={() => viewTableData(selectedDatabase!, selectedTable!)} title="View Data"><Eye size={13} /> Data</button>
                <button className={`explorer-toolbar-btn${rightPanelView === 'schema' ? ' active' : ''}`} onClick={() => { setRightPanelView('schema'); if (activeConnectionId) { fetchSchema(activeConnectionId, selectedDatabase!, selectedTable!); fetchIndexes(activeConnectionId, selectedDatabase!, selectedTable!); fetchForeignKeys(activeConnectionId, selectedDatabase!, selectedTable!); } }} title="View Schema"><TableProperties size={13} /> Schema</button>
                <div className="explorer-toolbar-sep" />
                <button className="explorer-toolbar-btn" onClick={() => openAddColumn(selectedDatabase!, selectedTable!)} title="Add Column"><Plus size={13} /> Column</button>
                <button className="explorer-toolbar-btn" onClick={() => openAddIndex(selectedDatabase!, selectedTable!)} title="Add Index"><Key size={13} /> Index</button>
                <button className="explorer-toolbar-btn danger" onClick={() => openDropConfirm(selectedDatabase!, selectedTable!, `table "${selectedTable}"`, `DROP TABLE \`${selectedTable}\``)} title="Drop Table"><Trash2 size={13} /></button>
              </div>
            </div>

            {/* Data View */}
            {rightPanelView === 'data' && (
              <div className="explorer-data-view">
                {tableDataLoading && <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 12 }}>Loading data...</div>}
                {tableDataError && <div className="error-message" style={{ margin: '8px 0' }}>{tableDataError}</div>}
                {!tableDataLoading && tableData && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: 11, color: 'var(--text-muted)' }}>
                      <span>{tableData.rows.length} rows · {tableData.execution_time_ms}ms</span>
                      <select value={tableDataLimit} onChange={(e) => { const lim = Number(e.target.value); setTableDataLimit(lim); viewTableData(selectedDatabase!, selectedTable!, lim); }} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: 4, padding: '2px 6px', fontSize: 11, color: 'var(--text-secondary)' }}>
                        <option value={50}>50 rows</option>
                        <option value={200}>200 rows</option>
                        <option value={500}>500 rows</option>
                        <option value={1000}>1000 rows</option>
                      </select>
                    </div>
                    <div className="explorer-data-table-wrapper">
                      <table className="data-table">
                        <thead><tr>{tableData.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                        <tbody>
                          {tableData.rows.map((row, i) => (
                            <tr key={i}>{row.map((cell, j) => <td key={j}>{cell === null ? <span className="null-value">NULL</span> : String(cell)}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                {!tableDataLoading && !tableData && !tableDataError && (
                  <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 12 }}>Click "Data" to view table contents</div>
                )}
              </div>
            )}

            {/* Schema View */}
            {rightPanelView === 'schema' && schema && (
              <>
                <table className="data-table">
                  <thead><tr><th>Column</th><th>Type</th><th>Nullable</th><th>Primary Key</th><th>Default</th><th style={{ width: 60 }}>Actions</th></tr></thead>
                  <tbody>
                    {schema.columns.map((col) => (
                      <tr key={col.name}>
                        <td style={{ fontWeight: 600 }}>{col.name}</td>
                        <td><span style={{ color: 'var(--accent-purple)' }}>{col.data_type}</span></td>
                        <td>{col.is_nullable ? 'Yes' : 'No'}</td>
                        <td>{col.is_primary_key ? '🔑 Yes' : 'No'}</td>
                        <td>{col.default_value || <span className="null-value">NULL</span>}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button className="explorer-toolbar-btn sm" onClick={() => openEditColumn(selectedDatabase!, selectedTable!, { name: col.name, type: col.data_type, nullable: col.is_nullable, primaryKey: col.is_primary_key, defaultVal: col.default_value || '' })} title="Edit"><Pencil size={11} /></button>
                            <button className="explorer-toolbar-btn sm danger" onClick={() => openDropConfirm(selectedDatabase!, selectedTable!, `column "${col.name}"`, `ALTER TABLE \`${selectedTable}\` DROP COLUMN \`${col.name}\``)} title="Drop"><Trash2 size={11} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {indexes.length > 0 && (
                  <>
                    <h3 style={{ fontSize: 14, margin: '24px 0 12px', color: 'var(--text-primary)' }}>Indexes</h3>
                    <table className="data-table">
                      <thead><tr><th>Name</th><th>Columns</th><th>Type</th><th>Unique</th><th style={{ width: 40 }}></th></tr></thead>
                      <tbody>
                        {indexes.map((idx) => (
                          <tr key={idx.name}>
                            <td style={{ fontWeight: 600 }}>{idx.name}</td>
                            <td>{idx.columns.join(', ')}</td>
                            <td>{idx.index_type}</td>
                            <td>{idx.is_unique ? 'Yes' : 'No'}</td>
                            <td><button className="explorer-toolbar-btn sm danger" onClick={() => openDropConfirm(selectedDatabase!, selectedTable!, `index "${idx.name}"`, `DROP INDEX \`${idx.name}\` ON \`${selectedTable}\``)} title="Drop"><Trash2 size={11} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
                {foreignKeys.length > 0 && (
                  <>
                    <h3 style={{ fontSize: 14, margin: '24px 0 12px', color: 'var(--text-primary)' }}>Foreign Keys</h3>
                    <table className="data-table">
                      <thead><tr><th>Name</th><th>Column</th><th>References</th></tr></thead>
                      <tbody>
                        {foreignKeys.map((fk, i) => (
                          <tr key={`${fk.name}-${i}`}>
                            <td style={{ fontWeight: 600 }}>{fk.name}</td>
                            <td>{fk.column}</td>
                            <td>{fk.referenced_table}.{fk.referenced_column}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </>
            )}
            {rightPanelView === 'schema' && !schema && (
              <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 12 }}>Loading schema...</div>
            )}
          </>
        ) : (
          <div className="empty-state">
            <div className="icon">📋</div>
            <div className="message">Select a table to view its schema</div>
          </div>
        )}
      </div>

      {/* DDL Modals */}
      {modal.kind !== 'none' && (
        <div className="modal-overlay" onClick={() => { setModal({ kind: 'none' }); setDdlMessage(null); }}>
          <div className="ddl-modal" onClick={(e) => e.stopPropagation()}>
            {modal.kind === 'createTable' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0 }}>Create Table in {modal.db}</h3>
                  <button className="btn-icon" onClick={() => setModal({ kind: 'none' })}><X size={16} /></button>
                </div>
                <div className="form-group">
                  <label>Table Name</label>
                  <input value={newTableName} onChange={(e) => setNewTableName(e.target.value)} placeholder="table_name" />
                </div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--text-muted)', marginBottom: 8 }}>Columns</label>
                {newTableCols.map((col, i) => (
                  <div className="ddl-col-row" key={i}>
                    <input className="col-name" placeholder="column_name" value={col.name} onChange={(e) => { const c = [...newTableCols]; c[i] = { ...c[i], name: e.target.value }; setNewTableCols(c); }} />
                    <input className="col-type" placeholder="VARCHAR(255)" value={col.type} onChange={(e) => { const c = [...newTableCols]; c[i] = { ...c[i], type: e.target.value }; setNewTableCols(c); }} />
                    <div className="col-check"><input type="checkbox" checked={col.primaryKey} onChange={(e) => { const c = [...newTableCols]; c[i] = { ...c[i], primaryKey: e.target.checked }; setNewTableCols(c); }} /> PK</div>
                    <div className="col-check"><input type="checkbox" checked={col.nullable} onChange={(e) => { const c = [...newTableCols]; c[i] = { ...c[i], nullable: e.target.checked }; setNewTableCols(c); }} /> NULL</div>
                    {newTableCols.length > 1 && <button className="tree-action-btn danger" onClick={() => setNewTableCols(newTableCols.filter((_, j) => j !== i))}><Trash2 size={12} /></button>}
                  </div>
                ))}
                <button className="btn btn-sm btn-secondary" style={{ marginTop: 4, marginBottom: 12 }} onClick={() => setNewTableCols([...newTableCols, { ...EMPTY_COL }])}><Plus size={12} /> Add Column</button>
                {ddlMessage && <div className={ddlMessage.type === 'success' ? 'success-message' : 'error-message'}>{ddlMessage.text}</div>}
                <div className="modal-actions">
                  <button className="btn btn-secondary" onClick={() => setModal({ kind: 'none' })}>Cancel</button>
                  <button className="btn btn-primary" onClick={handleCreateTable} disabled={ddlLoading || !newTableName.trim()}>{ddlLoading ? <span className="loading-spinner" /> : null} Create Table</button>
                </div>
              </>
            )}
            {modal.kind === 'addColumn' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0 }}>Add Column to {modal.table}</h3>
                  <button className="btn-icon" onClick={() => setModal({ kind: 'none' })}><X size={16} /></button>
                </div>
                <div className="form-group"><label>Column Name</label><input value={addCol.name} onChange={(e) => setAddCol({ ...addCol, name: e.target.value })} placeholder="column_name" /></div>
                <div className="form-group"><label>Data Type</label><input value={addCol.type} onChange={(e) => setAddCol({ ...addCol, type: e.target.value })} placeholder="VARCHAR(255)" /></div>
                <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={addCol.nullable} onChange={(e) => setAddCol({ ...addCol, nullable: e.target.checked })} style={{ width: 'auto', accentColor: 'var(--accent-orange)' }} />
                  <label style={{ margin: 0, textTransform: 'none', letterSpacing: 0, fontSize: 12, color: 'var(--text-secondary)' }}>Nullable</label>
                </div>
                <div className="form-group"><label>Default Value (optional)</label><input value={addCol.defaultVal} onChange={(e) => setAddCol({ ...addCol, defaultVal: e.target.value })} placeholder="NULL" /></div>
                {ddlMessage && <div className={ddlMessage.type === 'success' ? 'success-message' : 'error-message'}>{ddlMessage.text}</div>}
                <div className="modal-actions">
                  <button className="btn btn-secondary" onClick={() => setModal({ kind: 'none' })}>Cancel</button>
                  <button className="btn btn-primary" onClick={handleAddColumn} disabled={ddlLoading || !addCol.name.trim()}>{ddlLoading ? <span className="loading-spinner" /> : null} Add Column</button>
                </div>
              </>
            )}
            {modal.kind === 'editColumn' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0 }}>Edit Column: {editColOrigName}</h3>
                  <button className="btn-icon" onClick={() => setModal({ kind: 'none' })}><X size={16} /></button>
                </div>
                <div className="form-group"><label>Column Name</label><input value={editCol.name} onChange={(e) => setEditCol({ ...editCol, name: e.target.value })} /></div>
                <div className="form-group"><label>Data Type</label><input value={editCol.type} onChange={(e) => setEditCol({ ...editCol, type: e.target.value })} /></div>
                <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={editCol.nullable} onChange={(e) => setEditCol({ ...editCol, nullable: e.target.checked })} style={{ width: 'auto', accentColor: 'var(--accent-orange)' }} />
                  <label style={{ margin: 0, textTransform: 'none', letterSpacing: 0, fontSize: 12, color: 'var(--text-secondary)' }}>Nullable</label>
                </div>
                <div className="form-group"><label>Default Value</label><input value={editCol.defaultVal} onChange={(e) => setEditCol({ ...editCol, defaultVal: e.target.value })} placeholder="NULL" /></div>
                {ddlMessage && <div className={ddlMessage.type === 'success' ? 'success-message' : 'error-message'}>{ddlMessage.text}</div>}
                <div className="modal-actions">
                  <button className="btn btn-secondary" onClick={() => setModal({ kind: 'none' })}>Cancel</button>
                  <button className="btn btn-primary" onClick={handleEditColumn} disabled={ddlLoading || !editCol.name.trim()}>{ddlLoading ? <span className="loading-spinner" /> : null} Save Changes</button>
                </div>
              </>
            )}
            {modal.kind === 'addIndex' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0 }}>Add Index to {modal.table}</h3>
                  <button className="btn-icon" onClick={() => setModal({ kind: 'none' })}><X size={16} /></button>
                </div>
                <div className="form-group"><label>Index Name</label><input value={indexName} onChange={(e) => setIndexName(e.target.value)} placeholder="idx_column_name" /></div>
                <div className="form-group"><label>Columns (comma separated)</label><input value={indexCols} onChange={(e) => setIndexCols(e.target.value)} placeholder="col1, col2" /></div>
                <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={indexUnique} onChange={(e) => setIndexUnique(e.target.checked)} style={{ width: 'auto', accentColor: 'var(--accent-orange)' }} />
                  <label style={{ margin: 0, textTransform: 'none', letterSpacing: 0, fontSize: 12, color: 'var(--text-secondary)' }}>Unique Index</label>
                </div>
                {ddlMessage && <div className={ddlMessage.type === 'success' ? 'success-message' : 'error-message'}>{ddlMessage.text}</div>}
                <div className="modal-actions">
                  <button className="btn btn-secondary" onClick={() => setModal({ kind: 'none' })}>Cancel</button>
                  <button className="btn btn-primary" onClick={handleAddIndex} disabled={ddlLoading || !indexName.trim() || !indexCols.trim()}>{ddlLoading ? <span className="loading-spinner" /> : null} Create Index</button>
                </div>
              </>
            )}
            {modal.kind === 'dropConfirm' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0, color: 'var(--accent-red)' }}>Confirm Drop</h3>
                  <button className="btn-icon" onClick={() => setModal({ kind: 'none' })}><X size={16} /></button>
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 8 }}>Are you sure you want to drop {modal.target}? This action cannot be undone.</p>
                <pre style={{ fontSize: 11, background: 'var(--bg-tertiary)', padding: 10, borderRadius: 4, color: 'var(--accent-red)', marginBottom: 12, overflow: 'auto' }}>{modal.ddl}</pre>
                {ddlMessage && <div className={ddlMessage.type === 'success' ? 'success-message' : 'error-message'}>{ddlMessage.text}</div>}
                <div className="modal-actions">
                  <button className="btn btn-secondary" onClick={() => setModal({ kind: 'none' })}>Cancel</button>
                  <button className="btn btn-danger" onClick={() => executeDdl(modal.ddl, modal.db)} disabled={ddlLoading}>{ddlLoading ? <span className="loading-spinner" /> : null} Drop</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
