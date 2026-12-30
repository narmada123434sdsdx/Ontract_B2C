import React from "react";
import CustomerInvoice from "../components/CustomerInvoice";
import "../styles/customer-contractor-details.css";
import "../styles/customer-booking-tracking.css";

// Receipts remain available in Profile > Invoices & receipts.
const SHOW_BOOKING_CARD_RECEIPTS = false;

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
  recoverBookingPayment,
}) {
  if (
    booking.status !== "SERVICE_COMPLETED" ||
    (booking.complaint && booking.complaint.status !== "CLOSED")
  ) {
    return null;
  }

  const current = paymentState?.[booking.id] || null;

  const status = current?.status || "idle";

  const pending = status === "pending";

  const processing = ["creating", "checkout", "verifying", "checking"].includes(
    status,
  );

  const labels = {
    creating: "Preparing payment...",
    checkout: "Checkout open...",
    verifying: "Verifying payment...",
    checking: "Checking payment status...",
    retry_allowed: "Accept & Pay Now",
    success: "Payment verified",
  };

  return (
    <div className="customer-payment-action">
      {pending ? (
        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={() => recoverBookingPayment(booking)}
        >
          Check payment status
        </button>
      ) : (
        <button
          type="button"
          className="primary payment-button"
          disabled={busy || processing || status === "success"}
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

      {!pending && !processing && status !== "success" && (
        <small className="payment-security-label">
          Secure checkout powered by Razorpay
        </small>
      )}
    </div>
  );
}

// =========================================================
// ASSIGNED PROFESSIONAL
// =========================================================

function ContractorDetails({ booking }) {
  const visibleStatuses = ["ASSIGNED", "IN_PROGRESS", "SERVICE_COMPLETED", "PAID", "COMPLETED"];
  const details = booking.assigned_contractor;
  if (!visibleStatuses.includes(booking.status) || !details ||
      typeof details.name !== "string" || !details.name.trim()) return null;

  const name = details.name.trim();
  const initials = name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]?.toUpperCase() || "").join("");
  const count = Number(details.rating_count);
  const rating = Number(details.average_rating);
  const hasRating = details.average_rating != null &&
    Number.isInteger(count) && count > 0 && Number.isFinite(rating) && rating >= 1 && rating <= 5;
  const accepted = details.acceptance_status === "ACCEPTED";

  // The existing backend only supplies contractor_contact after acceptance.
  // Additionally restrict the call UI to an active, not already paid/closed job.
  const canContact = accepted && ["IN_PROGRESS", "SERVICE_COMPLETED"].includes(booking.status);
  const phone = canContact && typeof booking.contractor_contact?.phone === "string"
    ? booking.contractor_contact.phone.replace(/[\s()-]/g, "")
    : "";
  const canCall = /^\+?[0-9]{7,15}$/.test(phone);

  return (
    <section className="oc-contractor-card" aria-label="Assigned contractor details">
      <div className="oc-contractor-heading">
        <h2>Your assigned contractor</h2>
        <span className={"oc-contractor-status" + (accepted ? " is-accepted" : "")}>
          {accepted ? "Accepted" : "Awaiting acceptance"}
        </span>
      </div>
      <div className="oc-contractor-body">
        <div className="oc-contractor-avatar" aria-hidden="true">{initials || "P"}</div>
        <div className="oc-contractor-info">
          <h3>{name}</h3>
          <p>{details.category || booking.service_name}</p>
          {hasRating ? (
            <p className="oc-contractor-rating">
              <span aria-hidden="true">★</span> <strong>{rating.toFixed(1)} / 5</strong>
              <span>({count} {count === 1 ? "review" : "reviews"})</span>
            </p>
          ) : (
            <p className="oc-contractor-rating">
              {details.rating_count != null && count === 0 ? "No ratings yet" : "Rating not available"}
            </p>
          )}
        </div>
        {canCall && (
          <a className="oc-contractor-call" href={"tel:" + phone}>Call contractor</a>
        )}
      </div>
      {!accepted && (
        <p className="oc-contractor-note">Contact details become available after the contractor accepts your booking.</p>
      )}
      {canContact && !canCall && (
        <p className="oc-contractor-note">A contact number is not available. Please contact support for assistance.</p>
      )}
    </section>
  );
}

