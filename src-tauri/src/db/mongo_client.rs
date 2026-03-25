use async_trait::async_trait;
use mongodb::{Client, options::ClientOptions};
use mongodb::bson::{doc, Document};
use std::sync::Arc;
use tokio::sync::Mutex;

use std::collections::HashMap;
use crate::models::{ColumnInfo, ConnectionConfig, QueryResult, SchemaInfo};
use crate::traits::DatabaseClient;

pub struct MongoClient {
    config: ConnectionConfig,
    client: Arc<Mutex<Option<Client>>>,
}

impl MongoClient {
    pub fn new(config: ConnectionConfig) -> Self {
        Self {
            config,
            client: Arc::new(Mutex::new(None)),
        }
    }

    fn connection_string(&self) -> String {
        format!(
            "mongodb://{}:{}@{}:{}",
            self.config.username, self.config.password, self.config.host, self.config.port
        )
    }
}

#[async_trait]
impl DatabaseClient for MongoClient {
    async fn connect(&self) -> Result<(), String> {
        let mut client_options = ClientOptions::parse(&self.connection_string())
            .await
            .map_err(|e| format!("MongoDB connection error: {}", e))?;
        client_options.app_name = Some("DataDeck".to_string());

        let client = Client::with_options(client_options)
            .map_err(|e| format!("MongoDB client error: {}", e))?;

        // Test the connection
        client
            .database("admin")
            .run_command(doc! { "ping": 1 })
            .await
            .map_err(|e| format!("MongoDB ping error: {}", e))?;

        *self.client.lock().await = Some(client);
        Ok(())
    }

    async fn disconnect(&self) -> Result<(), String> {
        *self.client.lock().await = None;
        Ok(())
    }

