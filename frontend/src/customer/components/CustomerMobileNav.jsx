import React from "react";
import "../styles/customer-mobile-nav.css";

/**
 * Responsive customer dock. The existing CustomerPortal handlers own
 * navigation, authentication and checkout. No cart data is duplicated.
 */
export default function CustomerMobileNav({
  page = "home",
  cartCount = 0,
  onHome,
  onBookings,
  onCart,
  hidden = false,
}) {
  const count = Math.max(0, Number(cartCount) || 0);
  const showCart = page !== "cart" && count > 0 && typeof onCart === "function";

  return (
    <div className={"onm-shell" + (showCart ? " has-cart" : "")} hidden={hidden}>
      {showCart && (
        <aside className="onm-cart" aria-label="Cart summary">
          <div className="onm-cart-details" aria-live="polite">
            <span className="onm-cart-count" aria-hidden="true">{count}</span>
            <strong>{count} {count === 1 ? "item" : "items"} in your cart</strong>
          </div>
          <button type="button" className="onm-view-cart" onClick={onCart}>
            View cart <span aria-hidden="true">→</span>
          </button>
        </aside>
      )}

      <nav className="onm-nav" aria-label="Customer navigation">
        <button type="button" className={"onm-tab" + (page === "home" ? " onm-active" : "")}
          aria-current={page === "home" ? "page" : undefined}
          onClick={onHome} disabled={!onHome}>
          <span className="onm-tab-icon onm-home-icon" aria-hidden="true" />
          <span>Explore</span>
        </button>
        <button type="button" className={"onm-tab" + (page === "bookings" ? " onm-active" : "")}
          aria-current={page === "bookings" ? "page" : undefined}
          onClick={onBookings} disabled={!onBookings}>
          <span className="onm-tab-icon onm-bookings-icon" aria-hidden="true" />
          <span>My bookings</span>
        </button>
      </nav>
    </div>
  );
}
