use tauri::State;
use uuid::Uuid;
use chrono::Utc;

use crate::connection_manager::AppState;
use std::collections::HashMap;
use crate::models::{ConnectionConfig, ConnectionMetrics, IndexInfo, ForeignKeyInfo, QueryHistoryEntry, QueryResult, SchemaInfo};

#[tauri::command]
pub async fn create_connection(
    state: State<'_, AppState>,
    name: String,
    db_type: String,
    host: String,
    port: u16,
    username: String,
    password: String,
    database: Option<String>,
    use_ssl: Option<bool>,
) -> Result<String, String> {
    let config = ConnectionConfig {
        id: Uuid::new_v4().to_string(),
        name,
        db_type: serde_json::from_str(&format!("\"{}\"", db_type))
            .map_err(|_| format!("Invalid database type: {}", db_type))?,
        host,
        port,
        username,
        password,
        database,
        use_ssl: use_ssl.unwrap_or(false),
    };

    let mut manager = state.lock().await;
    manager.add_connection(config).await
}

#[tauri::command]
pub async fn test_connection(
    state: State<'_, AppState>,
    name: String,
    db_type: String,
    host: String,
    port: u16,
    username: String,
    password: String,
    database: Option<String>,
    use_ssl: Option<bool>,
) -> Result<bool, String> {
    let config = ConnectionConfig {
        id: "test".to_string(),
        name,
        db_type: serde_json::from_str(&format!("\"{}\"", db_type))
            .map_err(|_| format!("Invalid database type: {}", db_type))?,
        host,
        port,
        username,
        password,
        database,
        use_ssl: use_ssl.unwrap_or(false),
    };

    let manager = state.lock().await;
    manager.test_connection(&config).await
}

#[tauri::command]
pub async fn remove_connection(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    let mut manager = state.lock().await;
    manager.remove_connection(&connection_id).await
}

#[tauri::command]
pub async fn get_connections(
    state: State<'_, AppState>,
) -> Result<Vec<ConnectionConfig>, String> {
    let manager = state.lock().await;
    Ok(manager.get_all_configs())
}

#[tauri::command]
pub async fn run_query(
    state: State<'_, AppState>,
    connection_id: String,
    query: String,
    database: Option<String>,
) -> Result<QueryResult, String> {
    let mut manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;

    let start = std::time::Instant::now();
    let result = client.execute_query_with_db(&query, database.as_deref()).await;
    let elapsed = start.elapsed().as_millis() as u64;

    let history_entry = QueryHistoryEntry {
        id: Uuid::new_v4().to_string(),
        connection_id: connection_id.clone(),
        query: query.clone(),
        executed_at: Utc::now().to_rfc3339(),
        execution_time_ms: elapsed,
        row_count: result.as_ref().map(|r| r.rows.len() as u64).unwrap_or(0),
        success: result.is_ok(),
        error: result.as_ref().err().cloned(),
    };

    manager.add_history_entry(history_entry);
    result
}

