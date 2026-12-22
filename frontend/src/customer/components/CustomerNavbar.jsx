import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import LocationSelector, { useCustomerLocation } from "./LocationSelector";
import "../styles/customer-profile.css";
import "../styles/customer-search.css";

const activeItem = (item) => item && item.active !== false && item.is_active !== false;
const cleanText = (value) => typeof value === "string" ? value.trim() : "";

// Share the same matching rules between the search dialog and the service catalog.
export function normalizeSearch(value) {
  return String(value ?? "").toLowerCase()
    .replace(/\bplumbers?\b/g, "plumbing")
    .replace(/\belectricians?\b|\belectrical\b/g, "electric")
    .replace(/\bcarpenters?\b/g, "carpentry")
    .replace(/\bair conditioners?\b|\bair conditioning\b/g, "ac")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function matchesText(text, query) {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  const haystack = normalizeSearch(text);
  return words.every(word => haystack.includes(word));
}

export function matchesServiceSearch(service, query) {
  return activeItem(service) && matchesText([
    service.name, service.description, service.category?.name, service.specifications,
  ].filter(Boolean).join(" "), query);
}

function formatPrice(price) {
  if (price === null || price === undefined || price === "") return "";
  const amount = Number(price);
  return Number.isFinite(amount) && amount >= 0 ? "₹" + amount.toLocaleString("en-IN") : "";
}

function SearchIcon() {
  return <span className="oc-cs-search-icon" aria-hidden="true" />;
}

function ServiceSearchDialog({
  initialQuery, categories, services, loading, catalogError, onRetry,
  cartCount, cartItems, onViewCart, onSearch, onClose,
}) {
  const [query, setQuery] = useState(initialQuery || "");
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const trimmed = query.trim();
  const normalized = normalizeSearch(trimmed);

  const validServices = useMemo(() => services.filter(activeItem), [services]);
  const validCategories = useMemo(() => categories.filter(activeItem), [categories]);
  const suggestions = useMemo(() => {
    const seen = new Set();
    const picks = [
      ...validServices.filter(service => service.is_featured).map(service => ({
        key: "service-" + service.id, label: service.name, query: service.name, categoryId: service.category?.id || 0,
      })),
      ...validCategories.map(category => ({
        key: "category-" + category.id, label: category.name, query: "", categoryId: category.id,
      })),
      ...validServices.map(service => ({
        key: "service-" + service.id, label: service.name, query: service.name, categoryId: service.category?.id || 0,
      })),
    ];
    return picks.filter(item => {
      const label = cleanText(item.label);
      const key = normalizeSearch(label);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 8);
  }, [validCategories, validServices]);

  const matchingCategories = useMemo(() =>
    normalized ? validCategories.filter(category => matchesText(category.name, normalized)) : [],
    [validCategories, normalized]);
  const matchingServices = useMemo(() =>
    normalized ? validServices.filter(service => matchesServiceSearch(service, normalized)) : [],
    [validServices, normalized]);

  const categoryCount = new Set(cartItems.map(item => item.category?.id ?? item.category?.name).filter(Boolean)).size;
  const cartSubtext = cartCount === 1 && cartItems.length === 1
    ? cartItems[0].name
    : categoryCount ? "From " + categoryCount + (categoryCount === 1 ? " category" : " categories") : "";

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    inputRef.current?.focus();
    function trap(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...(dialogRef.current?.querySelectorAll("button:not(:disabled), input:not(:disabled), [href]") || [])];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", trap, true);
    return () => {
      document.removeEventListener("keydown", trap, true);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [onClose]);

  function submit(event) {
    event.preventDefault();
    if (normalized && !loading && !catalogError) onSearch(trimmed, 0);
  }

  return createPortal(
    <div className="oc-cs-overlay" onClick={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="oc-cs-dialog" role="dialog" aria-modal="true" ref={dialogRef}
        aria-labelledby="oc-cs-title">
        <header className="oc-cs-heading">
          <h2 id="oc-cs-title">Find a service</h2>
          <button type="button" className="oc-cs-close" onClick={onClose}
            aria-label="Close search">×</button>
        </header>
        <div className="oc-cs-query">
          <form className="oc-cs-query-form" onSubmit={submit} role="search">
            <SearchIcon />
            <input ref={inputRef} type="search" autoComplete="off"
              value={query} onChange={event => setQuery(event.target.value)}
              placeholder="Search for a service" aria-label="Search services" maxLength={150} />
            {query && <button type="button" className="oc-cs-clear" onClick={() => {
              setQuery(""); inputRef.current?.focus();
            }} aria-label="Clear search">×</button>}
            <button className="oc-cs-submit" type="submit" disabled={!normalized || loading || !!catalogError}>
              Search
            </button>
          </form>
        </div>
        <div className="oc-cs-body">
          {loading ? (
            <p className="oc-cs-message" role="status">Loading available services…</p>
          ) : catalogError ? (
            <div className="oc-cs-message" role="alert">
              <p>Could not load services. Please try again.</p>
              {onRetry && <button type="button" className="oc-cs-retry" onClick={onRetry}>Try again</button>}
            </div>
          ) : !normalized ? (
            <>
              <h3>Suggested searches</h3>
              {suggestions.length ? (
                <div className="oc-cs-chips">
                  {suggestions.map(item => (
                    <button type="button" className="oc-cs-chip" key={item.key}
                      onClick={() => onSearch(item.query, item.categoryId)}>
                      <SearchIcon /><span>{item.label}</span>
                    </button>
                  ))}
                </div>
              ) : <p className="oc-cs-message">No services are available right now.</p>}
            </>
          ) : (
            <>
              <h3 aria-live="polite">{matchingServices.length + matchingCategories.length} matching {matchingServices.length + matchingCategories.length === 1 ? "result" : "results"}</h3>
              {matchingCategories.length > 0 && (
                <div className="oc-cs-chips oc-cs-category-matches" aria-label="Matching categories">
                  {matchingCategories.map(category => (
                    <button type="button" key={category.id} className="oc-cs-chip"
                      onClick={() => onSearch("", category.id)}>{category.name}<span aria-hidden="true">→</span></button>
                  ))}
                </div>
              )}
              {matchingServices.length > 0 && (
                <ul className="oc-cs-results" aria-label="Matching services">
                  {matchingServices.slice(0, 12).map(service => (
                    <li key={service.id}>
                      <button type="button" className="oc-cs-result"
                        onClick={() => onSearch(service.name, service.category?.id || 0)}>
                        <span className="oc-cs-result-icon"><SearchIcon /></span>
                        <span className="oc-cs-result-copy">
                          <strong>{service.name}</strong>
                          {service.category?.name && <small>{service.category.name}</small>}
                        </span>
                        {formatPrice(service.price) && <span className="oc-cs-price">{formatPrice(service.price)}</span>}
                        <span className="oc-cs-arrow" aria-hidden="true">›</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!matchingServices.length && !matchingCategories.length && (
                <p className="oc-cs-message">No services match your search. Try a different service name.</p>
              )}
              {matchingServices.length > 12 && (
                <button type="button" className="oc-cs-all-results" onClick={() => onSearch(trimmed, 0)}>
                  View all matching services →
                </button>
              )}
            </>
          )}
        </div>
        {cartCount > 0 && onViewCart && (
          <footer className="oc-cs-cart">
            <div className="oc-cs-cart-info">
              <span className="oc-cs-cart-count" aria-hidden="true">{cartCount}</span>
              <div>
                <strong>{cartCount} {cartCount === 1 ? "item" : "items"} in your cart</strong>
                {cartSubtext && <small>{cartSubtext}</small>}
              </div>
            </div>
            <button type="button" className="oc-cs-cart-button" onClick={onViewCart}>View cart <span aria-hidden="true">→</span></button>
          </footer>
        )}
      </section>
    </div>, document.body
  );
}

export default function CustomerNavbar({
  user, setPage, setError, search = "", setSearch = () => {},
  page = "home", onHome, onProfile, busy = false,
  categories = [], services = [], cartCount = 0, cartItems = [], openCart,
  onCatalogSearch, loading = false, catalogError = "", onRetry,
}) {
  const location = useCustomerLocation(user);
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = React.useCallback(() => setSearchOpen(false), []);

  useEffect(() => { closeSearch(); }, [page, busy, closeSearch]);

  function navigateHome(event) {
    event?.preventDefault();
    if (busy) return;
    closeSearch();
    setError("");
    if (onHome) onHome();
    else setPage("home");
  }

  function handleSearch(query, categoryId = 0) {
    if (busy) return;
    closeSearch();
    setError("");
    if (onCatalogSearch) {
      onCatalogSearch(query, categoryId);
    } else {
      // Compatibility with older customer portal versions.
      setPage("home");
      setSearch(query || categories.find(item => String(item.id) === String(categoryId))?.name || "");
      requestAnimationFrame(() => document.getElementById("catalog")?.scrollIntoView({ block: "start" }));
    }
  }

  function viewCart() {
    if (busy || !openCart) return;
    closeSearch();
    openCart();
  }

  function handleProfile() {
    if (busy) return;
    closeSearch();
    setError("");
    if (onProfile) onProfile();
    else setPage("profile");
  }

  const profilePage = page === "profile";

  return (
    <header className={"oc-navbar oc-navbar-compact" + (profilePage ? " oc-navbar-profile-mode" : "")}>
      <div className="oc-navbar-inner">
        <a className="oc-brand" href="/" onClick={navigateHome} aria-label="Ontract home">
          <span className="oc-brand-icon">O</span>
          <span className="oc-brand-text">ontract<span>.</span><small>HOME SERVICES</small></span>
        </a>
        {profilePage ? (
          <button type="button" className="oc-profile-header-back" onClick={navigateHome}
            disabled={busy} aria-label="Back to services">
            <span aria-hidden="true">←</span><span>Back to services</span>
          </button>
        ) : (
          <>
            <div className="oc-navbar-location">
              <LocationSelector {...location} disabled={busy} />
            </div>
            <div className="oc-navbar-search">
              <button type="button" className="oc-cs-trigger" disabled={busy}
                aria-haspopup="dialog" aria-expanded={searchOpen} onClick={() => setSearchOpen(true)}>
                <SearchIcon />
                <span className="oc-cs-trigger-text">{search.trim() || "Search for services"}</span>
              </button>
            </div>
            <div className="oc-navbar-account">
              <button type="button" className="oc-profile-trigger" disabled={busy}
                onClick={handleProfile} aria-label={user ? "Open my profile" : "Open customer account"}
                title={user ? "My profile" : "Your account"}>
                <span className="oc-profile-person" aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>
      {!profilePage && searchOpen && !busy && (
        <ServiceSearchDialog initialQuery={search} categories={categories} services={services}
          loading={loading} catalogError={catalogError} onRetry={onRetry}
          cartCount={cartCount} cartItems={cartItems} onViewCart={openCart ? viewCart : null}
          onSearch={handleSearch} onClose={closeSearch} />
      )}
    </header>
  );
}
