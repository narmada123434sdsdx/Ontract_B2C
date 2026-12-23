import React, { useState } from "react";

const money = value => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2,
}).format(Number(value || 0));

const transferLabel = job => {
  if (!job.payout) return job.payment_status === "UNPAID" ? "Awaiting customer payment" : "Pending admin settlement";
  return ({
    PENDING: "Pending admin settlement",
    INITIATING: "Submitting to Razorpay",
    PROCESSING: "Razorpay processing",
    CLEARED: "Cleared",
    FAILED: "Failed · admin review",
    REVIEW: "Needs reconciliation",
  })[job.payout.status] || job.payout.status || "Pending";
};

export default function ContractorFinance({ finance, jobs, busy, load }) {
  const [stage, setStage] = useState("ALL");
  const paidJobs = jobs.filter(job => ["PAID", "COMPLETED"].includes(job.status) && job.payment_status !== "UNPAID");
  const ledgerJobs = jobs.filter(job => paidJobs.includes(job) || job.status === "SERVICE_COMPLETED");
  const matchesStage = job => {
    if (stage === "AWAITING_CUSTOMER") return job.status === "SERVICE_COMPLETED" && job.payment_status === "UNPAID";
    if (stage === "COMPLETED_WORK") return ["SERVICE_COMPLETED", "PAID", "COMPLETED"].includes(job.status);
    if (job.payment_status === "UNPAID") return false;
    const status = job.payout?.status;
    if (stage === "PENDING") return !status || ["PENDING", "INITIATING"].includes(status);
    if (stage === "PROCESSING") return status === "PROCESSING";
    if (stage === "CLEARED") return ["CLEARED", "PROCESSED"].includes(status);
    if (stage === "REVIEW") return ["FAILED", "REVIEW"].includes(status);
    return true;
  };
  const visibleLedger = ledgerJobs.filter(matchesStage);
  const stages = [["ALL", "All activity"], ["COMPLETED_WORK", "Completed work"], ["PENDING", "Pending payout"], ["PROCESSING", "Processing"], ["CLEARED", "Cleared"], ["REVIEW", "Needs review"], ["AWAITING_CUSTOMER", "Pending customer payment"]];
  return (
    <div className="ad-content">
      <div className="ad-heading">
        <div><div className="ad-nav-label">SERVICE PARTNER</div><h1>Finance</h1><p>Your earnings, pending dues and payout history.</p></div>
        <button onClick={load} disabled={busy}>Refresh</button>
      </div>
      {finance?.mock_mode && <div className="ad-notice"><b>Mock, no real money</b><p>Payout setup and transfers are simulated for development. No bank transfer or Razorpay payout is made.</p></div>}
      {finance && !finance.linked_account_ready && (
        <div className="ad-notice">
          <b>{finance.account_status === "NOT_LINKED" ? "Bank setup is needed." : !finance.admin_approved ? "Your bank setup is waiting for admin approval." : "Razorpay is verifying your bank account."}</b>
          <p>{finance.account_status === "NOT_LINKED" ? "Open Profile & bank details to submit your settlement account." : !finance.admin_approved ? "Admin approval is required before payout. You can see the submitted account suffix and status under Profile & bank details." : "Payouts become available after Razorpay activates the linked account."} This pauses payouts only; you can continue working and view your finance history.</p>
        </div>
      )}
      <div className="contractor-finance-metrics" aria-label="Contractor finance summary">
        <article><small>Earned from paid jobs</small><strong>{money(finance?.earned)}</strong><span>{finance?.customer_paid_jobs || 0} customer-paid jobs</span></article>
        <article><small>Pending settlement</small><strong>{money(finance?.transfer_pending)}</strong><span>{finance?.pending_count || 0} jobs</span></article>
        <article><small>Transfers processing</small><strong>{money(finance?.transfer_processing)}</strong><span>{finance?.processing_count || 0} transfers</span></article>
        <article><small>Cleared</small><strong>{money(finance?.transfer_cleared)}</strong><span>{finance?.cleared_count || 0} transfers</span></article>
        <article><small>Failed / review</small><strong>{money(Number(finance?.transfer_failed || 0) + Number(finance?.transfer_review || 0))}</strong><span>{(finance?.failed_count || 0) + (finance?.review_count || 0)} need admin attention</span></article>
      </div>
      <div className="ad-panel">
        <div className="ad-panel-title"><h2>Payment ledger</h2><span>Paid jobs and customer payments awaiting completion</span></div>
        <div className="contractor-finance-stage-tabs">{stages.map(([key, label]) => <button key={key} className={stage === key ? "active" : ""} onClick={() => setStage(key)}>{label}</button>)}</div>
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead><tr>{["Booking", "Service", "Customer paid", "Your earnings", "Transfer stage", finance?.mock_mode ? "Mock payout reference" : "Razorpay reference"].map(title => <th key={title}>{title}</th>)}</tr></thead>
            <tbody>
              {visibleLedger.map(job => (
                <tr key={job.id}>
                  <td><b>{job.booking_reference || `ON-${String(job.id).padStart(5, "0")}`}</b></td>
                  <td>{job.service_name}<small>{job.scheduled_date}</small></td>
                  <td>{job.payment_status === "UNPAID" ? "Awaiting payment" : money(job.price)}</td>
                  <td>{money(job.provider_amount)}</td>
                  <td>{transferLabel(job)}{job.payout?.error && <small>{job.payout.error}</small>}</td>
                  <td>{job.payout?.reference || "—"}{job.payout?.recorded_at && <small>{new Date(job.payout.recorded_at).toLocaleString("en-IN")}</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visibleLedger.length && <p className="ad-empty">No records in this finance stage.</p>}
        </div>
      </div>
      <p className="finance-account-note">{finance?.mock_mode ? "Mock mode stores the account suffix and IFSC only and creates simulated payout records." : "Bank details are submitted to Razorpay as part of linked-account onboarding. Ontract currently stores the linked-account ID and its activation status, not your bank account number or IFSC."}</p>
    </div>
  );
}
