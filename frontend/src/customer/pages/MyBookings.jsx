import React from "react";
import BookingTracking from "./BookingTracking";

// =========================================================
// BOOKING REFERENCES
// =========================================================

const bookingReference = (booking) =>
  booking.booking_reference || "ON-" + String(booking.id).padStart(5, "0");

const orderReference = (booking) =>
  booking.order_reference ||
  (booking.order_id != null
    ? "ORD-" + String(booking.order_id).padStart(5, "0")
    : "");

// =========================================================
// PAYMENT STATUS
// =========================================================

function paymentLabel(booking) {
  switch (booking.payment_status) {
    case "DEMO_PAID":
      return "Demo payment recorded";

    case "TEST_PAID":
      return "Test payment verified";

    case "PAID":
      return "Payment verified";

    case "PAYMENT_REVIEW_REQUIRED":
      return "Payment under review";

    default:
      return "Payment pending";
  }
}

function hasReceipt(booking) {
  const receipt = booking.receipt;

  if (!["PAID", "COMPLETED"].includes(booking.status) || !receipt?.reference) {
    return false;
  }

  if (receipt.mode === "DEMO") {
    return booking.payment_status === "DEMO_PAID";
  }

  return (
    receipt.mode === "RAZORPAY" &&
    ((receipt.gateway_mode === "test" &&
      booking.payment_status === "TEST_PAID") ||
      (receipt.gateway_mode === "live" && booking.payment_status === "PAID"))
  );
}

// =========================================================
// PDF TEXT HELPERS
// =========================================================

function pdfText(value) {
  return String(value ?? "-")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "?");
}

function formatDate(value) {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return (
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(date) + " IST"
  );
}

// =========================================================
// PAYMENT RECEIPT GENERATION
// =========================================================

