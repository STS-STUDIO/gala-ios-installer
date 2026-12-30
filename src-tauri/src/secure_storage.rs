// Modified by STS Studio - 2026
#[cfg(target_os = "macos")]
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(target_os = "macos")]
use aes_gcm::{
    Aes256Gcm, Key, Nonce,
    aead::{Aead, Generate, KeyInit},
};
#[cfg(target_os = "macos")]
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
#[cfg(not(target_os = "macos"))]
use isideload::util::keyring_storage::KeyringStorage;
use isideload::util::{fs_storage::FsStorage, storage::SideloadingStorage};
use tauri::{AppHandle, Manager};
use tracing::warn;

use crate::error::AppError;

static FORCE_DISABLE_KEYRING: AtomicBool = AtomicBool::new(false);

fn restrict_dir_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700));
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

#[cfg(target_os = "macos")]
fn restrict_file_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

fn sideloading_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Misc(format!("Failed to get app data directory: {:?}", e)))?
        .join("sideloading");
    std::fs::create_dir_all(&dir).map_err(|e| {
        AppError::Filesystem("Failed to create sideloading data directory".into(), e.to_string())
    })?;
    restrict_dir_permissions(&dir);
    Ok(dir)
}

#[tauri::command]
pub fn force_disable_keyring(force: bool) {
    FORCE_DISABLE_KEYRING.store(force, Ordering::Relaxed);

    if force {
        warn!("Keyring has been forcefully disabled by the user.");
    } else if !cfg!(target_os = "macos") {
        let available = check_keyring_available();
        if !available {
            warn!("Keyring is not available and cannot be enabled.");
        }
    }
}

#[tauri::command]
pub fn keyring_available() -> bool {
    if FORCE_DISABLE_KEYRING.load(Ordering::Relaxed) {
        return false;
    }
    // On macOS, ad-hoc signed app bundles trigger repeated Login Keychain password prompts
    // after every update and per stored key. Use an owner-only (0600) encrypted local vault instead.
    #[cfg(target_os = "macos")]
    {
        true
    }
    #[cfg(not(target_os = "macos"))]
    {
        check_keyring_available()
    }
}

// Probe once per launch on Windows/Linux, only writing the test item if it doesn't exist yet.
fn check_keyring_available() -> bool {
    #[cfg(target_os = "macos")]
    {
        return false;
    }
    #[cfg(not(target_os = "macos"))]
    {
        static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *AVAILABLE.get_or_init(|| {
            let Ok(entry) = keyring::Entry::new("gala-ios-installer", "test") else {
                return false;
            };
            match entry.get_password() {
                Ok(_) => true,
                Err(keyring::Error::NoEntry) => {
                    entry.set_password("test").is_ok() && entry.get_password().is_ok()
                }
                Err(_) => false,
            }
        })
    }
}

pub fn create_sideloading_storage(
    app: &AppHandle,
) -> Result<Box<dyn SideloadingStorage>, AppError> {
    #[cfg(target_os = "macos")]
    {
        // Always store pairing files, anisette state, and CSR keys in 0700 local app support on macOS
        // so users never get spammed with repeated Login Keychain password prompts across updates.
        return Ok(Box::new(FsStorage::new(sideloading_dir(app)?)));
    }

    #[cfg(not(target_os = "macos"))]
    {
        if keyring_available() {
            Ok(Box::new(KeyringStorage::new("gala-ios-installer".to_string())))
        } else {
            warn!(
                "Keyring is not available, falling back to filesystem storage for sideloading data."
            );
            Ok(Box::new(FsStorage::new(sideloading_dir(app)?)))
        }
    }
}

#[cfg(target_os = "macos")]
fn get_or_create_vault_key(dir: &Path) -> Result<[u8; 32], AppError> {
    let key_path = dir.join(".vault_key");
    if let Ok(raw) = std::fs::read(&key_path)
        && raw.len() == 32
    {
        let mut out = [0u8; 32];
        out.copy_from_slice(&raw);
        return Ok(out);
    }
    let key = Key::<Aes256Gcm>::generate();
    let bytes: [u8; 32] = key.into();
    std::fs::write(&key_path, &bytes).map_err(|e| {
        AppError::Filesystem("Failed to initialize local credential key".into(), e.to_string())
    })?;
    restrict_file_permissions(&key_path);
    Ok(bytes)
}

