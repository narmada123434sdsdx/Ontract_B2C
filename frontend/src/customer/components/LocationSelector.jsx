import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "../styles/customer-location.css";

const EMPTY = { label: "", source: null, status: "idle", message: "" };
const ADDRESS_LIMIT = 300;
const SAVED_LABELS = ["Home", "Work", "Other"];
const DEFAULT_SEARCH_URL = "https://photon.komoot.io/api/";
const storageKey = owner => "ontract-saved-locations-v1:" + encodeURIComponent(owner);

const textValue = value => typeof value === "string" ? value.trim() : "";
const cleanAddress = value => textValue(value).replace(/\s+/g, " ").slice(0, ADDRESS_LIMIT);
const normalizedAddress = value => cleanAddress(value).toLowerCase();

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
    return [{ key: canonical, name, address }];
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
      return [{ name, address }];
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

// Keep location state in the navbar, not in the dialog. This survives
// navigation to and from the customer's profile without another GPS request.
export function useCustomerLocation(user) {
  const accountKey = user ? String(user.id ?? user.username ?? user.email ?? "signed-in") : null;
  const [state, setState] = useState(EMPTY);
  const requestId = useRef(0);
  const lookup = useRef(null);
  const lookupTimer = useRef(null);

  const cancel = useCallback(() => {
    requestId.current += 1;
    if (lookupTimer.current !== null) clearTimeout(lookupTimer.current);
    lookupTimer.current = null;
    lookup.current?.abort();
    lookup.current = null;
  }, []);

  const detectLocation = useCallback(() => {
    cancel();
    const id = requestId.current;
    const fail = (message) => {
      if (requestId.current !== id) return;
      setState(old => ({ ...old, status: "error", message }));
    };

    if (!window.isSecureContext || !navigator.geolocation) {
      fail("Current location needs a secure browser connection and device location support. Enter your area manually.");
      return;
    }

    setState(old => ({ ...old, status: "detecting", message: "" }));

    try {
      navigator.geolocation.getCurrentPosition(async position => {
        if (id !== requestId.current) return;
        setState(old => ({ ...old, status: "resolving", message: "" }));
        const controller = new AbortController();
        lookup.current = controller;
        lookupTimer.current = setTimeout(() => controller.abort(), 8000);

        try {
          const area = await reverseGeocode(position.coords.latitude, position.coords.longitude, controller.signal);
          if (id === requestId.current) {
            setState({ label: area, source: "device", status: "ready", message: "" });
          }
        } catch {
          if (id === requestId.current) {
            fail("Location detected, but the area name could not be loaded. Try again or enter your area manually.");
          }
        } finally {
          if (id === requestId.current) {
            clearTimeout(lookupTimer.current);
            lookupTimer.current = null;
            lookup.current = null;
          }
        }
      }, error => fail(locationError(error)), {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 0,
      });
    } catch {
      fail("Unable to access device location. Check browser location settings or enter your area manually.");
    }
  }, [cancel]);

  const setManualLocation = useCallback(value => {
    const label = cleanAddress(value);
    if (!label) return false;
    cancel(); // A late GPS/geocoding result must never overwrite a manual choice.
    setState({ label, source: "manual", status: "ready", message: "" });
    return true;
  }, [cancel]);

  useEffect(() => {
    // Account change/logout discards the previous customer's location.
    setState(EMPTY);
    // Defer one tick so React Strict Mode's development cleanup does not
    // cause duplicate permission prompts or lookup requests.
    const timer = accountKey === null ? null : setTimeout(detectLocation, 0);
    return () => {
      if (timer !== null) clearTimeout(timer);
      cancel();
    };
  }, [accountKey, detectLocation, cancel]);

  return { ...state, detectLocation, setManualLocation, owner: user?.id == null ? null : String(user.id) };
}

function PinIcon() {
  return <span className="oc-location-pin" aria-hidden="true" />;
}

function SearchIcon() {
  return <span className="oc-location-search-icon" aria-hidden="true" />;
}

function PlaceRow({ title, address, onSelect, onRemove, saved = false }) {
  return (
    <div className="oc-location-place-row">
      <button type="button" className="oc-location-place" onClick={onSelect}>
        <span className={"oc-location-place-icon" + (saved ? " oc-location-saved-icon" : "")}>
          {saved ? <span className="oc-location-house" aria-hidden="true" /> : <PinIcon />}
        </span>
        <span className="oc-location-place-copy">
          <strong>{title}</strong>
          {address !== title && <small>{address}</small>}
        </span>
        <span className="oc-location-row-arrow" aria-hidden="true">›</span>
      </button>
      {onRemove && <button type="button" className="oc-location-remove" onClick={onRemove}
        aria-label={"Remove saved " + title + " location"}>×</button>}
    </div>
  );
}

