import React, { useEffect, useRef, useState } from "react";
import "../styles/service-address.css";
import "../styles/customer-booking-experience.css";

const clean = value => typeof value === "string" ? value.trim() : "";

function combineAddress({ house, area, landmark }) {
  return [clean(house), clean(area), clean(landmark) && "Landmark: " + clean(landmark)]
    .filter(Boolean).join(", ");
}

function AddressEditor({ value, onChange, heading, requireHouse = false, busy }) {
  const areaRef = useRef(null);
  const houseRef = useRef(null);
  const fullAddress = combineAddress(value);

  useEffect(() => {
    areaRef.current?.setCustomValidity(
      !clean(value.area) ? "Enter the street, locality and city." :
      fullAddress.length < 10 ? "Enter a complete service address (at least 10 characters)." :
      fullAddress.length > 300 ? "Keep the complete address within 300 characters." : ""
    );
    houseRef.current?.setCustomValidity(
      requireHouse && !clean(value.house) ? "Enter your house, flat or building number." : ""
    );
  }, [value.area, value.house, fullAddress, requireHouse]);

  return (
    <div className="oc-be-address">
      <label>
        House / flat / building {requireHouse ? "*" : "(if not already included)"}
        <input ref={houseRef} value={value.house} autoComplete="address-line2"
          maxLength={100} required={requireHouse} disabled={busy}
          placeholder="Flat number, house or building name"
          onChange={event => onChange({ house: event.target.value })} />
      </label>
      <label>
        {heading}
        <textarea ref={areaRef} autoComplete="street-address" required
          maxLength={300} rows={3} value={value.area} disabled={busy}
          onChange={event => onChange({ area: event.target.value })}
          placeholder="House, street, area, city, PIN" />
      </label>
      <label>
        Nearby landmark (optional)
        <input value={value.landmark} maxLength={80} disabled={busy}
          placeholder="Apartment entrance, shop or nearby landmark"
          onChange={event => onChange({ landmark: event.target.value })} />
      </label>
      {/* Keep the existing booking API contract: exactly one address field. */}
      <input type="hidden" name="address" value={fullAddress} />
      <small className={fullAddress.length > 300 ? "oc-be-address-error" : "oc-be-muted"}>
        {fullAddress.length > 300
          ? "Complete address exceeds 300 characters."
          : "Confirm the exact service address before booking. " + fullAddress.length + "/300 characters."}
      </small>
    </div>
  );
}

export default function ServiceAddress({ saved, busy, location }) {
  const selectedArea = clean(location?.label);
  const selectedSource = location?.source;
  const savedAddress = clean(saved);
  const [choice, setChoice] = useState(null);
  const [selectedDraft, setSelectedDraft] = useState(null);
  const [differentDraft, setDifferentDraft] = useState({ house: "", area: "", landmark: "" });

  // Until the customer edits or picks an option, the navbar selection takes
  // priority; keep the account's saved address as a separate selectable option.
  const hasSelected = Boolean(selectedArea || selectedDraft?.area);
  const defaultChoice = hasSelected ? "selected" : savedAddress ? "saved" : "different";
  const active = choice === "selected" && !hasSelected ||
    choice === "saved" && !savedAddress ? defaultChoice : choice || defaultChoice;

  // The first input edit snapshots the address so periodic GPS updates never
  // move an in-progress checkout to a different street or building.
  const selectedValue = selectedDraft || {
    house: "", area: selectedArea, landmark: "", originalArea: selectedArea,
    source: selectedSource,
  };
  const locationChanged = Boolean(selectedArea && selectedDraft && (
    selectedArea !== selectedDraft.originalArea || selectedSource !== selectedDraft.source
  ));

  function updateSelected(changes) {
    setChoice("selected");
    setSelectedDraft(old => ({
      ...(old || {
        house: "", area: selectedArea, landmark: "",
        originalArea: selectedArea, source: selectedSource,
      }),
      ...changes,
    }));
  }

  function adoptLatest() {
    if (!selectedArea) return;
    // Do not reuse a house number/landmark belonging to another location.
    setChoice("selected");
    setSelectedDraft(null);
  }

  return (
    <fieldset className="service-address" disabled={busy}>
      <legend>Service address</legend>
      {(hasSelected || savedAddress) && (
        <>
          {hasSelected && (
            <label className="address-option">
              <input type="radio" name="addressChoice" value="selected"
                checked={active === "selected"} onChange={() => setChoice("selected")} />
              <span>Use selected location
                <small>{selectedArea || selectedDraft?.originalArea}</small>
              </span>
            </label>
          )}
          {savedAddress && (
            <label className="address-option">
              <input type="radio" name="addressChoice" value="saved"
                checked={active === "saved"} onChange={() => setChoice("saved")} />
              <span>Use saved address<small>{savedAddress}</small></span>
            </label>
          )}
          <label className="address-option">
            <input type="radio" name="addressChoice" value="different"
              checked={active === "different"} onChange={() => setChoice("different")} />
            <span>Use a different address</span>
          </label>
        </>
      )}
      {active === "saved" ? (
        <input type="hidden" name="address" value={savedAddress} />
      ) : active === "selected" ? (
        <>
          {locationChanged && (
            <div className="oc-be-address-source">
              <div>
                <strong>Your selected location has changed</strong>
                <small>Your entered service address is preserved. Use the latest location to start a new address.</small>
              </div>
              <button type="button" className="oc-be-link" disabled={busy}
                onClick={adoptLatest}>Use latest</button>
            </div>
          )}
          {selectedValue.source === "device" && (
            <small className="oc-be-muted">
              {location?.restored && !selectedDraft
                ? "Last detected area. Confirm the complete address before booking."
                : "Device location is an estimate. Enter the exact house, flat or building."}
            </small>
          )}
          <AddressEditor key="selected" value={selectedValue} onChange={updateSelected}
            heading="Street, area, city and PIN *"
            requireHouse={selectedValue.source === "device"} busy={busy} />
        </>
      ) : (
        <AddressEditor key="different" value={differentDraft}
          onChange={changes => {
            setChoice("different");
            setDifferentDraft(old => ({ ...old, ...changes }));
          }}
          heading={savedAddress ? "Address for this booking only *" : "Full address *"}
          busy={busy} />
      )}
    </fieldset>
  );
}
