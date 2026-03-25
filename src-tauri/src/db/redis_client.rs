use async_trait::async_trait;
use redis::aio::ConnectionManager;
use redis::AsyncCommands;
use std::sync::Arc;
use tokio::sync::Mutex;

use std::collections::HashMap;
use crate::models::{ColumnInfo, ConnectionConfig, QueryResult, SchemaInfo};
use crate::traits::DatabaseClient;

pub struct RedisClient {
    config: ConnectionConfig,
    conn: Arc<Mutex<Option<ConnectionManager>>>,
}

impl RedisClient {
    pub fn new(config: ConnectionConfig) -> Self {
        Self {
            config,
            conn: Arc::new(Mutex::new(None)),
        }
    }

    fn connection_string(&self) -> String {
        if self.config.password.is_empty() {
            format!("redis://{}:{}", self.config.host, self.config.port)
        } else {
            format!(
                "redis://:{}@{}:{}",
                self.config.password, self.config.host, self.config.port
            )
        }
    }
}

#[async_trait]
impl DatabaseClient for RedisClient {
    async fn connect(&self) -> Result<(), String> {
        let client = redis::Client::open(self.connection_string())
            .map_err(|e| format!("Redis connection error: {}", e))?;
        let cm = ConnectionManager::new(client)
            .await
            .map_err(|e| format!("Redis connection manager error: {}", e))?;
        *self.conn.lock().await = Some(cm);
        Ok(())
    }

    async fn disconnect(&self) -> Result<(), String> {
        *self.conn.lock().await = None;
        Ok(())
    }

    async fn execute_query(&self, query: &str) -> Result<QueryResult, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("Not connected")?;

        let start = std::time::Instant::now();
        let parts: Vec<&str> = query.trim().split_whitespace().collect();

        if parts.is_empty() {
            return Err("Empty command".to_string());
        }

