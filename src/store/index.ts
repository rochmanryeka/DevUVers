import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import type {
  ConnectionConfig,
  QueryResult,
  SchemaInfo,
  IndexInfo,
  ForeignKeyInfo,
  QueryHistoryEntry,
  ConnectionMetrics,
  Tab,
  TabType,
  ServerInfo,
  SavedQuery,
} from '../types';

const LS_CONNECTIONS = 'datadeck_connections';
const LS_SAVED_QUERIES = 'datadeck_saved_queries';
const LS_SETTINGS = 'datadeck_settings';
const LS_GOOGLE_AUTH = 'datadeck_google_auth';
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string;
const GOOGLE_CLIENT_SECRET = import.meta.env.VITE_GOOGLE_CLIENT_SECRET as string;

function loadConnectionsFromStorage(): ConnectionConfig[] {
  try {
    const raw = localStorage.getItem(LS_CONNECTIONS);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveConnectionsToStorage(conns: ConnectionConfig[]) {
  try { localStorage.setItem(LS_CONNECTIONS, JSON.stringify(conns)); } catch {}
}

function loadSavedQueriesFromStorage(): SavedQuery[] {
  try {
    const raw = localStorage.getItem(LS_SAVED_QUERIES);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveSavedQueriesToStorage(queries: SavedQuery[]) {
  try { localStorage.setItem(LS_SAVED_QUERIES, JSON.stringify(queries)); } catch {}
}

interface AppSettings {
  groqApiKey: string;
  aiModel: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  groqApiKey: '',
  aiModel: 'llama-3.3-70b-versatile',
};

function loadSettingsFromStorage(): AppSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

function saveSettingsToStorage(s: AppSettings) {
  try { localStorage.setItem(LS_SETTINGS, JSON.stringify(s)); } catch {}
}

interface GoogleAuthData {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string;
  name: string;
  picture: string;
}

function loadGoogleAuth(): GoogleAuthData | null {
  try {
    const raw = localStorage.getItem(LS_GOOGLE_AUTH);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveGoogleAuth(data: GoogleAuthData | null) {
  try {
    if (data) localStorage.setItem(LS_GOOGLE_AUTH, JSON.stringify(data));
    else localStorage.removeItem(LS_GOOGLE_AUTH);
  } catch {}
}

interface AppState {
  // Connections
  connections: ConnectionConfig[];
  activeConnectionId: string | null;

  // Tabs
  tabs: Tab[];
  activeTabId: string | null;

  // Query
  queryResult: QueryResult | null;
  queryLoading: boolean;
  queryError: string | null;

  // Explorer
  databases: string[];
  tables: string[];
  schema: SchemaInfo | null;
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  selectedDatabase: string | null;
  activeQueryDatabase: string | null;

  // Saved Queries
  savedQueries: SavedQuery[];

  // History
  history: QueryHistoryEntry[];

  // Metrics
  metrics: ConnectionMetrics[];

  // Server Info (dashboard)
  serverInfo: ServerInfo | null;
  serverInfoLoading: boolean;
  serverInfoError: string | null;

  // Connection modal
  showConnectionModal: boolean;

  // Settings
  groqApiKey: string;
  aiModel: string;
  saveSettings: (settings: { groqApiKey?: string; aiModel?: string }) => void;

  // Actions
  setShowConnectionModal: (show: boolean) => void;
  fetchConnections: () => Promise<void>;
  createConnection: (config: Omit<ConnectionConfig, 'id'>) => Promise<string>;
  testConnection: (config: Omit<ConnectionConfig, 'id'>) => Promise<boolean>;
  removeConnection: (id: string) => Promise<void>;
  setActiveConnection: (id: string | null) => void;

  addTab: (type: TabType, title: string, singleton?: boolean) => void;
  removeTab: (id: string) => void;
  setActiveTab: (id: string) => void;

  executeQuery: (connectionId: string, query: string) => Promise<void>;
  fetchDatabases: (connectionId: string) => Promise<void>;
  fetchTables: (connectionId: string, database: string) => Promise<void>;
  fetchSchema: (connectionId: string, database: string, table: string) => Promise<void>;
  fetchIndexes: (connectionId: string, database: string, table: string) => Promise<void>;
  fetchForeignKeys: (connectionId: string, database: string, table: string) => Promise<void>;
  setSelectedDatabase: (db: string | null) => void;
  setActiveQueryDatabase: (db: string | null) => void;

  fetchHistory: (connectionId?: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  fetchMetrics: (connectionId?: string) => Promise<void>;
  fetchServerInfo: (connectionId: string) => Promise<void>;

  // Saved Queries
  saveQuery: (name: string, query: string, connectionId?: string) => void;
  deleteSavedQuery: (id: string) => void;

  // Google Sync
  googleAuth: GoogleAuthData | null;
  googleSyncing: boolean;
  googleSyncError: string | null;
  googleLastSync: string | null;
  googleLogin: () => Promise<void>;
  googleLogout: () => void;
  googleSyncPush: () => Promise<void>;
  googleSyncPull: () => Promise<void>;
}

let tabCounter = 0;

export const useAppStore = create<AppState>((set, get) => ({
  connections: [],
  activeConnectionId: null,
  tabs: [{ id: 'tab-0', type: 'query', title: 'Query' }],
  activeTabId: 'tab-0',
  queryResult: null,
  queryLoading: false,
  queryError: null,
  databases: [],
  tables: [],
  schema: null,
  indexes: [],
  foreignKeys: [],
  selectedDatabase: null,
  activeQueryDatabase: null,
  savedQueries: loadSavedQueriesFromStorage(),
  history: [],
  metrics: [],
  serverInfo: null,
  serverInfoLoading: false,
  serverInfoError: null,
  showConnectionModal: false,

  groqApiKey: loadSettingsFromStorage().groqApiKey,
  aiModel: loadSettingsFromStorage().aiModel,

  setShowConnectionModal: (show) => set({ showConnectionModal: show }),

  saveSettings: ({ groqApiKey, aiModel }) => {
    const current: AppSettings = {
      groqApiKey: get().groqApiKey,
      aiModel: get().aiModel,
    };
    const updated = {
      ...current,
      ...(groqApiKey !== undefined && { groqApiKey }),
      ...(aiModel !== undefined && { aiModel }),
    };
    set(updated);
    saveSettingsToStorage(updated);
    get().googleSyncPush();
  },

  fetchConnections: async () => {
    try {
      // First seed the in-memory Rust store from localStorage
      const persisted = loadConnectionsFromStorage();
      for (const conn of persisted) {
        try {
          await invoke('create_connection', {
            name: conn.name,
            dbType: conn.db_type,
            host: conn.host,
            port: conn.port,
            username: conn.username,
            password: conn.password,
            database: conn.database || null,
            useSsl: conn.use_ssl || false,
          });
        } catch { /* already exists or failed — ignore */ }
      }
      const connections = await invoke<ConnectionConfig[]>('get_connections');
      set({ connections });
      // Keep localStorage in sync with what the backend knows
      saveConnectionsToStorage(connections);
    } catch (e) {
      // Fallback: at least show persisted connections from localStorage
      const persisted = loadConnectionsFromStorage();
      if (persisted.length > 0) set({ connections: persisted });
      console.error('Failed to fetch connections:', e);
    }
  },

  createConnection: async (config) => {
    const id = await invoke<string>('create_connection', {
      name: config.name,
      dbType: config.db_type,
      host: config.host,
      port: config.port,
      username: config.username,
      password: config.password,
      database: config.database || null,
      useSsl: config.use_ssl || false,
    });
    // Fetch directly from Rust — do NOT call fetchConnections() which would re-seed from localStorage
    const connections = await invoke<ConnectionConfig[]>('get_connections');
    set({ connections });
    saveConnectionsToStorage(connections);
    get().googleSyncPush();
    return id;
  },

  testConnection: async (config) => {
    return await invoke<boolean>('test_connection', {
      name: config.name,
      dbType: config.db_type,
      host: config.host,
      port: config.port,
      username: config.username,
      password: config.password,
      database: config.database || null,
      useSsl: config.use_ssl || false,
    });
  },

  removeConnection: async (id) => {
    await invoke('remove_connection', { connectionId: id });
    if (get().activeConnectionId === id) {
      set({ activeConnectionId: null, databases: [], tables: [], schema: null });
    }
    // Fetch directly from Rust — do NOT call fetchConnections() which would re-seed from localStorage
    const connections = await invoke<ConnectionConfig[]>('get_connections');
    set({ connections });
    saveConnectionsToStorage(connections);
    get().googleSyncPush();
  },

  setActiveConnection: (id) => {
    set({ activeConnectionId: id, databases: [], tables: [], schema: null, indexes: [], foreignKeys: [], selectedDatabase: null, activeQueryDatabase: null });
    if (id) {
      get().fetchDatabases(id);
    }
  },

  addTab: (type, title, singleton = false) => {
    if (singleton) {
      const existing = get().tabs.find(t => t.type === type);
      if (existing) { set({ activeTabId: existing.id }); return; }
    }
    tabCounter++;
    const newTab: Tab = {
      id: `tab-${tabCounter}`,
      type,
      title,
      connectionId: get().activeConnectionId || undefined,
    };
    set((state) => ({
      tabs: [...state.tabs, newTab],
      activeTabId: newTab.id,
    }));
  },

  removeTab: (id) => {
    set((state) => {
      const newTabs = state.tabs.filter((t) => t.id !== id);
      let newActiveId = state.activeTabId;
      if (state.activeTabId === id) {
        newActiveId = newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null;
      }
      return { tabs: newTabs, activeTabId: newActiveId };
    });
  },

  setActiveTab: (id) => set({ activeTabId: id }),

  executeQuery: async (connectionId, query) => {
    set({ queryLoading: true, queryError: null });
    try {
      const { activeQueryDatabase } = get();
      const result = await invoke<QueryResult>('run_query', {
        connectionId,
        query,
        database: activeQueryDatabase ?? null,
      });
      set({ queryResult: result, queryLoading: false });
    } catch (e) {
      set({ queryError: String(e), queryLoading: false });
    }
  },

  fetchDatabases: async (connectionId) => {
    try {
      const databases = await invoke<string[]>('list_databases', { connectionId });
      set({ databases });
    } catch (e) {
      console.error('Failed to fetch databases:', e);
    }
  },

  fetchTables: async (connectionId, database) => {
    try {
      const tables = await invoke<string[]>('list_tables', {
        connectionId,
        database,
      });
      set({ tables });
    } catch (e) {
      console.error('Failed to fetch tables:', e);
    }
  },

  fetchSchema: async (connectionId, database, table) => {
    try {
      const schema = await invoke<SchemaInfo>('get_schema', {
        connectionId,
        database,
        table,
      });
      set({ schema });
    } catch (e) {
      console.error('Failed to fetch schema:', e);
    }
  },

  fetchIndexes: async (connectionId, database, table) => {
    try {
      const indexes = await invoke<IndexInfo[]>('get_indexes', {
        connectionId,
        database,
        table,
      });
      set({ indexes });
    } catch (e) {
      console.error('Failed to fetch indexes:', e);
      set({ indexes: [] });
    }
  },

  fetchForeignKeys: async (connectionId, database, table) => {
    try {
      const foreignKeys = await invoke<ForeignKeyInfo[]>('get_foreign_keys', {
        connectionId,
        database,
        table,
      });
      set({ foreignKeys });
    } catch (e) {
      console.error('Failed to fetch foreign keys:', e);
      set({ foreignKeys: [] });
    }
  },

  setSelectedDatabase: (db) => set({ selectedDatabase: db }),
  setActiveQueryDatabase: (db) => set({ activeQueryDatabase: db }),

  fetchHistory: async (connectionId) => {
    try {
      const history = await invoke<QueryHistoryEntry[]>('get_query_history', {
        connectionId: connectionId || null,
        limit: 100,
      });
      set({ history });
    } catch (e) {
      console.error('Failed to fetch history:', e);
    }
  },

  clearHistory: async () => {
    try {
      await invoke('clear_history');
      set({ history: [] });
    } catch (e) {
      console.error('Failed to clear history:', e);
    }
  },

  fetchMetrics: async (connectionId) => {
    try {
      const metrics = await invoke<ConnectionMetrics[]>('get_metrics', {
        connectionId: connectionId || null,
      });
      set({ metrics });
    } catch (e) {
      console.error('Failed to fetch metrics:', e);
    }
  },

  fetchServerInfo: async (connectionId) => {
    set({ serverInfoLoading: true, serverInfoError: null });
    try {
      const serverInfo = await invoke<ServerInfo>('get_server_info', { connectionId });
      set({ serverInfo, serverInfoLoading: false });
    } catch (e) {
      set({ serverInfoError: String(e), serverInfoLoading: false });
    }
  },

  saveQuery: (name, query, connectionId) => {
    const newQuery: SavedQuery = {
      id: `sq-${Date.now()}`,
      name,
      query,
      connectionId,
      createdAt: new Date().toISOString(),
    };
    const updated = [...get().savedQueries, newQuery];
    set({ savedQueries: updated });
    saveSavedQueriesToStorage(updated);
    get().googleSyncPush();
  },

  deleteSavedQuery: (id) => {
    const updated = get().savedQueries.filter((q) => q.id !== id);
    set({ savedQueries: updated });
    saveSavedQueriesToStorage(updated);
    get().googleSyncPush();
  },

  // Google Sync
  googleAuth: loadGoogleAuth(),
  googleSyncing: false,
  googleSyncError: null,
  googleLastSync: null,

  googleLogin: async () => {
    try {
      const code = await invoke<string>('google_auth_start', { clientId: GOOGLE_CLIENT_ID });
      const result = await invoke<{
        access_token: string;
        refresh_token: string;
        expires_in: number;
        email: string;
        name: string;
        picture: string;
      }>('google_auth_exchange', { code, clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET });

      const auth: GoogleAuthData = {
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        expiresAt: Date.now() + (result.expires_in * 1000),
        email: result.email,
        name: result.name,
        picture: result.picture,
      };
      saveGoogleAuth(auth);
      set({ googleAuth: auth, googleSyncError: null });

      // Pull on login
      await get().googleSyncPull();
    } catch (e) {
      set({ googleSyncError: String(e) });
      throw e;
    }
  },

  googleLogout: () => {
    saveGoogleAuth(null);
    set({ googleAuth: null, googleSyncError: null, googleLastSync: null });
  },

  googleSyncPush: async () => {
    const auth = get().googleAuth;
    if (!auth) return;

    // Don't overlap syncs
    if (get().googleSyncing) return;
    set({ googleSyncing: true, googleSyncError: null });

    try {
      let token = auth.accessToken;
      // Refresh if expired
      if (Date.now() >= auth.expiresAt - 60000) {
        const refreshed = await invoke<{ access_token: string; expires_in: number }>('google_refresh_token', {
          refreshToken: auth.refreshToken,
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
        });
        token = refreshed.access_token;
        const updated = { ...auth, accessToken: token, expiresAt: Date.now() + (refreshed.expires_in * 1000) };
        saveGoogleAuth(updated);
        set({ googleAuth: updated });
      }

      const backup = JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        connections: loadConnectionsFromStorage(),
        savedQueries: loadSavedQueriesFromStorage(),
        settings: loadSettingsFromStorage(),
      });

      await invoke<string>('google_drive_upload', { accessToken: token, data: backup });
      set({ googleLastSync: new Date().toISOString() });
    } catch (e) {
      set({ googleSyncError: String(e) });
    }
    set({ googleSyncing: false });
  },

  googleSyncPull: async () => {
    const auth = get().googleAuth;
    if (!auth) return;

    set({ googleSyncing: true, googleSyncError: null });

    try {
      let token = auth.accessToken;
      if (Date.now() >= auth.expiresAt - 60000) {
        const refreshed = await invoke<{ access_token: string; expires_in: number }>('google_refresh_token', {
          refreshToken: auth.refreshToken,
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
        });
        token = refreshed.access_token;
        const updated = { ...auth, accessToken: token, expiresAt: Date.now() + (refreshed.expires_in * 1000) };
        saveGoogleAuth(updated);
        set({ googleAuth: updated });
      }

      const raw = await invoke<string>('google_drive_download', { accessToken: token });
      const backup = JSON.parse(raw) as {
        connections?: ConnectionConfig[];
        savedQueries?: SavedQuery[];
        settings?: AppSettings;
      };

      if (backup.connections) {
        saveConnectionsToStorage(backup.connections);
      }
      if (backup.savedQueries) {
        saveSavedQueriesToStorage(backup.savedQueries);
        set({ savedQueries: backup.savedQueries });
      }
      if (backup.settings) {
        saveSettingsToStorage(backup.settings);
        set({ groqApiKey: backup.settings.groqApiKey, aiModel: backup.settings.aiModel });
      }

      // Re-seed connections from storage
      await get().fetchConnections();
      set({ googleLastSync: new Date().toISOString() });
    } catch (e) {
      // "No backup found" is not an error on first login
      if (!String(e).includes('No backup found')) {
        set({ googleSyncError: String(e) });
      }
    }
    set({ googleSyncing: false });
  },
}));
