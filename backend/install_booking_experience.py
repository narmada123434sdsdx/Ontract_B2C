"""Ontract checkout/booking progress installer. Standard library only."""
import argparse
import difflib
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

COMPONENT = 'import React, { useEffect, useRef, useState } from "react";\nimport "./../styles/customer-booking-experience.css";\n\nconst text = value => String(value ?? "").trim();\nconst money = value => Number.isFinite(Number(value)) && value != null && value !== ""\n  ? "₹" + Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—";\nconst bookingRef = booking => text(booking?.booking_reference) || (booking?.id != null ? "ON-" + String(booking.id).padStart(5, "0") : "");\nconst statusName = {\n  PENDING: "Awaiting confirmation", CONFIRMED: "Booking confirmed", ASSIGNED: "Professional assigned",\n  IN_PROGRESS: "Service in progress", SERVICE_COMPLETED: "Service completed", PAID: "Payment recorded",\n  COMPLETED: "Booking closed", CANCELLED: "Cancelled",\n};\nconst STEPS = [\n  ["PENDING", "Request received"], ["CONFIRMED", "Booking confirmed"],\n  ["ASSIGNED", "Professional assigned"], ["IN_PROGRESS", "Service in progress"],\n  ["SERVICE_COMPLETED", "Service completed"], ["COMPLETED", "Booking closed"],\n];\nconst stepFor = { PENDING:0, CONFIRMED:1, ASSIGNED:2, IN_PROGRESS:3, SERVICE_COMPLETED:4, PAID:4, COMPLETED:5 };\n\nfunction dateLabel(value) {\n  const date = text(value);\n  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) return date || "Date not available";\n  const d = new Date(date + "T00:00:00Z");\n  return Number.isNaN(d.valueOf()) ? date : d.toLocaleDateString("en-IN", {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});\n}\nfunction timeLabel(value) {\n  const m = /^(\\d{2}):(\\d{2})/.exec(text(value));\n  if (!m) return text(value) || "Time not available";\n  const hour = Number(m[1]);\n  return (hour % 12 || 12) + ":" + m[2] + (hour >= 12 ? " PM" : " AM");\n}\n\n// The actual field submitted to the existing backend is still "address".\n// GPS gives an area estimate, not a verified entrance. Require a house/building\n// or a deliberately completed full address if only GPS selected the area.\nexport function CartServiceAddress({ selectedLocation = "", selectedLocationSource = "", disabled = false }) {\n  const [area, setArea] = useState(() => text(selectedLocation));\n  const [house, setHouse] = useState("");\n  const [landmark, setLandmark] = useState("");\n  const [edited, setEdited] = useState(false);\n  const areaRef = useRef(null);\n  useEffect(() => {\n    if (!edited) setArea(text(selectedLocation));\n  }, [selectedLocation, edited]);\n  const full = [text(house), text(area), text(landmark) && "Landmark: " + text(landmark)].filter(Boolean).join(", ");\n  const requiresHouse = selectedLocationSource === "device" && !edited;\n  const invalid = full.length < 10 || full.length > 300;\n  useEffect(() => {\n    areaRef.current?.setCustomValidity(full.length > 300 ? "Keep the complete service address within 300 characters."\n      : full.length < 10 && full ? "Enter a complete service address." : "");\n  }, [full]);\n  return <div className="oc-be-address">\n    {selectedLocation && <div className="oc-be-address-source">\n      <span className="oc-be-source-pin" aria-hidden="true">⌖</span>\n      <div><strong>{selectedLocationSource === "device" ? "Detected service area" : "Selected service address"}</strong><small>{selectedLocation}</small></div>\n      <button type="button" className="oc-be-link" disabled={disabled} onClick={() => {setEdited(false);setArea(text(selectedLocation));}}>Use selected</button>\n    </div>}\n    <label htmlFor="oc-be-house">House / flat / building{requiresHouse ? " *" : " (if not already included)"}</label>\n    <input id="oc-be-house" autoComplete="address-line2" value={house} onChange={e=>setHouse(e.target.value)}\n      maxLength={100} required={requiresHouse} disabled={disabled} placeholder="e.g. Flat 204, Green Apartments" />\n    <label htmlFor="oc-be-area">Street, area, city and PIN *</label>\n    <textarea ref={areaRef} id="oc-be-area" autoComplete="street-address" value={area}\n      onChange={e=>{setEdited(true);setArea(e.target.value);}} maxLength={300} required rows={2}\n      disabled={disabled} placeholder="Enter the complete street, locality, city and PIN" />\n    <label htmlFor="oc-be-landmark">Nearby landmark (optional)</label>\n    <input id="oc-be-landmark" value={landmark} onChange={e=>setLandmark(e.target.value)}\n      maxLength={80} disabled={disabled} placeholder="Apartment gate, shop or nearby landmark" />\n    <input type="hidden" name="address" value={full} />\n    <small className={full.length>300?"oc-be-address-error":"oc-be-muted"}>{full.length>300 ? "Address exceeds 300 characters." : "Verify the complete address before booking. " + full.length + "/300 characters."}</small>\n  </div>;\n}\n\n// Only construct a receipt from an actual successful booking API response.\n// Service names/schedules shown here are the accepted request snapshot, not\n// fabricated booking IDs, payment authorizations, or contractor assignments.\nexport function createCartConfirmation(result, request, services, ownerId) {\n  if (!result || !Array.isArray(result.booking_ids) || !result.booking_ids.length ||\n      result.booking_ids.some(id=>id == null || !text(id)) || ownerId == null) return null;\n  const items = Array.isArray(request?.items) ? request.items : [];\n  return {\n    ownerId: String(ownerId), reference: text(result.order_reference), bookingIds: result.booking_ids.map(id=>text(id)),\n    address: text(request?.address),\n    items: items.map(item => ({\n      name: text(services.find(s=>String(s.id)===String(item.service))?.name) || "Service appointment",\n      date: item.scheduled_date, time: item.scheduled_time, price: item.expected_price,\n    })),\n    status: "PENDING", kind: "cart",\n  };\n}\nexport function createSingleConfirmation(booking, request, service, ownerId) {\n  if (booking?.id == null || ownerId == null) return null;\n  return {\n    ownerId:String(ownerId),reference:bookingRef(booking),bookingIds:[text(booking.id)],address:text(booking.address || request?.address),\n    items:[{name:text(booking.service_name || service?.name) || "Service appointment",\n      date:booking.scheduled_date || request?.scheduled_date,time:booking.scheduled_time || request?.scheduled_time,price:booking.price ?? service?.price}],\n    status:text(booking.status)||"PENDING",kind:"single",\n  };\n}\n\nexport function BookingConfirmation({ receipt, onClose, onViewBookings }) {\n  const dialog = useRef(null);\n  useEffect(() => {\n    const el = dialog.current;\n    if (receipt && el && !el.open) el.showModal();\n    else if (!receipt && el?.open) el.close();\n  }, [receipt]);\n  const prices = (receipt?.items || []).map(item=>Number(item.price));\n  const hasTotal = prices.length>0 && prices.every(Number.isFinite) && receipt.items.every(item=>item.price!=null&&item.price!=="");\n  const pending = !receipt?.status || receipt.status === "PENDING";\n  return <dialog ref={dialog} className="oc-be-confirmation" aria-labelledby="oc-be-confirm-title"\n    onCancel={e=>{e.preventDefault();onClose();}}>\n    {receipt && <>\n      <div className="oc-be-confirm-hero">\n        <button type="button" className="oc-be-dismiss" onClick={onClose} aria-label="Close booking summary">×</button>\n        <span className="oc-be-success-mark" aria-hidden="true">✓</span>\n        <h2 id="oc-be-confirm-title">Booking request received</h2>\n        <p>{pending ? "Your booking request was saved successfully. Awaiting admin confirmation." : "Your booking was received. Check My bookings for the latest status."}</p>\n        {receipt.reference&&<div className="oc-be-confirm-reference"><small>{receipt.kind==="cart"?"Order reference":"Booking reference"}</small><strong>{receipt.reference}</strong></div>}\n      </div>\n      <div className="oc-be-confirm-content">\n        <div className="oc-be-confirm-heading"><h3>Requested services</h3><span>{receipt.bookingIds.length} booking{receipt.bookingIds.length!==1?"s":""}</span></div>\n        {receipt.items.map((item,index)=><div className="oc-be-confirm-line" key={index}>\n          <div><strong>{item.name}</strong><small>{dateLabel(item.date)} · {timeLabel(item.time)}</small></div>\n          <strong>{money(item.price)}</strong>\n        </div>)}\n        <div className="oc-be-confirm-line"><div><small>Booking IDs</small><strong className="oc-be-booking-ids">{receipt.bookingIds.join(", ")}</strong></div></div>\n        {hasTotal&&<div className="oc-be-confirm-line oc-be-confirm-total"><strong>{receipt.kind==="cart"?"Quoted total":"Service total"}</strong><strong>{money(prices.reduce((a,b)=>a+b,0))}</strong></div>}\n        {receipt.address&&<div className="oc-be-confirm-address"><small>Service address</small><p>{receipt.address}</p></div>}\n        <p className="oc-be-muted">This confirms that the booking request was saved, not that a payment was made.</p>\n        <div className="oc-be-confirm-actions">\n          <button type="button" className="oc-be-primary" onClick={onViewBookings}>View my bookings →</button>\n          <button type="button" className="oc-be-secondary" onClick={onClose}>Close</button>\n        </div>\n      </div>\n    </>}\n  </dialog>;\n}\n\nexport function BookingProgressPanel({ bookings = [], onRefresh, busy = false }) {\n  const [id, setId] = useState("");\n  const available = Array.isArray(bookings) ? bookings : [];\n  const selected = available.find(b=>String(b.id)===id) || available[0];\n  if (!selected) return null;\n  const status = text(selected.status).toUpperCase();\n  const current = stepFor[status];\n  const known = Number.isInteger(current);\n  const cancelled = status === "CANCELLED";\n  return <section className="oc-be-tracking" aria-label="Booking status tracking">\n    <div className="oc-be-tracking-head">\n      <div><h2>Track your service</h2><p>Updates reflect the latest booking status from Ontract.</p></div>\n      {onRefresh&&<button type="button" disabled={busy} className="oc-be-secondary" onClick={onRefresh}>Refresh status</button>}\n    </div>\n    <label className="oc-be-booking-select">Choose booking\n      <select value={String(selected.id)} onChange={e=>setId(e.target.value)}>\n        {available.map(b=><option key={b.id} value={String(b.id)}>{bookingRef(b)} · {b.service_name || "Service"}</option>)}\n      </select>\n    </label>\n    <div className="oc-be-tracking-summary">\n      <div><strong>{selected.service_name || "Service appointment"}</strong><small>{bookingRef(selected)} · {dateLabel(selected.scheduled_date)} · {timeLabel(selected.scheduled_time)}</small></div>\n      <span className={"oc-be-status" + (cancelled?" oc-be-cancelled":"")}>{statusName[status] || status || "Status unavailable"}</span>\n    </div>\n    {cancelled ? <p className="oc-be-cancel-message">This booking has been cancelled. No further progress is expected.</p>\n      : !known ? <p className="oc-be-muted">A detailed timeline is unavailable for this status. Refresh to check again.</p>\n      : <ol className="oc-be-timeline" aria-label="Service progress">\n        {STEPS.map(([key,label],index)=><li key={key} className={index<current?"done":index===current?"current":"upcoming"} aria-current={index===current?"step":undefined}>\n          <span className="oc-be-step-marker" aria-hidden="true">{index<current?"✓":index===current?"●":""}</span>\n          <span><strong>{label}</strong><small>{index<current?"Reached":index===current?(status==="PAID"?"Service finished; payment recorded":"Current stage"):"Not yet reached"}</small></span>\n        </li>)}\n      </ol>}\n    {selected.address&&<p className="oc-be-tracking-address"><strong>Service address:</strong> {selected.address}</p>}\n  </section>;\n}\n'
CSS = '/* Isolated styles, preserving existing Ontract payment and booking controls. */\n.oc-be-address{display:grid;gap:8px;min-width:0;margin-bottom:12px;color:#173d32}\n.oc-be-address label{font-size:13px;font-weight:700;margin:3px 0 0}\n.oc-be-address :is(input:not([type=hidden]),textarea){width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d5e2da;border-radius:9px;background:white;color:#173d32;font:inherit;min-width:0;min-height:40px}\n.oc-be-address textarea{resize:vertical;min-height:68px}\n.oc-be-address :is(input,textarea):focus,.oc-be-booking-select select:focus{outline:2px solid #8cb7a3;outline-offset:1px}\n.oc-be-address-source{display:flex;align-items:center;gap:10px;background:#edf6f0;border:1px solid #dae9de;border-radius:11px;padding:12px}\n.oc-be-address-source>div{display:grid;gap:4px;min-width:0;flex:1;overflow-wrap:anywhere}\n.oc-be-address-source strong{font-size:13px;color:#07533f}.oc-be-address-source small{font-size:12px;color:#577365;line-height:1.4}\n.oc-be-source-pin{font-size:26px;color:#07533f}\n.oc-be-link{border:0;background:transparent;color:#075440;font-weight:700;font-size:12px;cursor:pointer;padding:6px;white-space:nowrap}\n.oc-be-muted{color:#61766b;font-size:12px;line-height:1.5}\n.oc-be-address-error{color:#a33b2f;font-size:12px}\n.oc-be-confirmation{width:min(510px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:0;border:1px solid #dae5dd;border-radius:19px;background:#fff;color:#173d32;box-shadow:0 24px 70px #183b3150;overflow:auto;font:inherit;box-sizing:border-box}\n.oc-be-confirmation::backdrop{background:#15362c85;backdrop-filter:blur(2px)}\n.oc-be-confirm-hero{position:relative;text-align:center;background:#e8f3e9;padding:24px 25px 18px}\n.oc-be-dismiss{position:absolute;right:12px;top:11px;width:33px;height:33px;border:0;border-radius:50%;background:#fff;color:#305c4b;font-size:22px;cursor:pointer}\n.oc-be-success-mark{display:grid;place-items:center;margin:0 auto 10px;width:55px;height:55px;border-radius:50%;background:#075440;color:white;font-size:28px;font-weight:700}\n.oc-be-confirm-hero h2{margin:7px 0 8px;font-size:23px;color:#123e31}.oc-be-confirm-hero p{margin:0 auto;max-width:370px;font-size:13px;line-height:1.5;color:#5d7768}\n.oc-be-confirm-reference{display:grid;gap:4px;margin:13px auto 0;max-width:290px;border:1px solid #d7e8db;background:#ffffffcc;border-radius:10px;padding:10px;color:#075440;overflow-wrap:anywhere}\n.oc-be-confirm-reference small{font-size:11px;color:#5e7769}\n.oc-be-confirm-content{padding:18px 22px 22px;display:grid;gap:10px}.oc-be-confirm-heading{display:flex;justify-content:space-between;align-items:center;gap:10px}\n.oc-be-confirm-heading h3{margin:0;font-size:16px}.oc-be-confirm-heading span{font-size:12px;color:#61786a}\n.oc-be-confirm-line{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid #e5eee7;font-size:13px;align-items:start}\n.oc-be-confirm-line>div{display:grid;gap:4px;min-width:0}.oc-be-confirm-line small{font-size:12px;color:#61766b}\n.oc-be-booking-ids{white-space:normal;overflow-wrap:anywhere}.oc-be-confirm-total{font-size:16px;color:#075440}\n.oc-be-confirm-address{padding:10px 12px;border:1px solid #e2ece4;border-radius:9px;background:#f7faf7;overflow-wrap:anywhere}.oc-be-confirm-address small{color:#61766b;font-size:12px}.oc-be-confirm-address p{margin:4px 0;font-size:13px}\n.oc-be-confirm-actions{display:grid;grid-template-columns:1fr auto;gap:9px}\n.oc-be-primary,.oc-be-secondary{font:inherit;font-weight:700;font-size:13px;cursor:pointer;border:1px solid #d5e1da;border-radius:10px;min-height:41px;padding:9px 14px;background:white;color:#075440}\n.oc-be-primary{background:#075440;color:#fff;border-color:#075440}.oc-be-primary:disabled,.oc-be-secondary:disabled,.oc-be-link:disabled{opacity:.5;cursor:default}\n.oc-be-tracking{max-width:850px;margin:18px auto 24px;padding:20px;border:1px solid #dbe6df;border-radius:16px;background:#fff;color:#193e33;box-sizing:border-box}\n.oc-be-tracking-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}\n.oc-be-tracking-head h2{margin:0;font-size:21px}.oc-be-tracking-head p{margin:5px 0;color:#687c70;font-size:12px;line-height:1.5}\n.oc-be-booking-select{display:grid;gap:6px;font-size:13px;font-weight:700;margin:10px 0 14px}\n.oc-be-booking-select select{width:100%;padding:10px;border:1px solid #d5e1d9;border-radius:9px;background:#fff;font:inherit;color:#173d32}\n.oc-be-tracking-summary{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#f1f7f2;border-radius:10px;padding:12px;margin:8px 0}\n.oc-be-tracking-summary>div{display:grid;gap:4px;min-width:0}.oc-be-tracking-summary small{font-size:12px;color:#667d70}.oc-be-tracking-summary strong{overflow-wrap:anywhere}\n.oc-be-status{background:#dceede;color:#075640;border-radius:999px;padding:6px 10px;font-size:11px;font-weight:700;white-space:normal;text-align:center}\n.oc-be-cancelled{background:#fae7e2;color:#963e30}.oc-be-cancel-message{margin:16px 4px;color:#963e30;font-size:13px}\n.oc-be-timeline{list-style:none;margin:16px 0;padding:0 6px;display:grid;gap:0}\n.oc-be-timeline li{display:flex;gap:12px;position:relative;align-items:flex-start;padding-bottom:19px;min-height:46px}\n.oc-be-timeline li:not(:last-child)::after{content:"";position:absolute;left:12px;top:24px;bottom:0;border-left:2px solid #e0e9e2}\n.oc-be-timeline li.done:not(:last-child)::after{border-color:#92bba2}\n.oc-be-step-marker{flex:0 0 26px;width:26px;height:26px;border:2px solid #d5e3d8;border-radius:50%;display:grid;place-items:center;box-sizing:border-box;background:white;color:#075440;font-size:13px;z-index:1}\n.oc-be-timeline li.done .oc-be-step-marker{background:#075440;border-color:#075440;color:white}.oc-be-timeline li.current .oc-be-step-marker{border-color:#075440;background:#e8f3e9}.oc-be-timeline li.upcoming{color:#7f8c84}\n.oc-be-timeline li>span:last-child{display:grid;gap:3px;padding-top:2px;font-size:13px}.oc-be-timeline li small{color:#76877c;font-size:11px}\n.oc-be-tracking-address{padding-top:11px;border-top:1px solid #e3ece5;color:#61766b;font-size:12px;overflow-wrap:anywhere;margin:0}\n@media(max-width:600px){.oc-be-tracking{padding:14px;margin:12px 8px 18px}.oc-be-tracking-head{align-items:flex-start;flex-wrap:wrap}.oc-be-tracking-summary{align-items:flex-start}.oc-be-confirm-content{padding:14px 16px 17px}.oc-be-confirm-hero{padding:20px 18px 16px}.oc-be-confirm-actions{grid-template-columns:1fr}.oc-be-address-source{padding:9px;gap:6px}}\n'

