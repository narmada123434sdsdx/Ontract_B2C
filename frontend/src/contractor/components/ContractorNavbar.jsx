import React from "react";
export default function ContractorNavbar({user, busy, logout}) { return (<div className="ad-top"><div><b>Contractor workspace</b><small>Manage assigned service requests</small></div><div className="ad-account"><span>{user.name}</span><button disabled={busy} onClick={logout}>Sign out</button></div></div>); }
