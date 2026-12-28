import React, { useCallback, useEffect, useRef, useState } from "react";

const TILE = 256;
const LIMIT = 85.05112878;
const MIN_ZOOM = 12;
const MAX_ZOOM = 19;
const TILE_URL = import.meta.env?.VITE_LOCATION_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION = import.meta.env?.VITE_LOCATION_TILE_ATTRIBUTION || "© OpenStreetMap contributors";
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const wrap = (n, m) => ((n % m) + m) % m;

// Store a verified pair only; never substitute an arbitrary default pin.
export function validMapPoint(value) {
  const { latitude, longitude } = value || {};
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > LIMIT || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function projectMapPoint(point, z) {
  const scale = TILE * 2 ** z;
  const angle = clamp(point.latitude, -LIMIT, LIMIT) * Math.PI / 180;
  return {
    x: (point.longitude + 180) / 360 * scale,
    y: clamp((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2 * scale, 0, scale - 1),
  };
}
export function unprojectMapPoint(x, y, z) {
  const scale = TILE * 2 ** z;
  return {
    longitude: wrap(x, scale) / scale * 360 - 180,
    latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * clamp(y, 0, scale - 1) / scale))) * 180 / Math.PI,
  };
}

function pinError(error) {
  return error?.code === 1 ? "Location permission was denied. Allow access in your browser, or search for your address." :
    error?.code === 3 ? "Location detection timed out. Try again or search for your address." :
    "Could not determine your location. Check your device settings or search for your address.";
}

function MapPin() {
  return <span className="oc-map-marker" aria-hidden="true"><span /></span>;
}

// A dependency-free interactive raster map. Only tiles covering the visible
// viewport are loaded. Browser HTTP caching and provider attribution are kept.
function PinMap({ point, onMove, onLocate, locating, accuracy }) {
  const [zoom, setZoom] = useState(17);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [tileFailed, setTileFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const host = useRef(null);
  const drag = useRef(null);
  const origin = projectMapPoint(point, zoom);
  const left = origin.x - size.width / 2;
  const top = origin.y - size.height / 2;
  const columns = 2 ** zoom;
  const tiles = [];
  if (size.width && size.height) {
    for (let y = Math.max(0, Math.floor(top / TILE)); y <= Math.min(columns - 1, Math.floor((top + size.height - 1) / TILE)); y++) {
      for (let x = Math.floor(left / TILE); x <= Math.floor((left + size.width - 1) / TILE); x++) {
        const src = TILE_URL.replaceAll("{z}", zoom).replaceAll("{x}", wrap(x, columns)).replaceAll("{y}", y);
        tiles.push({ id: zoom + ":" + x + ":" + y + ":" + retry, src, x: x * TILE - left, y: y * TILE - top });
      }
    }
  }

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const resize = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    resize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(el);
    window.addEventListener("resize", resize);
    return () => { observer?.disconnect(); window.removeEventListener("resize", resize); };
  }, []);

  const changeZoom = delta => {
    setTileFailed(false);
    setZoom(z => clamp(z + delta, MIN_ZOOM, MAX_ZOOM));
  };
  const shift = (dx, dy) => {
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    setTileFailed(false);
    onMove(unprojectMapPoint(origin.x + dx, origin.y + dy, zoom));
  };
  function start(event) {
    if (event.button !== 0 || event.target.closest("button, a")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function move(event) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    setOffset({ x: event.clientX - d.x, y: event.clientY - d.y });
  }
  function finish(event, cancelled = false) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    const dx = event.clientX - d.x, dy = event.clientY - d.y;
    setOffset({ x: 0, y: 0 });
    if (cancelled) return;
    if (Math.hypot(dx, dy) >= 5) shift(-dx, -dy);
    else {
      const rect = event.currentTarget.getBoundingClientRect();
      shift(event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
    }
  }

  function keyboard(event) {
    if (event.target !== event.currentTarget) return;
    const steps = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] };
    if (steps[event.key]) { event.preventDefault(); shift(...steps[event.key]); }
    else if (event.key === "+" || event.key === "=") { event.preventDefault(); changeZoom(1); }
    else if (event.key === "-") { event.preventDefault(); changeZoom(-1); }
  }

  return <div className="oc-map-frame">
    <div ref={host} className={"oc-map-surface" + (offset.x || offset.y ? " is-panning" : "")}
      role="region" aria-label="Service location map. Drag, tap or use arrow keys to move the pin."
      tabIndex={0} onKeyDown={keyboard} onPointerDown={start} onPointerMove={move}
      onPointerUp={e => finish(e)} onPointerCancel={e => finish(e, true)}>
      <div className="oc-map-tiles" aria-hidden="true" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}>
        {tiles.map(t => <img key={t.id} src={t.src} alt="" draggable={false} width={TILE} height={TILE}
          style={{ left: t.x, top: t.y }} referrerPolicy="strict-origin-when-cross-origin"
          onError={() => setTileFailed(true)} />)}
      </div>
      <div className="oc-map-crosshair"><MapPin /></div>
      <div className="oc-map-controls">
        <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => changeZoom(1)}>+</button>
        <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => changeZoom(-1)}>−</button>
        <button type="button" title="Recenter to current location" aria-label="Recenter to current location" disabled={locating} onClick={onLocate}>
          <span className="oc-location-target" aria-hidden="true" />
        </button>
      </div>
      {tileFailed && <div className="oc-map-tile-alert">Map imagery may be unavailable. <button type="button" onClick={() => {setTileFailed(false); setRetry(n => n + 1);}}>Retry</button></div>}
      <a className="oc-map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{TILE_ATTRIBUTION}</a>
    </div>
    <div className="oc-map-caption">
      <span>Move the map to position the pin.</span>
      {Number.isFinite(accuracy) && <small>GPS estimate ±{Math.max(1, Math.round(accuracy))} m</small>}
    </div>
  </div>;
}

