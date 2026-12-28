import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import LocationMap, { validMapPoint } from "./LocationMap";
import "../styles/customer-location.css";

const EMPTY = { label: "", source: null, status: "idle", message: "" };
const ADDRESS_LIMIT = 300;
const SAVED_LABELS = ["Home", "Work", "Other"];
const DEFAULT_SEARCH_URL = "https://photon.komoot.io/api/";
const DEFAULT_REVERSE_URL = "https://photon.komoot.io/reverse";
// The public Photon endpoint is a demo. Enable autocomplete only with a
// configured self-hosted or appropriately provisioned geocoding endpoint.
const configuredSearchUrl = import.meta.env?.VITE_LOCATION_SEARCH_URL || "";
const LIVE_SUGGESTIONS = Boolean(configuredSearchUrl && configuredSearchUrl !== DEFAULT_SEARCH_URL);
const STREET_ACCURACY_LIMIT_METRES = 150;
const LIVE_REFRESH_MS = 90000;
const MIN_REFRESH_GAP_MS = 15000;
const LIVE_MOVEMENT_METRES = 80;
const configuredReverseUrl = import.meta.env?.VITE_LOCATION_REVERSE_URL || "";
const AUTO_STREET_LOOKUP = Boolean(configuredReverseUrl && configuredReverseUrl !== DEFAULT_REVERSE_URL);
const storageKey = owner => "ontract-saved-locations-v1:" + encodeURIComponent(owner);
const activeLocationKey = owner => "ontract-active-location-v1:" + encodeURIComponent(owner);
const GUEST_LOCATION = "guest";
const TEMPORARY_CUSTOMER = "temporary-signed-in";
// Fallback for browser storage restrictions, also survives component remounts.
const activeLocationMemory = new Map();

const textValue = value => typeof value === "string" ? value.trim() : "";
const cleanAddress = value => textValue(value).replace(/\s+/g, " ").slice(0, ADDRESS_LIMIT);
const normalizedAddress = value => cleanAddress(value).toLowerCase();
// Persist a pin only when the customer deliberately confirms it.
function confirmedPoint(value) {
  const point = validMapPoint(value);
  return point ? { latitude: Number(point.latitude.toFixed(5)), longitude: Number(point.longitude.toFixed(5)) } : null;
}

