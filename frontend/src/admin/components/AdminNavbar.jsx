import React from "react";
export default function AdminNavbar({user, signOut}) { return (<div className="ad-top"><div><b>Ontract B2C</b><small>Service operations</small></div><div className="ad-account"><span>{user.name} · Admin</span><button onClick={signOut}>Sign out</button></div></div>); }
