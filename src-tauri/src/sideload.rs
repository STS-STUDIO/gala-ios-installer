// Modified by STS Studio - 2026
use std::{path::PathBuf, sync::Mutex};

use crate::{
    device::{
        DeviceInfoMutex, DeviceInfoWithPairing, get_provider, get_provider_from_connection,
        get_usbmuxd,
    },
    error::AppError,
    operation::Operation,
    pairing::{get_sidestore_info, place_file},
};
use isideload::{
    sideload::{application::SpecialApp, sideloader::Sideloader},
    util::callbacks::{ExtensionsBehaviorCallbackBox, MaxCertsCallbackBox},
};
use tauri::{AppHandle, Manager, State, Window};

pub type SideloaderMutex =
    Mutex<Option<Sideloader<MaxCertsCallbackBox, ExtensionsBehaviorCallbackBox>>>;

pub struct SideloaderGuard<'a> {
    state: &'a SideloaderMutex,
    sideloader: Option<Sideloader<MaxCertsCallbackBox, ExtensionsBehaviorCallbackBox>>,
}

impl<'a> SideloaderGuard<'a> {
    pub fn take(state: &'a SideloaderMutex) -> Result<Self, AppError> {
        let mut guard = state.lock().unwrap();
        let sideloader = guard.take().ok_or(AppError::NotLoggedIn)?;
        Ok(Self {
            state,
            sideloader: Some(sideloader),
        })
    }

    pub fn get_mut(
        &mut self,
    ) -> &mut Sideloader<MaxCertsCallbackBox, ExtensionsBehaviorCallbackBox> {
        self.sideloader
            .as_mut()
            .expect("Sideloader should be present")
    }
}

impl Drop for SideloaderGuard<'_> {
    fn drop(&mut self) {
        let mut guard = self.state.lock().unwrap();
        *guard = self.sideloader.take();
    }
}

pub fn selected_device_snapshot(
    device_state: &State<'_, DeviceInfoMutex>,
) -> Result<DeviceInfoWithPairing, AppError> {
    let device_lock = device_state.lock().unwrap();
    match &*device_lock {
        Some(d) => Ok(d.clone()),
        None => Err(AppError::NoDeviceSelected),
    }
}

pub async fn sideload_with_device(
    device: &DeviceInfoWithPairing,
    sideloader_state: &State<'_, SideloaderMutex>,
    app_path: String,
) -> Result<Option<SpecialApp>, AppError> {
    let provider = get_provider(&device.info).await?;
    let mut sideloader = SideloaderGuard::take(sideloader_state)?;

    let special = sideloader
        .get_mut()
        .install_app(
            &provider,
            app_path.into(),
            None::<fn(f32) -> std::future::Ready<()>>,
            Some(&device.pairing),
        )
        .await?;

    Ok(special)
}

pub async fn sideload(
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    app_path: String,
) -> Result<Option<SpecialApp>, AppError> {
    let device = selected_device_snapshot(&device_state)?;
    sideload_with_device(&device, &sideloader_state, app_path).await
}

#[tauri::command]
pub async fn sideload_operation(
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    app_path: String,
) -> Result<(), AppError> {
    let op = Operation::new("sideload".to_string(), &window);
    op.start("install")?;
    let resolved = op.fail_if_err(
        "install",
        crate::gala::resolve_local_ipa_or_app(&app_path, "IPA"),
    )?;
    op.fail_if_err(
        "install",
        sideload(
            device_state,
            sideloader_state,
            resolved.to_string_lossy().to_string(),
        )
        .await,
    )?;
    op.complete("install")?;
    Ok(())
}

