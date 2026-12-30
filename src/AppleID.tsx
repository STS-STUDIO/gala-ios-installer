// Modified by STS Studio - 2026
import { useEffect, useRef, useState } from "react";
import "./AppleID.css";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { load } from "@tauri-apps/plugin-store";
import { Modal } from "./components/Modal";
import { toast } from "sonner";
import { useStore } from "./StoreContext";
import { useError } from "./ErrorContext";
import { Certificate } from "./pages/Certificates";
import { useTranslation } from "react-i18next";
import { FiLock, FiPlus, FiTrash2 } from "react-icons/fi";

let cachedStorePromise: ReturnType<typeof load> | null = null;
function getDataStore() {
  if (!cachedStorePromise) {
    cachedStorePromise = load("data.json");
  }
  return cachedStorePromise;
}

export const AppleID = ({
  loggedInAs,
  setLoggedInAs,
  noKeyringAvailable,
}: {
  loggedInAs: string | null;
  setLoggedInAs: (id: string | null) => void;
  noKeyringAvailable: boolean;
}) => {
  const { t } = useTranslation();
  const [storedIds, setStoredIds] = useState<string[]>([]);
  const [forceUpdateIds, setForceUpdateIds] = useState<number>(0);
  const [emailInput, setEmailInput] = useState<string>("");
  const [passwordInput, setPasswordInput] = useState<string>("");
  const [saveCredentials, setSaveCredentials] = useState<boolean>(false);
  const [tfaOpen, setTfaOpen] = useState<boolean>(false);
  const [tfaCode, setTfaCode] = useState<string>("");
  const [addAccountOpen, setAddAccountOpen] = useState<boolean>(false);
  const [anisetteServer] = useStore<string>(
    "anisetteServer3-1",
    "mac-ani.jkcoxson.com",
  );
  const [certs, setCerts] = useState<Certificate[] | null>(null);
  const [selectedSerials, setSelectedSerials] = useState<string[]>([]);
  const [chooseCertsOpen, setChooseCertsOpen] = useState<boolean>(false);
  const { err } = useError();

  useEffect(() => {
    const getLoggedInAs = async () => {
      try {
        const account = await invoke<string | null>("logged_in_as");
        setLoggedInAs(account);
      } catch {
        // Non-Tauri environment or backend not ready
      }
    };
    const getStoredIds = async () => {
      try {
        const store = await getDataStore();
        const ids = (await store.get<string[]>("ids")) ?? [];
        setStoredIds(ids);
      } catch {
        // Non-Tauri environment or store unavailable
      }
    };

    getLoggedInAs();
    getStoredIds();
  }, [forceUpdateIds]);

  useEffect(() => {
    setSelectedSerials(certs?.map((c) => c.serialNumber) ?? []);
  }, [certs]);

  const listenerAdded = useRef<boolean>(false);
  const unlisten = useRef<() => void>(() => {});

  useEffect(() => {
    if (!listenerAdded.current) {
      (async () => {
        try {
          const unlistenFn = await listen("2fa-required", () => {
            setTfaOpen(true);
          });
          unlisten.current = unlistenFn;
        } catch {
          // Non-Tauri environment
        }
      })();
      listenerAdded.current = true;
    }
    return () => {
      unlisten.current();
    };
  }, []);

  const certListenerAdded = useRef<boolean>(false);
  const certUnlisten = useRef<() => void>(() => {});

  useEffect(() => {
    if (!certListenerAdded.current) {
      (async () => {
        try {
          const unlistenFn = await listen<Certificate[]>(
            "max-certs-reached",
            (incoming) => {
              setCerts(incoming.payload);
            },
          );
          certUnlisten.current = unlistenFn;
        } catch {
          // Non-Tauri environment
        }
      })();
      certListenerAdded.current = true;
    }
    return () => {
      certUnlisten.current();
    };
  }, []);

  return (
    <div className="apple-id-block">
      <div className="rail-section-head">
        <span className="rail-section-title">{t("apple_id.title")}</span>
        {loggedInAs && (
          <button
            type="button"
            className="apple-signout-link"
            onClick={async () => {
              const promise = async () => {
                await invoke("invalidate_account");
                setForceUpdateIds((v) => v + 1);
              };
              toast.promise(promise, {
                loading: t("apple_id.signing_out"),
                error: (e) => err(t("apple_id.sign_out_failed"), e),
                success: t("apple_id.signed_out_success"),
              });
            }}
          >
            {t("apple_id.sign_out")}
          </button>
        )}
      </div>

      {loggedInAs && (
        <div className="apple-signed-row">
          <span className="device-dot active" aria-hidden="true" />
          <div className="apple-signed-meta">
            <span className="apple-signed-email">{loggedInAs}</span>
            <span className="apple-signed-sub">{t("apple_id.logged_in_as")}</span>
          </div>
        </div>
      )}

      {storedIds.length > 0 && (
        <div className="stored-ids">
          {storedIds.map((id) => (
            <div key={id} className="stored-row">
              <span className="stored-email" title={id}>
                {id}
              </span>
              <div className="stored-actions">
                {!loggedInAs && (
                  <button
                    type="button"
                    className="btn-compact action-button primary"
                    onClick={() => {
                      const promise = async () => {
                        await invoke("login_stored", {
                          email: id,
                          anisetteServer,
                        });
                        setForceUpdateIds((v) => v + 1);
                      };
                      toast.promise(promise, {
                        loading: t("apple_id.logging_in"),
                        success: t("apple_id.logged_in_success"),
                        error: (e) => err(t("apple_id.login_failed"), e),
                      });
                    }}
                  >
                    {t("apple_id.sign_in")}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn danger-icon"
                  title={t("common.delete")}
                  aria-label={t("common.delete")}
                  onClick={async () => {
                    const promise = async () => {
                      await invoke("delete_account", { email: id });
                      setForceUpdateIds((v) => v + 1);
                    };
                    toast.promise(promise, {
                      loading: t("apple_id.deleting"),
                      error: (e) => err(t("apple_id.deletion_failed"), e),
                      success: t("apple_id.deleted_success"),
                    });
                  }}
                >
                  <FiTrash2 size={13} />
                </button>
              </div>
            </div>
          ))}
          {!addAccountOpen && (
            <button
              type="button"
              className="add-account-btn"
              onClick={() => setAddAccountOpen(true)}
            >
              <FiPlus size={13} />
              <span>{t("apple_id.new_login")}</span>
            </button>
          )}
        </div>
      )}

      {((loggedInAs === null && storedIds.length === 0) || addAccountOpen) && (
        <form
          className="credentials"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!emailInput || !passwordInput) {
              toast.warning(t("apple_id.enter_email_password"));
              return;
            }
            const promise = async () => {
              await invoke("login_new", {
                email: emailInput,
                password: passwordInput,
                saveCredentials,
                anisetteServer,
              });
              setForceUpdateIds((v) => v + 1);
              setAddAccountOpen(false);
            };
            toast.promise(promise, {
              loading: t("apple_id.logging_in"),
              success: t("apple_id.logged_in_success"),
              error: (e) => err(t("apple_id.login_failed"), e),
            });
          }}
        >
          <input
            type="text"
            placeholder={t("apple_id.email_placeholder")}
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            autoComplete="username"
          />
          <input
            type="password"
            placeholder={t("apple_id.password_placeholder")}
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            autoComplete="current-password"
          />
          {noKeyringAvailable ? (
            <p className="apple-privacy-note">
              {t("apple_id.no_keyring_available")}
            </p>
          ) : (
            <label className="save-credentials" htmlFor="save-credentials">
              <input
                type="checkbox"
                id="save-credentials"
                checked={saveCredentials}
                onChange={(e) => setSaveCredentials(e.target.checked)}
              />
              <span>{t("apple_id.save_credentials")}</span>
            </label>
          )}
          <div className="apple-form-actions">
            <button type="submit" className="apple-submit-btn">
              {t("apple_id.login")}
            </button>
            {addAccountOpen && storedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setAddAccountOpen(false)}
              >
                {t("common.cancel")}
              </button>
            )}
          </div>
          <p className="apple-privacy-note">
            <FiLock size={11} className="apple-privacy-icon" />
            <span>{t("gala.privacy_badge_desc")}</span>
          </p>
        </form>
      )}

      <Modal sizeFit isOpen={tfaOpen} zIndex={2500}>
        <div className="tfa-modal-shell">
          <h2>{t("apple_id.two_factor_title")}</h2>
          <p className="text-muted">{t("apple_id.two_factor_prompt")}</p>
          <form
            className="tfa-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (tfaCode.length !== 6) {
                toast.warning(t("apple_id.valid_6digit"));
                return;
              }
              await emit("2fa-recieved", tfaCode);
              setTfaOpen(false);
              setTfaCode("");
            }}
          >
            <input
              type="text"
              placeholder={t("apple_id.verification_placeholder")}
              value={tfaCode}
              onChange={(e) => setTfaCode(e.target.value)}
            />
            <button type="submit" className="action-button primary">
              {t("apple_id.submit")}
            </button>
          </form>
        </div>
      </Modal>

      <Modal
        sizeFit
        isOpen={certs !== null}
        zIndex={2500}
        close={async () => {
          await emit("max-certs-response", null);
          setCerts(null);
          setChooseCertsOpen(false);
        }}
      >
        <div className="tfa-modal-shell">
          <h2>{t("apple_id.max_certs_title")}</h2>
          <p className="text-muted">{t("apple_id.max_certs_desc")}</p>
          <button
            type="button"
            className="certs-see-btn"
            onClick={() => setChooseCertsOpen((v) => !v)}
          >
            {chooseCertsOpen
              ? t("apple_id.hide_certificate_list")
              : t("apple_id.choose_what_to_revoke")}
          </button>
          {chooseCertsOpen && certs && (
            <div className="certs-list">
              {certs.map((cert) => (
                <div
                  key={cert.serialNumber}
                  className="cert-item"
                  onClick={() => {
                    setSelectedSerials((prev) =>
                      prev.includes(cert.serialNumber)
                        ? prev.filter((s) => s !== cert.serialNumber)
                        : [...prev, cert.serialNumber],
                    );
                  }}
                >
                  <input
                    type="checkbox"
                    id={cert.serialNumber}
                    name={cert.serialNumber}
                    value={cert.serialNumber}
                    checked={selectedSerials.includes(cert.serialNumber)}
                    readOnly
                  />
                  <label htmlFor={cert.serialNumber}>
                    {cert.name} · {cert.machineName}
                  </label>
                </div>
              ))}
            </div>
          )}
          <div className="certs-buttons">
            <button
              type="button"
              className="action-button primary"
              onClick={async () => {
                await emit(
                  "max-certs-response",
                  selectedSerials.length > 0 ? selectedSerials : null,
                );
                setCerts(null);
                setChooseCertsOpen(false);
              }}
            >
              {t("apple_id.continue")}
            </button>
            <button
              type="button"
              className="action-button"
              onClick={async () => {
                await emit("max-certs-response", null);
                setCerts(null);
                setChooseCertsOpen(false);
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