MARK = "// ONTRACT_BOOKING_EXPERIENCE_V1"

class PatchError(Exception):
    pass

def once(source, pattern, replacement, title, flags=0):
    matches=list(re.finditer(pattern, source, flags))
    if len(matches)!=1:
        raise PatchError(f"{title}: expected one matching location, found {len(matches)}. Upload your current source file so the change can be merged safely.")
    return re.sub(pattern,replacement,source,count=1,flags=flags)

def patch_cart(src):
    if MARK in src:
        if "<CartServiceAddress" not in src: raise PatchError("CartPage has an incomplete previous installation.")
        return src
    src=once(src,r'(import\s+React[^;]*;)',r'\1\n'+MARK+'\nimport { CartServiceAddress } from "../components/CustomerBookingExperience";',"CartPage React import")
    # Ensure selected location is passed from the portal while leaving all
    # existing cart/payment/slot actions untouched.
    m=re.search(r'export\s+default\s+function\s+CartPage\s*\(\s*\{(?P<props>[^}]+)\}\s*\)',src,re.S)
    if not m: raise PatchError("CartPage function props were changed.")
    props=m.group("props")
    extra=[]
    if not re.search(r'\bselectedLocation\b',props): extra.append('selectedLocation = ""')
    if not re.search(r'\bselectedLocationSource\b',props): extra.append('selectedLocationSource = ""')
    if extra: src=src[:m.start("props")]+", ".join(extra)+", "+props+src[m.end("props"):]
    field='<CartServiceAddress selectedLocation={selectedLocation} selectedLocationSource={selectedLocationSource} disabled={busy} />'
    if re.search(r'<ServiceAddressField\b',src):
        src=once(src,r'<ServiceAddressField\b[^>]*?/>',field,"Cart address component",re.S)
        # Remove only the dedicated unused import, not shared imports.
        src=re.sub(r'^\s*import\s*\{\s*ServiceAddressField\s*\}\s*from\s*["\'][^"\']+["\']\s*;\s*$', '', src, flags=re.M)
    else:
        # Support older cart versions with an uncontrolled full-address input.
        pattern=r'<label\b[^>]*>\s*(?:Full\s+address|Address)\s*<(?P<tag>textarea|input)\b(?P<attrs>[^>]*\bname\s*=\s*["\']address["\'][^>]*?)(?:\s*/>|>\s*</(?P=tag)>)\s*</label>'
        matches=list(re.finditer(pattern,src,re.S|re.I))
        if len(matches)!=1 or re.search(r'\b(?:value|onChange|onInput|ref)\s*=',matches[0].group("attrs")):
            raise PatchError("Cart address field differs or is controlled by new checkout code; no files changed. Please upload the current CartPage.jsx.")
        src=src[:matches[0].start()]+field+src[matches[0].end():]
    return src

