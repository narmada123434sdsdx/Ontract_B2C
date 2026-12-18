import MyBookings from "./pages/MyBookings";
import CartPage from "./pages/CartPage";
import ServiceSlotPicker, {dateInIndia} from "./pages/ServiceSlotPicker";
import BrowseServices from "./pages/BrowseServices";
import "./styles/customer.css";
import React, {useEffect, useState, useRef} from "react";
import {useDispatch, useSelector} from "react-redux";
import {actions} from "./redux/customerSlice";
import api from "./customerApi";
import CustomerFooter from "./components/CustomerFooter";
import CustomerNavbar from "./components/CustomerNavbar";
const rupees = (v) => "₹" + Number(v).toLocaleString("en-IN");
const dateToday = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); };
// Keep customer navigation in the URL so refresh and browser Back work.
const pageFromUrl = () => {
    const path = window.location.pathname.replace(/\/+$/, "");
    if (path === "/my-bookings") return "bookings";
    if (path === "/cart") return "cart";
    return "home";
};
const CART_STORAGE = "ontract-customer-cart-v1";
const CHECKOUT_STORAGE = "ontract-customer-checkout-v1";
function readCart() {
    try {
        const ids = JSON.parse(sessionStorage.getItem(CART_STORAGE) || "[]");
        return Array.isArray(ids)
            ? [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))].slice(0,10)
            : [];
    } catch { return []; }
}
function readCheckout() {
    try { return JSON.parse(sessionStorage.getItem(CHECKOUT_STORAGE) || "null"); }
    catch { return null; }
}
function saveSessionValue(key, value) {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(value));
    } catch { /* Browsing without storage still works. */ }
}

