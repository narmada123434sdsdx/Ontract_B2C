import React, { useRef } from "react";

const metrics = [
  ["Total jobs", "ALL"],
  ["New assignments", "ASSIGNED"],
  ["In progress", "IN_PROGRESS"],
  ["Completed", "COMPLETED"],
];

const paymentLabels = {
  PAID: "Payment received",
  TEST_PAID: "Test payment received",
  DEMO_PAID: "Demo payment received",
  PAYMENT_REVIEW_REQUIRED: "Payment under review",
  UNPAID: "Awaiting payment",
};

function money(amount) {
  return "₹" + Number(amount).toLocaleString("en-IN");
}

function CompletedDetails({ job, reference, settlement }) {
  const dialog = useRef(null);
  const details = [
    ["Service", job.service_name],
    ["Specifications", job.specifications],
    ["Customer", job.customer_name],
    ["Address", job.address],
    ["Scheduled for", job.scheduled_date + " · " + job.scheduled_time.slice(0, 5)],
    ["Duration", job.duration_minutes && job.duration_minutes + " min"],
    ["Service price", money(job.price)],
    ["Commission", money(job.commission_amount)],
    ["Your earnings", money(job.provider_amount)],
    ["Payment", paymentLabels[job.payment_status]],
    ["Settlement", settlement],
    ["Customer rating", job.rating ? job.rating + " / 5" : "Not rated"],
  ];
  return (
    <>
      <button type="button" onClick={() => dialog.current.showModal()}>View details</button>
      <dialog className="job-details" ref={dialog} aria-labelledby={"job-title-" + job.id}>
        <h2 id={"job-title-" + job.id}>Completed job · {reference}</h2>
        <dl>
          {details.map(([label, value]) => value ? (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ) : null)}
        </dl>
        <button type="button" onClick={() => dialog.current.close()}>Close</button>
      </dialog>
    </>
  );
}

function JobAction({ job, busy, action, reference, settlement }) {
  switch (job.status) {
    case "ASSIGNED":
      return (
        <div className="job-buttons">
          <button className="ad-primary" disabled={busy} onClick={() => action(job.id, "accept")}>Accept</button>
          <button disabled={busy} onClick={() => action(job.id, "reject")}>Reject</button>
        </div>
      );
    case "IN_PROGRESS":
      return <button className="ad-primary" disabled={busy} onClick={() => action(job.id, "complete")}>Mark completed</button>;
    case "COMPLETED":
      return <CompletedDetails job={job} reference={reference} settlement={settlement} />;
    case "SERVICE_COMPLETED":
    case "PAID":
      return (
        <span className="job-payment">
          {paymentLabels[job.payment_status] || (job.status === "PAID" ? "Payment received" : "Awaiting payment")}
          {job.status === "PAID" && job.settlement_status === "PENDING" && <small>Settlement pending</small>}
        </span>
      );
    case "CANCELLED":
      return "Job cancelled";
    case "PENDING":
      return "Awaiting confirmation";
    case "CONFIRMED":
      return "Awaiting assignment";
    default:
      return "No action required";
  }
}

export default function ContractorDashboard({ load, busy, error, jobs, setFilter, filter, visible, action }) {
  return (
    <div className="ad-content">
      <div className="ad-heading">
        <div>
          <div className="ad-nav-label">SERVICE PARTNER</div>
          <h1>My service jobs</h1>
          <p>Accept assignments and update your work status.</p>
        </div>
        <button onClick={load} disabled={busy}>Refresh</button>
      </div>
      {error && <p className="ad-error">{error}</p>}
      <div className="ad-metrics">
        {metrics.map(([label, key]) => (
          <button className="ad-metric" key={key} onClick={() => setFilter(key)}>
            <small>{label}</small>
            <strong>{jobs.filter(job => key === "ALL" || job.status === key).length}</strong>
          </button>
        ))}
      </div>
      <div className="ad-panel">
        <div className="ad-panel-title">
          <h2>{filter === "ALL" ? "Assigned jobs" : filter.replaceAll("_", " ")}</h2>
        </div>
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>{["Reference", "Service / specifications", "Customer", "Schedule", "Provider earnings", "Status", "Action"].map(title => <th key={title}>{title}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map(job => {
                const reference = job.booking_reference || "ON-" + String(job.id).padStart(5, "0");
                const settlement = job.settlement_status === "DEMO_SETTLED" ? "Demo settled" : "Not settled";
                return (
                  <tr key={job.id}>
                    <td>
                      <b>{reference}</b>
                      {(job.order_reference || job.order_id != null) && <small>{job.order_reference || "ORD-" + String(job.order_id).padStart(5, "0")}</small>}
                    </td>
                    <td>{job.service_name}<small>{job.specifications}</small></td>
                    <td><b>{job.customer_name}</b><small>{job.phone}</small><small>{job.address}</small></td>
                    <td>{job.scheduled_date}<small>{job.scheduled_time.slice(0, 5)}</small></td>
                    <td>{money(job.provider_amount)}<small>{settlement}</small></td>
                    <td><span className={"ad-status " + job.status.toLowerCase()}>{job.status.replaceAll("_", " ")}</span></td>
                    <td className="job-action">
                      <JobAction job={job} busy={busy} action={action} reference={reference} settlement={settlement} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!visible.length && <p className="ad-empty">{busy ? "Loading…" : "No jobs here yet."}</p>}
        </div>
      </div>
    </div>
  );
}
