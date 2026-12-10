pub mod cli;
pub mod commands;
pub mod db;
pub mod error;
pub mod local_fs;
pub mod monitor;
pub mod secrets;
pub mod sftp;
pub mod ssh_config;
pub mod ssh_engine;

use std::sync::{Arc, Mutex};
use tauri::Manager;

use commands::AppState;
use db::Database;
use secrets::VaultState;
use sftp::SftpManager;
use ssh_engine::SessionManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let db_path = app_data_dir.join("nexssh.db");
            let database = Database::open(&db_path).expect("failed to initialize SQLite database");
            let vault = VaultState::new(&app_data_dir);
            let ssh = Arc::new(SessionManager::new());
            app.manage(AppState {
                db: Arc::new(Mutex::new(database)),
                vault: Arc::new(Mutex::new(vault)),
                ssh,
                sftp: Arc::new(SftpManager::new()),
            });
            // The window starts hidden and the frontend shows it once it has painted (no white
            // flash). Safety net: show it anyway after a few seconds if that never happens.
            if let Some(window) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    if !window.is_visible().unwrap_or(true) {
                        let _ = window.show();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard_stats,
            commands::list_connections,
            commands::save_connection,
            commands::get_connection_secret,
            commands::delete_connection,
            commands::duplicate_connection,
            commands::toggle_favorite,
            commands::list_groups,
            commands::create_group,
            commands::update_group,
            commands::delete_group,
            commands::list_ssh_keys,
            commands::save_ssh_key,
            commands::delete_ssh_key,
            commands::list_tunnels,
            commands::save_tunnel,
            commands::delete_tunnel,
            commands::list_commands,
            commands::save_command,
            commands::toggle_command_favorite,
            commands::delete_command,
            commands::list_snippets,
            commands::save_snippet,
            commands::delete_snippet,
            commands::list_known_hosts,
            commands::delete_known_host,
            commands::list_history,
            commands::clear_history,
            commands::list_transfers,
            commands::get_local_home_dir,
            commands::list_local_directory,
            commands::create_local_directory,
            commands::rename_local_entry,
            commands::delete_local_entry,
            commands::get_settings,
            commands::update_settings,
            commands::get_vault_status,
            commands::unlock_vault,
            commands::lock_vault_cmd,
            commands::export_encrypted_backup,
            commands::import_encrypted_backup,
            commands::test_ssh_connection,
            commands::open_ssh_session,
            commands::open_quick_session,
            commands::send_terminal_input,
            commands::resize_terminal,
            commands::close_ssh_session,
            commands::resolve_host_key_prompt,
            commands::get_server_stats,
            commands::sftp_list_directory,
            commands::sftp_create_directory,
            commands::sftp_rename,
            commands::sftp_delete,
            commands::sftp_upload,
            commands::sftp_download,
            commands::sftp_disconnect,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Hatch");
}
