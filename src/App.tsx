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
import { checkForUpdates } from "./update";
import logo from "./assets/gala-logo.png";
import { GlassCard } from "./components/GlassCard";
import { UpdateAlertsCard } from "./components/UpdateAlertsCard";
import { PostInstallGuide } from "./components/PostInstallGuide";
import { CreditsModal } from "./components/CreditsModal";
import { useTranslation } from "react-i18next";
import { usePlatform } from "./PlatformContext";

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
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [openModal, setOpenModal] = useState<
    null | "certificates" | "appids" | "pairing" | "guide" | "credits"
  >(null);
  const [version, setVersion] = useState<string>("2.0.0");

  const refreshDevicesRef = useRef<(() => void) | null>(null);
  const [noKeyringAvailable, setNoKeyringAvailable] = useState<boolean>(false);
  const { platform } = usePlatform();

  const checkKeyring = useCallback(async () => {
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
    checkForUpdates();
  }, [checkKeyring]);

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

  const step1Done = selectedDevice !== null;
  const step2Done = loggedInAs !== null;
  const step3Ready = step1Done && step2Done;

  const galaReleaseLabel = releaseInfo
    ? releaseInfo.version === "latest"
      ? "Main Release"
      : `v${releaseInfo.version}${releaseInfo.buildNumber ? ` (${releaseInfo.buildNumber})` : ""}`
    : "Main Release";

  const helperReleaseLabel = helperReleaseInfo
    ? helperReleaseInfo.version === "latest"
      ? "Gala Helper"
      : `Helper v${helperReleaseInfo.version}`
    : "Gala Helper v1.0.0";

  const localIpaFilename = localGalaIpa
    ? localGalaIpa.split(/[\\/]/).pop()
    : null;
  const localHelperFilename = localHelperIpa
    ? localHelperIpa.split(/[\\/]/).pop()
    : null;

  return (
    <main className="workspace">
      <header className="workspace-header">
        <div className="header-left">
          <div className="title-block">
            <img src={logo} alt={t("app.logo_alt")} className="logo" />
            <div>
              <h1 className="title">Gala iOS Installer</h1>
              <p className="subtitle">{t("subtitle")}</p>
            </div>
          </div>
          <span className="version-pill">v{version}</span>
        </div>
        <div className="header-actions">
          <button
            className="toolbar-button accent-outline"
            onClick={() => setOpenModal("guide")}
          >
            {t("gala.guide_button")}
          </button>
          <button
            className="toolbar-button"
            onClick={() => setOpenModal("credits")}
          >
            {t("gala.credits_button")}
          </button>
          <button
            className="toolbar-button"
            onClick={async () => {
              try {
                await openUrl("https://galaclient.com/ios");
              } catch (error) {
                console.error("Failed to open Gala iOS page", error);
                toast.error(t("app.open_github_failed"));
              }
            }}
          >
            {t("gala.website_button")}
          </button>
        </div>
      </header>

      <div className="stepper-bar">
        <div className={"step-pill" + (step1Done ? " done" : " current")}>
          <span className="step-dot">{step1Done ? "✓" : "1"}</span>
          <span>{t("gala.step1_label")}</span>
        </div>
        <div className="step-connector" />
        <div
          className={
            "step-pill" +
            (step2Done ? " done" : step1Done ? " current" : "")
          }
        >
          <span className="step-dot">{step2Done ? "✓" : "2"}</span>
          <span>{t("gala.step2_label")}</span>
        </div>
        <div className="step-connector" />
        <div className={"step-pill" + (step3Ready ? " current" : "")}>
          <span className="step-dot">3</span>
          <span>{t("gala.step3_label")}</span>
        </div>
      </div>

      <div className="workspace-body">
        <aside className="workspace-sidebar">
          <section className="workspace-section">
            <div className="section-header">
              <p className="section-label">{t("app.section_account")}</p>
            </div>
            <GlassCard className="panel">
              <AppleID
                loggedInAs={loggedInAs}
                setLoggedInAs={setLoggedInAs}
                noKeyringAvailable={noKeyringAvailable}
              />
            </GlassCard>
          </section>

          <section className="workspace-section">
            <p className="section-label">{t("app.section_management")}</p>
            <div className="workspace-list">
              <button
                className="workspace-list-item"
                onClick={() => {
                  if (!ensureSelectedDevice()) return;
                  setOpenModal("pairing");
                }}
              >
                {t("app.manage_pairing_file")}{" "}
                <span aria-hidden="true">{shortcutLabel("⌘P", "Ctrl+P")}</span>
              </button>
              <button
                className="workspace-list-item"
                onClick={() => {
                  refreshDevicesRef.current?.();
                }}
              >
                {t("app.refresh_devices")}{" "}
                <span aria-hidden="true">{shortcutLabel("⌘R", "Ctrl+R")}</span>
              </button>
              <button
                className="workspace-list-item"
                onClick={() => {
                  if (!ensureLoggedIn()) return;
                  setOpenModal("certificates");
                }}
              >
                {t("app.certificates")}{" "}
                <span aria-hidden="true">
                  {shortcutLabel("⌘⇧C", "Ctrl+Shift+C")}
                </span>
              </button>
              <button
                className="workspace-list-item"
                onClick={() => {
                  if (!ensureLoggedIn()) return;
                  setOpenModal("appids");
                }}
              >
                {t("app.app_ids")}{" "}
                <span aria-hidden="true">
                  {shortcutLabel("⌘⇧A", "Ctrl+Shift+A")}
                </span>
              </button>
            </div>
          </section>
        </aside>

        <section className="workspace-content">
          <section className="workspace-section">
            <div className="section-header">
              <p className="section-label">{t("app.devices")}</p>
              <span className="section-hint">
                {selectedDevice
                  ? t("app.active_device", {
                      name: `${selectedDevice.name} (iOS ${selectedDevice.version})`,
                    })
                  : t("app.select_device")}
              </span>
            </div>
            <GlassCard className="panel">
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
              {selectedDevice && (
                <div className="device-status-row">
                  {checkingStatus ? (
                    <span className="status-chip muted">
                      {t("gala.status_checking")}
                    </span>
                  ) : (
                    deviceStatus && (
                      <>
                        <span
                          className={
                            "status-chip " +
                            (deviceStatus.galaHelperInstalled ? "ok" : "muted")
                          }
                        >
                          Gala Helper:{" "}
                          {deviceStatus.galaHelperInstalled
                            ? t("gala.status_installed")
                            : t("gala.status_not_installed")}
                        </span>
                        <span
                          className={
                            "status-chip " +
                            (deviceStatus.galaInstalled ? "ok" : "muted")
                          }
                        >
                          Gala Client:{" "}
                          {deviceStatus.galaInstalled
                            ? t("gala.status_installed")
                            : t("gala.status_not_installed")}
                        </span>
                        {deviceStatus.stikdebugInstalled && (
                          <span className="status-chip ok">
                            StikDebug: {t("gala.status_installed")}
                          </span>
                        )}
                        {deviceStatus.sidestoreInstalled && (
                          <span className="status-chip ok">
                            SideStore: {t("gala.status_installed")}
                          </span>
                        )}
                      </>
                    )
                  )}
                </div>
              )}
            </GlassCard>
          </section>

          <section className="workspace-section">
            <div className="section-header">
              <p className="section-label">{t("app.installers")}</p>
              <span className="section-hint">
                {t("gala.hero_release_badge", { version: galaReleaseLabel })}
              </span>
            </div>

            <GlassCard className="panel hero-install-card">
              <div className="hero-top-row">
                <span className="pill-badge primary">
                  {t("gala.hero_badge")}
                </span>
                <span className="pill-badge subtle">
                  {helperReleaseLabel} + {galaReleaseLabel}
                </span>
              </div>
              <h2 className="hero-title">{t("gala.hero_title")}</h2>
              <p className="hero-desc">{t("gala.hero_desc")}</p>

              {(localHelperFilename || localIpaFilename) && (
                <div className="local-ipa-banner">
                  <span>
                    {localHelperFilename && (
                      <>
                        {t("gala.local_helper_override_label")}{" "}
                        <strong>{localHelperFilename}</strong>
                        {localIpaFilename ? " · " : ""}
                      </>
                    )}
                    {localIpaFilename && (
                      <>
                        {t("gala.local_override_label")}{" "}
                        <strong>{localIpaFilename}</strong>
                      </>
                    )}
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

              <div className="hero-cta-row">
                <button
                  type="button"
                  className="hero-primary-btn"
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
                  {t("gala.hero_cta")}
                </button>
                <button
                  type="button"
                  className="hero-secondary-btn"
                  onClick={async () => {
                    const picked = await openFileDialog({
                      multiple: false,
                      filters: [
                        { name: t("app.ipa_files"), extensions: ["ipa"] },
                      ],
                    });
                    if (typeof picked === "string") {
                      setLocalGalaIpa(picked);
                      toast.success(
                        `Selected local Gala Client IPA: ${picked.split(/[\\/]/).pop()}`,
                      );
                    }
                  }}
                >
                  {t("gala.pick_local_gala_ipa")}
                </button>
                <button
                  type="button"
                  className="hero-secondary-btn"
                  onClick={async () => {
                    const picked = await openFileDialog({
                      multiple: false,
                      filters: [
                        { name: t("app.ipa_files"), extensions: ["ipa"] },
                      ],
                    });
                    if (typeof picked === "string") {
                      setLocalHelperIpa(picked);
                      toast.success(
                        `Selected local Gala Helper IPA: ${picked.split(/[\\/]/).pop()}`,
                      );
                    }
                  }}
                >
                  {t("gala.pick_local_helper_ipa")}
                </button>
              </div>

              <div className="quick-cards-grid">
                <button
                  type="button"
                  className="quick-card"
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
                  <strong>{t("gala.helper_only_title")}</strong>
                  <span>{t("gala.helper_only_desc")}</span>
                </button>

                <button
                  type="button"
                  className="quick-card"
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
                  <strong>{t("gala.gala_only_title")}</strong>
                  <span>{t("gala.gala_only_desc")}</span>
                </button>

                <button
                  type="button"
                  className="quick-card"
                  onClick={async () => {
                    if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                    const path = await openFileDialog({
                      multiple: false,
                      filters: [
                        { name: t("app.ipa_files"), extensions: ["ipa"] },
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
                  <strong>{t("gala.custom_ipa_title")}</strong>
                  <span>{t("gala.custom_ipa_desc")}</span>
                </button>
              </div>
            </GlassCard>
          </section>

          <section className="workspace-section">
            <GlassCard className="panel">
              <UpdateAlertsCard />
            </GlassCard>
          </section>

          <section className="workspace-section">
            <button
              type="button"
              className="advanced-toggle-btn"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              <span>
                {showAdvanced
                  ? t("gala.advanced_toggle_hide")
                  : t("gala.advanced_toggle_show")}
              </span>
              <span>{showAdvanced ? "▲" : "▼"}</span>
            </button>

            {showAdvanced && (
              <div className="advanced-drawer">
                <GlassCard className="panel">
                  <p className="section-label" style={{ marginBottom: "0.75rem" }}>
                    {t("gala.advanced_legacy_label")}
                  </p>
                  <div className="quick-cards-grid" style={{ marginBottom: "0.85rem" }}>
                    <button
                      type="button"
                      className="quick-card"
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
                      <strong>{t("gala.legacy_full_title")}</strong>
                      <span>{t("gala.legacy_full_desc")}</span>
                    </button>

                    <button
                      type="button"
                      className="quick-card"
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
                      <strong>{t("gala.quick_setup_title")}</strong>
                      <span>{t("gala.quick_setup_desc")}</span>
                    </button>

                    <button
                      type="button"
                      className="quick-card"
                      onClick={() => {
                        if (!ensureSelectedDevice() || !ensureLoggedIn()) return;
                        startOperation(
                          installStikDebugOperation,
                          {},
                          "stikdebug_only",
                        ).catch((e) => console.error(e?.message ?? e));
                      }}
                    >
                      <strong>{t("gala.stikdebug_only_title")}</strong>
                      <span>{t("gala.stikdebug_only_desc")}</span>
                    </button>
                  </div>

                  <p className="section-label" style={{ marginBottom: "0.75rem" }}>
                    {t("gala.advanced_sidestore_label")}
                  </p>
                  <div className="action-row single-row">
                    <button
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
                </GlassCard>

                <GlassCard className="panel settings-panel">
                  <Settings
                    ensureSelectedDevice={ensureSelectedDevice}
                    setSelectedDevice={setSelectedDevice}
                    platform={platform}
                    shortcutLabel={shortcutLabel}
                    checkKeyring={checkKeyring}
                  />
                </GlassCard>
              </div>
            )}
          </section>

          {operationState && (
            <OperationView
              operationState={operationState}
              closeMenu={() => setOperationState(null)}
            />
          )}
        </section>
      </div>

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
      <Modal isOpen={openModal === "guide"} close={() => setOpenModal(null)}>
        <PostInstallGuide />
      </Modal>
      <Modal isOpen={openModal === "credits"} close={() => setOpenModal(null)}>
        <CreditsModal version={version} />
      </Modal>
    </main>
  );
}

export default App;
