use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;

use crate::db::mysql_client::MySqlClient;
use crate::db::postgres_client::PostgresClient;
use crate::db::mongo_client::MongoClient;
use crate::db::redis_client::RedisClient;
use crate::db::elasticsearch_client::ElasticsearchClient;
use crate::models::{ConnectionConfig, DatabaseType, QueryHistoryEntry, ConnectionMetrics};
use crate::traits::DatabaseClient;

pub struct ConnectionManager {
    connections: HashMap<String, Box<dyn DatabaseClient>>,
    configs: HashMap<String, ConnectionConfig>,
    history: Vec<QueryHistoryEntry>,
    metrics: HashMap<String, ConnectionMetrics>,
}

impl ConnectionManager {
    pub fn new() -> Self {
        Self {
            connections: HashMap::new(),
            configs: HashMap::new(),
            history: Vec::new(),
            metrics: HashMap::new(),
        }
    }

    pub fn create_client(config: &ConnectionConfig) -> Box<dyn DatabaseClient> {
        match config.db_type {
            DatabaseType::Mysql => Box::new(MySqlClient::new(config.clone())),
            DatabaseType::Postgres => Box::new(PostgresClient::new(config.clone())),
            DatabaseType::Mongodb => Box::new(MongoClient::new(config.clone())),
            DatabaseType::Redis => Box::new(RedisClient::new(config.clone())),
            DatabaseType::Elasticsearch => Box::new(ElasticsearchClient::new(config.clone())),
        }
    }

    pub async fn add_connection(&mut self, config: ConnectionConfig) -> Result<String, String> {
        let id = config.id.clone();
        let client = Self::create_client(&config);
        client.connect().await?;
        self.connections.insert(id.clone(), client);
        self.configs.insert(id.clone(), config);
        self.metrics.insert(id.clone(), ConnectionMetrics {
            connection_id: id.clone(),
            total_queries: 0,
            successful_queries: 0,
            failed_queries: 0,
            avg_execution_time_ms: 0.0,
            total_rows_returned: 0,
        });
        Ok(id)
    }

    pub async fn remove_connection(&mut self, id: &str) -> Result<(), String> {
        if let Some(client) = self.connections.get(id) {
            client.disconnect().await?;
        }
        self.connections.remove(id);
        self.configs.remove(id);
        Ok(())
    }

    pub async fn test_connection(&self, config: &ConnectionConfig) -> Result<bool, String> {
        let client = Self::create_client(config);
        client.test_connection().await
    }

    pub fn get_client(&self, id: &str) -> Result<&dyn DatabaseClient, String> {
        self.connections
            .get(id)
            .map(|c| c.as_ref())
            .ok_or_else(|| format!("Connection '{}' not found", id))
    }

    pub fn get_all_configs(&self) -> Vec<ConnectionConfig> {
        self.configs.values().cloned().collect()
    }

    pub fn get_config(&self, id: &str) -> Option<&ConnectionConfig> {
        self.configs.get(id)
    }

    pub fn add_history_entry(&mut self, entry: QueryHistoryEntry) {
        // Update metrics
        if let Some(metrics) = self.metrics.get_mut(&entry.connection_id) {
            metrics.total_queries += 1;
            if entry.success {
                metrics.successful_queries += 1;
                metrics.total_rows_returned += entry.row_count;
            } else {
                metrics.failed_queries += 1;
            }
            let total = metrics.total_queries as f64;
            metrics.avg_execution_time_ms =
                ((metrics.avg_execution_time_ms * (total - 1.0)) + entry.execution_time_ms as f64) / total;
        }
        self.history.push(entry);
    }

    pub fn get_history(&self, connection_id: Option<&str>, limit: usize) -> Vec<&QueryHistoryEntry> {
        let iter = self.history.iter().rev();
        match connection_id {
            Some(id) => iter.filter(|e| e.connection_id == id).take(limit).collect(),
            None => iter.take(limit).collect(),
        }
    }

    pub fn get_metrics(&self, connection_id: &str) -> Option<&ConnectionMetrics> {
        self.metrics.get(connection_id)
    }

    pub fn get_all_metrics(&self) -> Vec<&ConnectionMetrics> {
        self.metrics.values().collect()
    }

    pub fn clear_history(&mut self) {
        self.history.clear();
    }
}

pub type AppState = Arc<Mutex<ConnectionManager>>;

pub fn create_app_state() -> AppState {
    Arc::new(Mutex::new(ConnectionManager::new()))
}