        let command = parts[0].to_uppercase();
        match command.as_str() {
            "GET" => {
                if parts.len() < 2 {
                    return Err("GET requires a key".to_string());
                }
                let val: Option<String> = conn.get(parts[1]).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                Ok(QueryResult {
                    columns: vec!["key".to_string(), "value".to_string()],
                    rows: vec![vec![
                        serde_json::Value::String(parts[1].to_string()),
                        val.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null),
                    ]],
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            "SET" => {
                if parts.len() < 3 {
                    return Err("SET requires key and value".to_string());
                }
                let value = parts[2..].join(" ");
                let _: () = conn.set(parts[1], &value).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                Ok(QueryResult {
                    columns: vec!["result".to_string()],
                    rows: vec![vec![serde_json::Value::String("OK".to_string())]],
                    affected_rows: 1,
                    execution_time_ms: elapsed,
                })
            }
            "DEL" => {
                if parts.len() < 2 {
                    return Err("DEL requires a key".to_string());
                }
                let deleted: i64 = conn.del(parts[1]).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                Ok(QueryResult {
                    columns: vec!["deleted".to_string()],
                    rows: vec![vec![serde_json::Value::Number(serde_json::Number::from(deleted))]],
                    affected_rows: deleted as u64,
                    execution_time_ms: elapsed,
                })
            }
            "KEYS" => {
                let pattern = if parts.len() > 1 { parts[1] } else { "*" };
                let keys: Vec<String> = conn.keys(pattern).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                let rows: Vec<Vec<serde_json::Value>> = keys.iter().take(100).map(|k| {
                    vec![serde_json::Value::String(k.clone())]
                }).collect();
                Ok(QueryResult {
                    columns: vec!["key".to_string()],
                    rows,
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            "HGET" => {
                if parts.len() < 3 {
                    return Err("HGET requires key and field".to_string());
                }
                let val: Option<String> = conn.hget(parts[1], parts[2]).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                Ok(QueryResult {
                    columns: vec!["key".to_string(), "field".to_string(), "value".to_string()],
                    rows: vec![vec![
                        serde_json::Value::String(parts[1].to_string()),
                        serde_json::Value::String(parts[2].to_string()),
                        val.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null),
                    ]],
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            "HGETALL" => {
                if parts.len() < 2 {
                    return Err("HGETALL requires a key".to_string());
                }
                let map: std::collections::HashMap<String, String> = conn.hgetall(parts[1]).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                let rows: Vec<Vec<serde_json::Value>> = map.iter().take(100).map(|(k, v)| {
                    vec![serde_json::Value::String(k.clone()), serde_json::Value::String(v.clone())]
                }).collect();
                Ok(QueryResult {
                    columns: vec!["field".to_string(), "value".to_string()],
                    rows,
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            "INFO" => {
                let info: String = redis::cmd("INFO").query_async(conn).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                let rows: Vec<Vec<serde_json::Value>> = info.lines()
                    .filter(|l| !l.starts_with('#') && l.contains(':'))
                    .take(100)
                    .map(|line| {
                        let mut parts = line.splitn(2, ':');
                        let key = parts.next().unwrap_or("").to_string();
                        let value = parts.next().unwrap_or("").to_string();
                        vec![serde_json::Value::String(key), serde_json::Value::String(value)]
                    })
                    .collect();
                Ok(QueryResult {
                    columns: vec!["key".to_string(), "value".to_string()],
                    rows,
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            "DBSIZE" => {
                let size: i64 = redis::cmd("DBSIZE").query_async(conn).await.map_err(|e| e.to_string())?;
                let elapsed = start.elapsed().as_millis() as u64;
                Ok(QueryResult {
                    columns: vec!["dbsize".to_string()],
                    rows: vec![vec![serde_json::Value::Number(serde_json::Number::from(size))]],
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            _ => Err(format!("Unsupported Redis command: {}. Supported: GET, SET, DEL, KEYS, HGET, HGETALL, INFO, DBSIZE", command)),
        }
    }

    async fn list_databases(&self) -> Result<Vec<String>, String> {
        // Redis uses numbered databases 0-15
        Ok((0..16).map(|i| format!("db{}", i)).collect())
    }

    async fn list_tables(&self, _db: &str) -> Result<Vec<String>, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("Not connected")?;
        let keys: Vec<String> = conn.keys("*").await.map_err(|e| e.to_string())?;
        Ok(keys.into_iter().take(100).collect())
    }

    async fn get_schema(&self, _db: &str, table: &str) -> Result<SchemaInfo, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("Not connected")?;

        let key_type: String = redis::cmd("TYPE").arg(table).query_async(conn).await.map_err(|e| e.to_string())?;

        Ok(SchemaInfo {
            table_name: table.to_string(),
            columns: vec![ColumnInfo {
                name: "value".to_string(),
                data_type: key_type,
                is_nullable: true,
                is_primary_key: false,
                default_value: None,
            }],
        })
    }

    async fn test_connection(&self) -> Result<bool, String> {
        self.connect().await?;
        self.disconnect().await?;
        Ok(true)
    }

    async fn get_server_info(&self) -> Result<HashMap<String, serde_json::Value>, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("Not connected")?;
        let mut info = HashMap::new();

        // INFO ALL
        let raw: String = redis::cmd("INFO").arg("ALL").query_async(conn).await.map_err(|e| e.to_string())?;

        let mut current_section = String::new();
        for line in raw.lines() {
            if line.starts_with('#') {
                current_section = line.trim_start_matches("# ").to_string();
                continue;
            }
            if let Some((key, val)) = line.split_once(':') {
                let full_key = if current_section.is_empty() {
                    key.to_string()
                } else {
                    format!("{}_{}", current_section.to_lowercase(), key)
                };
                info.insert(full_key, serde_json::Value::String(val.trim().to_string()));
            }
        }

        // Structured highlights
        let version = info.get("server_redis_version").cloned().unwrap_or(serde_json::json!("unknown"));
        let uptime = info.get("server_uptime_in_seconds").cloned().unwrap_or(serde_json::json!("0"));
        let used_mem = info.get("memory_used_memory_human").cloned().unwrap_or(serde_json::json!("0"));
        let peak_mem = info.get("memory_used_memory_peak_human").cloned().unwrap_or(serde_json::json!("0"));
        let max_mem = info.get("memory_maxmemory_human").cloned().unwrap_or(serde_json::json!("0"));
        let connected_clients = info.get("clients_connected_clients").cloned().unwrap_or(serde_json::json!("0"));
        let blocked_clients = info.get("clients_blocked_clients").cloned().unwrap_or(serde_json::json!("0"));
        let total_commands = info.get("stats_total_commands_processed").cloned().unwrap_or(serde_json::json!("0"));
        let total_connections = info.get("stats_total_connections_received").cloned().unwrap_or(serde_json::json!("0"));
        let ops_per_sec = info.get("stats_instantaneous_ops_per_sec").cloned().unwrap_or(serde_json::json!("0"));
        let hit_rate = info.get("stats_keyspace_hits").cloned().unwrap_or(serde_json::json!("0"));
        let miss_rate = info.get("stats_keyspace_misses").cloned().unwrap_or(serde_json::json!("0"));
        let evicted = info.get("stats_evicted_keys").cloned().unwrap_or(serde_json::json!("0"));
        let expired = info.get("stats_expired_keys").cloned().unwrap_or(serde_json::json!("0"));
        let rdb_last = info.get("persistence_rdb_last_save_time").cloned().unwrap_or(serde_json::json!("0"));
        let aof_enabled = info.get("persistence_aof_enabled").cloned().unwrap_or(serde_json::json!("0"));
        let role = info.get("replication_role").cloned().unwrap_or(serde_json::json!("unknown"));
        let slaves = info.get("replication_connected_slaves").cloned().unwrap_or(serde_json::json!("0"));
        let mem_frag = info.get("memory_mem_fragmentation_ratio").cloned().unwrap_or(serde_json::json!("0"));
        let eviction_policy = info.get("memory_maxmemory_policy").cloned().unwrap_or(serde_json::json!("unknown"));

        info.insert("_version".into(), version);
        info.insert("_uptime_seconds".into(), uptime);
        info.insert("_used_memory".into(), used_mem);
        info.insert("_peak_memory".into(), peak_mem);
        info.insert("_max_memory".into(), max_mem);
        info.insert("_connected_clients".into(), connected_clients);
        info.insert("_blocked_clients".into(), blocked_clients);
        info.insert("_total_commands".into(), total_commands);
        info.insert("_total_connections".into(), total_connections);
        info.insert("_ops_per_sec".into(), ops_per_sec);
        info.insert("_keyspace_hits".into(), hit_rate);
        info.insert("_keyspace_misses".into(), miss_rate);
        info.insert("_evicted_keys".into(), evicted);
        info.insert("_expired_keys".into(), expired);
        info.insert("_rdb_last_save".into(), rdb_last);
        info.insert("_aof_enabled".into(), aof_enabled);
        info.insert("_role".into(), role);
        info.insert("_connected_slaves".into(), slaves);
        info.insert("_mem_fragmentation_ratio".into(), mem_frag);
        info.insert("_eviction_policy".into(), eviction_policy);

        // Keyspace info
        let dbsize: i64 = redis::cmd("DBSIZE").query_async(conn).await.map_err(|e| e.to_string())?;
        info.insert("_dbsize".into(), serde_json::json!(dbsize));

        Ok(info)
    }
}
