import React, { useState } from "react";
import "../styles/service-address.css";

export default function ServiceAddress({ saved, busy }) {
  const [different, setDifferent] = useState(false);
  const [draft, setDraft] = useState("");
  const useSaved = saved && !different;

  return (
    <fieldset className="service-address" disabled={busy}>
      <legend>Service address</legend>
      {saved && (
        <>
          <label className="address-option">
            <input type="radio" name="addressChoice" value="saved"
              checked={!different} onChange={() => setDifferent(false)} />
            <span>Use saved address<small>{saved}</small></span>
          </label>
          <label className="address-option">
            <input type="radio" name="addressChoice" value="different"
              checked={different} onChange={() => setDifferent(true)} />
            <span>Use a different address</span>
          </label>
        </>
      )}
      {useSaved ? (
        <input type="hidden" name="address" value={saved} />
      ) : (
        <label>
          {saved ? "Address for this booking only" : "Full address"}
          <textarea name="address" autoComplete="street-address" required
            minLength={10} maxLength={300} rows={3} value={draft}
            onChange={event => setDraft(event.target.value)}
            placeholder="House, street, city, PIN" />
        </label>
      )}
    </fieldset>
  );
}