function uniqueParts(parts) {
  const seen = new Set();
  return parts.map(textValue).filter(part => {
    const key = part.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Photon returns real OpenStreetMap places, not made-up suggestions.
export function formatPlaceResults(data) {
  const seen = new Set();
  return (Array.isArray(data?.features) ? data.features : []).flatMap(feature => {
    const p = feature?.properties;
    if (!p || (p.countrycode && String(p.countrycode).toUpperCase() !== "IN")) return [];
    const street = uniqueParts([p.housenumber, p.street]).join(" ");
    const name = textValue(p.name) || street || textValue(p.district) || textValue(p.city) || textValue(p.locality);
    if (!name) return [];
    const address = cleanAddress(uniqueParts([name, street, p.locality, p.district, p.city, p.county, p.state, p.postcode, p.country]).join(", "));
    const canonical = normalizedAddress(address);
    if (!canonical || seen.has(canonical)) return [];
    seen.add(canonical);
    const coords = feature?.geometry?.coordinates;
    const point = Array.isArray(coords) ? validMapPoint({ longitude: coords[0], latitude: coords[1] }) : null;
    return [{ key: canonical, name, address, point }];
  }).slice(0, 8);
}

export async function searchPlaces(query, signal, endpoint = import.meta.env?.VITE_LOCATION_SEARCH_URL || DEFAULT_SEARCH_URL) {
  const term = textValue(query).replace(/\s+/g, " ").slice(0, ADDRESS_LIMIT);
  if (term.length < 3) return [];
  const url = new URL(endpoint);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new Error("Invalid location search endpoint");
  }
  url.searchParams.set("q", term);
  url.searchParams.set("countrycode", "IN");
  url.searchParams.set("limit", "8");
  url.searchParams.set("lang", "en");
  const response = await fetch(url, {
    method: "GET", credentials: "omit", referrerPolicy: "no-referrer",
    cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("Location search failed");
  return formatPlaceResults(await response.json());
}

export function readSavedLocations(owner) {
  if (!owner) return [];
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(owner)) || "[]");
    if (!Array.isArray(data)) return [];
    const seen = new Set();
    return data.flatMap(item => {
      const name = item?.name;
      const address = cleanAddress(item?.address);
      if (!SAVED_LABELS.includes(name) || !address || seen.has(name)) return [];
      seen.add(name);
      const point = confirmedPoint(item.point);
      return [{ name, address, ...(point && { point }) }];
    });
  } catch { return []; }
}

function writeSavedLocations(owner, entries) {
  if (!owner) throw new Error("Sign in to save a location");
  localStorage.setItem(storageKey(owner), JSON.stringify(entries));
}

// Only use actual location names returned by the reverse-geocoding provider.
export function formatAreaName(data) {
  if (!data || typeof data !== "object") return "";
  const city = textValue(data.city);
  const locality = textValue(data.locality);
  const region = textValue(data.principalSubdivision);
  const country = textValue(data.countryName);
  const parts = [];
  for (const value of [locality, city || region || country]) {
    if (value && !parts.some(part => part.toLowerCase() === value.toLowerCase())) {
      parts.push(value);
    }
  }
  return parts.join(", ");
}

function locationError(error) {
  if (error?.code === 1) {
    return "Location access was not allowed. Allow location in your browser site settings or enter your area manually.";
  }
  if (error?.code === 2) {
    return "Your device could not determine its current location. Check your location settings and try again.";
  }
  if (error?.code === 3) {
    return "Location detection timed out. Try again or enter your area manually.";
  }
  return "Unable to detect your location. Try again or enter your area manually.";
}

// Browser-only lookup of the current device's permission-granted coordinates.
// Approximate the coordinates to neighborhood precision. Do not persist them,
// log them, or send account details to the lookup service.
export async function reverseGeocode(latitude, longitude, signal) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error("Invalid current location");
  }
  const url = new URL("https://api.bigdatacloud.net/data/reverse-geocode-client");
  url.searchParams.set("latitude", latitude.toFixed(3));
  url.searchParams.set("longitude", longitude.toFixed(3));
  url.searchParams.set("localityLanguage", "en");
  const response = await fetch(url, {
    method: "GET", credentials: "omit", referrerPolicy: "no-referrer",
    cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("Location lookup failed");
  const area = formatAreaName(await response.json());
  if (!area) throw new Error("No area name returned");
  return area;
}

// An explicit request, or a configured reverse geocoder, may use a nearby mapped street.
// A nearby map feature is not proof of the customer's house or apartment.
export function formatNearbyStreet(data) {
  for (const feature of Array.isArray(data?.features) ? data.features : []) {
    const p = feature?.properties;
    if (!p) continue;
    const street = textValue(p.street) || (p.type === "street" ? textValue(p.name) : "");
    if (!street) continue;
    const locality = uniqueParts([p.locality, p.district, p.city, p.county, p.state, p.postcode, p.country]);
    if (!locality.length) continue;
    return cleanAddress(uniqueParts([street, ...locality]).join(", "));
  }
  return "";
}

export async function reverseStreet(latitude, longitude, signal, endpoint = import.meta.env?.VITE_LOCATION_REVERSE_URL || DEFAULT_REVERSE_URL) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error("Invalid current location");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new Error("Invalid reverse lookup endpoint");
  }
  // About 11 metre latitude precision, used for nearby mapped streets.
  url.searchParams.set("lat", latitude.toFixed(4));
  url.searchParams.set("lon", longitude.toFixed(4));
  url.searchParams.set("radius", "0.25");
  url.searchParams.set("limit", "5");
  url.searchParams.set("lang", "en");
  const response = await fetch(url, {
    method: "GET", credentials: "omit", referrerPolicy: "no-referrer",
    cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("Street lookup failed");
  return formatNearbyStreet(await response.json());
}

// Persist the chosen address label and deliberately selected map/search pins.
// Raw device coordinates stay in memory. Anonymous choices are tab-scoped.
function isTemporaryLocation(owner) {
  return owner === GUEST_LOCATION || owner === TEMPORARY_CUSTOMER;
}

function decodeActiveLocation(raw) {
  try {
    const data = JSON.parse(raw || "null");
    const label = cleanAddress(data?.label);
    if (!label || !["manual", "device"].includes(data?.source)) return null;
    return {
      label, source: data.source, status: "ready", message: "",
      quality: data.source === "device" && data.quality === "street" ? "street" : "area",
      restored: true,
      ...(data.source === "manual" && confirmedPoint(data.point) && { point: confirmedPoint(data.point) }),
    };
  } catch { return null; }
}

export function readActiveLocation(owner) {
  if (!owner) return null;
  const key = activeLocationKey(owner);
  // Use the latest in-memory selection if persistent storage was blocked.
  if (activeLocationMemory.has(key)) return decodeActiveLocation(activeLocationMemory.get(key));
  try {
    const sessionValue = decodeActiveLocation(sessionStorage.getItem(key));
    if (sessionValue) return sessionValue;
  } catch { /* Session storage can be blocked. */ }
  if (!isTemporaryLocation(owner)) {
    try { return decodeActiveLocation(localStorage.getItem(key)); }
    catch { /* Local storage can be blocked. */ }
  }
  return null;
}

function writeActiveLocation(owner, location) {
  if (!owner) return;
  const key = activeLocationKey(owner);
  const value = JSON.stringify({
    label: cleanAddress(location.label), source: location.source,
    ...(location.source === "device" && { quality: location.quality }),
    ...(location.source === "manual" && confirmedPoint(location.point) && { point: confirmedPoint(location.point) }),
  });
  activeLocationMemory.set(key, value);
  if (!isTemporaryLocation(owner)) {
    try {
      localStorage.setItem(key, value);
      try { sessionStorage.removeItem(key); } catch { /* No session storage. */ }
      return;
    } catch { /* Fall back to tab storage. */ }
  }
  try { sessionStorage.setItem(key, value); }
  catch { /* In-memory fallback still keeps navigation stable. */ }
}

function clearTemporaryLocation(owner) {
  const key = activeLocationKey(owner);
  activeLocationMemory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ }
}

