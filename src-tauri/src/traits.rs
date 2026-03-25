use async_trait::async_trait;
use crate::models::{QueryResult, SchemaInfo, IndexInfo, ForeignKeyInfo};
use std::collections::HashMap;

#[async_trait]
pub trait DatabaseClient: Send + Sync {
    async fn connect(&self) -> Result<(), String>;
    async fn disconnect(&self) -> Result<(), String>;
    async fn execute_query(&self, query: &str) -> Result<QueryResult, String>;
    /// Execute a query with an optional active database context.
    /// Default: just delegates to execute_query (no database switching).
    async fn execute_query_with_db(&self, query: &str, database: Option<&str>) -> Result<QueryResult, String> {
        let _ = database;
        self.execute_query(query).await
    }
    async fn list_databases(&self) -> Result<Vec<String>, String>;
    async fn list_tables(&self, db: &str) -> Result<Vec<String>, String>;
    async fn get_schema(&self, db: &str, table: &str) -> Result<SchemaInfo, String>;
    async fn get_indexes(&self, _db: &str, _table: &str) -> Result<Vec<IndexInfo>, String> {
        Ok(vec![])
    }
    async fn get_foreign_keys(&self, _db: &str, _table: &str) -> Result<Vec<ForeignKeyInfo>, String> {
        Ok(vec![])
    }
    async fn test_connection(&self) -> Result<bool, String>;
    async fn get_server_info(&self) -> Result<HashMap<String, serde_json::Value>, String>;
}
