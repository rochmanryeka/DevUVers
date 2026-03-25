use async_trait::async_trait;
use elasticsearch::Elasticsearch;
use elasticsearch::auth::Credentials;
use elasticsearch::cert::CertificateValidation;
use elasticsearch::http::transport::{SingleNodeConnectionPool, TransportBuilder};
use std::sync::Arc;
use tokio::sync::Mutex;
use url::Url;

use std::collections::HashMap;
use crate::models::{ColumnInfo, ConnectionConfig, QueryResult, SchemaInfo};
use crate::traits::DatabaseClient;

pub struct ElasticsearchClient {
    config: ConnectionConfig,
    client: Arc<Mutex<Option<Elasticsearch>>>,
}

impl ElasticsearchClient {
    pub fn new(config: ConnectionConfig) -> Self {
        Self {
            config,
            client: Arc::new(Mutex::new(None)),
        }
    }
}

#[async_trait]
impl DatabaseClient for ElasticsearchClient {
    async fn connect(&self) -> Result<(), String> {
        let scheme = if self.config.use_ssl { "https" } else { "http" };
        let url_str = format!("{}://{}:{}", scheme, self.config.host, self.config.port);
        let url = Url::parse(&url_str).map_err(|e| format!("Invalid URL: {}", e))?;

        let conn_pool = SingleNodeConnectionPool::new(url);
        let mut builder = TransportBuilder::new(conn_pool)
            .cert_validation(CertificateValidation::None);

        if !self.config.username.is_empty() {
            builder = builder.auth(Credentials::Basic(
                self.config.username.clone(),
                self.config.password.clone(),
            ));
        }

        let transport = builder.build()
            .map_err(|e| format!("Elasticsearch transport error: {}", e))?;
        let client = Elasticsearch::new(transport);

        // Test with a ping
        client
            .ping()
            .send()
            .await
            .map_err(|e| format!("Elasticsearch ping error: {}", e))?;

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

        // Parse query JSON: {"index": "my_index", "body": {"query": {"match_all": {}}}}
        let cmd: serde_json::Value = serde_json::from_str(query)
            .map_err(|e| format!("Invalid query JSON: {}. Expected format: {{\"index\": \"idx\", \"body\": {{\"query\": {{\"match_all\": {{}}}}}}}}", e))?;

        let index = cmd["index"].as_str().ok_or("Missing 'index' field")?;

        let body = if cmd["body"].is_object() {
            cmd["body"].clone()
        } else {
            serde_json::json!({"query": {"match_all": {}}})
        };

        let response = client
            .search(elasticsearch::SearchParts::Index(&[index]))
            .body(body)
            .send()
            .await
            .map_err(|e| format!("Search error: {}", e))?;

        let response_body: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Response parse error: {}", e))?;

        let hits = &response_body["hits"]["hits"];
        let hits_array = hits.as_array().ok_or("No hits found")?;

        let mut all_keys: Vec<String> = Vec::new();
        let mut docs: Vec<&serde_json::Value> = Vec::new();

        for hit in hits_array.iter().take(100) {
            let source = &hit["_source"];
            if let Some(obj) = source.as_object() {
                for key in obj.keys() {
                    if !all_keys.contains(key) {
                        all_keys.push(key.clone());
                    }
                }
            }
            docs.push(hit);
        }

        // Add _id as first column
        let mut columns = vec!["_id".to_string()];
        columns.extend(all_keys.clone());

        let rows: Vec<Vec<serde_json::Value>> = docs.iter().map(|hit| {
            let mut row = vec![hit["_id"].clone()];
            let source = &hit["_source"];
            for key in &all_keys {
                row.push(source.get(key).cloned().unwrap_or(serde_json::Value::Null));
            }
            row
        }).collect();

        let elapsed = start.elapsed().as_millis() as u64;

        Ok(QueryResult {
            columns,
            rows,
            affected_rows: 0,
            execution_time_ms: elapsed,
        })
    }

    async fn list_databases(&self) -> Result<Vec<String>, String> {
        // In ES, "databases" are indices
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        let response = client
            .cat()
            .indices(elasticsearch::cat::CatIndicesParts::None)
            .format("json")
            .send()
            .await
            .map_err(|e| format!("Error listing indices: {}", e))?;

        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Parse error: {}", e))?;

        let indices: Vec<String> = body
            .as_array()
            .unwrap_or(&vec![])
            .iter()
            .filter_map(|i| i["index"].as_str().map(|s| s.to_string()))
            .collect();

        Ok(indices)
    }

    async fn list_tables(&self, index: &str) -> Result<Vec<String>, String> {
        // For ES, tables are types. In ES 7+, there's only _doc.
        // We'll return the field names as "tables" of the index
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        let response = client
            .indices()
            .get_mapping(elasticsearch::indices::IndicesGetMappingParts::Index(&[index]))
            .send()
            .await
            .map_err(|e| format!("Error getting mapping: {}", e))?;

        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Parse error: {}", e))?;

        let properties = &body[index]["mappings"]["properties"];
        let fields: Vec<String> = properties
            .as_object()
            .map(|o| o.keys().cloned().collect())
            .unwrap_or_default();

        Ok(fields)
    }

