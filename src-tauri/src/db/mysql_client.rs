use async_trait::async_trait;
use sqlx::mysql::{MySqlConnectOptions, MySqlPool, MySqlPoolOptions, MySqlRow};
use sqlx::{Column, ConnectOptions, Row};
use std::sync::Arc;
use tokio::sync::Mutex;

use std::collections::HashMap;
use crate::models::{ColumnInfo, ConnectionConfig, ForeignKeyInfo, IndexInfo, QueryResult, SchemaInfo};
use crate::traits::DatabaseClient;

/// Decode a MySQL column value to serde_json::Value, handling all common types.
fn mysql_col_to_json(row: &MySqlRow, col: &str) -> serde_json::Value {
    if let Ok(v) = row.try_get::<Option<i64>, _>(col) {
        return v.map(|n| serde_json::Value::Number(n.into())).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<u64>, _>(col) {
        return v.map(|n| serde_json::Value::Number(n.into())).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<f64>, _>(col) {
        return v.map(|f| {
            serde_json::Number::from_f64(f)
                .map(serde_json::Value::Number)
                .unwrap_or_else(|| serde_json::Value::String(f.to_string()))
        }).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<bool>, _>(col) {
        return v.map(serde_json::Value::Bool).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<String>, _>(col) {
        return v.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<Vec<u8>>, _>(col) {
        return v.map(|b| serde_json::Value::String(format!("<binary {} bytes>", b.len())))
            .unwrap_or(serde_json::Value::Null);
    }
    serde_json::Value::Null
}

pub struct MySqlClient {
    config: ConnectionConfig,
    pool: Arc<Mutex<Option<MySqlPool>>>,
}

impl MySqlClient {
    pub fn new(config: ConnectionConfig) -> Self {
        Self {
            config,
            pool: Arc::new(Mutex::new(None)),
        }
    }

    fn connection_string(&self) -> String {
        match self.config.database.as_deref() {
            Some(db) if !db.is_empty() => format!(
                "mysql://{}:{}@{}:{}/{}",
                self.config.username, self.config.password, self.config.host, self.config.port, db
            ),
            _ => format!(
                "mysql://{}:{}@{}:{}",
                self.config.username, self.config.password, self.config.host, self.config.port
            ),
        }
    }
}

#[async_trait]
impl DatabaseClient for MySqlClient {
    async fn connect(&self) -> Result<(), String> {
        let pool = MySqlPoolOptions::new()
            .max_connections(5)
            .connect(&self.connection_string())
            .await
            .map_err(|e| format!("MySQL connection error: {}", e))?;
        *self.pool.lock().await = Some(pool);
        Ok(())
    }

    async fn disconnect(&self) -> Result<(), String> {
        if let Some(pool) = self.pool.lock().await.take() {
            pool.close().await;
        }
        Ok(())
    }

    async fn execute_query(&self, query: &str) -> Result<QueryResult, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let start = std::time::Instant::now();
        let trimmed = query.trim().to_uppercase();

        if trimmed.starts_with("SELECT") || trimmed.starts_with("SHOW") || trimmed.starts_with("DESCRIBE") || trimmed.starts_with("EXPLAIN") {
            let rows: Vec<MySqlRow> = sqlx::query(query)
                .fetch_all(pool)
                .await
                .map_err(|e| format!("Query error: {}", e))?;

            let elapsed = start.elapsed().as_millis() as u64;

            let columns: Vec<String> = if let Some(first_row) = rows.first() {
                first_row.columns().iter().map(|c| c.name().to_string()).collect()
            } else {
                vec![]
            };

            let mut result_rows: Vec<Vec<serde_json::Value>> = Vec::new();
            for row in rows.iter().take(100) {
                let vals: Vec<serde_json::Value> = columns.iter()
                    .map(|col| mysql_col_to_json(row, col.as_str()))
                    .collect();
                result_rows.push(vals);
            }

            Ok(QueryResult {
                columns,
                rows: result_rows,
                affected_rows: 0,
                execution_time_ms: elapsed,
            })
        } else {
            let result = sqlx::query(query)
                .execute(pool)
                .await
                .map_err(|e| format!("Execution error: {}", e))?;
            let elapsed = start.elapsed().as_millis() as u64;

            Ok(QueryResult {
                columns: vec![],
                rows: vec![],
                affected_rows: result.rows_affected(),
                execution_time_ms: elapsed,
            })
        }
    }

    async fn execute_query_with_db(&self, query: &str, database: Option<&str>) -> Result<QueryResult, String> {
        let Some(db) = database else {
            return self.execute_query(query).await;
        };

        // Open a direct connection with the database in the URL—avoids USE statement (which
        // cannot be run as a prepared statement in MySQL, error 1295).
        let mut conn = MySqlConnectOptions::new()
            .host(&self.config.host)
            .port(self.config.port)
            .username(&self.config.username)
            .password(&self.config.password)
            .database(db)
            .connect()
            .await
            .map_err(|e| format!("Failed to connect to database '{}': {}", db, e))?;

        let start = std::time::Instant::now();
        let trimmed = query.trim().to_uppercase();

        if trimmed.starts_with("SELECT") || trimmed.starts_with("SHOW") || trimmed.starts_with("DESCRIBE") || trimmed.starts_with("EXPLAIN") {
            let rows: Vec<MySqlRow> = sqlx::query(query)
                .fetch_all(&mut conn)
                .await
                .map_err(|e| format!("Query error: {}", e))?;
            let elapsed = start.elapsed().as_millis() as u64;
            let columns: Vec<String> = if let Some(first_row) = rows.first() {
                first_row.columns().iter().map(|c| c.name().to_string()).collect()
            } else { vec![] };
            let mut result_rows: Vec<Vec<serde_json::Value>> = Vec::new();
            for row in rows.iter().take(100) {
                let vals: Vec<serde_json::Value> = columns.iter()
                    .map(|col| mysql_col_to_json(row, col.as_str()))
                    .collect();
                result_rows.push(vals);
            }
            Ok(QueryResult { columns, rows: result_rows, affected_rows: 0, execution_time_ms: elapsed })
        } else {
            let result = sqlx::query(query)
                .execute(&mut conn)
                .await
                .map_err(|e| format!("Execution error: {}", e))?;
            let elapsed = start.elapsed().as_millis() as u64;
            Ok(QueryResult { columns: vec![], rows: vec![], affected_rows: result.rows_affected(), execution_time_ms: elapsed })
        }
    }

    async fn list_databases(&self) -> Result<Vec<String>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let rows: Vec<MySqlRow> = sqlx::query("SHOW DATABASES")
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error listing databases: {}", e))?;

        let dbs: Vec<String> = rows
            .iter()
            .filter_map(|r| r.try_get::<String, _>(0).ok())
            .collect();

        Ok(dbs)
    }

    async fn list_tables(&self, db: &str) -> Result<Vec<String>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!("SHOW TABLES FROM `{}`", db.replace('`', "``"));
        let rows: Vec<MySqlRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error listing tables: {}", e))?;

        let tables: Vec<String> = rows
            .iter()
            .filter_map(|r| r.try_get::<String, _>(0).ok())
            .collect();

        Ok(tables)
    }

    async fn get_schema(&self, db: &str, table: &str) -> Result<SchemaInfo, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!(
            "SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT \
             FROM INFORMATION_SCHEMA.COLUMNS \
             WHERE TABLE_SCHEMA = '{}' AND TABLE_NAME = '{}' \
             ORDER BY ORDINAL_POSITION",
            db.replace('\'', "''"),
            table.replace('\'', "''")
        );

        let rows: Vec<MySqlRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error getting schema: {}", e))?;

        let columns: Vec<ColumnInfo> = rows
            .iter()
            .map(|r| ColumnInfo {
                name: r.try_get::<String, _>("COLUMN_NAME").unwrap_or_default(),
                data_type: r.try_get::<String, _>("DATA_TYPE").unwrap_or_default(),
                is_nullable: r.try_get::<String, _>("IS_NULLABLE").unwrap_or_default() == "YES",
                is_primary_key: r.try_get::<String, _>("COLUMN_KEY").unwrap_or_default() == "PRI",
                default_value: r.try_get::<Option<String>, _>("COLUMN_DEFAULT").unwrap_or(None),
            })
            .collect();

        Ok(SchemaInfo {
            table_name: table.to_string(),
            columns,
        })
    }

    async fn get_indexes(&self, db: &str, table: &str) -> Result<Vec<IndexInfo>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!(
            "SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE, INDEX_TYPE \
             FROM INFORMATION_SCHEMA.STATISTICS \
             WHERE TABLE_SCHEMA = '{}' AND TABLE_NAME = '{}' \
             ORDER BY INDEX_NAME, SEQ_IN_INDEX",
            db.replace('\'', "''"),
            table.replace('\'', "''")
        );

        let rows: Vec<MySqlRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error getting indexes: {}", e))?;

        let mut index_map: std::collections::BTreeMap<String, IndexInfo> = std::collections::BTreeMap::new();
        for r in &rows {
            let name: String = r.try_get::<String, _>("INDEX_NAME").unwrap_or_default();
            let col: String = r.try_get::<String, _>("COLUMN_NAME").unwrap_or_default();
            let non_unique: String = r.try_get::<Option<String>, _>("NON_UNIQUE").unwrap_or(None).unwrap_or_default();
            let idx_type: String = r.try_get::<String, _>("INDEX_TYPE").unwrap_or_default();
            let entry = index_map.entry(name.clone()).or_insert_with(|| IndexInfo {
                name: name.clone(),
                columns: vec![],
                is_unique: non_unique == "0",
                index_type: idx_type,
            });
            entry.columns.push(col);
        }

        Ok(index_map.into_values().collect())
    }

    async fn get_foreign_keys(&self, db: &str, table: &str) -> Result<Vec<ForeignKeyInfo>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!(
            "SELECT CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME \
             FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE \
             WHERE TABLE_SCHEMA = '{}' AND TABLE_NAME = '{}' AND REFERENCED_TABLE_NAME IS NOT NULL \
             ORDER BY CONSTRAINT_NAME, ORDINAL_POSITION",
            db.replace('\'', "''"),
            table.replace('\'', "''")
        );

        let rows: Vec<MySqlRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error getting foreign keys: {}", e))?;

        let fks: Vec<ForeignKeyInfo> = rows
            .iter()
            .map(|r| ForeignKeyInfo {
                name: r.try_get::<String, _>("CONSTRAINT_NAME").unwrap_or_default(),
                column: r.try_get::<String, _>("COLUMN_NAME").unwrap_or_default(),
                referenced_table: r.try_get::<String, _>("REFERENCED_TABLE_NAME").unwrap_or_default(),
                referenced_column: r.try_get::<String, _>("REFERENCED_COLUMN_NAME").unwrap_or_default(),
            })
            .collect();

        Ok(fks)
    }

    async fn test_connection(&self) -> Result<bool, String> {
        self.connect().await?;
        self.disconnect().await?;
        Ok(true)
    }

    async fn get_server_info(&self) -> Result<HashMap<String, serde_json::Value>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;
        let mut info = HashMap::new();

        // Server version & status
        let rows: Vec<MySqlRow> = sqlx::query("SHOW GLOBAL STATUS")
            .fetch_all(pool).await.map_err(|e| e.to_string())?;
        let mut status = serde_json::Map::new();
        for r in &rows {
            let k: String = r.try_get(0).unwrap_or_default();
            let v: String = r.try_get(1).unwrap_or_default();
            status.insert(k, serde_json::Value::String(v));
        }

        // Extract key metrics
        let uptime = status.get("Uptime").and_then(|v| v.as_str()).unwrap_or("0");
        let threads = status.get("Threads_connected").and_then(|v| v.as_str()).unwrap_or("0");
        let queries = status.get("Queries").and_then(|v| v.as_str()).unwrap_or("0");
        let slow = status.get("Slow_queries").and_then(|v| v.as_str()).unwrap_or("0");
        let bytes_recv = status.get("Bytes_received").and_then(|v| v.as_str()).unwrap_or("0");
        let bytes_sent = status.get("Bytes_sent").and_then(|v| v.as_str()).unwrap_or("0");
        let opens = status.get("Open_tables").and_then(|v| v.as_str()).unwrap_or("0");
        let conn_count = status.get("Connections").and_then(|v| v.as_str()).unwrap_or("0");
        let aborted_conn = status.get("Aborted_connects").and_then(|v| v.as_str()).unwrap_or("0");
        let qcache_hits = status.get("Qcache_hits").and_then(|v| v.as_str()).unwrap_or("0");
        let select_scan = status.get("Select_scan").and_then(|v| v.as_str()).unwrap_or("0");
        let innodb_rows_read = status.get("Innodb_rows_read").and_then(|v| v.as_str()).unwrap_or("0");
        let innodb_rows_inserted = status.get("Innodb_rows_inserted").and_then(|v| v.as_str()).unwrap_or("0");
        let innodb_bp_reads = status.get("Innodb_buffer_pool_read_requests").and_then(|v| v.as_str()).unwrap_or("0");
        let innodb_bp_size = status.get("Innodb_buffer_pool_pages_total").and_then(|v| v.as_str()).unwrap_or("0");
        let innodb_bp_free = status.get("Innodb_buffer_pool_pages_free").and_then(|v| v.as_str()).unwrap_or("0");

        info.insert("uptime_seconds".into(), serde_json::json!(uptime));
        info.insert("threads_connected".into(), serde_json::json!(threads));
        info.insert("total_queries".into(), serde_json::json!(queries));
        info.insert("slow_queries".into(), serde_json::json!(slow));
        info.insert("bytes_received".into(), serde_json::json!(bytes_recv));
        info.insert("bytes_sent".into(), serde_json::json!(bytes_sent));
        info.insert("open_tables".into(), serde_json::json!(opens));
        info.insert("total_connections".into(), serde_json::json!(conn_count));
        info.insert("aborted_connections".into(), serde_json::json!(aborted_conn));
        info.insert("query_cache_hits".into(), serde_json::json!(qcache_hits));
        info.insert("full_table_scans".into(), serde_json::json!(select_scan));
        info.insert("innodb_rows_read".into(), serde_json::json!(innodb_rows_read));
        info.insert("innodb_rows_inserted".into(), serde_json::json!(innodb_rows_inserted));
        info.insert("innodb_buffer_pool_reads".into(), serde_json::json!(innodb_bp_reads));
        info.insert("innodb_buffer_pool_pages_total".into(), serde_json::json!(innodb_bp_size));
        info.insert("innodb_buffer_pool_pages_free".into(), serde_json::json!(innodb_bp_free));

        // Version
        let ver_rows: Vec<MySqlRow> = sqlx::query("SELECT VERSION() as version")
            .fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = ver_rows.first() {
            let v: String = r.try_get("version").unwrap_or_default();
            info.insert("version".into(), serde_json::json!(v));
        }

        // Process list count
        let proc_rows: Vec<MySqlRow> = sqlx::query("SELECT COUNT(*) as cnt FROM information_schema.processlist")
            .fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = proc_rows.first() {
            let c: Option<String> = r.try_get::<Option<String>, &str>("cnt").unwrap_or(None);
            info.insert("active_processes".into(), serde_json::json!(c.unwrap_or("0".into())));
        }

        Ok(info)
    }
}
