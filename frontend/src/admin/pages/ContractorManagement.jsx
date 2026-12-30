import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../adminApi";
import AdminPagination from "../components/AdminPagination";
import AdminIcon from "../components/AdminIcon";
import "../styles/contractor-management.css";

const endpoint = "admin/contractor-management/";
const applicationsEndpoint = "admin/contractor-applications/";
const initialSearch = {name:"",email:"",phone:""};
const statusLabels = {ALL:"All statuses",ACTIVE:"Active",INACTIVE:"Inactive",PENDING:"Pending",DENIED:"Rejected"};
const normalized = value => String(value ?? "").trim().toLowerCase();

function directoryRows(contractors, applications) {
    // Approved applications already have a contractor profile. Display the
    // profile rather than repeating that application as another person.
    const applicants = applications
        .filter(a=>a.status==="PENDING" || a.status==="DENIED")
        .map(a=>({...a,kind:"application",directoryStatus:a.status,reference:"Application #"+a.id,key:"application:"+a.id}));
    const approved = contractors.map(c=>({...c,kind:"contractor",directoryStatus:c.active?"ACTIVE":"INACTIVE",key:"contractor:"+c.id}));
    return [...applicants.filter(a=>a.directoryStatus==="PENDING"),...approved,...applicants.filter(a=>a.directoryStatus==="DENIED")];
}

function matchesDirectory(row, search, status, category) {
    const match = (value, query) => normalized(value).includes(normalized(query));
    const ids = row.category_ids || row.categories?.map(c=>c.id) || [row.category_id];
    return match([row.name,row.reference].join(" "),search.name)
        && match(row.email,search.email)
        && match(row.phone,search.phone)
        && (status==="ALL" || row.directoryStatus===status)
        && (category==="ALL" || ids.map(Number).includes(Number(category)));
}
const money = value => Number(value || 0).toLocaleString("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: 2,
});
const message = (e) => e?.status
    ? e.message + " (HTTP " + e.status + ")"
    : e?.message || "Request failed.";
const initialForm = () => ({name: "", email: "", phone: "", password: "", category_ids: []});

function DirectoryStatus({status}) {
    return <span className={"cm-account-status cm-"+status.toLowerCase()}>
        <span className="cm-status-dot" aria-hidden="true"/>
        {statusLabels[status] || status}
    </span>;
}

function AccountStatus({active}) {
    return <DirectoryStatus status={active?"ACTIVE":"INACTIVE"}/>;
}

function ContractorIdentity({row}) {
    const initials = (row.name || "").trim().split(/\s+/).slice(0,2)
        .map(part => part[0]?.toUpperCase()).join("") || "C";
    return <div className="cm-identity">
        <span className="cm-avatar" aria-hidden="true">{initials}</span>
        <div className="cm-identity-text">
            <strong>{row.name}</strong>
            <small>{row.reference}</small>
        </div>
    </div>;
}

function Categories({row}) {
    const names = row.categories?.length ? row.categories.map(c => c.name) :
        (row.category_name ? row.category_name.split(",").map(s => s.trim()) : []);
    return <div className="cm-category-list">
        {names.map(name => <span className="cm-chip" key={name}>{name}</span>)}
        {!names.length && <span className="cm-muted">None</span>}
    </div>;
}

