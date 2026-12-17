import React from "react";
export default function AdminNavbar({user, signOut}) {
  const displayName = user.name || user.username || "Administrator";
  return <header className="ad-top">
    <div className="ad-top-brand"><b>Service operations</b><small>Ontract B2C / Administration</small></div>
    <div className="ad-account"><div className="ad-avatar" aria-hidden="true">{displayName.charAt(0).toUpperCase()}</div><div className="ad-user-details"><b>{displayName}</b><small>Administrator</small></div><button onClick={signOut}>Sign out</button></div>
  </header>;
}