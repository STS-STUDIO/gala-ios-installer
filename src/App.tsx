// Modified by STS Studio - 2026
import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import { AppleID } from "./AppleID";
import { Device, DeviceInfo } from "./Device";
import { invoke } from "@tauri-apps/api/core";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  installGalaHelperBundleOperation,
  installGalaHelperOnlyOperation,
  installGalaFullOperation,
  installGalaQuickOperation,
  installGalaOnlyOperation,
  installStikDebugOperation,
  sideloadOperation,
  installSideStoreOperation,
  installLiveContainerOperation,
  Operation,
  OperationState,
  OperationUpdate,
} from "./components/operations";
import { listen } from "@tauri-apps/api/event";
import OperationView from "./components/OperationView";
import { toast } from "sonner";
import { Modal } from "./components/Modal";
import { Certificates } from "./pages/Certificates";
import { AppIds } from "./pages/AppIds";
import { Settings } from "./pages/Settings";
import { Pairing } from "./pages/Pairing";
import { getVersion } from "@tauri-apps/api/app";
import {
  AvailableUpdate,
  applyInstallerUpdate,
  checkForInstallerUpdate,
} from "./update";
import logo from "./assets/gala-logo.png";
import { UpdateAlertsCard } from "./components/UpdateAlertsCard";
import { PostInstallGuide } from "./components/PostInstallGuide";
import { CreditsModal } from "./components/CreditsModal";
import { useTranslation } from "react-i18next";
import { usePlatform } from "./PlatformContext";
import {
  FiBookOpen,
  FiCheckCircle,
  FiChevronRight,
  FiDownload,
  FiExternalLink,
  FiFolder,
  FiGrid,
  FiInfo,
  FiKey,
  FiRefreshCw,
  FiShield,
  FiSliders,
} from "react-icons/fi";

type GalaReleaseInfo = {
  version: string;
  buildNumber?: string | null;
  downloadUrl: string;
  sizeBytes?: number | null;
};

type DeviceSetupStatus = {
  galaHelperInstalled: boolean;
  sidestoreInstalled: boolean;
  stikdebugInstalled: boolean;
  galaInstalled: boolean;
};

function sendTelemetry(event: string, detail?: string) {
  invoke("send_gala_telemetry", { event, detail: detail ?? null }).catch(
    () => {},
  );
}

