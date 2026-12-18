import React from "react";

export default function CustomerFooter({
  onExplore,
  onBookings,
  onSignIn,
  user,
}) {
  return (
    <footer className="oc-footer">
      <div className="oc-footer-inner">
        <div className="oc-footer-grid">
          <div className="oc-footer-about">
            <a
              href="/"
              className="oc-footer-brand"
              onClick={(event) => {
                event.preventDefault();
                onExplore();
              }}
            >
              ontract<span>.</span>
            </a>

            <p>
              Discover and book home services through one convenient platform.
              Home care, made simpler.
            </p>
          </div>

          <div className="oc-footer-column">
            <h3>Customer services</h3>

            <button type="button" onClick={onExplore}>
              Explore services
            </button>

            <button type="button" onClick={onBookings}>
              My bookings
            </button>

            {!user && (
              <button type="button" onClick={onSignIn}>
                Sign in or register
              </button>
            )}
          </div>

          <div className="oc-footer-column">
            <h3>Service professionals</h3>

            <a href="/contractor/signup">Become a service partner</a>

            <a href="/contractor/login">Partner sign in</a>
          </div>

          <div className="oc-footer-column">
            <h3>Booking experience</h3>

            <span>Online service booking</span>
            <span>Transparent service pricing</span>
            <span>Booking status tracking</span>
            <span>Customer feedback</span>
          </div>
        </div>

        <div className="oc-footer-bottom">
          <span>
            © {new Date().getFullYear()} Ontract. All rights reserved.
          </span>

          <span>Home services, made simple.</span>
        </div>
      </div>
    </footer>
  );
}
