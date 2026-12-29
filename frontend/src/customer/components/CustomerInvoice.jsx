import React, { useId, useRef, useState } from "react";
import "../styles/customer-invoice.css";

export function verifiedReceipt(booking) {
  const receipt = booking?.receipt;
  if (!["PAID", "COMPLETED"].includes(booking?.status) ||
      typeof receipt?.reference !== "string" || !receipt.reference.trim() ||
      receipt.currency !== "INR" || receipt.amount == null ||
      !Number.isFinite(Number(receipt.amount)) || Number(receipt.amount) <= 0) {
    return null;
  }
  const demo = receipt.mode === "DEMO" && booking.payment_status === "DEMO_PAID";
  const test = receipt.mode === "RAZORPAY" && receipt.gateway_mode === "test"
    && booking.payment_status === "TEST_PAID";
  const live = receipt.mode === "RAZORPAY" && receipt.gateway_mode === "live"
    && booking.payment_status === "PAID";
  if (!demo && !test && !live) return null;
  return { receipt, test: demo || test, mode: demo ? "Demo payment" : test ? "Razorpay test mode" : "Razorpay" };
}

function money(amount) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(amount));
}

function dateLabel(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(date) + " IST";
}

function bookingRef(booking) {
  return booking.booking_reference || ("ON-" + String(booking.id).padStart(5, "0"));
}

function Row({ label, children }) {
  return <div className="oc-invoice-detail"><dt>{label}</dt><dd>{children || "Not recorded"}</dd></div>;
}

// Uses the existing authenticated booking response. No payment creation or
// verification calls; the existing PDF generator is passed in by MyBookings.
export default function CustomerInvoice({ booking, onDownload, busy = false }) {
  const dialogRef = useRef(null);
  const downloadLock = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const headingId = useId();
  const data = verifiedReceipt(booking);
  if (!data) return null;

  const { receipt, test, mode } = data;
  const reference = bookingRef(booking);
  const order = booking.order_reference || (booking.order_id != null
    ? "ORD-" + String(booking.order_id).padStart(5, "0") : null);

  function open() {
    setError("");
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }

  async function download() {
    if (busy || downloadLock.current || !onDownload || !verifiedReceipt(booking)) return;
    downloadLock.current = true;
    setDownloading(true);
    setError("");
    try {
      await onDownload();
    } catch (e) {
      setError(e?.message || "Unable to download receipt. Please try again.");
    } finally {
      downloadLock.current = false;
      setDownloading(false);
    }
  }

  return (
    <>
      <button type="button" className="outline oc-invoice-open"
        disabled={busy || downloading} onClick={open}>
        View payment receipt
      </button>
      <dialog ref={dialogRef} className="oc-invoice-dialog" aria-labelledby={headingId}>
        <header className="oc-invoice-header">
          <div>
            <div className="oc-invoice-brand">ontract<span>.</span></div>
            <h2 id={headingId}>Service payment receipt</h2>
            <p>{reference}{order ? " · " + order : ""}</p>
          </div>
          <button type="button" className="oc-invoice-close" aria-label="Close receipt"
            onClick={() => dialogRef.current?.close()}>×</button>
        </header>
        <div className="oc-invoice-body">
          {test && <div className="oc-invoice-test" role="note">
            <strong>Test payment — no real money charged</strong>
            <span>For demonstration only.</span>
          </div>}
          <div className="oc-invoice-total">
            <span>{test ? "Test payment recorded" : "Recorded payment amount"}</span>
            <strong>{money(receipt.amount)}</strong>
            <small>{test ? "TEST / DEMO" : "VERIFIED PAYMENT"}</small>
          </div>
          <div className="oc-invoice-service">
            <div><small>Service</small><strong>{booking.service_name || "Home service"}</strong></div>
            <div><small>Recorded amount</small><strong>{money(receipt.amount)}</strong></div>
          </div>
          <dl className="oc-invoice-details">
            <Row label="Customer">{receipt.customer_name}</Row>
            <Row label="Booking reference">{reference}</Row>
            {order && <Row label="Order reference">{order}</Row>}
            <Row label="Appointment">{[booking.scheduled_date, String(booking.scheduled_time || "").slice(0, 5)].filter(Boolean).join(" · ")}</Row>
            <Row label="Payment method">{mode}</Row>
            <Row label="Transaction reference">{receipt.reference}</Row>
            {receipt.gateway_payment_id && <Row label="Gateway payment ID">{receipt.gateway_payment_id}</Row>}
            <Row label="Payment date">{dateLabel(receipt.paid_at)}</Row>
            {receipt.recorded_at && <Row label="Recorded at">{dateLabel(receipt.recorded_at)}</Row>}
          </dl>
          <p className="oc-invoice-note">This document records the payment received by the application. It is not a GST tax invoice.{test ? " It is not proof of a real payment." : ""}</p>
          {error && <p className="oc-invoice-error" role="alert">{error}</p>}
        </div>
        <footer className="oc-invoice-footer">
          <button type="button" className="outline" onClick={() => dialogRef.current?.close()}>Close</button>
          <button type="button" className="primary" onClick={download}
            disabled={busy || downloading || !onDownload}>
            {downloading ? "Preparing PDF…" : "Download PDF"}
          </button>
        </footer>
      </dialog>
    </>
  );
}
