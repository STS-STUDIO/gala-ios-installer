// Modified by STS Studio - 2026
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, State, Window};
use tauri_plugin_store::StoreExt;
use tracing::{info, warn};

use crate::{
    device::{DeviceInfoMutex, get_provider_from_connection, get_usbmuxd},
    error::AppError,
    operation::Operation,
    pairing::{get_gala_helper_info, get_sidestore_info, get_stikdebug_info, place_file},
    sideload::{
        SideloaderMutex, download_cached, http_client, selected_device_snapshot,
        sideload_with_device,
    },
};

pub const GALA_LATEST_IOS_URL: &str = "https://galaclient.com/download/latest-ios.json";
pub const GALA_DEFAULT_IPA_URL: &str = "https://galaclient.com/download/Gala-Client-iOS.ipa";
pub const GALA_HELPER_LATEST_URL: &str =
    "https://galaclient.com/download/latest-gala-helper-ios.json";
pub const GALA_HELPER_DEFAULT_IPA_URL: &str =
    "https://galaclient.com/download/Gala-Helper-iOS.ipa";
pub const SIDESTORE_LATEST_IPA_URL: &str =
    "https://github.com/SideStore/SideStore/releases/latest/download/SideStore.ipa";
pub const STIKDEBUG_RELEASES_API: &str =
    "https://api.github.com/repos/StikDebug/StikDebug/releases/latest";
pub const STIKDEBUG_FALLBACK_IPA_URL: &str =
    "https://github.com/StikDebug/StikDebug/releases/download/3.4.0/StikDebug-3.4.0.ipa";
pub const INSTALLER_UPDATE_URL: &str =
    "https://galaclient.com/download/ios-installer/latest.json";
pub const GALA_TELEMETRY_URL: &str = "https://galaclient.com/api/telemetry/event";
pub const GALA_SUBSCRIBE_URL: &str = "https://galaclient.com/api/ios-installer/subscribe";

