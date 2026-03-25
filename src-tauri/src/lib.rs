mod models;
mod traits;
mod db;
mod connection_manager;
mod commands;

use connection_manager::create_app_state;
use commands::*;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Load .env from the app's resource directory or current dir
    let _ = dotenv::dotenv();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(create_app_state())
        .invoke_handler(tauri::generate_handler![
            create_connection,
            test_connection,
            remove_connection,
            get_connections,
            run_query,
            list_databases,
            list_tables,
            get_schema,
            get_query_history,
            get_metrics,
            clear_history,
            get_server_info,
            get_indexes,
            get_foreign_keys,
            ai_generate_query,
            google_auth_start,
            google_auth_exchange,
            google_refresh_token,
            google_drive_upload,
            google_drive_download,
            // API Client
            send_http_request,
            // Container Management
            docker_list_containers,
            docker_list_images,
            docker_list_volumes,
            docker_list_networks,
            docker_container_action,
            docker_container_logs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
