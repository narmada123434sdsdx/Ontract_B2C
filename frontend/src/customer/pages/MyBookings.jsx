import React from "react";
export default function MyBookings({bookings, setPage, rupees, busy, payDemo, reviewBooking, api, loadBookings, setError}) { return (<section className="booking-page"><div className="section-label">YOUR ACCOUNT</div><h1>My bookings</h1><p className="muted">Track your service requests and schedules.</p>{!bookings.length ? <div className="empty">No bookings yet.<button className="primary" onClick={() => setPage("home")}>Explore services</button></div> : bookings.map(b => <article className="booking-row" key={b.id}><div><small>ON-{String(b.id).padStart(5, "0")}</small><h3>{b.service_name}</h3><p>{b.scheduled_date} · {b.scheduled_time.slice(0, 5)} · {b.address}</p></div><div><span className={"status " + b.status.toLowerCase()}>{b.status}</span><strong>{rupees(b.price)}</strong>{b.status === "SERVICE_COMPLETED" && <button className="primary" disabled={busy} onClick={()=>payDemo(b)}>Accept & pay (demo)</button>}{b.status === "PAID" && <small>Demo paid · awaiting settlement</small>}{["PAID", "COMPLETED"].includes(b.status) && (b.rating ? <small>Rating: {b.rating}/5</small> : <button className="outline" disabled={busy} onClick={()=>reviewBooking(b)}>Rate service</button>)}{b.status === "PENDING" && <button className="outline" onClick={async () => { try {
            await api("bookings/" + b.id + "/cancel/", {});
            await loadBookings();
        }
        catch (e) {
            setError(e.message);
        } }}>Cancel</button>}</div></article>)}</section>); }