// =========================================================
// COMPACT CUSTOMER TRACKING
// =========================================================

const TRACKING_STATUS = {
  PENDING: ["Waiting for admin approval", "Your booking request is with the admin team."],
  CONFIRMED: ["Waiting for contractor assignment", "The admin team will assign an available contractor."],
  ASSIGNED: ["Contractor assigned", "Waiting for your contractor to accept the booking."],
  IN_PROGRESS: ["Contractor accepted", "Your contractor has accepted the appointment."],
  SERVICE_COMPLETED: ["Service completed", "Review the completed work and continue to payment."],
  PAID: ["Payment recorded", "Your service is complete. You can review your payment and rate the service."],
  COMPLETED: ["Booking completed", "Your booking has been closed."],
  CANCELLED: ["Booking cancelled", "This booking is no longer active."],
};

function trackingInfo(booking) {
  const progress = booking.assignment_progress;
  if (booking.status === "CONFIRMED" && progress?.status === "RUNNING") {
    return progress.current_contractor
      ? ["Finding a contractor", `An offer is with ${progress.current_contractor}; we’ll contact another available contractor if they decline or time out.`]
      : ["Finding a contractor", "We’re contacting available contractors in order." ];
  }
  if (booking.status === "CONFIRMED" && progress?.status === "EXHAUSTED") {
    return ["Waiting for admin assignment", "No available contractor accepted. The admin team needs to assign the booking manually."];
  }
  if (booking.status === "CONFIRMED" && progress?.status === "OVERRIDDEN") {
    return ["Waiting for admin assignment", "Automatic assignment stopped. The admin team will handle the assignment."];
  }
  if (booking.status === "CONFIRMED" && booking.awaiting_reassignment) {
    return ["Waiting for another contractor", "A previous offer ended. The admin team is arranging the next assignment."];
  }
  if (booking.status === "SERVICE_COMPLETED" && booking.complaint?.status === "CORRECTION_SUBMITTED") {
    return ["Correction ready for review", "Review the corrected work before accepting it and paying."];
  }
  if (booking.status === "SERVICE_COMPLETED" && booking.complaint && booking.complaint.status !== "CLOSED") {
    return ["Service issue in progress", "Payment is paused until the reported issue is resolved."];
  }
  if (["SERVICE_COMPLETED", "PAID", "COMPLETED"].includes(booking.status) &&
      booking.payment_status === "PAYMENT_REVIEW_REQUIRED") {
    return ["Payment under review", "Your recorded payment needs verification."];
  }
  return TRACKING_STATUS[booking.status] || ["Status unavailable", "Refresh to check the latest booking information."];
}

