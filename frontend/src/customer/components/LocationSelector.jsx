import React, { useId, useState } from "react";

export default function LocationSelector({ location = "", onLocationChange, disabled, onSignIn }) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const inputId = useId();
  const panelId = useId();

  function openSelector() {
    setError("");
    setDraft(location);
    setIsOpen(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const nextLocation = draft.trim();

    if (disabled || nextLocation.length < 10) return;
    setError("");
    if (onSignIn) return onSignIn();

    try {
      await onLocationChange(nextLocation);
      setIsOpen(false);
    } catch (err) {
      setError(err.message || "Unable to save your address. Please try again.");
    }
  }

  return (
    <div
      className="oc-location"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setIsOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="oc-location-trigger"
        disabled={disabled}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => {
          if (isOpen) {
            setIsOpen(false);
          } else {
            openSelector();
          }
        }}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="2.5" />
        </svg>

        <span className="oc-location-text">
          <small>Service address</small>
          <strong>{location || "Add address"}</strong>
        </span>

        <span aria-hidden="true">⌄</span>
      </button>

      {isOpen && (
        <div id={panelId} className="oc-location-panel">
          <div className="oc-location-heading">
            <h3>Save your address</h3>

            <button
              type="button"
              aria-label="Close location selector"
              onClick={() => setIsOpen(false)}
            >
              ×
            </button>
          </div>

          <p>Use this address for future bookings.</p>

          <form onSubmit={handleSubmit}>
            <label htmlFor={inputId}>Full service address</label>

            <textarea
              rows={3}
              disabled={disabled}
              autoComplete="street-address"
              id={inputId}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="House, street, city, PIN"
              minLength={10}
              maxLength={300}
              required
              autoFocus
            />

            <button type="submit" className="primary" disabled={disabled || draft.trim().length < 10}>
              {disabled && !onSignIn ? "Saving..." : "Save address"}
            </button>
          </form>

          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
