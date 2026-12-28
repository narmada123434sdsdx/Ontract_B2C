import React, { useEffect, useRef, useState } from "react";
import "./../styles/customer-booking-experience.css";

const text = value => String(value ?? "").trim();
const money = value => Number.isFinite(Number(value)) && value != null && value !== ""
  ? "₹" + Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—";
const bookingRef = booking => text(booking?.booking_reference) || (booking?.id != null ? "ON-" + String(booking.id).padStart(5, "0") : "");
const statusName = {
  PENDING: "Awaiting confirmation", CONFIRMED: "Booking confirmed", ASSIGNED: "Professional assigned",
  IN_PROGRESS: "Service in progress", SERVICE_COMPLETED: "Service completed", PAID: "Payment recorded",
  COMPLETED: "Booking closed", CANCELLED: "Cancelled",
};
const STEPS = [
  ["PENDING", "Request received"], ["CONFIRMED", "Booking confirmed"],
  ["ASSIGNED", "Professional assigned"], ["IN_PROGRESS", "Service in progress"],
  ["SERVICE_COMPLETED", "Service completed"], ["COMPLETED", "Booking closed"],
];
const stepFor = { PENDING:0, CONFIRMED:1, ASSIGNED:2, IN_PROGRESS:3, SERVICE_COMPLETED:4, PAID:4, COMPLETED:5 };