function AssignmentUpdate({ booking }) {
  const progress = booking.assignment_progress;
  let title;
  let message;
  let state = "waiting";

  if (booking.status === "PENDING") {
    title = "Waiting for admin approval";
    message = "We’ll update this card as soon as your booking is confirmed.";
  } else if (booking.status === "ASSIGNED" && progress?.status === "RUNNING") {
    title = `Offer sent to ${progress.current_contractor || "a contractor"}`;
    message = `We’re waiting for their response. If they decline or the timer ends, the next available contractor will be contacted automatically.${progress.seconds_remaining != null ? ` ${progress.seconds_remaining}s left.` : ""}`;
    state = "active";
  } else if (booking.status === "ASSIGNED" && booking.assigned_contractor) {
    title = `Assigned to ${booking.assigned_contractor.name}`;
    message = booking.assigned_contractor.acceptance_status === "ACCEPTED"
      ? "Your contractor accepted the appointment."
      : "Your contractor has the offer and is being asked to accept.";
    state = booking.assigned_contractor.acceptance_status === "ACCEPTED" ? "success" : "active";
  } else if (booking.status === "CONFIRMED" && progress?.status === "RUNNING") {
    title = progress.current_contractor
      ? `Offer sent to ${progress.current_contractor}`
      : "Finding an available contractor";
    message = progress.current_contractor
      ? `Waiting for their response. If they decline or the timer ends, the next available contractor will be contacted automatically.${progress.seconds_remaining != null ? ` ${progress.seconds_remaining}s left.` : ""}`
      : "We’re contacting available contractors in ranked order.";
    state = "active";
  } else if (booking.status === "CONFIRMED" && progress?.status === "EXHAUSTED") {
    title = "No contractor accepted";
    message = "All available contractors declined or timed out. The booking is waiting for the admin team to assign someone manually.";
  } else if (booking.status === "CONFIRMED" && progress?.status === "OVERRIDDEN") {
    title = "Waiting for admin assignment";
    message = "Automatic assignment has stopped. The admin team will choose the contractor.";
  } else if (booking.status === "CONFIRMED") {
    title = "Waiting for admin assignment";
    message = "Your booking is confirmed. The admin team will assign an available contractor.";
  } else {
    return null;
  }

  const attempts = progress?.attempts ?? [];
  return (
    <section className={`oc-assignment-update is-${state}`}>
      <span className="oc-assignment-update-icon" aria-hidden="true">{state === "success" ? "✓" : state === "active" ? "↻" : "i"}</span>
      <div className="oc-assignment-update-content">
        <div className="oc-assignment-update-heading">
          <strong aria-live="polite">{title}</strong>
          {state === "active" && <span className="oc-assignment-live"><i /> Live</span>}
        </div>
        <p>{message}</p>
        {attempts.length > 0 && (
          <ol className="oc-assignment-attempts" aria-label="Automatic assignment updates">
            {attempts.map(attempt => {
              const label = attempt.status === "TIMED_OUT" ? "No response"
                : attempt.status === "REJECTED" ? "Declined"
                  : attempt.status === "UNAVAILABLE" ? "Unavailable"
                    : attempt.status === "IN_PROGRESS" ? "Accepted"
                      : "Waiting for response";
              return <li key={attempt.number} className={attempt.status === "ASSIGNED" ? "is-current" : ""}>
                <span className="oc-assignment-attempt-dot" />
                <span><b>{attempt.contractor_name}</b><small>{label}</small></span>
              </li>;
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

function appointmentDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || "Date unavailable";
  const date = new Date(value + "T00:00:00Z");
  return Number.isNaN(date.getTime()) ? value :
    new Intl.DateTimeFormat("en-IN", {day:"numeric", month:"short", year:"numeric", weekday:"short", timeZone:"UTC"}).format(date);
}

function appointmentTime(value) {
  const match = /^(\d{2}):(\d{2})/.exec(String(value ?? ""));
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return "Time unavailable";
  const hour = Number(match[1]);
  return (hour % 12 || 12) + ":" + match[2] + (hour < 12 ? " AM" : " PM");
}

function appointmentDuration(value) {
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1) return "";
  return [Math.floor(minutes / 60) ? Math.floor(minutes / 60) + " hr" : "",
    minutes % 60 ? minutes % 60 + " min" : ""].filter(Boolean).join(" ");
}

function trackingSteps(booking) {
  const rank = ["PENDING", "CONFIRMED", "ASSIGNED", "IN_PROGRESS", "SERVICE_COMPLETED", "PAID", "COMPLETED"].indexOf(booking.status);
  if (rank < 0) return [];
  const paid = ["DEMO_PAID", "TEST_PAID", "PAID"].includes(booking.payment_status);
  const rated = Number(booking.rating) >= 1 && Number(booking.rating) <= 5;
  const settled = ["DEMO_SETTLED", "SETTLED"].includes(booking.settlement_status);
  const stages = [
    ["Booking requested", rank >= 0],
    ["Admin confirmation", rank >= 1],
    ["Contractor assignment", rank >= 2],
    ["Contractor acceptance", rank >= 3],
    ["Service completion", rank >= 4],
    ["Customer payment", paid && rank >= 5],
    ["Customer rating", rated],
    ["Provider settlement", settled],
  ];
  const firstPending = stages.findIndex(([, done]) => !done);
  return stages.map(([label, done], index) => ({
    label, state: done ? "done" : index === firstPending && booking.status !== "COMPLETED" ? "current" : "upcoming",
  }));
}

function TrackingStatus({ booking }) {
  const [title, description] = trackingInfo(booking);
  const cancelled = booking.status === "CANCELLED";
  const steps = trackingSteps(booking);
  const done = steps.filter(step => step.state === "done").length;

  return (
    <section className={"oc-track-state" + (cancelled ? " is-cancelled" : "")} aria-label="Current booking status">
      <div className="oc-track-state-top">
        <div>
          <small>Current status</small>
          <h2 aria-live="polite">{title}</h2>
          <p>{description}</p>
        </div>
      </div>
      {!!steps.length && (
        <div className="oc-track-meter" role="progressbar" aria-label="Booking milestones completed" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
          {steps.map(step => <span key={step.label} className={step.state} />)}
        </div>
      )}
    </section>
  );
}

function CompactTimeline({ booking }) {
  const steps = trackingSteps(booking);
  if (!steps.length) return null;
  return (
    <section className="oc-track-timeline" aria-label="Booking progress">
      <h2>Booking progress</h2>
      <ol>
        {steps.map(({label, state}, index) => (
          <li key={label} className={"oc-track-step " + state} aria-current={state === "current" ? "step" : undefined}>
            <span className="oc-track-marker" aria-hidden="true">{state === "done" ? "✓" : index + 1}</span>
            <span className="oc-track-step-label">{label}</span>
            <span className="oc-track-step-state">{state === "done" ? "Done" : state === "current" ? "Pending" : booking.status === "COMPLETED" ? "Not recorded" : "Upcoming"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// =========================================================
// CUSTOMER RESCHEDULING
// Uses booking-specific availability (not catalog duration).
// =========================================================

function canRescheduleBooking(booking) {
  return !!booking &&
    ["PENDING", "CONFIRMED"].includes(booking.status) &&
    booking.payment_status === "UNPAID" &&
    !booking.assigned_contractor && !booking.contractor_contact;
}

function rescheduleDateInIndia(offset = 0) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(Date.now() + offset * 86400000).map(part => [part.type, part.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}

function rescheduleClock(value) {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? ""));
  return match ? match[1] + ":" + match[2] + ":" + (match[3] || "00") : "";
}

function RescheduleDialog({ booking, eligible, busy, api, onClose, onDone }) {
  const today = rescheduleDateInIndia();
  const lastDay = rescheduleDateInIndia(30);
  const originalDay = booking.scheduled_date;
  const originalTime = booking.scheduled_time;
  const [day, setDay] = React.useState(() =>
    originalDay >= today && originalDay <= lastDay ? originalDay : today
  );
  const [time, setTime] = React.useState("");
  const [revision, setRevision] = React.useState(0);
  const [snapshot, setSnapshot] = React.useState(null);
  const [slotError, setSlotError] = React.useState("");
  const [saveError, setSaveError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [saved, setSaved] = React.useState(null);
  const dialogRef = React.useRef(null);
  const saveLock = React.useRef(false);
  const requestKey = [booking.id, originalDay, originalTime, day, revision].join("|");
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today && day <= lastDay;
  const endpoint = "bookings/" + booking.id + "/reschedule/";

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  React.useEffect(() => {
    let current = true;
    setSnapshot(null);
    setTime("");
    setSlotError("");
    if (!eligible || !validDay || saved) return () => { current = false; };

    api(endpoint + "?date=" + encodeURIComponent(day))
      .then(result => {
        if (!current) return;
        if (String(result?.booking_id) !== String(booking.id) ||
            result?.date !== day || !Array.isArray(result?.slots)) {
          throw new Error("Could not read the available slots. Refresh and try again.");
        }
        if (result.scheduled_date !== originalDay ||
            rescheduleClock(result.scheduled_time) !== rescheduleClock(originalTime)) {
          throw new Error("Your appointment has changed. Close this window and refresh your bookings.");
        }
        setSnapshot({ key: requestKey, data: result });
      })
      .catch(error => {
        if (current) setSlotError(error?.message || "Could not load availability.");
      });
    return () => { current = false; };
  }, [api, endpoint, booking.id, requestKey, day, originalDay, originalTime, validDay, eligible, saved]);

  const data = snapshot?.key === requestKey ? snapshot.data : null;
  const slots = data?.slots.filter(slot =>
    slot.available === true && /^\d{2}:\d{2}$/.test(slot.time)
  ) || [];
  const validSlot = eligible && validDay && slots.some(slot => slot.time === time);
  const locked = busy || submitting;

  function refreshSlots() {
    setTime("");
    setSnapshot(null);
    setSaveError("");
    setRevision(value => value + 1);
  }

  async function submit(event) {
    event.preventDefault();
    if (saveLock.current || locked || !validSlot || saved) return;
    saveLock.current = true;
    setSubmitting(true);
    setSaveError("");
    try {
      const result = await api(endpoint, {
        scheduled_date: day,
        scheduled_time: time,
        expected_scheduled_date: data.scheduled_date,
        expected_scheduled_time: data.scheduled_time,
      });
      if (String(result?.booking_id) !== String(booking.id) ||
          result?.scheduled_date !== day ||
          rescheduleClock(result?.scheduled_time) !== rescheduleClock(time)) {
        throw new Error("Could not confirm the new time. Refresh your bookings before trying again.");
      }
      setSaved(result);
    } catch (error) {
      setSaveError(error?.message || "Could not reschedule this appointment. Refresh and try again.");
      setSnapshot(null);
      setTime("");
      setRevision(value => value + 1);
    } finally {
      saveLock.current = false;
      setSubmitting(false);
    }
  }

  function close() {
    if (submitting || saveLock.current) return;
    if (saved) onDone();
    else onClose();
  }

  return (
    <dialog ref={dialogRef} className="oc-reschedule-dialog" aria-labelledby="oc-reschedule-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <div className="oc-reschedule-header">
        <div>
          <small>{bookingReference(booking)}</small>
          <h2 id="oc-reschedule-title">{saved ? "Booking rescheduled" : "Reschedule booking"}</h2>
          <p>{booking.service_name}</p>
        </div>
        <button type="button" className="oc-reschedule-close" aria-label="Close reschedule dialog"
          onClick={close} disabled={submitting}>×</button>
      </div>

      {saved ? (
        <div className="oc-reschedule-success">
          <span className="oc-reschedule-check" aria-hidden="true">✓</span>
          <p role="status">Your new appointment has been saved.</p>
          <div className="oc-reschedule-current">
            <small>New appointment</small>
            <strong>{appointmentDate(saved.scheduled_date)} · {appointmentTime(saved.scheduled_time)}</strong>
          </div>
          <p className="oc-reschedule-note">Your booking reference, service price and payment details are unchanged.</p>
          <button type="button" className="primary" onClick={close}>Done</button>
        </div>
      ) : (
        <form onSubmit={submit} className="oc-reschedule-body">
          <div className="oc-reschedule-current">
            <small>Current appointment</small>
            <strong>{appointmentDate(originalDay)} · {appointmentTime(originalTime)}</strong>
          </div>
          {!eligible ? (
            <p className="oc-reschedule-error" role="alert">
              This booking can no longer be rescheduled. Close to view the latest status.
            </p>
          ) : (
            <>
              <label className="oc-reschedule-date">
                <strong>New service date (IST)</strong>
                <input type="date" value={day} min={today} max={lastDay} required disabled={locked}
                  onChange={event => {
                    setDay(event.target.value);
                    setTime("");
                    setSnapshot(null);
                    setSaveError("");
                  }} />
              </label>
              <div className="oc-reschedule-slot-heading">
                <strong>Available time slots</strong>
                <button type="button" className="oc-reschedule-refresh" disabled={locked || !validDay}
                  onClick={refreshSlots}>Refresh slots</button>
              </div>
              {!validDay ? (
                <p className="oc-reschedule-note">Choose a date within the next 30 days.</p>
              ) : slotError ? (
                <p className="oc-reschedule-error" role="alert">{slotError}</p>
              ) : !data ? (
                <p className="oc-reschedule-note" role="status">Checking availability…</p>
              ) : slots.length ? (
                <div className="oc-reschedule-slots" aria-label="Available arrival times">
                  {slots.map(slot => (
                    <button type="button" key={slot.time} className={"oc-reschedule-slot" + (time === slot.time ? " selected" : "")}
                      aria-pressed={time === slot.time} disabled={locked}
                      onClick={() => { setTime(slot.time); setSaveError(""); }}>
                      {appointmentTime(slot.time)}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="oc-reschedule-note" role="status">No free non-overlapping slots on this date. Choose another date.</p>
              )}
              {data && <small className="oc-reschedule-note">
                Estimated service duration: {appointmentDuration(data.duration_minutes)}.
                Availability will be checked again when a contractor is assigned.
              </small>}
              {saveError && <p className="oc-reschedule-error" role="alert">{saveError}</p>}
              <div className="oc-reschedule-actions">
                <button type="submit" className="primary" disabled={!validSlot || locked}>
                  {submitting ? "Saving…" : "Confirm reschedule"}
                </button>
                <button type="button" className="outline" onClick={close} disabled={submitting}>Cancel</button>
              </div>
            </>
          )}
        </form>
      )}
    </dialog>
  );
}

// =========================================================
// MY BOOKINGS
// =========================================================

const BOOKING_FILTERS = [
  { id: "ALL", label: "All", statuses: null },
  { id: "UPCOMING", label: "Upcoming", statuses: ["PENDING", "CONFIRMED", "ASSIGNED"] },
  { id: "IN_PROGRESS", label: "In progress", statuses: ["IN_PROGRESS"] },
  { id: "COMPLETED", label: "Completed", statuses: ["SERVICE_COMPLETED", "PAID", "COMPLETED"] },
  { id: "CANCELLED", label: "Cancelled", statuses: ["CANCELLED"] },
];

function matchesBookingFilter(booking, filterId) {
  const filter = BOOKING_FILTERS.find((item) => item.id === filterId);
  return !filter?.statuses || filter.statuses.includes(booking.status);
}

export default function MyBookings({
  bookings,
  setPage,
  rupees,
  busy,
  payBooking,
  recoverBookingPayment,
  paymentState,
  reviewBooking,
  api,
  loadBookings,
  setError,
  trackingId,
  setTrackingId,
  bookingLastUpdated,
  bookingAutoRefreshFailed = false,
  onRebook,
}) {
  // Booking API receipts can use string IDs while the list uses numbers.
  const tracked = trackingId == null ? undefined :
    bookings.find((booking) => String(booking.id) === String(trackingId));

  const [bookingFilter, setBookingFilter] = React.useState("ALL");
  const filteredBookingCount = bookings.filter((booking) =>
    matchesBookingFilter(booking, bookingFilter)
  ).length;
  const [downloadingId, setDownloadingId] = React.useState(null);

  const receiptLock = React.useRef(false);
  const [complaintId, setComplaintId] = React.useState(null);
  const [complaintText, setComplaintText] = React.useState("");
  const [complaintPhotos, setComplaintPhotos] = React.useState([]);
  const complaintPhotoInput = React.useRef(null);
  const [rescheduleTarget, setRescheduleTarget] = React.useState(null);
  const liveRescheduleBooking = rescheduleTarget && bookings.find(
    booking => String(booking.id) === String(rescheduleTarget.id)
  );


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

  async function submitComplaint(booking) {
    if (busy || complaintText.trim().length < 1) return;
    const data = new FormData();
    data.append("description", complaintText.trim());
    complaintPhotos.forEach((file) => data.append("photos", file));
    try {
      await api(`bookings/${booking.id}/complaint/`, data);
      setComplaintId(null);
      setComplaintText("");
      setComplaintPhotos([]);
      await loadBookings();
      setError("");
    } catch (error) {
      setError(error.message);
    }
  }

  async function acceptCorrection(booking) {
    if (busy) return;
    try {
      await api(`bookings/${booking.id}/accept-correction/`, {});
      await loadBookings();
      setError("");
    } catch (error) {
      setError(error.message);
    }
  }

  return (
    <section className={"booking-page oc-bookings-page" + (tracked ? " is-tracking" : "")}>
      <div className="oc-bookings-toolbar">
        <div className="oc-bookings-title">
          {tracked && (
            <button type="button" className="oc-track-back" disabled={busy}
              onClick={() => { setTrackingId(null); window.scrollTo(0, 0); }}>
              ← My bookings
            </button>
          )}
          <h1>{tracked ? "Track booking" : "My bookings"}</h1>
          {!tracked && <p>Track your service requests, schedules and payments.</p>}
        </div>
        <div className="oc-bookings-refresh">
          <button type="button" className="outline" disabled={busy} onClick={loadBookings}>Refresh status</button>
          <small>{busy ? "Updates paused" : bookingAutoRefreshFailed ? "Live connection interrupted · reconnecting" :
            bookingLastUpdated != null ? "Updated " + new Date(bookingLastUpdated).toLocaleTimeString("en-IN", {
              hour: "numeric", minute: "2-digit",
            }) : "Auto-updates every 10 seconds"}</small>
        </div>
      </div>
      {bookingAutoRefreshFailed && (
        <p className="oc-track-warning" role="status">Live updates are reconnecting. The last received status remains visible while the connection recovers.</p>
      )}

      {!tracked && (
        <div role="group" aria-label="Filter bookings by status"
          style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
          {BOOKING_FILTERS.map((filter) => (
            <button key={filter.id} type="button"
              className={bookingFilter === filter.id ? "primary" : "outline"}
              aria-pressed={bookingFilter === filter.id}
              disabled={busy}
              style={{ borderRadius: 24, minHeight: 39, padding: "8px 16px", whiteSpace: "nowrap" }}
              onClick={() => setBookingFilter(filter.id)}>
              {filter.label}
            </button>
          ))}
        </div>
      )}

      <div className={tracked ? "oc-bookings-layout" : "oc-bookings-list"}>
        {tracked && <TrackingStatus booking={tracked} />}
        {tracked && <CompactTimeline booking={tracked} />}
        <div className="oc-track-sidebar">
          {!tracked && bookings.length > 0 && filteredBookingCount === 0 && (
            <div className="empty" role="status">
              No bookings in this category.
              <button type="button" className="outline" disabled={busy}
                onClick={() => setBookingFilter("ALL")}>View all bookings</button>
            </div>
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
              (tracked || matchesBookingFilter(booking, bookingFilter)) && (
              <article className="booking-row oc-booking-summary" key={booking.id}>
                <div className="oc-booking-info">
                  <small className="oc-booking-reference">
                    {bookingReference(booking)}

                    {orderReference(booking) && (
                      <>
                        {" · "}
                        {orderReference(booking)}
                      </>
                    )}
                  </small>

                  <h3>{booking.service_name}</h3>
                  <div className="oc-booking-facts">
                    <div>
                      <small>Appointment</small>
                      <strong>{appointmentDate(booking.scheduled_date)} · {appointmentTime(booking.scheduled_time)}</strong>
                      {appointmentDuration(booking.duration_minutes ?? booking.booked_duration_minutes) && (
                        <small className="oc-booking-duration">Est. {appointmentDuration(booking.duration_minutes ?? booking.booked_duration_minutes)}</small>
                      )}
                    </div>
                    <div>
                      <small>Service address</small>
                      <p>{booking.address || "Address unavailable"}</p>
                    </div>
                  </div>
                </div>

                <div className="oc-booking-actions">
                  <div className="oc-booking-price">
                    {!tracked && <span className={"status " + String(booking.status ?? "").toLowerCase()}>
                      {trackingInfo(booking)[0]}
                    </span>}
                    <div><small>Service total</small><strong>{rupees(booking.price)}</strong></div>
                  </div>

                  <AssignmentUpdate booking={booking} />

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

                  {canRescheduleBooking(booking) && (
                    <button type="button" className="outline"
                      disabled={busy} onClick={() => setRescheduleTarget(booking)}>
                      Reschedule booking
                    </button>
                  )}

                  <PaymentAction
                    booking={booking}
                    busy={busy}
                    paymentState={paymentState}
                    payBooking={payBooking}
                    recoverBookingPayment={recoverBookingPayment}
                  />

                  {booking.status === "SERVICE_COMPLETED" && !booking.complaint && (
                    <button
                      type="button"
                      className="outline"
                      disabled={busy}
                      onClick={() => {
                        setComplaintId(booking.id);
                        setError("");
                      }}
                    >
                      Report an issue
                    </button>
                  )}

                  {booking.complaint && (
                    <div className="booking-complaint">
                      <strong>Work issue: {booking.complaint.status.replaceAll("_", " ").toLowerCase()}</strong>
                      <p>{booking.complaint.description}</p>
                      {booking.complaint.admin_note && <p><b>Correction requested:</b> {booking.complaint.admin_note}</p>}
                      {booking.complaint.photos?.length > 0 && (
                        <div className="complaint-photos">
                          {booking.complaint.photos.map((photo, index) => <a key={photo} href={photo} target="_blank" rel="noreferrer"><img src={photo} alt={`Complaint photo ${index + 1}`} /></a>)}
                        </div>
                      )}
                      {booking.complaint.status === "OPEN" && <small>Our admin team is reviewing this issue. Payment is paused.</small>}
                      {booking.complaint.status === "SENT_TO_CONTRACTOR" && <small>The contractor has been asked to correct the work. Payment is paused.</small>}
                      {booking.complaint.status === "CORRECTION_SUBMITTED" && (
                        <>
                          <small>The contractor says the correction is complete. Review it before paying.</small>
                          <button type="button" className="primary" disabled={busy} onClick={() => acceptCorrection(booking)}>Accept corrected work</button>
                          <button type="button" className="outline" disabled={busy} onClick={() => { setComplaintId(booking.id); setComplaintText(""); }}>Still not satisfied</button>
                        </>
                      )}
                      {booking.complaint.status === "CLOSED" && <small>You accepted the corrected work. Payment is available above.</small>}
                    </div>
                  )}

                  {complaintId === booking.id && (
                    <div className="booking-complaint-form">
                      <label>
                        Describe what needs to be fixed
                        <textarea maxLength={2000} value={complaintText} onChange={(event) => setComplaintText(event.target.value)} />
                      </label>
                      <label>
                        Add photos (up to 5, JPEG/PNG/WebP, max 5 MB each)
                        <input
                          ref={complaintPhotoInput}
                          className="complaint-photo-input"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          onChange={(event) => setComplaintPhotos(Array.from(event.target.files || []).slice(0, 5))}
                        />
                        <button type="button" className="outline complaint-photo-picker" onClick={() => complaintPhotoInput.current?.click()}>
                          Choose photos
                        </button>
                        <small>{complaintPhotos.length ? complaintPhotos.map((file) => file.name).join(", ") : "No photos selected"}</small>
                      </label>
                      <button type="button" className="primary" disabled={busy || !complaintText.trim()} onClick={() => submitComplaint(booking)}>Send to admin</button>
                      <button type="button" className="outline" disabled={busy} onClick={() => setComplaintId(null)}>Cancel</button>
                    </div>
                  )}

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

                      {onRebook && (
                        <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() => onRebook(booking)}
                        >
                          Book again
                        </button>
                      )}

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

                      {SHOW_BOOKING_CARD_RECEIPTS && (<>
                      {hasReceipt(booking) && (
                        <CustomerInvoice
                          booking={booking}
                          busy={busy || downloadingId !== null}
                          onDownload={() => downloadReceipt(booking)}
                        />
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
                      </>)}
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
              )
            ))
          )}

          {tracked && <ContractorDetails booking={tracked} />}
        </div>
      </div>
      {rescheduleTarget && (
        <RescheduleDialog key={rescheduleTarget.id}
          booking={liveRescheduleBooking || rescheduleTarget}
          eligible={canRescheduleBooking(liveRescheduleBooking)}
          busy={busy} api={api}
          onClose={() => setRescheduleTarget(null)}
          onDone={() => {
            setRescheduleTarget(null);
            // The existing portal reloads the server list, including admin status.
            loadBookings();
          }} />
      )}
    </section>
  );
}

// Share the existing PDF receipt generator with the customer profile.
export { downloadReceipt };