#[tauri::command]
pub async fn list_databases(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Vec<String>, String> {
    let manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;
    client.list_databases().await
}

#[tauri::command]
pub async fn list_tables(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
) -> Result<Vec<String>, String> {
    let manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;
    client.list_tables(&database).await
}

#[tauri::command]
pub async fn get_schema(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
    table: String,
) -> Result<SchemaInfo, String> {
    let manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;
    client.get_schema(&database, &table).await
}

#[tauri::command]
pub async fn get_query_history(
    state: State<'_, AppState>,
    connection_id: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<QueryHistoryEntry>, String> {
    let manager = state.lock().await;
    let entries = manager.get_history(connection_id.as_deref(), limit.unwrap_or(50));
    Ok(entries.into_iter().cloned().collect())
}

#[tauri::command]
pub async fn get_metrics(
    state: State<'_, AppState>,
    connection_id: Option<String>,
) -> Result<Vec<ConnectionMetrics>, String> {
    let manager = state.lock().await;
    match connection_id {
        Some(id) => {
            Ok(manager.get_metrics(&id).into_iter().cloned().collect())
        }
        None => {
            Ok(manager.get_all_metrics().into_iter().cloned().collect())
        }
    }
}

#[tauri::command]
pub async fn clear_history(
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut manager = state.lock().await;
    manager.clear_history();
    Ok(())
}

#[tauri::command]
pub async fn get_server_info(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<HashMap<String, serde_json::Value>, String> {
    let manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;
    client.get_server_info().await
}

#[tauri::command]
pub async fn get_indexes(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
    table: String,
) -> Result<Vec<IndexInfo>, String> {
    let manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;
    client.get_indexes(&database, &table).await
}

#[tauri::command]
pub async fn get_foreign_keys(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
    table: String,
) -> Result<Vec<ForeignKeyInfo>, String> {
    let manager = state.lock().await;
    let client = manager.get_client(&connection_id)?;
    client.get_foreign_keys(&database, &table).await
}

#[tauri::command]
pub async fn ai_generate_query(
    prompt: String,
    db_type: String,
    context: String,
    conversation: Vec<serde_json::Value>,
    api_key: Option<String>,
) -> Result<String, String> {
    let key = api_key
        .filter(|k| !k.trim().is_empty())
        .or_else(|| std::env::var("groq_api_key").ok())
        .or_else(|| std::env::var("GROQ_API_KEY").ok())
        .ok_or_else(|| "Groq API key not set. Please add it in Settings → AI Settings.".to_string())?;

    let system_prompt = match db_type.as_str() {
        "redis" => format!(
            "You are a Redis expert assistant for a database client called DataDeck.\n\
             Help users write Redis commands. Always return ONLY the Redis command without explanation unless asked.\n\
             Supported commands: GET, SET, DEL, KEYS, HGETALL, HSET, HGET, LPUSH, LRANGE, SADD, SMEMBERS, EXPIRE, TTL, INFO, DBSIZE, FLUSHDB, SCAN.\n\
             Context:\n{}",
            context
        ),
        "mongodb" => format!(
            "You are a MongoDB expert assistant for a database client called DataDeck.\n\
             Help users query MongoDB. Always return a JSON command in this exact format:\n\
             {{\"database\": \"dbname\", \"collection\": \"colname\", \"operation\": \"find\", \"filter\": {{}}}}\n\
             Supported operations: find, count, aggregate. Always wrap in a ```json code block.\n\
             Context:\n{}",
            context
        ),
        "elasticsearch" => format!(
            "You are an Elasticsearch expert assistant for a database client called DataDeck.\n\
             Help users write Elasticsearch queries. Always return a JSON command in this exact format:\n\
             {{\"index\": \"index_name\", \"body\": {{\"query\": {{\"match_all\": {{}}}}}}}}\n\
             Wrap query bodies in valid Elasticsearch DSL. Always wrap in a ```json code block.\n\
             Context:\n{}",
            context
        ),
        _ => format!(
            "You are a helpful SQL assistant for a {} database client called DataDeck.\n\
             You help users write SQL queries based on their natural language requests.\n\
             Always return ONLY the SQL query without explanation unless the user asks for an explanation.\n\
             If the user asks for explanation, be brief and concise.\n\
             Database context (tables, columns, schemas):\n{}\n\
             Important rules:\n\
             - Generate valid {} SQL syntax\n\
             - Use backticks for MySQL identifiers, double quotes for PostgreSQL\n\
             - Default to LIMIT 100 for SELECT queries unless user specifies otherwise\n\
             - If the user asks something unrelated to databases, politely redirect them",
            db_type, context, db_type
        ),
    };

    let mut messages = vec![
        serde_json::json!({ "role": "system", "content": system_prompt }),
    ];

    for msg in &conversation {
        messages.push(msg.clone());
    }

    messages.push(serde_json::json!({ "role": "user", "content": prompt }));

    let client = reqwest::Client::new();
    let response = client
        .post("https://api.groq.com/openai/v1/chat/completions")
        .header("Authorization", format!("Bearer {}", key))
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({
            "model": "llama-3.3-70b-versatile",
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": 2048,
        }))
        .send()
        .await
        .map_err(|e| format!("Failed to call Groq API: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Groq API error ({}): {}", status, body));
    }

    let body: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse Groq response: {}", e))?;

    let content = body["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("No response generated")
        .to_string();

    Ok(content)
}

// ─── Google OAuth2 + Drive Sync ───

use base64::Engine;
use sha2::{Sha256, Digest};
use rand::Rng;
use std::sync::OnceLock;
use tokio::sync::Mutex as TokioMutex;

// PKCE state stored between start → exchange
struct PkceState {
    verifier: String,
    redirect_port: u16,
}

static PKCE_STATE: OnceLock<TokioMutex<Option<PkceState>>> = OnceLock::new();

fn pkce_store() -> &'static TokioMutex<Option<PkceState>> {
    PKCE_STATE.get_or_init(|| TokioMutex::new(None))
}

fn generate_pkce() -> (String, String) {
    let mut rng = rand::thread_rng();
    let verifier: String = (0..64).map(|_| {
        let idx = rng.gen_range(0..62);
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[idx] as char
    }).collect();
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let hash = hasher.finalize();
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(hash);
    (verifier, challenge)
}

/// Start OAuth2 flow: spin up a tiny localhost HTTP server, open browser, wait for callback
#[tauri::command]
pub async fn google_auth_start(
    client_id: String,
) -> Result<String, String> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind callback server: {}", e))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();

    let (verifier, challenge) = generate_pkce();
    *pkce_store().lock().await = Some(PkceState { verifier, redirect_port: port });

    let redirect_uri = format!("http://127.0.0.1:{}", port);
    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?\
        client_id={}&\
        redirect_uri={}&\
        response_type=code&\
        scope=openid%20email%20profile%20https://www.googleapis.com/auth/drive.appdata&\
        access_type=offline&\
        prompt=consent&\
        code_challenge={}&\
        code_challenge_method=S256",
        urlencoding(&client_id),
        urlencoding(&redirect_uri),
        urlencoding(&challenge),
    );

    // Open the browser
    opener::open(&auth_url).map_err(|e| format!("Failed to open browser: {}", e))?;

    // Wait for the callback (with timeout)
    let result = tokio::time::timeout(std::time::Duration::from_secs(120), async {
        let (stream, _) = listener.accept().await.map_err(|e| format!("Accept error: {}", e))?;

        let mut buf = vec![0u8; 4096];
        stream.readable().await.map_err(|e| e.to_string())?;
        let n = stream.try_read(&mut buf).map_err(|e| e.to_string())?;
        let request = String::from_utf8_lossy(&buf[..n]);

        // Extract code from GET /?code=xxx&...
        let code = request
            .lines()
            .next()
            .and_then(|line| line.split_whitespace().nth(1))
            .and_then(|path| {
                url::Url::parse(&format!("http://localhost{}", path)).ok()
            })
            .and_then(|u| {
                u.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.to_string())
            })
            .ok_or_else(|| "No authorization code received".to_string())?;

        // Respond to browser
        let response_html = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n\
            <html><body style='font-family:system-ui;text-align:center;padding:60px;background:#1a1a2e;color:#fff'>\
            <h2>✓ Signed in to DataDeck!</h2><p>You can close this tab and return to the app.</p>\
            <script>setTimeout(()=>window.close(),2000)</script></body></html>";
        stream.writable().await.map_err(|e| e.to_string())?;
        stream.try_write(response_html.as_bytes()).map_err(|e| e.to_string())?;

        Ok::<String, String>(code)
    })
    .await
    .map_err(|_| "Login timed out after 120 seconds".to_string())??;

    Ok(result)
}