#[cfg(target_os = "macos")]
fn load_vault_map(app: &AppHandle) -> Result<HashMap<String, String>, AppError> {
    let dir = sideloading_dir(app)?;
    let vault_path = dir.join("credentials.vault");
    if !vault_path.exists() {
        return Ok(HashMap::new());
    }
    let key_bytes = get_or_create_vault_key(&dir)?;
    let cipher = Aes256Gcm::new(&key_bytes.into());
    let encoded = std::fs::read_to_string(&vault_path).map_err(|e| {
        AppError::Filesystem("Failed to read local credential vault".into(), e.to_string())
    })?;
    let blob = BASE64
        .decode(encoded.trim())
        .map_err(|e| AppError::Misc(format!("Corrupt credential vault encoding: {e}")))?;
    if blob.len() <= 12 {
        return Ok(HashMap::new());
    }
    let nonce_bytes: [u8; 12] = blob[..12]
        .try_into()
        .map_err(|_| AppError::Misc("Invalid credential vault nonce".into()))?;
    let nonce = Nonce::from(nonce_bytes);
    let plaintext = cipher
        .decrypt(&nonce, &blob[12..])
        .map_err(|_| AppError::Misc("Failed to decrypt local credential vault".into()))?;
    serde_json::from_slice::<HashMap<String, String>>(&plaintext)
        .map_err(|e| AppError::Misc(format!("Failed to parse credential vault: {e}")))
}

#[cfg(target_os = "macos")]
fn save_vault_map(app: &AppHandle, map: &HashMap<String, String>) -> Result<(), AppError> {
    let dir = sideloading_dir(app)?;
    let vault_path = dir.join("credentials.vault");
    let key_bytes = get_or_create_vault_key(&dir)?;
    let cipher = Aes256Gcm::new(&key_bytes.into());
    let plaintext = serde_json::to_vec(map)
        .map_err(|e| AppError::Misc(format!("Failed to serialize credential vault: {e}")))?;
    let nonce = Nonce::generate();
    let ciphertext = cipher
        .encrypt(&nonce, plaintext.as_slice())
        .map_err(|_| AppError::Misc("Failed to encrypt local credential vault".into()))?;
    let mut combined = Vec::with_capacity(12 + ciphertext.len());
    combined.extend_from_slice(nonce.as_slice());
    combined.extend_from_slice(&ciphertext);
    std::fs::write(&vault_path, BASE64.encode(combined)).map_err(|e| {
        AppError::Filesystem("Failed to save local credential vault".into(), e.to_string())
    })?;
    restrict_file_permissions(&vault_path);
    Ok(())
}

pub fn save_apple_credential(app: &AppHandle, email: &str, password: &str) -> Result<(), AppError> {
    #[cfg(target_os = "macos")]
    {
        let mut map = load_vault_map(app).unwrap_or_default();
        map.insert(email.to_lowercase(), password.to_string());
        return save_vault_map(app, &map);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        let pass_entry = keyring::Entry::new("gala-ios-installer", email).map_err(|e| {
            AppError::KeyringWithMessage(
                "Failed to create entry for credentials".into(),
                e.to_string(),
            )
        })?;
        if pass_entry.get_password().ok().as_deref() != Some(password) {
            pass_entry.set_password(password).map_err(|e| {
                AppError::KeyringWithMessage("Failed to save credentials".into(), e.to_string())
            })?;
        }
        Ok(())
    }
}

pub fn load_apple_credential(app: &AppHandle, email: &str) -> Result<String, AppError> {
    #[cfg(target_os = "macos")]
    {
        let map = load_vault_map(app)?;
        if let Some(pw) = map.get(&email.to_lowercase()) {
            return Ok(pw.clone());
        }
        return Err(AppError::Misc(
            "Saved password was moved to local storage to avoid macOS Keychain popups. Please sign in once with your Apple ID password.".into(),
        ));
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        let pass_entry = keyring::Entry::new("gala-ios-installer", email).map_err(|e| {
            AppError::KeyringWithMessage(
                "Failed to create keyring entry for credentials".to_string(),
                e.to_string(),
            )
        })?;
        pass_entry.get_password().map_err(|e| {
            AppError::KeyringWithMessage("Failed to get credentials".to_string(), e.to_string())
        })
    }
}

pub fn delete_apple_credential(app: &AppHandle, email: &str) -> Result<(), AppError> {
    #[cfg(target_os = "macos")]
    {
        let mut map = load_vault_map(app).unwrap_or_default();
        map.remove(&email.to_lowercase());
        return save_vault_map(app, &map);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        let pass_entry = keyring::Entry::new("gala-ios-installer", email).map_err(|e| {
            AppError::KeyringWithMessage(
                "Failed to create keyring entry for credentials".into(),
                e.to_string(),
            )
        })?;
        let _ = pass_entry.delete_credential();
        Ok(())
    }
}
