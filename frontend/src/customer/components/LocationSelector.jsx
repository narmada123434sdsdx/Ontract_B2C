import React, { useId, useState } from "react";

export default function LocationSelector({ location = "", onLocationChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const inputId = useId();
  const panelId = useId();

  function openSelector() {
    setDraft(location);
    setIsOpen(true);
  }

  function handleSubmit(event) {
    event.preventDefault();

    const nextLocation = draft.trim();

    if (!nextLocation) return;

    onLocationChange(nextLocation);
    setIsOpen(false);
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
          <small>Your location</small>
          <strong>{location || "Select location"}</strong>
        </span>

        <span aria-hidden="true">⌄</span>
      </button>

      {isOpen && (
        <div id={panelId} className="oc-location-panel">
          <div className="oc-location-heading">
            <h3>Choose your location</h3>

            <button
              type="button"
              aria-label="Close location selector"
              onClick={() => setIsOpen(false)}
            >
              ×
            </button>
          </div>

          <p>Enter your city or locality.</p>

          <form onSubmit={handleSubmit}>
            <label htmlFor={inputId}>City or locality</label>

            <input
              id={inputId}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Enter your location"
              maxLength={100}
              required
              autoFocus
            />

            <button type="submit" className="primary" disabled={!draft.trim()}>
              Confirm location
            </button>
          </form>

          <small>Service availability will be confirmed during booking.</small>
        </div>
      )}
    </div>
  );
}