// Carry the customer's chosen mode into login. Manual addresses stay
// fixed, while a device selection receives a fresh GPS fix after sign-in.
// Never transfer one signed-in customer's selected address to another account.
function restoreSelection(owner, signedIn) {
  if (signedIn) {
    const guest = readActiveLocation(GUEST_LOCATION);
    if (guest) {
      clearTemporaryLocation(GUEST_LOCATION);
      const accountSelection = readActiveLocation(owner);
      // Automatic detection before login must not replace a deliberately
      // selected address already saved for this customer.
      if (guest.source === "device" && accountSelection?.source === "manual") {
        return accountSelection;
      }
      writeActiveLocation(owner, guest);
      return guest;
    }
    const temporary = owner !== TEMPORARY_CUSTOMER ? readActiveLocation(TEMPORARY_CUSTOMER) : null;
    if (temporary) {
      writeActiveLocation(owner, temporary);
      clearTemporaryLocation(TEMPORARY_CUSTOMER);
      return temporary;
    }
  }
  return readActiveLocation(owner);
}

function distanceMetres(a, b) {
  const rad = degrees => degrees * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) *
    Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

// Keep manual addresses fixed. Device mode refreshes the browser's actual
// current position on opening the customer page, login, reload and while visible.
export function useCustomerLocation(user) {
  const signedIn = !!user;
  const owner = user?.id != null ? `id:${user.id}` : user?.email ? `email:${user.email.toLowerCase()}` : user?.username ? `username:${user.username}` : signedIn ? TEMPORARY_CUSTOMER : GUEST_LOCATION;
  const accountKey = owner;
  const [state, setState] = useState(() => ({ ...EMPTY, ...readActiveLocation(owner), accountKey }));
  const requestId = useRef(0);
  const lookup = useRef(null);
  const lookupTimer = useRef(null);
  const pendingResult = useRef(null);
  // Coordinates are held in memory only, to avoid repeated map lookups when
  // stationary. They are never stored in localStorage/sessionStorage.
  const live = useRef({ source: null, pending: false, lastAttempt: 0, blocked: false, fix: null });

  const cancel = useCallback(() => {
    requestId.current += 1;
    if (lookupTimer.current !== null) clearTimeout(lookupTimer.current);
    lookupTimer.current = null;
    lookup.current?.abort();
    lookup.current = null;
    live.current.pending = false;
    const pending = pendingResult.current;
    pendingResult.current = null;
    pending?.resolve(false);
  }, []);

  const detectLocation = useCallback((precise = false, refreshOnly = false) => {
    cancel();
    const id = requestId.current;
    const mode = precise ? "explicit" : "automatic";
    // Resolve only when this particular detection finishes. This lets the
    // UI close directly on success without confusing an old cached address
    // or an automatic background refresh with a fresh explicit selection.
    const completion = new Promise(resolve => {
      pendingResult.current = { id, mode, resolve };
    });
    const settle = success => {
      if (pendingResult.current?.id !== id) return;
      const pending = pendingResult.current;
      pendingResult.current = null;
      pending.resolve(success);
    };
    live.current.pending = true;
    live.current.lastAttempt = Date.now();
    if (precise) live.current.blocked = false;
    const fail = (message) => {
      if (requestId.current !== id) return;
      live.current.pending = false;
      setState(old => old.accountKey === accountKey ? { ...old, status: "error", message, mode } : old);
      settle(false);
    };

    if (!window.isSecureContext || !navigator.geolocation) {
      live.current.blocked = true;
      fail("Current location needs a secure browser connection and device location support. Enter your area manually.");
      return completion;
    }

    setState(old => ({ ...(old.accountKey === accountKey ? old : EMPTY), accountKey, status: "detecting", message: "", mode }));

    // Each lookup has a separate timeout. If the street provider fails,
    // an independent area lookup can still succeed.
    async function lookupWithTimeout(fn, latitude, longitude) {
      if (id !== requestId.current) return "";
      const controller = new AbortController();
      lookup.current = controller;
      const timer = setTimeout(() => controller.abort(), 8000);
      lookupTimer.current = timer;
      try {
        return await fn(latitude, longitude, controller.signal);
      } finally {
        clearTimeout(timer);
        if (lookup.current === controller) {
          lookup.current = null;
          lookupTimer.current = null;
        }
      }
    }

    try {
      navigator.geolocation.getCurrentPosition(async position => {
        if (id !== requestId.current) return;
        setState(old => old.accountKey === accountKey ? { ...old, status: "resolving", message: "", mode } : old);
        const { latitude, longitude, accuracy } = position.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
          fail("Your device returned an invalid location. Please try again.");
          return;
        }
        let address = "";
        let quality = "area";
        const fix = { latitude, longitude, accuracy };
        const previous = live.current.fix;
        // A fresh fix close to the last successfully mapped position
        // confirms the same nearby area. Keep the mapped label and avoid a
        // third-party request until the customer actually moves.
        if (refreshOnly && live.current.source === "device" && previous &&
            distanceMetres(previous, fix) < LIVE_MOVEMENT_METRES &&
            !(AUTO_STREET_LOOKUP && previous.quality === "area" &&
              previous.accuracy > STREET_ACCURACY_LIMIT_METRES &&
              accuracy <= STREET_ACCURACY_LIMIT_METRES)) {
          live.current.pending = false;
          setState({ label: previous.label, source: "device", status: "ready", message: "",
            quality: previous.quality, mode, accountKey, restored: false, point: validMapPoint(fix) });
          settle(true);
          return;
        }
        // Do not select a nearby street if the browser only has a coarse
        // fix. This is common on desktop computers with no GPS hardware.
        // Automatic street-level lookups require a provisioned reverse
        // geocoder; the shared demo endpoint is used only on explicit action.
        if ((precise || AUTO_STREET_LOOKUP) && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= STREET_ACCURACY_LIMIT_METRES) {
          try {
            address = await lookupWithTimeout(reverseStreet, latitude, longitude);
            if (address) quality = "street";
          } catch {
            // Try the area provider instead of asking for a typed address.
          }
        }
        if (id !== requestId.current) return;
        if (!address) {
          try {
            address = await lookupWithTimeout(reverseGeocode, latitude, longitude);
          } catch {
            fail("Location detected, but the address could not be loaded. Try again or search for your area.");
            return;
          }
        }
        if (id === requestId.current && address) {
          const next = { label: cleanAddress(address), source: "device", status: "ready", message: "", quality, mode, accountKey, restored: false, point: validMapPoint(fix) };
          live.current.source = "device";
          live.current.pending = false;
          live.current.blocked = false;
          live.current.fix = { ...fix, label: next.label, quality };
          writeActiveLocation(owner, next);
          setState(next);
          settle(true);
        } else if (id === requestId.current) {
          fail("Could not find a usable address for your location. Search for your area.");
        }
      }, error => {
        if (id !== requestId.current) return;
        if (error?.code === 1) live.current.blocked = true;
        fail(locationError(error));
      }, {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
      });
    } catch {
      fail("Unable to access device location. Check browser location settings or enter your area manually.");
    }
    return completion;
  }, [cancel, accountKey, owner]);

  const cancelExplicitLocation = useCallback(() => {
    if (pendingResult.current?.mode !== "explicit") return;
    cancel();
    setState(old => old.accountKey === accountKey ? {
      ...old, status: old.label ? "ready" : "idle", message: "", mode: undefined,
    } : old);
  }, [cancel, accountKey]);

  const setManualLocation = useCallback((value, pin = null) => {
    const label = cleanAddress(value);
    if (!label) return false;
    cancel(); // A late GPS/geocoding result must never overwrite a manual choice.
    live.current.source = "manual";
    live.current.fix = null;
    const point = confirmedPoint(pin);
    const next = { label, source: "manual", status: "ready", message: "", accountKey, restored: false, ...(point && { point }) };
    writeActiveLocation(owner, next);
    setState(next);
    return true;
  }, [cancel, accountKey, owner]);

  useEffect(() => {
    if (!signedIn) clearTemporaryLocation(TEMPORARY_CUSTOMER);
    const saved = restoreSelection(owner, signedIn);
    live.current = { source: saved?.source || null, pending: false,
      lastAttempt: 0, blocked: false, fix: null };
    setState({ ...EMPTY, ...saved, accountKey });
    // A cached device label is only a fallback, not a current GPS fix.
    // Never replace a deliberately selected service address automatically.
    const shouldRefresh = () => !live.current.blocked && !live.current.pending &&
      live.current.source !== "manual" &&
      document.visibilityState !== "hidden";
    const initialRequest = requestId.current;
    const timer = shouldRefresh() ? setTimeout(() => {
      if (requestId.current === initialRequest && shouldRefresh()) detectLocation(false);
    }, 0) : null;
    const refresh = () => {
      if (shouldRefresh() && Date.now() - live.current.lastAttempt >= MIN_REFRESH_GAP_MS) {
        detectLocation(false, true);
      }
    };
    // No periodic requests while the app is in a background tab.
    const interval = setInterval(refresh, LIVE_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      if (timer !== null) clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      cancel();
      live.current.fix = null;
    };
  }, [accountKey, owner, signedIn, detectLocation, cancel]);

  // Never show the preceding customer's address during an account change.
  const visible = state.accountKey === accountKey ? state : (readActiveLocation(owner) || EMPTY);
  return { ...visible, detectLocation, cancelExplicitLocation, setManualLocation, owner: user?.id == null ? null : String(user.id) };
}