fn urlencoding(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

/// Exchange the auth code for tokens
#[tauri::command]
pub async fn google_auth_exchange(
    code: String,
    client_id: String,
    client_secret: String,
) -> Result<serde_json::Value, String> {
    let state = pkce_store().lock().await;
    let pkce = state.as_ref().ok_or("No PKCE state — call google_auth_start first")?;
    let redirect_uri = format!("http://127.0.0.1:{}", pkce.redirect_port);

    let client = reqwest::Client::new();
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("code", code.as_str()),
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", pkce.verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Token exchange failed: {}", e))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Token exchange error: {}", body));
    }

    let tokens: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;

    // Fetch user profile
    let access_token = tokens["access_token"].as_str().unwrap_or("");
    let profile_resp = client
        .get("https://www.googleapis.com/oauth2/v3/userinfo")
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Profile fetch error: {}", e))?;
    let profile: serde_json::Value = profile_resp.json().await.unwrap_or_default();

    Ok(serde_json::json!({
        "access_token": tokens["access_token"],
        "refresh_token": tokens["refresh_token"],
        "expires_in": tokens["expires_in"],
        "email": profile["email"],
        "name": profile["name"],
        "picture": profile["picture"],
    }))
}

/// Refresh an expired access token
#[tauri::command]
pub async fn google_refresh_token(
    refresh_token: String,
    client_id: String,
    client_secret: String,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::new();
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("refresh_token", refresh_token.as_str()),
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|e| format!("Token refresh failed: {}", e))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Token refresh error: {}", body));
    }

    resp.json().await.map_err(|e| e.to_string())
}

