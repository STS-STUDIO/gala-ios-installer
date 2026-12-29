// Modified by STS Studio - 2026
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

const GALA_SIDESTORE_REPO = "https://galaclient.com/ios/source.json";

export const PostInstallGuide = () => {
  const { t } = useTranslation();

  return (
    <div className="guide-shell">
      <h2>{t("gala.guide_title")}</h2>
      <p className="guide-intro">{t("gala.guide_intro")}</p>

      <ol className="guide-steps">
        <li>
          <strong>{t("gala.guide_step1_title")}</strong>
          <p>{t("gala.guide_step1_desc")}</p>
        </li>
        <li>
          <strong>{t("gala.guide_step2_title")}</strong>
          <p>{t("gala.guide_step2_desc")}</p>
        </li>
        <li>
          <strong>{t("gala.guide_step3_title")}</strong>
          <p>{t("gala.guide_step3_desc")}</p>
        </li>
        <li>
          <strong>{t("gala.guide_step4_title")}</strong>
          <p>{t("gala.guide_step4_desc")}</p>
        </li>
        <li>
          <strong>{t("gala.guide_step5_title")}</strong>
          <p>{t("gala.guide_step5_desc")}</p>
          <div className="guide-repo-row">
            <code>{GALA_SIDESTORE_REPO}</code>
            <button
              type="button"
              className="ghost-chip"
              onClick={() => {
                navigator.clipboard.writeText(GALA_SIDESTORE_REPO);
                toast.success(t("gala.guide_repo_copied"));
              }}
            >
              {t("gala.copy_repo_url")}
            </button>
          </div>
        </li>
      </ol>

      <div className="guide-footer-actions">
        <button
          type="button"
          className="action-button primary"
          onClick={() => openUrl("https://galaclient.com/ios")}
        >
          {t("gala.open_ios_hub")}
        </button>
      </div>
    </div>
  );
};