function PinIcon() {
  return <span className="oc-location-pin" aria-hidden="true" />;
}

function SearchIcon() {
  return <span className="oc-location-search-icon" aria-hidden="true" />;
}

function PlaceRow({ title, address, onSelect, onRemove, saved = false, selected = false }) {
  return (
    <div className="oc-location-place-row">
      <button type="button" className="oc-location-place" onClick={onSelect} aria-current={selected ? "true" : undefined}>
        <span className={"oc-location-place-icon" + (saved ? " oc-location-saved-icon" : "")}>
          {saved ? <span className="oc-location-house" aria-hidden="true" /> : <PinIcon />}
        </span>
        <span className="oc-location-place-copy">
          <strong>{title}</strong>
          {address !== title && <small>{address}</small>}
        </span>
        <span className="oc-location-row-arrow" aria-hidden="true">{selected ? "✓" : "›"}</span>
      </button>
      {onRemove && <button type="button" className="oc-location-remove" onClick={onRemove}
        aria-label={"Remove saved " + title + " location"}>×</button>}
    </div>
  );
}

export default function LocationSelector({
  label = "", source, status = "idle", message = "", owner = null, quality, restored = false,
  point = null, detectLocation, cancelExplicitLocation, setManualLocation, disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState({ status: "idle", results: [] });
  const [savedState, setSavedState] = useState({ owner: null, entries: [] });
  const [savingPlace, setSavingPlace] = useState(false);
  const [saveName, setSaveName] = useState("Home");
  const [saveAddress, setSaveAddress] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [mapDraft, setMapDraft] = useState(null);
  const [directPending, setDirectPending] = useState(false);
  const directRequest = useRef(0);
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const triggerRef = useRef(null);
  const searchRequest = useRef(0);
  const searchController = useRef(null);
  const searchTimer = useRef(null);
  const debounceTimer = useRef(null);

  const finding = status === "detecting" || status === "resolving";
  const title = label || (finding ? "Detecting location…" : "Select location");
  const term = normalizedAddress(query);
  const saved = owner && savedState.owner === owner ? savedState.entries : [];
  const matches = address => !term || normalizedAddress(address).includes(term);
  const savedMatches = saved.filter(item => matches(item.address) || matches(item.name));

  const cancelSearch = useCallback(() => {
    searchRequest.current += 1;
    if (debounceTimer.current !== null) clearTimeout(debounceTimer.current);
    debounceTimer.current = null;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current !== null) clearTimeout(searchTimer.current);
    searchTimer.current = null;
  }, []);

  const cancelDirect = useCallback(() => {
    directRequest.current += 1;
    setDirectPending(false);
    cancelExplicitLocation?.();
  }, [cancelExplicitLocation]);

  const closeDialog = useCallback(() => {
    cancelSearch();
    cancelDirect();
    setMapDraft(null);
    setOpen(false);
  }, [cancelSearch, cancelDirect]);

  useEffect(() => {
    setSavedState({ owner, entries: readSavedLocations(owner) });
    setSavingPlace(false);
    setSaveMessage("");
    closeDialog();
  }, [owner, closeDialog]);

  useEffect(() => {
    if (disabled) closeDialog();
  }, [disabled, closeDialog]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });

    function handleKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = [...(dialogRef.current?.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex='0']"
      ) || [])];
      if (!controls.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      const outside = document.activeElement === dialogRef.current || !dialogRef.current.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || outside)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || outside)) {
        event.preventDefault(); first.focus();
      }
    }
    document.addEventListener("keydown", handleKey, true);
    return () => {
      document.removeEventListener("keydown", handleKey, true);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus({ preventScroll: true });
      cancelSearch();
    };
  }, [open, closeDialog, cancelSearch]);

  useEffect(() => {
    if (open) dialogRef.current?.focus({ preventScroll: true });
  }, [open, mapDraft]);

  function openDialog() {
    setQuery("");
    setRemote({ status: "idle", results: [] });
    setSavingPlace(false);
    setSaveMessage("");
    setMapDraft(null);
    setOpen(true);
  }

  function chooseLocation(address, pin = null) {
    if (setManualLocation(address, pin)) closeDialog();
  }

  function openMap(draft) {
    cancelSearch();
    cancelDirect();
    setMapDraft(draft);
  }

  function chooseSearchPlace(place) {
    // Selecting a search result applies the service area immediately.
    // The map remains available from the selected-location row.
    chooseLocation(place.address, place.point);
  }

  function adjustSelectedPin() {
    // A confirmed address was composed as "building, street and area".
    // Restore both fields rather than asking for the building twice.
    const separator = source === "manual" ? label.indexOf(", ") : -1;
    openMap({
      initialPoint: point,
      initialAddress: separator >= 0 ? label.slice(separator + 2) : label,
      initialBuilding: separator >= 0 ? label.slice(0, separator) : "",
    });
  }

  function confirmMap({ address, point: pin, saveAs }) {
    const selectedPoint = confirmedPoint(pin);
    if (!selectedPoint) return;
    const full = cleanAddress(address);
    if (owner && SAVED_LABELS.includes(saveAs)) {
      const entries = [...saved.filter(item => item.name !== saveAs), { name: saveAs, address: full, point: selectedPoint }];
      try {
        writeSavedLocations(owner, entries);
        setSavedState({ owner, entries });
      } catch {
        setManualLocation(full, selectedPoint);
        setQuery("");
        setMapDraft(null);
        setSaveMessage("Address selected, but this browser could not save it for next time.");
        return;
      }
    }
    chooseLocation(full, selectedPoint);
  }

  function handleQuery(value) {
    cancelSearch();
    cancelDirect();
    setQuery(value);
    setSavingPlace(false);
    setSaveMessage("");
    setRemote({ status: "idle", results: [] });
  }

  const runSearch = useCallback(async (value) => {
    if (normalizedAddress(value).length < 3) return;
    cancelSearch();
    const request = searchRequest.current;
    const controller = new AbortController();
    searchController.current = controller;
    searchTimer.current = setTimeout(() => controller.abort(), 10000);
    setRemote({ status: "loading", results: [] });
    try {
      const results = await searchPlaces(value, controller.signal);
      if (request === searchRequest.current) setRemote({ status: "ready", results });
    } catch {
      if (request === searchRequest.current) setRemote({ status: "error", results: [] });
    } finally {
      if (request === searchRequest.current) {
        clearTimeout(searchTimer.current);
        searchTimer.current = null;
        searchController.current = null;
      }
    }
  }, [cancelSearch]);

  function submitSearch(event) {
    event.preventDefault();
    runSearch(query);
  }

  useEffect(() => {
    if (!open || mapDraft || !LIVE_SUGGESTIONS || term.length < 3) return;
    const timer = setTimeout(() => runSearch(query), 650);
    debounceTimer.current = timer;
    return () => {
      clearTimeout(timer);
      if (debounceTimer.current === timer) debounceTimer.current = null;
    };
  }, [open, mapDraft, query, term, runSearch]);

  async function useDeviceLocation() {
    if (directPending || typeof detectLocation !== "function") return;
    cancelSearch();
    setQuery("");
    setRemote({ status: "idle", results: [] });
    setSavingPlace(false);
    const request = ++directRequest.current;
    setDirectPending(true);
    // One click: obtain a fresh fix, apply the returned address to the
    // shared customer-location state, and close the picker on success.
    // Never open a compulsory map or building-details screen.
    const applied = await detectLocation(true);
    if (request !== directRequest.current) return;
    setDirectPending(false);
    if (applied) closeDialog();
  }

  function startSaving() {
    cancelDirect();
    setSaveName(SAVED_LABELS.find(name => !saved.some(item => item.name === name)) || "Home");
    setSaveAddress(label);
    setSaveMessage("");
    setSavingPlace(true);
  }

  function saveSelectedLocation(event) {
    event.preventDefault();
    const address = cleanAddress(saveAddress);
    if (!owner || !address || !SAVED_LABELS.includes(saveName)) return;
    const savedPoint = normalizedAddress(address) === normalizedAddress(label) && source === "manual" ? confirmedPoint(point) : null;
    const entries = [...saved.filter(item => item.name !== saveName), { name: saveName, address, ...(savedPoint && { point: savedPoint }) }];
    try {
      writeSavedLocations(owner, entries);
      setSavedState({ owner, entries });
      setSavingPlace(false);
      // Saving a new Home/Work address also selects it immediately.
      chooseLocation(address, savedPoint);
    } catch {
      setManualLocation(address, savedPoint);
      setSaveMessage("Could not save the address on this browser, but it is now your selected location.");
    }
  }

  function removeSavedLocation(name) {
    try {
      const entries = saved.filter(item => item.name !== name);
      writeSavedLocations(owner, entries);
      setSavedState({ owner, entries });
      setSaveMessage(name + " removed.");
    } catch {
      setSaveMessage("Could not remove the saved location.");
    }
  }

  return (
    <>
      <button type="button" className="oc-location-trigger" ref={triggerRef}
        disabled={disabled} onClick={openDialog} aria-haspopup="dialog" aria-expanded={open}
        aria-label={"Your location: " + title + ". Change location."}
        title={finding ? "Finding your current location using your device and map providers." : message || label || "Choose your location"}>
        <PinIcon />
        <span className="oc-location-trigger-copy">
          <small>{finding ? (label ? "Updating location…" : "Finding your location") : status === "error" ? (label ? (source === "device" ? "Last detected location" : "Your selected location") : "Location unavailable") : source === "device" ? (restored ? "Last detected location" : quality === "street" ? "Current location · nearby street" : "Current location · area") : "Your location"}</small>
          <strong role="status">{title}</strong>
        </span>
        <span className="oc-location-chevron" aria-hidden="true">⌄</span>
      </button>
      {open && createPortal(
        <div className="oc-location-overlay" onClick={event => {
          if (event.target === event.currentTarget) closeDialog();
        }}>
          <section className={"oc-location-dialog" + (mapDraft ? " oc-location-map-dialog" : "")} role="dialog" aria-modal="true"
            aria-label={mapDraft ? "Confirm service location" : "Choose your location"} tabIndex={-1} ref={dialogRef}>
            {mapDraft ? (
              <div className="oc-location-body oc-location-map-body">
                <LocationMap {...mapDraft} reverseLookup={reverseStreet} reverseDeviceArea={reverseGeocode}
                  owner={owner} savedNames={saved.map(item => item.name)}
                  onBack={() => setMapDraft(null)} onConfirm={confirmMap} />
                <button type="button" className="oc-location-close oc-map-close" onClick={closeDialog} aria-label="Close location selection">×</button>
              </div>
            ) : <>
            <div className="oc-location-search-section">
              <div className="oc-location-top">
                <form className="oc-location-search" onSubmit={submitSearch} role="search">
                  <input ref={inputRef} type="search" aria-label="Search location, society or apartment"
                    autoComplete="off" enterKeyHint="search" value={query} onChange={event => handleQuery(event.target.value)}
                    placeholder="Search location, society or apartment" maxLength={ADDRESS_LIMIT} />
                  {query && <button type="button" onClick={() => { handleQuery(""); inputRef.current?.focus(); }}
                    className="oc-location-clear" aria-label="Clear location search">×</button>}
                  <button type="submit" className="oc-location-search-submit" aria-label="Search locations"
                    title="Search locations" disabled={term.length < 3 || remote.status === "loading"}><SearchIcon /></button>
                </form>
                <button type="button" className="oc-location-close" aria-label="Close location selection" onClick={closeDialog}>×</button>
              </div>
              <button type="button" className="oc-location-detect" onClick={useDeviceLocation} disabled={directPending}
                title="Use your device location. Coordinates are sent to map providers only for lookup.">
                <span className="oc-location-target" aria-hidden="true" />
                <span>{directPending ? (status === "resolving" ? "Finding your address…" : "Detecting your location…") : "Use current location"}</span>
                <span className="oc-location-row-arrow" aria-hidden="true">›</span>
              </button>
              {message && <p className="oc-location-error" role="alert">{message}</p>}
            </div>
            <div className="oc-location-body">
              {!term && label && (
                <section className="oc-location-section" aria-label="Selected service location">
                  <div className="oc-location-saved-heading"><h3>Selected location</h3></div>
                  <PlaceRow title={source === "device" ? (restored || status === "error" || finding ? "Last detected location" : "Current location") : "Your selected location"}
                    address={label} selected onSelect={closeDialog} />
                  {point && <button type="button" className="oc-location-link" onClick={adjustSelectedPin}>Adjust pin on map</button>}
                  <p className="oc-location-note">{source === "device" ? "Current location refreshes while you use Ontract. Choose a saved or searched address to keep it fixed." : "This address stays selected until you choose another or use current location."}</p>
                </section>
              )}
              {term && (
                <section className="oc-location-section" aria-label="Location search results">
                  {remote.status === "loading" && <p className="oc-location-note" role="status">Finding locations…</p>}
                  {remote.status === "idle" && <p className="oc-location-note">{term.length < 3 ? "Enter at least 3 characters." : LIVE_SUGGESTIONS ? "Finding suggestions…" : "Press Enter or tap the search icon."}</p>}
                  {remote.status === "error" && <p className="oc-location-error" role="alert">Search unavailable. Try again or use your typed address.</p>}
                  {remote.status === "ready" && remote.results.length === 0 && <p className="oc-location-note">No places found. Try another area or use your typed address.</p>}
                  {remote.results.map(place => <PlaceRow key={place.key} title={place.name}
                    address={place.address} selected={normalizedAddress(place.address) === normalizedAddress(label)} onSelect={() => chooseSearchPlace(place)} />)}
                  <button type="button" className="oc-location-use-typed" onClick={() => chooseLocation(query)}>
                    Use “{textValue(query)}” <span aria-hidden="true">→</span>
                  </button>
                </section>
              )}
              {(!term || savedMatches.length > 0) && (
                <section className="oc-location-section" aria-label="Saved locations">
                  <div className="oc-location-saved-heading">
                    <h3>Saved addresses</h3>
                    {owner && !term && !savingPlace && <button type="button" className="oc-location-link" onClick={startSaving}>+ Add</button>}
                  </div>
                  {savedMatches.map(place => <PlaceRow key={place.name} title={place.name} address={place.address}
                    saved selected={normalizedAddress(place.address) === normalizedAddress(label)} onSelect={() => chooseLocation(place.address, place.point)} onRemove={() => removeSavedLocation(place.name)} />)}
                  {!savedMatches.length && !savingPlace && <p className="oc-location-note">{owner ? "No saved addresses." : "Sign in to save an address."}</p>}
                  {savingPlace && owner && !term && (
                    <form className="oc-location-save-form" onSubmit={saveSelectedLocation}>
                      <label htmlFor="oc-location-save-name">Save as</label>
                      <select id="oc-location-save-name" value={saveName} onChange={event => setSaveName(event.target.value)}>
                        {SAVED_LABELS.map(name => <option key={name}>{name}</option>)}
                      </select>
                      <label htmlFor="oc-location-save-address">Address</label>
                      <input id="oc-location-save-address" value={saveAddress} onChange={event => setSaveAddress(event.target.value)}
                        placeholder="Enter your full address" maxLength={ADDRESS_LIMIT} required />
                      <small>Saved on this browser only. Using the same label replaces that address.</small>
                      <div className="oc-location-save-controls">
                        <button type="button" className="oc-location-link" onClick={() => setSavingPlace(false)}>Cancel</button>
                        <button type="submit" disabled={!cleanAddress(saveAddress)}>Save address</button>
                      </div>
                    </form>
                  )}
                  {saveMessage && <p className="oc-location-note" role="status">{saveMessage}</p>}
                </section>
              )}
            </div>
            <footer className="oc-location-footer">
              {LIVE_SUGGESTIONS && <small>Typed search terms are sent to the configured map provider for suggestions. </small>}
              <small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <span title="Current location lookups use Photon/OpenStreetMap or BigDataCloud">BigDataCloud</span></small>
            </footer>
            </>}
          </section>
        </div>, document.body
      )}
    </>
  );
}


// Checkout prefills the selected area without treating a GPS estimate as a
// verified house address. Never overwrite a customer's typed address.
export function ServiceAddressField({ selectedLocation = "", disabled = false, label = "Address" }) {
  const [address, setAddress] = useState(() => selectedLocation);
  const inputRef = useRef(null);
  const edited = useRef(false);
  useEffect(() => {
    if (!edited.current) setAddress(selectedLocation);
  }, [selectedLocation]);
  return (
    <>
      {selectedLocation && (
        <div>
          <small>Selected location: <strong>{selectedLocation}</strong></small>
          <button type="button" className="outline" disabled={disabled}
            onClick={() => { edited.current = false; setAddress(selectedLocation); inputRef.current?.focus(); }}>
            Use selected location
          </button>
        </div>
      )}
      <label>
        {label}
        <textarea ref={inputRef} name="address" autoComplete="street-address"
          minLength={10} maxLength={300} required disabled={disabled}
          placeholder="House, street, city, PIN" value={address}
          onChange={event => { edited.current = true; setAddress(event.target.value); }} />
      </label>
      {selectedLocation && <small>Enter or confirm your full service address, including house or flat number and PIN.</small>}
    </>
  );
}