/// Upload a JSON string to Google Drive appdata folder
#[tauri::command]
pub async fn google_drive_upload(
    access_token: String,
    data: String,
) -> Result<String, String> {
    let client = reqwest::Client::new();

    // Check if the file already exists in appdata
    let list_resp = client
        .get("https://www.googleapis.com/drive/v3/files")
        .bearer_auth(&access_token)
        .query(&[
            ("spaces", "appDataFolder"),
            ("q", "name = 'datadeck_backup.json'"),
            ("fields", "files(id)"),
        ])
        .send()
        .await
        .map_err(|e| format!("Drive list error: {}", e))?;

    let list_body: serde_json::Value = list_resp.json().await.map_err(|e| e.to_string())?;
    let existing_id = list_body["files"]
        .as_array()
        .and_then(|f| f.first())
        .and_then(|f| f["id"].as_str())
        .map(|s| s.to_string());

    if let Some(file_id) = existing_id {
        // Update existing file
        let resp = client
            .patch(format!(
                "https://www.googleapis.com/upload/drive/v3/files/{}?uploadType=media",
                file_id
            ))
            .bearer_auth(&access_token)
            .header("Content-Type", "application/json")
            .body(data)
            .send()
            .await
            .map_err(|e| format!("Drive update error: {}", e))?;
        if !resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Drive update failed: {}", body));
        }
        Ok(file_id)
    } else {
        // Create new file in appdata
        let boundary = "datadeck_boundary";
        let metadata = serde_json::json!({
            "name": "datadeck_backup.json",
            "parents": ["appDataFolder"],
        });
        let body = format!(
            "--{}\r\nContent-Type: application/json\r\n\r\n{}\r\n--{}\r\nContent-Type: application/json\r\n\r\n{}\r\n--{}--",
            boundary,
            serde_json::to_string(&metadata).unwrap(),
            boundary,
            data,
            boundary,
        );

        let resp = client
            .post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart")
            .bearer_auth(&access_token)
            .header(
                "Content-Type",
                format!("multipart/related; boundary={}", boundary),
            )
            .body(body)
            .send()
            .await
            .map_err(|e| format!("Drive create error: {}", e))?;
        if !resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Drive create failed: {}", body));
        }
        let created: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        Ok(created["id"].as_str().unwrap_or("").to_string())
    }
}

/// Download backup from Google Drive appdata folder
#[tauri::command]
pub async fn google_drive_download(
    access_token: String,
) -> Result<String, String> {
    let client = reqwest::Client::new();

    let list_resp = client
        .get("https://www.googleapis.com/drive/v3/files")
        .bearer_auth(&access_token)
        .query(&[
            ("spaces", "appDataFolder"),
            ("q", "name = 'datadeck_backup.json'"),
            ("fields", "files(id)"),
        ])
        .send()
        .await
        .map_err(|e| format!("Drive list error: {}", e))?;

    let list_body: serde_json::Value = list_resp.json().await.map_err(|e| e.to_string())?;
    let file_id = list_body["files"]
        .as_array()
        .and_then(|f| f.first())
        .and_then(|f| f["id"].as_str())
        .ok_or_else(|| "No backup found on Google Drive".to_string())?;

    let resp = client
        .get(format!(
            "https://www.googleapis.com/drive/v3/files/{}?alt=media",
            file_id
        ))
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|e| format!("Drive download error: {}", e))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Drive download failed: {}", body));
    }

    resp.text().await.map_err(|e| e.to_string())
}

// ─── API Client: HTTP Request Proxy ───

#[tauri::command]
pub async fn send_http_request(
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .build()
        .map_err(|e| e.to_string())?;

    let start = std::time::Instant::now();

    let mut req = match method.to_uppercase().as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "PATCH" => client.patch(&url),
        "DELETE" => client.delete(&url),
        "HEAD" => client.head(&url),
        other => return Err(format!("Unsupported method: {}", other)),
    };

    for (k, v) in &headers {
        req = req.header(k.as_str(), v.as_str());
    }

    if let Some(b) = body {
        req = req.body(b);
    }

    let resp = req.send().await.map_err(|e| format!("Request failed: {}", e))?;
    let elapsed = start.elapsed().as_millis() as u64;
    let status = resp.status().as_u16();
    let status_text = resp.status().canonical_reason().unwrap_or("").to_string();

    let mut resp_headers: HashMap<String, String> = HashMap::new();
    for (k, v) in resp.headers() {
        resp_headers.insert(k.to_string(), v.to_str().unwrap_or("").to_string());
    }

    let resp_body = resp.text().await.unwrap_or_default();
    let size = resp_body.len() as u64;

    Ok(serde_json::json!({
        "status": status,
        "status_text": status_text,
        "headers": resp_headers,
        "body": resp_body,
        "time_ms": elapsed,
        "size": size,
    }))
}

