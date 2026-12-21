import React from "react";
import "./BookingTracking.css";

export default function BookingTracking({ booking, refresh }) {
  const { status, contractor_contact: contact, awaiting_reassignment: declined } = booking;
  const cancelled = status === "CANCELLED";
  const paid = booking.payment_status === "DEMO_PAID";
  const settled = booking.settlement_status === "DEMO_SETTLED";
  const stage = ["PENDING", "CONFIRMED", "ASSIGNED", "IN_PROGRESS", "SERVICE_COMPLETED", "PAID", "COMPLETED"].indexOf(status);
  const steps = [
    ["Booking requested", true],
    ["Admin confirmation", stage >= 1],
    ["Contractor assignment", stage >= 2],
    ["Contractor acceptance", stage >= 3],
    ["Service completion", stage >= 4],
    ["Customer payment (demo)", paid],
    ["Customer rating", Boolean(booking.rating)],
    ["Admin settlement (demo)", settled],
  ];
  const next = steps.findIndex(([, done]) => !done);
  const updates = {
    PENDING: "Your request is waiting for admin confirmation.",
    CONFIRMED: declined
      ? "The contractor declined. Your booking is confirmed and waiting for another contractor."
      : "Your booking is confirmed. The admin will assign a contractor.",
    ASSIGNED: "A contractor has been assigned and is yet to accept.",
    IN_PROGRESS: "Your contractor accepted the booking. You can contact them below.",
    SERVICE_COMPLETED: "Your contractor marked the service complete. Accept and pay above when ready.",
    PAID: booking.rating ? "Payment recorded. Admin settlement is pending." : "Payment recorded. Rate the service above so the admin can settle it.",
    COMPLETED: "The admin settled the booking. No further action is needed.",
    CANCELLED: "This booking was cancelled. No further service is scheduled.",
  };
  return (
    <section className="booking-tracking">
      <header>
        <h1>Booking progress</h1>
        <button className="outline" onClick={refresh}>Refresh status</button>
      </header>
      <p>{updates[status]}</p>
      {contact && (
        <div className="tracking-contact">
          <strong>{contact.name}</strong>
          <a href={"tel:" + contact.phone}>{contact.phone}</a>
          <a href={"mailto:" + contact.email}>{contact.email}</a>
        </div>
      )}
      {cancelled ? (
        <p>Payment {paid ? "recorded" : "not recorded"} · Settlement {settled ? "recorded" : "not recorded"}</p>
      ) : (
        <ol>
          {steps.map(([label, done], index) => (
            <li key={label} className={done ? "done" : ""} aria-current={index === next ? "step" : undefined}>
              <span aria-hidden="true">{done ? "✓" : index + 1}</span>
              {label}
              <small>{done ? "Done" : index === next ? "Pending" : "Upcoming"}</small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
