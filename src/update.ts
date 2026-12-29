// Modified by STS Studio - 2026
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import i18n from "./i18next";

export type InstallerUpdateInfo = {
  version: string;
  downloadUrl: string;
  notes?: string | null;
};

export async function checkForUpdates() {
  try {
    const update = await invoke<InstallerUpdateInfo | null>(
      "check_installer_update",
    );
    if (!update) return;

    const message = update.notes
      ? `${i18n.t("update.new_version_available", { version: update.version })}\n\n${update.notes}`
      : i18n.t("update.new_version_available", { version: update.version });

    const confirmed = await ask(message, {
      title: "Gala iOS Installer Update",
      kind: "info",
    });

    if (confirmed) {
      await openUrl(update.downloadUrl);
    }
  } catch (e) {
    console.debug("Update check skipped:", e);
  }
}
