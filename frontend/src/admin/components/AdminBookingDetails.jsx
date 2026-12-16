import React, { useEffect, useRef, useState } from "react";
import api from "../adminApi";

import {
    bookingState,
    hasRating,
    stages
} from "./bookingWorkflow";

import "../styles/admin-booking-details.css";

const reference = id =>
    "ON-" + String(id).padStart(5, "0");

const display = value =>
    value == null || value === "" ? "—" : String(value);

const money = value =>
    value == null || value === "" || !Number.isFinite(Number(value))
        ? "—"
        : Number(value).toLocaleString("en-IN", {
            style: "currency",
            currency: "INR"
        });

const stamp = value => {
    if (!value || !Number.isFinite(Date.parse(value))) {
        return "—";
    }

    return new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata"
    }).format(new Date(value));
};

const schedule = booking => {
    const date = booking.scheduled_date;
    const time = booking.scheduled_time?.slice(0, 5);

    if (!date) return "—";

    const formatted = Number.isFinite(Date.parse(date))
        ? new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium",
            timeZone: "UTC"
        }).format(new Date(date))
        : date;

    return time ? formatted + " · " + time : formatted;
};

function DetailsCard({ title, rows }) {
    return (
        <section className="abd-card">
            <h3>{title}</h3>

            <dl>
                {rows.map(([label, value]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{display(value)}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

function CurrentStage({ booking }) {

    const index = stages.findIndex(
        ([code]) => code === booking.status
    );

    if (booking.status === "CANCELLED") {
        return (
            <p className="abd-cancelled">
                Booking cancelled. No further action.
            </p>
        );
    }

    if (index < 0) {
        return <p>Current status: {display(booking.status)}</p>;
    }

    return (
        <ol className="abd-stages">
            {stages.map(([code, label], i) => (
                <li
                    key={code}
                    className={
                        i < index
                            ? "done"
                            : i === index
                                ? "current"
                                : ""
                    }
                    aria-current={i === index ? "step" : undefined}
                >
                    <span>
                        {i < index ? "✓" : i + 1}
                    </span>

                    <b>{label}</b>
                </li>
            ))}
        </ol>
    );
}

export default function AdminBookingDetails({ booking, onClose }) {
    if (!booking || booking.id == null) return null;

    return (
        <BookingDetailsPanel
            key={booking.id}
            booking={booking}
            onClose={onClose}
        />
    );
}

function BookingDetailsPanel({ booking, onClose }) {

    const dialog = useRef(null);

    const [details, setDetails] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);

    const id = booking.id;

    useEffect(() => {

        const element = dialog.current;

        if (element && !element.open) {
            element.showModal();
        }

        return () => {
            if (element?.open) {
                element.close();
            }
        };

    }, []);

    useEffect(() => {

        let current = true;

        setLoading(true);
        setError("");

        api("admin/bookings/" + id + "/details/")
            .then(result => {

                if (!current) return;

                if (
                    !result ||
                    String(result.id) !== String(id) ||
                    !Array.isArray(result.activity)
                ) {
                    throw new Error(
                        "Unexpected booking details response."
                    );
                }

                setDetails(result);
            })
            .catch(err => {

                if (current) {
                    setDetails(null);

                    setError(
                        err.status === 404
                            ? "Booking details API unavailable."
                            : err.message || "Could not load booking details."
                    );
                }
            })
            .finally(() => {

                if (current) {
                    setLoading(false);
                }
            });

        return () => {
            current = false;
        };

    }, [id, retry]);

    const b = details || booking;
    const status = bookingState(b);

    return (
        <dialog
            ref={dialog}
            className="abd-dialog"
            aria-labelledby="abd-title"
            onCancel={e => {
                e.preventDefault();
                onClose();
            }}
        >

            <header className="abd-header">

                <div>
                    <p className="abd-reference">
                        {reference(id)}
                    </p>

                    <h2 id="abd-title">
                        {b.service_name || "Booking details"}
                    </h2>

                    <span
                        className={
                            "ad-status " +
                            String(b.status || "").toLowerCase()
                        }
                    >
                        {status.label}
                    </span>
                </div>

                <button
                    className="abd-close"
                    onClick={onClose}
                    aria-label="Close booking details"
                >
                    ×
                </button>

            </header>

            <div className="abd-body">

                <div className="abd-meta">

                    <div>
                        <span>Booking amount</span>
                        <strong>{money(b.price)}</strong>
                    </div>

                    <div>
                        <span>Scheduled service</span>
                        <strong>{schedule(b)}</strong>
                    </div>

                    <div>
                        <span>Responsible</span>
                        <strong>
                            {status.owner === "—"
                                ? "No action"
                                : status.owner}
                        </strong>
                    </div>

                </div>

                <section className="abd-progress">

                    <h3>Booking progress</h3>

                    <CurrentStage booking={b} />

                    <p>
                        <strong>Next action:</strong> {status.next}
                    </p>

                </section>

                {loading && (
                    <p className="abd-info" role="status">
                        Loading booking details...
                    </p>
                )}

                {error && (
                    <div className="abd-error" role="alert">

                        <span>
                            {error} Showing booking-list details only.
                        </span>

                        <button
                            onClick={() => setRetry(n => n + 1)}
                        >
                            Retry
                        </button>

                    </div>
                )}

                <div className="abd-grid">

                    <DetailsCard
                        title="Customer details"
                        rows={[
                            ["Customer ID", b.customer_id],
                            ["Name", b.customer_name],
                            ["Email", b.customer_email],
                            ["Contact number", b.phone],
                            ["Service address", b.address]
                        ]}
                    />

                    <DetailsCard
                        title="Service & Contractor"
                        rows={[
                            ["Category", b.category_name],
                            ["Service", b.service_name],
                            ["Specifications", b.specifications],
                            ["Contractor ID", b.contractor_id],
                            [
                                "Contractor",
                                b.contractor_name || "Unassigned"
                            ],
                            ["Contact number", b.contractor_phone]
                        ]}
                    />

                </div>

                <DetailsCard
                    title="Payment & Settlement (Demo only)"
                    rows={[
                        ["Service price", money(b.price)],
                        ["Commission", money(b.commission_amount)],
                        [
                            "Commission rate",
                            b.commission_percent == null
                                ? "—"
                                : b.commission_percent + "%"
                        ],
                        ["Contractor earnings", money(b.provider_amount)],
                        [
                            "Payment status",
                            b.payment_status === "DEMO_PAID"
                                ? "Demo paid"
                                : b.payment_status === "UNPAID"
                                    ? "Not paid"
                                    : "—"
                        ],
                        [
                            "Settlement status",
                            b.settlement_status === "DEMO_SETTLED"
                                ? "Demo settled"
                                : b.settlement_status === "PENDING"
                                    ? "Pending"
                                    : "—"
                        ],
                        ["Payment reference", b.payment_reference],
                        ["Payment recorded", stamp(b.payment_at)],
                        ["Settlement recorded", stamp(b.settlement_at)]
                    ]}
                />

                <DetailsCard
                    title="Customer feedback"
                    rows={[
                        [
                            "Rating",
                            hasRating(b)
                                ? b.rating + " / 5"
                                : "Not submitted"
                        ],
                        ["Comment", b.review_comment]
                    ]}
                />

                <section className="abd-card">

                    <h3>Recorded activity (IST)</h3>

                    {details ? (
                        <ol className="abd-timeline">

                            {details.activity.map(event => (
                                <li key={event.id}>

                                    <span className="abd-event-dot" />

                                    <div>
                                        <strong>
                                            {display(event.title)}
                                        </strong>

                                        {event.detail && (
                                            <p>{event.detail}</p>
                                        )}

                                        <time dateTime={event.at}>
                                            {stamp(event.at)}
                                        </time>
                                    </div>

                                </li>
                            ))}

                        </ol>
                    ) : (
                        <p>
                            {loading
                                ? "Loading activity..."
                                : "Activity history unavailable."}
                        </p>
                    )}

                    <p className="abd-history-note">
                        Only recorded event timestamps are shown.
                    </p>

                </section>

            </div>

            <footer className="abd-footer">

                <button
                    disabled={loading}
                    onClick={() => setRetry(n => n + 1)}
                >
                    Refresh details
                </button>

                <button
                    className="ad-primary"
                    onClick={onClose}
                >
                    Done
                </button>

            </footer>

        </dialog>
    );
}