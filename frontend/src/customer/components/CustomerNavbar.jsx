import React from "react";
export default function CustomerNavbar({user, setPage, setError, loadBookings, setAuth, api, setUser, setBookings, setSelected, cartCount = 0, openCart, clearCart, busy}) { return (<header><a className="brand" href="#" onClick={() => setPage("home")}><span className="brand-icon">O</span><span>ontract<span className="brand-dot">.</span><small>HOME SERVICES</small></span></a><nav><button onClick={() => { setPage("home"); setError(""); }}>Explore services</button><button onClick={() => user ? loadBookings() : setAuth("login")}>My bookings</button><button onClick={openCart}>Cart <span className="cart-count">{cartCount}</span></button></nav><div className="account">{user ? <><span>Hi, {user.name}</span><button className="outline" disabled={busy} onClick={async () => { try {
        await api("logout/", {});
        setUser(null);
        setBookings([]);
        setSelected(null);
        clearCart();
        setPage("home");
    }
    catch (e) {
        setError(e.message);
    } }}>Sign out</button></> : <button className="primary" onClick={() => { setError(""); setAuth("login"); }}>Sign in</button>}</div></header>); }