    async fn execute_query(&self, query: &str) -> Result<QueryResult, String> {
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        let start = std::time::Instant::now();

        // Parse query as JSON command: {"database": "mydb", "collection": "mycol", "operation": "find", "filter": {}}
        let cmd: serde_json::Value = serde_json::from_str(query)
            .map_err(|e| format!("Invalid query JSON: {}. Expected format: {{\"database\": \"db\", \"collection\": \"col\", \"operation\": \"find\", \"filter\": {{}}}}", e))?;

        let db_name = cmd["database"].as_str().ok_or("Missing 'database' field")?;
        let collection_name = cmd["collection"].as_str().ok_or("Missing 'collection' field")?;
        let operation = cmd["operation"].as_str().unwrap_or("find");

        let db = client.database(db_name);
        let collection = db.collection::<Document>(collection_name);

        match operation {
            "find" => {
                let filter_val = &cmd["filter"];
                let filter: Document = if filter_val.is_null() || filter_val.is_object() && filter_val.as_object().map_or(true, |o| o.is_empty()) {
                    doc! {}
                } else {
                    let filter_str = serde_json::to_string(filter_val).map_err(|e| e.to_string())?;
                    mongodb::bson::from_slice(filter_str.as_bytes()).unwrap_or(doc! {})
                };

                use futures_util::StreamExt;
                let mut cursor = collection.find(filter).await.map_err(|e| format!("Find error: {}", e))?;

                let mut all_keys: Vec<String> = Vec::new();
                let mut docs: Vec<Document> = Vec::new();
                let mut count = 0u64;

                while let Some(result) = cursor.next().await {
                    if count >= 100 {
                        break;
                    }
                    match result {
                        Ok(document) => {
                            for key in document.keys() {
                                if !all_keys.contains(&key.to_string()) {
                                    all_keys.push(key.to_string());
                                }
                            }
                            docs.push(document);
                            count += 1;
                        }
                        Err(e) => return Err(format!("Cursor error: {}", e)),
                    }
                }

                let rows: Vec<Vec<serde_json::Value>> = docs.iter().map(|doc| {
                    all_keys.iter().map(|key| {
                        doc.get(key)
                            .map(|v| {
                                let json_str = serde_json::to_string(&mongodb::bson::Bson::from(v.clone())).unwrap_or_default();
                                serde_json::from_str(&json_str).unwrap_or(serde_json::Value::Null)
                            })
                            .unwrap_or(serde_json::Value::Null)
                    }).collect()
                }).collect();

                let elapsed = start.elapsed().as_millis() as u64;

                Ok(QueryResult {
                    columns: all_keys,
                    rows,
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            "count" => {
                let count = collection.count_documents(doc! {}).await.map_err(|e| format!("Count error: {}", e))?;
                let elapsed = start.elapsed().as_millis() as u64;

                Ok(QueryResult {
                    columns: vec!["count".to_string()],
                    rows: vec![vec![serde_json::Value::Number(serde_json::Number::from(count))]],
                    affected_rows: 0,
                    execution_time_ms: elapsed,
                })
            }
            _ => Err(format!("Unsupported operation: {}", operation)),
        }
    }

    async fn list_databases(&self) -> Result<Vec<String>, String> {
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        let dbs = client
            .list_database_names()
            .await
            .map_err(|e| format!("Error listing databases: {}", e))?;

        Ok(dbs)
    }

    async fn list_tables(&self, db: &str) -> Result<Vec<String>, String> {
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        let collections = client
            .database(db)
            .list_collection_names()
            .await
            .map_err(|e| format!("Error listing collections: {}", e))?;

        Ok(collections)
    }

    async fn get_schema(&self, db: &str, table: &str) -> Result<SchemaInfo, String> {
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        use futures_util::StreamExt;
        let collection = client.database(db).collection::<Document>(table);
        let mut cursor = collection.find(doc! {}).await.map_err(|e| format!("Find error: {}", e))?;

        let mut all_keys: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        let mut count = 0;

        while let Some(Ok(doc)) = cursor.next().await {
            if count >= 50 {
                break;
            }
            for (key, value) in doc.iter() {
                let bson_type = match value {
                    mongodb::bson::Bson::String(_) => "string",
                    mongodb::bson::Bson::Int32(_) => "int32",
                    mongodb::bson::Bson::Int64(_) => "int64",
                    mongodb::bson::Bson::Double(_) => "double",
                    mongodb::bson::Bson::Boolean(_) => "boolean",
                    mongodb::bson::Bson::DateTime(_) => "datetime",
                    mongodb::bson::Bson::ObjectId(_) => "objectId",
                    mongodb::bson::Bson::Array(_) => "array",
                    mongodb::bson::Bson::Document(_) => "document",
                    mongodb::bson::Bson::Null => "null",
                    _ => "unknown",
                };
                all_keys.entry(key.clone()).or_insert(bson_type.to_string());
            }
            count += 1;
        }

        let columns: Vec<ColumnInfo> = all_keys
            .into_iter()
            .map(|(name, data_type)| ColumnInfo {
                is_primary_key: name == "_id",
                name,
                data_type,
                is_nullable: true,
                default_value: None,
            })
            .collect();

        Ok(SchemaInfo {
            table_name: table.to_string(),
            columns,
        })
    }

    async fn test_connection(&self) -> Result<bool, String> {
        self.connect().await?;
        self.disconnect().await?;
        Ok(true)
    }

    async fn get_server_info(&self) -> Result<HashMap<String, serde_json::Value>, String> {
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;
        let mut info = HashMap::new();

        // serverStatus
        let db = client.database("admin");
        let status = db.run_command(doc! { "serverStatus": 1 }).await
            .map_err(|e| format!("serverStatus error: {}", e))?;

        // Version
        if let Some(v) = status.get_str("version").ok() {
            info.insert("version".into(), serde_json::json!(v));
        }

        // Uptime
        if let Some(u) = status.get_f64("uptime").ok().or(status.get_i32("uptime").ok().map(|i| i as f64)) {
            info.insert("uptime_seconds".into(), serde_json::json!(u));
        }

        // Connections
        if let Some(conn) = status.get_document("connections").ok() {
            info.insert("current_connections".into(), serde_json::json!(conn.get_i32("current").unwrap_or(0)));
            info.insert("available_connections".into(), serde_json::json!(conn.get_i32("available").unwrap_or(0)));
            info.insert("total_connections_created".into(), serde_json::json!(conn.get_i32("totalCreated").unwrap_or(0)));
        }

        // Opcounters
        if let Some(ops) = status.get_document("opcounters").ok() {
            info.insert("ops_insert".into(), serde_json::json!(ops.get_i32("insert").unwrap_or(0)));
            info.insert("ops_query".into(), serde_json::json!(ops.get_i32("query").unwrap_or(0)));
            info.insert("ops_update".into(), serde_json::json!(ops.get_i32("update").unwrap_or(0)));
            info.insert("ops_delete".into(), serde_json::json!(ops.get_i32("delete").unwrap_or(0)));
            info.insert("ops_command".into(), serde_json::json!(ops.get_i32("command").unwrap_or(0)));
        }

        // Memory
        if let Some(mem) = status.get_document("mem").ok() {
            info.insert("mem_resident_mb".into(), serde_json::json!(mem.get_i32("resident").unwrap_or(0)));
            info.insert("mem_virtual_mb".into(), serde_json::json!(mem.get_i32("virtual").unwrap_or(0)));
        }

        // Storage engine
        if let Some(se) = status.get_document("storageEngine").ok() {
            if let Ok(name) = se.get_str("name") {
                info.insert("storage_engine".into(), serde_json::json!(name));
            }
        }

        // Network
        if let Some(net) = status.get_document("network").ok() {
            info.insert("net_bytes_in".into(), serde_json::json!(net.get_i64("bytesIn").unwrap_or(0)));
            info.insert("net_bytes_out".into(), serde_json::json!(net.get_i64("bytesOut").unwrap_or(0)));
            info.insert("net_requests".into(), serde_json::json!(net.get_i64("numRequests").unwrap_or(0)));
        }

        // Database stats
        let dbs = client.list_database_names().await.unwrap_or_default();
        let mut db_stats = Vec::new();
        for db_name in dbs.iter().take(20) {
            let db = client.database(db_name);
            if let Ok(stats) = db.run_command(doc! { "dbStats": 1 }).await {
                db_stats.push(serde_json::json!({
                    "name": db_name,
                    "collections": stats.get_i32("collections").unwrap_or(0),
                    "objects": stats.get_i64("objects").unwrap_or(stats.get_i32("objects").map(|v| v as i64).unwrap_or(0)),
                    "data_size": stats.get_i64("dataSize").unwrap_or(stats.get_i32("dataSize").map(|v| v as i64).unwrap_or(0)),
                    "storage_size": stats.get_i64("storageSize").unwrap_or(stats.get_i32("storageSize").map(|v| v as i64).unwrap_or(0)),
                    "indexes": stats.get_i32("indexes").unwrap_or(0),
                    "index_size": stats.get_i64("indexSize").unwrap_or(stats.get_i32("indexSize").map(|v| v as i64).unwrap_or(0))
                }));
            }
        }
        info.insert("database_stats".into(), serde_json::json!(db_stats));

        // Replica set status (if applicable)
        if let Ok(rs) = db.run_command(doc! { "replSetGetStatus": 1 }).await {
            if let Ok(set) = rs.get_str("set") {
                info.insert("replica_set".into(), serde_json::json!(set));
            }
            if let Some(members) = rs.get_array("members").ok() {
                let member_info: Vec<serde_json::Value> = members.iter().filter_map(|m| {
                    m.as_document().map(|d| serde_json::json!({
                        "name": d.get_str("name").unwrap_or(""),
                        "state": d.get_i32("state").unwrap_or(0),
                        "state_str": d.get_str("stateStr").unwrap_or("")
                    }))
                }).collect();
                info.insert("replica_members".into(), serde_json::json!(member_info));
            }
        }

        Ok(info)
    }
}
