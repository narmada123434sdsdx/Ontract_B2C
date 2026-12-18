import React, { useState } from "react";
import LocationSelector from "./LocationSelector";
import ServiceSearch from "./ServiceSearch";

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
}) {
  const [location, setLocation] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  function navigateHome(event) {
    event?.preventDefault();
    setError("");
    setPage("home");
  }

  function openLogin() {
    setError("");
    setAuth("login");
  }

  function handleSearch() {
    setPage("home");

    requestAnimationFrame(() => {
      document.getElementById("catalog")?.scrollIntoView({ behavior: "auto" });
    });
  }

  async function handleLogout() {
    if (signingOut) return;

    setSigningOut(true);
    setError("");

    try {
      await api("logout/", {});

      setUser(null);
      setBookings([]);
      setSelected(null);
      setAuth(null);
      setPage("home");
    } catch (error) {
      setError(error.message);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="oc-navbar">
      <div className="oc-navbar-inner">
        {/* Brand */}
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

        {/* Location */}
        <div className="oc-navbar-location">
          <LocationSelector
            location={location}
            onLocationChange={setLocation}
          />
        </div>

        {/* Search */}
        <div className="oc-navbar-search">
          <ServiceSearch
            value={search}
            onChange={setSearch}
            onSearch={handleSearch}
            placeholder="Search for services"
          />
        </div>

        {/* Navigation */}
        <nav className="oc-navbar-navigation" aria-label="Customer navigation">
          <button
            type="button"
            className={"oc-nav-link" + (page === "home" ? " is-active" : "")}
            aria-current={page === "home" ? "page" : undefined}
            onClick={navigateHome}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <path d="m3 10 9-7 9 7v10H3Z" />
              <path d="M9 20v-7h6v7" />
            </svg>

            <span>Explore</span>
          </button>

          <button
            type="button"
            className={
              "oc-nav-link" + (page === "bookings" ? " is-active" : "")
            }
            aria-current={page === "bookings" ? "page" : undefined}
            onClick={() => {
              setError("");

              if (user) {
                loadBookings();
              } else {
                openLogin();
              }
            }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M7 3v4M17 3v4M3 10h18" />
              <path d="m8 15 3 3 5-5" />
            </svg>

            <span>My bookings</span>
          </button>
        </nav>

        {/* Customer account */}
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
                disabled={signingOut}
                onClick={handleLogout}
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="oc-account-button"
              onClick={openLogin}
            >
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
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
