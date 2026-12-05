use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent,
    menu::{Menu, MenuItemBuilder, PredefinedMenuItem},
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

#[derive(Default)]
pub struct MailtoQueue(Mutex<Vec<String>>);

pub fn configure(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .manage(MailtoQueue::default())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_filter(|label| label == "main")
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE)
                .build(),
        )
        .menu(|app| {
            let menu = Menu::default(app)?;
            let items = menu.items()?;
            if let [application, file, ..] = items.as_slice() {
                if let (Some(application), Some(file)) =
                    (application.as_submenu(), file.as_submenu())
                {
                    let updates =
                        MenuItemBuilder::with_id("check-for-updates", "Check for Updates…")
                            .build(app)?;
                    let settings = MenuItemBuilder::with_id("settings", "Settings…")
                        .accelerator("Cmd+,")
                        .build(app)?;
                    let compose = MenuItemBuilder::with_id("new-message", "New Message")
                        .accelerator("Cmd+N")
                        .build(app)?;
                    let separator = PredefinedMenuItem::separator(app)?;
                    application.insert_items(&[&updates, &separator, &settings], 1)?;
                    file.insert_items(&[&compose, &separator], 0)?;
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            let event_name = match event.id().as_ref() {
                "new-message" => "mailbit-menu-new-message",
                "settings" => "mailbit-menu-settings",
                "check-for-updates" => "mailbit-menu-check-for-updates",
                _ => return,
            };
            reveal(app, Some(event_name));
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if window.hide().is_ok() {
                        api.prevent_close();
                        if let Err(error) = window
                            .app_handle()
                            .save_window_state(StateFlags::POSITION | StateFlags::SIZE)
                        {
                            eprintln!("Could not save Mailbit window position and size: {error}");
                        }
                    }
                }
            }
        })
}

fn reveal(app: &AppHandle, event: Option<&str>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        if let Some(event) = event {
            let _ = window.emit(event, ());
        }
    }
}

pub fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } => reveal(app, None),
        RunEvent::Opened { urls, .. } => {
            let queue = app.state::<MailtoQueue>();
            let Ok(mut pending) = queue.0.lock() else {
                return;
            };
            let previous = pending.len();
            pending.extend(
                urls.into_iter()
                    .filter(|url| url.scheme() == "mailto")
                    .map(|url| url.to_string()),
            );
            if pending.len() != previous {
                drop(pending);
                reveal(app, Some("mailbit-mailto"));
            }
        }
        _ => {}
    }
}

pub fn take_mailto_links(window: &tauri::WebviewWindow) -> Result<Vec<String>, String> {
    window
        .state::<MailtoQueue>()
        .0
        .lock()
        .map(|mut pending| std::mem::take(&mut *pending))
        .map_err(|_| "Could not open the mail link.".into())
}

pub fn update_inbox_indicator(
    window: &tauri::WebviewWindow,
    unread: Option<u64>,
    new_mail: u32,
) -> Result<(), String> {
    if let Some(unread) = unread {
        window
            .set_badge_label((unread > 0).then(|| unread.to_string()))
            .map_err(|error| error.to_string())?;
    }
    if new_mail > 0 {
        let body = if new_mail == 1 {
            "You have a new unread message.".to_string()
        } else {
            format!("You have {new_mail} new unread messages.")
        };
        window
            .notification()
            .builder()
            .title("Mailbit")
            .body(body)
            .show()
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}