    async fn get_schema(&self, index: &str, _table: &str) -> Result<SchemaInfo, String> {
        let guard = self.client.lock().await;
        let client = guard.as_ref().ok_or("Not connected")?;

        let response = client
            .indices()
            .get_mapping(elasticsearch::indices::IndicesGetMappingParts::Index(&[index]))
            .send()
            .await
            .map_err(|e| format!("Error getting mapping: {}", e))?;

        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Parse error: {}", e))?;

        let properties = &body[index]["mappings"]["properties"];
        let columns: Vec<ColumnInfo> = properties
            .as_object()
            .map(|obj| {
                obj.iter()
                    .map(|(name, val)| ColumnInfo {
                        name: name.clone(),
                        data_type: val["type"].as_str().unwrap_or("object").to_string(),
                        is_nullable: true,
                        is_primary_key: false,
                        default_value: None,
                    })
                    .collect()
            })
            .unwrap_or_default();

        Ok(SchemaInfo {
            table_name: index.to_string(),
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

        // Cluster health
        let health_resp = client.cluster().health(elasticsearch::cluster::ClusterHealthParts::None)
            .send().await.map_err(|e| format!("Cluster health error: {}", e))?;
        let health: serde_json::Value = health_resp.json().await.map_err(|e| e.to_string())?;
        info.insert("cluster_name".into(), health["cluster_name"].clone());
        info.insert("status".into(), health["status"].clone());
        info.insert("number_of_nodes".into(), health["number_of_nodes"].clone());
        info.insert("number_of_data_nodes".into(), health["number_of_data_nodes"].clone());
        info.insert("active_primary_shards".into(), health["active_primary_shards"].clone());
        info.insert("active_shards".into(), health["active_shards"].clone());
        info.insert("relocating_shards".into(), health["relocating_shards"].clone());
        info.insert("initializing_shards".into(), health["initializing_shards"].clone());
        info.insert("unassigned_shards".into(), health["unassigned_shards"].clone());
        info.insert("delayed_unassigned_shards".into(), health["delayed_unassigned_shards"].clone());
        info.insert("active_shards_percent".into(), health["active_shards_percent_as_number"].clone());

        // Cluster stats
        let stats_resp = client.cluster().stats(elasticsearch::cluster::ClusterStatsParts::None)
            .send().await.map_err(|e| format!("Cluster stats error: {}", e))?;
        let stats: serde_json::Value = stats_resp.json().await.map_err(|e| e.to_string())?;
        info.insert("indices_count".into(), stats["indices"]["count"].clone());
        info.insert("total_docs".into(), stats["indices"]["docs"]["count"].clone());
        info.insert("total_store_size_bytes".into(), stats["indices"]["store"]["size_in_bytes"].clone());
        info.insert("total_segments".into(), stats["indices"]["segments"]["count"].clone());
        info.insert("total_memory_bytes".into(), stats["indices"]["segments"]["memory_in_bytes"].clone());
        info.insert("os_mem_total_bytes".into(), stats["nodes"]["os"]["mem"]["total_in_bytes"].clone());
        info.insert("os_mem_used_bytes".into(), stats["nodes"]["os"]["mem"]["used_in_bytes"].clone());
        info.insert("os_mem_used_percent".into(), stats["nodes"]["os"]["mem"]["used_percent"].clone());
        info.insert("jvm_heap_used_bytes".into(), stats["nodes"]["jvm"]["mem"]["heap_used_in_bytes"].clone());
        info.insert("jvm_heap_max_bytes".into(), stats["nodes"]["jvm"]["mem"]["heap_max_in_bytes"].clone());
        info.insert("fs_total_bytes".into(), stats["nodes"]["fs"]["total_in_bytes"].clone());
        info.insert("fs_available_bytes".into(), stats["nodes"]["fs"]["available_in_bytes"].clone());

        // Index details
        let cat_resp = client.cat().indices(elasticsearch::cat::CatIndicesParts::None)
            .format("json").send().await.map_err(|e| e.to_string())?;
        let cat_indices: serde_json::Value = cat_resp.json().await.map_err(|e| e.to_string())?;
        let index_details: Vec<serde_json::Value> = cat_indices.as_array().unwrap_or(&vec![]).iter().map(|idx| {
            serde_json::json!({
                "index": idx["index"],
                "health": idx["health"],
                "status": idx["status"],
                "docs_count": idx["docs.count"],
                "docs_deleted": idx["docs.deleted"],
                "store_size": idx["store.size"],
                "pri_shards": idx["pri"],
                "rep_shards": idx["rep"]
            })
        }).collect();
        info.insert("indices".into(), serde_json::json!(index_details));

        // Node info
        let nodes_resp = client.cat().nodes()
            .format("json").send().await.map_err(|e| e.to_string())?;
        let cat_nodes: serde_json::Value = nodes_resp.json().await.map_err(|e| e.to_string())?;
        let node_details: Vec<serde_json::Value> = cat_nodes.as_array().unwrap_or(&vec![]).iter().map(|n| {
            serde_json::json!({
                "name": n["name"],
                "ip": n["ip"],
                "heap_percent": n["heap.percent"],
                "ram_percent": n["ram.percent"],
                "cpu": n["cpu"],
                "load_1m": n["load_1m"],
                "load_5m": n["load_5m"],
                "load_15m": n["load_15m"],
                "role": n["node.role"],
                "master": n["master"]
            })
        }).collect();
        info.insert("nodes".into(), serde_json::json!(node_details));

        Ok(info)
    }
}