export default function LocationMap({ initialPoint = null, initialAddress = "", initialBuilding = "", requestDevice = false,
  reverseLookup, reverseDeviceArea, owner, savedNames = [], onBack, onConfirm }) {
  const [point, setPoint] = useState(() => validMapPoint(initialPoint));
  const [address, setAddress] = useState(initialAddress);
  const [building, setBuilding] = useState(initialBuilding);
  const [saveAs, setSaveAs] = useState("");
  const [accuracy, setAccuracy] = useState(null);
  const [locating, setLocating] = useState(false);
  const [lookupStatus, setLookupStatus] = useState(initialAddress ? "ready" : "idle");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const generation = useRef(0);
  const controller = useRef(null);
  const timer = useRef(null);
  const active = useRef(true);
  const draftPoint = useRef(point);
  const invalidate = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    controller.current = null;
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const resolvePin = useCallback(async (p, gps = false) => {
    if (!validMapPoint(p)) return;
    invalidate();
    const id = generation.current;
    const abort = new AbortController();
    controller.current = abort;
    timer.current = setTimeout(() => abort.abort(), 10000);
    setLookupStatus("loading");
    setNotice("");
    try {
      let mapped = "";
      try { mapped = await reverseLookup(p.latitude, p.longitude, abort.signal); } catch { /* manual fallback */ }
      if (gps && !mapped && !abort.signal.aborted && reverseDeviceArea) {
        try { mapped = await reverseDeviceArea(p.latitude, p.longitude, abort.signal); } catch { /* manual fallback */ }
      }
      if (!active.current || id !== generation.current) return;
      setAddress(mapped || "");
      setLookupStatus(mapped ? "ready" : "error");
      setDirty(false);
      if (!mapped) setNotice("No mapped address found. Enter the street, area, city and PIN manually.");
    } finally {
      if (id === generation.current) {
        clearTimeout(timer.current);
        timer.current = null;
        controller.current = null;
      }
    }
  }, [invalidate, reverseLookup, reverseDeviceArea]);

  const locate = useCallback(() => {
    invalidate();
    const id = generation.current;
    setLocating(true);
    setLookupStatus("idle");
    setNotice("");
    if (!window.isSecureContext || !navigator.geolocation) {
      setLocating(false);
      setNotice("Current location needs a secure connection and location permission. Search for your address instead.");
      return;
    }
    try {
      navigator.geolocation.getCurrentPosition(position => {
        if (!active.current || id !== generation.current) return;
        setLocating(false);
        const p = validMapPoint(position.coords);
        if (!p) { setNotice("Your device returned an invalid position. Try again."); return; }
        setPoint(p); draftPoint.current = p;
        const metres = position.coords.accuracy;
        setAccuracy(Number.isFinite(metres) && metres >= 0 ? metres : null);
        setAddress(""); setBuilding(""); setDirty(false);
        // Even a coarse GPS fix may be corrected manually on the map. Do
        // not label a coarse fix as a precise street.
        if (Number.isFinite(metres) && metres > 150) {
          setLookupStatus("idle"); setDirty(true);
          setNotice("Your GPS estimate is broad. Adjust the pin, then look up its address.");
        } else resolvePin(p, true);
      }, e => {
        if (!active.current || id !== generation.current) return;
        setLocating(false); setNotice(pinError(e));
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch {
      if (id === generation.current) { setLocating(false); setNotice(pinError()); }
    }
  }, [invalidate, resolvePin]);

  useEffect(() => {
    active.current = true;
    const t = requestDevice ? setTimeout(locate, 0) : null;
    return () => { active.current = false; clearTimeout(t); invalidate(); };
  }, [requestDevice, locate, invalidate]);

  function movePin(p) {
    const valid = validMapPoint(p);
    if (!valid) return;
    invalidate();
    setLocating(false); setPoint(valid); draftPoint.current = valid;
    setAccuracy(null); setAddress(""); setBuilding(""); setDirty(true);
    setLookupStatus("idle"); setNotice("");
  }

  function editAddress(value) {
    invalidate();
    setAddress(value); setDirty(false); setLookupStatus("idle"); setNotice("");
  }

  const combined = [building.trim(), address.trim()].filter(Boolean).join(", ");
  const mayConfirm = !!point && !locating && lookupStatus !== "loading" && !dirty &&
    address.trim().length >= 5 && building.trim().length > 0 && combined.length >= 10 && combined.length <= 300;

  return <div className="oc-map-step">
    <header className="oc-map-heading">
      <button type="button" className="oc-map-back" onClick={onBack} aria-label="Back to location search">←</button>
      <div><h2>Confirm service location</h2><p>Set the pin where your service is needed.</p></div>
    </header>
    {point ? <PinMap point={point} onMove={movePin} onLocate={locate} locating={locating} accuracy={accuracy} /> :
      <div className="oc-map-empty">
        <MapPin />
        <strong>{locating ? "Finding your current location…" : "Choose a point on the map"}</strong>
        <p>{locating ? "Allow location access when prompted." : "Use GPS or go back and search for a place."}</p>
        {!locating && <button type="button" className="oc-map-secondary" onClick={locate}>Use current location</button>}
      </div>}
    {notice && <p className="oc-location-error" role="status">{notice}</p>}
    {point && <form className="oc-map-details" onSubmit={e => {
      e.preventDefault();
      if (mayConfirm) onConfirm({ address: combined, point: draftPoint.current, saveAs });
    }}>
      <div className="oc-map-address-head">
        <label htmlFor="oc-map-address">Street and area</label>
        <button type="button" className="oc-location-link" disabled={locating || lookupStatus === "loading"} onClick={() => resolvePin(point)}>
          {lookupStatus === "loading" ? "Looking up…" : "Find address at pin"}
        </button>
      </div>
      <textarea id="oc-map-address" rows={2} maxLength={250} value={address}
        onChange={e => editAddress(e.target.value)} placeholder={dirty ? "Find address at pin or type the street and area" : "Street, area, city, PIN"}
        disabled={locating} required />
      <label htmlFor="oc-map-building">House / flat / building</label>
      <input id="oc-map-building" value={building} onChange={e => setBuilding(e.target.value)} maxLength={150}
        placeholder="House number, apartment or landmark" autoComplete="address-line2" required />
      {owner && <div className="oc-map-save-row">
        <label htmlFor="oc-map-save-as">Save for next time</label>
        <select id="oc-map-save-as" value={saveAs} onChange={e => setSaveAs(e.target.value)}>
          <option value="">Just use this address</option>
          {["Home", "Work", "Other"].map(name => <option key={name}>{name}</option>)}
        </select>
      </div>}
      {saveAs && savedNames.includes(saveAs) && <small className="oc-map-muted">This will replace your saved {saveAs} address.</small>}
      {combined.length > 300 && <small className="oc-location-error">Please keep the full address under 300 characters.</small>}
      <button type="submit" className="oc-map-confirm" disabled={!mayConfirm}>Confirm service address <span aria-hidden="true">→</span></button>
      <small className="oc-map-muted">The map is an estimate. Verify your complete address before confirming. Map providers receive the viewed area; saved addresses stay in this browser.</small>
    </form>}
    <button type="button" className="oc-map-secondary oc-map-search-back" onClick={onBack}>Search or use a saved address</button>
  </div>;
}
