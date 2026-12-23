import React from "react";
export default function ContractorSidebar({section, setSection, filter, setFilter, locked = false}) {
  return (
    <aside className="ad-sidebar">
      <div className="ad-logo">ontract<span>.</span><small>SERVICE PARTNER</small></div>
      <div className="ad-nav-label">MY WORKSPACE</div>
      {!locked && <button className={section === "JOBS" ? "active" : ""} onClick={() => setSection("JOBS")}>Jobs</button>}
      {!locked && <button className={section === "FINANCE" ? "active" : ""} onClick={() => setSection("FINANCE")}>Finance</button>}
      <button className={section === "PROFILE" ? "active" : ""} onClick={() => setSection("PROFILE")}>Profile &amp; bank details</button>
      {!locked && section === "JOBS" && <>
        <div className="ad-nav-label">JOB STATUS</div>
        {[["ALL","All jobs"],["ASSIGNED","New assignments"],["IN_PROGRESS","In progress"],["SERVICE_COMPLETED","Awaiting payment"],["PAID","Paid jobs"],["COMPLETED","Completed"],["CANCELLED","Cancelled"]].map(([key,label]) => <button key={key} className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}</button>)}
      </>}
    </aside>
  );
}
