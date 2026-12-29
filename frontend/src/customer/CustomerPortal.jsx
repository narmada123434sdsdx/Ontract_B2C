import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useDispatch, useSelector } from "react-redux";
import useRazorpayPayment from "./hooks/useRazorpayPayment";

import { actions } from "./redux/customerSlice";
import CustomerPushPermission from "../shared/CustomerPushPermission";
import api from "./customerApi";

import MyBookings from "./pages/MyBookings";
import ServiceAddress from "./components/ServiceAddress";
import CustomerProfile from "./pages/CustomerProfile";
import { CustomerFavouritesProvider } from "./components/CustomerFavourites";
import CartPage from "./pages/CartPage";
import { useCustomerLocation } from "./components/LocationSelector";
import {
  BookingConfirmation,
  createCartConfirmation,
  createSingleConfirmation,
} from "./components/CustomerBookingExperience";
import ServiceSlotPicker, { dateInIndia } from "./pages/ServiceSlotPicker";
import BrowseServices from "./pages/BrowseServices";

import CustomerFooter from "./components/CustomerFooter";
import CustomerNavbar, { matchesServiceSearch } from "./components/CustomerNavbar";
import OtpVerification from "../shared/OtpVerification";
import CustomerMobileNav from "./components/CustomerMobileNav";

import "./styles/customer.css";
import "./styles/homepage.css";

// =========================================================
// CUSTOMER PORTAL CONFIGURATION
// =========================================================

const rupees = (value) => "₹" + Number(value).toLocaleString("en-IN");

const CART_STORAGE = "ontract-customer-cart-v1";
const CHECKOUT_STORAGE = "ontract-customer-checkout-v1";
const MAX_CART_ITEMS = 10;
const BOOKING_REFRESH_MS = 10_000;

// =========================================================
// NAVIGATION HELPERS
// =========================================================

function pageFromUrl() {
  const path = window.location.pathname.replace(/\/+$/, "");

  if (path === "/my-bookings") return "bookings";
  if (path === "/cart") return "cart";
  if (path === "/profile") return "profile";

  return "home";
}