const ALLOWED_TELEMETRY_EVENTS: &[&str] = &[
    "startup",
    "device_connected",
    "install_started",
    "install_succeeded",
    "install_failed",
    "pairing_placed",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaReleaseInfo {
    pub version: String,
    pub build_number: Option<String>,
    pub download_url: String,
    pub size_bytes: Option<u64>,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallerUpdateInfo {
    pub version: String,
    pub download_url: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscribeResult {
    pub ok: bool,
    pub message: String,
}

fn cache_dir(handle: &AppHandle) -> Result<PathBuf, AppError> {
    let base = handle
        .path()
        .app_cache_dir()
        .or_else(|_| handle.path().temp_dir())
        .map_err(|e| AppError::Filesystem("Failed to locate cache directory".into(), e.to_string()))?;
    Ok(base.join("ipa-cache"))
}

pub fn parse_release_json_with_default(body: &str, default_url: &str) -> GalaReleaseInfo {
    if let Ok(v) = serde_json::from_str::<Value>(body) {
        let version = v
            .get("version")
            .or_else(|| v.get("versionName"))
            .and_then(Value::as_str)
            .unwrap_or("latest")
            .to_string();
        let build_number = v
            .get("buildNumber")
            .or_else(|| v.get("versionCode"))
            .or_else(|| v.get("build"))
            .and_then(|b| {
                b.as_str()
                    .map(str::to_string)
                    .or_else(|| b.as_u64().map(|n| n.to_string()))
            });
        let download_url = v
            .get("downloadUrl")
            .or_else(|| v.get("url"))
            .and_then(Value::as_str)
            .filter(|s| s.starts_with("https://"))
            .unwrap_or(default_url)
            .to_string();
        let size_bytes = v
            .get("sizeBytes")
            .or_else(|| v.get("size"))
            .and_then(Value::as_u64);
        let sha256 = v.get("sha256").and_then(Value::as_str).map(str::to_string);

        return GalaReleaseInfo {
            version,
            build_number,
            download_url,
            size_bytes,
            sha256,
        };
    }

    GalaReleaseInfo {
        version: "latest".to_string(),
        build_number: None,
        download_url: default_url.to_string(),
        size_bytes: None,
        sha256: None,
    }
}

pub fn parse_gala_release_json(body: &str) -> GalaReleaseInfo {
    parse_release_json_with_default(body, GALA_DEFAULT_IPA_URL)
}

pub fn parse_gala_helper_release_json(body: &str) -> GalaReleaseInfo {
    parse_release_json_with_default(body, GALA_HELPER_DEFAULT_IPA_URL)
}

pub fn parse_stikdebug_ipa_url(body: &str) -> (String, String) {
    if let Ok(v) = serde_json::from_str::<Value>(body) {
        let tag = v
            .get("tag_name")
            .and_then(Value::as_str)
            .unwrap_or("latest");
        if let Some(assets) = v.get("assets").and_then(Value::as_array) {
            for asset in assets {
                let name = asset.get("name").and_then(Value::as_str).unwrap_or("");
                let url = asset
                    .get("browser_download_url")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if name.ends_with(".ipa") && url.starts_with("https://") {
                    let safe_name = format!("StikDebug-{}.ipa", sanitize_filename_token(tag));
                    return (safe_name, url.to_string());
                }
            }
        }
    }
    (
        "StikDebug-3.4.0.ipa".to_string(),
        STIKDEBUG_FALLBACK_IPA_URL.to_string(),
    )
}

fn sanitize_filename_token(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        "latest".to_string()
    } else {
        cleaned
    }
}

pub fn is_valid_email(raw: &str) -> bool {
    let email = raw.trim();
    if email.len() < 5 || email.len() > 254 {
        return false;
    }
    if email
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || matches!(c, '<' | '>' | '"' | ',' | ';'))
    {
        return false;
    }
    let mut parts = email.split('@');
    let Some(local) = parts.next() else {
        return false;
    };
    let Some(domain) = parts.next() else {
        return false;
    };
    if parts.next().is_some() || local.is_empty() || domain.len() < 3 {
        return false;
    }
    if !domain.contains('.') || domain.starts_with('.') || domain.ends_with('.') {
        return false;
    }
    domain
        .rsplit('.')
        .next()
        .is_some_and(|tld| tld.len() >= 2 && tld.chars().all(|c| c.is_ascii_alphabetic()))
}

pub fn is_newer_semver(candidate: &str, current: &str) -> bool {
    let parse = |s: &str| -> (u32, u32, u32) {
        let trimmed = s.trim().trim_start_matches('v');
        let mut parts = trimmed.split('.');
        let next_num = |p: Option<&str>| -> u32 {
            p.and_then(|seg| {
                let digits: String = seg.chars().take_while(|c| c.is_ascii_digit()).collect();
                digits.parse().ok()
            })
            .unwrap_or(0)
        };
        (
            next_num(parts.next()),
            next_num(parts.next()),
            next_num(parts.next()),
        )
    };
    parse(candidate) > parse(current)
}

pub fn sanitize_telemetry_event(event: &str) -> Option<&'static str> {
    ALLOWED_TELEMETRY_EVENTS
        .iter()
        .copied()
        .find(|allowed| *allowed == event)
}

fn current_os_name() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        "linux"
    }
}

async fn resolve_gala_release() -> GalaReleaseInfo {
    let Ok(client) = http_client() else {
        return parse_gala_release_json("");
    };
    match client.get(GALA_LATEST_IOS_URL).send().await {
        Ok(resp) if resp.status().is_success() => match resp.text().await {
            Ok(body) => parse_gala_release_json(&body),
            Err(_) => parse_gala_release_json(""),
        },
        _ => parse_gala_release_json(""),
    }
}

