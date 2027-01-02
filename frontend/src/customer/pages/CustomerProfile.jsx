import React, { useEffect, useRef, useState } from "react";
import "../styles/customer-profile.css";
import CustomerProfileDetails from "./CustomerProfileDetails";
import CustomerInvoice, { verifiedReceipt } from "../components/CustomerInvoice";
import { downloadReceipt } from "./MyBookings";
import { FavouriteServicesList } from "../components/CustomerFavourites";

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}
function displayName(user) {
  return clean(user?.name) || clean(user?.first_name) ||
    clean(user?.username) || "Customer";
}
function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toUpperCase()).join("") || "C";
}

// Inline line icons keep the profile menu independent of icon packages.
function ProfileIcon({ name }) {
  const shapes = {
    plans: <><rect x="5" y="4" width="14" height="16" rx="2" /><path d="M9 4V2M15 4V2M8 9h8M8 13h6M8 17h4" /></>,
    bookings: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16m-12 5 2 2 5-5" /></>,
    invoices: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
    help: <><path d="M4 13v-2a8 8 0 0 1 16 0v5a4 4 0 0 1-4 4h-3" /><rect x="3" y="11" width="5" height="6" rx="2" /><rect x="16" y="11" width="5" height="6" rx="2" /></>,
    membership: <><circle cx="12" cy="10" r="7" /><path d="m9 10 2 2 4-4M8 16l-1 6 5-3 5 3-1-6" /></>,
    favourites: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />,
    ratings: <path d="m12 3 2.7 5.6 6.2.9-4.5 4.4 1.1 6.1-5.5-2.9-5.5 2.9 1.1-6.1L3 9.5l6.3-.9Z" />,
    addresses: <><path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m10 3-.6 2.4-2.3 1.3-2.4-.6-2 3.4 1.8 1.8v2.6l-1.8 1.8 2 3.4 2.4-.6 2.3 1.3.6 2.4h4l.6-2.4 2.3-1.3 2.4.6 2-3.4-1.8-1.8v-2.6l1.8-1.8-2-3.4-2.4.6-2.3-1.3L14 3Z" /></>,
    about: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
    referral: <><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M3 12h18M12 8v13M12 8H8a2.5 2.5 0 1 1 2.5-2.5L12 8Zm0 0h4a2.5 2.5 0 1 0-2.5-2.5L12 8Z" /></>,
    logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M10 12h11m-4-4 4 4-4 4" /></>,
    chevron: <path d="m9 5 7 7-7 7" />,
    back: <path d="M20 12H4m7-7-7 7 7 7" />,
    pencil: <><path d="M15.5 4.5 19.5 8.5M4 20l4.8-1.1L20 7.7a2.8 2.8 0 0 0-4-4L4.8 14.9 4 20Z" /></>,
  };
  return (
    <svg className="oc-pf-icon" width="22" height="22" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={["chevron", "back"].includes(name) ? 2.8 : name === "pencil" ? 2.15 : 1.65} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false">{shapes[name]}</svg>
  );
}

function AccountRow({ icon, label, status, onClick, disabled = false }) {
  return (
    <button type="button" className="oc-pf-row" disabled={disabled || !onClick} onClick={onClick}>
      <span className="oc-pf-menu-icon"><ProfileIcon name={icon} /></span>
      <span className="oc-pf-row-copy"><strong>{label}</strong></span>
      {status && <small className="oc-pf-unavailable">{status}</small>}
      <span className="oc-pf-chevron"><ProfileIcon name="chevron" /></span>
    </button>
  );
}

const sectionTitles = {
  plans: "My plans",
  invoices: "Invoices & receipts",
  membership: "Passes & membership",
  referral: "Refer & earn",
  ratings: "My ratings",
  favourites: "My favourites",
  addresses: "Manage addresses",
  help: "Help center",
  settings: "Settings",
  edit: "Profile details",
  about: "About Ontract",
};

