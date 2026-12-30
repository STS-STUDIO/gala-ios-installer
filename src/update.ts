// Modified by STS Studio - 2026
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, Update } from "@tauri-apps/plugin-updater";

export type InstallerUpdateInfo = {
  version: string;
  downloadUrl: string;
  notes?: string | null;
};

export type AvailableUpdate = {
  version: string;
  notes?: string | null;
  nativeUpdate: Update | null;
  fallbackUrl: string;
};

/**
 * Checks for a signed Tauri in-app update first (auto-download + restart),
 * falling back to latest.json direct download URL if this platform has no signed updater archive yet.
 */
export async function checkForInstallerUpdate(): Promise<AvailableUpdate | null> {
  if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) {
    return null;
  }

  try {
    const native = await check();
    if (native) {
      return {
        version: native.version,
        notes: native.body ?? null,
        nativeUpdate: native,
        fallbackUrl: "https://galaclient.com/ios",
      };
    }
  } catch (e) {
    console.debug("Native updater check fell back to manifest:", e);
  }

  try {
    const fallback = await invoke<InstallerUpdateInfo | null>(
      "check_installer_update",
    );
    if (fallback) {
      return {
        version: fallback.version,
        notes: fallback.notes ?? null,
        nativeUpdate: null,
        fallbackUrl: fallback.downloadUrl,
      };
    }
  } catch (e) {
    console.debug("Manifest update check skipped:", e);
  }

  return null;
}

export async function applyInstallerUpdate(
  available: AvailableUpdate,
  onProgress?: (percent: number | null) => void,
): Promise<"restarted" | "opened_url"> {
  if (!available.nativeUpdate) {
    await openUrl(available.fallbackUrl);
    return "opened_url";
  }

  let totalBytes = 0;
  let downloadedBytes = 0;

  await available.nativeUpdate.downloadAndInstall((event) => {
    if (event.event === "Started") {
      totalBytes = event.data.contentLength ?? 0;
      downloadedBytes = 0;
      onProgress?.(0);
    } else if (event.event === "Progress") {
      downloadedBytes += event.data.chunkLength;
      if (totalBytes > 0) {
        onProgress?.(Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)));
      } else {
        onProgress?.(null);
      }
    } else if (event.event === "Finished") {
      onProgress?.(100);
    }
  });

  await relaunch();
  return "restarted";
}