async fn resolve_stikdebug_ipa() -> (String, String) {
    let Ok(client) = http_client() else {
        return (
            "StikDebug-3.4.0.ipa".to_string(),
            STIKDEBUG_FALLBACK_IPA_URL.to_string(),
        );
    };
    match client.get(STIKDEBUG_RELEASES_API).send().await {
        Ok(resp) if resp.status().is_success() => match resp.text().await {
            Ok(body) => parse_stikdebug_ipa_url(&body),
            Err(_) => (
                "StikDebug-3.4.0.ipa".to_string(),
                STIKDEBUG_FALLBACK_IPA_URL.to_string(),
            ),
        },
        _ => (
            "StikDebug-3.4.0.ipa".to_string(),
            STIKDEBUG_FALLBACK_IPA_URL.to_string(),
        ),
    }
}

pub fn resolve_local_ipa_or_app(raw_path: &str, label: &str) -> Result<PathBuf, AppError> {
    let p = PathBuf::from(raw_path.trim());
    if p.is_file() {
        return Ok(p);
    }
    if p.is_dir() {
        if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("app")) {
            return Ok(p);
        }
        // Handle macOS Safari auto-unzipped Payload / Payload-2 folders containing *.app
        let candidate_dirs = [p.join("Payload"), p.clone()];
        for dir in candidate_dirs {
            if let Ok(entries) = std::fs::read_dir(&dir) {
                let apps: Vec<PathBuf> = entries
                    .flatten()
                    .map(|e| e.path())
                    .filter(|ep| ep.is_dir() && ep.extension().is_some_and(|e| e.eq_ignore_ascii_case("app")))
                    .collect();
                if apps.len() == 1 {
                    return Ok(apps[0].clone());
                }
            }
        }
    }
    Err(AppError::Filesystem(
        format!("Selected local {label} not found or is not a valid .ipa/.app"),
        p.to_string_lossy().to_string(),
    ))
}

async fn prepare_gala_ipa(
    handle: &AppHandle,
    local_gala_ipa: Option<String>,
) -> Result<PathBuf, AppError> {
    if let Some(local_path) = local_gala_ipa.filter(|s| !s.trim().is_empty()) {
        return resolve_local_ipa_or_app(&local_path, "Gala Client IPA");
    }

    let release = resolve_gala_release().await;
    let ver_token = sanitize_filename_token(&release.version);
    let build_token = release
        .build_number
        .as_deref()
        .map(sanitize_filename_token)
        .unwrap_or_else(|| "main".to_string());
    let dest = cache_dir(handle)?.join(format!("Gala-Client-iOS-{ver_token}-{build_token}.ipa"));
    let use_cache = release.version != "latest";
    download_cached(&release.download_url, &dest, use_cache).await?;
    Ok(dest)
}

async fn prepare_stikdebug_ipa(handle: &AppHandle) -> Result<PathBuf, AppError> {
    let (filename, url) = resolve_stikdebug_ipa().await;
    let dest = cache_dir(handle)?.join(filename);
    download_cached(&url, &dest, true).await?;
    Ok(dest)
}

async fn prepare_sidestore_ipa(handle: &AppHandle) -> Result<PathBuf, AppError> {
    let dest = cache_dir(handle)?.join("SideStore-latest.ipa");
    download_cached(SIDESTORE_LATEST_IPA_URL, &dest, false).await?;
    Ok(dest)
}

async fn resolve_gala_helper_release() -> GalaReleaseInfo {
    let Ok(client) = http_client() else {
        return parse_gala_helper_release_json("");
    };
    match client.get(GALA_HELPER_LATEST_URL).send().await {
        Ok(resp) if resp.status().is_success() => match resp.text().await {
            Ok(body) => parse_gala_helper_release_json(&body),
            Err(_) => parse_gala_helper_release_json(""),
        },
        _ => parse_gala_helper_release_json(""),
    }
}

