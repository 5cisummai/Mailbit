use std::{
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State, WebviewWindow};
use uuid::Uuid;

#[derive(Default)]
pub struct Telemetry(Mutex<Activity>);

#[derive(Default)]
struct Activity {
    last_day: [Option<u64>; 6],
    generation: u64,
    awaiting_inbox: bool,
    sending: [bool; 6],
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preference {
    enabled: bool,
    installation_id: Option<Uuid>,
}

fn path(window: &WebviewWindow) -> Result<std::path::PathBuf, String> {
    if window.label() != "main" {
        return Err("Analytics settings are only available in the main window.".into());
    }
    window
        .app_handle()
        .path()
        .app_config_dir()
        .map(|dir| dir.join("product-analytics.json"))
        .map_err(|_| "Could not locate analytics settings.".into())
}

fn read(path: &std::path::Path) -> Preference {
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub fn analytics_preference(window: WebviewWindow) -> Result<Preference, String> {
    Ok(read(&path(&window)?))
}

#[tauri::command]
pub fn set_analytics_preference(
    window: WebviewWindow,
    telemetry: State<'_, Telemetry>,
    enabled: bool,
) -> Result<Preference, String> {
    let path = path(&window)?;
    let mut activity = telemetry
        .0
        .lock()
        .map_err(|_| "Analytics settings are unavailable.")?;
    let mut preference = read(&path);
    preference.enabled = enabled;
    if enabled && preference.installation_id.is_none() {
        preference.installation_id = Some(Uuid::new_v4());
    }
    let save = || -> Result<(), Box<dyn std::error::Error>> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let temp = path.with_extension("tmp");
        std::fs::write(&temp, serde_json::to_vec(&preference)?)?;
        std::fs::rename(temp, &path)?;
        Ok(())
    };
    save().map_err(|_| "Could not save analytics settings. Try again.")?;
    activity.awaiting_inbox = false;
    activity.generation = activity.generation.wrapping_add(1);
    Ok(preference)
}

#[tauri::command]
pub fn record_desktop_active(
    window: WebviewWindow,
    telemetry: State<'_, Telemetry>,
) -> Result<(), String> {
    record(window, telemetry, 0, "desktop_active", None, None)
}

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MailFeature {
    Search,
    Send,
    CategoryCorrection,
}

#[tauri::command]
pub fn record_mail_feature(
    window: WebviewWindow,
    telemetry: State<'_, Telemetry>,
    feature: MailFeature,
) -> Result<(), String> {
    let (slot, feature) = match feature {
        MailFeature::Search => (1, "search"),
        MailFeature::Send => (2, "send"),
        MailFeature::CategoryCorrection => (3, "category_correction"),
    };
    record(
        window,
        telemetry,
        slot,
        "mail_feature_used",
        Some(feature),
        None,
    )
}

#[tauri::command]
pub fn record_mailbox_connection(
    window: WebviewWindow,
    telemetry: State<'_, Telemetry>,
    success: bool,
) -> Result<(), String> {
    record(
        window,
        telemetry,
        4,
        "mailbox_connect_finished",
        None,
        Some((success, None)),
    )
}

#[tauri::command]
pub fn record_first_inbox_load(
    window: WebviewWindow,
    telemetry: State<'_, Telemetry>,
    success: bool,
    elapsed_ms: u32,
) -> Result<(), String> {
    let bucket = match elapsed_ms {
        0..=999 => "under_1s",
        1000..=9999 => "1_to_10s",
        10000..=60000 => "10_to_60s",
        _ => "over_60s",
    };
    record(
        window,
        telemetry,
        5,
        "first_inbox_load_finished",
        None,
        Some((success, Some(bucket))),
    )
}

fn record(
    window: WebviewWindow,
    telemetry: State<'_, Telemetry>,
    slot: usize,
    name: &'static str,
    feature: Option<&'static str>,
    outcome: Option<(bool, Option<&'static str>)>,
) -> Result<(), String> {
    let path = path(&window)?;
    let Some(token) =
        option_env!("MAILBIT_POSTHOG_PROJECT_TOKEN").filter(|value| value.starts_with("phc_"))
    else {
        return Ok(());
    };
    let mut activity = telemetry
        .0
        .lock()
        .map_err(|_| "Analytics is unavailable.")?;
    let preference = read(&path);
    let Some(id) = preference.installation_id.filter(|_| preference.enabled) else {
        return Ok(());
    };
    let day = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Invalid system clock.")?
        .as_secs()
        / 86_400;
    if slot == 4 && outcome.is_some_and(|(success, _)| success) {
        activity.awaiting_inbox = true;
    }
    if slot == 5 && !activity.awaiting_inbox {
        return Ok(());
    }
    if (slot < 4 && activity.last_day[slot] == Some(day)) || activity.sending[slot] {
        return Ok(());
    }
    activity.sending[slot] = true;
    if slot == 5 {
        activity.awaiting_inbox = false;
    }
    let generation = activity.generation;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<Telemetry>();
        let options = posthog::ClientOptionsBuilder::default()
            .api_key(token.to_owned())
            .host("https://us.i.posthog.com".to_owned())
            .disable_geoip(true)
            .max_capture_attempts(1u32)
            .before_send(|mut event| {
                let allowed = [
                    "schema_version",
                    "feature",
                    "outcome",
                    "failure_kind",
                    "duration_bucket",
                    "app_version",
                    "os_family",
                    "$geoip_disable",
                ];
                let extra: Vec<_> = event
                    .properties()
                    .keys()
                    .filter(|key| !allowed.contains(&key.as_str()))
                    .cloned()
                    .collect();
                for key in extra {
                    event.remove_prop(&key);
                }
                Some(event)
            })
            .build();
        if let Ok(options) = options {
            let client = posthog::client(options).await;
            let allowed = state.0.lock().is_ok_and(|activity| {
                let preference = read(&path);
                activity.generation == generation
                    && preference.enabled
                    && preference.installation_id == Some(id)
            });
            if allowed {
                let mut event = posthog::Event::new(name.to_owned(), id.to_string());
                if let Some(feature) = feature {
                    let _ = event.insert_prop("feature", feature);
                }
                if let Some((success, duration)) = outcome {
                    let _ =
                        event.insert_prop("outcome", if success { "success" } else { "failure" });
                    if !success {
                        let _ = event.insert_prop("failure_kind", "unknown");
                    }
                    if let Some(duration) = duration {
                        let _ = event.insert_prop("duration_bucket", duration);
                    }
                }
                let _ = event.insert_option("process_person_profile", false);
                let _ = event.insert_prop("schema_version", 1);
                let _ = event.insert_prop("app_version", app.package_info().version.to_string());
                let _ = event.insert_prop("os_family", std::env::consts::OS);
                let delivered = client
                    .capture_immediate(event)
                    .await
                    .is_ok_and(|summary| summary.submitted() == 1 && summary.all_persisted());
                if delivered {
                    if let Ok(mut activity) = state.0.lock() {
                        activity.last_day[slot] = Some(day);
                    }
                }
            }
        }
        if let Ok(mut activity) = state.0.lock() {
            activity.sending[slot] = false;
        }
    });
    Ok(())
}
