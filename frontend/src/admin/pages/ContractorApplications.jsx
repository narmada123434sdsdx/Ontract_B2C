import React, {useEffect, useState} from "react";
import api from "../adminApi";
import AdminPagination from "../components/AdminPagination";

export default function ContractorApplications({initialFilter="ALL"}) {
    const [applications, setApplications] = useState([]);
    const [loading, setLoading] = useState(true);
    const [reviewing, setReviewing] = useState(null);
    const [error, setError] = useState("");
    const [filter,setFilter]=useState(initialFilter), [search,setSearch]=useState(""), [page,setPage]=useState(1), [pageSize,setPageSize]=useState(10), [notice,setNotice]=useState("");

    async function loadApplications(silent = false) {
        setError("");
        if (!silent) setLoading(true);
        try {
            setApplications(await api("admin/contractor-applications/"));
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            if (!silent) setLoading(false);
        }
    }

    useEffect(() => {
        loadApplications();
        const handlePortalChange = () => { void loadApplications(true); };
        window.addEventListener("ontract:portal-data-changed", handlePortalChange);
        return () => window.removeEventListener("ontract:portal-data-changed", handlePortalChange);
    }, []);

    async function review(application, action) {
        const verb = action === "approve" ? "approve" : "deny";
        if (!window.confirm(`Are you sure you want to ${verb} this application?`)) return;
        setError("");
        setNotice("");
        setReviewing(application.id);
        try {
            const updated = await api(`admin/contractor-applications/${application.id}/review/`, {action});
            setApplications(rows => rows.map(row => row.id === updated.id ? updated : row));
            setNotice(action==="approve"?"Application approved. Contractor can now sign in.":"Application denied.");
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setReviewing(null);
        }
    }

    const visible=applications.filter(a=>(filter==="ALL"||a.status===filter)&&[a.name,a.email,a.phone,a.category_name].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
    const currentPage=Math.min(page,Math.max(1,Math.ceil(visible.length/pageSize)));
    const pageRows=visible.slice((currentPage-1)*pageSize,currentPage*pageSize);
    return <div className="ad-panel">
        <div className="ad-panel-title">
            <h2>Contractor applications</h2>
            <button onClick={loadApplications} disabled={loading}>Refresh</button>
        </div>
        <div className="ad-application-summary">{["ALL","PENDING","APPROVED","DENIED"].map(status=><button key={status} className={filter===status?"selected":""} onClick={()=>{setFilter(status);setPage(1)}}><span>{status==="ALL"?"All applications":status.charAt(0)+status.slice(1).toLowerCase()}</span><strong>{applications.filter(a=>status==="ALL"||a.status===status).length}</strong></button>)}</div>
        <div className="ad-toolbar"><div className="ad-search"><input aria-label="Search contractor applications" placeholder="Search name, email, phone or category…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/></div><span className="ad-result-count">{visible.length} records</span><select aria-label="Application status" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1)}}>{["ALL","PENDING","APPROVED","DENIED"].map(status=><option key={status} value={status}>{status==="ALL"?"All statuses":status}</option>)}</select></div>
        {error&&<div className="ad-error" role="alert">{error}</div>}
        {notice&&<div className="ad-success ad-feedback" role="status">{notice}</div>}
        <div className="ad-table-wrap">
            <table className="ad-table">
                <thead><tr>
                    <th>Applicant</th><th>Email</th><th>Phone</th><th>Category</th><th>Submitted</th><th>Status</th><th>Review</th>
                </tr></thead>
                <tbody>
                    {pageRows.map(application => <tr key={application.id}>
                        <td><b>{application.name}</b></td>
                        <td>{application.email}</td>
                        <td>{application.phone}</td>
                        <td>{application.category_name}</td>
                        <td>{new Date(application.created_at).toLocaleString()}</td>
                        <td><span className={"ad-status " + application.status.toLowerCase()}>{application.status}</span></td>
                        <td>{application.status === "PENDING" ? <div className="ad-review-actions">
                            <button disabled={reviewing !== null} onClick={() => review(application, "approve")}>Approve</button>
                            <button className="ad-deny" disabled={reviewing !== null} onClick={() => review(application, "deny")}>Deny</button>
                        </div> : "Reviewed"}</td>
                    </tr>)}
                </tbody>
            </table>
            {!visible.length&&<p className="ad-empty">{loading?"Loading applications…":"No matching contractor applications."}</p>}
        </div>
        {!loading&&<AdminPagination total={visible.length} page={currentPage} pageSize={pageSize} setPage={setPage} setPageSize={setPageSize}/>}
    </div>;
}
