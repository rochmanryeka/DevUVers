import React, { useState, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Send, Plus, Trash2, Clock, Save, FolderPlus, Folder, FolderOpen,
  BookOpen, Variable, ChevronRight, ChevronDown, MoreHorizontal,
  Download, Upload, X, Check, Settings, Globe, Edit2,
} from 'lucide-react';
import type {
  HttpMethod, KeyValuePair, ApiRequest, ApiResponse,
  ApiEnvironment, ApiHistoryEntry, ApiCollection, ApiFolder,
} from '../types';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: '#61affe', POST: '#49cc90', PUT: '#fca130', PATCH: '#50e3c2',
  DELETE: '#f93e3e', HEAD: '#9012fe', OPTIONS: '#0d5aa7',
};

const LS_COLLECTIONS = 'devuvers_api_collections';
const LS_API_HISTORY = 'devuvers_api_history';
const LS_API_ENVS    = 'devuvers_api_envs';

function loadJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) || '') as T; } catch { return fallback; }
}
function saveJson(key: string, val: unknown) { localStorage.setItem(key, JSON.stringify(val)); }

function newKv(): KeyValuePair { return { key: '', value: '', enabled: true }; }
function newRequest(name = 'New Request'): ApiRequest {
  return {
    id: crypto.randomUUID(), name, method: 'GET', url: '',
    headers: [newKv()], params: [newKv()], body: '', bodyType: 'none',
    createdAt: new Date().toISOString(),
  };
}
function newCollection(name: string): ApiCollection {
  return {
    id: crypto.randomUUID(), name, description: '',
    rootFolderIds: [], rootRequestIds: [],
    folders: {}, requests: {},
    createdAt: new Date().toISOString(),
  };
}
function newFolder(name: string): ApiFolder {
  return { id: crypto.randomUUID(), name, requestIds: [], folderIds: [] };
}

function resolveEnv(text: string, env: ApiEnvironment | null): string {
  if (!env) return text;
  let result = text;
  for (const v of env.variables) {
    if (v.enabled && v.key) result = result.split(`{{${v.key}}}`).join(v.value);
  }
  return result;
}

// ─── Postman v2.1 import/export ───────────────────────────────────────────────

function importPostmanCollection(json: Record<string, unknown>): ApiCollection {
  const info = json['info'] as Record<string, string>;
  const col = newCollection((info?.name as string) || 'Imported Collection');
  col.description = (info?.description as string) || '';

  function processItem(item: Record<string, unknown>): { reqId?: string; folderId?: string } {
    if (item['item']) {
      const folder = newFolder((item['name'] as string) || 'Folder');
      const items = (item['item'] as Record<string, unknown>[]) || [];
      for (const child of items) {
        const res = processItem(child);
        if (res.reqId) folder.requestIds.push(res.reqId);
        if (res.folderId) folder.folderIds.push(res.folderId);
      }
      col.folders[folder.id] = folder;
      return { folderId: folder.id };
    } else {
      const req = item['request'] as Record<string, unknown>;
      const rawUrl = req?.['url'];
      let urlStr = '';
      if (typeof rawUrl === 'string') urlStr = rawUrl;
      else if (rawUrl && typeof rawUrl === 'object') urlStr = (rawUrl as Record<string, unknown>)['raw'] as string || '';
      const rawHeaders = (req?.['header'] as Record<string, unknown>[]) || [];
      const headers: KeyValuePair[] = rawHeaders.map((h) => ({
        key: h['key'] as string || '',
        value: h['value'] as string || '',
        enabled: !(h['disabled'] as boolean),
      }));
      const rawBody = req?.['body'] as Record<string, unknown> | undefined;
      let body = '';
      let bodyType: ApiRequest['bodyType'] = 'none';
      if (rawBody) {
        if (rawBody['mode'] === 'raw') { body = (rawBody['raw'] as string) || ''; bodyType = 'text'; }
        if (rawBody['mode'] === 'raw' && ((rawBody['options'] as Record<string, Record<string, string>> | undefined)?.['raw']?.['language']) === 'json') bodyType = 'json';
        if (rawBody['mode'] === 'urlencoded') bodyType = 'form';
      }
      const rawParams = ((req?.['url'] as Record<string, unknown>)?.['query'] as Record<string, unknown>[]) || [];
      const params: KeyValuePair[] = rawParams.map(p => ({
        key: p['key'] as string || '',
        value: p['value'] as string || '',
        enabled: !(p['disabled'] as boolean),
      }));
      const apiReq: ApiRequest = {
        id: crypto.randomUUID(),
        name: (item['name'] as string) || 'Request',
        method: (req?.['method'] as HttpMethod) || 'GET',
        url: urlStr,
        headers: headers.length ? headers : [newKv()],
        params: params.length ? params : [newKv()],
        body, bodyType,
        createdAt: new Date().toISOString(),
      };
      col.requests[apiReq.id] = apiReq;
      return { reqId: apiReq.id };
    }
  }

  const items = (json['item'] as Record<string, unknown>[]) || [];
  for (const item of items) {
    const res = processItem(item);
    if (res.reqId) col.rootRequestIds.push(res.reqId);
    if (res.folderId) col.rootFolderIds.push(res.folderId);
  }
  return col;
}

