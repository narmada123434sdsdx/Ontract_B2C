import React, { useState } from "react";

import {
    bookingState,
    hasRating,
    matchingContractors
} from "./bookingWorkflow";

import AdminBookingDetails from "./AdminBookingDetails";
import "../styles/admin-workflow.css";

const reference = id =>
    "ON-" + String(id).padStart(5, "0");

function formatDate(date) {
    if (!date) return "—";

    const [year, month, day] = date.split("-").map(Number);

    return new Date(year, month - 1, day)
        .toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
}

const cancelable = [
    "PENDING",
    "CONFIRMED",
    "ASSIGNED",
    "IN_PROGRESS"
];

function BookingAction({
    booking,
    busy,
    assign,
    contractors,
    updateStatus,
    settle,
    route
}) {
    const [selected, setSelected] = useState("");

    const eligible = matchingContractors(
        booking,
        contractors
    );

    const validSelection =
        selected === "auto" ||
        eligible.some(c => String(c.id) === selected);

    return (
        <div className="ad-booking-action">

            {booking.status === "PENDING" && (
                <button
                    className="ad-primary"
                    disabled={busy}
                    onClick={() =>
                        updateStatus(booking.id, "CONFIRMED")
                    }
                >
                    Confirm booking
                </button>
            )}

            {booking.status === "CONFIRMED" && (
                eligible.length ? (
                    <>
                        <label className="ad-assignment-label">
                            {eligible.length} matching contractors
                        </label>

                        <select
                            value={validSelection ? selected : ""}
                            disabled={busy}
                            onChange={e =>
                                setSelected(e.target.value)
                            }
                        >
                            <option value="">
                                Select contractor
                            </option>

                            <option value="auto">
                                Auto match category
                            </option>

                            {eligible.map(c => (
                                <option
                                    key={c.id}
                                    value={String(c.id)}
                                >
                                    {c.name}
                                </option>
                            ))}
                        </select>

                        <button
                            className="ad-primary"
                            disabled={busy || !validSelection}
                            onClick={() =>
                                assign(booking.id, selected)
                            }
                        >
                            Assign contractor
                        </button>

                        <small>
                            Availability checked when assigning.
                        </small>
                    </>
                ) : (
                    <>
                        <p className="ad-match-warning">
                            No active contractor matches this category.
                        </p>

                        {route && (
                            <button
                                disabled={busy}
                                onClick={() => route("Contractors")}
                            >
                                View contractors
                            </button>
                        )}
                    </>
                )
            )}

            {booking.status === "PAID" && hasRating(booking) && (
                <button
                    className="ad-primary"
                    disabled={busy}
                    onClick={() => settle(booking.id)}
                >
                    Close &amp; demo settle
                </button>
            )}

            {!["PENDING", "CONFIRMED"].includes(booking.status) &&
                !(booking.status === "PAID" && hasRating(booking)) && (
                    <span className="ad-action-note">
                        {bookingState(booking).next}
                    </span>
                )}

            {cancelable.includes(booking.status) && (
                <button
                    className="ad-cancel-link"
                    disabled={busy}
                    onClick={() =>
                        updateStatus(booking.id, "CANCELLED")
                    }
                >
                    Cancel booking
                </button>
            )}

        </div>
    );
}

export default function AdminBookingTable({
    visible = [],
    money,
    busy,
    assign,
    contractors = [],
    updateStatus,
    settle,
    loading,
    route
}) {
    const [expanded, setExpanded] = useState(null);

    const active = visible.find(
        booking => booking.id === expanded
    );

    return (
        <>
            <div className="ad-table-wrap">

                <table className="ad-table ad-bookings-table">

                    <thead>
                        <tr>
                            <th>Booking / Service</th>
                            <th>Customer</th>
                            <th>Schedule</th>
                            <th>Amount</th>
                            <th>Stage / Responsible</th>
                            <th>Contractor</th>
                            <th>Next action</th>
                        </tr>
                    </thead>

                    <tbody>
                        {visible.map(booking => {

                            const state = bookingState(booking);

                            return (
                                <tr key={booking.id}>

                                    <td>
                                        <b>{reference(booking.id)}</b>

                                        <small>
                                            {booking.service_name}
                                        </small>

                                        <button
                                            className="ad-detail-link"
                                            onClick={() =>
                                                setExpanded(booking.id)
                                            }
                                        >
                                            View details →
                                        </button>
                                    </td>

                                    <td>
                                        <b>{booking.customer_name}</b>
                                        <small>{booking.phone}</small>
                                    </td>

                                    <td>
                                        {formatDate(booking.scheduled_date)}

                                        <small>
                                            {booking.scheduled_time?.slice(0, 5) || "—"}
                                        </small>
                                    </td>

                                    <td>
                                        <b>{money(booking.price)}</b>
                                    </td>

                                    <td>
                                        <span
                                            className={`ad-status ${
                                                booking.status.toLowerCase()
                                            } ${
                                                state.owner === "Admin"
                                                    ? "admin-needed"
                                                    : ""
                                            }`}
                                        >
                                            {state.label}
                                        </span>

                                        {state.owner !== "—" && (
                                            <small className="ad-owner-label">
                                                {state.owner} action
                                            </small>
                                        )}
                                    </td>

                                    <td>
                                        {booking.contractor_name || "Unassigned"}
                                    </td>

                                    <td>
                                        <BookingAction
                                            key={booking.status}
                                            booking={booking}
                                            busy={busy}
                                            assign={assign}
                                            contractors={contractors}
                                            updateStatus={updateStatus}
                                            settle={settle}
                                            route={route}
                                        />
                                    </td>

                                </tr>
                            );
                        })}
                    </tbody>

                </table>

                {!visible.length && (
                    <p className="ad-empty">
                        {loading
                            ? "Loading..."
                            : "No bookings in this queue."}
                    </p>
                )}

            </div>

            {active && (
                <AdminBookingDetails
                    key={active.id}
                    booking={active}
                    onClose={() => setExpanded(null)}
                />
            )}
        </>
    );
}