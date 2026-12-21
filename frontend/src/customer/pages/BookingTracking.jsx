import React from "react";
import "./BookingTracking.css";

const BOOKING_STAGES = [
  "PENDING",
  "CONFIRMED",
  "ASSIGNED",
  "IN_PROGRESS",
  "SERVICE_COMPLETED",
  "PAID",
  "COMPLETED",
];

export default function BookingTracking({
  booking,
  refresh,
  busy = false,
}) {
  const {
    status,
    contractor_contact: contact,
    awaiting_reassignment: declined,
  } = booking;

  const cancelled = status === "CANCELLED";

  const paid = [
    "DEMO_PAID",
    "TEST_PAID",
    "PAID",
  ].includes(booking.payment_status);

  const settled =
    booking.settlement_status === "DEMO_SETTLED";

  const stage = BOOKING_STAGES.indexOf(status);

  const paymentStep =
    booking.payment_status === "DEMO_PAID"
      ? "Customer payment (demo)"
      : booking.payment_status === "TEST_PAID"
        ? "Customer payment (test)"
        : "Customer payment";

  const settlementStep = settled
    ? "Admin settlement (demo)"
    : "Provider settlement";

  const steps = [
    ["Booking requested", true],

    ["Admin confirmation", stage >= 1],

    ["Contractor assignment", stage >= 2],

    ["Contractor acceptance", stage >= 3],

    ["Service completion", stage >= 4],

    [paymentStep, paid],

    ["Customer rating", Boolean(booking.rating)],

    [settlementStep, settled],
  ];

  const next = steps.findIndex(
    ([, done]) => !done,
  );

  const updates = {
    PENDING:
      "Your request is waiting for admin confirmation.",

    CONFIRMED: declined
      ? "The contractor declined. Your booking is waiting for another contractor."
      : "Your booking is confirmed. The admin will assign a contractor.",

    ASSIGNED:
      "A contractor has been assigned and is yet to accept.",

    IN_PROGRESS:
      "Your contractor accepted the booking. You can contact them below.",

    SERVICE_COMPLETED:
      "Your contractor marked the service complete. Accept the completed service and proceed with secure payment.",

    PAID: booking.rating
      ? "Payment recorded. Provider settlement is pending."
      : "Payment recorded. Please rate the completed service.",

    COMPLETED:
      "Your booking has been completed.",

    CANCELLED:
      "This booking was cancelled. No further service is scheduled.",
  };

  return (
    <section className="booking-tracking">
      <header>
        <h1>Booking progress</h1>

        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={refresh}
        >
          Refresh status
        </button>
      </header>

      <p>
        {updates[status] ||
          "Refresh to view the latest booking status."}
      </p>

      {paid && booking.receipt?.is_test_payment && (
        <p className="payment-test-notice">
          This is a simulated payment.
          No real money was charged.
        </p>
      )}

      {booking.payment_status ===
        "PAYMENT_REVIEW_REQUIRED" && (
        <p className="payment-feedback payment-feedback-pending">
          Payment information requires review.
          Please contact support before paying again.
        </p>
      )}

      {contact && (
        <div className="tracking-contact">
          <strong>{contact.name}</strong>

          {contact.phone && (
            <a href={"tel:" + contact.phone}>
              {contact.phone}
            </a>
          )}

          {contact.email && (
            <a href={"mailto:" + contact.email}>
              {contact.email}
            </a>
          )}
        </div>
      )}

      {cancelled ? (
        <p>
          Payment {paid ? "recorded" : "not recorded"}
          {" · "}
          Settlement{" "}
          {settled ? "recorded" : "not recorded"}
        </p>
      ) : (
        <ol>
          {steps.map(([label, done], index) => (
            <li
              key={label}
              className={done ? "done" : ""}
              aria-current={
                index === next
                  ? "step"
                  : undefined
              }
            >
              <span aria-hidden="true">
                {done ? "✓" : index + 1}
              </span>

              {label}

              <small>
                {done
                  ? "Done"
                  : index === next
                    ? "Pending"
                    : "Upcoming"}
              </small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
