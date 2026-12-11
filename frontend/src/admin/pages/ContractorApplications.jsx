import React, {useEffect, useState} from "react";
import api from "../adminApi";

export default function ContractorApplications() {
    const [applications, setApplications] = useState([]);
    const [loading, setLoading] = useState(true);
    const [reviewing, setReviewing] = useState(null);
    const [error, setError] = useState("");

    async function loadApplications() {
        setError("");
        setLoading(true);
        try {
            setApplications(await api("admin/contractor-applications/"));
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { loadApplications(); }, []);

    async function review(application, action) {
        const verb = action === "approve" ? "approve" : "deny";
        if (!window.confirm(`Are you sure you want to ${verb} this application?`)) return;
        setError("");
        setReviewing(application.id);
        try {
            const updated = await api(`admin/contractor-applications/${application.id}/review/`, {action});
            setApplications(rows => rows.map(row => row.id === updated.id ? updated : row));
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setReviewing(null);
        }
    }

    return <div className="ad-panel">
        <div className="ad-panel-title">
            <h2>Contractor applications</h2>
            <button onClick={loadApplications} disabled={loading}>Refresh</button>
        </div>
        {error&&<div className="ad-error" role="alert">{error}</div>}
        <div className="ad-table-wrap">
            <table className="ad-table">
                <thead><tr>
                    <th>Applicant</th><th>Email</th><th>Phone</th><th>Category</th><th>Submitted</th><th>Status</th><th>Review</th>
                </tr></thead>
                <tbody>
                    {applications.map(application => <tr key={application.id}>
                        <td><b>{application.name}</b></td>
                        <td>{application.email}</td>
                        <td>{application.phone}</td>
                        <td>{application.category_name}</td>
                        <td>{new Date(application.created_at).toLocaleString()}</td>
                        <td><span className={"ad-status " + application.status.toLowerCase()}>{application.status}</span></td>
                        <td>{application.status === "PENDING" ? <div className="ad-review-actions">
                            <button disabled={reviewing === application.id} onClick={() => review(application, "approve")}>Approve</button>
                            <button className="ad-deny" disabled={reviewing === application.id} onClick={() => review(application, "deny")}>Deny</button>
                        </div> : "Reviewed"}</td>
                    </tr>)}
                </tbody>
            </table>
            {!applications.length&&<p className="ad-empty">{loading?"Loading applications…":"No contractor applications yet."}</p>}
        </div>
    </div>;
}
