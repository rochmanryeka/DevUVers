use async_trait::async_trait;
use sqlx::postgres::{PgPool, PgPoolOptions, PgRow};
use sqlx::{Column, Row};
use std::sync::Arc;
use tokio::sync::Mutex;

use std::collections::HashMap;
use crate::models::{ColumnInfo, ConnectionConfig, ForeignKeyInfo, IndexInfo, QueryResult, SchemaInfo};
use crate::traits::DatabaseClient;

/// Decode a PostgreSQL column value to serde_json::Value, handling all common types.
fn pg_col_to_json(row: &PgRow, col: &str) -> serde_json::Value {
    if let Ok(v) = row.try_get::<Option<i64>, _>(col) {
        return v.map(|n| serde_json::Value::Number(n.into())).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<i32>, _>(col) {
        return v.map(|n| serde_json::Value::Number(n.into())).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<i16>, _>(col) {
        return v.map(|n| serde_json::Value::Number(n.into())).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<f64>, _>(col) {
        return v.map(|f| {
            serde_json::Number::from_f64(f)
                .map(serde_json::Value::Number)
                .unwrap_or_else(|| serde_json::Value::String(f.to_string()))
        }).unwrap_or(serde_json::Value::Null);
    }
    if let Ok(v) = row.try_get::<Option<f32>, _>(col) {
        return v.map(|f| {
            serde_json::Number::from_f64(f as f64)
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

pub struct PostgresClient {
    config: ConnectionConfig,
    pool: Arc<Mutex<Option<PgPool>>>,
}

impl PostgresClient {
    pub fn new(config: ConnectionConfig) -> Self {
        Self {
            config,
            pool: Arc::new(Mutex::new(None)),
        }
    }

    fn connection_string(&self) -> String {
        let db = self.config.database.as_deref().unwrap_or("postgres");
        format!(
            "postgres://{}:{}@{}:{}/{}",
            self.config.username, self.config.password, self.config.host, self.config.port, db
        )
    }
}

#[async_trait]
impl DatabaseClient for PostgresClient {
    async fn connect(&self) -> Result<(), String> {
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .connect(&self.connection_string())
            .await
            .map_err(|e| format!("PostgreSQL connection error: {}", e))?;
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

        if trimmed.starts_with("SELECT") || trimmed.starts_with("SHOW") || trimmed.starts_with("EXPLAIN") {
            let rows: Vec<PgRow> = sqlx::query(query)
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
                    .map(|col| pg_col_to_json(row, col.as_str()))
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
        let Some(schema) = database else {
            return self.execute_query(query).await;
        };
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;
        let mut conn = pool.acquire().await.map_err(|e| format!("Connection error: {}", e))?;

        // Set search_path for this connection (no double-acquire needed)
        let set_stmt = format!("SET search_path TO \"{}\"", schema.replace('"', "\"\""));
        sqlx::query(&set_stmt)
            .execute(&mut *conn)
            .await
            .map_err(|e| format!("Failed to set search_path to '{}': {}", schema, e))?;

        let start = std::time::Instant::now();
        let trimmed = query.trim().to_uppercase();

        if trimmed.starts_with("SELECT") || trimmed.starts_with("SHOW") || trimmed.starts_with("EXPLAIN") {
            let rows: Vec<PgRow> = sqlx::query(query)
                .fetch_all(&mut *conn)
                .await
                .map_err(|e| format!("Query error: {}", e))?;
            let elapsed = start.elapsed().as_millis() as u64;
            let columns: Vec<String> = if let Some(first_row) = rows.first() {
                first_row.columns().iter().map(|c| c.name().to_string()).collect()
            } else { vec![] };
            let mut result_rows: Vec<Vec<serde_json::Value>> = Vec::new();
            for row in rows.iter().take(100) {
                let vals: Vec<serde_json::Value> = columns.iter()
                    .map(|col| pg_col_to_json(row, col.as_str()))
                    .collect();
                result_rows.push(vals);
            }
            Ok(QueryResult { columns, rows: result_rows, affected_rows: 0, execution_time_ms: elapsed })
        } else {
            let result = sqlx::query(query)
                .execute(&mut *conn)
                .await
                .map_err(|e| format!("Execution error: {}", e))?;
            let elapsed = start.elapsed().as_millis() as u64;
            Ok(QueryResult { columns: vec![], rows: vec![], affected_rows: result.rows_affected(), execution_time_ms: elapsed })
        }
    }

    async fn list_databases(&self) -> Result<Vec<String>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let rows: Vec<PgRow> = sqlx::query("SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname")
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error listing databases: {}", e))?;

        let dbs: Vec<String> = rows
            .iter()
            .filter_map(|r| r.try_get::<String, _>(0).ok())
            .collect();

        Ok(dbs)
    }

    async fn list_tables(&self, _db: &str) -> Result<Vec<String>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let rows: Vec<PgRow> = sqlx::query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
        )
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error listing tables: {}", e))?;

        let tables: Vec<String> = rows
            .iter()
            .filter_map(|r| r.try_get::<String, _>(0).ok())
            .collect();

        Ok(tables)
    }

    async fn get_schema(&self, _db: &str, table: &str) -> Result<SchemaInfo, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!(
            "SELECT c.column_name, c.data_type, c.is_nullable, \
             CASE WHEN tc.constraint_type = 'PRIMARY KEY' THEN 'YES' ELSE 'NO' END as is_pk, \
             c.column_default \
             FROM information_schema.columns c \
             LEFT JOIN information_schema.key_column_usage kcu ON c.column_name = kcu.column_name AND c.table_name = kcu.table_name \
             LEFT JOIN information_schema.table_constraints tc ON kcu.constraint_name = tc.constraint_name AND tc.constraint_type = 'PRIMARY KEY' \
             WHERE c.table_schema = 'public' AND c.table_name = '{}' \
             ORDER BY c.ordinal_position",
            table.replace('\'', "''")
        );

        let rows: Vec<PgRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error getting schema: {}", e))?;

        let columns: Vec<ColumnInfo> = rows
            .iter()
            .map(|r| ColumnInfo {
                name: r.try_get::<String, _>("column_name").unwrap_or_default(),
                data_type: r.try_get::<String, _>("data_type").unwrap_or_default(),
                is_nullable: r.try_get::<String, _>("is_nullable").unwrap_or_default() == "YES",
                is_primary_key: r.try_get::<String, _>("is_pk").unwrap_or_default() == "YES",
                default_value: r.try_get::<Option<String>, _>("column_default").unwrap_or(None),
            })
            .collect();

        Ok(SchemaInfo {
            table_name: table.to_string(),
            columns,
        })
    }

    async fn get_indexes(&self, _db: &str, table: &str) -> Result<Vec<IndexInfo>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!(
            "SELECT i.relname AS index_name, \
                    a.attname AS column_name, \
                    ix.indisunique AS is_unique, \
                    am.amname AS index_type \
             FROM pg_class t \
             JOIN pg_index ix ON t.oid = ix.indrelid \
             JOIN pg_class i ON i.oid = ix.indexrelid \
             JOIN pg_am am ON i.relam = am.oid \
             JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey) \
             WHERE t.relkind = 'r' AND t.relname = '{}' \
             ORDER BY i.relname, a.attnum",
            table.replace('\'', "''")
        );

        let rows: Vec<PgRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error getting indexes: {}", e))?;

        let mut index_map: std::collections::BTreeMap<String, IndexInfo> = std::collections::BTreeMap::new();
        for r in &rows {
            let name: String = r.try_get::<String, _>("index_name").unwrap_or_default();
            let col: String = r.try_get::<String, _>("column_name").unwrap_or_default();
            let is_unique: bool = r.try_get::<bool, _>("is_unique").unwrap_or(false);
            let idx_type: String = r.try_get::<String, _>("index_type").unwrap_or_default();
            let entry = index_map.entry(name.clone()).or_insert_with(|| IndexInfo {
                name: name.clone(),
                columns: vec![],
                is_unique,
                index_type: idx_type,
            });
            entry.columns.push(col);
        }

        Ok(index_map.into_values().collect())
    }

    async fn get_foreign_keys(&self, _db: &str, table: &str) -> Result<Vec<ForeignKeyInfo>, String> {
        let guard = self.pool.lock().await;
        let pool = guard.as_ref().ok_or("Not connected")?;

        let query = format!(
            "SELECT tc.constraint_name, kcu.column_name, \
                    ccu.table_name AS referenced_table, \
                    ccu.column_name AS referenced_column \
             FROM information_schema.table_constraints tc \
             JOIN information_schema.key_column_usage kcu \
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema \
             JOIN information_schema.constraint_column_usage ccu \
               ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema \
             WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_name = '{}' \
             ORDER BY tc.constraint_name",
            table.replace('\'', "''")
        );

        let rows: Vec<PgRow> = sqlx::query(&query)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Error getting foreign keys: {}", e))?;

        let fks: Vec<ForeignKeyInfo> = rows
            .iter()
            .map(|r| ForeignKeyInfo {
                name: r.try_get::<String, _>("constraint_name").unwrap_or_default(),
                column: r.try_get::<String, _>("column_name").unwrap_or_default(),
                referenced_table: r.try_get::<String, _>("referenced_table").unwrap_or_default(),
                referenced_column: r.try_get::<String, _>("referenced_column").unwrap_or_default(),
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

        // Version
        let rows: Vec<PgRow> = sqlx::query("SELECT version()")
            .fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = rows.first() {
            let v: String = r.try_get(0).unwrap_or_default();
            info.insert("version".into(), serde_json::json!(v));
        }

        // Database size
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT datname, pg_database_size(datname)::text as size_bytes FROM pg_database WHERE datistemplate = false ORDER BY pg_database_size(datname) DESC"
        ).fetch_all(pool).await.map_err(|e| e.to_string())?;
        let db_sizes: Vec<serde_json::Value> = rows.iter().map(|r| {
            let name: String = r.try_get("datname").unwrap_or_default();
            let size: String = r.try_get("size_bytes").unwrap_or_default();
            serde_json::json!({"name": name, "size_bytes": size})
        }).collect();
        info.insert("database_sizes".into(), serde_json::json!(db_sizes));

        // Active connections
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT count(*)::text as count FROM pg_stat_activity WHERE state = 'active'"
        ).fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = rows.first() {
            let c: String = r.try_get("count").unwrap_or_default();
            info.insert("active_connections".into(), serde_json::json!(c));
        }

        // Total connections
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT count(*)::text as count FROM pg_stat_activity"
        ).fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = rows.first() {
            let c: String = r.try_get("count").unwrap_or_default();
            info.insert("total_connections".into(), serde_json::json!(c));
        }

        // Max connections
        let rows: Vec<PgRow> = sqlx::query("SHOW max_connections")
            .fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = rows.first() {
            let c: String = r.try_get(0).unwrap_or_default();
            info.insert("max_connections".into(), serde_json::json!(c));
        }

        // Cache hit ratio
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT CASE WHEN (sum(blks_hit) + sum(blks_read)) = 0 THEN '0' ELSE round(sum(blks_hit)::numeric / (sum(blks_hit) + sum(blks_read)) * 100, 2)::text END as ratio FROM pg_stat_database"
        ).fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = rows.first() {
            let ratio: String = r.try_get("ratio").unwrap_or_default();
            info.insert("cache_hit_ratio".into(), serde_json::json!(ratio));
        }

        // Replication status
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT count(*)::text as cnt FROM pg_stat_replication"
        ).fetch_all(pool).await.unwrap_or_default();
        if let Some(r) = rows.first() {
            let c: String = r.try_get("cnt").unwrap_or_default();
            info.insert("replication_slots".into(), serde_json::json!(c));
        }

        // Transaction stats
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT sum(xact_commit)::text as commits, sum(xact_rollback)::text as rollbacks, sum(tup_returned)::text as rows_returned, sum(tup_fetched)::text as rows_fetched, sum(tup_inserted)::text as rows_inserted, sum(tup_updated)::text as rows_updated, sum(tup_deleted)::text as rows_deleted, sum(deadlocks)::text as deadlocks FROM pg_stat_database"
        ).fetch_all(pool).await.map_err(|e| e.to_string())?;
        if let Some(r) = rows.first() {
            info.insert("total_commits".into(), serde_json::json!(r.try_get::<String, _>("commits").unwrap_or_default()));
            info.insert("total_rollbacks".into(), serde_json::json!(r.try_get::<String, _>("rollbacks").unwrap_or_default()));
            info.insert("rows_returned".into(), serde_json::json!(r.try_get::<String, _>("rows_returned").unwrap_or_default()));
            info.insert("rows_fetched".into(), serde_json::json!(r.try_get::<String, _>("rows_fetched").unwrap_or_default()));
            info.insert("rows_inserted".into(), serde_json::json!(r.try_get::<String, _>("rows_inserted").unwrap_or_default()));
            info.insert("rows_updated".into(), serde_json::json!(r.try_get::<String, _>("rows_updated").unwrap_or_default()));
            info.insert("rows_deleted".into(), serde_json::json!(r.try_get::<String, _>("rows_deleted").unwrap_or_default()));
            info.insert("deadlocks".into(), serde_json::json!(r.try_get::<String, _>("deadlocks").unwrap_or_default()));
        }

        // Table bloat - top tables by size
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT schemaname || '.' || relname as table_name, pg_total_relation_size(relid)::text as total_size, n_live_tup::text as live_rows, n_dead_tup::text as dead_rows FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10"
        ).fetch_all(pool).await.unwrap_or_default();
        let tables: Vec<serde_json::Value> = rows.iter().map(|r| {
            serde_json::json!({
                "table": r.try_get::<String, _>("table_name").unwrap_or_default(),
                "total_size": r.try_get::<String, _>("total_size").unwrap_or_default(),
                "live_rows": r.try_get::<String, _>("live_rows").unwrap_or_default(),
                "dead_rows": r.try_get::<String, _>("dead_rows").unwrap_or_default()
            })
        }).collect();
        info.insert("top_tables".into(), serde_json::json!(tables));

        // Long running queries
        let rows: Vec<PgRow> = sqlx::query(
            "SELECT pid::text, state, query, extract(epoch from (now() - query_start))::int::text as duration_sec FROM pg_stat_activity WHERE state != 'idle' AND query NOT LIKE '%pg_stat%' ORDER BY query_start ASC LIMIT 10"
        ).fetch_all(pool).await.unwrap_or_default();
        let long_q: Vec<serde_json::Value> = rows.iter().map(|r| {
            serde_json::json!({
                "pid": r.try_get::<String, _>("pid").unwrap_or_default(),
                "state": r.try_get::<String, _>("state").unwrap_or_default(),
                "query": r.try_get::<String, _>("query").unwrap_or_default(),
                "duration_sec": r.try_get::<String, _>("duration_sec").unwrap_or_default()
            })
        }).collect();
        info.insert("running_queries".into(), serde_json::json!(long_q));

        Ok(info)
    }
}
