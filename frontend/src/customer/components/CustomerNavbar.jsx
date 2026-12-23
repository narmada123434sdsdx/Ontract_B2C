import React, { useState } from "react";

import LocationSelector from "./LocationSelector";
import ServiceSearch from "./ServiceSearch";

// =========================================================
// CUSTOMER NAVIGATION BAR
// =========================================================

export default function CustomerNavbar({
  user,
  setPage,
  setError,
  loadBookings,
  setAuth,
  api,
  setUser,
  setBookings,
  setSelected,
  search = "",
  setSearch = () => {},
  page = "home",
  cartCount = 0,
  openCart,
  clearCart,
  busy = false,
}) {
  const [savingAddress, setSavingAddress] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [addressSession, setAddressSession] = useState(0);

  const navigationDisabled = busy || signingOut || savingAddress;

  // =======================================================
  // CUSTOMER NAVIGATION
  // =======================================================

  function navigateHome(event) {
    event?.preventDefault();

    if (navigationDisabled) return;

    setError("");
    setPage("home");
  }

  function openLogin() {
    if (navigationDisabled) return;

    setError("");
    setSelected(null);
    setAuth("login");
  }

  function handleSearch() {
    if (navigationDisabled) return;

    setError("");
    setPage("home");

    requestAnimationFrame(() => {
      document.getElementById("catalog")?.scrollIntoView({
        behavior: "auto",
      });
    });
  }

  function handleBookings() {
    if (navigationDisabled) return;

    setError("");

    loadBookings();
  }

  function handleCart() {
    if (navigationDisabled) return;

    setError("");

    openCart();
  }

  // =======================================================
  // CUSTOMER LOGOUT
  // =======================================================

  async function handleLogout() {
    if (navigationDisabled) return;

    setSigningOut(true);
    setError("");

    try {
      await api("logout/", {});

      // Clear customer session state.
      setAddressSession((value) => value + 1);
      setUser(null);
      setBookings([]);
      setSelected(null);
      setAuth(null);

      // Clear cart and checkout session storage.
      clearCart();

      // Return to customer homepage.
      setPage("home");
    } catch (error) {
      setError(error.message || "Unable to sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  // =======================================================
  // NAVBAR RENDERING
  // =======================================================

  return (
    <header className="oc-navbar">
      <div className="oc-navbar-inner">
        {/* ONTRACT BRAND */}

        <a
          className="oc-brand"
          href="/"
          onClick={navigateHome}
          aria-label="Ontract home"
        >
          <span className="oc-brand-icon">O</span>

          <span className="oc-brand-text">
            ontract<span>.</span>
            <small>HOME SERVICES</small>
          </span>
        </a>

        {/* CUSTOMER LOCATION */}

        <div className="oc-navbar-location">
          <LocationSelector
            key={addressSession}
            location={user?.saved_address || ""}
            disabled={navigationDisabled}
            onSignIn={user ? null : openLogin}
            onLocationChange={async (address) => {
              setSavingAddress(true);
              try {
                const result = await api("address/", { address });
                setUser({ ...user, saved_address: result.saved_address });
              } finally {
                setSavingAddress(false);
              }
            }}
          />
        </div>

        {/* SERVICE SEARCH */}

        <div className="oc-navbar-search">
          <ServiceSearch
            value={search}
            onChange={setSearch}
            onSearch={handleSearch}
            placeholder="Search for services"
          />
        </div>

        {/* CUSTOMER NAVIGATION */}

        <nav className="oc-navbar-navigation" aria-label="Customer navigation">
          {/* EXPLORE SERVICES */}

          <button
            type="button"
            className={"oc-nav-link" + (page === "home" ? " is-active" : "")}
            aria-current={page === "home" ? "page" : undefined}
            disabled={navigationDisabled}
            onClick={navigateHome}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m3 10 9-7 9 7v10H3Z" />

              <path d="M9 20v-7h6v7" />
            </svg>

            <span>Explore</span>
          </button>

          {/* MY BOOKINGS */}

          <button
            type="button"
            className={
              "oc-nav-link" + (page === "bookings" ? " is-active" : "")
            }
            aria-current={page === "bookings" ? "page" : undefined}
            disabled={navigationDisabled}
            onClick={handleBookings}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="16" rx="2" />

              <path d="M7 3v4M17 3v4M3 10h18" />

              <path d="m8 15 3 3 5-5" />
            </svg>

            <span>My bookings</span>
          </button>

          {/* SHOPPING CART */}

          <button
            type="button"
            className={
              "oc-nav-link oc-cart-link" + (page === "cart" ? " is-active" : "")
            }
            aria-current={page === "cart" ? "page" : undefined}
            aria-label={
              "Shopping cart, " +
              cartCount +
              (cartCount === 1 ? " item" : " items")
            }
            disabled={navigationDisabled}
            onClick={handleCart}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="21" r="1" />

              <circle cx="20" cy="21" r="1" />

              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>

            <span>Cart</span>

            <span className="cart-count oc-cart-count" aria-hidden="true">
              {cartCount}
            </span>
          </button>
        </nav>

        {/* CUSTOMER ACCOUNT */}

        <div className="oc-navbar-account">
          {user ? (
            <>
              <div className="oc-user-info">
                <span className="oc-user-avatar" aria-hidden="true">
                  {(user.name || "U").charAt(0).toUpperCase()}
                </span>

                <span className="oc-user-name">{user.name || "Customer"}</span>
              </div>

              <button
                type="button"
                className="oc-account-button"
                disabled={navigationDisabled}
                onClick={handleLogout}
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="oc-account-button"
              disabled={navigationDisabled}
              onClick={openLogin}
            >
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="8" r="4" />

                <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
              </svg>
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
