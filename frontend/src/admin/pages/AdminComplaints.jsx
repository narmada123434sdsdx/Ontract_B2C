import React, { useCallback, useEffect, useState } from "react";
import api from "../adminApi";
import "../styles/admin-complaints.css";

const labels = {
  OPEN: "Awaiting admin review",
  SENT_TO_CONTRACTOR: "Correction requested",
  CORRECTION_SUBMITTED: "Awaiting customer review",
  CLOSED: "Closed by customer",
};

export default function AdminComplaints() {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setRows(await api("admin/complaints/"));
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => {
    load();
    const handlePortalChange = () => { void load(); };
    window.addEventListener("ontract:portal-data-changed", handlePortalChange);
    return () => window.removeEventListener("ontract:portal-data-changed", handlePortalChange);
  }, [load]);

  async function requestCorrection(row) {
    const note = window.prompt("Tell the contractor exactly what must be corrected:");
    if (note === null || !note.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api(`admin/complaints/${row.id}/action/`, { admin_note: note.trim() });
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ad-panel">
      <div className="ad-panel-title">
        <div><h2>Customer work complaints</h2><p>Review evidence and send correction instructions to the assigned contractor.</p></div>
        <button type="button" disabled={busy} onClick={load}>Refresh</button>
      </div>
      {error && <p className="ad-error" role="alert">{error}</p>}
      {!rows.length && !error && <p className="ad-empty">No customer complaints.</p>}
      <div className="ac-complaint-list">
        {rows.map((row) => (
          <article className="ac-complaint-card" key={row.id}>
            <header>
              <div><b>{row.booking_reference} · {row.service_name}</b><small>{row.customer_name} ({row.customer_email}) · Contractor: {row.contractor_name}</small></div>
              <span className="ad-status">{labels[row.status] || row.status}</span>
            </header>
            <p className="ac-complaint-description">{row.description}</p>
            {row.admin_note && <p><b>Instructions sent:</b> {row.admin_note}</p>}
            {row.photos.length > 0 && <div className="ac-complaint-photos">{row.photos.map((photo, index) => <a key={photo} href={photo} target="_blank" rel="noreferrer"><img src={photo} alt={`Complaint evidence ${index + 1}`} /></a>)}</div>}
            {row.status === "OPEN" && <button type="button" className="ad-primary" disabled={busy} onClick={() => requestCorrection(row)}>Request contractor correction</button>}
            {row.status === "CORRECTION_SUBMITTED" && <small>Customer must accept the correction before payment can continue.</small>}
            {row.status === "SENT_TO_CONTRACTOR" && <small>Waiting for the contractor to mark the correction complete.</small>}
          </article>
        ))}
      </div>
    </div>
  );
}