#[tauri::command]
pub async fn install_sidestore_operation(
    handle: AppHandle,
    window: Window,
    device_state: State<'_, DeviceInfoMutex>,
    sideloader_state: State<'_, SideloaderMutex>,
    nightly: bool,
    live_container: bool,
) -> Result<(), AppError> {
    let op = Operation::new("install_sidestore".to_string(), &window);
    op.start("download")?;
    let (filename, url) = if live_container {
        if nightly {
            (
                "LiveContainerSideStore-Nightly.ipa",
                "https://github.com/LiveContainer/LiveContainer/releases/download/nightly/LiveContainer+SideStore.ipa",
            )
        } else {
            (
                "LiveContainerSideStore.ipa",
                "https://github.com/LiveContainer/LiveContainer/releases/latest/download/LiveContainer+SideStore.ipa",
            )
        }
    } else if nightly {
        (
            "SideStore-Nightly.ipa",
            "https://github.com/SideStore/SideStore/releases/download/nightly/SideStore.ipa",
        )
    } else {
        (
            "SideStore.ipa",
            "https://github.com/SideStore/SideStore/releases/latest/download/SideStore.ipa",
        )
    };

    let dest = handle
        .path()
        .temp_dir()
        .map_err(|e| AppError::Filesystem("Failed to get temp dir".into(), e.to_string()))?
        .join(filename);
    op.fail_if_err("download", download(url, &dest).await)?;
    op.move_on("download", "install")?;
    let device = op.fail_if_err("install", selected_device_snapshot(&device_state))?;
    op.fail_if_err(
        "install",
        sideload_with_device(
            &device,
            &sideloader_state,
            dest.to_string_lossy().to_string(),
        )
        .await,
    )?;
    op.move_on("install", "pairing")?;
    let sidestore_info = op.fail_if_err(
        "pairing",
        get_sidestore_info(&device.info, live_container).await,
    )?;
    if let Some(info) = sidestore_info {
        let mut usbmuxd = op.fail_if_err("pairing", get_usbmuxd().await)?;
        let provider = op.fail_if_err(
            "pairing",
            get_provider_from_connection(&device.info, &mut usbmuxd).await,
        )?;
        op.fail_if_err(
            "pairing",
            place_file(device.pairing, &provider, info.bundle_id, info.path).await,
        )?;
    } else {
        return op.fail(
            "pairing",
            AppError::HouseArrest(
                "SideStore not found".into(),
                "The device did not report SideStore's bundle ID as installed".into(),
            ),
        );
    }

    op.complete("pairing")?;
    Ok(())
}

pub fn http_client() -> Result<reqwest::Client, AppError> {
    reqwest::Client::builder()
        .user_agent("Gala-iOS-Installer/2.0.2 (+https://galaclient.com)")
        .build()
        .map_err(|e| AppError::Download(format!("Failed to build HTTP client: {e}")))
}

async fn is_valid_zip_file(path: &PathBuf) -> bool {
    let Ok(meta) = tokio::fs::metadata(path).await else {
        return false;
    };
    if meta.len() < 100_000 {
        return false;
    }
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return false;
    };
    let mut header = [0u8; 4];
    use tokio::io::AsyncReadExt;
    file.read_exact(&mut header).await.is_ok() && header == [0x50, 0x4B, 0x03, 0x04]
}

pub async fn download(url: impl AsRef<str>, dest: &PathBuf) -> Result<(), AppError> {
    download_cached(url, dest, false).await
}

pub async fn download_cached(
    url: impl AsRef<str>,
    dest: &PathBuf,
    use_cache: bool,
) -> Result<(), AppError> {
    if use_cache && is_valid_zip_file(dest).await {
        return Ok(());
    }

    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await.map_err(|e| {
            AppError::Filesystem("Failed to create download directory".into(), e.to_string())
        })?;
    }

    let client = http_client()?;
    let response = client
        .get(url.as_ref())
        .send()
        .await
        .map_err(|e| AppError::Download(e.to_string()))?;

    if !response.status().is_success() {
        return Err(AppError::Download(format!(
            "Failed to download {} (HTTP {})",
            url.as_ref(),
            response.status()
        )));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| AppError::Download(e.to_string()))?;

    if bytes.len() < 10_000 || &bytes[..4] != b"PK\x03\x04" {
        return Err(AppError::Download(format!(
            "Downloaded file from {} was not a valid IPA archive ({} bytes)",
            url.as_ref(),
            bytes.len()
        )));
    }

    let tmp_path = dest.with_extension("ipa.part");
    tokio::fs::write(&tmp_path, &bytes).await.map_err(|e| {
        AppError::Filesystem("Failed to write downloaded file".into(), e.to_string())
    })?;
    tokio::fs::rename(&tmp_path, dest).await.map_err(|e| {
        AppError::Filesystem("Failed to finalize downloaded file".into(), e.to_string())
    })?;

    Ok(())
}
