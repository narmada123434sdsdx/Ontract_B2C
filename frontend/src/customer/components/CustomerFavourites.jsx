import React, { createContext, useContext, useEffect, useRef, useState } from "react";

// Only account-scoped service IDs are persisted. Prices, appointment details
// and customer information are always taken from the current application data.
const STORAGE_PREFIX = "ontract-favourites-v1:";
const FavouritesContext = createContext(null);

function serviceKey(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

function normaliseIds(values) {
  return Array.isArray(values) ? [...new Set(values.map(serviceKey).filter(Boolean))] : [];
}

function ownerStorageKey(userId) {
  const id = serviceKey(userId);
  return id ? STORAGE_PREFIX + id : null;
}

function readFavourites(key) {
  if (!key) return [];
  try {
    return normaliseIds(JSON.parse(window.localStorage.getItem(key) || "[]"));
  } catch {
    return [];
  }
}

function nextFavouriteIds(ids, id) {
  const key = serviceKey(id);
  if (!key) return ids;
  return ids.includes(key) ? ids.filter((item) => item !== key) : [...ids, key];
}

export function CustomerFavouritesProvider({
  children, userId, sessionLoading, busy, services = [], catalogLoading,
  catalogError, onRetry, addToCart, cartIds = [], openCart, onSignIn,
  onExplore, rupees, onError,
}) {
  const ownerKey = ownerStorageKey(userId);
  const [snapshot, setSnapshot] = useState(() => ({ key: ownerKey, ids: readFavourites(ownerKey) }));
  const latest = useRef(snapshot);
  // Immediately hide another account's favourites on account changes.
  const ids = snapshot.key === ownerKey ? snapshot.ids : readFavourites(ownerKey);

  useEffect(() => {
    function reload() {
      const next = { key: ownerKey, ids: readFavourites(ownerKey) };
      latest.current = next;
      setSnapshot(next);
    }
    reload();
    function onStorage(event) {
      if (event.key === ownerKey || event.key === null) reload();
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [ownerKey]);

  function toggleFavourite(serviceId) {
    if (busy || sessionLoading || !serviceKey(serviceId)) return;
    if (!ownerKey) {
      onSignIn?.();
      return;
    }
    const current = latest.current.key === ownerKey ? latest.current.ids : readFavourites(ownerKey);
    const next = { key: ownerKey, ids: nextFavouriteIds(current, serviceId) };
    latest.current = next;
    setSnapshot(next);
    try {
      window.localStorage.setItem(ownerKey, JSON.stringify(next.ids));
    } catch {
      onError?.("Favourites could not be saved to browser storage. Changes are available until you refresh.");
    }
  }

  return (
    <FavouritesContext.Provider value={{
      ids, toggleFavourite, busy: busy || sessionLoading, services, catalogLoading,
      catalogError, onRetry, addToCart, cartIds, openCart, onExplore, rupees,
    }}>
      {children}
    </FavouritesContext.Provider>
  );
}

export function FavouriteButton({ service, overlay = false }) {
  const favourites = useContext(FavouritesContext);
  const key = serviceKey(service?.id);
  if (!favourites || !key) return null;
  const saved = favourites.ids.includes(key);
  const label = (saved ? "Remove " : "Save ") + (service.name || "service") +
    (saved ? " from favourites" : " to favourites");
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={saved}
      disabled={favourites.busy}
      onClick={(event) => { event.stopPropagation(); favourites.toggleFavourite(service.id); }}
      style={{
        ...(overlay ? { position: "absolute", top: 9, right: 9, zIndex: 2 } : {}),
        width: 44, height: 44, minWidth: 44, padding: 0, borderRadius: "50%",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        border: "1px solid #d9e7df", background: "#fff", color: saved ? "#b63d53" : "#005440",
        boxShadow: overlay ? "0 2px 9px #173d3320" : "none", cursor: favourites.busy ? "default" : "pointer",
        flex: "0 0 44px",
      }}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"}
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
      </svg>
    </button>
  );
}

export function FavouriteServicesList() {
  const favourites = useContext(FavouritesContext);
  if (!favourites) return <p className="oc-pf-note">Favourites are not connected.</p>;
  const { ids, services, catalogLoading, catalogError, onRetry, addToCart,
    cartIds, openCart, onExplore, rupees, busy, toggleFavourite } = favourites;
  if (!ids.length) {
    return (
      <div className="oc-pf-panel">
        <p>Tap the heart on a service to save it here.</p>
        <button type="button" className="oc-pf-primary" onClick={onExplore}
          disabled={busy || !onExplore}>Explore services</button>
      </div>
    );
  }
  if (catalogLoading) return <p role="status" className="oc-pf-note">Loading saved services…</p>;
  if (catalogError) {
    return (
      <div className="oc-pf-panel">
        <p>Unable to load the latest service prices.</p>
        <button type="button" className="oc-pf-secondary" onClick={onRetry}
          disabled={busy || !onRetry}>Try again</button>
      </div>
    );
  }

  return (
    <>
      <div className="oc-pf-list">
        {ids.map((id) => {
          const service = services.find((item) => serviceKey(item.id) === id && item.active !== false);
          const added = cartIds.some((item) => serviceKey(item) === id);
          return (
            <article key={id} className="oc-pf-data-row" style={{ flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ flex: "1 1 145px" }}>
                <strong>{service?.name || "Service no longer available"}</strong>
                {service && <small>{[service.category?.name, service.duration_minutes > 0 ?
                  service.duration_minutes + " min" : ""].filter(Boolean).join(" · ")}</small>}
                {service && <strong>{rupees ? rupees(service.price) : "₹" + Number(service.price).toLocaleString("en-IN")}</strong>}
              </div>
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                {service ? (
                  <>
                    <button type="button" className="oc-pf-primary" style={{ margin: 0 }}
                      disabled={busy || added || !addToCart} onClick={() => addToCart(service)}>
                      {added ? "Added to cart" : "Add to cart"}
                    </button>
                    <FavouriteButton service={service} />
                  </>
                ) : (
                  <button type="button" className="oc-pf-secondary" style={{ margin: 0 }}
                    disabled={busy} onClick={() => toggleFavourite(id)}>Remove</button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {cartIds.length > 0 && <button type="button" className="oc-pf-secondary" onClick={openCart}
          disabled={busy || !openCart}>View cart</button>}
        <button type="button" className="oc-pf-secondary" onClick={onExplore}
          disabled={busy || !onExplore}>Explore services</button>
      </div>
      <p className="oc-pf-note">Favourites are saved on this browser.</p>
    </>
  );
}
