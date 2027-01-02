import React, {useEffect,useState} from "react";
import api from "../adminApi";
import {bookingState, hasRating} from "./bookingWorkflow";
import "../styles/admin-workflow.css";
import AdminBookingDetails from "./AdminBookingDetails";

const reference = id => "ON-" + String(id).padStart(5, "0");
const orderReference = id => "ORD-" + String(id).padStart(5, "0");
const orderKey = booking => booking.order_id == null
    ? "booking-" + booking.id
    : "order-" + booking.order_id;

export function groupBookingOrders(bookings) {
    const groups = new Map();
    for (const booking of bookings) {
        const key = orderKey(booking);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(booking);
    }
    return groups;
}
function formatDate(date) {
    if (!date) return "—";
    const [year, month, day] = date.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("en-IN", {day: "2-digit", month: "short", year: "numeric"});
}
const cancelable = ["PENDING", "CONFIRMED", "ASSIGNED", "IN_PROGRESS"];

function BookingAction({booking, busy, assign, contractors, updateStatus, settle, route}) {
    const [selected, setSelected] = useState("");
    const [eligible, setEligible] = useState([]);
    const [eligibilityLoading, setEligibilityLoading] = useState(false);
    const [eligibilityError, setEligibilityError] = useState("");
    const [refresh,setRefresh] = useState(0);
    useEffect(()=>{
        if(booking.status!=="CONFIRMED" || busy) return;
        let active=true;
        setEligibilityLoading(true);setEligibilityError("");setEligible([]);
        api("admin/bookings/"+booking.id+"/available-contractors/")
            .then(rows=>{if(active)setEligible(rows);})
            .catch(e=>{if(active)setEligibilityError(e.message);})
            .finally(()=>{if(active)setEligibilityLoading(false);});
        return ()=>{active=false;};
    },[booking,busy,refresh]);
    const validSelection = selected === "auto" || eligible.some(c => String(c.id) === selected);
    return <div className="ad-booking-action">
        {booking.status === "PENDING" && <button className="ad-primary" disabled={busy} onClick={() => updateStatus(booking.id, "CONFIRMED")}>Confirm booking</button>}
        {booking.status === "CONFIRMED" && (eligibilityLoading || busy ? <small>Checking availability…</small> : eligibilityError ? <>
            <p className="ad-match-warning">{eligibilityError}</p>
            <button onClick={()=>setRefresh(n=>n+1)}>Retry availability</button>
        </> : eligible.length ? <>
            <label className="ad-assignment-label" htmlFor={`assign-${booking.id}`}>{eligible.length} available {eligible.length === 1 ? "contractor" : "contractors"}</label>
            <select id={`assign-${booking.id}`} value={validSelection ? selected : ""} disabled={busy} onChange={e => setSelected(e.target.value)}>
                <option value="">Select contractor</option>
                <option value="auto">Auto-assign by ranking, with timed offers</option>
                {eligible.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
            <button className="ad-primary" disabled={busy || !validSelection} onClick={() => assign(booking.id, selected)}>
                {selected === "auto" ? "Start automatic assignment" : "Assign contractor"}
            </button>
            <small>Full service duration checked again on assignment.</small>
            <button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Refresh availability</button>
        </> : <>
            <p className="ad-match-warning">No matching contractor is available for the full service time.</p>
            <button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Refresh availability</button>
            {route && <button disabled={busy} onClick={() => route("Contractors")}>View contractors</button>}
        </>)}
        {booking.status === "PAID" && hasRating(booking) && <button className="ad-primary" disabled={busy} onClick={() => settle(booking.id)}>Close &amp; demo settle</button>}
        {!["PENDING","CONFIRMED"].includes(booking.status) && !(booking.status === "PAID" && hasRating(booking)) &&
            <span className="ad-action-note">{bookingState(booking).next}</span>}
        {cancelable.includes(booking.status) && <button className="ad-cancel-link" disabled={busy} onClick={() => updateStatus(booking.id, "CANCELLED")}>Cancel booking</button>}
    </div>;
}

export default function AdminBookingTable({
    visible, allBookings=visible, manageOrders=false, filterKey="",
    money, busy, assign, contractors, updateStatus, settle, loading, route, refresh
}) {
    const [expanded, setExpanded] = useState(null);
    const [orderType, setOrderType] = useState("ALL");
    const [orderPage, setOrderPage] = useState(1);
    const [ordersPerPage, setOrdersPerPage] = useState(10);
    useEffect(() => {
        setOrderPage(1);
        setExpanded(null);
    }, [filterKey]);

    // Use all bookings before search, status filters or pagination to identify
    // a real multi-service order. A legacy booking with no order is single.
    const completeGroups = groupBookingOrders(allBookings);
    const matchingGroups = [...groupBookingOrders(visible).entries()].map(([key, bookings]) => ({
        key, bookings, all: completeGroups.get(key) || bookings
    }));
    const isMultiple = group => group.all.length > 1;
    const matchesType = group => orderType === "ALL" ||
        (orderType === "MULTIPLE" ? isMultiple(group) : !isMultiple(group));
    const filtered = manageOrders ? matchingGroups.filter(matchesType) : matchingGroups;
    const totalPages = Math.max(1, Math.ceil(filtered.length / ordersPerPage));
    const currentPage = Math.min(orderPage, totalPages);
    const groups = manageOrders
        ? filtered.slice((currentPage - 1) * ordersPerPage, currentPage * ordersPerPage)
        : filtered;
    const active = groups.flatMap(g => g.bookings).find(booking => booking.id === expanded);
    const multipleCount = matchingGroups.filter(isMultiple).length;
    const typeOptions = [
        ["ALL", "All orders", matchingGroups.length],
        ["SINGLE", "Single-service", matchingGroups.length - multipleCount],
        ["MULTIPLE", "Multi-service", multipleCount],
    ];
    function selectType(type) {
        setOrderType(type);
        setOrderPage(1);
        setExpanded(null);
    }
    return <>
    {manageOrders && <div className="ad-booking-queue" aria-label="Filter by order type">
        {typeOptions.map(([key, label, count]) => <button key={key} type="button"
            className={"ad-queue-chip" + (orderType === key ? " active" : "")}
            aria-pressed={orderType === key} disabled={busy || loading}
            onClick={() => selectType(key)}>{label}<strong>{loading ? "—" : count}</strong></button>)}
    </div>}
    <div className="ad-table-wrap">
        <table className="ad-table ad-bookings-table">
            <thead><tr>{["Booking / Service", "Customer", "Schedule", "Amount", "Stage / Responsible", "Contractor", "Next action"].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{groups.map(group => <React.Fragment key={group.key}>
            {group.bookings[0].order_id != null && <tr><td colSpan={7} style={{background:"#e9f4ee",padding:"12px 14px",color:"#065d4c"}}>
                <b>{group.bookings[0].order_reference || orderReference(group.bookings[0].order_id)}</b>
                <span style={{marginLeft:12,fontSize:12}}>{isMultiple(group)?"Multi-service order":"Single-service order"} · {group.all.length} service{group.all.length===1?"":"s"} · {money(group.all.reduce((total,b)=>total+Math.round(Number(b.price)*100),0)/100)}</span>
                {group.bookings.length !== group.all.length && <small>Showing {group.bookings.length} of {group.all.length} services (current filters)</small>}
            </td></tr>}
            {group.bookings.map(booking => {
                const state = bookingState(booking);
                return <React.Fragment key={booking.id}>
                    <tr>
                        <td><b>{booking.booking_reference || reference(booking.id)}</b><small>{booking.service_name}</small>{booking.order_id==null&&<small>Single-service booking</small>}<button className="ad-detail-link" aria-haspopup="dialog" onClick={() => setExpanded(booking.id)}>View details →</button></td>
                        <td><b>{booking.customer_name}</b><small>{booking.phone}</small></td>
                        <td>{formatDate(booking.scheduled_date)}<small>{booking.scheduled_time?.slice(0,5) || "—"}{(booking.booked_duration_minutes || booking.duration_minutes) ? " · "+(booking.booked_duration_minutes || booking.duration_minutes)+" min":""}</small></td>
                        <td><b>{money(booking.price)}</b></td>
                        <td><span className={`ad-status ${booking.status.toLowerCase()} ${state.owner === "Admin" ? "admin-needed" : ""}`}>{state.label}</span>{state.owner !== "—" && <small className="ad-owner-label">{state.owner} action</small>}</td>
                        <td>{booking.contractor_name || "Unassigned"}</td>
                        <td><BookingAction key={booking.status} booking={booking} busy={busy} assign={assign} contractors={contractors} updateStatus={updateStatus} settle={settle} route={route}/></td>
                    </tr>
                </React.Fragment>;
            })}</React.Fragment>)}</tbody>
        </table>
        {!groups.length && <p className="ad-empty">{loading ? "Loading…" : "No orders match these filters."}</p>}
    </div>
    {manageOrders && !loading && <div className="ad-pagination">
        <span>{filtered.length ? `Showing ${(currentPage-1)*ordersPerPage+1}–${Math.min(currentPage*ordersPerPage,filtered.length)} of ${filtered.length} orders` : "0 orders"}</span>
        <div><label>Orders <select aria-label="Orders per page" value={ordersPerPage}
            onChange={e=>{setOrdersPerPage(Number(e.target.value));setOrderPage(1);}}>
            {[10,25,50].map(n=><option key={n} value={n}>{n}</option>)}
        </select></label>
        <button disabled={busy||currentPage<=1} onClick={()=>setOrderPage(currentPage-1)}>Previous</button>
        <span>{currentPage} / {totalPages}</span>
        <button disabled={busy||currentPage>=totalPages} onClick={()=>setOrderPage(currentPage+1)}>Next</button></div>
    </div>}
    {active && <AdminBookingDetails key={active.id} booking={active} onClose={() => { setExpanded(null); refresh?.(); }}/>}
    </>;
}
