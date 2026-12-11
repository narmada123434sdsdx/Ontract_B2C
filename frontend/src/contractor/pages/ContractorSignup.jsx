import React from "react";

export default function ContractorSignup({categories, signup, error, busy, submitted}) {
    return <div className="ad-login"><div className="ad-login-card">
        <div className="ad-logo">ontract<span>.</span><small>CONTRACTOR PORTAL</small></div>
        {submitted ? <>
            <h1>Application submitted</h1>
            <p>Your application is awaiting admin review. You can sign in after it is approved.</p>
            <a href="/contractor/login">Return to contractor sign in</a>
        </> : <>
            <h1>Apply to become a contractor</h1>
            <p>An administrator must approve your application before you can access contractor jobs.</p>
            <form onSubmit={signup}>
                <label>Full name<input name="name" autoComplete="name" maxLength={150} required/></label>
                <label>Email<input type="email" name="email" autoComplete="email" maxLength={150} required/></label>
                <label>Phone<input type="tel" name="phone" inputMode="numeric" pattern="[0-9]{10}" title="Enter a 10-digit phone number" required/></label>
                <label>Service category<select name="category" required defaultValue="">
                    <option value="" disabled>Select a category</option>
                    {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select></label>
                <label>Password<input type="password" name="password" autoComplete="new-password" minLength={8} required/></label>
                {error&&<div className="ad-error" role="alert">{error}</div>}
                <button className="ad-primary" disabled={busy}>{busy?"Submitting…":"Submit application"}</button>
            </form>
            <a href="/contractor/login">Already have an account? Sign in</a>
        </>}
        <br/><a href="/">← Customer website</a>
    </div></div>;
}
