// Modified by STS Studio - 2026
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";

export const CreditsModal = ({ version }: { version: string }) => {
  const { t } = useTranslation();

  return (
    <div className="credits-shell">
      <h2>{t("gala.credits_title")}</h2>
      <p className="credits-lead">
        <strong>Gala iOS Installer</strong> v{version} by{" "}
        <strong>STS Studio</strong> (MIT License).
      </p>
      <p className="credits-note">{t("gala.credits_iloader_notice")}</p>

      <div className="credits-list">
        <div className="credit-row">
          <div>
            <strong>iloader (Upstream Foundation)</strong>
            <span>MIT License — nab138</span>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => openUrl("https://github.com/nab138/iloader")}
          >
            GitHub
          </button>
        </div>
        <div className="credit-row">
          <div>
            <strong>isideload &amp; idevice</strong>
            <span>MIT License — nab138 &amp; jkcoxson</span>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => openUrl("https://github.com/jkcoxson/idevice")}
          >
            GitHub
          </button>
        </div>
        <div className="credit-row">
          <div>
            <strong>SideStore</strong>
            <span>AGPL-3.0 — Official GitHub Releases</span>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => openUrl("https://github.com/SideStore/SideStore")}
          >
            GitHub
          </button>
        </div>
        <div className="credit-row">
          <div>
            <strong>StikDebug</strong>
            <span>AGPL-3.0 — Official GitHub Releases</span>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => openUrl("https://github.com/StikDebug/StikDebug")}
          >
            GitHub
          </button>
        </div>
        <div className="credit-row">
          <div>
            <strong>Gala Helper for iOS</strong>
            <span>GNU AGPL-3.0 — STS Studio (1-Tap TXM JIT &amp; Wireless Refresh)</span>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => openUrl("https://galaclient.com/ios")}
          >
            Website
          </button>
        </div>
        <div className="credit-row">
          <div>
            <strong>Gala Client for iOS</strong>
            <span>GNU GPL-3.0 — STS Studio Official iOS Hub</span>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => openUrl("https://galaclient.com/ios")}
          >
            Website
          </button>
        </div>
      </div>

      <p className="credits-trademark">{t("gala.credits_trademark")}</p>
    </div>
  );
};