export default function LocationSelector({
  label = "", source, status = "idle", message = "", owner = null,
  detectLocation, setManualLocation, disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState({ status: "idle", results: [] });
  const [savedState, setSavedState] = useState({ owner: null, entries: [] });
  const [savingPlace, setSavingPlace] = useState(false);
  const [saveName, setSaveName] = useState("Home");
  const [saveAddress, setSaveAddress] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const triggerRef = useRef(null);
  const searchRequest = useRef(0);
  const searchController = useRef(null);
  const searchTimer = useRef(null);
  const closeOnDetection = useRef(false);

  const finding = status === "detecting" || status === "resolving";
  const title = finding ? "Detecting location…" : label || "Select location";
  const term = normalizedAddress(query);
  const saved = owner && savedState.owner === owner ? savedState.entries : [];
  const matches = address => !term || normalizedAddress(address).includes(term);
  const savedMatches = saved.filter(item => matches(item.address) || matches(item.name));

  const cancelSearch = useCallback(() => {
    searchRequest.current += 1;
    searchController.current?.abort();
    searchController.current = null;
    if (searchTimer.current !== null) clearTimeout(searchTimer.current);
    searchTimer.current = null;
  }, []);

  const closeDialog = useCallback(() => {
    closeOnDetection.current = false;
    cancelSearch();
    setOpen(false);
  }, [cancelSearch]);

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
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]"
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
    if (!open || !closeOnDetection.current) return;
    if (status === "ready" && source === "device") closeDialog();
    if (status === "error") closeOnDetection.current = false;
  }, [open, status, source, closeDialog]);

  function openDialog() {
    setQuery("");
    setRemote({ status: "idle", results: [] });
    setSavingPlace(false);
    setSaveMessage("");
    closeOnDetection.current = false;
    setOpen(true);
  }

  function chooseLocation(address) {
    if (setManualLocation(address)) closeDialog();
  }

  function handleQuery(value) {
    cancelSearch();
    setQuery(value);
    setSavingPlace(false);
    setSaveMessage("");
    setRemote({ status: "idle", results: [] });
  }

  async function submitSearch(event) {
    event.preventDefault();
    if (term.length < 3) return;
    cancelSearch();
    const request = searchRequest.current;
    const controller = new AbortController();
    searchController.current = controller;
    searchTimer.current = setTimeout(() => controller.abort(), 10000);
    setRemote({ status: "loading", results: [] });
    try {
      const results = await searchPlaces(query, controller.signal);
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
  }

  function useDeviceLocation() {
    if (finding) return;
    closeOnDetection.current = true;
    detectLocation();
  }

  function startSaving() {
    setSaveName(SAVED_LABELS.find(name => !saved.some(item => item.name === name)) || "Home");
    setSaveAddress(label);
    setSaveMessage("");
    setSavingPlace(true);
  }

  function saveSelectedLocation(event) {
    event.preventDefault();
    const address = cleanAddress(saveAddress);
    if (!owner || !address || !SAVED_LABELS.includes(saveName)) return;
    const entries = [...saved.filter(item => item.name !== saveName), { name: saveName, address }];
    try {
      writeSavedLocations(owner, entries);
      setSavedState({ owner, entries });
      setSavingPlace(false);
      setSaveMessage(saveName + " saved on this browser.");
    } catch {
      setSaveMessage("Could not save on this browser. You can still use the selected location.");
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
        title={finding ? "Finding your area using your browser location and BigDataCloud." : message || label || "Choose your location"}>
        <PinIcon />
        <span className="oc-location-trigger-copy">
          <small>{finding ? "Area lookup via BigDataCloud" : status === "error" ? (label ? "Last selected area" : "Location unavailable") : source === "device" ? "Current area" : "Your location"}</small>
          <strong role="status">{title}</strong>
        </span>
        
      </button>
      {open && createPortal(
        <div className="oc-location-overlay" onClick={event => {
          if (event.target === event.currentTarget) closeDialog();
        }}>
          <section className="oc-location-dialog" role="dialog" aria-modal="true"
            aria-label="Choose your location" tabIndex={-1} ref={dialogRef}>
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
              <button type="button" className="oc-location-detect" onClick={useDeviceLocation} disabled={finding}>
                <span className="oc-location-target" aria-hidden="true" />
                <span>{finding ? "Detecting your location…" : "Use current location"}</span>
              </button>
              {message && <p className="oc-location-error" role="alert">{message}</p>}
            </div>
            <div className="oc-location-body">
              {term && (
                <section className="oc-location-section" aria-label="Location search results">
                  {remote.status === "loading" && <p className="oc-location-note" role="status">Finding locations…</p>}
                  {remote.status === "idle" && <p className="oc-location-note">{term.length < 3 ? "Enter at least 3 characters." : "Press Enter or tap the search icon."}</p>}
                  {remote.status === "error" && <p className="oc-location-error" role="alert">Search unavailable. Try again or use your typed address.</p>}
                  {remote.status === "ready" && remote.results.length === 0 && <p className="oc-location-note">No places found. Try another area or use your typed address.</p>}
                  {remote.results.map(place => <PlaceRow key={place.key} title={place.name}
                    address={place.address} onSelect={() => chooseLocation(place.address)} />)}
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
                    saved onSelect={() => chooseLocation(place.address)} onRemove={() => removeSavedLocation(place.name)} />)}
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
              <small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <span title="Current area lookup through BigDataCloud">BigDataCloud</span></small>
            </footer>
          </section>
        </div>, document.body
      )}
    </>
  );
}
