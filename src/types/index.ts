export type DatabaseType = 'mysql' | 'postgres' | 'mongodb' | 'redis' | 'elasticsearch';

export type AppModule = 'database' | 'api-client' | 'containers' | 'dev-utils';

export interface ConnectionConfig {
  id: string;
  name: string;
  db_type: DatabaseType;
  host: string;
  port: number;
  username: string;
  password: string;
  database?: string;
  use_ssl?: boolean;
}

export interface QueryResult {
  columns: string[];
  rows: (string | number | boolean | null)[][];
  affected_rows: number;
  execution_time_ms: number;
}

export interface SchemaInfo {
  table_name: string;
  columns: ColumnInfo[];
}

export interface ColumnInfo {
  name: string;
  data_type: string;
  is_nullable: boolean;
  is_primary_key: boolean;
  default_value: string | null;
}

export interface IndexInfo {
  name: string;
  columns: string[];
  is_unique: boolean;
  index_type: string;
}

export interface ForeignKeyInfo {
  name: string;
  column: string;
  referenced_table: string;
  referenced_column: string;
}

export interface QueryHistoryEntry {
  id: string;
  connection_id: string;
  query: string;
  executed_at: string;
  execution_time_ms: number;
  row_count: number;
  success: boolean;
  error: string | null;
}

export interface ConnectionMetrics {
  connection_id: string;
  total_queries: number;
  successful_queries: number;
  failed_queries: number;
  avg_execution_time_ms: number;
  total_rows_returned: number;
}

export type TabType = 'query' | 'explorer' | 'visualization' | 'history' | 'metrics' | 'dashboard' | 'settings';

export interface Tab {
  id: string;
  type: TabType;
  title: string;
  connectionId?: string;
}

// ─── API Client Types ───
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface KeyValuePair {
  key: string;
  value: string;
  enabled: boolean;
}

export interface ApiRequest {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  headers: KeyValuePair[];
  params: KeyValuePair[];
  body: string;
  bodyType: 'none' | 'json' | 'form' | 'text';
  createdAt: string;
}

export interface ApiResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  time: number;
  size: number;
}

export interface ApiEnvironment {
  id: string;
  name: string;
  variables: KeyValuePair[];
}

export interface ApiHistoryEntry {
  id: string;
  request: ApiRequest;
  response: ApiResponse;
  timestamp: string;
}

export interface ApiFolder {
  id: string;
  name: string;
  requestIds: string[];
  folderIds: string[];
}

export interface ApiCollection {
  id: string;
  name: string;
  description: string;
  rootFolderIds: string[];
  rootRequestIds: string[];
  folders: Record<string, ApiFolder>;
  requests: Record<string, ApiRequest>;
  createdAt: string;
}

// ─── Container Types ───
export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
  created: string;
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  created: string;
}

export interface DockerVolume {
  name: string;
  driver: string;
  mountpoint: string;
}

export interface DockerNetwork {
  id: string;
  name: string;
  driver: string;
  scope: string;
}

export type ServerInfo = Record<string, unknown>;

export interface SavedQuery {
  id: string;
  name: string;
  query: string;
  connectionId?: string;
  createdAt: string;
}
