import React from "react";
import AdminIcon from "./AdminIcon";

const stages = [
  ["Pending","pending","PENDING","#D69B42"],
  ["Confirmed","confirmed","CONFIRMED","#6C8DBE"],
  ["Assigned","assigned","ASSIGNED","#8D82C9"],
  ["In progress","in_progress","IN_PROGRESS","#3D9F9A"],
  ["Awaiting payment","awaiting_payment","SERVICE_COMPLETED","#D6AE55"],
  ["Awaiting settlement","awaiting_settlement","PAID","#6389AE"],
  ["Completed","completed","COMPLETED","#369579"],
  ["Cancelled","cancelled","CANCELLED","#D58181"],
];
export default function AdminDashboard({stats, queueCount, user, route, money, busy, loading, refresh}) {
  const count = key => stats[key] ?? "—";
  const amount = key => stats[key] == null ? "—" : money(stats[key]);
  const total = Number(stats.bookings || 0);
  const metrics = [
    ["Total bookings","bookings","booking","Bookings","Manage service requests"],
    ["Customers","customers","users","Customers","Registered accounts"],
    ["Approved contractors","contractors","contractor","Contractors","Service partners"],
    ["Active services","services","services","Services","Published catalog"],
  ];
  return <>
    <section className="ad-welcome">
      <div><span className="ad-eyebrow">OPERATIONS SNAPSHOT</span><h2>Welcome back, {user.name?.split(" ")[0] || "Admin"}.</h2><p>Manage your marketplace from one workspace.</p></div>
      <div className="ad-welcome-actions"><span>{new Intl.DateTimeFormat("en-IN",{dateStyle:"long"}).format(new Date())}</span><button onClick={refresh} disabled={busy||loading}><AdminIcon name="refresh" size={17}/> {loading?"Refreshing…":"Refresh data"}</button></div>
    </section>
    <div className="ad-metrics ad-primary-metrics">
      {metrics.map(([label,key,icon,target,hint]) => <button className="ad-metric" key={key} disabled={busy} onClick={()=>route(target)}>
        <div className="ad-metric-top"><span className="ad-metric-icon"><AdminIcon name={icon}/></span><AdminIcon name="arrow" size={16}/></div>
        <small>{label}</small><strong>{count(key)}</strong><span className="ad-metric-hint">{hint}</span>
      </button>)}
    </div>
    <div className="ad-dashboard-grid">
      <section className="ad-panel ad-workflow">
        <div className="ad-panel-title"><div><h2>Booking lifecycle</h2><p>Track each stage of service delivery</p></div><span className="ad-count-pill">{count("bookings")} total</span></div>
        <div className="ad-stage-list">
          {stages.map(([label,key,status,color])=><button className="ad-stage" key={key} onClick={()=>route("Bookings",status)} disabled={busy}>
            <span className="ad-stage-label"><i style={{background:color}}/>{label}</span>
            <span className="ad-stage-track"><i style={{width:total?Math.min(100,Number(stats[key]||0)/total*100)+"%":"0%",background:color}}/></span>
            <strong>{count(key)}</strong>
          </button>)}
        </div>
      </section>
      <div className="ad-insights">
        <section className="ad-panel ad-attention">
          <div className="ad-panel-title"><div><h2>Needs attention</h2><p>Work waiting for an administrator</p></div><span className="ad-attention-icon"><AdminIcon name="clock"/></span></div>
          {[
            ["Confirm booking requests",count("pending"),"Bookings","PENDING"],
            ["Assign contractors",count("confirmed"),"Bookings","CONFIRMED"],
            ["Review contractor applications",count("pending_applications"),"Applications","PENDING"],
            ["Ready for demo settlement",queueCount("READY_TO_SETTLE"),"Bookings","READY_TO_SETTLE"],
          ].map(([label,value,target,status])=><button className="ad-attention-row" key={status+target} onClick={()=>route(target,status)} disabled={busy||loading}><span>{label}</span><strong>{value}</strong><AdminIcon name="arrow" size={15}/></button>)}
        </section>
        <section className="ad-panel ad-finance-summary">
          <div className="ad-panel-title"><div><h2>Finance snapshot</h2><p>Demo transactions · no real money</p></div><span className="ad-finance-mark"><AdminIcon name="finance"/></span></div>
          <div className="ad-finance-numbers"><div><small>Payments collected</small><strong>{amount("demo_payments")}</strong></div><div><small>Settled commission</small><strong>{amount("demo_commission")}</strong></div></div>
          <button className="ad-finance-link" onClick={()=>route("Finance")} disabled={busy}>View finance <AdminIcon name="arrow" size={16}/></button>
        </section>
      </div>
    </div>
  </>;
}