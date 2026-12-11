import React from "react";
export default function CustomerNavbar({user, setPage, setError, loadBookings, setAuth, api, setUser, setBookings, setSelected}) { return (<header><a className="brand" href="#" onClick={() => setPage("home")}><span className="brand-icon">O</span><span>ontract<span className="brand-dot">.</span><small>HOME SERVICES</small></span></a><nav><button onClick={() => { setPage("home"); setError(""); }}>Explore services</button><button onClick={() => user ? loadBookings() : setAuth("login")}>My bookings</button></nav><div className="account">{user ? <><span>Hi, {user.name}</span><button className="outline" onClick={async () => { try {
        await api("logout/", {});
        setUser(null);
        setBookings([]);
        setSelected(null);
        setPage("home");
    }
    catch (e) {
        setError(e.message);
    } }}>Sign out</button></> : <button className="primary" onClick={() => { setError(""); setAuth("login"); }}>Sign in</button>}</div></header>); }
