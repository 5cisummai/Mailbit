use std::{collections::HashMap, io::Write, path::PathBuf, sync::Mutex};

use tauri_plugin_dialog::DialogExt;

struct PendingSave {
    window: String,
    target: PathBuf,
    file: tempfile::NamedTempFile,
}

#[derive(Default)]
pub struct AttachmentSaves(Mutex<HashMap<String, PendingSave>>);

#[tauri::command]
pub async fn begin_attachment_save(
    window: tauri::WebviewWindow,
    name: String,
) -> Result<Option<String>, String> {
    use tauri::Manager;
    if window.label() != "main" && !window.label().starts_with("reader-") {
        return Err("Open the message to save its attachment.".into());
    }

    let name: String = name
        .chars()
        .map(|ch| {
            if matches!(ch, '/' | '\\' | ':') || ch.is_control() {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let name = if matches!(name.as_str(), "" | "." | "..") {
        "Attachment".into()
    } else {
        name
    };
    tauri::async_runtime::spawn_blocking(move || {
        let Some(target) = window
            .dialog()
            .file()
            .set_file_name(name)
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let target = target.into_path().map_err(|_| "Choose a local folder.")?;
        let parent = target.parent().ok_or("Choose a local folder.")?;
        let file = tempfile::NamedTempFile::new_in(parent)
            .map_err(|_| "Could not write to this folder.")?;
        let id = uuid::Uuid::new_v4().to_string();
        window
            .state::<AttachmentSaves>()
            .0
            .lock()
            .map_err(|_| "Could not start the download.")?
            .insert(
                id.clone(),
                PendingSave {
                    window: window.label().into(),
                    target,
                    file,
                },
            );
        Ok(Some(id))
    })
    .await
    .map_err(|_| "Could not start the download.")?
}

#[tauri::command]
pub fn write_attachment_chunk(
    window: tauri::WebviewWindow,
    saves: tauri::State<'_, AttachmentSaves>,
    id: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let mut saves = saves
        .0
        .lock()
        .map_err(|_| "Could not save the attachment.")?;
    let save = saves
        .get_mut(&id)
        .filter(|save| save.window == window.label())
        .ok_or("The download is no longer active.")?;
    save.file
        .write_all(&bytes)
        .map_err(|_| "Could not write the attachment.".into())
}

#[tauri::command]
pub fn finish_attachment_save(
    window: tauri::WebviewWindow,
    saves: tauri::State<'_, AttachmentSaves>,
    id: String,
    completed: bool,
) -> Result<(), String> {
    let mut pending = saves
        .0
        .lock()
        .map_err(|_| "Could not save the attachment.")?;
    if !pending
        .get(&id)
        .is_some_and(|save| save.window == window.label())
    {
        return Err("The download is no longer active.".into());
    }
    let save = pending
        .remove(&id)
        .ok_or("The download is no longer active.")?;
    drop(pending);
    if completed {
        save.file
            .persist(save.target)
            .map_err(|_| "Could not save the attachment.")?;
    }
    Ok(())
}

pub fn cancel_window_saves(saves: &AttachmentSaves, window: &str) {
    if let Ok(mut pending) = saves.0.lock() {
        pending.retain(|_, save| save.window != window);
    }
}
