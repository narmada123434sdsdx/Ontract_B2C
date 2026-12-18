import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useDispatch, useSelector } from "react-redux";

import { actions } from "./redux/customerSlice";
import api from "./customerApi";

import MyBookings from "./pages/MyBookings";
import BrowseServices from "./pages/BrowseServices";

import CustomerFooter from "./components/CustomerFooter";
import CustomerNavbar from "./components/CustomerNavbar";

import "./styles/customer.css";
import "./styles/homepage.css";

const rupees = (value) => "₹" + Number(value).toLocaleString("en-IN");

function dateToday() {
  const date = new Date();

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function pageFromUrl() {
  return window.location.pathname.replace(/\/+$/, "") === "/my-bookings"
    ? "bookings"
    : "home";
}

export default function CustomerPortal() {
  const dispatch = useDispatch();

  // Redux state
  const user = useSelector((state) => state.customer.user);

  const categories = useSelector((state) => state.customer.categories);

  const services = useSelector((state) => state.customer.services);

  const banners = useSelector((state) => state.customer.banners);

  const bookings = useSelector((state) => state.customer.bookings);

  const setUser = useCallback(
    (value) => dispatch(actions.setUser(value)),
    [dispatch],
  );

  const setBookings = useCallback(
    (value) => dispatch(actions.setBookings(value)),
    [dispatch],
  );

  // UI state
  const [category, setCategory] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setCurrentPage] = useState(pageFromUrl);

  const [selected, setSelected] = useState(null);
  const [auth, setAuth] = useState(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(true);

  const [catalogError, setCatalogError] = useState("");

  const [bookingListState, setBookingListState] = useState("loading");

  const bookingRequestId = useRef(0);
  const catalogRequestId = useRef(0);
  const pendingBookings = useRef(false);
  const dialogRef = useRef(null);

  // Navigation
  const setPage = useCallback((nextPage) => {
    const path = nextPage === "bookings" ? "/my-bookings" : "/";

    if (window.location.pathname !== path) {
      window.history.pushState(null, "", path);
    }

    setCurrentPage((currentPage) => {
      return currentPage === nextPage ? currentPage : nextPage;
    });

    window.scrollTo({
      top: 0,
      behavior: "auto",
    });
  }, []);

  useEffect(() => {
    function handleBackForward() {
      setCurrentPage(pageFromUrl());
    }

    window.addEventListener("popstate", handleBackForward);

    return () => window.removeEventListener("popstate", handleBackForward);
  }, []);

  // Load public catalog independently of authentication.
  const loadCatalog = useCallback(async () => {
    const requestId = ++catalogRequestId.current;

    setLoading(true);
    setCatalogError("");

    try {
      const [categoryData, serviceData, bannerData] = await Promise.all([
        api("categories/"),
        api("services/"),
        api("homepage/banners/").catch((bannerError) => {
          console.warn("Unable to load homepage banners", bannerError.message);
          return [];
        }),
      ]);

      if (requestId !== catalogRequestId.current) {
        return;
      }

      dispatch(actions.setCategories(categoryData));

      dispatch(actions.setServices(serviceData));

      dispatch(
        actions.setBanners(
          Array.isArray(bannerData) ? bannerData : []
        )
      );
    } catch (requestError) {
      if (requestId === catalogRequestId.current) {
        setCatalogError(requestError.message);
      }
    } finally {
      if (requestId === catalogRequestId.current) {
        setLoading(false);
      }
    }
  }, [dispatch]);

  useEffect(() => {
    loadCatalog();

    return () => {
      catalogRequestId.current += 1;
    };
  }, [loadCatalog]);

  // Restore customer session.
  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        const result = await api("session/");

        if (active) {
          setUser(result.user || null);
        }
      } catch (requestError) {
        if (active) {
          setUser(null);
          setBookings([]);
          setError(requestError.message);
        }
      } finally {
        if (active) {
          setSessionLoading(false);
        }
      }
    }

    restoreSession();

    return () => {
      active = false;
    };
  }, [setUser, setBookings]);

  // Booking history
  const refreshBookings = useCallback(async () => {
    if (!user) return;

    const requestId = ++bookingRequestId.current;

    setBookingListState("loading");
    setError("");

    try {
      const data = await api("bookings/");

      if (requestId !== bookingRequestId.current) {
        return;
      }

      setBookings(data);
      setBookingListState("ready");
    } catch (requestError) {
      if (requestId === bookingRequestId.current) {
        setError(requestError.message);
        setBookingListState("error");
      }
    }
  }, [user, setBookings]);

  useEffect(() => {
    if (page === "bookings" && user) {
      refreshBookings();
    }

    return () => {
      bookingRequestId.current += 1;
    };
  }, [page, user, refreshBookings]);

  async function loadBookings() {
    if (!user) {
      pendingBookings.current = true;
      setError("");
      setAuth("login");
      return;
    }

    if (page === "bookings") {
      await refreshBookings();
    } else {
      setBookingListState("loading");
      setPage("bookings");
    }
  }

  function openBookings() {
    if (!user) {
      pendingBookings.current = true;
      setError("");
      setAuth("login");
      return;
    }

    loadBookings();
  }

  function openHome() {
    setError("");
    setPage("home");
  }

  function openLogin() {
    pendingBookings.current = false;
    setError("");
    setAuth("login");
  }

  function choose(service) {
    if (sessionLoading || busy) return;

    pendingBookings.current = false;

    setSelected(service);
    setError("");
    setNotice("");

    if (!user) {
      setAuth("login");
    }
  }

  function closeDialog() {
    if (busy) return;

    pendingBookings.current = false;

    setAuth(null);
    setSelected(null);
    setError("");
  }

  // Basic dialog keyboard and focus management.
  const dialogOpen = Boolean(auth || (selected && user));

  useEffect(() => {
    if (!dialogOpen) return;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    const dialog = dialogRef.current;

    dialog?.querySelector("input")?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape" && !busy) {
        pendingBookings.current = false;
        setAuth(null);
        setSelected(null);
        setError("");
      }

      if (event.key !== "Tab" || !dialog) {
        return;
      }

      const elements = Array.from(
        dialog.querySelectorAll(
          "button:not(:disabled), " +
            "input:not(:disabled), " +
            "select:not(:disabled), " +
            "textarea:not(:disabled), " +
            "a[href]",
        ),
      ).filter((element) => element.getClientRects().length > 0);

      const first = elements[0];
      const last = elements[elements.length - 1];

      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;

      document.removeEventListener("keydown", handleKeyDown);

      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, [dialogOpen, busy]);

  // Authentication
  async function submitAuth(event) {
    event.preventDefault();

    if (busy || sessionLoading) return;

    setBusy(true);
    setError("");

    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));

      const endpoint = auth === "register" ? "register/" : "login/";

      const result = await api(endpoint, data);

      setUser(result.user);
      setAuth(null);

      setNotice("Welcome, " + result.user.name + "!");

      if (pendingBookings.current) {
        pendingBookings.current = false;
        setBookingListState("loading");
        setPage("bookings");
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // Booking creation
  async function submitBooking(event) {
    event.preventDefault();

    if (!selected || !user || busy) return;

    setBusy(true);
    setError("");

    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));

      const booking = await api("bookings/", {
        ...data,
        service: selected.id,
      });

      setSelected(null);

      await loadBookings();

      setNotice(
        "Booking request saved: ON-" +
          String(booking.id).padStart(5, "0") +
          ". Awaiting admin confirmation.",
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // Existing demo payment flow.
  async function payDemo(booking) {
    if (busy) return;

    const confirmed = window.confirm(
      "Record a demo payment of " +
        rupees(booking.price) +
        "? No real money will be charged.",
    );

    if (!confirmed) return;

    setBusy(true);
    setError("");

    try {
      await api("bookings/" + booking.id + "/pay-demo/", {});

      await loadBookings();

      setNotice("Demo payment recorded. " + "Awaiting provider settlement.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // Existing customer review flow.
  async function reviewBooking(booking) {
    if (busy) return;

    const rating = window.prompt("Rate this service from 1 to 5");

    if (rating === null) return;

    if (!/^[1-5]$/.test(rating)) {
      setError("Enter a rating from 1 to 5.");
      return;
    }

    const comment = window.prompt("Optional feedback (up to 500 characters)");

    if (comment === null) return;

    if (comment.length > 500) {
      setError("Feedback cannot exceed 500 characters.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      await api("bookings/" + booking.id + "/review/", {
        rating: Number(rating),
        comment,
      });

      await loadBookings();

      setNotice("Thank you for your feedback.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // Derived service search results.
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();

    return services.filter((service) => {
      const categoryMatches = !category || service.category?.id === category;

      const searchableText = [
        service.name,
        service.description,
        service.category?.name,
        service.specifications,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return categoryMatches && searchableText.includes(query);
    });
  }, [services, category, search]);

  return (
    <>
      <CustomerNavbar
        user={user}
        setPage={setPage}
        setError={setError}
        loadBookings={openBookings}
        setAuth={setAuth}
        api={api}
        setUser={setUser}
        setBookings={setBookings}
        setSelected={setSelected}
        search={search}
        setSearch={setSearch}
        page={page}
      />

      <main>
        {notice && (
          <div className="notice" role="status">
            {notice}

            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              ×
            </button>
          </div>
        )}

        {error && !dialogOpen && (
          <div className="error" role="alert">
            {error}
          </div>
        )}

        {page === "home" ? (
          <BrowseServices
            search={search}
            setSearch={setSearch}
            category={category}
            setCategory={setCategory}
            categories={categories}
            banners={banners}
            services={services}
            visible={visible}
            loading={loading}
            rupees={rupees}
            choose={choose}
            catalogError={catalogError}
            onRetry={loadCatalog}
          />
        ) : sessionLoading ? (
          <section className="booking-page">
            <h1>My bookings</h1>

            <p role="status">Restoring your session…</p>
          </section>
        ) : !user ? (
          <section className="booking-page">
            <h1>My bookings</h1>

            <p>Please sign in to view your bookings.</p>

            <button className="primary" onClick={openBookings}>
              Sign in
            </button>
          </section>
        ) : bookingListState === "loading" ? (
          <section className="booking-page">
            <h1>My bookings</h1>

            <p role="status">Loading your bookings…</p>
          </section>
        ) : bookingListState === "error" ? (
          <section className="booking-page">
            <h1>My bookings</h1>

            <p>Could not load your bookings.</p>

            <button className="primary" onClick={loadBookings}>
              Retry
            </button>
          </section>
        ) : (
          <MyBookings
            bookings={bookings}
            setPage={setPage}
            rupees={rupees}
            busy={busy}
            payDemo={payDemo}
            reviewBooking={reviewBooking}
            api={api}
            loadBookings={loadBookings}
            setError={setError}
          />
        )}
      </main>

      <CustomerFooter
        user={user}
        onExplore={openHome}
        onBookings={openBookings}
        onSignIn={openLogin}
      />

      {dialogOpen && (
        <div className="overlay">
          <div
            ref={dialogRef}
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-dialog-title"
          >
            <button
              type="button"
              className="close"
              aria-label="Close dialog"
              disabled={busy}
              onClick={closeDialog}
            >
              ×
            </button>

            {auth ? (
              <>
                <div className="section-label">WELCOME TO ONTRACT</div>

                <h2 id="customer-dialog-title">
                  {auth === "login" ? "Sign in" : "Create your account"}
                </h2>

                <p className="muted">Book and manage home services.</p>

                <form onSubmit={submitAuth}>
                  {auth === "register" && (
                    <label>
                      Full name
                      <input
                        name="name"
                        autoComplete="name"
                        required
                        maxLength={150}
                      />
                    </label>
                  )}

                  <label>
                    Email
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                    />
                  </label>

                  <label>
                    Password
                    <input
                      name="password"
                      type="password"
                      autoComplete={
                        auth === "register"
                          ? "new-password"
                          : "current-password"
                      }
                      required
                      minLength={auth === "register" ? 8 : 1}
                    />
                  </label>

                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || sessionLoading}
                  >
                    {busy
                      ? "Please wait…"
                      : auth === "login"
                        ? "Sign in"
                        : "Create account"}
                  </button>
                </form>

                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    setAuth(auth === "login" ? "register" : "login");

                    setError("");
                  }}
                >
                  {auth === "login"
                    ? "New customer? Register"
                    : "Already registered? Sign in"}
                </button>
              </>
            ) : (
              <>
                <div className="section-label">SCHEDULE YOUR SERVICE</div>

                <h2 id="customer-dialog-title">{selected.name}</h2>

                <p className="muted">
                  {rupees(selected.price)}
                  {" · "}
                  {selected.duration_minutes}
                  {" min"}
                </p>

                <form onSubmit={submitBooking}>
                  <label>
                    Date
                    <input
                      type="date"
                      name="scheduled_date"
                      min={dateToday()}
                      required
                    />
                  </label>

                  <label>
                    Preferred time
                    <select name="scheduled_time" required>
                      <option value="">Select a slot</option>

                      {Array.from({ length: 10 }, (_, index) => index + 9).map(
                        (hour) => (
                          <option
                            key={hour}
                            value={String(hour).padStart(2, "0") + ":00"}
                          >
                            {hour > 12 ? hour - 12 : hour}
                            :00 {hour >= 12 ? "PM" : "AM"}
                          </option>
                        ),
                      )}
                    </select>
                  </label>

                  <label>
                    Service address
                    <textarea
                      name="address"
                      autoComplete="street-address"
                      minLength={10}
                      maxLength={300}
                      required
                      placeholder="House, street, city, PIN"
                    />
                  </label>

                  <label>
                    Mobile number
                    <input
                      name="phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      pattern="[0-9]{10}"
                      maxLength={10}
                      title="10 digit mobile number"
                      required
                    />
                  </label>

                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}

                  <button type="submit" className="primary" disabled={busy}>
                    {busy
                      ? "Saving…"
                      : "Request booking · " + rupees(selected.price)}
                  </button>
                </form>

                <small>
                  Admin will assign a contractor. Payment is simulated after
                  service completion; no real charges.
                </small>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
