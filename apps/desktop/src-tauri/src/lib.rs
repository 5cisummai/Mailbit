mod attachment_save;
#[cfg(target_os = "macos")]
mod macos;
mod telemetry;

use tauri_plugin_dialog::DialogExt;
use tauri::Manager;
#[cfg(target_os = "windows")]
use tauri::{
    Emitter,
    menu::{MenuBuilder, SubmenuBuilder},
};

#[tauri::command]
async fn save_account_export(window: tauri::WebviewWindow, data: String) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Open Account settings in the main window.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = window
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_file_name("mailbit-account.json")
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = path.into_path().map_err(|_| "Choose a local folder.")?;
        std::fs::write(path, data).map_err(|_| "Could not save the export. Try a different folder.")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Could not save the export.")?
}

#[tauri::command]
async fn system_fonts() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        let mut fonts: Vec<String> = db.faces().filter_map(|face| face.families.first().map(|family| family.0.clone())).filter(|name| !name.starts_with('.')).collect();
        fonts.sort_unstable_by_key(|name| name.to_lowercase());
        fonts.dedup();
        fonts
    }).await.map_err(|error| error.to_string())
}

#[tauri::command]
async fn session_credentials(
    window: tauri::WebviewWindow,
    account: String,
    action: String,
    token: Option<String>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("Only the main window can access the session credential store.".into());
    }
    tauri::async_runtime::spawn_blocking(move || credentials(&account, &action, token))
        .await
        .map_err(|_| "Could not access the session credential store.".to_string())?
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
fn credentials(account: &str, action: &str, token: Option<String>) -> Result<Option<String>, String> {
    let error = |_: keyring::Error| "Could not access the Mailbit credential store.".to_string();
    let entry = keyring::Entry::new("Mailbit session", account).map_err(error)?;
    match action {
        "read" => match entry.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(error(err)),
        },
        "save" => {
            let token = token.ok_or("Missing session token.")?;
            entry.set_password(&token).map_err(error)?;
            Ok(None)
        }
        "delete" => match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(error(err)),
        },
        _ => Err("Unknown credential store action.".into()),
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn credentials(_: &str, _: &str, _: Option<String>) -> Result<Option<String>, String> {
    Err("No supported credential store on this platform.".into())
}

#[tauri::command]
fn take_mailto_links(window: tauri::WebviewWindow) -> Result<Vec<String>, String> {
    if window.label() != "main" {
        return Err("Open mail links in the main window.".into());
    }
    #[cfg(target_os = "macos")]
    return macos::take_mailto_links(&window);
    #[cfg(not(target_os = "macos"))]
    Ok(Vec::new())
}

#[tauri::command]
fn update_inbox_indicator(window: tauri::WebviewWindow, unread: Option<u64>, new_mail: u32) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can update the inbox indicator.".into());
    }
    #[cfg(target_os = "macos")]
    return macos::update_inbox_indicator(&window, unread, new_mail);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (unread, new_mail);
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(telemetry::Telemetry::default())
        .manage(attachment_save::AttachmentSaves::default())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                attachment_save::cancel_window_saves(
                    &window.state::<attachment_save::AttachmentSaves>(), window.label()
                );
            }
        })
        .invoke_handler(tauri::generate_handler![attachment_save::begin_attachment_save, attachment_save::write_attachment_chunk, attachment_save::finish_attachment_save, system_fonts, session_credentials, save_account_export, take_mailto_links, update_inbox_indicator, telemetry::analytics_preference, telemetry::set_analytics_preference, telemetry::record_desktop_active, telemetry::record_mail_feature, telemetry::record_mailbox_connection, telemetry::record_first_inbox_load]);

    #[cfg(target_os = "windows")]
    let builder = builder
        .setup(|app| {
            let handle = app.handle();
            let file_menu = SubmenuBuilder::new(handle, "File")
                .text("new-message", "New message")
                .separator()
                .text("exit", "Exit")
                .build()?;
            let menu = MenuBuilder::new(handle).item(&file_menu).build()?;
            app.set_menu(menu)?;

            let window = app.get_webview_window("main").ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::NotFound, "Main window was not created")
            })?;
            window.set_decorations(false)?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "new-message" => {
                if let Some(window) = app.get_webview_window("main") {
                    if let Err(error) = window.emit("mailbit-menu-new-message", ()) {
                        eprintln!("Could not send the New message menu event: {error}");
                    }
                } else {
                    eprintln!("Could not open a new message because the main window is unavailable.");
                }
            }
            "exit" => app.exit(0),
            _ => {}
        });

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    #[cfg(target_os = "macos")]
    let builder = macos::configure(builder);

    let app = builder.build(tauri::generate_context!()).expect("failed to start Mailbit");
    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        macos::on_event(_app, _event);
    });
}
