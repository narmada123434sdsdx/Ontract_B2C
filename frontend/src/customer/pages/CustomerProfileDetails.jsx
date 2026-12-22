import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const salutations = ["", "Mr.", "Ms.", "Mrs.", "Mx.", "Dr."];

function formFrom(profile) {
  return {
    name: profile?.name || "",
    title: profile?.title || "",
    email: profile?.email || (profile?.username?.includes("@") ? profile.username : ""),
    phone: (profile?.phone || "").replace(/^\+91\s*/, ""),
    date_of_birth: profile?.date_of_birth || "",
    anniversary: profile?.anniversary || "",
  };
}

function todayInIndia() {
  // ISO-formatted local calendar date; avoid UTC date shifting in IST.
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day");
}

function VerificationDialog({ challenge, otp, setOtp, error, busy, resendIn, expiresIn, onVerify, onResend, onClose }) {
  const dialog = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    input.current?.focus();
    function trap(event) {
      if (event.key !== "Tab") return;
      const controls = [...(dialog.current?.querySelectorAll("button:not(:disabled), input:not(:disabled)") || [])];
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    }
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      document.body.style.overflow = overflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    if (!busy) input.current?.focus();
  }, [challenge.challenge_id, busy]);

  return createPortal(
    <div className="oc-pf-otp-overlay" onKeyDown={(event) => {
      if (event.key === "Escape" && !busy) onClose();
    }}>
      <section className="oc-pf-otp-dialog" ref={dialog} role="dialog" aria-modal="true"
        aria-labelledby="oc-pf-otp-title" aria-describedby="oc-pf-otp-description">
        <button className="oc-pf-otp-close" type="button" disabled={busy}
          aria-label="Close email verification" onClick={onClose}>×</button>
        <div className="oc-pf-otp-symbol" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>
          </svg>
        </div>
        <h2 id="oc-pf-otp-title">Verify your email</h2>
        <p id="oc-pf-otp-description">Enter the six-digit verification code sent to <strong>{challenge.email}</strong>.</p>
        <form onSubmit={onVerify} className="oc-pf-otp-form">
          <label htmlFor="oc-pf-otp-code">Verification code</label>
          <input ref={input} id="oc-pf-otp-code" autoComplete="one-time-code" inputMode="numeric"
            pattern="[0-9]{6}" maxLength={6} required value={otp} disabled={busy}
            onChange={(event) => setOtp(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
            placeholder="000000" aria-invalid={Boolean(error)} />
          {error && <p role="alert" className="oc-pf-otp-error">{error}</p>}
          <button className="oc-pf-otp-verify" type="submit" disabled={busy || otp.length !== 6 || expiresIn === 0}>
            {busy ? "Please wait…" : "Verify & save"}
          </button>
        </form>
        <div className="oc-pf-otp-timing">
          <span>{expiresIn > 0 ? "Code expires in " + Math.floor(expiresIn / 60) + ":" + String(expiresIn % 60).padStart(2, "0") : "Code expired"}</span>
          <button type="button" disabled={busy || resendIn > 0} onClick={onResend}>
            {resendIn > 0 ? "Resend in " + resendIn + "s" : "Resend OTP"}
          </button>
        </div>
      </section>
    </div>, document.body
  );
}

export default function CustomerProfileDetails({
  profile, loadState, loadError, onRetry, profileApi, onSaved,
}) {
  const [form, setForm] = useState(() => formFrom(profile));
  const [saving, setSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [clock, setClock] = useState(Date.now);
  const pending = useRef(null);
  const [error, setError] = useState("");
  const errorRef = useRef(null);
  const active = useRef(true);
  const lock = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    setForm(formFrom(profile));
    setCurrentPassword("");
    setChallenge(null);
    pending.current = null;
  }, [profile]);

  useEffect(() => {
    if (!challenge) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
  }, [error]);

  const originalEmail = String(profile?.email || profile?.username || "").trim().toLowerCase();
  const originalUsername = String(profile?.username || originalEmail).trim().toLowerCase();
  const enteredEmail = form.email.trim().toLowerCase();
  const changingEmail = enteredEmail !== originalEmail || enteredEmail !== originalUsername;
  const resendIn = challenge ? Math.max(0, Math.ceil((challenge.resendAt - clock) / 1000)) : 0;
  const expiresIn = challenge ? Math.max(0, Math.ceil((challenge.expiresAt - clock) / 1000)) : 0;

  function acceptChallenge(result, value) {
    if (!result?.challenge_id || result.email !== value.email) throw new Error("Unexpected verification response. Please try again.");
    const now = Date.now();
    setClock(now);
    setChallenge({
      ...result,
      resendAt: now + Number(result.resend_in || 0) * 1000,
      expiresAt: now + Number(result.expires_in || 0) * 1000,
    });
    setOtp("");
    setOtpError("");
  }

  function closeVerification() {
    if (lock.current) return;
    setChallenge(null);
    setOtp("");
    setOtpError("");
    pending.current = null;
  }

  async function verify(event) {
    event.preventDefault();
    if (lock.current || !challenge || !pending.current || otp.length !== 6 || expiresIn === 0) return;
    lock.current = true;
    setSaving(true);
    setOtpError("");
    try {
      const result = await profileApi("profile/", {
        action: "verify", profile: pending.current, challenge_id: challenge.challenge_id, otp,
      });
      if (!result?.user || result.user.id !== profile.id) throw new Error("Unexpected profile response. Please reload and try again.");
      if (active.current) {
        setChallenge(null);
        pending.current = null;
        onSaved(result.user, result.warning);
      }
    } catch (requestError) {
      if (active.current) setOtpError(requestError.message || "Could not verify the code.");
    } finally {
      lock.current = false;
      if (active.current) setSaving(false);
    }
  }

  async function resend() {
    if (lock.current || !challenge || !pending.current || resendIn > 0) return;
    lock.current = true;
    setSaving(true);
    setOtpError("");
    try {
      const result = await profileApi("profile/", {
        action: "resend", profile: pending.current, challenge_id: challenge.challenge_id,
      });
      if (active.current) acceptChallenge(result, pending.current);
    } catch (requestError) {
      if (active.current) setOtpError(requestError.message || "Unable to resend the code. Try again.");
    } finally {
      lock.current = false;
      if (active.current) setSaving(false);
    }
  }

  function setField(key, value) {
    setForm((old) => ({ ...old, [key]: value }));
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (lock.current || saving || challenge || loadState !== "ready" || !profileApi) return;

    const value = {
      name: form.name.trim(),
      email: enteredEmail,
      title: form.title,
      phone: form.phone.trim(),
      date_of_birth: form.date_of_birth || null,
      anniversary: form.anniversary || null,
    };
    if (!value.name) { setError("Please enter your full name."); return; }
    if (!value.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.email)) { setError("Enter a valid email address."); return; }
    if (changingEmail && !currentPassword) { setError("Confirm your current password to change your login email."); return; }
    if (value.phone && !/^[6-9][0-9]{9}$/.test(value.phone)) {
      setError("Enter a valid 10-digit mobile number."); return;
    }
    const today = todayInIndia();
    if ((value.date_of_birth && value.date_of_birth > today) || (value.anniversary && value.anniversary > today)) {
      setError("Dates cannot be in the future."); return;
    }
    if (value.date_of_birth && value.anniversary && value.anniversary < value.date_of_birth) {
      setError("Anniversary cannot be before the birth date."); return;
    }
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await profileApi("profile/", {
        action: "start", profile: value,
        ...(changingEmail ? { current_password: currentPassword } : {}),
      });
      if (active.current) {
        pending.current = value;
        acceptChallenge(result, value);
        setCurrentPassword("");
      }
    } catch (requestError) {
      if (active.current) setError(requestError.message || "Unable to save profile. Please try again.");
    } finally {
      lock.current = false;
      if (active.current) setSaving(false);
    }
  }

  const disabled = saving || Boolean(challenge) || loadState !== "ready" || !profileApi;
  return (
    <>
    <form className="oc-pf-edit-form" onSubmit={submit}>
      {loadState === "loading" && <p className="oc-pf-note" role="status">Loading profile details…</p>}
      {loadState === "error" && (
        <div className="oc-pf-form-alert" role="alert">
          <p>{loadError || "Profile details could not be loaded."}</p>
          <button type="button" className="oc-pf-secondary" onClick={onRetry}>Try again</button>
        </div>
      )}

      <div className="oc-pf-form-field">
        <label htmlFor="oc-profile-name">Full name <span aria-hidden="true">*</span></label>
        <div className="oc-pf-name-fields">
          <select aria-label="Title (optional)" value={form.title} onChange={(e) => setField("title", e.target.value)} disabled={disabled}>
            {salutations.map((title) => <option key={title} value={title}>{title || "Title"}</option>)}
          </select>
          <input id="oc-profile-name" name="name" autoComplete="name" value={form.name}
            onChange={(e) => setField("name", e.target.value)} maxLength={150} required disabled={disabled}
            placeholder="Enter your name" />
        </div>
      </div>

      <div className="oc-pf-form-field">
        <label htmlFor="oc-profile-email">Email address</label>
        <input id="oc-profile-email" type="email" autoComplete="email" value={form.email}
          onChange={(e) => setField("email", e.target.value)} disabled={disabled} maxLength={150}
          required aria-describedby="oc-profile-email-help" />
        <small id="oc-profile-email-help">{changingEmail
          ? "This will become your sign-in email after verification."
          : "A verification code will be sent to this email."}</small>
      </div>

      {changingEmail && (
        <div className="oc-pf-form-field">
          <label htmlFor="oc-profile-current-password">Current account password <span aria-hidden="true">*</span></label>
          <input id="oc-profile-current-password" type="password" autoComplete="current-password"
            value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)}
            required disabled={disabled} maxLength={1024} placeholder="Confirm current password" />
          <small>Required to protect your account when changing the login email.</small>
        </div>
      )}

      <div className="oc-pf-form-field">
        <label htmlFor="oc-profile-phone">Phone number <small>(optional · contact only)</small></label>
        <div className="oc-pf-phone-fields">
          <span className="oc-pf-phone-prefix" aria-label="India country code">+91</span>
          <input id="oc-profile-phone" type="tel" inputMode="numeric" autoComplete="tel-national"
            value={form.phone} onChange={(e) => setField("phone", e.target.value.replace(/[^0-9]/g, ""))}
            maxLength={10} disabled={disabled} placeholder="10-digit mobile number" />
        </div>
      </div>

      <div className="oc-pf-form-dates">
        <div className="oc-pf-form-field">
          <label htmlFor="oc-profile-birth">Date of birth <small>(optional)</small></label>
          <input id="oc-profile-birth" type="date" autoComplete="bday" value={form.date_of_birth}
            max={todayInIndia()} onChange={(e) => setField("date_of_birth", e.target.value)} disabled={disabled} />
        </div>
        <div className="oc-pf-form-field">
          <label htmlFor="oc-profile-anniversary">Anniversary <small>(optional)</small></label>
          <input id="oc-profile-anniversary" type="date" value={form.anniversary} max={todayInIndia()}
            onChange={(e) => setField("anniversary", e.target.value)} disabled={disabled} />
        </div>
      </div>
      {error && <p ref={errorRef} className="oc-pf-form-alert" role="alert">{error}</p>}
      <div className="oc-pf-edit-actions">
        <button type="submit" className="oc-pf-primary" disabled={disabled}>{saving ? "Please wait…" : "Complete"}</button>
      </div>
    </form>
    {challenge && <VerificationDialog challenge={challenge} otp={otp} setOtp={(value) => { setOtp(value); setOtpError(""); }}
      error={otpError} busy={saving} resendIn={resendIn} expiresIn={expiresIn}
      onVerify={verify} onResend={resend} onClose={closeVerification} />}
    </>
  );
}
