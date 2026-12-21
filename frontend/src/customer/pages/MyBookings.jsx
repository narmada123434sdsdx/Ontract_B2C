import BookingTracking from "./BookingTracking";
import React from "react";
import { jsPDF } from "jspdf";

const bookingReference = booking =>
  booking.booking_reference || "ON-" + String(booking.id).padStart(5, "0");

const orderReference = booking =>
  booking.order_reference ||
  (booking.order_id != null ? "ORD-" + String(booking.order_id).padStart(5, "0") : "");

function pdfText(value) {
  return String(value ?? "-")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "?");
}

function downloadReceipt(booking) {
  const receipt = booking.receipt;
  if (
    !["PAID", "COMPLETED"].includes(booking.status) ||
    receipt?.mode !== "DEMO" ||
    !receipt.reference
  ) {
    throw new Error("A recorded demo payment is required.");
  }

  const amount = Number(receipt.amount);
  if (receipt.amount == null || !Number.isFinite(amount) || amount < 0) {
    throw new Error("Invalid recorded payment amount.");
  }

  const bookingId = bookingReference(booking);
  const paidAt = new Date(receipt.paid_at);
  const paidDate = Number.isNaN(paidAt.getTime()) || !receipt.paid_at
    ? "-"
    : new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      }).format(paidAt) + " IST";

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setFillColor(5, 80, 65);
  doc.rect(0, 0, 210, 38, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(26);
  doc.setFont("helvetica", "bold");
  doc.text("ontract.", 18, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);
  doc.text("HOME SERVICES | DEMO PAYMENT RECEIPT", 18, 28);

  doc.setTextColor(24, 52, 46);
  doc.setFontSize(20);
  doc.setFont("helvetica", "bold");
  doc.text("Payment receipt", 18, 53);

  let y = 67;
  const row = (label, value) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(90, 111, 105);
    doc.text(label, 18, y);
    doc.setTextColor(24, 52, 46);
    doc.setFontSize(11);
    const lines = doc.splitTextToSize(pdfText(value), 108);
    doc.text(lines, 78, y);
    y += Math.max(12, lines.length * 5 + 6);
    doc.setDrawColor(224, 232, 229);
    doc.line(18, y - 4, 192, y - 4);
  };

  row("Booking ID", bookingId);
  if (orderReference(booking)) row("Order ID", orderReference(booking));
  row("Customer", receipt.customer_name);
  row("Service", booking.service_name);
  row("Schedule", booking.scheduled_date + " " +
    String(booking.scheduled_time ?? "").slice(0, 5));
  row("Transaction reference", receipt.reference);
  row("Payment date", paidDate);
  row("Payment mode", "Demo payment");
  row("Payment status", "Recorded (DEMO)");

  doc.setFillColor(232, 244, 238);
  doc.roundedRect(18, y + 2, 174, 24, 3, 3, "F");
  doc.setTextColor(5, 80, 65);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Total demo payment", 24, y + 16);
  doc.setFontSize(20);
  doc.text("INR " + amount.toFixed(2), 185, y + 17, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(90, 111, 105);
  doc.text("Test receipt only. No real money was transferred.", 18, y + 38);
  doc.text("Not a tax invoice or proof of a real payment.", 18, y + 44);
  doc.save(bookingId + "-demo-receipt.pdf");
}

export default function MyBookings({
  bookings, setPage, rupees, busy, payDemo, reviewBooking,
  api, loadBookings, setError, trackingId, setTrackingId
}) {
  const tracked = bookings.find(b => b.id === trackingId);
  return (
    <section className="booking-page">
      <div className="section-label">YOUR ACCOUNT</div>
      {tracked ? (
        <button className="outline" onClick={() => setTrackingId(null)}>Back to my bookings</button>
      ) : (
        <>
      <h1>My bookings</h1>
      <p className="muted">Track your service requests and schedules.</p>

      </>)}
      {!bookings.length ? (
        <div className="empty">
          No bookings yet.
          <button className="primary" onClick={() => setPage("home")}>
            Explore services
          </button>
        </div>
      ) : (tracked ? [tracked] : bookings).map(b => (
        <article className="booking-row" key={b.id}>
          <div>
            <small>
              {bookingReference(b)}
              {orderReference(b) && <> · {orderReference(b)}</>}
            </small>
            <h3>{b.service_name}</h3>
            <p>{b.scheduled_date} · {String(b.scheduled_time ?? "").slice(0, 5)} · {b.address}</p>
          </div>
          <div>
            <span className={"status " + b.status.toLowerCase()}>{b.status}</span>
            <strong>{rupees(b.price)}</strong>
            {!tracked && (
              <button className="outline" onClick={() => {
                setTrackingId(b.id);
                window.scrollTo(0, 0);
              }}>Track booking</button>
            )}

            {b.status === "SERVICE_COMPLETED" && (
              <button className="primary" disabled={busy} onClick={() => payDemo(b)}>
                Accept &amp; pay (demo)
              </button>
            )}
            {b.status === "PAID" && <small>Demo paid · awaiting settlement</small>}

            {["PAID", "COMPLETED"].includes(b.status) && (
              <>
                {b.rating ? <small>Rating: {b.rating}/5</small> : (
                  <button className="outline" disabled={busy} onClick={() => reviewBooking(b)}>
                    Rate service
                  </button>
                )}
                {b.receipt?.mode === "DEMO" && b.receipt.reference && (
                  <button className="outline" disabled={busy} onClick={() => {
                    try {
                      downloadReceipt(b);
                    } catch (e) {
                      setError(e.message);
                    }
                  }}>
                    Download Receipt (PDF)
                  </button>
                )}
              </>
            )}

            {b.status === "PENDING" && (
              <button className="outline" onClick={async () => {
                try {
                  await api("bookings/" + b.id + "/cancel/", {});
                  await loadBookings();
                } catch (e) {
                  setError(e.message);
                }
              }}>
                Cancel
              </button>
            )}
          </div>
        </article>
      ))}
    {tracked && <BookingTracking booking={tracked} refresh={loadBookings} />}
    </section>
  );
}
