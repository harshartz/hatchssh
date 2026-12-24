//! System clipboard access.
//!
//! On Linux this goes through GTK rather than the clipboard plugin: on compositors without the
//! data-control protocol (e.g. GNOME 46) the plugin falls back to X11, where arboard 3.7.0 offers
//! `text/plain;charset=utf-8` but refuses to serve it, so browsers paste nothing.

use tauri::AppHandle;

use crate::error::{AppError, AppResult};

fn clipboard_error(e: impl std::fmt::Display) -> AppError {
    AppError::Clipboard(e.to_string())
}

/// Write text to the system clipboard.
#[tauri::command]
pub async fn copy_text(app: AppHandle, text: String) -> AppResult<()> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        // GTK may only be used from the main thread.
        app.run_on_main_thread(move || {
            gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).set_text(&text);
            let _ = tx.send(());
        })
        .map_err(clipboard_error)?;
        rx.await.map_err(clipboard_error)
    }
    #[cfg(not(target_os = "linux"))]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;
        app.clipboard().write_text(text).map_err(clipboard_error)
    }
}

/// Read text from the system clipboard; empty when it holds no text.
#[tauri::command]
pub async fn paste_text(app: AppHandle) -> AppResult<String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).request_text(move |_, text| {
                let _ = tx.send(text.unwrap_or_default().to_owned());
            });
        })
        .map_err(clipboard_error)?;
        rx.await.map_err(clipboard_error)
    }
    #[cfg(not(target_os = "linux"))]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;
        app.clipboard().read_text().map_err(clipboard_error)
    }
}