export default function CustomerPortal() {
    const dispatch = useDispatch();
    const user = useSelector(state => state.customer.user);
    const setUser = value => dispatch(actions.setUser(value));
    const categories = useSelector(state => state.customer.categories);
    const setCategories = value => dispatch(actions.setCategories(value));
    const services = useSelector(state => state.customer.services);
    const setServices = value => dispatch(actions.setServices(value));
    const [category, setCategory] = useState(0), [search, setSearch] = useState("");
    const [page, setCurrentPage] = useState(pageFromUrl);
    const [bookingListState, setBookingListState] = useState("loading");
    function setPage(nextPage) {
        const path = nextPage === "bookings" ? "/my-bookings" : nextPage === "cart" ? "/cart" : "/";
        if (window.location.pathname !== path)
            window.history.pushState(null, "", path);
        if (page !== nextPage && nextPage === "bookings")
            setBookingListState("loading");
        setCurrentPage(nextPage);
    }
    useEffect(() => {
        const handleBackForward = () => {
            const nextPage = pageFromUrl();
            if (nextPage !== page) {
                if (nextPage === "bookings") setBookingListState("loading");
                setCurrentPage(nextPage);
            }
        };
        window.addEventListener("popstate", handleBackForward);
        return () => window.removeEventListener("popstate", handleBackForward);
    }, [page]);
    const bookings = useSelector(state => state.customer.bookings);
    const setBookings = value => dispatch(actions.setBookings(value));
    const [selected, setSelected] = useState(null), [auth, setAuth] = useState(null);
    const [singleSlot,setSingleSlot] = useState({date:dateInIndia(),time:""});
    const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
    const [cartIds, setCartIds] = useState(readCart);
    const checkoutRef = useRef(readCheckout());
    const checkoutLock = useRef(false);
    const cartItems = cartIds.map(id => services.find(s => s.id === id)).filter(Boolean);
    useEffect(() => { saveSessionValue(CART_STORAGE, cartIds); }, [cartIds]);

    function addToCart(service) {
        if (busy || checkoutLock.current) return;
        if (cartIds.includes(service.id)) { setNotice(service.name + " is already in your cart."); return; }
        if (cartIds.length >= 10) { setError("You can book up to 10 services at a time."); return; }
        setError("");
        setCartIds(ids => ids.includes(service.id) || ids.length >= 10 ? ids : [...ids, service.id]);
        setNotice(service.name + " added to your cart.");
    }

    function clearCart() {
        setCartIds([]);
        checkoutRef.current = null;
        saveSessionValue(CART_STORAGE, null);
        saveSessionValue(CHECKOUT_STORAGE, null);
    }

    function openCart() {
        setError("");
        setNotice("");
        setPage("cart");
    }

    async function submitCart(event) {
        event.preventDefault();
        if (checkoutLock.current || busy) return;
        if (!user) { setAuth("login"); return; }
        if (!cartItems.length || cartItems.length !== cartIds.length) {
            setError("Remove unavailable services and try again.");
            return;
        }
        const form = new FormData(event.currentTarget);
        const data = {
            address: String(form.get("address") || "").trim(),
            phone: String(form.get("phone") || ""),
            items: cartItems.map(service => ({
                service: service.id,
                scheduled_date: String(form.get("date-" + service.id) || ""),
                scheduled_time: String(form.get("time-" + service.id) || ""),
                expected_price: String(service.price),
            })),
        };

        checkoutLock.current = true;
        setBusy(true);
        setError("");
        try {
            // Keep the request token for a retry of the same order, even after refresh.
            // The stored fingerprint contains no raw address or phone.
            const bytes = new TextEncoder().encode(JSON.stringify([user.id, data]));
            const digest = await crypto.subtle.digest("SHA-256", bytes);
            const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
            if (checkoutRef.current?.fingerprint !== fingerprint) {
                checkoutRef.current = {fingerprint, request_id: crypto.randomUUID()};
                saveSessionValue(CHECKOUT_STORAGE, checkoutRef.current);
            }
            const result = await api("bookings/cart/", {...data, request_id: checkoutRef.current.request_id});
            clearCart();
            await loadBookings();
            setNotice(result.order_reference + " created: " + result.booking_ids.length +
                " service booking(s). Awaiting admin confirmation.");
        } catch (e) {
            setError(e.message || "Could not book services. Check My bookings before submitting different details.");
        } finally {
            checkoutLock.current = false;
            setBusy(false);
        }
    }

    useEffect(() => { Promise.all([api("session/"), api("categories/"), api("services/")]).then(([a, b, c]) => { setUser(a.user); setCategories(b); setServices(c); }).catch(e => setError(e.message)).finally(() => setLoading(false)); }, []);
    // Load booking data only after the logged-in customer has been restored.
    async function refreshBookings() {
        setBookingListState("loading");
        setError("");
        try {
            setBookings(await api("bookings/"));
            setBookingListState("ready");
        } catch (e) {
            setError(e.message);
            setBookingListState("error");
        }
    }
    useEffect(() => {
        if (page === "bookings" && user) refreshBookings();
    }, [page, user]);

    async function loadBookings() {
        if (page === "bookings") {
            await refreshBookings();
        } else {
            // The effect above fetches the list when the page changes.
            setPage("bookings");
        }
    }
    function choose(s) { setSingleSlot({date:dateInIndia(),time:""}); setSelected(s); setError(""); setNotice(""); if (!user)
        setAuth("login"); }
    async function submitAuth(e) { e.preventDefault(); setBusy(true); setError(""); try {
        let data = Object.fromEntries(new FormData(e.currentTarget));
        let result = await api(auth === "register" ? "register/" : "login/", data);
        setUser(result.user);
        setAuth(null);
        setNotice("Welcome, " + result.user.name + "!");
    }
    catch (e) {
        setError(e.message);
    }
    finally {
        setBusy(false);
    } }
    async function submitBooking(e) { e.preventDefault(); if (!selected)
        return; setBusy(true); setError(""); try {
        const data = Object.fromEntries(new FormData(e.currentTarget));
        if (!data.scheduled_time) throw new Error("Choose an available service slot.");
        const b = await api("bookings/", { ...data, service: selected.id });
        setSelected(null);
        await loadBookings();
        setNotice("Booking request saved: ON-" + String(b.id).padStart(5, "0") + ". Awaiting admin confirmation.");
    }
    catch (e) {
        setError(e.message);
    }
    finally {
        setBusy(false);
    } }
    async function payDemo(b) { if(!window.confirm("Record a demo payment of "+rupees(b.price)+"? No real money will be charged.")) return; setBusy(true); try {await api("bookings/"+b.id+"/pay-demo/",{}); await loadBookings(); setNotice("Demo payment recorded. Awaiting provider settlement.");} catch(e){setError(e.message);} finally{setBusy(false);} }
    async function reviewBooking(b) { const rating=window.prompt("Rate this service from 1 to 5"); if(rating===null)return; if(!/^[1-5]$/.test(rating)){setError("Enter a rating from 1 to 5.");return;} const comment=window.prompt("Optional feedback (up to 500 characters)"); if(comment===null)return; setBusy(true);try{await api("bookings/"+b.id+"/review/",{rating:Number(rating),comment});await loadBookings();}catch(e){setError(e.message);}finally{setBusy(false);} }
    const visible = services.filter(s => (!category || s.category.id === category) && [s.name, s.description, s.category.name].join(" ").toLowerCase().includes(search.toLowerCase()));
    return <><CustomerNavbar user={user} setPage={setPage} setError={setError} loadBookings={loadBookings} setAuth={setAuth} api={api} setUser={setUser} setBookings={setBookings} setSelected={setSelected} cartCount={cartIds.length} openCart={openCart} clearCart={clearCart} busy={busy} />
  <main>{notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}{error && !auth && !selected && <div className="error" role="alert">{error}</div>}
  {page === "home" ? (
      <BrowseServices search={search} setSearch={setSearch} category={category} setCategory={setCategory} categories={categories} visible={visible} loading={loading} rupees={rupees} choose={choose} addToCart={addToCart} cartIds={cartIds} />
  ) : page === "cart" ? (
      <CartPage items={cartItems} unavailable={cartIds.length - cartItems.length}
        loading={loading} user={user} rupees={rupees} busy={busy}
        remove={id => setCartIds(ids => ids.filter(item => item !== id))}
        clearUnavailable={() => setCartIds(ids => ids.filter(id => services.some(s => s.id === id)))}
        continueShopping={() => {setError(""); setPage("home");}}
        signIn={() => {setError(""); setAuth("login");}} submit={submitCart} />
  ) : loading ? (
      <section className="booking-page"><h1>My bookings</h1><p role="status">Restoring your session…</p></section>
  ) : !user ? (
      <section className="booking-page"><h1>My bookings</h1><p>Please sign in to view your bookings.</p><button className="primary" onClick={() => { setError(""); setAuth("login"); }}>Sign in</button></section>
  ) : bookingListState === "loading" ? (
      <section className="booking-page"><h1>My bookings</h1><p role="status">Loading your bookings…</p></section>
  ) : bookingListState === "error" ? (
      <section className="booking-page"><h1>My bookings</h1><p>Could not load your bookings.</p><button className="primary" onClick={loadBookings}>Retry</button></section>
  ) : (
      <MyBookings bookings={bookings} setPage={setPage} rupees={rupees} busy={busy} payDemo={payDemo} reviewBooking={reviewBooking} api={api} loadBookings={loadBookings} setError={setError} />
  )}
  </main><CustomerFooter  />
  {(auth || (selected && user)) && <div className="overlay"><div className="dialog" role="dialog" aria-modal="true" aria-label={auth ? "Account" : "Book service"}><button className="close" aria-label="Close dialog" onClick={() => { setAuth(null); setSelected(null); setError(""); }}>×</button>{auth ? <><div className="section-label">WELCOME TO ONTRACT</div><h2>{auth === "login" ? "Sign in" : "Create your account"}</h2><p className="muted">Book and manage home services.</p><form onSubmit={submitAuth}>{auth === "register" && <label>Full name<input name="name" required maxLength={150}/></label>}<label>Email<input name="email" type="email" required/></label><label>Password<input name="password" type="password" required minLength={auth === "register" ? 8 : 1}/></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy ? "Please wait…" : auth === "login" ? "Sign in" : "Create account"}</button></form><button className="text-button" onClick={() => { setAuth(auth === "login" ? "register" : "login"); setError(""); }}>{auth === "login" ? "New customer? Register" : "Already registered? Sign in"}</button></> : selected && user && <><div className="section-label">SCHEDULE YOUR SERVICE</div><h2>{selected.name}</h2><p className="muted">{rupees(selected.price)} · {selected.duration_minutes} min</p><form onSubmit={submitBooking}><ServiceSlotPicker key={selected.id} service={selected} value={singleSlot} onChange={setSingleSlot} busy={busy} dateName="scheduled_date" timeName="scheduled_time"/><label>Service address<textarea name="address" minLength={10} maxLength={300} required placeholder="House, street, city, PIN"/></label><label>Mobile number<input name="phone" type="tel" pattern="[0-9]{10}" title="10 digit mobile number" required/></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy ? "Saving…" : "Request booking · " + rupees(selected.price)}</button></form><small>Admin will assign a contractor. Payment is simulated after service completion; no real charges.</small></>}</div></div>}
  </>;
}
