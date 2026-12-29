// Modified by STS Studio - 2026
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useStore } from "../StoreContext";
import { useTranslation } from "react-i18next";

type SubscribeResult = {
  ok: boolean;
  message: string;
};

/**
 * Separate, strictly optional opt-in email subscription card for Gala Client iOS updates.
 * Completely independent from Apple ID sign-in (unchecked consent by default).
 */
export const UpdateAlertsCard = () => {
  const { t } = useTranslation();
  const [subscribed, setSubscribed] = useStore<boolean>(
    "newsletterSubscribed",
    false,
  );
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (subscribed) {
    return (
      <div className="updates-card subscribed">
        <div className="updates-card-row">
          <div>
            <strong>{t("gala.updates_subscribed_title")}</strong>
            <p className="updates-card-desc">
              {t("gala.updates_subscribed_desc")}
            </p>
          </div>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => setSubscribed(false)}
          >
            {t("gala.updates_add_another")}
          </button>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      toast.warning(t("gala.updates_enter_email"));
      return;
    }
    if (!consent) {
      toast.warning(t("gala.updates_consent_required"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await invoke<SubscribeResult>("subscribe_gala_updates", {
        email: email.trim(),
        consent,
      });
      if (res.ok) {
        setSubscribed(true);
        setEmail("");
        setConsent(false);
        toast.success(res.message);
      } else {
        toast.info(res.message);
      }
    } catch (err: any) {
      toast.error(err?.message ?? String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="updates-card">
      <div className="updates-card-header">
        <span className="pill-badge subtle">{t("gala.optional_badge")}</span>
        <h3>{t("gala.updates_title")}</h3>
        <p className="updates-card-desc">{t("gala.updates_desc")}</p>
      </div>
      <form className="updates-form" onSubmit={handleSubmit}>
        <div className="updates-input-row">
          <input
            type="email"
            placeholder={t("gala.updates_email_placeholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
          />
          <button
            type="submit"
            className="action-button primary"
            disabled={submitting || !consent || !email.trim()}
          >
            {submitting ? t("gala.updates_submitting") : t("gala.updates_cta")}
          </button>
        </div>
        <label className="updates-consent">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            disabled={submitting}
          />
          <span>{t("gala.updates_consent_label")}</span>
        </label>
      </form>
    </div>
  );
};
