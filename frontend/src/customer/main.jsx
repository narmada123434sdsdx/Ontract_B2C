import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/style.css";
import ContractorApp from "../contractor/ContractorApp.jsx";
import AdminApp from "../admin/AdminApp.jsx";
const rupees = (v) => "₹" + Number(v).toLocaleString("en-IN");
async function api(path, data) {
    const token = document.cookie.split("; ").find(c => c.startsWith("csrftoken="))?.split("=")[1] || "";
    const res = await fetch("/api/" + path, { credentials: "same-origin", ...(data !== undefined ? { method: "POST", headers: { "Content-Type": "application/json", "X-CSRFToken": decodeURIComponent(token) }, body: JSON.stringify(data) } : {}) });
    let json;
    try {
        json = await res.json();
    }
    catch {
        throw Error("Server unavailable. Check Django is running.");
    }
    if (!res.ok)
        throw Error(json.detail || Object.values(json).flat().join(" ") || "Request failed");
    return json;
}
const dateToday = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); };
function App() {
    const [user, setUser] = useState(null), [categories, setCategories] = useState([]), [services, setServices] = useState([]);
    const [category, setCategory] = useState(0), [search, setSearch] = useState(""), [page, setPage] = useState("home");
    const [selected, setSelected] = useState(null), [auth, setAuth] = useState(null), [bookings, setBookings] = useState([]);
    const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
    useEffect(() => { Promise.all([api("session/"), api("categories/"), api("services/")]).then(([a, b, c]) => { setUser(a.user); setCategories(b); setServices(c); }).catch(e => setError(e.message)).finally(() => setLoading(false)); }, []);
    async function loadBookings() { setError(""); try {
        setBookings(await api("bookings/"));
        setPage("bookings");
    }
    catch (e) {
        setError(e.message);
    } }
    function choose(s) { setSelected(s); setError(""); setNotice(""); if (!user)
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
    return <><header><a className="brand" href="#" onClick={() => setPage("home")}><span className="brand-icon">O</span><span>ontract<span className="brand-dot">.</span><small>HOME SERVICES</small></span></a><nav><button onClick={() => { setPage("home"); setError(""); }}>Explore services</button><button onClick={() => user ? loadBookings() : setAuth("login")}>My bookings</button></nav><div className="account">{user ? <><span>Hi, {user.name}</span><button className="outline" onClick={async () => { try {
        await api("logout/", {});
        setUser(null);
        setBookings([]);
        setSelected(null);
        setPage("home");
    }
    catch (e) {
        setError(e.message);
    } }}>Sign out</button></> : <button className="primary" onClick={() => { setError(""); setAuth("login"); }}>Sign in</button>}</div></header>
  <main>{notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}{error && !auth && !selected && <div className="error" role="alert">{error}</div>}
  {page === "home" ? <><section className="hero"><div className="hero-content"><div className="eyebrow">✦ &nbsp; THE SMARTER WAY TO CARE FOR YOUR HOME</div><h1>Home care,<br />made <em>simple.</em></h1><p>From little fixes to a fresh start, find the right home service and book in minutes.</p><div className="search"><span>⌕</span><input aria-label="Search services" placeholder="Try AC servicing or home cleaning" value={search} onChange={e => setSearch(e.target.value)}/><button className="primary" onClick={() => document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" })}>Find a service</button></div><div className="hero-tags"><span>✓ Easy booking</span><span>✓ Clear pricing</span><span>✓ At your doorstep</span></div></div><div className="hero-art" aria-hidden="true"><div className="sun"/><div className="house"><div className="roof"/><div className="window"/><div className="door"/><div className="plant">🌿</div></div><div className="float f1">🧹 <b>Fresh spaces</b></div><div className="float f2">🔧 <b>Expert fixes</b></div><div className="float f3">✓ <b>Book online</b></div></div></section>
  <section className="category-section"><div className="section-label">EXPLORE</div><h2>What can we help you with?</h2><div className="categories"><button className={category === 0 ? "active" : ""} onClick={() => setCategory(0)}><span>✦</span>All services</button>{categories.map(c => <button key={c.id} className={category === c.id ? "active" : ""} onClick={() => setCategory(c.id)}><span>{c.icon}</span>{c.name}</button>)}</div></section>
  <section id="catalog"><div className="section-head"><div><div className="section-label">BOOK YOUR NEXT SERVICE</div><h2>Popular home services</h2></div><span className="muted">{visible.length} services available</span></div>{loading ? <p>Loading services…</p> : !visible.length ? <p>No matching services. Try another search.</p> : <div className="cards">{visible.map(s => <article key={s.id} className="service"><div className={"art art-" + ((s.category.id - 1) % 6)}><span>{s.category.icon}</span><small>{s.category.name}</small></div><div className="service-body"><div className="meta">{s.duration_minutes} min · Doorstep service</div><h3>{s.name}</h3><p>{s.description}</p>{s.specifications&&<p><strong>Includes:</strong> {s.specifications}</p>}<div className="service-bottom"><div><small>Starting at</small><strong>{rupees(s.price)}</strong></div><button className="outline" onClick={() => choose(s)}>Book now ↗</button></div></div></article>)}</div>}</section></> : <section className="booking-page"><div className="section-label">YOUR ACCOUNT</div><h1>My bookings</h1><p className="muted">Track your service requests and schedules.</p>{!bookings.length ? <div className="empty">No bookings yet.<button className="primary" onClick={() => setPage("home")}>Explore services</button></div> : bookings.map(b => <article className="booking-row" key={b.id}><div><small>ON-{String(b.id).padStart(5, "0")}</small><h3>{b.service_name}</h3><p>{b.scheduled_date} · {b.scheduled_time.slice(0, 5)} · {b.address}</p></div><div><span className={"status " + b.status.toLowerCase()}>{b.status}</span><strong>{rupees(b.price)}</strong>{b.status === "SERVICE_COMPLETED" && <button className="primary" disabled={busy} onClick={()=>payDemo(b)}>Pay (demo)</button>}{b.status === "PAID" && <small>Demo paid · awaiting settlement</small>}{b.settlement_status === "DEMO_SETTLED" && (b.rating ? <small>Rating: {b.rating}/5</small> : <button className="outline" disabled={busy} onClick={()=>reviewBooking(b)}>Rate service</button>)}{b.status === "PENDING" && <button className="outline" onClick={async () => { try {
            await api("bookings/" + b.id + "/cancel/", {});
            await loadBookings();
        }
        catch (e) {
            setError(e.message);
        } }}>Cancel</button>}</div></article>)}</section>}
  </main><footer><span>ontract. · Home services</span><span>Local MVP • Demo catalog</span><a href="/admin/login" target="_blank" rel="noreferrer">Admin portal ↗</a><a href="/contractor/login">Contractor portal ↗</a></footer>
  {(auth || selected) && <div className="overlay"><div className="dialog" role="dialog" aria-modal="true" aria-label={auth ? "Account" : "Book service"}><button className="close" aria-label="Close dialog" onClick={() => { setAuth(null); setSelected(null); setError(""); }}>×</button>{auth ? <><div className="section-label">WELCOME TO ONTRACT</div><h2>{auth === "login" ? "Sign in" : "Create your account"}</h2><p className="muted">Book and manage home services.</p><form onSubmit={submitAuth}>{auth === "register" && <label>Full name<input name="name" required maxLength={150}/></label>}<label>Email<input name="email" type="email" required/></label><label>Password<input name="password" type="password" required minLength={auth === "register" ? 8 : 1}/></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy ? "Please wait…" : auth === "login" ? "Sign in" : "Create account"}</button></form><button className="text-button" onClick={() => { setAuth(auth === "login" ? "register" : "login"); setError(""); }}>{auth === "login" ? "New customer? Register" : "Already registered? Sign in"}</button></> : selected && <><div className="section-label">SCHEDULE YOUR SERVICE</div><h2>{selected.name}</h2><p className="muted">{rupees(selected.price)} · {selected.duration_minutes} min</p><form onSubmit={submitBooking}><label>Date<input type="date" name="scheduled_date" min={dateToday()} required/></label><label>Preferred time<select name="scheduled_time" required><option value="">Select a slot</option>{Array.from({ length: 10 }, (_, i) => i + 9).map(h => <option key={h} value={String(h).padStart(2, "0") + ":00"}>{h > 12 ? h - 12 : h}:00 {h >= 12 ? "PM" : "AM"}</option>)}</select></label><label>Service address<textarea name="address" minLength={10} maxLength={300} required placeholder="House, street, city, PIN"/></label><label>Mobile number<input name="phone" type="tel" pattern="[0-9]{10}" title="10 digit mobile number" required/></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy ? "Saving…" : "Request booking · " + rupees(selected.price)}</button></form><small>Admin will assign a contractor. Payment is simulated after service completion; no real charges.</small></>}</div></div>}
  </>;
}
createRoot(document.getElementById("root")).render(/^\/admin(?:\/|$)/.test(window.location.pathname) ? <AdminApp api={api}/> : /^\/contractor(?:\/|$)/.test(window.location.pathname) ? <ContractorApp api={api}/> : <App />);