async function downloadReceipt(booking) {
  if (!hasReceipt(booking)) {
    throw new Error("A verified payment receipt is not available.");
  }

  const receipt = booking.receipt;

  const amount = Number(receipt.amount);

  if (
    receipt.amount == null ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    receipt.currency !== "INR"
  ) {
    throw new Error("Invalid recorded payment amount.");
  }

  const demo = receipt.mode === "DEMO";

  const test = demo || receipt.gateway_mode === "test";

  const bookingId = bookingReference(booking);

  // Load PDF library only when downloading a receipt.

  const { jsPDF } = await import("jspdf");

  const doc = new jsPDF({
    unit: "mm",
    format: "a4",
  });

  // =======================================================
  // RECEIPT HEADER
  // =======================================================

  doc.setFillColor(5, 80, 65);
  doc.rect(0, 0, 210, 38, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(26);
  doc.setFont("helvetica", "bold");

  doc.text("ontract.", 18, 16);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);

  doc.text(
    demo
      ? "HOME SERVICES | DEMO RECEIPT"
      : test
        ? "HOME SERVICES | TEST PAYMENT RECEIPT"
        : "HOME SERVICES | PAYMENT RECEIPT",
    18,
    28,
  );

  doc.setTextColor(24, 52, 46);
  doc.setFontSize(20);
  doc.setFont("helvetica", "bold");

  doc.text("Payment receipt", 18, 53);

  let y = 67;

  // =======================================================
  // PAGE SPACE MANAGEMENT
  // =======================================================

  function ensureSpace(height) {
    if (y + height <= 275) return;

    doc.addPage();

    y = 20;
  }

  // =======================================================
  // RECEIPT DETAIL ROW
  // =======================================================

  function row(label, value) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);

    const lines = doc.splitTextToSize(pdfText(value), 108);

    const height = Math.max(12, lines.length * 5 + 6);

    ensureSpace(height);

    doc.setFontSize(10);
    doc.setTextColor(90, 111, 105);

    doc.text(label, 18, y);

    doc.setTextColor(24, 52, 46);
    doc.setFontSize(11);

    doc.text(lines, 78, y);

    y += height;

    doc.setDrawColor(224, 232, 229);
    doc.line(18, y - 4, 192, y - 4);
  }

  // =======================================================
  // SERVER-CONFIRMED PAYMENT DETAILS
  // =======================================================

  row("Booking ID", bookingId);

  if (orderReference(booking)) {
    row("Order ID", orderReference(booking));
  }

  row("Customer", receipt.customer_name);

  row("Service", booking.service_name);

  row(
    "Schedule",
    booking.scheduled_date +
      " " +
      String(booking.scheduled_time ?? "").slice(0, 5),
  );

  row("Transaction reference", receipt.reference);

  if (receipt.gateway_payment_id) {
    row("Gateway payment ID", receipt.gateway_payment_id);
  }

  row(
    "Payment mode",
    demo
      ? "Demo payment"
      : test
        ? "Razorpay - Test mode"
        : "Razorpay - Live mode",
  );

  row(
    "Payment status",
    demo ? "Recorded (DEMO)" : test ? "Verified (TEST)" : "Verified",
  );

  row("Payment date", formatDate(receipt.paid_at));

  if (receipt.recorded_at) {
    row("Recorded at", formatDate(receipt.recorded_at));
  }

  // =======================================================
  // PAYMENT TOTAL
  // =======================================================

  ensureSpace(55);

  doc.setFillColor(232, 244, 238);

  doc.roundedRect(18, y + 2, 174, 24, 3, 3, "F");

  doc.setTextColor(5, 80, 65);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);

  doc.text(test ? "Total test payment" : "Total paid", 24, y + 16);

  doc.setFontSize(20);

  doc.text("INR " + amount.toFixed(2), 185, y + 17, { align: "right" });

  // =======================================================
  // RECEIPT FOOTER
  // =======================================================

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(90, 111, 105);

  if (test) {
    doc.text("Test receipt only. No real money was transferred.", 18, y + 38);

    doc.text("Not a tax invoice or proof of a real payment.", 18, y + 44);
  } else {
    doc.text("Payment recorded by Ontract.", 18, y + 38);

    doc.text("This payment receipt is not a tax invoice.", 18, y + 44);
  }

  const suffix = demo
    ? "demo-receipt"
    : test
      ? "test-receipt"
      : "payment-receipt";

  doc.save(`${bookingId}-${suffix}.pdf`);
}

// =========================================================
// CUSTOMER PAYMENT ACTION
// =========================================================

