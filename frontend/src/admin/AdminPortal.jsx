import AdminBookingTable from "./components/AdminBookingTable";
import "./styles/admin.css";
import React, { useEffect, useState, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { actions } from "./redux/adminSlice";
import api from "./adminApi";
import AdminNavbar from "./components/AdminNavbar";
import AdminSidebar from "./components/AdminSidebar";
import AdminLogin from "./pages/AdminLogin";
import AdminUsers from "./pages/AdminUsers";
import ContractorApplications from "./pages/ContractorApplications";
const money = (v) => "₹" + Number(v).toLocaleString("en-IN");
const sections = [
  "Dashboard",
  "Bookings",
  "Customers",
  "Services",
  "Categories",
  "Contractors",
  "Applications",
  "Finance",
  "Admins",
];
const fields = {
  Services: [
    ["name", "Service name"],
    ["category", "Category"],
    ["description", "Description"],
    ["specifications", "Service specifications"],
    ["price", "Price (₹)"],
    ["commission_percent", "Platform commission (%)"],
    ["duration_minutes", "Duration (minutes)"],
    ["active", "Published"],
  ],
  Categories: [
    ["name", "Category name"],
    ["icon", "Icon (emoji or text)"],
  ],
};
const defaults = {
  Services: {
    name: "",
    category: "",
    description: "",
    specifications: "",
    price: "",
    commission_percent: 0,
    duration_minutes: 60,
    active: false,
  },
  Categories: { name: "", icon: "" },
};
export default function AdminPortal() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.admin.user);
  const setUser = (value) => dispatch(actions.setUser(value));
  const [ready, setReady] = useState(false),
    [section, setSection] = useState("Dashboard");
  const stats = useSelector((state) => state.admin.stats);
  const setStats = (value) => dispatch(actions.setStats(value));
  const rows = useSelector((state) => state.admin.rows);
  const setRows = (value) => dispatch(actions.setRows(value));
  const cats = useSelector((state) => state.admin.cats);
  const setCats = (value) => dispatch(actions.setCats(value));
  const contractors = useSelector((state) => state.admin.contractors);
  const setContractors = (value) => dispatch(actions.setContractors(value));
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("ALL"),
    [edit, setEdit] = useState(null);
  const requestVersion = useRef(0);
  function route(s) {
    if (s !== section) {
      requestVersion.current++;
      setRows([]);
      setLoading(true);
    }
    setSection(s);
    setSearch("");
    setFilter("ALL");
    setEdit(null);
    setError("");
  }
  function load(s) {
    if (s === "Admins" || s === "Applications") {
      setRows([]);
      setLoading(false);
      return Promise.resolve();
    }
    const version = ++requestVersion.current;
    setLoading(true);
    setRows([]);
    const tasks =
      s === "Dashboard"
        ? [
            api("admin/overview/"),
            api("admin/bookings/"),
            api("admin/contractors/"),
          ]
        : s === "Bookings"
          ? [api("admin/bookings/"), api("admin/contractors/")]
          : s === "Services"
            ? [api("admin/" + s.toLowerCase() + "/"), api("admin/categories/")]
            : [api("admin/" + s.toLowerCase() + "/")];
    return Promise.all(tasks)
      .then(([a, b, c]) => {
        if (version !== requestVersion.current) return;
        if (s === "Dashboard") {
          setStats(a);
          setRows(b.slice(0, 5));
          setContractors(c);
        } else {
          setRows(a);
          if (s === "Services") setCats(b);
          if (s === "Bookings") setContractors(b);
        }
      })
      .catch((e) => {
        if (version === requestVersion.current) setError(e.message);
      })
      .finally(() => {
        if (version === requestVersion.current) setLoading(false);
      });
  }
  useEffect(() => {
    if (window.location.pathname === "/admin/signup")
      history.replaceState(null, "", "/admin/login");
    api("admin/session/")
      .then((r) => {
        setUser(r.user);
        if (r.user) history.replaceState(null, "", "/admin/dashboard");
      })
      .catch((e) => setError(e.message))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (user) load(section);
  }, [user, section]);
  async function signIn(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api(
        "admin/login/",
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      setUser(r.user);
      history.replaceState(null, "", "/admin/dashboard");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    try {
      await api("logout/", {});
      requestVersion.current++;
      setUser(null);
      setRows([]);
      setStats({});
      route("Dashboard");
      history.replaceState(null, "", "/admin/login");
    } catch (e) {
      setError(e.message);
    }
  }
  async function updateStatus(id, status) {
    if (!window.confirm("Change booking status to " + status + "?")) return;
    setBusy(true);
    setError("");
    try {
      await api("admin/bookings/" + id + "/status/", { status });
      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function assign(id, contractor_id) {
    if (!contractor_id) return;
    setBusy(true);
    setError("");
    try {
      await api(
        "admin/bookings/" + id + "/assign/",
        contractor_id === "auto" ? {} : { contractor_id },
      );
      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function settle(id) {
    if (
      !window.confirm("Record DEMO settlement? No money will be transferred.")
    )
      return;
    setBusy(true);
    setError("");
    try {
      await api("admin/bookings/" + id + "/settle-demo/", {});
      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e) {
    e.preventDefault();
    if (!["Services", "Categories"].includes(section) || !edit) return;
    setBusy(true);
    setError("");
    try {
      let data = { ...edit };
      delete data.id;
      delete data.category_name;
      await api(
        "admin/" + section.toLowerCase() + "/" + (edit.id ? edit.id + "/" : ""),
        data,
      );
      setEdit(null);
      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const visible = rows.filter(
    (r) =>
      JSON.stringify(r).toLowerCase().includes(search.toLowerCase()) &&
      (filter === "ALL" || r.status === filter),
  );
  if (!ready) return <div className="ad-login">Loading administration…</div>;
  if (!user) return <AdminLogin signIn={signIn} error={error} busy={busy} />;
  if (section === "Admins")
    return (
      <div className="ad-shell">
        <AdminSidebar
          sections={sections}
          section={section}
          busy={busy}
          route={route}
        />
        <div className="ad-work">
          <AdminNavbar user={user} signOut={signOut} />
          <div className="ad-content">
            <div className="ad-heading">
              <div>
                <div className="ad-nav-label">ADMIN PORTAL</div>
                <h1>Administrators</h1>
                <p>Create an account for another trusted administrator.</p>
              </div>
            </div>
            <AdminUsers />
          </div>
        </div>
      </div>
    );
  if (section === "Applications")
    return (
      <div className="ad-shell">
        <AdminSidebar
          sections={sections}
          section={section}
          busy={busy}
          route={route}
        />
        <div className="ad-work">
          <AdminNavbar user={user} signOut={signOut} />
          <div className="ad-content">
            <div className="ad-heading">
              <div>
                <div className="ad-nav-label">ADMIN PORTAL</div>
                <h1>Contractor applications</h1>
                <p>Review and approve or deny contractor signups.</p>
              </div>
            </div>
            <ContractorApplications />
          </div>
        </div>
      </div>
    );
  return (
    <div className="ad-shell">
      <AdminSidebar
        sections={sections}
        section={section}
        busy={busy}
        route={route}
      />
      <div className="ad-work">
        <AdminNavbar user={user} signOut={signOut} />
        <div className="ad-content">
          <div className="ad-heading">
            <div>
              <div className="ad-nav-label">ADMIN PORTAL</div>
              <h1>
                {section === "Dashboard" ? "Operations overview" : section}
              </h1>
              <p>
                {section === "Dashboard"
                  ? "Monitor your home services business in one place."
                  : section === "Contractors"
                    ? "Manage approved contractors. New registrations are reviewed in Applications."
                    : "Manage " +
                      section.toLowerCase() +
                      " in your marketplace."}
              </p>
            </div>
            {fields[section] && (
              <button
                className="ad-primary"
                onClick={() => setEdit({ ...defaults[section] })}
              >
                + Add {section === "Services" ? "service" : "category"}
              </button>
            )}
          </div>
          {error && (
            <div className="ad-error">
              {error} <button onClick={() => load(section)}>Retry</button>
            </div>
          )}
          {section === "Dashboard" ? (
            <>
              <div className="ad-metrics">
                {[
                  ["Total bookings", "bookings"],
                  ["Pending", "pending"],
                  ["Confirmed", "confirmed"],
                  ["Completed", "completed"],
                  ["Cancelled", "cancelled"],
                  ["Customers", "customers"],
                  ["Active services", "services"],
                  ["Contractors", "contractors"],
                  ["Assigned", "assigned"],
                  ["In progress", "in_progress"],
                  ["Awaiting payment", "awaiting_payment"],
                  ["Awaiting settlement", "awaiting_settlement"],
                ].map(([label, key], i) => (
                  <button
                    className="ad-metric"
                    key={key}
                    onClick={() => {
                      route(
                        label === "Contractors"
                          ? "Contractors"
                          : label === "Customers"
                            ? "Customers"
                            : label === "Active services"
                              ? "Services"
                              : "Bookings",
                      );
                    }}
                  >
                    <div className={"ad-metric-icon mi" + i}>
                      {["▤", "◷", "✓", "★", "×", "♙", "✦", "⚒", "↗", "◷"][i]}
                    </div>
                    <small>{label}</small>
                    <strong>{stats[key] ?? "—"}</strong>
                  </button>
                ))}
              </div>
              <div className="ad-panel">
                <div className="ad-panel-title">
                  <h2>Recent bookings</h2>
                  <button onClick={() => route("Bookings")}>View all →</button>
                </div>
                <AdminBookingTable
                  visible={visible}
                  money={money}
                  busy={busy}
                  assign={assign}
                  contractors={contractors}
                  updateStatus={updateStatus}
                  settle={settle}
                  loading={loading}
                />
              </div>
            </>
          ) : (
            <div className="ad-panel">
              <div className="ad-toolbar">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={"Search " + section.toLowerCase() + "…"}
                />
                {section === "Bookings" && (
                  <select
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    {[
                      "ALL",
                      "PENDING",
                      "CONFIRMED",
                      "ASSIGNED",
                      "IN_PROGRESS",
                      "SERVICE_COMPLETED",
                      "PAID",
                      "COMPLETED",
                      "CANCELLED",
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                )}
                <button onClick={() => load(section)}>Refresh</button>
              </div>
              {section === "Bookings" ? (
                <AdminBookingTable
                  visible={visible}
                  money={money}
                  busy={busy}
                  assign={assign}
                  contractors={contractors}
                  updateStatus={updateStatus}
                  settle={settle}
                  loading={loading}
                />
              ) : (
                <div className="ad-table-wrap">
                  <table className="ad-table">
                    <thead>
                      <tr>
                        {(section === "Finance"
                          ? [
                              "Booking",
                              "Customer",
                              "Provider",
                              "Payment (demo)",
                              "Commission",
                              "Provider amount",
                              "Settlement",
                            ]
                          : section === "Contractors"
                            ? ["Name", "Email", "Phone", "Category", "Account"]
                            : section === "Customers"
                              ? ["Name", "Email", "Bookings", "Account"]
                              : section === "Services"
                                ? [
                                    "Service",
                                    "Category",
                                    "Price",
                                    "Commission",
                                    "Duration",
                                    "Published",
                                    "Action",
                                  ]
                                : ["Name", "Icon", "Action"]
                        ).map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <b>
                              {section === "Finance"
                                ? "ON-" + String(r.id).padStart(5, "0")
                                : r.name}
                            </b>
                          </td>
                          {section === "Finance" ? (
                            <>
                              <td>{r.customer_name}</td>
                              <td>{r.contractor_name}</td>
                              <td>
                                {money(r.amount)}
                                <small>{r.reference}</small>
                              </td>
                              <td>{money(r.commission)}</td>
                              <td>{money(r.provider_amount)}</td>
                              <td>
                                {r.settlement_status === "PENDING" ? (
                                  <button
                                    disabled={busy || !r.rating}
                                    onClick={() => settle(r.id)}
                                  >
                                    {r.rating
                                      ? "Close & demo settle"
                                      : "Awaiting rating"}
                                  </button>
                                ) : (
                                  "Demo settled"
                                )}
                              </td>
                            </>
                          ) : section === "Contractors" ? (
                            <>
                              <td>{r.email}</td>
                              <td>{r.phone}</td>
                              <td>{r.category_name}</td>
                              <td>{r.active ? "Active" : "Inactive"}</td>
                            </>
                          ) : section === "Customers" ? (
                            <>
                              <td>{r.email}</td>
                              <td>{r.booking_count}</td>
                              <td>{r.active ? "Active" : "Inactive"}</td>
                            </>
                          ) : section === "Services" ? (
                            <>
                              <td>{r.category_name}</td>
                              <td>{money(r.price)}</td>
                              <td>{r.commission_percent}%</td>
                              <td>{r.duration_minutes} min</td>
                              <td>{r.active ? "Yes" : "No"}</td>
                              <td>
                                <button onClick={() => setEdit({ ...r })}>
                                  Edit
                                </button>
                              </td>
                            </>
                          ) : (
                            <>
                              <td>{r.icon}</td>
                              <td>
                                <button onClick={() => setEdit({ ...r })}>
                                  Edit
                                </button>
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!visible.length && (
                    <p className="ad-empty">
                      {loading ? "Loading…" : "No records found."}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {edit && fields[section] && (
        <div className="ad-overlay">
          <div className="ad-edit">
            <h2>
              {edit.id ? "Edit" : "Add"}{" "}
              {section === "Services" ? "service" : "category"}
            </h2>
            <form onSubmit={save}>
              {fields[section].map(([key, label]) => (
                <label key={key}>
                  {label}
                  {key === "category" ? (
                    <select
                      required
                      value={edit[key]}
                      onChange={(e) =>
                        setEdit({ ...edit, [key]: e.target.value })
                      }
                    >
                      <option value="">Choose category</option>
                      {cats.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : key === "active" ? (
                    <input
                      type="checkbox"
                      checked={edit[key]}
                      onChange={(e) =>
                        setEdit({ ...edit, [key]: e.target.checked })
                      }
                    />
                  ) : ["description", "specifications"].includes(key) ? (
                    <textarea
                      required
                      value={edit[key]}
                      onChange={(e) =>
                        setEdit({ ...edit, [key]: e.target.value })
                      }
                    />
                  ) : (
                    <input
                      required
                      type={
                        [
                          "price",
                          "duration_minutes",
                          "commission_percent",
                        ].includes(key)
                          ? "number"
                          : "text"
                      }
                      max={key === "commission_percent" ? 100 : undefined}
                      min={
                        ["price", "commission_percent"].includes(key)
                          ? 0
                          : key === "duration_minutes"
                            ? 1
                            : undefined
                      }
                      step={
                        ["price", "commission_percent"].includes(key)
                          ? "0.01"
                          : undefined
                      }
                      value={edit[key]}
                      onChange={(e) =>
                        setEdit({ ...edit, [key]: e.target.value })
                      }
                    />
                  )}
                </label>
              ))}
              {error && <div className="ad-error">{error}</div>}
              <div className="ad-edit-actions">
                <button type="button" onClick={() => setEdit(null)}>
                  Close
                </button>
                <button className="ad-primary" disabled={busy}>
                  {busy ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
