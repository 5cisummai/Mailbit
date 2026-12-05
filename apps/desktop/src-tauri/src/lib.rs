mod telemetry;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(telemetry::Telemetry::default())
        .invoke_handler(tauri::generate_handler![system_fonts, session_credentials, telemetry::analytics_preference, telemetry::set_analytics_preference, telemetry::record_desktop_active, telemetry::record_mail_feature, telemetry::record_mailbox_connection, telemetry::record_first_inbox_load])
        .run(tauri::generate_context!())
        .expect("failed to start Mailbit");
}
