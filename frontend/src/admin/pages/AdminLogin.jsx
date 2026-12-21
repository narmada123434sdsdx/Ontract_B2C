import React from "react";
export default function AdminLogin({signIn, error, busy}) {
    return <div className="ad-login"><div className="ad-login-card">
        <div className="ad-logo">ontract<span>.</span><small>ADMINISTRATION</small></div>
        <h1>Welcome back</h1>
        <p>Sign in with your administrator account.</p>
        <form onSubmit={signIn}>
            <label>Username or email<input name="username" autoComplete="username" maxLength={254} required placeholder="Username or email"/></label>
            <label>Password<input type="password" name="password" autoComplete="current-password" required/></label>
            {error&&<div className="ad-error" role="alert">{error}</div>}
            <button className="ad-primary" disabled={busy}>{busy?"Please wait…":"Sign in to dashboard"}</button>
        </form>
        <p className="ad-login-note">Administrator accounts are created by a signed-in administrator.</p>
        <a href="/">← Customer website</a>
    </div></div>;
}