export default function CustomerProfile({
  user,
  sessionLoading = false,
  bookings = [],
  bookingListState = "loading",
  busy = false,
  onSignIn,
  onBookings,
  onLogout,
  onRefreshBookings,
  onHome,
  profileApi,
  onProfileUpdated,
}) {
  const [section, setSection] = useState("overview");
  const sectionHeading = useRef(null);
  const userId = user?.id;
  const [profileRecord, setProfileRecord] = useState(null);
  const [profileLoad, setProfileLoad] = useState({ id: null, state: "loading", error: "" });
  const [retry, setRetry] = useState(0);
  const [profileNotice, setProfileNotice] = useState("");

  useEffect(() => {
    let active = true;
    if (!userId || !profileApi) return;
    setProfileRecord(null);
    setProfileLoad({ id: userId, state: "loading", error: "" });
    profileApi("profile/").then((result) => {
      if (!result?.user || result.user.id !== userId) throw new Error("Unexpected profile response.");
      if (active) {
        setProfileRecord(result.user);
        setProfileLoad({ id: userId, state: "ready", error: "" });
      }
    }).catch((error) => {
      if (active) setProfileLoad({ id: userId, state: "error", error: error.message || "Unable to load profile." });
    });
    return () => { active = false; };
  }, [userId, profileApi, retry]);

  useEffect(() => {
    const handlePortalChange = () => setRetry(value => value + 1);
    window.addEventListener("ontract:portal-data-changed", handlePortalChange);
    return () => window.removeEventListener("ontract:portal-data-changed", handlePortalChange);
  }, []);

  function saveProfile(profile, warning) {
    setProfileRecord(profile);
    setProfileLoad({ id: userId, state: "ready", error: "" });
    setProfileNotice(warning || "Your profile has been updated and email verified.");
    onProfileUpdated?.(profile);
    setSection("overview");
  }


  useEffect(() => {
    if (section === "edit") window.scrollTo(0, 0);
    if (section !== "overview") sectionHeading.current?.focus({ preventScroll: true });
  }, [section]);

  if (sessionLoading) {
    return <section className="oc-profile-page"><h1>My profile</h1><p role="status">Restoring your session…</p></section>;
  }

  if (!user) {
    return (
      <section className="oc-profile-page">
        <div className="oc-pf-guest">
          <span className="oc-pf-avatar" aria-hidden="true">O</span>
          <h1>Your Ontract account</h1>
          <p>Sign in to view bookings, ratings and account details.</p>
          <button type="button" className="oc-pf-primary" onClick={onSignIn} disabled={busy || !onSignIn}>Sign in</button>
        </div>
      </section>
    );
  }

  const account = profileRecord && profileRecord.id === userId ? profileRecord : user;
  const name = displayName(account);
  // Use only account details returned by the authenticated session.
  // A booking contact number is not necessarily the customer's account number.
  const phone = clean(account.phone) || clean(account.mobile_number) || clean(account.phone_number);
  const email = clean(account.email) || (clean(account.username).includes("@") ? clean(account.username) : "");
  const contact = phone || email || clean(user.username);
  const bookingItems = Array.isArray(bookings) ? bookings : [];
  const invoiceBookings = bookingItems
    .filter((booking) => verifiedReceipt(booking) !== null)
    .sort((a, b) => {
      const timestamp = (booking) => Date.parse(booking.receipt.paid_at || booking.receipt.recorded_at || "") || 0;
      return timestamp(b) - timestamp(a);
    });
  const ratings = bookingItems.filter((booking) => {
    const value = Number(booking.rating);
    return Number.isFinite(value) && value >= 1 && value <= 5;
  });
  const addresses = [...new Set(bookingItems.map((booking) => clean(booking.address)).filter(Boolean))];

  function bookingDataState(content, emptyLabel) {
    if (bookingListState === "loading") return <p role="status" className="oc-pf-note">Loading your booking information…</p>;
    if (bookingListState === "error") {
      return (
        <div className="oc-pf-panel">
          <p>Unable to load your booking information.</p>
          <button type="button" className="oc-pf-secondary" onClick={onRefreshBookings}
            disabled={busy || !onRefreshBookings}>Try again</button>
        </div>
      );
    }
    return content || <p className="oc-pf-note">{emptyLabel}</p>;
  }

  if (section !== "overview") {
    return (
      <section className={"oc-profile-page" + (section === "edit" ? " oc-pf-edit-page" : "")}>
        {section === "edit" ? (
          <div className="oc-pf-edit-heading">
            <button type="button" className="oc-pf-edit-back" aria-label="Back to my profile" onClick={() => setSection("overview")}>
              <ProfileIcon name="back" />
            </button>
            <h1 ref={sectionHeading} tabIndex={-1}>Profile details</h1>
          </div>
        ) : (
          <button type="button" className="oc-pf-back" onClick={() => setSection("overview")}>
            <ProfileIcon name="back" /> My profile
          </button>
        )}
        <div className="oc-pf-content">
          {section !== "edit" && <h1 ref={sectionHeading} tabIndex={-1}>{sectionTitles[section]}</h1>}

          {section === "edit" && (
            <CustomerProfileDetails
              key={userId}
              profile={account}
              loadState={!profileApi || !userId ? "error" : profileLoad.id === userId ? profileLoad.state : "loading"}
              loadError={!profileApi ? "Connect the profile API before saving." : !userId ? "Please sign in again to edit your profile." : profileLoad.error}
              onRetry={() => setRetry((value) => value + 1)}
              profileApi={profileApi}
              onSaved={saveProfile}
            />
          )}

          {["plans", "membership", "referral"].includes(section) && (
            <div className="oc-pf-panel">
              <p>{section === "plans"
                ? "Service plans are not available in your Ontract account yet."
                : section === "membership"
                  ? "Memberships and service passes are not available yet."
                  : "Ontract's referral program is not active yet. No referral rewards have been announced."}</p>
              <button type="button" className="oc-pf-secondary" onClick={() => setSection("overview")}>Back to profile</button>
            </div>
          )}

          {section === "invoices" && (
            <>
              <p className="oc-pf-note">View and download receipts for your verified service payments.</p>
              {bookingDataState(invoiceBookings.length > 0 && (
                <div className="oc-pf-list">
                  {invoiceBookings.map((booking) => {
                    const data = verifiedReceipt(booking);
                    const amount = new Intl.NumberFormat("en-IN", {
                      style: "currency", currency: "INR",
                    }).format(Number(data.receipt.amount));
                    return (
                      <article className="oc-pf-data-row oc-pf-invoice-row" key={booking.id}>
                        <div>
                          <strong>{booking.service_name || "Home service"}</strong>
                          <small>{booking.booking_reference || ("ON-" + String(booking.id).padStart(5, "0"))}
                            {booking.order_reference ? " · " + booking.order_reference : ""}</small>
                          {booking.scheduled_date && <small>Appointment: {booking.scheduled_date}</small>}
                          <small className={data.test ? "oc-pf-invoice-test" : "oc-pf-invoice-verified"}>
                            {data.test ? "Test / demo payment — no real money charged" : "Verified payment"}
                          </small>
                        </div>
                        <div className="oc-pf-invoice-actions">
                          <strong>{amount}</strong>
                          <CustomerInvoice booking={booking} busy={busy}
                            onDownload={() => downloadReceipt(booking)} />
                        </div>
                      </article>
                    );
                  })}
                </div>
              ), "No verified payment receipts yet. Receipts appear after a successful payment.")}
              <div className="oc-pf-invoice-controls">
                {bookingListState !== "error" && <button type="button" className="oc-pf-secondary"
                  onClick={onRefreshBookings} disabled={busy || !onRefreshBookings}>Refresh receipts</button>}
                <button type="button" className="oc-pf-secondary" onClick={onBookings}
                  disabled={busy || !onBookings}>View my bookings</button>
              </div>
            </>
          )}

          {section === "favourites" && <FavouriteServicesList />}

          {section === "ratings" && (
            <>
              <p className="oc-pf-note">Ratings you have submitted for completed services.</p>
              {bookingDataState(ratings.length > 0 && (
                <div className="oc-pf-list">
                  {ratings.map((booking) => (
                    <article className="oc-pf-data-row" key={booking.id}>
                      <div><strong>{booking.service_name || "Booked service"}</strong>
                        {booking.scheduled_date && <small>{booking.scheduled_date}</small>}
                      </div>
                      <span className="oc-pf-rating">{Number(booking.rating)} / 5</span>
                    </article>
                  ))}
                </div>
              ), "You have not submitted any service ratings yet.")}
              <button type="button" className="oc-pf-secondary" onClick={onBookings} disabled={busy || !onBookings}>View my bookings</button>
            </>
          )}

          {section === "addresses" && (
            <>
              <p className="oc-pf-note">Addresses from your booking history. A separate saved-address book is not connected yet.</p>
              {bookingDataState(addresses.length > 0 && (
                <div className="oc-pf-list">
                  {addresses.map((address, i) => (
                    <article className="oc-pf-data-row" key={address}>
                      <div><strong>Booking address {i + 1}</strong><small>{address}</small></div>
                    </article>
                  ))}
                </div>
              ), "No previous booking addresses found.")}
              <p className="oc-pf-note">You can enter a different service address during checkout.</p>
            </>
          )}

          {section === "settings" && (
            <>
              <dl className="oc-pf-list oc-pf-details">
                <div className="oc-pf-data-row"><dt>Full name</dt><dd>{name}</dd></div>
                {!!email && <div className="oc-pf-data-row"><dt>Email</dt><dd>{email}</dd></div>}
                {!!phone && <div className="oc-pf-data-row"><dt>Phone</dt><dd>{phone}</dd></div>}
                {!email && !!clean(user.username) && <div className="oc-pf-data-row"><dt>Username</dt><dd>{user.username}</dd></div>}
              </dl>
              <p className="oc-pf-note">To update your name, email, contact number or optional dates, open Profile details.</p>
              <button type="button" className="oc-pf-secondary" onClick={() => setSection("edit")}>Edit profile</button>
            </>
          )}

          {section === "help" && (
            <div className="oc-pf-list oc-pf-faq">
              <details><summary>How do I book a service?</summary><p>Select a category, add services to your cart, and choose available dates and times during checkout.</p></details>
              <details><summary>Where can I check my booking status?</summary><p>Open My bookings to view appointment details, assignment and service status.</p></details>
              <details><summary>How can I leave a rating?</summary><p>Open the completed service in My bookings and use the rating option when it is available.</p></details>
              <details><summary>Can I use a different service address?</summary><p>Yes. Enter the address for your booking during checkout.</p></details>
              <button type="button" className="oc-pf-secondary" onClick={onBookings} disabled={busy || !onBookings}>Open my bookings</button>
            </div>
          )}

          {section === "about" && (
            <div className="oc-pf-panel">
              <p>Ontract brings home services together in one place. Browse services, review pricing, schedule appointments and track bookings from your customer account.</p>
              <button type="button" className="oc-pf-primary" onClick={onHome} disabled={busy || !onHome}>Explore services</button>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="oc-profile-page oc-profile-overview" aria-label="My profile">
      <div className="oc-pf-identity">
        <span className="oc-pf-avatar" aria-hidden="true">{initials(name)}</span>
        <div className="oc-pf-identity-copy">
          <h1>{name}</h1>
          {contact && <p>{contact}</p>}
        </div>
        <button type="button" className="oc-pf-account-details"
          onClick={() => { setProfileNotice(""); setSection("edit"); }} aria-label="Edit profile"
          title="Edit profile">
          <ProfileIcon name="pencil" />
        </button>
      </div>

      {profileNotice && <p className="oc-pf-save-notice" role="status">{profileNotice}</p>}
      <button type="button" className="oc-pf-referral" onClick={() => setSection("referral")}>
        <span className="oc-pf-referral-icon"><ProfileIcon name="referral" /></span>
        <span className="oc-pf-referral-copy">
          <strong>Refer &amp; earn</strong>
          <small>Referral program not available yet</small>
        </span>
        <span className="oc-pf-chevron"><ProfileIcon name="chevron" /></span>
      </button>

      <nav className="oc-pf-menu" aria-label="Account options">
        <AccountRow icon="plans" label="My plans" status="Not available" onClick={() => setSection("plans")} />
        <AccountRow icon="bookings" label="My bookings" onClick={onBookings} disabled={busy} />
        <AccountRow icon="invoices" label="Invoices & receipts"
          onClick={() => { setSection("invoices"); window.scrollTo(0, 0); }} />
        <AccountRow icon="favourites" label="My favourites"
          onClick={() => { setSection("favourites"); window.scrollTo(0, 0); }} />
        <AccountRow icon="help" label="Help center" onClick={() => setSection("help")} />
        <AccountRow icon="membership" label="Passes & membership" status="Not available" onClick={() => setSection("membership")} />
        <AccountRow icon="ratings" label="My ratings" onClick={() => setSection("ratings")} />
        <AccountRow icon="addresses" label="Manage addresses" onClick={() => setSection("addresses")} />
        <AccountRow icon="settings" label="Settings" onClick={() => setSection("settings")} />
        <AccountRow icon="about" label="About Ontract" onClick={() => setSection("about")} />
      </nav>

      <button type="button" className="oc-pf-logout" onClick={onLogout} disabled={busy || !onLogout}>
        <ProfileIcon name="logout" />
        {busy ? "Please wait…" : "Logout"}
      </button>
    </section>
  );
}