// Category pages use a query parameter, so a category can be refreshed
// or restored by the browser's Back/Forward buttons.
function categoryFromUrl() {
  if (pageFromUrl() !== "home") return 0;
  const raw = new URLSearchParams(window.location.search).get("category");
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

// =========================================================
// CART STORAGE HELPERS
// =========================================================

function readCart() {
  try {
    const ids = JSON.parse(sessionStorage.getItem(CART_STORAGE) || "[]");

    return Array.isArray(ids)
      ? [
          ...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
        ].slice(0, MAX_CART_ITEMS)
      : [];
  } catch {
    return [];
  }
}

function readCheckout() {
  try {
    return JSON.parse(sessionStorage.getItem(CHECKOUT_STORAGE) || "null");
  } catch {
    return null;
  }
}

function saveSessionValue(key, value) {
  try {
    if (value === null) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Browsing without session storage still works.
  }
}

// =========================================================
// CUSTOMER PORTAL
// =========================================================

export default function CustomerPortal() {
  const dispatch = useDispatch();

  // =======================================================
  // REDUX STATE
  // =======================================================

  const user = useSelector((state) => state.customer.user);
  // One location controller shared by the navbar and both booking forms.
  const customerLocation = useCustomerLocation(user);

  const categories = useSelector((state) => state.customer.categories);

  const services = useSelector((state) => state.customer.services);

  const banners = useSelector((state) => state.customer.banners);

  const bookings = useSelector((state) => state.customer.bookings);

  const setUser = useCallback(
    (value) => dispatch(actions.setUser(value)),
    [dispatch],
  );

  // All booking writers, including the existing Razorpay hook, invalidate
  // older background responses before updating Redux.
  const bookingDataRevision = useRef(0);
  const setBookings = useCallback(
    (value) => {
      bookingDataRevision.current += 1;
      dispatch(actions.setBookings(value));
    },
    [dispatch],
  );

  // =======================================================
  // CUSTOMER UI STATE
  // =======================================================

  const [category, setCategoryState] = useState(categoryFromUrl);
  const [search, setSearch] = useState("");

  const [page, setCurrentPage] = useState(pageFromUrl);

  const [selected, setSelected] = useState(null);
  const [auth, setAuth] = useState(null);
  const [otpChallenge, setOtpChallenge] = useState(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bookingConfirmation, setBookingConfirmation] = useState(null);
  useEffect(() => {
    setBookingConfirmation(null);
  }, [user?.id]);

  const [operationBusy, setBusy] = useState(false);

  const { payBooking, recoverBookingPayment, paymentState, paymentBusy } =
    useRazorpayPayment({
      user,
      setBookings,
      setError,
      setNotice,
    });

  const busy = operationBusy || paymentBusy;
  const [loading, setLoading] = useState(true);

  const [sessionLoading, setSessionLoading] = useState(true);

  const [catalogError, setCatalogError] = useState("");

  const [trackingId, setTrackingId] = useState(null);
  useEffect(() => {
    if (page !== "bookings" || !user) setTrackingId(null);
  }, [page, user]);
  const [bookingListState, setBookingListState] = useState("loading");
  const [bookingLastUpdated, setBookingLastUpdated] = useState(null);
  const [bookingAutoRefreshFailed, setBookingAutoRefreshFailed] = useState(false);

  useEffect(() => {
    setBookingLastUpdated(null);
    setBookingAutoRefreshFailed(false);
  }, [user?.id]);

  // =======================================================
  // SERVICE SLOT STATE
  // =======================================================

  const [singleSlot, setSingleSlot] = useState({
    date: dateInIndia(),
    time: "",
  });

  // =======================================================
  // CART STATE
  // =======================================================

  const [cartIds, setCartIds] = useState(readCart);

  const checkoutRef = useRef(readCheckout());
  const checkoutLock = useRef(false);
  const rebookLock = useRef(false);

  const bookingRequestId = useRef(0);
  const bookingPollLock = useRef(null);
  const bookingMutationCount = useRef(0);
  const catalogRequestId = useRef(0);

  // Preserve the existing booking API calls from MyBookings. Only record
  // when a write is in progress so a poll cannot apply a pre-write snapshot.
  const bookingActionApi = useCallback(async (...args) => {
    if (args[1] === undefined) return api(...args);
    bookingMutationCount.current += 1;
    bookingDataRevision.current += 1;
    try {
      return await api(...args);
    } finally {
      bookingMutationCount.current -= 1;
      bookingDataRevision.current += 1;
    }
  }, []);

  const pendingBookings = useRef(false);
  const dialogRef = useRef(null);

  const cartItems = useMemo(
    () =>
      cartIds
        .map((id) => services.find((service) => service.id === id))
        .filter(Boolean),
    [cartIds, services],
  );

  useEffect(() => {
    saveSessionValue(CART_STORAGE, cartIds);
  }, [cartIds]);

  // =======================================================
  // CUSTOMER NAVIGATION
  // =======================================================

  const setCategory = useCallback((value) => {
    const candidate = Number(value);
    const nextCategory = Number.isSafeInteger(candidate) && candidate > 0 ? candidate : 0;
    if (pageFromUrl() === "home") {
      const url = new URL(window.location.href);
      if (nextCategory) url.searchParams.set("category", String(nextCategory));
      else url.searchParams.delete("category");
      if (url.href !== window.location.href) {
        window.history.pushState(null, "", url.pathname + url.search + url.hash);
      }
    }
    setCategoryState(nextCategory);
  }, []);

  const setPage = useCallback((nextPage) => {
    const path =
      nextPage === "bookings"
        ? "/my-bookings"
        : nextPage === "cart"
          ? "/cart"
          : nextPage === "profile"
            ? "/profile"
            : "/";

    if (window.location.pathname !== path) {
      window.history.pushState(null, "", path);
      if (nextPage === "home") {
        setCategoryState(categoryFromUrl());
      }
    }

    if (nextPage === "bookings" || nextPage === "profile") {
      setBookingListState("loading");
    }

    setCurrentPage(nextPage);

    window.scrollTo({
      top: 0,
      behavior: "auto",
    });
  }, []);

  useEffect(() => {
    function handleBackForward() {
      const nextPage = pageFromUrl();

      setCategoryState(categoryFromUrl());
      setSearch("");

      if (nextPage !== page) {
        if (nextPage === "bookings" || nextPage === "profile") {
          setBookingListState("loading");
        }

        setCurrentPage(nextPage);
      }
    }

    window.addEventListener("popstate", handleBackForward);

    return () => {
      window.removeEventListener("popstate", handleBackForward);
    };
  }, [page]);

  // =======================================================
  // LOAD DYNAMIC CUSTOMER CATALOG
  // =======================================================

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

      dispatch(actions.setBanners(Array.isArray(bannerData) ? bannerData : []));
      return serviceData;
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

  // =======================================================
  // RESTORE CUSTOMER SESSION
  // =======================================================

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

  // =======================================================
  // CUSTOMER BOOKING HISTORY
  // =======================================================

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

      if (!Array.isArray(data)) {
        throw new Error("Invalid bookings response.");
      }
      setBookings(data);
      setBookingLastUpdated(Date.now());
      setBookingAutoRefreshFailed(false);
      setBookingListState("ready");
    } catch (requestError) {
      if (requestId === bookingRequestId.current) {
        setError(requestError.message);
        setBookingListState("error");
      }
    }
  }, [user, setBookings]);

  useEffect(() => {
    if ((page === "bookings" || page === "profile") && user) {
      refreshBookings();
    }

    return () => {
      bookingRequestId.current += 1;
    };
  }, [page, user, refreshBookings]);

  // =======================================================
  // SILENT BOOKING STATUS REFRESH
  // =======================================================

  useEffect(() => {
    if (page !== "bookings" || !user || sessionLoading || busy ||
        bookingListState !== "ready") return;

    let disposed = false;
    let lastAttempt = Date.now();

    async function pollBookings() {
      if (disposed || document.visibilityState === "hidden" ||
          bookingPollLock.current || bookingMutationCount.current > 0) return;

      // Focus and visibility events can fire together; avoid duplicate calls.
      const now = Date.now();
      if (now - lastAttempt < BOOKING_REFRESH_MS - 100) return;
      lastAttempt = now;
      const token = {};
      bookingPollLock.current = token;

      const requestId = bookingRequestId.current;
      const revision = bookingDataRevision.current;

      function isCurrent() {
        return !disposed &&
          document.visibilityState !== "hidden" &&
          bookingRequestId.current === requestId &&
          bookingDataRevision.current === revision &&
          bookingMutationCount.current === 0;
      }

      try {
        const data = await api("bookings/");
        // A late response must not replace a newer manual refresh, a
        // completed payment/action, or another customer's booking history.
        if (!isCurrent()) return;
        if (!Array.isArray(data)) throw new Error("Invalid bookings response.");

        setBookings(data);
        setBookingLastUpdated(Date.now());
        setBookingAutoRefreshFailed(false);
      } catch {
        // Keep the last received list visible. The next tick retries.
        // Do not clear notices or show a full-page error during polling.
        if (isCurrent()) setBookingAutoRefreshFailed(true);
      } finally {
        if (bookingPollLock.current === token) bookingPollLock.current = null;
      }
    }

    const timer = window.setInterval(pollBookings, BOOKING_REFRESH_MS);
    const resume = () => { void pollBookings(); };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
    };
  }, [page, user, sessionLoading, busy, bookingListState, setBookings]);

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
    if (sessionLoading || busy) return;

    if (!user) {
      pendingBookings.current = true;

      setSelected(null);
      setError("");
      setAuth("login");

      return;
    }

    loadBookings();
  }

  function openHome() {
    setError("");
    setCategory(0);
    setSearch("");
    setPage("home");
  }

  function handleCatalogSearch(query, categoryId = 0) {
    if (busy || sessionLoading || dialogOpen) return;

    const term = String(query || "").trim();
    const id = Number(categoryId);
    const selectedCategoryId = Number.isSafeInteger(id) && id > 0 ? id : 0;

    setError("");
    setPage("home");
    // Apply the search across all categories unless a result selected a category.
    setCategory(selectedCategoryId);
    setSearch(term);

    if (term) {
      requestAnimationFrame(() => {
        document.getElementById("catalog")?.scrollIntoView({ behavior: "auto", block: "start" });
      });
    }
  }

  function openProfile() {
    if (busy || sessionLoading) return;

    setError("");
    setNotice("");
    setPage("profile");
  }

  async function signOutCustomer() {
    if (busy || sessionLoading) return;

    setBusy(true);
    setError("");

    try {
      await api("logout/", {});
      bookingRequestId.current += 1;
      setUser(null);
      setBookings([]);
      setSelected(null);
      setAuth(null);
      setOtpChallenge(null);
      pendingBookings.current = false;
      setNotice("");
      clearCart();
      openHome();
    } catch (requestError) {
      setError(requestError.message || "Unable to sign out. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function openLogin() {
    if (sessionLoading || busy) return;

    pendingBookings.current = false;

    setSelected(null);
    setError("");
    setAuth("login");
  }

  // =======================================================
  // ADD SERVICE TO CART
  // =======================================================

  function addToCart(service) {
    if (sessionLoading || busy || checkoutLock.current) return;

    if (!service?.id) return;

    if (!user) {
      openLogin();
      return;
    }

    if (cartIds.includes(service.id)) {
      setNotice(service.name + " is already in your cart.");

      return;
    }

    if (cartIds.length >= MAX_CART_ITEMS) {
      setError("You can book up to 10 services at a time.");

      return;
    }

    setError("");

    setCartIds((ids) =>
      ids.includes(service.id) || ids.length >= MAX_CART_ITEMS
        ? ids
        : [...ids, service.id],
    );

    setNotice(service.name + " added to your cart.");
  }

  // =======================================================
  // REBOOK A PREVIOUSLY COMPLETED SERVICE
  // =======================================================

  async function rebookService(booking) {
    if (sessionLoading || busy || checkoutLock.current || rebookLock.current) return;
    if (!user || !["PAID", "COMPLETED"].includes(booking?.status)) return;

    // Match the catalog ID, never the service name or historical price.
    const serviceId = Number(booking.service);
    if (!Number.isSafeInteger(serviceId) || serviceId <= 0) {
      setError("This booking does not have a valid service reference.");
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    if (!cartIds.includes(serviceId) && cartIds.length >= MAX_CART_ITEMS) {
      setError("Your cart has 10 services. Remove a service before booking again.");
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    rebookLock.current = true;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      // Refresh the active catalog so changed prices and removed services
      // are handled before the customer reaches the cart.
      const currentServices = await loadCatalog();
      if (pageFromUrl() !== "bookings") return;

      if (!Array.isArray(currentServices)) {
        throw new Error("Could not refresh services. Please try Book again.");
      }

      const service = currentServices.find((item) => Number(item.id) === serviceId);
      if (!service || service.active === false) {
        throw new Error("This service is no longer available for booking.");
      }

      // Reuse the existing cart rules and preserve other cart items.
      addToCart(service);
      setPage("cart");
      setNotice(
        service.name + (cartIds.includes(service.id) ? " is already in your cart. " : " added to your cart. ") +
          "Choose a new service date and time to book again.",
      );
    } catch (requestError) {
      if (pageFromUrl() === "bookings") {
        setError(requestError.message || "Could not rebook this service. Please try again.");
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    } finally {
      rebookLock.current = false;
      setBusy(false);
    }
  }

  // =======================================================
  // REMOVE SERVICE FROM CART
  // =======================================================

  function removeFromCart(id) {
    if (busy || checkoutLock.current) return;

    setCartIds((ids) => ids.filter((item) => item !== id));

    setError("");
  }

  function clearUnavailableServices() {
    if (loading || catalogError || busy || checkoutLock.current) {
      return;
    }

    setCartIds((ids) =>
      ids.filter((id) => services.some((service) => service.id === id)),
    );

    setError("");
  }

  // =======================================================
  // CLEAR CART
  // =======================================================

  function clearCart() {
    setCartIds([]);

    checkoutRef.current = null;

    saveSessionValue(CART_STORAGE, null);
    saveSessionValue(CHECKOUT_STORAGE, null);
  }

  // =======================================================
  // OPEN SHOPPING CART
  // =======================================================

  function openCart() {
    if (busy || checkoutLock.current) return;

    setError("");
    setNotice("");

    setPage("cart");
  }

  // =======================================================
  // MULTIPLE SERVICE CART CHECKOUT
  // =======================================================

  async function submitCart(event) {
    event.preventDefault();

    if (checkoutLock.current || busy || sessionLoading || loading) {
      return;
    }

    if (!user) {
      pendingBookings.current = false;

      setSelected(null);
      setError("");
      setAuth("login");

      return;
    }

    if (catalogError) {
      setError("Unable to verify the service catalog. Please retry.");

      return;
    }

    if (!cartItems.length || cartItems.length !== cartIds.length) {
      setError("Remove unavailable services and try again.");

      return;
    }

    const form = new FormData(event.currentTarget);

    const data = {
      address: String(form.get("address") || "").trim(),

      phone: String(form.get("phone") || ""),

      items: cartItems.map((service) => ({
        service: service.id,

        scheduled_date: String(form.get("date-" + service.id) || ""),

        scheduled_time: String(form.get("time-" + service.id) || ""),

        expected_price: String(service.price),
      })),
    };

    if (data.address.length < 10 || data.address.length > 300) {
      setError("Enter a valid service address.");

      return;
    }

    if (!/^[0-9]{10}$/.test(data.phone)) {
      setError("Enter a valid 10 digit mobile number.");

      return;
    }

    if (
      data.items.some((item) => !item.scheduled_date || !item.scheduled_time)
    ) {
      setError("Choose an available date and time for every service.");

      return;
    }

    checkoutLock.current = true;

    setBusy(true);
    setError("");

    try {
      // Retain the same request ID when retrying
      // an identical checkout request.

      if (!window.crypto?.subtle || !window.crypto?.randomUUID) {
        throw new Error("Secure checkout requires HTTPS or localhost.");
      }

      const bytes = new TextEncoder().encode(JSON.stringify([user.id, data]));

      const digest = await window.crypto.subtle.digest("SHA-256", bytes);

      const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");

      if (
        checkoutRef.current?.fingerprint !== fingerprint ||
        !checkoutRef.current?.request_id
      ) {
        checkoutRef.current = {
          fingerprint,
          request_id: window.crypto.randomUUID(),
        };

        saveSessionValue(CHECKOUT_STORAGE, checkoutRef.current);
      }

      const result = await api("bookings/cart/", {
        ...data,

        request_id: checkoutRef.current.request_id,
      });

      // Display a receipt only after the booking API succeeds.
      setBookingConfirmation(createCartConfirmation(result, data, cartItems, user.id));
      clearCart();

      await loadBookings();

      setNotice(
        result.order_reference +
          " created: " +
          result.booking_ids.length +
          " service booking(s). " +
          "Awaiting admin confirmation.",
      );
    } catch (requestError) {
      setError(
        requestError.message ||
          "Could not book services. Check My bookings before submitting different details.",
      );
    } finally {
      checkoutLock.current = false;

      setBusy(false);
    }
  }

  // =======================================================
  // SINGLE SERVICE BOOKING SELECTION
  // =======================================================

  function choose(service) {
    if (sessionLoading || busy || checkoutLock.current) {
      return;
    }

    pendingBookings.current = false;

    setSingleSlot({
      date: dateInIndia(),
      time: "",
    });

    setSelected(service);

    setError("");
    setNotice("");

    if (!user) {
      setAuth("login");
    }
  }

  // =======================================================
  // CLOSE CUSTOMER DIALOG
  // =======================================================

  function closeDialog() {
    if (busy) return;

    pendingBookings.current = false;

    setAuth(null);
    setSelected(null);
    setError("");
  }

  // =======================================================
  // DIALOG ACCESSIBILITY AND KEYBOARD MANAGEMENT
  // =======================================================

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

        return;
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

  // =======================================================
  // CUSTOMER AUTHENTICATION
  // =======================================================

  async function submitAuth(event) {
    event.preventDefault();

    if (busy || sessionLoading) return;

    setBusy(true);
    setError("");

    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));

      const endpoint = auth === "register" ? "register/" : "login/";

      const result = await api(endpoint, data);

      if (result.challengeId) {
        setOtpChallenge(result);
        setAuth("otp");
        return;
      }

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

  async function verifyOtp(event) {
    event.preventDefault();
    if (busy || !otpChallenge) return;
    setBusy(true);
    setError("");
    try {
      const data = new FormData(event.currentTarget);
      const result = await api("otp/verify/", {
        challengeId: otpChallenge.challengeId,
        otp: data.get("otp"),
      });
      setUser(result.user);
      setOtpChallenge(null);
      setAuth(null);
      setNotice("Welcome, " + result.user.name + "!");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function resendOtp() {
    if (busy || !otpChallenge) return;
    setBusy(true);
    setError("");
    try {
      setOtpChallenge(
        await api("otp/resend/", {
          challengeId: otpChallenge.challengeId,
        }),
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  function cancelOtp() {
    setOtpChallenge(null);
    setAuth("login");
    setError("");
  }

  // =======================================================
  // SINGLE SERVICE BOOKING CREATION
  // =======================================================

  async function submitBooking(event) {
    event.preventDefault();

    if (!selected || !user || busy || checkoutLock.current) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));

      if (!data.scheduled_date || !data.scheduled_time) {
        throw new Error("Choose an available service slot.");
      }

      const booking = await api("bookings/", {
        ...data,
        service: selected.id,
      });

      setBookingConfirmation(createSingleConfirmation(booking, data, selected, user.id));
      setSelected(null);

      await loadBookings();

      const reference =
        booking.booking_reference ||
        "ON-" + String(booking.id).padStart(5, "0");

      setNotice(
        "Booking request saved: " +
          reference +
          ". Awaiting admin confirmation.",
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // =======================================================
  // EXISTING DEMO PAYMENT FLOW
  // =======================================================

  // =======================================================
  // CUSTOMER REVIEW FLOW
  // =======================================================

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

  // =======================================================
  // SERVICE SEARCH AND CATEGORY FILTERING
  // =======================================================

  const visible = useMemo(() => {
    return services.filter((service) => {
      const categoryMatches = !category || String(service.category?.id) === String(category);
      return categoryMatches && matchesServiceSearch(service, search);
    });
  }, [services, category, search]);

  // =======================================================
  // CUSTOMER PORTAL RENDERING
  // =======================================================

  return (
    <CustomerFavouritesProvider userId={user?.id} sessionLoading={sessionLoading}
      busy={busy} services={services} catalogLoading={loading} catalogError={catalogError}
      onRetry={loadCatalog} addToCart={addToCart} cartIds={cartIds} openCart={openCart}
      onSignIn={openLogin} onExplore={openHome} rupees={rupees} onError={setError}>
    <>
      <CustomerNavbar
        user={user}
        location={customerLocation}
        setPage={setPage}
        setError={setError}
        search={search}
        setSearch={setSearch}
        page={page}
        onHome={openHome}
        onProfile={openProfile}
        categories={categories}
        services={services}
        cartCount={cartIds.length}
        cartItems={cartItems}
        openCart={openCart}
        onCatalogSearch={handleCatalogSearch}
        loading={loading}
        catalogError={catalogError}
        onRetry={loadCatalog}
        busy={busy || sessionLoading || dialogOpen}
      />

      <main>
        <CustomerPushPermission key={user?.id || user?.username || "guest"} user={user} api={api} showSettings={page === "profile"} />

        {/* CUSTOMER NOTIFICATIONS */}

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

        {/* CUSTOMER ERROR MESSAGES */}

        {error && !dialogOpen && (
          <div className="error" role="alert">
            {error}
          </div>
        )}

        {/* CUSTOMER HOMEPAGE */}

        {page === "profile" ? (
          <CustomerProfile
            user={user}
            sessionLoading={sessionLoading}
            bookings={bookings}
            bookingListState={bookingListState}
            busy={busy}
            onSignIn={openLogin}
            onBookings={openBookings}
            onLogout={signOutCustomer}
            onRefreshBookings={refreshBookings}
            onHome={openHome}
            profileApi={api}
            onProfileUpdated={setUser}
          />
        ) : page === "home" ? (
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
            addToCart={addToCart}
            cartIds={cartIds}
            removeFromCart={removeFromCart}
            openCart={openCart}
            busy={busy}
          />
        ) : page === "cart" ? (
          <>
            {/* SHOPPING CART */}

            {catalogError ? (
              <section className="booking-page">
                <h1>Your cart</h1>

                <p role="alert">Could not load the service catalog.</p>

                <button
                  type="button"
                  className="primary"
                  onClick={loadCatalog}
                  disabled={loading}
                >
                  Retry
                </button>
              </section>
            ) : (
              <CartPage
                items={cartItems}
                location={customerLocation}
                unavailable={loading ? 0 : cartIds.length - cartItems.length}
                loading={loading || sessionLoading}
                user={user}
                rupees={rupees}
                busy={busy}
                remove={removeFromCart}
                clearUnavailable={clearUnavailableServices}
                continueShopping={openHome}
                signIn={openLogin}
                submit={submitCart}
              />
            )}
          </>
        ) : sessionLoading ? (
          <section className="booking-page">
            <h1>My bookings</h1>

            <p role="status">Restoring your session…</p>
          </section>
        ) : !user ? (
          <section className="booking-page">
            <h1>My bookings</h1>

            <p>Please sign in to view your bookings.</p>

            <button type="button" className="primary" onClick={openBookings}>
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

            <button type="button" className="primary" onClick={loadBookings}>
              Retry
            </button>
          </section>
        ) : (
          <MyBookings
            trackingId={trackingId}
            setTrackingId={setTrackingId}
            bookings={bookings}
            setPage={setPage}
            rupees={rupees}
            busy={busy}
            payBooking={payBooking}
            paymentState={paymentState}
            reviewBooking={reviewBooking}
            api={bookingActionApi}
            loadBookings={loadBookings}
            bookingLastUpdated={bookingLastUpdated}
            bookingAutoRefreshFailed={bookingAutoRefreshFailed}
            setError={setError}
            recoverBookingPayment={recoverBookingPayment}
            onRebook={rebookService}
          />
        )}
      </main>

      <BookingConfirmation
        receipt={!busy && !dialogOpen && user?.id != null &&
          bookingConfirmation?.ownerId === String(user.id) ? bookingConfirmation : null}
        onClose={() => setBookingConfirmation(null)}
        onViewBookings={() => {
          const ids = bookingConfirmation?.bookingIds || [];
          setBookingConfirmation(null);
          // Reuse the existing MyBookings / BookingTracking workflow.
          // For several appointments show the list; for one, open its tracking view.
          setTrackingId(ids.length === 1 ? ids[0] : null);
          openBookings();
        }}
      />

      {/* MOBILE CUSTOMER NAVIGATION AND FLOATING CART */}

      <CustomerMobileNav
        page={page}
        cartCount={cartIds.length}
        onHome={openHome}
        onBookings={openBookings}
        onCart={openCart}
        hidden={dialogOpen || page === "profile"}
      />

      {/* CUSTOMER FOOTER */}

      {page !== "profile" && (
        <CustomerFooter
          user={user}
          onExplore={openHome}
          onBookings={openBookings}
          onSignIn={openLogin}
        />
      )}

      {/* CUSTOMER AUTHENTICATION AND BOOKING DIALOG */}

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
                {auth === "otp" ? (
                  <OtpVerification
                    challenge={otpChallenge}
                    verify={verifyOtp}
                    resend={resendOtp}
                    cancel={cancelOtp}
                    error={error}
                    busy={busy}
                  />
                ) : (
                  <>
                    {/* LOGIN AND REGISTRATION */}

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
                        {auth === "register" ? "Email" : "Username or email"}
                        <input
                          name={auth === "register" ? "email" : "username"}
                          type={auth === "register" ? "email" : "text"}
                          placeholder={
                            auth === "register" ? "Email" : "Username or email"
                          }
                          autoComplete={
                            auth === "register" ? "email" : "username"
                          }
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
                )}
              </>
            ) : (
              <>
                {/* SINGLE SERVICE BOOKING */}

                <div className="section-label">SCHEDULE YOUR SERVICE</div>

                <h2 id="customer-dialog-title">{selected.name}</h2>

                <p className="muted">
                  {rupees(selected.price)}
                  {" · "}
                  {selected.duration_minutes}
                  {" min"}
                </p>

                <form onSubmit={submitBooking}>
                  {/* DYNAMIC SERVICE AVAILABILITY */}

                  <ServiceSlotPicker
                    key={selected.id}
                    service={selected}
                    value={singleSlot}
                    onChange={setSingleSlot}
                    busy={busy}
                    dateName="scheduled_date"
                    timeName="scheduled_time"
                  />

                  <ServiceAddress key={user?.id} saved={user?.saved_address}
                    location={customerLocation} busy={busy} />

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

                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || !singleSlot.date || !singleSlot.time}
                  >
                    {busy
                      ? "Saving…"
                      : "Request booking · " + rupees(selected.price)}
                  </button>
                </form>

                <small>
                  Admin will assign a contractor. Payment is collected securely
                  after service completion.
                </small>
              </>
            )}
          </div>
        </div>
      )}
    </>
    </CustomerFavouritesProvider>
  );
}