def patch_portal(src):
    if MARK in src:
        if not all(x in src for x in ("<BookingConfirmation","<BookingProgressPanel","createCartConfirmation(result")):
            raise PatchError("CustomerPortal has an incomplete previous installation.")
        return src
    if not all(x in src for x in ("customerLocation", "cartItems", "refreshBookings", "openBookings")):
        raise PatchError("CustomerPortal does not use the expected existing customer/booking workflow.")
    src=once(src,r'(import\s+CartPage\s+from\s+["\'][^"\']+["\']\s*;)',
        r'\1\n'+MARK+'\nimport { BookingConfirmation, BookingProgressPanel, createCartConfirmation, createSingleConfirmation } from "./components/CustomerBookingExperience";',
        "Portal CartPage import")
    src=once(src,r'(const\s+\[notice,\s*setNotice\]\s*=\s*useState\([^;]*\);)',
        r'\1\n  const [bookingConfirmation, setBookingConfirmation] = useState(null);\n  useEffect(() => { setBookingConfirmation(null); }, [user?.id]);',
        "Portal receipt state")
    def cartprops(m):
        block=m.group(0)
        props=[]
        if not re.search(r'\bselectedLocation\s*=',block): props.append('selectedLocation={customerLocation.label}')
        if not re.search(r'\bselectedLocationSource\s*=',block): props.append('selectedLocationSource={customerLocation.source}')
        return block.replace("<CartPage","<CartPage\n                "+"\n                ".join(props),1) if props else block
    src=once(src,r'<CartPage\b[\s\S]*?/>',cartprops,"Portal cart location props")
    # Insert AFTER the existing server response, BEFORE cart cleanup. The
    # existing request, idempotency lock, payment calls and error handling are
    # not replaced. Fail closed if the colleague's flow changed.
    src=once(src,r'(const\s+result\s*=\s*await\s+api\(\s*["\']bookings/cart/["\']\s*,\s*\{[\s\S]*?\n\s*\}\s*\)\s*;)',
        r'\1\n      setBookingConfirmation(createCartConfirmation(result, data, cartItems, user.id));',
        "Portal completed cart API request")
    single=r'(const\s+booking\s*=\s*await\s+api\(\s*["\']bookings/["\']\s*,\s*\{[\s\S]*?\n\s*\}\s*\)\s*;)'
    if len(re.findall(single,src))==1:
        src=re.sub(single,r'\1\n      setBookingConfirmation(createSingleConfirmation(booking, data, selected, user.id));',src,count=1)
    src=once(src,r'(<MyBookings\b[\s\S]*?/>)',
        r'<>\n          <BookingProgressPanel bookings={bookings} onRefresh={refreshBookings} busy={busy} />\n          \1\n          </>',
        "Portal booking list tracking panel")
    src=once(src,r'(</main>)',r'\1\n\n      <BookingConfirmation\n        receipt={!busy && bookingConfirmation?.ownerId === String(user?.id) ? bookingConfirmation : null}\n        onClose={() => setBookingConfirmation(null)}\n        onViewBookings={() => { setBookingConfirmation(null); openBookings(); }}\n      />',
        "Portal booking confirmation dialog")
    return src

