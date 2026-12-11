import React, {useState} from "react";
import api from "../adminApi";

export default function AdminUsers() {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    async function createAdmin(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const {confirmPassword, ...data} = Object.fromEntries(new FormData(form));
        setError("");
        setMessage("");
        if (data.password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        setBusy(true);
        try {
            const admin = await api("admin/admins/", data);
            setMessage(`Administrator ${admin.username} created successfully.`);
            form.reset();
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setBusy(false);
        }
    }

    return <div className="ad-panel ad-admin-users">
        <div className="ad-panel-title">
            <div>
                <h2>Create an administrator</h2>
                <p>Only a signed-in administrator can create another administrator.</p>
            </div>
        </div>
        <form className="ad-admin-form" onSubmit={createAdmin}>
            <label>Full name<input name="name" autoComplete="name" maxLength={150} required/></label>
            <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required/></label>
            <label>Username<input name="username" autoComplete="username" maxLength={150} required/></label>
            <label>Password<input name="password" type="password" autoComplete="new-password" minLength={8} required/></label>
            <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required/></label>
            {error&&<div className="ad-error" role="alert">{error}</div>}
            {message&&<div className="ad-success" role="status">{message}</div>}
            <button className="ad-primary" disabled={busy}>{busy?"Creating…":"Create administrator"}</button>
        </form>
    </div>;
}