function Profile({detail}) {
    return <>
        <div className="cm-info-grid">
            <div className="cm-info"><small>Full name</small><strong>{detail.name}</strong></div>
            <div className="cm-info"><small>Email</small><strong>{detail.email}</strong></div>
            <div className="cm-info"><small>Phone</small><strong>{detail.phone}</strong></div>
            <div className="cm-info"><small>Assigned bookings retained</small><strong>{detail.jobs_count}</strong></div>
            <div className="cm-info"><small>Service completed</small><strong>{detail.completed_count}</strong></div>
            <div className="cm-info"><small>Open jobs</small><strong>{detail.open_count}</strong></div>
        </div>
        <h3 className="cm-section-title">Approved categories</h3>
        <Categories row={detail}/>
        <h3 className="cm-section-title">Settlements</h3>
        <div className="cm-settlement-grid">
            <div className="cm-info">
                <small>Recorded settlements by mode</small>
                {detail.settlements.length ? detail.settlements.map(s=>(
                    <p key={s.mode}><strong>{s.mode}: {money(s.amount)}</strong> <span className="cm-muted">({s.count})</span></p>
                )) : <span>None recorded</span>}
            </div>
            <div className="cm-info">
                <small>Paid bookings awaiting settlement</small>
                {detail.awaiting.length ? detail.awaiting.map(s=>(
                    <p key={s.mode}><strong>{s.mode}: {money(s.amount)}</strong> <span className="cm-muted">({s.count})</span></p>
                )) : <span>None</span>}
            </div>
        </div>
        <p className="cm-muted">Test and demo amounts are records only, not real bank transfers.</p>
        <h3 className="cm-section-title">Booking history</h3>
        <div className="cm-table-wrap">
            <table className="ad-table cm-detail-table">
                <thead><tr><th>Booking / service</th><th>Schedule</th><th>Status</th><th>Amount</th><th>Settlement</th></tr></thead>
                <tbody>
                    {detail.bookings.map(b=>(
                        <tr key={b.id}>
                            <td><strong>{b.booking_reference}</strong><small>{b.order_reference}</small><small>{b.service_name}</small></td>
                            <td>{b.scheduled_date}<small>{b.scheduled_time} · {b.duration_minutes} min</small></td>
                            <td><span className={"ad-status "+b.status.toLowerCase()}>{b.status.replaceAll("_"," ")}</span></td>
                            <td>{money(b.price)}<small>{b.payment_mode || "Unpaid"}</small></td>
                            <td>{b.settled_amount == null ? "Not recorded" : money(b.settled_amount)}
                                {b.settlement_mode && <small>{b.settlement_mode}</small>}</td>
                        </tr>
                    ))}
                    {!detail.bookings.length && <tr><td colSpan={5} className="cm-empty">No bookings found.</td></tr>}
                </tbody>
            </table>
        </div>
        {detail.jobs_count > detail.history_limit && <p className="cm-muted">Showing the latest {detail.history_limit} retained bookings. See Bookings for older records.</p>}
    </>;
}