def frontend_root(p):
    p=p.resolve()
    for candidate in (p,p/"frontend"):
        if (candidate/"src/customer/CustomerPortal.jsx").is_file() and (candidate/"src/customer/pages/CartPage.jsx").is_file():
            return candidate
    raise PatchError("Run from the Ontract project root (or frontend), or pass --project D:\\Ontract-B2C-MVP.")

def read(p):
    raw=p.read_bytes()
    return raw.decode("utf-8-sig").replace("\r\n","\n"),raw

def encode(text,raw):
    if b"\r\n" in raw: text=text.replace("\n","\r\n")
    return (b"\xef\xbb\xbf" if raw.startswith(b"\xef\xbb\xbf") else b"")+text.encode("utf-8")

def main():
    parser=argparse.ArgumentParser(description="Add customer address autofill, booking confirmation and status tracking without replacing payment code.")
    parser.add_argument("--project",type=Path,default=Path.cwd(),help="Project root or frontend directory")
    parser.add_argument("--apply",action="store_true",help="Write changes after checking and back up existing files. Default: check only.")
    parser.add_argument("--diff",action="store_true",help="Print proposed changes to existing source files.")
    args=parser.parse_args()
    root=frontend_root(args.project)
    customer=root/"src/customer"
    changes={}
    existing=[(customer/"pages/CartPage.jsx",patch_cart),(customer/"CustomerPortal.jsx",patch_portal)]
    for path,patch in existing:
        content,raw=read(path)
        changed=patch(content)
        if changed!=content:
            changes[path]=(encode(changed,raw),raw)
            if args.diff:
                print("".join(difflib.unified_diff(content.splitlines(True),changed.splitlines(True),fromfile=str(path),tofile=str(path))))
    for path,content in [(customer/"components/CustomerBookingExperience.jsx",COMPONENT),(customer/"styles/customer-booking-experience.css",CSS)]:
        if path.exists():
            prior,raw=read(path)
            if prior!=content: raise PatchError(f"{path.name} exists with different contents. No overwrite performed.")
        else: changes[path]=(content.encode("utf-8"),None)
    if not changes:
        print("Already installed. No changes needed.");return
    print("Checked proposed changes (payment and backend files are untouched):")
    for path in changes: print("  "+str(path.relative_to(root)))
    if not args.apply:
        print("CHECK SUCCESSFUL. Nothing was changed. Run again with --apply to install.")
        return
    # All anchors were checked before modifying any file.
    for path,(_,original) in changes.items():
        if original is not None and path.read_bytes()!=original: raise PatchError(f"{path.name} changed during checks. Nothing was written.")
        if original is None and path.exists(): raise PatchError(f"{path.name} was created during checks. Nothing was written.")
    stamp=datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    backup=root.parent/".ontract-booking-backups"/stamp
    backup.mkdir(parents=True,exist_ok=False)
    for path,(_,original) in changes.items():
        if original is not None:
            dest=backup/path.relative_to(root)
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(original)
    completed=[]
    try:
        for path,(new,original) in changes.items():
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(new);completed.append(path)
    except Exception:
        for path in completed:
            original=changes[path][1]
            if original is None: path.unlink(missing_ok=True)
            else:path.write_bytes(original)
        raise
    print("INSTALLED. Backup: "+str(backup))
    print("Now run npm run build in frontend and start the application. Test booking in your test environment.")

if __name__=="__main__":
    try:main()
    except (PatchError,OSError,UnicodeError) as error:
        print("STOP: "+str(error),file=sys.stderr);sys.exit(1)