// ─── Container Management: Docker Commands ───

use std::process::Command;

fn docker_cmd(args: &[&str]) -> Result<String, String> {
    let output = Command::new("docker")
        .args(args)
        .output()
        .map_err(|e| format!("Failed to run docker: {}. Is Docker installed and running?", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(format!("Docker error: {}", err));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
pub async fn docker_list_containers() -> Result<Vec<serde_json::Value>, String> {
    let out = docker_cmd(&[
        "ps", "-a", "--format",
        "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}\t{{.Ports}}\t{{.CreatedAt}}"
    ])?;

    let containers: Vec<serde_json::Value> = out.lines().filter(|l| !l.is_empty()).map(|line| {
        let parts: Vec<&str> = line.split('\t').collect();
        serde_json::json!({
            "id": parts.first().unwrap_or(&""),
            "name": parts.get(1).unwrap_or(&""),
            "image": parts.get(2).unwrap_or(&""),
            "state": parts.get(3).unwrap_or(&""),
            "status": parts.get(4).unwrap_or(&""),
            "ports": parts.get(5).unwrap_or(&""),
            "created": parts.get(6).unwrap_or(&""),
        })
    }).collect();

    Ok(containers)
}

#[tauri::command]
pub async fn docker_list_images() -> Result<Vec<serde_json::Value>, String> {
    let out = docker_cmd(&[
        "images", "--format",
        "{{.ID}}\t{{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedSince}}"
    ])?;

    let images: Vec<serde_json::Value> = out.lines().filter(|l| !l.is_empty()).map(|line| {
        let parts: Vec<&str> = line.split('\t').collect();
        serde_json::json!({
            "id": parts.first().unwrap_or(&""),
            "repository": parts.get(1).unwrap_or(&""),
            "tag": parts.get(2).unwrap_or(&""),
            "size": parts.get(3).unwrap_or(&""),
            "created": parts.get(4).unwrap_or(&""),
        })
    }).collect();

    Ok(images)
}

#[tauri::command]
pub async fn docker_list_volumes() -> Result<Vec<serde_json::Value>, String> {
    let out = docker_cmd(&["volume", "ls", "--format", "{{.Name}}\t{{.Driver}}\t{{.Mountpoint}}"])?;

    let vols: Vec<serde_json::Value> = out.lines().filter(|l| !l.is_empty()).map(|line| {
        let parts: Vec<&str> = line.split('\t').collect();
        serde_json::json!({
            "name": parts.first().unwrap_or(&""),
            "driver": parts.get(1).unwrap_or(&""),
            "mountpoint": parts.get(2).unwrap_or(&""),
        })
    }).collect();

    Ok(vols)
}

#[tauri::command]
pub async fn docker_list_networks() -> Result<Vec<serde_json::Value>, String> {
    let out = docker_cmd(&["network", "ls", "--format", "{{.ID}}\t{{.Name}}\t{{.Driver}}\t{{.Scope}}"])?;

    let nets: Vec<serde_json::Value> = out.lines().filter(|l| !l.is_empty()).map(|line| {
        let parts: Vec<&str> = line.split('\t').collect();
        serde_json::json!({
            "id": parts.first().unwrap_or(&""),
            "name": parts.get(1).unwrap_or(&""),
            "driver": parts.get(2).unwrap_or(&""),
            "scope": parts.get(3).unwrap_or(&""),
        })
    }).collect();

    Ok(nets)
}

#[tauri::command]
pub async fn docker_container_action(container_id: String, action: String) -> Result<String, String> {
    match action.as_str() {
        "start" => docker_cmd(&["start", &container_id]),
        "stop" => docker_cmd(&["stop", &container_id]),
        "restart" => docker_cmd(&["restart", &container_id]),
        "remove" => docker_cmd(&["rm", "-f", &container_id]),
        other => Err(format!("Unknown action: {}", other)),
    }
}

#[tauri::command]
pub async fn docker_container_logs(container_id: String, tail: u32) -> Result<String, String> {
    docker_cmd(&["logs", "--tail", &tail.to_string(), &container_id])
}