function App() {
  const { t } = useTranslation();

  const [operationState, setOperationState] = useState<OperationState | null>(
    null,
  );
  const [loggedInAs, setLoggedInAs] = useState<string | null>(null);
  const [selectedDevice, setSelectedDevice] = useState<DeviceInfo | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<DeviceSetupStatus | null>(
    null,
  );
  const [checkingStatus, setCheckingStatus] = useState<boolean>(false);
  const [releaseInfo, setReleaseInfo] = useState<GalaReleaseInfo | null>(null);
  const [helperReleaseInfo, setHelperReleaseInfo] =
    useState<GalaReleaseInfo | null>(null);
  const [localGalaIpa, setLocalGalaIpa] = useState<string | null>(null);
  const [localHelperIpa, setLocalHelperIpa] = useState<string | null>(null);
  const [showLocalPicker, setShowLocalPicker] = useState<boolean>(false);
  const [showLegacy, setShowLegacy] = useState<boolean>(false);
  const [openModal, setOpenModal] = useState<
    | null
    | "certificates"
    | "appids"
    | "pairing"
    | "guide"
    | "credits"
    | "settings"
  >(null);
  const [version, setVersion] = useState<string>("2.0.1");
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableUpdate | null>(null);
  const [updatingProgress, setUpdatingProgress] = useState<number | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState<boolean>(false);

  const refreshDevicesRef = useRef<(() => void) | null>(null);
  const [noKeyringAvailable, setNoKeyringAvailable] = useState<boolean>(false);
  const { platform } = usePlatform();

  const checkKeyring = useCallback(async () => {
    if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) {
      setNoKeyringAvailable(false);
      return;
    }
    try {
      const available = await invoke<boolean>("keyring_available");
      setNoKeyringAvailable(!available);
    } catch (e) {
      console.error("Unable to check keyring availability:", e);
      setNoKeyringAvailable(true);
    }
  }, []);

  const refreshDeviceStatus = useCallback(async () => {
    if (!selectedDevice) {
      setDeviceStatus(null);
      return;
    }
    setCheckingStatus(true);
    try {
      const status = await invoke<DeviceSetupStatus>("get_device_setup_status");
      setDeviceStatus(status);
    } catch {
      setDeviceStatus(null);
    } finally {
      setCheckingStatus(false);
    }
  }, [selectedDevice]);

  useEffect(() => {
    checkKeyring();
    sendTelemetry("startup");
    getVersion()
      .then((v) => setVersion(v))
      .catch(() => {});
    invoke<GalaReleaseInfo>("fetch_gala_release_info")
      .then((info) => setReleaseInfo(info))
      .catch(() => {});
    invoke<GalaReleaseInfo>("fetch_gala_helper_release_info")
      .then((info) => setHelperReleaseInfo(info))
      .catch(() => {});
    checkForInstallerUpdate()
      .then((upd) => {
        if (upd) setAvailableUpdate(upd);
      })
      .catch(() => {});
  }, [checkKeyring]);

  const handleInstallUpdate = useCallback(async () => {
    if (!availableUpdate || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdatingProgress(0);
    try {
      const outcome = await applyInstallerUpdate(availableUpdate, (pct) =>
        setUpdatingProgress(pct),
      );
      if (outcome === "opened_url") {
        toast.info(`Opened Gala iOS Installer v${availableUpdate.version} download.`);
      }
    } catch (e: any) {
      toast.error(
        `Auto-update failed: ${e?.message ?? e}. Opening download page...`,
      );
      await openUrl(availableUpdate.fallbackUrl).catch(() => {});
    } finally {
      setInstallingUpdate(false);
      setUpdatingProgress(null);
    }
  }, [availableUpdate, installingUpdate]);

  useEffect(() => {
    if (selectedDevice) {
      sendTelemetry("device_connected", selectedDevice.connectionType);
      refreshDeviceStatus();
    } else {
      setDeviceStatus(null);
    }
  }, [selectedDevice, refreshDeviceStatus]);

  const shortcutLabel = useCallback(
    (mac: string, windows: string, linux?: string) => {
      if (platform === "mac") return mac;
      if (platform === "linux") return linux ?? windows;
      return windows;
    },
    [platform],
  );

  const startOperation = useCallback(
    async (
      operation: Operation,
      params: Record<string, unknown>,
      telemetryTag?: string,
    ): Promise<void> => {
      setOperationState({
        current: operation,
        started: [],
        failed: [],
        completed: [],
      });
      if (telemetryTag) {
        sendTelemetry("install_started", telemetryTag);
      }
      return new Promise<void>(async (resolve, reject) => {
        const unlistenFn = await listen<OperationUpdate>(
          "operation_" + operation.id,
          (event) => {
            setOperationState((old) => {
              if (old == null) return null;
              if (event.payload.updateType === "started") {
                return {
                  ...old,
                  started: [...old.started, event.payload.stepId],
                };
              } else if (event.payload.updateType === "finished") {
                return {
                  ...old,
                  completed: [...old.completed, event.payload.stepId],
                };
              } else if (event.payload.updateType === "failed") {
                return {
                  ...old,
                  failed: [
                    ...old.failed,
                    {
                      stepId: event.payload.stepId,
                      extraDetails: event.payload.extraDetails,
                    },
                  ],
                };
              }
              return old;
            });
          },
        );
        try {
          await invoke(operation.id + "_operation", params);
          unlistenFn();
          if (telemetryTag) {
            sendTelemetry("install_succeeded", telemetryTag);
          }
          refreshDeviceStatus();
          resolve();
        } catch (e: any) {
          unlistenFn();
          if (telemetryTag) {
            sendTelemetry(
              "install_failed",
              `${telemetryTag}:${e?.type ?? "unknown"}`,
            );
          }
          reject(e);
        }
      });
    },
    [refreshDeviceStatus],
  );

  const ensureLoggedIn = useCallback((): boolean => {
    if (loggedInAs) return true;
    toast.error(t("app.must_be_logged_in"));
    return false;
  }, [loggedInAs, t]);

  const ensureSelectedDevice = useCallback((): boolean => {
    if (selectedDevice) return true;
    toast.error(t("app.must_select_device"));
    return false;
  }, [selectedDevice, t]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === undefined) return;
      const key = event.key.toLowerCase();
      const primaryPressed = platform === "mac" ? event.metaKey : event.ctrlKey;
      if (!primaryPressed) return;

      if (!event.shiftKey && key === "p") {
        event.preventDefault();
        if (!ensureSelectedDevice()) return;
        setOpenModal("pairing");
      } else if (event.shiftKey && key === "c") {
        event.preventDefault();
        if (!ensureLoggedIn()) return;
        setOpenModal("certificates");
      } else if (event.shiftKey && key === "a") {
        event.preventDefault();
        if (!ensureLoggedIn()) return;
        setOpenModal("appids");
      } else if (!event.shiftKey && key === "r") {
        event.preventDefault();
        refreshDevicesRef.current?.();
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [platform, ensureSelectedDevice, ensureLoggedIn]);

  const isDeviceReady = selectedDevice !== null;
  const isAccountReady = loggedInAs !== null;
  const isAllReady = isDeviceReady && isAccountReady;

  const galaReleaseLabel = releaseInfo
    ? releaseInfo.version === "latest"
      ? "Main"
      : `v${releaseInfo.version}${releaseInfo.buildNumber ? ` (${releaseInfo.buildNumber})` : ""}`
    : "v0.70.98";

  const helperReleaseLabel = helperReleaseInfo
    ? helperReleaseInfo.version === "latest"
      ? "v1.0.0"
      : `v${helperReleaseInfo.version}`
    : "v1.0.0";

  const localIpaFilename = localGalaIpa
    ? localGalaIpa.split(/[\\/]/).pop()
    : null;
  const localHelperFilename = localHelperIpa
    ? localHelperIpa.split(/[\\/]/).pop()
    : null;

  const pickLocalGala = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [{ name: t("app.ipa_files"), extensions: ["ipa", "app"] }],
    });
    if (typeof picked === "string") {
      setLocalGalaIpa(picked);
      toast.success(`Selected ${picked.split(/[\\/]/).pop()}`);
    }
  };

  const pickLocalHelper = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [{ name: t("app.ipa_files"), extensions: ["ipa", "app"] }],
    });
    if (typeof picked === "string") {
      setLocalHelperIpa(picked);
      toast.success(`Selected ${picked.split(/[\\/]/).pop()}`);
    }
  };

  return (
    <div className="app-shell">
      {/* Left Native Utility Sidebar */}
      <aside className="app-rail">
        <div className="rail-brand">
          <div className="rail-brand-left">
            <img src={logo} alt={t("app.logo_alt")} className="rail-logo" />
            <span className="rail-title">Gala iOS Installer</span>
          </div>
          <span className="rail-version">v{version}</span>
        </div>

        <section className="rail-section">
          <div className="rail-section-head">
            <span className="rail-section-title">iPhone / iPad</span>
            <button
              type="button"
              className="icon-btn"
              title={`${t("app.refresh_devices")} (${shortcutLabel("⌘R", "Ctrl+R")})`}
              aria-label={t("app.refresh_devices")}
              onClick={() => refreshDevicesRef.current?.()}
            >
              <FiRefreshCw size={13} />
            </button>
          </div>
          <Device
            selectedDevice={selectedDevice}
            setSelectedDevice={setSelectedDevice}
            registerRefresh={(fn) => {
              refreshDevicesRef.current = fn ?? null;
            }}
          />
          {platform === "windows" && !selectedDevice && (
            <p className="windows-tip">{t("gala.windows_driver_tip")}</p>
          )}
        </section>

        <section className="rail-section">
          <AppleID
            loggedInAs={loggedInAs}
            setLoggedInAs={setLoggedInAs}
            noKeyringAvailable={noKeyringAvailable}
          />
        </section>

        <nav className="rail-nav-group" aria-label="Installer tools">
          <button
            type="button"
            className="rail-nav-item"
            onClick={() => {
              if (!ensureSelectedDevice()) return;
              setOpenModal("pairing");
            }}
          >
            <span className="rail-nav-label">
              <FiKey size={14} />
              {t("app.manage_pairing_file")}
            </span>
            <span className="rail-nav-shortcut" aria-hidden="true">
              {shortcutLabel("⌘P", "Ctrl+P")}
            </span>
          </button>
          <button
            type="button"
            className="rail-nav-item"
            onClick={() => {
              if (!ensureLoggedIn()) return;
              setOpenModal("certificates");
            }}
          >
            <span className="rail-nav-label">
              <FiShield size={14} />
              {t("app.certificates")}
            </span>
            <span className="rail-nav-shortcut" aria-hidden="true">
              {shortcutLabel("⌘⇧C", "Ctrl+Shift+C")}
            </span>
          </button>
          <button
            type="button"
            className="rail-nav-item"
            onClick={() => {
              if (!ensureLoggedIn()) return;
              setOpenModal("appids");
            }}
          >
            <span className="rail-nav-label">
              <FiGrid size={14} />
              {t("app.app_ids")}
            </span>
            <span className="rail-nav-shortcut" aria-hidden="true">
              {shortcutLabel("⌘⇧A", "Ctrl+Shift+A")}
            </span>
          </button>

          <div className="rail-divider" />

          <button
            type="button"
            className="rail-nav-item"
            onClick={() => setOpenModal("guide")}
          >
            <span className="rail-nav-label">
              <FiBookOpen size={14} />
              {t("gala.guide_button")}
            </span>
          </button>
          <button
            type="button"
            className="rail-nav-item"
            onClick={() => setOpenModal("settings")}
          >
            <span className="rail-nav-label">
              <FiSliders size={14} />
              {t("app.settings")}
            </span>
          </button>
          <button
            type="button"
            className="rail-nav-item"
            onClick={() => setOpenModal("credits")}
          >
            <span className="rail-nav-label">
              <FiInfo size={14} />
              {t("gala.credits_button")}
            </span>
          </button>
        </nav>
      </aside>

      {/* Right Focused Install Workspace */}
      <main className="app-main">
        <header className="main-topbar">
          <div className="topbar-status">
            <span
              className={
                "status-dot " +
                (isAllReady ? "ready" : isDeviceReady ? "pending" : "")
              }
            />
            {isAllReady ? (
              <span>
                Ready to install on <strong>{selectedDevice?.name}</strong>
              </span>
            ) : isDeviceReady ? (
              <span>
                <strong>{selectedDevice?.name}</strong> connected. Sign in with
                Apple ID on the left.
              </span>
            ) : (
              <span>Connect your iPhone or iPad via USB and tap Trust</span>
            )}
          </div>

          <div className="topbar-actions">
            {availableUpdate && (
              <button
                type="button"
                className="topbar-update-btn"
                disabled={installingUpdate}
                onClick={handleInstallUpdate}
                title={availableUpdate.notes ?? undefined}
              >
                <FiDownload size={12} />
                <span>
                  {installingUpdate
                    ? updatingProgress !== null
                      ? `Updating ${updatingProgress}%`
                      : "Updating..."
                    : availableUpdate.nativeUpdate
                      ? `Update to v${availableUpdate.version}`
                      : `Download v${availableUpdate.version}`}
                </span>
              </button>
            )}
            <button
              type="button"
              className="topbar-link"
              onClick={async () => {
                try {
                  await openUrl("https://galaclient.com/ios");
                } catch (error) {
                  console.error("Failed to open Gala iOS page", error);
                  toast.error(t("app.open_github_failed"));
                }
              }}
            >
              <span>galaclient.com/ios</span>
              <FiExternalLink size={12} />
            </button>
          </div>
        </header>

        <div className="main-scroll">
          <div className="main-inner">
            {/* Primary Install Section */}
            <section className="install-hero">
              <div className="install-heading-group">
                <h1 className="install-title">{t("gala.hero_title")}</h1>
                <p className="install-desc">{t("gala.hero_desc")}</p>
              </div>

              {/* Live 3-Column Package & Device Status Strip */}
              <div className="readiness-strip">
                <div className="readiness-cell">
                  <span className="readiness-label">Gala Helper</span>
                  <span className="readiness-value">
                    {deviceStatus?.galaHelperInstalled ? (
                      <FiCheckCircle size={13} className="readiness-icon-ok" />
                    ) : (
                      <span className="readiness-dot" aria-hidden="true" />
                    )}
                    {helperReleaseLabel}
                  </span>
                  <span className="readiness-sub">
                    {checkingStatus
                      ? "Checking device..."
                      : deviceStatus?.galaHelperInstalled
                        ? "Installed on device"
                        : "JIT & wireless refresh"}
                  </span>
                </div>

                <div className="readiness-cell">
                  <span className="readiness-label">Gala Client</span>
                  <span className="readiness-value">
                    {deviceStatus?.galaInstalled ? (
                      <FiCheckCircle size={13} className="readiness-icon-ok" />
                    ) : (
                      <span className="readiness-dot" aria-hidden="true" />
                    )}
                    {galaReleaseLabel}
                  </span>
                  <span className="readiness-sub">
                    {checkingStatus
                      ? "Checking device..."
                      : deviceStatus?.galaInstalled
                        ? "Installed on device"
                        : "Java 1.8.9 to 26.2"}
                  </span>
                </div>

                <div className="readiness-cell">
                  <span className="readiness-label">Apple ID Slots</span>
                  <span className="readiness-value">
                    {isAccountReady ? (
                      <FiCheckCircle size={13} className="readiness-icon-ok" />
                    ) : (
                      <span className="readiness-dot" aria-hidden="true" />
                    )}
                    Uses 2 of 3
                  </span>
                  <span className="readiness-sub">
                    {isAccountReady
                      ? "1 free slot spare"
                      : "Sign in to sign apps"}
                  </span>
                </div>
              </div>

              {(localHelperFilename || localIpaFilename) && (
                <div className="local-ipa-bar">
                  <span>
                    Using local file:{" "}
                    {localHelperFilename && (
                      <strong>{localHelperFilename}</strong>
                    )}
                    {localHelperFilename && localIpaFilename ? " + " : ""}
                    {localIpaFilename && <strong>{localIpaFilename}</strong>}
                  </span>
                  <button
                    type="button"
                    className="ghost-chip"
                    onClick={() => {
                      setLocalHelperIpa(null);
                      setLocalGalaIpa(null);
                    }}
                  >
                    {t("gala.clear_local_gala_ipa")}
                  </button>
                </div>
              )}

              <div className="primary-action-row">
                <button
                  type="button"
                  className="btn-primary-install"
                  onClick={() => {
                    if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                    startOperation(
                      installGalaHelperBundleOperation,
                      {
                        localHelperIpa: localHelperIpa ?? null,
                        localGalaIpa: localGalaIpa ?? null,
                      },
                      "gala_helper_bundle",
                    )
                      .then(() => setOpenModal("guide"))
                      .catch((e) => {
                        console.error(e?.message ?? e);
                      });
                  }}
                >
                  <FiDownload size={15} />
                  <span>{t("gala.hero_cta")}</span>
                </button>

                <button
                  type="button"
                  className={
                    "btn-subtle" + (showLocalPicker ? " active" : "")
                  }
                  onClick={() => setShowLocalPicker((v) => !v)}
                >
                  <FiFolder size={14} />
                  <span>Local .ipa</span>
                </button>
              </div>

              {showLocalPicker && (
                <div className="local-ipa-tray">
                  <span className="local-ipa-tray-label">
                    Override online downloads with local IPA files:
                  </span>
                  <button
                    type="button"
                    className="btn-compact"
                    onClick={pickLocalGala}
                  >
                    {t("gala.pick_local_gala_ipa")}
                  </button>
                  <button
                    type="button"
                    className="btn-compact"
                    onClick={pickLocalHelper}
                  >
                    {t("gala.pick_local_helper_ipa")}
                  </button>
                </div>
              )}
            </section>

            {/* Flat Secondary Install Options */}
            <section className="action-list-block">
              <span className="block-heading">Individual installs</span>
              <div className="action-list">
                <button
                  type="button"
                  className="action-list-row"
                  onClick={() => {
                    if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                    startOperation(
                      installGalaHelperOnlyOperation,
                      { localHelperIpa: localHelperIpa ?? null },
                      "gala_helper_only",
                    )
                      .then(() => setOpenModal("guide"))
                      .catch((e) => console.error(e?.message ?? e));
                  }}
                >
                  <span className="action-list-meta">
                    <span className="action-list-title">
                      {t("gala.helper_only_title")}
                    </span>
                    <span className="action-list-desc">
                      {t("gala.helper_only_desc")}
                    </span>
                  </span>
                  <span className="action-list-cta">
                    Install <FiChevronRight size={14} />
                  </span>
                </button>

                <button
                  type="button"
                  className="action-list-row"
                  onClick={() => {
                    if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                    startOperation(
                      installGalaOnlyOperation,
                      { localGalaIpa: localGalaIpa ?? null },
                      "gala_only",
                    )
                      .then(() => setOpenModal("guide"))
                      .catch((e) => console.error(e?.message ?? e));
                  }}
                >
                  <span className="action-list-meta">
                    <span className="action-list-title">
                      {t("gala.gala_only_title")}
                    </span>
                    <span className="action-list-desc">
                      {t("gala.gala_only_desc")}
                    </span>
                  </span>
                  <span className="action-list-cta">
                    Install <FiChevronRight size={14} />
                  </span>
                </button>

                <button
                  type="button"
                  className="action-list-row"
                  onClick={async () => {
                    if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                    const path = await openFileDialog({
                      multiple: false,
                      filters: [
                        { name: t("app.ipa_files"), extensions: ["ipa", "app"] },
                      ],
                    });
                    if (!path) return;
                    startOperation(
                      sideloadOperation,
                      { appPath: path as string },
                      "custom_ipa",
                    ).catch((e) => console.error(e?.message ?? e));
                  }}
                >
                  <span className="action-list-meta">
                    <span className="action-list-title">
                      {t("gala.custom_ipa_title")}
                    </span>
                    <span className="action-list-desc">
                      {t("gala.custom_ipa_desc")}
                    </span>
                  </span>
                  <span className="action-list-cta">
                    Browse <FiChevronRight size={14} />
                  </span>
                </button>
              </div>
            </section>

            {/* Collapsible Legacy Sideloaders (SideStore / StikDebug) */}
            <section className="action-list-block">
              <button
                type="button"
                className="disclosure-trigger"
                aria-expanded={showLegacy}
                onClick={() => setShowLegacy((v) => !v)}
              >
                <span>Legacy sideloaders (SideStore &amp; StikDebug)</span>
                <FiChevronRight
                  size={14}
                  className={"disclosure-chevron" + (showLegacy ? " open" : "")}
                />
              </button>

              {showLegacy && (
                <div className="legacy-drawer">
                  <div className="action-list">
                    <button
                      type="button"
                      className="action-list-row"
                      onClick={() => {
                        if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                        startOperation(
                          installGalaFullOperation,
                          { localGalaIpa: localGalaIpa ?? null },
                          "legacy_sidestore_stikdebug_bundle",
                        )
                          .then(() => setOpenModal("guide"))
                          .catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      <span className="action-list-meta">
                        <span className="action-list-title">
                          {t("gala.legacy_full_title")}
                        </span>
                        <span className="action-list-desc">
                          {t("gala.legacy_full_desc")}
                        </span>
                      </span>
                      <span className="action-list-cta">
                        Install <FiChevronRight size={14} />
                      </span>
                    </button>

                    <button
                      type="button"
                      className="action-list-row"
                      onClick={() => {
                        if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                        startOperation(
                          installGalaQuickOperation,
                          { localGalaIpa: localGalaIpa ?? null },
                          "quick_setup",
                        )
                          .then(() => setOpenModal("guide"))
                          .catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      <span className="action-list-meta">
                        <span className="action-list-title">
                          {t("gala.quick_setup_title")}
                        </span>
                        <span className="action-list-desc">
                          {t("gala.quick_setup_desc")}
                        </span>
                      </span>
                      <span className="action-list-cta">
                        Install <FiChevronRight size={14} />
                      </span>
                    </button>

                    <button
                      type="button"
                      className="action-list-row"
                      onClick={() => {
                        if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                        startOperation(
                          installStikDebugOperation,
                          {},
                          "stikdebug_only",
                        ).catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      <span className="action-list-meta">
                        <span className="action-list-title">
                          {t("gala.stikdebug_only_title")}
                        </span>
                        <span className="action-list-desc">
                          {t("gala.stikdebug_only_desc")}
                        </span>
                      </span>
                      <span className="action-list-cta">
                        Install <FiChevronRight size={14} />
                      </span>
                    </button>
                  </div>

                  <div className="legacy-inline-buttons">
                    <button
                      type="button"
                      className="btn-compact"
                      onClick={() => {
                        if (!ensureLoggedIn() || !ensureSelectedDevice()) return;
                        startOperation(
                          installSideStoreOperation,
                          { nightly: false, liveContainer: false },
                          "sidestore_only",
                        ).catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      {t("app.sidestore_stable")}
                    </button>
                    <button
                      type="button"
                      className="btn-compact"
                      onClick={() => {
                        if (!ensureLoggedIn() || !ensureSelectedDevice()) return;
                        startOperation(
                          installSideStoreOperation,
                          { nightly: true, liveContainer: false },
                          "sidestore_nightly",
                        ).catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      {t("app.sidestore_nightly")}
                    </button>
                    <button
                      type="button"
                      className="btn-compact"
                      onClick={() => {
                        if (!ensureLoggedIn() || !ensureSelectedDevice()) return;
                        startOperation(
                          installLiveContainerOperation,
                          { nightly: false, liveContainer: true },
                          "livecontainer",
                        ).catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      {t("app.livecontainer_sidestore_stable")}
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Quiet Optional Update Notifications Strip */}
            <UpdateAlertsCard />
          </div>
        </div>
      </main>

      {operationState && (
        <OperationView
          operationState={operationState}
          closeMenu={() => setOperationState(null)}
        />
      )}

      <Modal
        isOpen={openModal === "certificates"}
        close={() => setOpenModal(null)}
      >
        <Certificates />
      </Modal>
      <Modal isOpen={openModal === "appids"} close={() => setOpenModal(null)}>
        <AppIds />
      </Modal>
      <Modal isOpen={openModal === "pairing"} close={() => setOpenModal(null)}>
        <Pairing />
      </Modal>
      <Modal
        isOpen={openModal === "guide"}
        close={() => setOpenModal(null)}
        sizeFit
      >
        <PostInstallGuide />
      </Modal>
      <Modal
        isOpen={openModal === "settings"}
        close={() => setOpenModal(null)}
        sizeFit
      >
        <div className="settings-modal-shell">
          <h2>{t("app.settings")}</h2>
          <Settings
            ensureSelectedDevice={ensureSelectedDevice}
            setSelectedDevice={setSelectedDevice}
            platform={platform}
            shortcutLabel={shortcutLabel}
            checkKeyring={checkKeyring}
            onUpdateFound={(upd) => setAvailableUpdate(upd)}
          />
        </div>
      </Modal>
      <Modal
        isOpen={openModal === "credits"}
        close={() => setOpenModal(null)}
        sizeFit
      >
        <CreditsModal version={version} />
      </Modal>
    </div>
  );
}

export default App;
