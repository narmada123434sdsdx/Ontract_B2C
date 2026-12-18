import React, { useState } from "react";

export default function ContractorSignup({categories = [], signup, error, busy, submitted}) {
    const [selected, setSelected] = useState([]);
    function toggle(id, checked) {
        setSelected(prev => checked ? [...prev, id] : prev.filter(v => v !== id));
    }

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
                <fieldset style={{border:"1px solid #d9e4df",borderRadius:10,padding:12,margin:"12px 0",minWidth:0}}>
                    <legend style={{fontWeight:700}}>Service categories</legend>
                    <p style={{fontSize:13,margin:"0 0 10px"}}>Select all categories you are qualified to work in.</p>
                    {categories.map(category => (
                        <label key={category.id} style={{display:"flex",alignItems:"center",gap:10,padding:"7px 0",margin:0}}>
                            <input type="checkbox" name="category_ids" value={category.id}
                                checked={selected.includes(category.id)}
                                onChange={e => toggle(category.id, e.target.checked)}
                                style={{width:18,height:18,flexShrink:0,accentColor:"#006454",margin:0}}
                            />
                            <span>{category.name}</span>
                        </label>
                    ))}
                    {categories.length === 0 && <p>No service categories are available.</p>}
                    <small>{selected.length} selected (at least one required)</small>
                </fieldset>
                <label>Password<input type="password" name="password" autoComplete="new-password" minLength={8} required/></label>
                {error&&<div className="ad-error" role="alert">{error}</div>}
                <button className="ad-primary" disabled={busy || !selected.length}>{busy?"Submitting…":"Submit application"}</button>
            </form>
            <a href="/contractor/login">Already have an account? Sign in</a>
        </>}
        <br/><a href="/">← Customer website</a>
    </div></div>;
}
