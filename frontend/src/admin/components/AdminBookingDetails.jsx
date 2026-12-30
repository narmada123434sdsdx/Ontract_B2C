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
    const [autoTracking, setAutoTracking] = useState(null);
    const [autoTrackingError, setAutoTrackingError] = useState("");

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

    useEffect(() => {
        let active = true;

        async function refreshTracking() {
            try {
                const result = await api("admin/bookings/" + id + "/auto-assignment/");
                if (!active) return;
                setAutoTracking(result);
                setAutoTrackingError("");
            } catch (requestError) {
                if (active) setAutoTrackingError(requestError.message);
            }
        }

        const handlePortalChange = () => { void refreshTracking(); };
        refreshTracking();
        window.addEventListener("ontract:portal-data-changed", handlePortalChange);
        return () => {
            active = false;
            window.removeEventListener("ontract:portal-data-changed", handlePortalChange);
        };
    }, [id]);

    const b = details || booking;
    const status = bookingState(b);

    async function stopAutomaticAssignment() {
        if (!window.confirm("Stop automatic assignment and return this booking to the admin queue?")) return;
        setAutoTrackingError("");
        try {
            const result = await api(
                "admin/bookings/" + id + "/auto-assignment/stop/",
                {},
            );
            setAutoTracking(result);
        } catch (requestError) {
            setAutoTrackingError(requestError.message);
        }
    }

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

                <section className="abd-card abd-auto-assignment" aria-live="polite">
                    <div className="abd-section-heading">
                        <h3>Automatic assignment tracking</h3>
                        {autoTracking?.run && <span>{autoTracking.run.status.replaceAll("_", " ")}</span>}
                    </div>
                    {autoTrackingError ? (
                        <p className="abd-info">Tracking is temporarily unavailable: {autoTrackingError}</p>
                    ) : !autoTracking?.run ? (
                        <p className="abd-info">No automatic assignment run has been started for this booking.</p>
                    ) : <>
                        {autoTracking.run.status === "RUNNING" && !autoTracking.worker?.healthy && <p className="abd-error" role="status">The automatic assignment worker has not checked in recently. Offers may not advance on time.</p>}
                        {autoTracking.run.status === "RUNNING" && <button type="button" className="abd-auto-stop" onClick={stopAutomaticAssignment}>Stop automation and choose manually</button>}
                        <p className="abd-auto-current">
                            {autoTracking.run.status === "RUNNING" && autoTracking.run.current_contractor_name
                                ? <>Waiting for <strong>{autoTracking.run.current_contractor_name}</strong> to respond. {autoTracking.run.seconds_remaining} seconds remain; attempt {autoTracking.run.attempts.length} of {autoTracking.run.candidate_count}.</>
                                : autoTracking.run.status === "ACCEPTED"
                                    ? <>Accepted by <strong>{autoTracking.run.attempts.find(row => row.status === "IN_PROGRESS")?.contractor_name || autoTracking.run.current_contractor_name || "contractor"}</strong>.</>
                                    : autoTracking.run.status === "EXHAUSTED"
                                        ? "No available contractor accepted within the response window. The booking is back in the admin queue for manual assignment."
                                        : autoTracking.run.status === "CANCELLED"
                                            ? "This automatic assignment run was cancelled with the booking."
                                            : autoTracking.run.status === "OVERRIDDEN"
                                                ? "This run ended because the booking was changed outside automatic assignment."
                                                : "Automatic assignment is not waiting on a contractor."}
                        </p>
                        <p className="abd-history-note">
                            Started {stamp(autoTracking.run.started_at)} · Response window {autoTracking.run.response_timeout_seconds} seconds
                        </p>
                        {autoTracking.run.attempts.length > 0 && <ol className="abd-auto-attempts">
                            {autoTracking.run.attempts.map(attempt => <li key={attempt.attempt_number}>
                                <div>
                                    <strong>Attempt {attempt.attempt_number}: {attempt.contractor_name}</strong>
                                    <span className={"abd-auto-status " + attempt.status.toLowerCase()}>{attempt.status.replaceAll("_", " ")}</span>
                                </div>
                                <small>Offered {stamp(attempt.offered_at)}{attempt.response_deadline ? " · Deadline " + stamp(attempt.response_deadline) : ""}{attempt.responded_at ? " · Updated " + stamp(attempt.responded_at) : ""}</small>
                                <small>Rank {attempt.ranking_position} · Rating {attempt.ranking?.average_rating ?? "New"} ({attempt.ranking?.rating_count ?? 0} reviews) · Acceptance {Math.round((attempt.ranking?.acceptance_rate ?? 0) * 100)}% · {attempt.ranking?.completed_jobs ?? 0} completed jobs</small>
                            </li>)}
                        </ol>}
                    </>}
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
