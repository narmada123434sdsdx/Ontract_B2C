import React, { useEffect, useState } from "react";

export default function OtpVerification({
  challenge,
  verify,
  resend,
  cancel,
  error,
  busy,
  className = "",
}) {
  const [seconds, setSeconds] = useState(challenge?.resendIn || 0);

  useEffect(() => {
    setSeconds(challenge?.resendIn || 0);
  }, [challenge]);

  useEffect(() => {
    if (!seconds) return undefined;
    const timer = window.setInterval(() => {
      setSeconds((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [seconds > 0]);

  return (
    <div className={`otp-verification ${className}`}>
      <div className="otp-icon" aria-hidden="true">✉</div>
      <div className="section-label">TWO-STEP VERIFICATION</div>
      <h2>Enter verification code</h2>
      <p className="muted">
        {challenge?.detail}{" "}
        {challenge?.emailSent && <>Check the inbox and spam folder for <strong>{challenge?.maskedEmail}</strong>.</>}
        {!challenge?.emailSent && <>Address: <strong>{challenge?.maskedEmail}</strong>.</>}
      </p>
      <form onSubmit={verify}>
        <input
          className="otp-code"
          name="otp"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={challenge?.otpLength || 6}
          required
          autoFocus
          aria-label="One-time verification code"
        />
        {error && <div className="ad-error" role="alert">{error}</div>}
        <button className="primary ad-primary" disabled={busy}>
          {busy ? "Please wait…" : "Verify and continue"}
        </button>
      </form>
      <div className="otp-actions">
        <button type="button" disabled={busy || seconds > 0} onClick={resend}>
          {seconds > 0 ? `Resend code in ${seconds}s` : "Resend code"}
        </button>
        <button type="button" disabled={busy} onClick={cancel}>
          Use another account
        </button>
      </div>
    </div>
  );
}