function dateLabel(value) {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || "Date not available";
  const d = new Date(date + "T00:00:00Z");
  return Number.isNaN(d.valueOf()) ? date : d.toLocaleDateString("en-IN", {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
}
function timeLabel(value) {
  const m = /^(\d{2}):(\d{2})/.exec(text(value));
  if (!m) return text(value) || "Time not available";
  const hour = Number(m[1]);
  return (hour % 12 || 12) + ":" + m[2] + (hour >= 12 ? " PM" : " AM");
}

// The actual field submitted to the existing backend is still "address".
// GPS gives an area estimate, not a verified entrance. Require a house/building
// or a deliberately completed full address if only GPS selected the area.
export function CartServiceAddress({ selectedLocation = "", selectedLocationSource = "", disabled = false }) {
  const [area, setArea] = useState(() => text(selectedLocation));
  const [house, setHouse] = useState("");
  const [landmark, setLandmark] = useState("");
  const [edited, setEdited] = useState(false);
  const areaRef = useRef(null);
  useEffect(() => {
    if (!edited) setArea(text(selectedLocation));
  }, [selectedLocation, edited]);
  const full = [text(house), text(area), text(landmark) && "Landmark: " + text(landmark)].filter(Boolean).join(", ");
  const requiresHouse = selectedLocationSource === "device" && !edited;
  const invalid = full.length < 10 || full.length > 300;
  useEffect(() => {
    areaRef.current?.setCustomValidity(full.length > 300 ? "Keep the complete service address within 300 characters."
      : full.length < 10 && full ? "Enter a complete service address." : "");
  }, [full]);
  return <div className="oc-be-address">
    {selectedLocation && <div className="oc-be-address-source">
      <span className="oc-be-source-pin" aria-hidden="true">⌖</span>
      <div><strong>{selectedLocationSource === "device" ? "Detected service area" : "Selected service address"}</strong><small>{selectedLocation}</small></div>
      <button type="button" className="oc-be-link" disabled={disabled} onClick={() => {setEdited(false);setArea(text(selectedLocation));}}>Use selected</button>
    </div>}
    <label htmlFor="oc-be-house">House / flat / building{requiresHouse ? " *" : " (if not already included)"}</label>
    <input id="oc-be-house" autoComplete="address-line2" value={house} onChange={e=>setHouse(e.target.value)}
      maxLength={100} required={requiresHouse} disabled={disabled} placeholder="e.g. Flat 204, Green Apartments" />
    <label htmlFor="oc-be-area">Street, area, city and PIN *</label>
    <textarea ref={areaRef} id="oc-be-area" autoComplete="street-address" value={area}
      onChange={e=>{setEdited(true);setArea(e.target.value);}} maxLength={300} required rows={2}
      disabled={disabled} placeholder="Enter the complete street, locality, city and PIN" />
    <label htmlFor="oc-be-landmark">Nearby landmark (optional)</label>
    <input id="oc-be-landmark" value={landmark} onChange={e=>setLandmark(e.target.value)}
      maxLength={80} disabled={disabled} placeholder="Apartment gate, shop or nearby landmark" />
    <input type="hidden" name="address" value={full} />
    <small className={full.length>300?"oc-be-address-error":"oc-be-muted"}>{full.length>300 ? "Address exceeds 300 characters." : "Verify the complete address before booking. " + full.length + "/300 characters."}</small>
  </div>;
}

// Only construct a receipt from an actual successful booking API response.
// Service names/schedules shown here are the accepted request snapshot, not
// fabricated booking IDs, payment authorizations, or contractor assignments.
export function createCartConfirmation(result, request, services, ownerId) {
  if (!result || !Array.isArray(result.booking_ids) || !result.booking_ids.length ||
      result.booking_ids.some(id=>id == null || !text(id)) || ownerId == null) return null;
  const items = Array.isArray(request?.items) ? request.items : [];
  return {
    ownerId: String(ownerId), reference: text(result.order_reference), bookingIds: result.booking_ids.map(id=>text(id)),
    address: text(request?.address),
    items: items.map(item => ({
      name: text(services.find(s=>String(s.id)===String(item.service))?.name) || "Service appointment",
      date: item.scheduled_date, time: item.scheduled_time, price: item.expected_price,
    })),
    status: "PENDING", kind: "cart",
  };
}
export function createSingleConfirmation(booking, request, service, ownerId) {
  if (booking?.id == null || ownerId == null) return null;
  return {
    ownerId:String(ownerId),reference:bookingRef(booking),bookingIds:[text(booking.id)],address:text(booking.address || request?.address),
    items:[{name:text(booking.service_name || service?.name) || "Service appointment",
      date:booking.scheduled_date || request?.scheduled_date,time:booking.scheduled_time || request?.scheduled_time,price:booking.price ?? service?.price}],
    status:text(booking.status)||"PENDING",kind:"single",
  };
}

export function BookingConfirmation({ receipt, onClose, onViewBookings }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (receipt && el && !el.open) el.showModal();
    else if (!receipt && el?.open) el.close();
  }, [receipt]);
  const prices = (receipt?.items || []).map(item=>Number(item.price));
  const hasTotal = prices.length>0 && prices.every(Number.isFinite) && receipt.items.every(item=>item.price!=null&&item.price!=="");
  const pending = !receipt?.status || receipt.status === "PENDING";
  return <dialog ref={dialog} className="oc-be-confirmation" aria-labelledby="oc-be-confirm-title"
    onCancel={e=>{e.preventDefault();onClose();}}>
    {receipt && <>
      <div className="oc-be-confirm-hero">
        <button type="button" className="oc-be-dismiss" onClick={onClose} aria-label="Close booking summary">×</button>
        <span className="oc-be-success-mark" aria-hidden="true">✓</span>
        <h2 id="oc-be-confirm-title">Booking request received</h2>
        <p>{pending ? "Your booking request was saved successfully. Awaiting admin confirmation." : "Your booking was received. Check My bookings for the latest status."}</p>
        {receipt.reference&&<div className="oc-be-confirm-reference"><small>{receipt.kind==="cart"?"Order reference":"Booking reference"}</small><strong>{receipt.reference}</strong></div>}
      </div>
      <div className="oc-be-confirm-content">
        <div className="oc-be-confirm-heading"><h3>Requested services</h3><span>{receipt.bookingIds.length} booking{receipt.bookingIds.length!==1?"s":""}</span></div>
        {receipt.items.map((item,index)=><div className="oc-be-confirm-line" key={index}>
          <div><strong>{item.name}</strong><small>{dateLabel(item.date)} · {timeLabel(item.time)}</small></div>
          <strong>{money(item.price)}</strong>
        </div>)}
        <div className="oc-be-confirm-line"><div><small>Booking IDs</small><strong className="oc-be-booking-ids">{receipt.bookingIds.join(", ")}</strong></div></div>
        {hasTotal&&<div className="oc-be-confirm-line oc-be-confirm-total"><strong>{receipt.kind==="cart"?"Quoted total":"Service total"}</strong><strong>{money(prices.reduce((a,b)=>a+b,0))}</strong></div>}
        {receipt.address&&<div className="oc-be-confirm-address"><small>Service address</small><p>{receipt.address}</p></div>}
        <p className="oc-be-muted">This confirms that the booking request was saved, not that a payment was made.</p>
        <div className="oc-be-confirm-actions">
          <button type="button" className="oc-be-primary" onClick={onViewBookings}>View my bookings →</button>
          <button type="button" className="oc-be-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </>}
  </dialog>;
}

export function BookingProgressPanel({ bookings = [], onRefresh, busy = false }) {
  const [id, setId] = useState("");
  const available = Array.isArray(bookings) ? bookings : [];
  const selected = available.find(b=>String(b.id)===id) || available[0];
  if (!selected) return null;
  const status = text(selected.status).toUpperCase();
  const current = stepFor[status];
  const known = Number.isInteger(current);
  const cancelled = status === "CANCELLED";
  return <section className="oc-be-tracking" aria-label="Booking status tracking">
    <div className="oc-be-tracking-head">
      <div><h2>Track your service</h2><p>Updates reflect the latest booking status from Ontract.</p></div>
      {onRefresh&&<button type="button" disabled={busy} className="oc-be-secondary" onClick={onRefresh}>Refresh status</button>}
    </div>
    <label className="oc-be-booking-select">Choose booking
      <select value={String(selected.id)} onChange={e=>setId(e.target.value)}>
        {available.map(b=><option key={b.id} value={String(b.id)}>{bookingRef(b)} · {b.service_name || "Service"}</option>)}
      </select>
    </label>
    <div className="oc-be-tracking-summary">
      <div><strong>{selected.service_name || "Service appointment"}</strong><small>{bookingRef(selected)} · {dateLabel(selected.scheduled_date)} · {timeLabel(selected.scheduled_time)}</small></div>
      <span className={"oc-be-status" + (cancelled?" oc-be-cancelled":"")}>{statusName[status] || status || "Status unavailable"}</span>
    </div>
    {cancelled ? <p className="oc-be-cancel-message">This booking has been cancelled. No further progress is expected.</p>
      : !known ? <p className="oc-be-muted">A detailed timeline is unavailable for this status. Refresh to check again.</p>
      : <ol className="oc-be-timeline" aria-label="Service progress">
        {STEPS.map(([key,label],index)=><li key={key} className={index<current?"done":index===current?"current":"upcoming"} aria-current={index===current?"step":undefined}>
          <span className="oc-be-step-marker" aria-hidden="true">{index<current?"✓":index===current?"●":""}</span>
          <span><strong>{label}</strong><small>{index<current?"Reached":index===current?(status==="PAID"?"Service finished; payment recorded":"Current stage"):"Not yet reached"}</small></span>
        </li>)}
      </ol>}
    {selected.address&&<p className="oc-be-tracking-address"><strong>Service address:</strong> {selected.address}</p>}
  </section>;
}