function exportPostmanCollection(col: ApiCollection): Record<string, unknown> {
  function reqToItem(req: ApiRequest): Record<string, unknown> {
    return {
      name: req.name,
      request: {
        method: req.method,
        header: req.headers.filter(h => h.enabled && h.key).map(h => ({ key: h.key, value: h.value })),
        url: {
          raw: req.url,
          query: req.params.filter(p => p.enabled && p.key).map(p => ({ key: p.key, value: p.value })),
        },
        body: req.bodyType === 'none' ? undefined : {
          mode: req.bodyType === 'form' ? 'urlencoded' : 'raw',
          raw: req.body,
          options: req.bodyType === 'json' ? { raw: { language: 'json' } } : undefined,
        },
      },
    };
  }
  function folderToItem(folder: ApiFolder): Record<string, unknown> {
    return {
      name: folder.name,
      item: [
        ...folder.folderIds.map(fid => folderToItem(col.folders[fid])).filter(Boolean),
        ...folder.requestIds.map(rid => col.requests[rid]).filter(Boolean).map(reqToItem),
      ],
    };
  }
  return {
    info: {
      name: col.name,
      description: col.description,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [
      ...col.rootFolderIds.map(fid => folderToItem(col.folders[fid])).filter(Boolean),
      ...col.rootRequestIds.map(rid => col.requests[rid]).filter(Boolean).map(reqToItem),
    ],
  };
}

function importPostmanEnvironment(json: Record<string, unknown>): ApiEnvironment {
  const values = (json['values'] as Record<string, unknown>[]) || [];
  return {
    id: crypto.randomUUID(),
    name: (json['name'] as string) || 'Imported Env',
    variables: values.map(v => ({
      key: v['key'] as string || '',
      value: v['value'] as string || '',
      enabled: v['enabled'] !== false,
    })),
  };
}

// ─── KV Editor ───────────────────────────────────────────────────────────────

function KvEditor({ rows, onChange, onAdd, onDelete }: {
  rows: KeyValuePair[];
  onChange: (updated: KeyValuePair[]) => void;
  onAdd: () => void;
  onDelete: (i: number) => void;
}) {
  return (
    <div className="kv-editor">
      {rows.map((kv, i) => (
        <div key={i} className="kv-row">
          <input type="checkbox" checked={kv.enabled} onChange={e => {
            const next = [...rows]; next[i] = { ...kv, enabled: e.target.checked }; onChange(next);
          }} />
          <input className="kv-input" placeholder="Key" value={kv.key} onChange={e => {
            const next = [...rows]; next[i] = { ...kv, key: e.target.value }; onChange(next);
          }} />
          <input className="kv-input" placeholder="Value" value={kv.value} onChange={e => {
            const next = [...rows]; next[i] = { ...kv, value: e.target.value }; onChange(next);
          }} />
          <button className="btn-icon-sm" onClick={() => onDelete(i)}><Trash2 size={11} /></button>
        </div>
      ))}
      <button className="btn btn-sm btn-secondary" onClick={onAdd}><Plus size={12} /> Add Row</button>
    </div>
  );
}

// ─── Env Modal ────────────────────────────────────────────────────────────────

function EnvModal({ environments, activeEnv, onClose, onSave, onActivate, onImport }: {
  environments: ApiEnvironment[];
  activeEnv: string | null;
  onClose: () => void;
  onSave: (envs: ApiEnvironment[]) => void;
  onActivate: (id: string | null) => void;
  onImport: (env: ApiEnvironment) => void;
}) {
  const [envs, setEnvs] = useState<ApiEnvironment[]>(environments);
  const [selected, setSelected] = useState<string | null>(envs[0]?.id || null);
  const [localDialog, setLocalDialog] = useState<DialogState>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const currentEnv = envs.find(e => e.id === selected) || null;

  const update = (updated: ApiEnvironment) => setEnvs(envs.map(e => e.id === updated.id ? updated : e));

  const addEnv = () => {
    setLocalDialog({
      title: 'Environment name:',
      defaultVal: '',
      onConfirm: (name) => {
        const env: ApiEnvironment = { id: crypto.randomUUID(), name, variables: [newKv()] };
        setEnvs(prev => [...prev, env]);
        setSelected(env.id);
      }
    });
  };

  const deleteEnv = (id: string) => {
    const next = envs.filter(e => e.id !== id);
    setEnvs(next); if (selected === id) setSelected(next[0]?.id || null);
  };

  const exportEnv = (env: ApiEnvironment) => {
    const data = JSON.stringify({ id: env.id, name: env.name, values: env.variables.map(v => ({ key: v.key, value: v.value, enabled: v.enabled, type: 'default' })), _postman_variable_scope: 'environment' }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${env.name}.postman_environment.json`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-box env-modal">
        <div className="modal-header">
          <span>Manage Environments</span>
          <button className="btn-icon-sm" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="env-modal-body">
          <div className="env-list-col">
            {envs.map(env => (
              <div key={env.id} className={`env-list-item ${selected === env.id ? 'active' : ''}`} onClick={() => setSelected(env.id)}>
                <span className="env-list-name">{env.name}</span>
                <div className="env-list-actions">
                  {activeEnv === env.id
                    ? <button className="btn-icon-sm" title="Deactivate" onClick={e => { e.stopPropagation(); onActivate(null); }}><Check size={12} style={{color:'var(--accent-green)'}} /></button>
                    : <button className="btn-icon-sm" title="Set Active" onClick={e => { e.stopPropagation(); onActivate(env.id); }}><Globe size={12} /></button>
                  }
                  <button className="btn-icon-sm" title="Export" onClick={e => { e.stopPropagation(); exportEnv(env); }}><Download size={12} /></button>
                  <button className="btn-icon-sm danger" title="Delete" onClick={e => { e.stopPropagation(); deleteEnv(env.id); }}><Trash2 size={12} /></button>
                </div>
              </div>
            ))}
            <div className="env-list-footer">
              <button className="btn btn-sm btn-secondary" onClick={addEnv}><Plus size={12} /> New</button>
              <button className="btn btn-sm btn-secondary" onClick={() => fileRef.current?.click()}><Upload size={12} /> Import</button>
              <input ref={fileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={e => {
                const file = e.target.files?.[0]; if (!file) return;
                const reader = new FileReader();
                reader.onload = ev => {
                  try {
                    const parsed = JSON.parse(ev.target?.result as string) as Record<string, unknown>;
                    const imported = importPostmanEnvironment(parsed);
                    onImport(imported);
                    setEnvs(prev => [...prev, imported]);
                    setSelected(imported.id);
                  } catch { alert('Invalid environment file'); }
                };
                reader.readAsText(file); e.target.value = '';
              }} />
            </div>
          </div>
          <div className="env-vars-col">
            {!currentEnv && <div className="empty-text">Select an environment</div>}
            {currentEnv && (
              <>
                <div className="env-vars-header">
                  <input className="kv-input" value={currentEnv.name} onChange={e => update({ ...currentEnv, name: e.target.value })} style={{ fontWeight: 600, fontSize: 14 }} />
                  {activeEnv === currentEnv.id && <span className="env-active-badge">Active</span>}
                </div>
                <div className="env-vars-table-header"><span>KEY</span><span>VALUE</span></div>
                {currentEnv.variables.map((v, i) => (
                  <div key={i} className="kv-row" style={{ padding: '0 12px' }}>
                    <input type="checkbox" checked={v.enabled} onChange={e => { const vars = [...currentEnv.variables]; vars[i] = { ...v, enabled: e.target.checked }; update({ ...currentEnv, variables: vars }); }} />
                    <input className="kv-input" placeholder="variable_name" value={v.key} onChange={e => { const vars = [...currentEnv.variables]; vars[i] = { ...v, key: e.target.value }; update({ ...currentEnv, variables: vars }); }} />
                    <input className="kv-input" placeholder="value" value={v.value} onChange={e => { const vars = [...currentEnv.variables]; vars[i] = { ...v, value: e.target.value }; update({ ...currentEnv, variables: vars }); }} />
                    <button className="btn-icon-sm" onClick={() => { const vars = currentEnv.variables.filter((_, j) => j !== i); update({ ...currentEnv, variables: vars.length ? vars : [newKv()] }); }}><Trash2 size={11} /></button>
                  </div>
                ))}
                <div style={{ padding: '8px 12px' }}>
                  <button className="btn btn-sm btn-secondary" onClick={() => update({ ...currentEnv, variables: [...currentEnv.variables, newKv()] })}><Plus size={12} /> Add Variable</button>
                </div>
              </>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { onSave(envs); onClose(); }}>Save</button>
        </div>
      </div>
      {localDialog && <InputDialog state={localDialog} onClose={() => setLocalDialog(null)} />}
    </div>
  );
}

// ─── Input / Confirm Dialogs ─────────────────────────────────────────────────

type DialogState = { title: string; defaultVal?: string; onConfirm: (val: string) => void } | null;
type ConfirmState = { message: string; onConfirm: () => void } | null;

function InputDialog({ state, onClose }: { state: Exclude<DialogState, null>; onClose: () => void }) {
  const [val, setVal] = useState(state.defaultVal || '');
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="input-dialog-box">
        <div className="input-dialog-title">{state.title}</div>
        <input
          className="kv-input input-dialog-input"
          autoFocus
          value={val}
          onChange={e => setVal(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && val.trim()) { state.onConfirm(val.trim()); onClose(); }
            if (e.key === 'Escape') onClose();
          }}
        />
        <div className="input-dialog-actions">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { if (val.trim()) { state.onConfirm(val.trim()); onClose(); } }}>OK</button>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({ state, onClose }: { state: Exclude<ConfirmState, null>; onClose: () => void }) {
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="input-dialog-box">
        <div className="input-dialog-title">{state.message}</div>
        <div className="input-dialog-actions">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" style={{ background: 'var(--accent-red)', borderColor: 'var(--accent-red)' }} onClick={() => { state.onConfirm(); onClose(); }}>Delete</button>
        </div>
      </div>
    </div>
  );
}

// ─── Collection Tree ──────────────────────────────────────────────────────────

type CollectionTreeNode = { type: 'request'; colId: string; reqId: string } | { type: 'folder'; colId: string; folderId: string };

function FolderNode({ col, folder, onSelect, selectedId, depth, onAction }: {
  col: ApiCollection; folder: ApiFolder; onSelect: (n: CollectionTreeNode) => void;
  selectedId: string | null; depth: number;
  onAction: (action: string, node: CollectionTreeNode, name?: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div>
      <div className={`col-tree-item folder ${selectedId === folder.id ? 'active' : ''}`} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => setOpen(o => !o)}>
        <span className="col-tree-arrow">{open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}</span>
        {open ? <FolderOpen size={13} style={{ color: 'var(--accent-yellow)' }} /> : <Folder size={13} style={{ color: 'var(--accent-yellow)' }} />}
        <span className="col-tree-name">{folder.name}</span>
        <div className="col-tree-actions" onClick={e => e.stopPropagation()}>
          <div style={{ position: 'relative' }}>
            <button className="btn-icon-sm" onClick={() => setMenuOpen(m => !m)}><MoreHorizontal size={12} /></button>
            {menuOpen && (
              <div className="col-context-menu" onMouseLeave={() => setMenuOpen(false)}>
                <button onClick={() => { setMenuOpen(false); onAction('addRequest', { type: 'folder', colId: col.id, folderId: folder.id }); }}>Add Request</button>
                <button onClick={() => { setMenuOpen(false); onAction('addFolder', { type: 'folder', colId: col.id, folderId: folder.id }); }}>Add Sub-folder</button>
                <button onClick={() => { setMenuOpen(false); onAction('rename', { type: 'folder', colId: col.id, folderId: folder.id }, folder.name); }}>Rename</button>
                <button className="danger" onClick={() => { setMenuOpen(false); onAction('delete', { type: 'folder', colId: col.id, folderId: folder.id }); }}>Delete</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {open && (
        <>
          {folder.folderIds.map(fid => col.folders[fid] && <FolderNode key={fid} col={col} folder={col.folders[fid]} onSelect={onSelect} selectedId={selectedId} depth={depth + 1} onAction={onAction} />)}
          {folder.requestIds.map(rid => col.requests[rid] && <RequestNode key={rid} col={col} req={col.requests[rid]} onSelect={onSelect} selectedId={selectedId} depth={depth + 1} onAction={onAction} />)}
        </>
      )}
    </div>
  );
}

function RequestNode({ col, req, onSelect, selectedId, depth, onAction }: {
  col: ApiCollection; req: ApiRequest; onSelect: (n: CollectionTreeNode) => void;
  selectedId: string | null; depth: number;
  onAction: (action: string, node: CollectionTreeNode, name?: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const node: CollectionTreeNode = { type: 'request', colId: col.id, reqId: req.id };
  return (
    <div className={`col-tree-item request ${selectedId === req.id ? 'active' : ''}`} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => onSelect(node)}>
      <span className="col-method-tag" style={{ color: METHOD_COLORS[req.method] }}>{req.method.slice(0, 3)}</span>
      <span className="col-tree-name">{req.name}</span>
      <div className="col-tree-actions" onClick={e => e.stopPropagation()}>
        <div style={{ position: 'relative' }}>
          <button className="btn-icon-sm" onClick={() => setMenuOpen(m => !m)}><MoreHorizontal size={12} /></button>
          {menuOpen && (
            <div className="col-context-menu" onMouseLeave={() => setMenuOpen(false)}>
              <button onClick={() => { setMenuOpen(false); onAction('rename', node, req.name); }}>Rename</button>
              <button onClick={() => { setMenuOpen(false); onAction('duplicate', node); }}>Duplicate</button>
              <button className="danger" onClick={() => { setMenuOpen(false); onAction('delete', node); }}>Delete</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CollectionNode({ col, onSelect, selectedId, onAction }: {
  col: ApiCollection; onSelect: (n: CollectionTreeNode) => void;
  selectedId: string | null;
  onAction: (action: string, node: CollectionTreeNode & { colId: string }, name?: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="col-group">
      <div className="col-group-header" onClick={() => setOpen(o => !o)}>
        <span className="col-tree-arrow">{open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}</span>
        <BookOpen size={13} style={{ color: 'var(--accent-orange)' }} />
        <span className="col-group-name">{col.name}</span>
        <div className="col-tree-actions" onClick={e => e.stopPropagation()}>
          <div style={{ position: 'relative' }}>
            <button className="btn-icon-sm" onClick={() => setMenuOpen(m => !m)}><MoreHorizontal size={12} /></button>
            {menuOpen && (
              <div className="col-context-menu" onMouseLeave={() => setMenuOpen(false)}>
                <button onClick={() => { setMenuOpen(false); onAction('addRequest', { type: 'request', colId: col.id, reqId: '' }); }}>Add Request</button>
                <button onClick={() => { setMenuOpen(false); onAction('addFolder', { type: 'folder', colId: col.id, folderId: '' }); }}>Add Folder</button>
                <button onClick={() => { setMenuOpen(false); onAction('rename', { type: 'folder', colId: col.id, folderId: '' }, col.name); }}>Rename</button>
                <button onClick={() => { setMenuOpen(false); onAction('export', { type: 'folder', colId: col.id, folderId: '' }); }}>Export</button>
                <button className="danger" onClick={() => { setMenuOpen(false); onAction('deleteCol', { type: 'folder', colId: col.id, folderId: '' }); }}>Delete Collection</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {open && (
        <>
          {col.rootFolderIds.map(fid => col.folders[fid] && <FolderNode key={fid} col={col} folder={col.folders[fid]} onSelect={onSelect} selectedId={selectedId} depth={0} onAction={(act, node, name) => onAction(act, { ...node, colId: col.id }, name)} />)}
          {col.rootRequestIds.map(rid => col.requests[rid] && <RequestNode key={rid} col={col} req={col.requests[rid]} onSelect={onSelect} selectedId={selectedId} depth={0} onAction={(act, node, name) => onAction(act, { ...node, colId: col.id }, name)} />)}
        </>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export const ApiClient: React.FC = () => {
  const [collections, setCollections] = useState<ApiCollection[]>(() => loadJson(LS_COLLECTIONS, []));
  const [environments, setEnvironments] = useState<ApiEnvironment[]>(() => loadJson(LS_API_ENVS, []));
  const [history, setHistory] = useState<ApiHistoryEntry[]>(() => loadJson(LS_API_HISTORY, []));
  const [activeEnv, setActiveEnv] = useState<string | null>(null);
  const [showEnvModal, setShowEnvModal] = useState(false);
  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [request, setRequest] = useState<ApiRequest>(newRequest);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeColId, setActiveColId] = useState<string | null>(null);
  const [response, setResponse] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reqTab, setReqTab] = useState<'params' | 'headers' | 'body'>('params');
  const [resTab, setResTab] = useState<'body' | 'headers'>('body');
  const [sidePanel, setSidePanel] = useState<'collections' | 'history'>('collections');
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [reqHeightPct, setReqHeightPct] = useState(45);
  const importFileRef = useRef<HTMLInputElement>(null);
  const reqResRef = useRef<HTMLDivElement>(null);

  const currentEnv = environments.find(e => e.id === activeEnv) || null;
  const persist = (cols: ApiCollection[]) => { setCollections(cols); saveJson(LS_COLLECTIONS, cols); };
  const persistEnvs = (envs: ApiEnvironment[]) => { setEnvironments(envs); saveJson(LS_API_ENVS, envs); };
  const persistHist = (hist: ApiHistoryEntry[]) => { setHistory(hist); saveJson(LS_API_HISTORY, hist); };

  const showDialog = (title: string, defaultVal: string, onConfirm: (val: string) => void) =>
    setDialogState({ title, defaultVal, onConfirm });
  const showConfirm = (message: string, onConfirm: () => void) =>
    setConfirmState({ message, onConfirm });

  const handleColAction = useCallback((action: string, node: { type: string; colId: string; reqId?: string; folderId?: string }, name?: string) => {
    const colIdx = collections.findIndex(c => c.id === node.colId);
    if (colIdx === -1 && action !== 'deleteCol') return;
    const source = collections[colIdx];
    const col = source ? { ...source, folders: { ...source.folders }, requests: { ...source.requests } } : null;

    if (action === 'addRequest') {
      if (!col) return;
      const req = newRequest();
      col.requests[req.id] = req;
      if (node.folderId && col.folders[node.folderId]) {
        col.folders[node.folderId] = { ...col.folders[node.folderId], requestIds: [...col.folders[node.folderId].requestIds, req.id] };
      } else { col.rootRequestIds = [...col.rootRequestIds, req.id]; }
      persist(collections.map((c, i) => i === colIdx ? col : c));
      setRequest(req); setSelectedId(req.id); setActiveColId(col.id);

    } else if (action === 'addFolder') {
      if (!col) return;
      showDialog('Folder name:', '', n => {
        const folder = newFolder(n);
        const updatedCol = { ...col, folders: { ...col.folders } };
        updatedCol.folders[folder.id] = folder;
        if (node.folderId && updatedCol.folders[node.folderId]) {
          updatedCol.folders[node.folderId] = { ...updatedCol.folders[node.folderId], folderIds: [...updatedCol.folders[node.folderId].folderIds, folder.id] };
        } else { updatedCol.rootFolderIds = [...updatedCol.rootFolderIds, folder.id]; }
        persist(collections.map((c, i) => i === colIdx ? updatedCol : c));
      });

    } else if (action === 'rename') {
      if (!col) return;
      showDialog('New name:', name || '', n => {
        const updatedCol = { ...col, folders: { ...col.folders }, requests: { ...col.requests } };
        if (node.type === 'request' && node.reqId && updatedCol.requests[node.reqId]) {
          updatedCol.requests[node.reqId] = { ...updatedCol.requests[node.reqId], name: n };
          if (selectedId === node.reqId) setRequest(r => ({ ...r, name: n }));
        } else if (node.type === 'folder' && node.folderId && updatedCol.folders[node.folderId]) {
          updatedCol.folders[node.folderId] = { ...updatedCol.folders[node.folderId], name: n };
        } else { updatedCol.name = n; }
        persist(collections.map((c, i) => i === colIdx ? updatedCol : c));
      });

    } else if (action === 'duplicate') {
      if (!col || !node.reqId) return;
      const orig = col.requests[node.reqId]; if (!orig) return;
      const dup = { ...orig, id: crypto.randomUUID(), name: orig.name + ' (copy)', createdAt: new Date().toISOString() };
      col.requests[dup.id] = dup; col.rootRequestIds = [...col.rootRequestIds, dup.id];
      persist(collections.map((c, i) => i === colIdx ? col : c));

    } else if (action === 'delete') {
      if (!col) return;
      if (node.type === 'request' && node.reqId) {
        delete col.requests[node.reqId];
        col.rootRequestIds = col.rootRequestIds.filter(id => id !== node.reqId);
        for (const fid of Object.keys(col.folders)) {
          col.folders[fid] = { ...col.folders[fid], requestIds: col.folders[fid].requestIds.filter(id => id !== node.reqId) };
        }
        if (selectedId === node.reqId) { setRequest(newRequest()); setSelectedId(null); }
      } else if (node.type === 'folder' && node.folderId) {
        delete col.folders[node.folderId];
        col.rootFolderIds = col.rootFolderIds.filter(id => id !== node.folderId);
      }
      persist(collections.map((c, i) => i === colIdx ? col : c));

    } else if (action === 'deleteCol') {
      showConfirm(`Delete collection "${collections[colIdx]?.name}"?`, () => persist(collections.filter((_, i) => i !== colIdx)));

    } else if (action === 'export') {
      if (!col) return;
      const data = JSON.stringify(exportPostmanCollection(col), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `${col.name}.postman_collection.json`; a.click();
      URL.revokeObjectURL(url);
    }
  }, [collections, selectedId]);

  const selectRequest = (node: CollectionTreeNode) => {
    if (node.type !== 'request') return;
    const col = collections.find(c => c.id === node.colId); if (!col) return;
    const req = col.requests[node.reqId]; if (!req) return;
    setRequest({ ...req }); setSelectedId(req.id); setActiveColId(col.id); setResponse(null); setError('');
  };

  const saveCurrentRequest = () => {
    if (!activeColId) {
      showDialog('New collection name:', '', colName => {
        const col = newCollection(colName);
        const req = { ...request, id: selectedId || crypto.randomUUID(), createdAt: request.createdAt || new Date().toISOString() };
        col.requests[req.id] = req; col.rootRequestIds = [req.id];
        persist([...collections, col]);
        setRequest(req); setSelectedId(req.id); setActiveColId(col.id);
      });
      return;
    }
    const colIdx = collections.findIndex(c => c.id === activeColId); if (colIdx === -1) return;
    const col = { ...collections[colIdx], requests: { ...collections[colIdx].requests } };
    if (selectedId && col.requests[selectedId]) {
      col.requests[selectedId] = { ...request, id: selectedId };
    } else {
      const req = { ...request, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      col.requests[req.id] = req; col.rootRequestIds = [...col.rootRequestIds, req.id];
      setRequest(req); setSelectedId(req.id);
    }
    persist(collections.map((c, i) => i === colIdx ? col : c));
  };

  const sendRequest = useCallback(async () => {
    setLoading(true); setError(''); setResponse(null);
    try {
      let url = resolveEnv(request.url, currentEnv);
      const enabledParams = request.params.filter(p => p.enabled && p.key);
      if (enabledParams.length) {
        const qs = enabledParams.map(p => `${encodeURIComponent(resolveEnv(p.key, currentEnv))}=${encodeURIComponent(resolveEnv(p.value, currentEnv))}`).join('&');
        url += (url.includes('?') ? '&' : '?') + qs;
      }
      const headers: Record<string, string> = {};
      for (const h of request.headers) { if (h.enabled && h.key) headers[resolveEnv(h.key, currentEnv)] = resolveEnv(h.value, currentEnv); }
      let body: string | null = null;
      if (['POST', 'PUT', 'PATCH'].includes(request.method) && request.bodyType !== 'none') {
        body = resolveEnv(request.body, currentEnv);
        if (request.bodyType === 'json' && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
      }
      const resp = await invoke<{ status: number; status_text: string; headers: Record<string, string>; body: string; time_ms: number; size: number; }>('send_http_request', { method: request.method, url, headers, body });
      const apiResp: ApiResponse = { status: resp.status, statusText: resp.status_text, headers: resp.headers, body: resp.body, time: resp.time_ms, size: resp.size };
      setResponse(apiResp);
      const entry: ApiHistoryEntry = { id: crypto.randomUUID(), request: { ...request }, response: apiResp, timestamp: new Date().toISOString() };
      persistHist([entry, ...history].slice(0, 100));
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  }, [request, currentEnv, history]);

  const bodyFormatted = (() => {
    if (!response) return ''; try { return JSON.stringify(JSON.parse(response.body), null, 2); } catch { return response.body; }
  })();
  const statusColor = response ? (response.status < 300 ? 'var(--accent-green)' : response.status < 400 ? 'var(--accent-yellow)' : 'var(--accent-red)') : '';

  const importHandler = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const parsed = JSON.parse(ev.target?.result as string) as Record<string, unknown>;
        const info = parsed['info'] as Record<string, unknown> | undefined;
        if (parsed['_postman_variable_scope'] || (parsed['values'] && !parsed['item'])) {
          const env = importPostmanEnvironment(parsed);
          persistEnvs([...environments, env]);
          setActiveEnv(env.id);
        } else if (info?.['schema']?.toString().includes('collection') || parsed['item']) {
          const col = importPostmanCollection(parsed);
          persist([...collections, col]);
        } else {
          alert('Unrecognized file. Use a Postman Collection v2.1 or Environment JSON.');
        }
      } catch (err) { alert('Import failed: ' + err); }
    };
    reader.readAsText(file); e.target.value = '';
  };

  const onSidebarDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (me: MouseEvent) => {
      setSidebarWidth(Math.max(160, Math.min(400, startW + me.clientX - startX)));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [sidebarWidth]);

  const onReqDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const container = reqResRef.current;
    if (!container) return;
    const startY = e.clientY;
    const startH = reqHeightPct;
    const containerH = container.clientHeight;
    const onMove = (me: MouseEvent) => {
      setReqHeightPct(Math.max(15, Math.min(80, startH + ((me.clientY - startY) / containerH) * 100)));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [reqHeightPct]);

  return (
    <div className="apiclient-layout">
      <div className="apiclient-body-area">

        {/* ── Left Sidebar ── */}
        <div className="apiclient-col-sidebar" style={{ width: sidebarWidth }}>
          <div className="apiclient-col-sidebar-tabs">
            <button className={sidePanel === 'collections' ? 'active' : ''} onClick={() => setSidePanel('collections')}><BookOpen size={12} /> Collections</button>
            <button className={sidePanel === 'history' ? 'active' : ''} onClick={() => setSidePanel('history')}><Clock size={12} /> History</button>
          </div>

          {sidePanel === 'collections' && (
            <div className="apiclient-col-sidebar-content">
              <div className="col-sidebar-actions">
                <button className="btn btn-sm btn-secondary" onClick={() => showDialog('Collection name:', '', n => persist([...collections, newCollection(n)]))}>
                  <FolderPlus size={12} /> New Collection
                </button>
              </div>
              {collections.length === 0 && <div className="empty-text" style={{ padding: 16, fontSize: 12 }}>No collections yet. Create one or import from Postman.</div>}
              {collections.map(col => (
                <CollectionNode key={col.id} col={col} onSelect={selectRequest} selectedId={selectedId} onAction={handleColAction} />
              ))}
            </div>
          )}

          {sidePanel === 'history' && (
            <div className="apiclient-col-sidebar-content">
              {history.length > 0 && (
                <div style={{ padding: '8px 12px' }}>
                  <button className="btn btn-sm btn-secondary" onClick={() => persistHist([])}><Trash2 size={12} /> Clear</button>
                </div>
              )}
              {history.length === 0 && <div className="empty-text" style={{ padding: 16, fontSize: 12 }}>No history yet</div>}
              {history.map(h => (
                <div key={h.id} className="apiclient-history-item" onClick={() => { setRequest({ ...h.request }); setSelectedId(null); setActiveColId(null); setResponse(h.response); setError(''); }}>
                  <span className="method-badge" style={{ color: METHOD_COLORS[h.request.method] }}>{h.request.method}</span>
                  <span className="history-url">{h.request.name || h.request.url}</span>
                  <span className="history-status" style={{ color: h.response.status < 300 ? 'var(--accent-green)' : 'var(--accent-red)' }}>{h.response.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="panel-resize-handle" onMouseDown={onSidebarDrag} />

        {/* ── Main Panel ── */}
        <div className="apiclient-main">

          {/* Top bar: request name + env + import */}
          <div className="apiclient-top-bar">
            <Edit2 size={12} style={{ opacity: 0.4, flexShrink: 0 }} />
            <input className="apiclient-req-name-input" value={request.name} onChange={e => setRequest({ ...request, name: e.target.value })} placeholder="Request name" />
            <span className="env-bar-sep" />
            <Variable size={12} style={{ flexShrink: 0, opacity: 0.6 }} />
            <select className="apiclient-env-select" value={activeEnv || ''} onChange={e => setActiveEnv(e.target.value || null)}>
              <option value="">No Environment</option>
              {environments.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <button className="btn btn-sm btn-secondary" onClick={() => setShowEnvModal(true)}><Settings size={12} /> Manage</button>
            <span className="env-bar-sep" />
            <button className="btn btn-sm btn-secondary" onClick={() => importFileRef.current?.click()}><Upload size={12} /> Import</button>
            <input ref={importFileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={importHandler} />
          </div>

          {/* URL bar */}
          <div className="apiclient-urlbar">
            <select className="apiclient-method" value={request.method} onChange={e => setRequest({ ...request, method: e.target.value as HttpMethod })} style={{ color: METHOD_COLORS[request.method] }}>
              {METHODS.map(m => <option key={m} value={m} style={{ color: METHOD_COLORS[m] }}>{m}</option>)}
            </select>
            <input
              className="apiclient-url-input"
              placeholder="https://api.example.com/endpoint  (use {{variable}} for env vars)"
              value={request.url}
              onChange={e => setRequest({ ...request, url: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') sendRequest(); }}
            />
            <button className="btn btn-primary apiclient-send" onClick={sendRequest} disabled={loading || !request.url}>
              {loading ? <span className="loading-spinner-inline" /> : <Send size={14} />} Send
            </button>
            <button className="btn btn-secondary btn-sm" onClick={saveCurrentRequest} title="Save to collection"><Save size={14} /></button>
          </div>

          {/* Request / Response resizable vertical split */}
          <div className="apiclient-req-res-area" ref={reqResRef}>

            {/* Request pane */}
            <div className="apiclient-req-pane" style={{ height: `${reqHeightPct}%` }}>
              <div className="apiclient-req-tabs">
                {(['params', 'headers', 'body'] as const).map(t => (
                  <button key={t} className={`apiclient-req-tab ${reqTab === t ? 'active' : ''}`} onClick={() => setReqTab(t)}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                    {t === 'params' && request.params.filter(p => p.enabled && p.key).length > 0 && <span className="badge">{request.params.filter(p => p.enabled && p.key).length}</span>}
                    {t === 'headers' && request.headers.filter(h => h.enabled && h.key).length > 0 && <span className="badge">{request.headers.filter(h => h.enabled && h.key).length}</span>}
                  </button>
                ))}
              </div>
              <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
                {reqTab === 'params' && <KvEditor rows={request.params} onChange={rows => setRequest({ ...request, params: rows })} onAdd={() => setRequest({ ...request, params: [...request.params, newKv()] })} onDelete={i => setRequest({ ...request, params: request.params.filter((_, j) => j !== i).length ? request.params.filter((_, j) => j !== i) : [newKv()] })} />}
                {reqTab === 'headers' && <KvEditor rows={request.headers} onChange={rows => setRequest({ ...request, headers: rows })} onAdd={() => setRequest({ ...request, headers: [...request.headers, newKv()] })} onDelete={i => setRequest({ ...request, headers: request.headers.filter((_, j) => j !== i).length ? request.headers.filter((_, j) => j !== i) : [newKv()] })} />}
                {reqTab === 'body' && (
                  <div className="body-editor">
                    <div className="body-type-bar">
                      {(['none', 'json', 'form', 'text'] as const).map(bt => (
                        <button key={bt} className={`btn btn-sm ${request.bodyType === bt ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setRequest({ ...request, bodyType: bt })}>
                          {bt === 'none' ? 'None' : bt === 'json' ? 'JSON' : bt === 'form' ? 'Form-urlencoded' : 'Text'}
                        </button>
                      ))}
                    </div>
                    {request.bodyType !== 'none' && (
                      <textarea
                        className="util-textarea"
                        style={{ flex: 1, resize: 'none', minHeight: 0 }}
                        placeholder={request.bodyType === 'json' ? '{\n  "key": "value"\n}' : 'Body...'}
                        value={request.body}
                        onChange={e => setRequest({ ...request, body: e.target.value })}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="panel-resize-handle-h" onMouseDown={onReqDrag} />

            {/* Response pane */}
            <div className="apiclient-res-pane">
              {error && <div className="apiclient-error">{error}</div>}
              {!response && !error && (
                <div className="apiclient-res-empty">
                  <Send size={28} style={{ opacity: 0.2 }} />
                  <span>Send a request to see the response</span>
                </div>
              )}
              {response && (
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                  <div className="apiclient-res-meta">
                    <span className="res-status" style={{ color: statusColor }}>{response.status} {response.statusText}</span>
                    <span className="res-time"><Clock size={11} /> {response.time}ms</span>
                    <span className="res-size">{(response.size / 1024).toFixed(2)} KB</span>
                    <button className="btn btn-sm btn-secondary" style={{ marginLeft: 'auto' }} onClick={() => {
                      const blob = new Blob([response.body], { type: 'text/plain' });
                      const url = URL.createObjectURL(blob); const a = document.createElement('a');
                      a.href = url; a.download = 'response.json'; a.click(); URL.revokeObjectURL(url);
                    }}><Download size={12} /> Save</button>
                  </div>
                  <div className="apiclient-res-tabs">
                    <button className={`apiclient-req-tab ${resTab === 'body' ? 'active' : ''}`} onClick={() => setResTab('body')}>Body</button>
                    <button className={`apiclient-req-tab ${resTab === 'headers' ? 'active' : ''}`} onClick={() => setResTab('headers')}>Headers <span className="badge">{Object.keys(response.headers).length}</span></button>
                  </div>
                  {resTab === 'body' && <pre className="apiclient-res-body">{bodyFormatted}</pre>}
                  {resTab === 'headers' && (
                    <div className="apiclient-res-headers" style={{ overflow: 'auto', flex: 1 }}>
                      {Object.entries(response.headers).map(([k, v]) => (
                        <div key={k} className="res-header-row"><span className="res-header-key">{k}</span><span className="res-header-val">{v}</span></div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>
        </div>

      </div>

      {/* Modals */}
      {dialogState && <InputDialog state={dialogState} onClose={() => setDialogState(null)} />}
      {confirmState && <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />}
      {showEnvModal && (
        <EnvModal
          environments={environments}
          activeEnv={activeEnv}
          onClose={() => setShowEnvModal(false)}
          onSave={persistEnvs}
          onActivate={setActiveEnv}
          onImport={env => persistEnvs([...environments, env])}
        />
      )}
    </div>
  );
};
