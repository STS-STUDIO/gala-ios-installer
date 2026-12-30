// Modified by STS Studio - 2026
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useStore } from "../StoreContext";
import { useTranslation } from "react-i18next";
import { FiBell, FiCheck } from "react-icons/fi";

type SubscribeResult = {
  ok: boolean;
  message: string;
};

/**
 * Quiet, strictly optional opt-in email subscription strip for Gala Client iOS updates.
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
      <div className="updates-strip">
        <div className="updates-subscribed-row">
          <span className="updates-strip-title">
            <FiCheck size={14} className="readiness-icon-ok" />
            <strong>{t("gala.updates_subscribed_title")}</strong>
          </span>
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
    <div className="updates-strip">
      <div className="updates-strip-top">
        <span className="updates-strip-title">
          <FiBell size={13} />
          <span>Release notifications (optional)</span>
        </span>
        <form className="updates-strip-form" onSubmit={handleSubmit}>
          <input
            type="email"
            placeholder={t("gala.updates_email_placeholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
          />
          <button
            type="submit"
            disabled={submitting || !consent || !email.trim()}
          >
            {submitting ? t("gala.updates_submitting") : t("gala.updates_cta")}
          </button>
        </form>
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
    </div>
  );
};
