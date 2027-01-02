import React, { useEffect, useState } from "react";
import api from "../contractorApi";

const bankStatus = status => ({
  NOT_LINKED: "Not submitted",
  ONBOARDING: "Submission processing",
  VERIFICATION_PENDING: "Razorpay verification pending",
  NEEDS_CLARIFICATION: "Razorpay needs clarification",
  ACTIVATED: "Verified by Razorpay",
  ADMIN_REJECTED: "Rejected by Ontract admin",
})[status] || status || "Not submitted";

export default function ContractorProfile({ onRefresh }) {
  const [tab, setTab] = useState("PROFILE");
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [bank, setBank] = useState({ beneficiary_name: "", account_number: "", ifsc: "", terms_accepted: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function load() {
    try {
      const data = await api("contractor/profile/");
      setProfile(data);
      setForm({ name: data.pending_name || data.name || "", phone: data.pending_phone || data.phone || "" });
    } catch (e) { setError(e.message); }
  }

  async function refreshAll(silent = false) {
    await load();
    await onRefresh?.(silent);
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const handlePortalChange = () => { void refreshAll(true); };
    window.addEventListener("ontract:contractor-profile-changed", handlePortalChange);
    return () => window.removeEventListener("ontract:contractor-profile-changed", handlePortalChange);
  }, []);

  async function saveProfile(event) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      const data = await api("contractor/profile/", form);
      setProfile(data); setForm({ name: data.pending_name || data.name || "", phone: data.pending_phone || data.phone || "" }); setSuccess("Profile changes submitted for admin approval. Your current approved profile remains active until review.");
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function submitBank(event) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      const result = await api("contractor/bank-details/", { ...bank, ifsc: bank.ifsc.toUpperCase() });
      setProfile(current => ({ ...current, bank_status: result.status, bank_last4: result.bank_last4, bank_ifsc: result.bank_ifsc, admin_approved: false }));
      setBank(current => ({ ...current, account_number: "" }));
      setSuccess(result.detail);
      await onRefresh?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const submitted = profile?.bank_status && profile.bank_status !== "NOT_LINKED" && !(profile.bank_status === "ONBOARDING" && !profile.bank_last4);
  return (
    <div className="ad-content contractor-profile-page">
      <div className="ad-heading"><div><div className="ad-nav-label">SERVICE PARTNER</div><h1>Profile &amp; payout setup</h1><p>Manage your contact information and secure payout onboarding.</p></div><button onClick={refreshAll} disabled={busy}>Refresh</button></div>
      {profile?.mock_mode && <div className="ad-notice"><b>Mock, no real money</b><p>This development setup stores a simulated account reference and does not contact Razorpay or move funds.</p></div>}
      <div className="contractor-profile-tabs"><button className={tab === "PROFILE" ? "active" : ""} onClick={() => setTab("PROFILE")}>Personal profile</button><button className={tab === "BANK" ? "active" : ""} onClick={() => setTab("BANK")}>Bank details</button></div>
      {profile?.profile_status === "PENDING" && <div className="ad-notice"><b>Profile changes are awaiting admin approval.</b><p>Job actions are paused until review. Your existing jobs and Finance history remain visible. Bank setup review affects payout availability only.</p></div>}
      {profile?.bank_status === "NOT_LINKED" && <div className="ad-notice"><b>Payout setup is incomplete.</b><p>You can continue working and view Finance. Admin payouts remain unavailable until Razorpay linked-account setup is approved and verified.</p></div>}
      {error && <p className="ad-error">{error}</p>}{success && <p className="contractor-profile-success">{success}</p>}
      {tab === "PROFILE" ? (
        <form className="ad-panel contractor-profile-form" onSubmit={saveProfile}>
          <h2>Personal information</h2><label>Full name<input required maxLength={150} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/>{profile?.profile_status === "PENDING" && <small>Pending admin review: {profile.pending_name} · {profile.pending_phone}</small>}</label>
          <label>Email<input value={profile?.email || ""} readOnly/><small>Contact support if your login email needs to change.</small></label>
          <label>Phone<input required maxLength={15} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}/></label>
          <button className="ad-primary" disabled={busy}>Save profile</button>
        </form>
      ) : (
        <div className="ad-panel contractor-profile-form">
          <h2>{profile?.mock_mode ? "Mock payout account" : "Razorpay bank account"}</h2>
          <div className="contractor-bank-status"><span>Onboarding status</span><b>{bankStatus(profile?.bank_status)}</b>{profile?.bank_last4 && <small>Account ending {profile.bank_last4} · {profile.bank_ifsc}</small>}<small>{profile?.admin_approved ? "Approved by Ontract admin" : "Waiting for Ontract admin approval"}</small></div>
          {submitted ? <div className="contractor-bank-pending"><b>Details submitted</b><p>Your bank details were sent directly to Razorpay. Ontract keeps only the masked account ending and IFSC. Razorpay verification and admin approval are both required before payouts can be enabled.</p>{profile?.bank_status === "NEEDS_CLARIFICATION" && <p>Contact support to correct the settlement details in Razorpay.</p>}{profile?.bank_status === "ADMIN_REJECTED" && <p>Ontract rejected this payout setup. Contact support to correct the linked account before resubmitting.</p>}</div> : (
            <form onSubmit={submitBank}>
              {profile?.bank_status === "ONBOARDING" && <p className="ad-notice">The previous submission timed out. Re-enter the same bank details to safely check the Razorpay response.</p>}
              <p className="finance-account-note">{profile?.mock_mode ? "Use dummy values for local development. The full account number is not saved and no real bank account is contacted." : "Enter the account where Razorpay should settle your contractor earnings. The full account number is sent directly to Razorpay and is not saved in Ontract."}</p>
              <label>Account holder name<input required maxLength={150} autoComplete="name" value={bank.beneficiary_name} onChange={e => setBank({ ...bank, beneficiary_name: e.target.value })}/></label>
              <label>Bank account number<input required inputMode="numeric" autoComplete="off" minLength={9} maxLength={18} value={bank.account_number} onChange={e => setBank({ ...bank, account_number: e.target.value.replace(/\D/g, "") })}/></label>
              <label>IFSC code<input required maxLength={11} autoCapitalize="characters" value={bank.ifsc} onChange={e => setBank({ ...bank, ifsc: e.target.value.toUpperCase() })}/></label>
              <label className="contractor-bank-consent"><input required type="checkbox" checked={bank.terms_accepted} onChange={e => setBank({ ...bank, terms_accepted: e.target.checked })}/>{profile?.mock_mode ? "I understand this is a mock setup and no real payout will occur." : "I accept Razorpay Route linked-account terms and authorize Ontract to submit these settlement details."}</label>
              <button className="ad-primary" disabled={busy}>{busy ? "Submitting securely…" : "Submit bank details"}</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