export default function ContractorManagement() {
    const [rows,setRows] = useState([]);
    const [applications,setApplications] = useState([]);
    const [payoutReviews,setPayoutReviews] = useState([]);
    const [fresh,setFresh] = useState(false);
    const [categories,setCategories] = useState([]);
    const [search,setSearch] = useState(initialSearch);
    const [status,setStatus] = useState("ALL");
    const [category,setCategory] = useState("ALL");
    const [page,setPage] = useState(1);
    const [pageSize,setPageSize] = useState(10);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [success,setSuccess] = useState("");
    const [modal,setModal] = useState(null);
    const [form,setForm] = useState(initialForm);
    const [detail,setDetail] = useState(null);
    const [modalError,setModalError] = useState("");
    const [detailLoading,setDetailLoading] = useState(false);
    const detailVersion = useRef(0);
    const requestVersion = useRef(0);

    async function load(silent = false) {
        const version = ++requestVersion.current;
        if (!silent) {
            setLoading(true);
            setFresh(false);
        }
        setError("");
        try {
            const [result,cats,applicants,reviews] = await Promise.all([
                api(endpoint), api("admin/categories/"), api(applicationsEndpoint), api("admin/route-onboarding/")
            ]);
            if (!Array.isArray(result.contractors) || !Array.isArray(cats) || !Array.isArray(applicants)) {
                throw new Error("Unexpected contractor directory response.");
            }
            if (version !== requestVersion.current) return;
            setRows(result.contractors);
            setApplications(applicants);
            setPayoutReviews(reviews);
            setCategories(cats);
            setFresh(true);
        } catch(e) {
            if (version === requestVersion.current) setError(message(e));
        } finally {
            if (version === requestVersion.current) setLoading(false);
        }
    }

    useEffect(()=>{
        load();
        const handlePortalChange = () => { void load(true); };
        window.addEventListener("ontract:portal-data-changed", handlePortalChange);
        return ()=>{
            window.removeEventListener("ontract:portal-data-changed", handlePortalChange);
            requestVersion.current++;
            detailVersion.current++;
        };
    },[]);

    function filterStatus(value) {setStatus(value);setPage(1);}

    async function reviewSetup(contractorId, action) {
        const label = action.endsWith("profile") ? "profile changes" : "bank payout setup";
        if (!window.confirm((action.startsWith("approve")?"Approve ":"Reject ")+label+"?")) return;
        setBusy(true);setError("");setSuccess("");
        try {
            await api(`admin/route-onboarding/${contractorId}/review/`, {action});
            setSuccess(action.startsWith("approve") ? "Approval saved." : "Review rejection saved.");
            await load();
        } catch(e) {setError(message(e));}
        finally {setBusy(false);}
    }
    function changeSearch(field,value) {
        setSearch(prev=>({...prev,[field]:value}));
        setPage(1);
    }
    function clearFilters() {
        setSearch(initialSearch);setStatus("ALL");setCategory("ALL");setPage(1);
    }
    const directory = useMemo(()=>directoryRows(rows,applications),[rows,applications]);
    const counts = useMemo(()=>({
        ALL:directory.length,
        ACTIVE:directory.filter(r=>r.directoryStatus==="ACTIVE").length,
        INACTIVE:directory.filter(r=>r.directoryStatus==="INACTIVE").length,
        PENDING:directory.filter(r=>r.directoryStatus==="PENDING").length,
        DENIED:directory.filter(r=>r.directoryStatus==="DENIED").length
    }),[directory]);
    const visible = useMemo(()=>directory.filter(row=>matchesDirectory(row,search,status,category)),
        [directory,search,status,category]);
    const actionsDisabled = loading || busy || !fresh;
    const hasFilters = status!=="ALL" || category!=="ALL" || Object.values(search).some(Boolean);
    const currentPage = Math.min(page, Math.max(1,Math.ceil(visible.length/pageSize)));
    const pageRows = visible.slice((currentPage-1)*pageSize,currentPage*pageSize);

    function closeModal() {
        if (busy) return;
        detailVersion.current++;
        setModal(null);
        setModalError("");
        setDetail(null);
        setDetailLoading(false);
        setForm(initialForm());
    }

    function openForm(row) {
        if (actionsDisabled || (row && row.kind!=="contractor")) return;
        detailVersion.current++;
        setDetailLoading(false);
        setModalError("");
        setForm(row ? {
            name: row.name, email: row.email, phone: row.phone, password:"",
            category_ids: (row.category_ids || [row.category_id]).map(Number),
        } : initialForm());
        setModal({type:row?"edit":"add",row});
    }

    async function openProfile(row) {
        if (row.kind==="application") {
            setModalError("");
            setModal({type:"application",row});
            return;
        }
        const version = ++detailVersion.current;
        setModal({type:"view",row});
        setModalError("");
        setDetail(null);
        setDetailLoading(true);
        try {
            const data = await api(endpoint+row.id+"/");
            if (version === detailVersion.current) setDetail(data);
        } catch(e) {
            if (version === detailVersion.current) setModalError(message(e));
        } finally {
            if (version === detailVersion.current) setDetailLoading(false);
        }
    }

    function toggleCategory(id,checked) {
        setForm(prev=>({...prev,category_ids:checked?[...prev.category_ids,id]:prev.category_ids.filter(v=>v!==id)}));
    }

    async function save(e) {
        e.preventDefault();
        if (actionsDisabled || !form.category_ids.length) return;
        const creating = modal.type === "add";
        if (creating && !window.confirm("Create and approve this contractor account?")) return;
        setBusy(true);
        setModalError("");
        setSuccess("");
        try {
            const payload = {
                name:form.name.trim(), phone:form.phone.trim(), category_ids:form.category_ids,
            };
            if (creating) {
                payload.email=form.email.trim();
                payload.password=form.password;
            }
            await api(creating ? endpoint : endpoint+modal.row.id+"/",payload);
            setModal(null);
            setForm(initialForm());
            setSuccess(creating?"Contractor account created and approved.":"Contractor details updated.");
            await load();
        } catch(e) {
            setModalError(message(e));
        } finally {
            setBusy(false);
        }
    }

    async function toggleStatus(row) {
        if (actionsDisabled || row.kind!=="contractor") return;
        const active=!row.active;
        if (!window.confirm((active?"Activate ":"Deactivate ")+row.name+"? Existing records will be preserved.")) return;
        setBusy(true);
        setError("");
        setSuccess("");
        try {
            await api(endpoint+row.id+"/status/",{active});
            setSuccess(active?"Contractor activated.":"Contractor deactivated.");
            await load();
        } catch(e) {
            setError(message(e));
        } finally {
            setBusy(false);
        }
    }

    async function reviewApplication(row,action) {
        if (actionsDisabled || row.kind!=="application" || row.directoryStatus!=="PENDING") return;
        const approve = action==="approve";
        if (!window.confirm((approve?"Approve ":"Reject ")+row.name+"'s application?")) return;
        setBusy(true);
        setError("");
        setSuccess("");
        try {
            await api(applicationsEndpoint+row.id+"/review/",{action});
            setModal(null);
            setSuccess(approve?"Application approved. Contractor can now sign in.":"Application rejected.");
            await load();
        } catch(e) {
            if (modal) setModalError(message(e));
            else setError(message(e));
        } finally {
            setBusy(false);
        }
    }

    function openServices(row) {
        setModalError("");
        setModal({type:"services",row});
    }

    return <section className="cm-page cm-individual">
        <header className="ad-heading cm-heading">
            <div>
                <h1>Contractor Management</h1>
                <p>Review applications and manage contractor accounts in one place.</p>
            </div>
            <div className="cm-heading-actions">
                <button type="button" className="ad-primary" disabled={actionsDisabled} onClick={()=>openForm(null)}>
                    <span className="cm-plus" aria-hidden="true">+</span> Add contractor
                </button>
            </div>
        </header>
        {error&&<div className="ad-error cm-alert" role="alert">{error}</div>}
        {success&&<div className="ad-success cm-alert" role="status">{success}</div>}
        <section className="ad-panel cm-approval-queue">
            <div className="cm-approval-head"><div><h2>Profile &amp; payout approvals</h2><p>Profile edits pause work actions until reviewed. Bank setup approval controls payouts only.</p></div><span>{payoutReviews.filter(row=>row.profile_status==="PENDING" || (row.has_linked_account && !row.admin_approved)).length} awaiting review</span></div>
            {payoutReviews.some(row=>row.mock_mode) && <div className="ad-notice"><b>Mock, no real money</b><p>Approvals and payouts in this development environment are simulated. No bank transfer is made.</p></div>}
            {payoutReviews.filter(row=>row.profile_status==="PENDING" || (row.has_linked_account && !row.admin_approved)).map(row=>(
                <article className="cm-approval-row" key={row.contractor_id}>
                    <div><strong>{row.name}</strong><small>{row.email} · {row.phone}</small></div>
                    {row.profile_status==="PENDING" ? <div><b>Profile update</b><small>Proposed: {row.pending_name} · {row.pending_phone}</small><div className="cm-approval-actions"><button className="cm-approve" disabled={busy} onClick={()=>reviewSetup(row.contractor_id,"approve_profile")}>Approve profile</button><button className="cm-reject" disabled={busy} onClick={()=>reviewSetup(row.contractor_id,"reject_profile")}>Reject</button></div></div> : <div><b>Profile approved</b></div>}
                    {row.has_linked_account ? <div><b>{row.mock_mode ? "Mock account" : "Bank"} •••• {row.bank_last4 || "—"}</b><small>{row.bank_ifsc} · {row.mock_mode ? "Mock linked account" : `Razorpay ${row.route_status.replaceAll("_"," ")}`}</small>{row.admin_approved ? <small className="cm-muted">Payout setup approved</small> : <div className="cm-approval-actions"><button className="cm-approve" disabled={busy} onClick={()=>reviewSetup(row.contractor_id,"approve")}>Approve payout setup</button><button className="cm-reject" disabled={busy} onClick={()=>reviewSetup(row.contractor_id,"reject")}>Reject</button></div>}</div> : <div><b>Bank setup not submitted</b><small>Contractor can keep working. Payouts are unavailable until setup is approved.</small></div>}
                </article>
            ))}
            {!payoutReviews.some(row=>row.profile_status==="PENDING" || (row.has_linked_account && !row.admin_approved)) && <p className="cm-muted cm-approval-empty">No profile or payout setup approvals are waiting.</p>}
        </section>
        <div className="ad-panel cm-directory">
            <div className="cm-directory-heading">
                <h2>Individual management</h2>
                <div className="cm-counts" aria-label="Directory status filters">
                    {[
                        ["ALL","Total users"],["PENDING","Pending"],["ACTIVE","Active"],["INACTIVE","Inactive"],["DENIED","Rejected"]
                    ].map(([key,label])=><button type="button" key={key}
                        className={"cm-count cm-count-"+key.toLowerCase()+(status===key?" cm-selected":"")}
                        aria-pressed={status===key} onClick={()=>filterStatus(key)}>
                        <span>{label}</span><strong>{loading||!fresh?"—":counts[key]}</strong>
                    </button>)}
                </div>
            </div>
            <div className="cm-directory-toolbar">
                <span className="cm-record-count" aria-live="polite">{loading?"Loading…":fresh?visible.length+" records":"Data not refreshed"}</span>
                {hasFilters&&<button type="button" onClick={clearFilters}>Clear filters</button>}
                <button className="cm-refresh" disabled={loading||busy} onClick={load} type="button">
                    <AdminIcon name="refresh" size={15}/> Refresh
                </button>
            </div>
            <div className="ad-table-wrap cm-directory-scroll">
                <table className="ad-table cm-list-table cm-individual-table">
                    <colgroup>
                        <col className="cm-col-fullname"/><col className="cm-col-email"/>
                        <col className="cm-col-phone"/><col className="cm-col-services"/>
                        <col className="cm-col-status"/><col className="cm-col-management-actions"/>
                        <col className="cm-col-profile"/>
                    </colgroup>
                    <thead>
                        <tr>
                            <th scope="col">Full name</th><th scope="col">Email</th><th scope="col">Phone</th>
                            <th scope="col">Services</th><th scope="col">Status</th><th scope="col">Actions</th><th scope="col">Profile</th>
                        </tr>
                        <tr className="cm-column-filters">
                            <td><input aria-label="Search name" placeholder="Search name…" value={search.name} onChange={e=>changeSearch("name",e.target.value)}/></td>
                            <td><input aria-label="Search email" placeholder="Search email…" value={search.email} onChange={e=>changeSearch("email",e.target.value)}/></td>
                            <td><input aria-label="Search phone" placeholder="Search phone…" value={search.phone} onChange={e=>changeSearch("phone",e.target.value)}/></td>
                            <td><select aria-label="Filter services" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}>
                                <option value="ALL">All services</option>
                                {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                            </select></td>
                            <td><select aria-label="Filter status" value={status} onChange={e=>filterStatus(e.target.value)}>
                                {Object.entries(statusLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                            </select></td>
                            <td/><td/>
                        </tr>
                    </thead>
                    <tbody>
                        {!loading&&pageRows.map(row=>(
                            <tr key={row.key}>
                                <td><ContractorIdentity row={row}/></td>
                                <td className="cm-contact"><span className="cm-email">{row.email||"—"}</span></td>
                                <td className="cm-phone">{row.phone||"—"}</td>
                                <td><button className="cm-services-link" type="button" disabled={!fresh} onClick={()=>openServices(row)}>View</button></td>
                                <td><DirectoryStatus status={row.directoryStatus}/></td>
                                <td>
                                    <div className="cm-row-actions">
                                        {row.directoryStatus==="PENDING"?<>
                                            <button className="cm-approve" disabled={actionsDisabled} type="button" onClick={()=>reviewApplication(row,"approve")}>Approve</button>
                                            <button className="cm-reject" disabled={actionsDisabled} type="button" onClick={()=>reviewApplication(row,"deny")}>Reject</button>
                                        </>:row.directoryStatus==="DENIED"?
                                            <span className="cm-muted">Reviewed</span>:
                                            <>
                                                <button className="cm-edit-action" disabled={actionsDisabled} type="button" onClick={()=>openForm(row)}>Edit</button>
                                                <button className={"cm-status-action "+(row.active?"cm-deactivate":"cm-activate")} disabled={actionsDisabled} type="button" onClick={()=>toggleStatus(row)}>{row.active?"Deactivate":"Activate"}</button>
                                            </>
                                        }
                                    </div>
                                </td>
                                <td><button className="cm-profile-link" disabled={busy||!fresh} type="button" onClick={()=>openProfile(row)}>Profile</button></td>
                            </tr>
                        ))}
                        {loading&&<tr><td colSpan={7} className="cm-empty">Loading contractors…</td></tr>}
                        {!loading&&!pageRows.length&&<tr><td colSpan={7} className="cm-empty">{error?"Unable to load contractors.":"No matching records."}</td></tr>}
                    </tbody>
                </table>
            </div>
            {!loading&&<AdminPagination total={visible.length} page={currentPage} pageSize={pageSize} setPage={setPage} setPageSize={setPageSize}/>}
        </div>

        {modal&&<div className="ad-overlay">
            <div role="dialog" aria-modal="true" aria-label={modal.type==="view"?"Contractor profile":modal.type==="services"?"Service categories":modal.type==="application"?"Application profile":"Contractor details"}
                className={"ad-edit cm-modal "+(modal.type==="view"?"cm-profile":"")}>
                <div className="cm-modal-head">
                    <div>
                        <h2>{modal.type==="view"?"Contractor profile":modal.type==="services"?"Service categories":modal.type==="application"?"Application profile":modal.type==="add"?"Add contractor":"Edit contractor"}</h2>
                        {modal.row&&<small>{modal.row.reference} · {modal.row.name}</small>}
                    </div>
                    <button type="button" aria-label="Close dialog" disabled={busy} onClick={closeModal}>×</button>
                </div>
                {modalError&&<p className="ad-error" role="alert">{modalError}</p>}
                {modal.type==="services" ? (
                    <>
                        <h3 className="cm-section-title">{modal.row.kind==="application"?"Requested categories":"Approved categories"}</h3>
                        <Categories row={modal.row}/>
                        <div className="ad-edit-actions" style={{marginTop:20}}>
                            <button type="button" onClick={closeModal}>Close</button>
                            {modal.row.kind==="contractor"&&<button type="button" className="ad-primary" disabled={actionsDisabled} onClick={()=>openForm(modal.row)}>Edit services</button>}
                        </div>
                    </>
                ) : modal.type==="application" ? (
                    <>
                        <div style={{marginTop:12}}><DirectoryStatus status={modal.row.directoryStatus}/></div>
                        <div className="cm-info-grid cm-applicant-info">
                            <div className="cm-info"><small>Full name</small><strong>{modal.row.name||"—"}</strong></div>
                            <div className="cm-info"><small>Email</small><strong>{modal.row.email||"—"}</strong></div>
                            <div className="cm-info"><small>Phone</small><strong>{modal.row.phone||"—"}</strong></div>
                            <div className="cm-info"><small>Submitted</small><strong>{modal.row.created_at?new Date(modal.row.created_at).toLocaleDateString("en-IN"):"—"}</strong></div>
                        </div>
                        <h3 className="cm-section-title">Requested categories</h3>
                        <Categories row={modal.row}/>
                        <div className="ad-edit-actions" style={{marginTop:20}}>
                            <button type="button" disabled={busy} onClick={closeModal}>Close</button>
                            {modal.row.directoryStatus==="PENDING"&&<button type="button" className="ad-primary" disabled={actionsDisabled} onClick={()=>reviewApplication(modal.row,"approve")}>Approve application</button>}
                        </div>
                    </>
                ) : modal.type==="view" ? (
                    <>
                        {detailLoading&&<p>Loading profile…</p>}
                        {detail&&<><div style={{marginTop:12}}><AccountStatus active={detail.active}/></div><Profile detail={detail}/></>}
                        <div className="ad-edit-actions" style={{marginTop:18}}>
                            <button type="button" onClick={closeModal}>Close</button>
                            <button type="button" className="ad-primary" disabled={actionsDisabled} onClick={()=>openForm(modal.row)}>Edit details</button>
                        </div>
                    </>
                ) : (
                    <form onSubmit={save}>
                        <div className="cm-form-fields">
                            <label>Full name<input required maxLength={150} value={form.name} disabled={busy}
                                onChange={e=>setForm({...form,name:e.target.value})}/></label>
                            <label>Phone<input required type="tel" pattern="[0-9]{10}" value={form.phone} disabled={busy}
                                onChange={e=>setForm({...form,phone:e.target.value})}/></label>
                        </div>
                        <label>Login email<input required type="email" autoComplete="off" maxLength={150}
                            value={form.email} disabled={busy||modal.type==="edit"}
                            onChange={e=>setForm({...form,email:e.target.value})}/></label>
                        {modal.type==="edit"&&<small className="cm-muted">Login email remains unchanged to protect the existing account.</small>}
                        {modal.type==="add"&&<label>Initial password<input required type="password" minLength={8} autoComplete="new-password"
                            value={form.password} disabled={busy}
                            onChange={e=>setForm({...form,password:e.target.value})}/></label>}
                        <fieldset className="cm-fieldset" disabled={busy}>
                            <legend>Approved service categories</legend>
                            <div className="cm-checks">
                                {categories.map(c=>{
                                    const id=Number(c.id);
                                    return <label key={id}><input type="checkbox" checked={form.category_ids.includes(id)}
                                        onChange={e=>toggleCategory(id,e.target.checked)}/>{c.name}</label>;
                                })}
                            </div>
                            <small className="cm-muted">{form.category_ids.length} selected · At least one required</small>
                        </fieldset>
                        <p className="cm-muted">{modal.type==="add"
                            ?"Creating this account approves the selected categories immediately."
                            :"Existing assignments, payments and application history remain unchanged."}</p>
                        <div className="ad-edit-actions">
                            <button type="button" disabled={busy} onClick={closeModal}>Cancel</button>
                            <button type="submit" className="ad-primary" disabled={actionsDisabled||!form.category_ids.length}>
                                {busy?"Saving…":modal.type==="add"?"Create & approve":"Save changes"}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>}
    </section>;
}