function PaymentAction({
  booking,
  busy,
  paymentState,
  payBooking,
  loadBookings,
}) {
  if (booking.status !== "SERVICE_COMPLETED") {
    return null;
  }

  const current = paymentState?.bookingId === booking.id ? paymentState : null;

  const status = current?.status || "idle";

  const pending = status === "pending";

  const processing = ["creating", "checkout", "verifying"].includes(status);

  const labels = {
    creating: "Preparing payment...",
    checkout: "Checkout open...",
    verifying: "Verifying payment...",
  };

  return (
    <div className="customer-payment-action">
      {pending ? (
        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={loadBookings}
        >
          Check payment status
        </button>
      ) : (
        <button
          type="button"
          className="primary payment-button"
          disabled={busy || processing}
          onClick={() => payBooking(booking)}
        >
          {labels[status] || "Accept & Pay Now"}
        </button>
      )}

      {current?.message && (
        <div
          className={"payment-feedback payment-feedback-" + status}
          role={status === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          {current.message}
        </div>
      )}

      {!pending && !processing && (
        <small className="payment-security-label">
          Secure checkout powered by Razorpay
        </small>
      )}
    </div>
  );
}

// =========================================================
// MY BOOKINGS
// =========================================================

export default function MyBookings({
  bookings,
  setPage,
  rupees,
  busy,
  payBooking,
  paymentState,
  reviewBooking,
  api,
  loadBookings,
  setError,
  trackingId,
  setTrackingId,
}) {
  const tracked = bookings.find((booking) => booking.id === trackingId);

  const [downloadingId, setDownloadingId] = React.useState(null);

  const receiptLock = React.useRef(false);

  async function handleReceipt(booking) {
    if (receiptLock.current) return;

    receiptLock.current = true;

    setDownloadingId(booking.id);

    try {
      await downloadReceipt(booking);
    } catch (error) {
      setError(error.message || "Could not download receipt.");
    } finally {
      receiptLock.current = false;

      setDownloadingId(null);
    }
  }

  async function cancelBooking(booking) {
    if (busy) return;

    try {
      await api(`bookings/${booking.id}/cancel/`, {});

      await loadBookings();
    } catch (error) {
      setError(error.message);
    }
  }

  return (
    <section className="booking-page">
      <div className="section-label">YOUR ACCOUNT</div>

      {tracked ? (
        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={() => setTrackingId(null)}
        >
          Back to my bookings
        </button>
      ) : (
        <>
          <h1>My bookings</h1>

          <p className="muted">
            Track your service requests, schedules and payments.
          </p>
        </>
      )}

      {!bookings.length ? (
        <div className="empty">
          No bookings yet.
          <button
            type="button"
            className="primary"
            onClick={() => setPage("home")}
          >
            Explore services
          </button>
        </div>
      ) : (
        (tracked ? [tracked] : bookings).map((booking) => (
          <article className="booking-row" key={booking.id}>
            <div>
              <small>
                {bookingReference(booking)}

                {orderReference(booking) && (
                  <>
                    {" · "}
                    {orderReference(booking)}
                  </>
                )}
              </small>

              <h3>{booking.service_name}</h3>

              <p>
                {booking.scheduled_date}
                {" · "}
                {String(booking.scheduled_time ?? "").slice(0, 5)}
                {" · "}
                {booking.address}
              </p>
            </div>

            <div>
              <span className={"status " + booking.status.toLowerCase()}>
                {booking.status.replaceAll("_", " ")}
              </span>

              <strong>{rupees(booking.price)}</strong>

              {!tracked && (
                <button
                  type="button"
                  className="outline"
                  disabled={busy}
                  onClick={() => {
                    setTrackingId(booking.id);

                    window.scrollTo(0, 0);
                  }}
                >
                  Track booking
                </button>
              )}

              <PaymentAction
                booking={booking}
                busy={busy}
                paymentState={paymentState}
                payBooking={payBooking}
                loadBookings={loadBookings}
              />

              {["PAID", "COMPLETED"].includes(booking.status) && (
                <>
                  <div className="payment-summary">
                    <strong>{paymentLabel(booking)}</strong>

                    {booking.receipt?.is_test_payment && (
                      <small>No real money was charged.</small>
                    )}

                    {booking.status === "PAID" && (
                      <small>Provider settlement pending</small>
                    )}
                  </div>

                  {booking.rating ? (
                    <small>Rating: {booking.rating}/5</small>
                  ) : (
                    <button
                      type="button"
                      className="outline"
                      disabled={busy}
                      onClick={() => reviewBooking(booking)}
                    >
                      Rate service
                    </button>
                  )}

                  {hasReceipt(booking) && (
                    <button
                      type="button"
                      className="outline"
                      disabled={busy || downloadingId !== null}
                      onClick={() => handleReceipt(booking)}
                    >
                      {downloadingId === booking.id
                        ? "Preparing receipt..."
                        : "Download Receipt (PDF)"}
                    </button>
                  )}
                </>
              )}

              {booking.status === "PENDING" && (
                <button
                  type="button"
                  className="outline"
                  disabled={busy}
                  onClick={() => cancelBooking(booking)}
                >
                  Cancel
                </button>
              )}
            </div>
          </article>
        ))
      )}

      {tracked && (
        <BookingTracking booking={tracked} refresh={loadBookings} busy={busy} />
      )}
    </section>
  );
}