async fn prepare_gala_helper_ipa(
    handle: &AppHandle,
    local_helper_ipa: Option<String>,
) -> Result<PathBuf, AppError> {
    if let Some(local_path) = local_helper_ipa.filter(|s| !s.trim().is_empty()) {
        return resolve_local_ipa_or_app(&local_path, "Gala Helper IPA");
    }

    let release = resolve_gala_helper_release().await;
    let ver_token = sanitize_filename_token(&release.version);
    let build_token = release
        .build_number
        .as_deref()
        .map(sanitize_filename_token)
        .unwrap_or_else(|| "main".to_string());
    let dest = cache_dir(handle)?.join(format!("Gala-Helper-iOS-{ver_token}-{build_token}.ipa"));
    let use_cache = release.version != "latest";
    download_cached(&release.download_url, &dest, use_cache).await?;
    Ok(dest)
}

#[tauri::command]
pub async fn fetch_gala_release_info() -> Result<GalaReleaseInfo, AppError> {
    Ok(resolve_gala_release().await)
}

#[tauri::command]
pub async fn fetch_gala_helper_release_info() -> Result<GalaReleaseInfo, AppError> {
    Ok(resolve_gala_helper_release().await)
}

/// Default 1-Click Setup (v2.0): Gala Helper + Auto-Inject Pairing File + Gala Client.
/// Uses only 2 signed apps (leaving 1 free Apple ID slot spare) with zero third-party sideloaders.
#[tauri::command]
pub async fn install_gala_helper_bundle_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    local_helper_ipa: Option<String>,
    local_gala_ipa: Option<String>,
) -> Result<(), AppError> {
    let op = Operation::new("install_gala_helper_bundle".to_string(), &window);
    op.start("download_bundle")?;

    let device = op.fail_if_err("download_bundle", selected_device_snapshot(&device_state))?;
    let helper_path = op.fail_if_err(
        "download_bundle",
        prepare_gala_helper_ipa(&handle, local_helper_ipa).await,
    )?;
    let gala_path = op.fail_if_err(
        "download_bundle",
        prepare_gala_ipa(&handle, local_gala_ipa).await,
    )?;

    op.move_on("download_bundle", "install_gala_helper")?;
    op.fail_if_err(
        "install_gala_helper",
        sideload_with_device(
            &device,
            &sideloader_state,
            helper_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.move_on("install_gala_helper", "pair_gala_helper")?;
    let helper_info = op.fail_if_err("pair_gala_helper", get_gala_helper_info(&device.info).await)?;
    if let Some(info) = helper_info {
        let mut usbmuxd = op.fail_if_err("pair_gala_helper", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pair_gala_helper",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pair_gala_helper",
            place_file(device.pairing.clone(), &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pair_gala_helper",
            AppError::HouseArrest(
                "Gala Helper not detected after install".into(),
                "Unlock your iPhone and open Manage Pairing File to place pairingFile.plist into Gala Helper."
                    .into(),
            ),
        );
    }

    op.move_on("pair_gala_helper", "install_gala")?;
    op.fail_if_err(
        "install_gala",
        sideload_with_device(
            &device,
            &sideloader_state,
            gala_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.complete("install_gala")?;
    Ok(())
}

/// 1-Click Install/Update Gala Helper + Auto-Inject Pairing File.
#[tauri::command]
pub async fn install_gala_helper_only_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    local_helper_ipa: Option<String>,
) -> Result<(), AppError> {
    let op = Operation::new("install_gala_helper_only".to_string(), &window);
    op.start("download_gala_helper")?;

    let device = op.fail_if_err("download_gala_helper", selected_device_snapshot(&device_state))?;
    let helper_path = op.fail_if_err(
        "download_gala_helper",
        prepare_gala_helper_ipa(&handle, local_helper_ipa).await,
    )?;

    op.move_on("download_gala_helper", "install_gala_helper")?;
    op.fail_if_err(
        "install_gala_helper",
        sideload_with_device(
            &device,
            &sideloader_state,
            helper_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.move_on("install_gala_helper", "pair_gala_helper")?;
    let helper_info = op.fail_if_err("pair_gala_helper", get_gala_helper_info(&device.info).await)?;
    if let Some(info) = helper_info {
        let mut usbmuxd = op.fail_if_err("pair_gala_helper", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pair_gala_helper",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pair_gala_helper",
            place_file(device.pairing.clone(), &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pair_gala_helper",
            AppError::HouseArrest(
                "Gala Helper not detected after install".into(),
                "Unlock your iPhone and open Manage Pairing File to place pairingFile.plist into Gala Helper."
                    .into(),
            ),
        );
    }

    op.complete("pair_gala_helper")?;
    Ok(())
}

/// 1-Click Full Setup: SideStore + StikDebug + Gala Client + auto-placed pairing files.
#[tauri::command]
pub async fn install_gala_full_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    local_gala_ipa: Option<String>,
) -> Result<(), AppError> {
    let op = Operation::new("install_gala_full".to_string(), &window);
    op.start("download_bundle")?;

    let device = op.fail_if_err("download_bundle", selected_device_snapshot(&device_state))?;
    let sidestore_path = op.fail_if_err("download_bundle", prepare_sidestore_ipa(&handle).await)?;
    let stikdebug_path = op.fail_if_err("download_bundle", prepare_stikdebug_ipa(&handle).await)?;
    let gala_path = op.fail_if_err(
        "download_bundle",
        prepare_gala_ipa(&handle, local_gala_ipa).await,
    )?;

    op.move_on("download_bundle", "install_sidestore")?;
    op.fail_if_err(
        "install_sidestore",
        sideload_with_device(
            &device,
            &sideloader_state,
            sidestore_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.move_on("install_sidestore", "pair_sidestore")?;
    let sidestore_info = op.fail_if_err(
        "pair_sidestore",
        get_sidestore_info(&device.info, false).await,
    )?;
    if let Some(info) = sidestore_info {
        let mut usbmuxd = op.fail_if_err("pair_sidestore", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pair_sidestore",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pair_sidestore",
            place_file(device.pairing.clone(), &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pair_sidestore",
            AppError::HouseArrest(
                "SideStore not detected after install".into(),
                "Open Manage Pairing File after unlocking your iPhone to place the pairing file."
                    .into(),
            ),
        );
    }

    op.move_on("pair_sidestore", "install_stikdebug")?;
    op.fail_if_err(
        "install_stikdebug",
        sideload_with_device(
            &device,
            &sideloader_state,
            stikdebug_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.move_on("install_stikdebug", "pair_stikdebug")?;
    let stikdebug_info = op.fail_if_err("pair_stikdebug", get_stikdebug_info(&device.info).await)?;
    if let Some(info) = stikdebug_info {
        let mut usbmuxd = op.fail_if_err("pair_stikdebug", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pair_stikdebug",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pair_stikdebug",
            place_file(device.pairing.clone(), &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pair_stikdebug",
            AppError::HouseArrest(
                "StikDebug not detected after install".into(),
                "Open Manage Pairing File to place pairingFile.plist into StikDebug.".into(),
            ),
        );
    }

    op.move_on("pair_stikdebug", "install_gala")?;
    op.fail_if_err(
        "install_gala",
        sideload_with_device(
            &device,
            &sideloader_state,
            gala_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.complete("install_gala")?;
    Ok(())
}

/// 2-App Setup: StikDebug + Pairing + Gala Client (keeps 1 free sideload slot open).
#[tauri::command]
pub async fn install_gala_quick_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    local_gala_ipa: Option<String>,
) -> Result<(), AppError> {
    let op = Operation::new("install_gala_quick".to_string(), &window);
    op.start("download_bundle")?;

    let device = op.fail_if_err("download_bundle", selected_device_snapshot(&device_state))?;
    let stikdebug_path = op.fail_if_err("download_bundle", prepare_stikdebug_ipa(&handle).await)?;
    let gala_path = op.fail_if_err(
        "download_bundle",
        prepare_gala_ipa(&handle, local_gala_ipa).await,
    )?;

    op.move_on("download_bundle", "install_stikdebug")?;
    op.fail_if_err(
        "install_stikdebug",
        sideload_with_device(
            &device,
            &sideloader_state,
            stikdebug_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.move_on("install_stikdebug", "pair_stikdebug")?;
    let stikdebug_info = op.fail_if_err("pair_stikdebug", get_stikdebug_info(&device.info).await)?;
    if let Some(info) = stikdebug_info {
        let mut usbmuxd = op.fail_if_err("pair_stikdebug", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pair_stikdebug",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pair_stikdebug",
            place_file(device.pairing.clone(), &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pair_stikdebug",
            AppError::HouseArrest(
                "StikDebug not detected after install".into(),
                "Open Manage Pairing File to place pairingFile.plist into StikDebug.".into(),
            ),
        );
    }

    op.move_on("pair_stikdebug", "install_gala")?;
    op.fail_if_err(
        "install_gala",
        sideload_with_device(
            &device,
            &sideloader_state,
            gala_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.complete("install_gala")?;
    Ok(())
}

/// 1-Click Install or Update Gala Client Only.
#[tauri::command]
pub async fn install_gala_only_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    local_gala_ipa: Option<String>,
) -> Result<(), AppError> {
    let op = Operation::new("install_gala_only".to_string(), &window);
    op.start("download_gala")?;

    let device = op.fail_if_err("download_gala", selected_device_snapshot(&device_state))?;
    let gala_path = op.fail_if_err(
        "download_gala",
        prepare_gala_ipa(&handle, local_gala_ipa).await,
    )?;

    op.move_on("download_gala", "install_gala")?;
    op.fail_if_err(
        "install_gala",
        sideload_with_device(
            &device,
            &sideloader_state,
            gala_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.complete("install_gala")?;
    Ok(())
}

/// 1-Click Install StikDebug + Auto-Place Pairing File.
#[tauri::command]
pub async fn install_stikdebug_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
) -> Result<(), AppError> {
    let op = Operation::new("install_stikdebug".to_string(), &window);
    op.start("download_stikdebug")?;

    let device = op.fail_if_err("download_stikdebug", selected_device_snapshot(&device_state))?;
    let stikdebug_path =
        op.fail_if_err("download_stikdebug", prepare_stikdebug_ipa(&handle).await)?;

    op.move_on("download_stikdebug", "install_stikdebug")?;
    op.fail_if_err(
        "install_stikdebug",
        sideload_with_device(
            &device,
            &sideloader_state,
            stikdebug_path.to_string_lossy().to_string(),
        )
        .await,
    )?;

    op.move_on("install_stikdebug", "pair_stikdebug")?;
    let stikdebug_info = op.fail_if_err("pair_stikdebug", get_stikdebug_info(&device.info).await)?;
    if let Some(info) = stikdebug_info {
        let mut usbmuxd = op.fail_if_err("pair_stikdebug", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pair_stikdebug",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pair_stikdebug",
            place_file(device.pairing.clone(), &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pair_stikdebug",
            AppError::HouseArrest(
                "StikDebug not detected after install".into(),
                "Open Manage Pairing File to place pairingFile.plist into StikDebug.".into(),
            ),
        );
    }

    op.complete("pair_stikdebug")?;
    Ok(())
}

/// Sends strictly anonymous install funnel events (zero Apple ID, zero email, zero device UDID).
#[tauri::command]
pub async fn send_gala_telemetry(
    app: AppHandle,
    event: String,
    detail: Option<String>,
) -> Result<(), AppError> {
    let Some(safe_event) = sanitize_telemetry_event(&event) else {
        return Ok(());
    };

    let store = app
        .store("data.json")
        .map_err(|e| AppError::Misc(format!("Failed to access store: {e:?}")))?;

    let enabled = store
        .get("telemetryEnabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    if !enabled {
        return Ok(());
    }

    let client_id = match store.get("telemetryClientId").and_then(|v| v.as_str().map(str::to_string)) {
        Some(existing) if existing.starts_with("iosinst_") => existing,
        _ => {
            let fresh = format!("iosinst_{}", uuid::Uuid::new_v4().simple());
            store.set("telemetryClientId", Value::String(fresh.clone()));
            fresh
        }
    };

    let version = app.package_info().version.to_string();
    let payload = json!({
        "clientId": client_id,
        "event": safe_event,
        "os": current_os_name(),
        "edition": "ios_installer",
        "version": version,
        "detail": detail.unwrap_or_default(),
    });

    if let Ok(client) = http_client() {
        let body = serde_json::to_vec(&payload).unwrap_or_default();
        let _ = client
            .post(GALA_TELEMETRY_URL)
            .header("Content-Type", "application/json")
            .body(body)
            .send()
            .await;
    }

    Ok(())
}

/// Explicit, separate opt-in email subscription for Gala Client iOS update alerts.
/// Completely isolated from Apple ID authentication.
#[tauri::command]
pub async fn subscribe_gala_updates(
    app: AppHandle,
    email: String,
    consent: bool,
) -> Result<SubscribeResult, AppError> {
    if !consent {
        return Err(AppError::Misc(
            "Please check the consent box before subscribing to email updates.".into(),
        ));
    }

    let trimmed = email.trim().to_lowercase();
    if !is_valid_email(&trimmed) {
        return Err(AppError::Misc(
            "Please enter a valid email address.".into(),
        ));
    }

    let client = http_client()?;
    let version = app.package_info().version.to_string();
    let payload = json!({
        "email": trimmed,
        "consent": true,
        "source": "gala-ios-installer",
        "platform": current_os_name(),
        "installerVersion": version,
    });

    let body = serde_json::to_vec(&payload)
        .map_err(|e| AppError::Misc(format!("Failed to serialize request: {e}")))?;

    let resp = client
        .post(GALA_SUBSCRIBE_URL)
        .header("Content-Type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| AppError::Download(format!("Could not reach galaclient.com: {e}")))?;

    if resp.status().is_success() {
        if let Ok(store) = app.store("data.json") {
            store.set("newsletterSubscribed", Value::Bool(true));
        }
        info!("Opt-in Gala iOS update subscription succeeded");
        return Ok(SubscribeResult {
            ok: true,
            message: "You're subscribed to Gala Client iOS updates and BreezeMC alerts!".into(),
        });
    }

    let status = resp.status();
    warn!("Gala subscribe endpoint returned HTTP {}", status);
    if status.as_u16() == 404 {
        return Ok(SubscribeResult {
            ok: false,
            message: "Update alerts signup is coming online shortly on galaclient.com.".into(),
        });
    }

    Err(AppError::Download(format!(
        "Subscription request returned HTTP {status}"
    )))
}

#[tauri::command]
pub async fn check_installer_update(
    app: AppHandle,
) -> Result<Option<InstallerUpdateInfo>, AppError> {
    let Ok(client) = http_client() else {
        return Ok(None);
    };
    let Ok(resp) = client.get(INSTALLER_UPDATE_URL).send().await else {
        return Ok(None);
    };
    if !resp.status().is_success() {
        return Ok(None);
    }
    let Ok(body) = resp.text().await else {
        return Ok(None);
    };
    let Ok(v) = serde_json::from_str::<Value>(&body) else {
        return Ok(None);
    };
    let Some(remote_ver) = v.get("version").and_then(Value::as_str) else {
        return Ok(None);
    };
    let current_ver = app.package_info().version.to_string();
    if !is_newer_semver(remote_ver, &current_ver) {
        return Ok(None);
    }

    let download_url = match current_os_name() {
        "macos" => v.get("downloadUrlMac"),
        "windows" => v.get("downloadUrlWin"),
        _ => v.get("downloadUrlLinux"),
    }
    .or_else(|| v.get("downloadUrl"))
    .and_then(Value::as_str)
    .filter(|u| u.starts_with("https://"))
    .unwrap_or("https://galaclient.com/ios")
    .to_string();

    let notes = v.get("notes").and_then(Value::as_str).map(str::to_string);
    Ok(Some(InstallerUpdateInfo {
        version: remote_ver.to_string(),
        download_url,
        notes,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_emails_strictly() {
        assert!(is_valid_email("player@example.com"));
        assert!(is_valid_email("gala.fan+ios@sub.domain.org"));
        assert!(!is_valid_email(""));
        assert!(!is_valid_email("not-an-email"));
        assert!(!is_valid_email("a@b"));
        assert!(!is_valid_email("a@.com"));
        assert!(!is_valid_email("a@b.c"));
        assert!(!is_valid_email("bad email@example.com"));
        assert!(!is_valid_email("a@b@c.com"));
    }

    #[test]
    fn compares_semver_versions() {
        assert!(is_newer_semver("1.0.1", "1.0.0"));
        assert!(is_newer_semver("v1.2.0", "1.1.9"));
        assert!(is_newer_semver("2.0.0", "1.99.99"));
        assert!(!is_newer_semver("1.0.0", "1.0.0"));
        assert!(!is_newer_semver("0.9.9", "1.0.0"));
    }

    #[test]
    fn parses_stikdebug_github_release_assets() {
        let sample = r#"{
            "tag_name": "3.4.0",
            "assets": [
                {"name": "checksums.txt", "browser_download_url": "https://example.com/checksums.txt"},
                {"name": "StikDebug-3.4.0.ipa", "browser_download_url": "https://github.com/StikDebug/StikDebug/releases/download/3.4.0/StikDebug-3.4.0.ipa"}
            ]
        }"#;
        let (name, url) = parse_stikdebug_ipa_url(sample);
        assert_eq!(name, "StikDebug-3.4.0.ipa");
        assert!(url.ends_with("StikDebug-3.4.0.ipa"));

        let (fb_name, fb_url) = parse_stikdebug_ipa_url("not json");
        assert_eq!(fb_name, "StikDebug-3.4.0.ipa");
        assert_eq!(fb_url, STIKDEBUG_FALLBACK_IPA_URL);
    }

    #[test]
    fn parses_gala_latest_ios_json_with_fallback() {
        let sample = r#"{
            "version": "0.70.96",
            "buildNumber": "37",
            "downloadUrl": "https://galaclient.com/download/Gala-Client-iOS.ipa",
            "sizeBytes": 161867939,
            "sha256": "aebd9e37"
        }"#;
        let info = parse_gala_release_json(sample);
        assert_eq!(info.version, "0.70.96");
        assert_eq!(info.build_number.as_deref(), Some("37"));
        assert_eq!(info.download_url, GALA_DEFAULT_IPA_URL);
        assert_eq!(info.size_bytes, Some(161867939));

        let fallback = parse_gala_release_json("{}");
        assert_eq!(fallback.version, "latest");
        assert_eq!(fallback.download_url, GALA_DEFAULT_IPA_URL);
    }

    #[test]
    fn parses_gala_helper_latest_ios_json_with_fallback() {
        let sample = r#"{
            "version": "1.0.0",
            "versionCode": 1,
            "url": "https://galaclient.com/download/Gala-Helper-iOS.ipa",
            "size": 7946490,
            "sha256": "92840791"
        }"#;
        let info = parse_gala_helper_release_json(sample);
        assert_eq!(info.version, "1.0.0");
        assert_eq!(info.build_number.as_deref(), Some("1"));
        assert_eq!(info.download_url, GALA_HELPER_DEFAULT_IPA_URL);
        assert_eq!(info.size_bytes, Some(7946490));

        let fallback = parse_gala_helper_release_json("{}");
        assert_eq!(fallback.version, "latest");
        assert_eq!(fallback.download_url, GALA_HELPER_DEFAULT_IPA_URL);
    }

    #[test]
    fn whitelists_anonymous_telemetry_events() {
        assert_eq!(sanitize_telemetry_event("startup"), Some("startup"));
        assert_eq!(
            sanitize_telemetry_event("install_succeeded"),
            Some("install_succeeded")
        );
        assert_eq!(sanitize_telemetry_event("apple_login"), None);
        assert_eq!(sanitize_telemetry_event("anything_else"), None);
    }
}
