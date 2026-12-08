import React, { useEffect, useState } from "react";
import { Lock, Link2, CheckCircle2, AlertCircle } from "lucide-react";

async function adminRequest({ method = "POST", body = null, token = "" } = {}) {
  const headers = {};
  if (method === "POST") {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const resp = await fetch("/api/admin", {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body || {}) : undefined,
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || `Request failed (${resp.status}).`);
  }
  return data;
}

export default function AppsScriptSetupPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [token, setToken] = useState("");
  const [statusInfo, setStatusInfo] = useState({
    loading: false,
    authMode: "unclaimed",
    configured: false,
    source: "none",
  });

  const [passcode, setPasscode] = useState("");
  const [confirmPasscode, setConfirmPasscode] = useState("");
  const [appsScriptUrl, setAppsScriptUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error' | 'info', text: string }

  const refreshStatus = async (activeToken = token) => {
    setStatusInfo((prev) => ({ ...prev, loading: true }));
    try {
      const res = await adminRequest({ method: "GET", token: activeToken });
      setStatusInfo({
        loading: false,
        authMode: res.authMode || "unclaimed",
        configured: Boolean(res.configured),
        source: res.source || "none",
      });
      if (!res.authenticated && activeToken) {
        setToken("");
      }
    } catch {
      setStatusInfo((prev) => ({ ...prev, loading: false }));
    }
  };

  useEffect(() => {
    if (isOpen) {
      refreshStatus();
    }
  }, [isOpen]);

  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    window.addEventListener("open-apps-script-setup", handleOpen);
    return () => window.removeEventListener("open-apps-script-setup", handleOpen);
  }, []);

  const handleClaim = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (passcode.trim().length < 6) {
      setFeedback({ type: "error", text: "Passcode must be at least 6 characters." });
      return;
    }
    if (passcode !== confirmPasscode) {
      setFeedback({ type: "error", text: "Passcodes do not match." });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminRequest({
        body: { action: "claim", passcode: passcode.trim() },
      });
      setToken(res.token || "");
      setPasscode("");
      setConfirmPasscode("");
      setStatusInfo((prev) => ({
        ...prev,
        authMode: res.authMode || "claimed",
        configured: Boolean(res.configured),
        source: res.source || "none",
      }));
      setFeedback({
        type: "success",
        text: "Owner passcode saved. You can now paste your Google Apps Script /exec URL below.",
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (busy || !passcode) return;

    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminRequest({
        body: { action: "login", passcode },
      });
      const unlockedToken = res.token || "";
      setToken(unlockedToken);
      setPasscode("");
      setStatusInfo((prev) => ({
        ...prev,
        authMode: res.authMode || prev.authMode,
        configured: Boolean(res.configured),
        source: res.source || "none",
      }));
      if (res.configured && unlockedToken) {
        const check = await adminRequest({
          token: unlockedToken,
          body: { action: "test_connection" },
        }).catch(() => null);
        const health = check?.health;
        if (health) {
          setFeedback({
            type: health.reachable && health.sheetConfigured ? "success" : "error",
            text: health.detail,
          });
        } else {
          setFeedback({
            type: "info",
            text: "Unlocked. Paste your deployed /exec Web App URL to save and test it.",
          });
        }
      } else {
        setFeedback({
          type: "info",
          text: "Unlocked. Paste your deployed /exec Web App URL to save and test it.",
        });
      }
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndTest = async (e) => {
    e.preventDefault();
    if (busy || !appsScriptUrl.trim()) return;

    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminRequest({
        token,
        body: { action: "save_url", url: appsScriptUrl.trim() },
      });
      setAppsScriptUrl("");
      setStatusInfo((prev) => ({
        ...prev,
        configured: Boolean(res.configured),
        source: res.source || "saved",
      }));

      const health = res.health;
      if (health?.reachable && health?.sheetConfigured) {
        setFeedback({ type: "success", text: health.detail });
      } else {
        setFeedback({
          type: "error",
          text: `URL saved on server, but live check reported: ${health?.detail || "Not reachable yet."}`,
        });
      }
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleTestExisting = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminRequest({
        token,
        body: { action: "test_connection" },
      });
      const health = res.health;
      setFeedback({
        type: health?.reachable && health?.sheetConfigured ? "success" : "error",
        text: health?.detail || "Connection check completed.",
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleClearSaved = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminRequest({
        token,
        body: { action: "clear_url" },
      });
      setStatusInfo((prev) => ({
        ...prev,
        configured: Boolean(res.configured),
        source: res.source || "none",
      }));
      setFeedback({
        type: "info",
        text: res.configured
          ? "Saved URL removed. Reverted to server environment secret."
          : "Saved URL removed.",
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-8" data-story-extra>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="ai-btn-sm"
        aria-expanded={isOpen}
        aria-controls="apps-script-setup-panel"
      >
        <Link2 size={13} aria-hidden="true" />
        {isOpen ? "Hide Apps Script URL Setup" : "Owner Setup: Paste Apps Script URL ↗"}
      </button>

      {isOpen && (
        <div
          id="apps-script-setup-panel"
          className="contact-result-card !mt-4 max-w-[940px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-offwhite flex items-center gap-2">
              <Lock size={14} className="text-lavender-electric" aria-hidden="true" />
              Google Apps Script Web App Connection
            </h3>
            <span className="text-xs text-secondary">
              Status:{" "}
              <strong className={statusInfo.configured ? "text-emerald-400" : "text-amber-300"}>
                {statusInfo.loading
                  ? "Checking..."
                  : statusInfo.configured
                  ? `Configured (${statusInfo.source === "saved" ? "Owner URL" : "Env Secret"})`
                  : "Not configured"}
              </strong>
            </span>
          </div>

          <p className="text-xs text-secondary mb-4 leading-relaxed">
            Paste your deployed Google Apps Script <code>/exec</code> Web App URL here so the
            server stores it securely (never exposed in browser code). Make sure you ran{" "}
            <code>authorizeAndTestSetup</code> and deployed with <strong>Execute as: Me</strong> and{" "}
            <strong>Who has access: Anyone</strong>.
          </p>

          {!token ? (
            statusInfo.authMode === "unclaimed" ? (
              <form onSubmit={handleClaim} className="contact-form">
                <p className="text-xs text-lavender-electric mb-3">
                  First-time owner setup: create a passcode to protect your endpoint URL.
                </p>
                <div className="contact-form-grid">
                  <label htmlFor="admin-claim-pass">
                    Create owner passcode (min 6 chars)
                    <input
                      id="admin-claim-pass"
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      placeholder="Enter new owner passcode"
                      disabled={busy}
                    />
                  </label>
                  <label htmlFor="admin-claim-confirm">
                    Confirm owner passcode
                    <input
                      id="admin-claim-confirm"
                      type="password"
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      placeholder="Re-enter passcode"
                      disabled={busy}
                    />
                  </label>
                </div>
                <button type="submit" className="ai-btn-sm primary" disabled={busy}>
                  {busy ? "Saving..." : "Set Passcode & Continue ↗"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="contact-form">
                <label htmlFor="admin-login-pass">
                  Enter owner passcode to update Apps Script URL
                  <input
                    id="admin-login-pass"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    autoComplete="current-password"
                    required
                    placeholder="Owner passcode"
                    disabled={busy}
                  />
                </label>
                <button type="submit" className="ai-btn-sm primary" disabled={busy}>
                  {busy ? "Verifying..." : "Unlock Setup ↗"}
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handleSaveAndTest} className="contact-form">
              <label htmlFor="apps-script-exec-url">
                Google Apps Script Web App URL (/exec)
                <input
                  id="apps-script-exec-url"
                  type="url"
                  value={appsScriptUrl}
                  onChange={(e) => setAppsScriptUrl(e.target.value)}
                  autoComplete="off"
                  required
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  disabled={busy}
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button type="submit" className="ai-btn-sm primary" disabled={busy}>
                  {busy ? "Saving & Testing..." : "Save & Test URL ↗"}
                </button>
                {statusInfo.configured && (
                  <button
                    type="button"
                    onClick={handleTestExisting}
                    className="ai-btn-sm"
                    disabled={busy}
                  >
                    Test Current Connection
                  </button>
                )}
                {statusInfo.source === "saved" && (
                  <button
                    type="button"
                    onClick={handleClearSaved}
                    className="ai-btn-sm"
                    disabled={busy}
                  >
                    Reset Saved URL
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setToken("");
                    setAppsScriptUrl("");
                    setFeedback(null);
                  }}
                  className="ai-btn-sm"
                >
                  Lock
                </button>
              </div>
            </form>
          )}

          {feedback && (
            <div
              role="status"
              className={`mt-4 flex items-start gap-2 text-xs leading-relaxed ${
                feedback.type === "success"
                  ? "text-emerald-300"
                  : feedback.type === "error"
                  ? "text-red-300"
                  : "text-secondary"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
