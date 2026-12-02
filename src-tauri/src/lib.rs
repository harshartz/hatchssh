pub mod commands;
pub mod db;
pub mod error;
pub mod secrets;
pub mod ssh_config;

use std::sync::Mutex;
use tauri::Manager;

use commands::AppState;
use db::Database;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let db_path = app_data_dir.join("nexssh.db");
            let database = Database::open(&db_path).expect("failed to initialize SQLite database");
            app.manage(AppState {
                db: Mutex::new(database),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard_stats,
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::duplicate_connection,
            commands::toggle_favorite,
            commands::list_groups,
            commands::create_group,
            commands::list_ssh_keys,
            commands::list_tunnels,
            commands::list_commands,
            commands::list_history,
            commands::clear_history,
            commands::get_settings,
            commands::update_settings,
            commands::test_ssh_connection,
            commands::open_ssh_session,
            commands::send_terminal_input,
            commands::resize_terminal,
            commands::close_ssh_session,
            commands::resolve_host_key_prompt,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NEXSSH");
}
