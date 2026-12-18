import AdminBookingTable from "./components/AdminBookingTable";
import {
  bookingFilters,
  matchesBookingFilter,
} from "./components/bookingWorkflow";
import AdminDashboard from "./components/AdminDashboard";
import AdminPagination from "./components/AdminPagination";
import AdminIcon from "./components/AdminIcon";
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
import AdminFinance from "./components/AdminFinance";
import AdminCategories from "./pages/AdminCategories";
import AdminServices from "./pages/AdminServices";
import AdminHomepage from "./pages/AdminHomepage";

const money = (v) => "₹" + Number(v).toLocaleString("en-IN");
const sections = [
  "Dashboard",
  "Bookings",
  "Customers",
  "Services",
  "Categories",
  "Homepage",
  "Contractors",
  "Applications",
  "Finance",
  "Admins",
];
// Use the browser URL as the source of truth for the selected admin section.
const adminSectionPath = (name) => "/admin/" + name.toLowerCase();
function sectionFromUrl(pathname = window.location.pathname) {
  const path = pathname.replace(/\/+$/, "");
  return (
    sections.find((name) => adminSectionPath(name) === path) || "Dashboard"
  );
}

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
    [section, setSection] = useState(sectionFromUrl);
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
    [loading, setLoading] = useState(true),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("ALL"),
    [edit, setEdit] = useState(null);
  const [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(10),
    [success, setSuccess] = useState("");
  const requestVersion = useRef(0);
  function route(s, nextFilter = "ALL", updateHistory = true) {
    if (!sections.includes(s)) return;
    const path = adminSectionPath(s);
    if (updateHistory && window.location.pathname !== path) {
      window.history.pushState(null, "", path);
    }
    if (s !== section) {
      requestVersion.current++;
      setRows([]);
      setLoading(true);
    }
    setSection(s);
    setSearch("");
    setFilter(nextFilter);
    setPage(1);
    setSuccess("");
    setEdit(null);
    setError("");
  }
  function load(s) {
    if (["Admins", "Applications", "Homepage"].includes(s)) {
      setRows([]);
      setLoading(false);
      return Promise.resolve();
    }
    const version = ++requestVersion.current;
    setError("");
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
          setRows(b);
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
    // Restore the session without forcing every authenticated visit to Dashboard.
    api("admin/session/")
      .then((r) => {
        const requestedSection = sectionFromUrl();
        setSection(requestedSection);
        if (r.user) {
          window.history.replaceState(
            null,
            "",
            adminSectionPath(requestedSection),
          );
        } else {
          window.history.replaceState(null, "", "/admin/login");
        }
        setUser(r.user);
      })
      .catch((e) => setError(e.message))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    // Browser Back / Forward must select the same section as the URL.
    if (!user) return;
    const handlePopState = () => {
      const nextSection = sectionFromUrl();
      const path = adminSectionPath(nextSection);
      if (window.location.pathname !== path) {
        window.history.replaceState(null, "", path);
      }
      if (nextSection !== section) {
        route(nextSection, "ALL", false);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [section, user]);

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
      window.history.replaceState(null, "", adminSectionPath(section));
      setUser(r.user);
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
      route("Dashboard", "ALL", false);
      window.history.replaceState(null, "", "/admin/login");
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
      setSuccess("Booking status updated.");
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
      setSuccess("Contractor assigned successfully.");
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
      setSuccess("Demo settlement recorded.");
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
      setSuccess(
        edit.id
          ? "Details updated successfully."
          : "New record created successfully.",
      );
      setEdit(null);
      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const visible = rows.filter((r) => {
    const reference =
      section === "Bookings" ? " ON-" + String(r.id).padStart(5, "0") : "";
    const matchesSearch = (Object.values(r).join(" ") + reference)
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    const matchesFilter =
      section === "Bookings"
        ? matchesBookingFilter(r, filter)
        : filter === "ALL" ||
          r.status === filter ||
          (filter === "ACTIVE" && r.active === true) ||
          (filter === "INACTIVE" && r.active === false) ||
          (filter === "PUBLISHED" && r.active === true) ||
          (filter === "DRAFT" && r.active === false) ||
          (section === "Finance" && r.settlement_status === filter);
    return matchesSearch && matchesFilter;
  });
  const queueCount = (key) =>
    loading || error
      ? "—"
      : rows.filter((r) => matchesBookingFilter(r, key)).length;
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(visible.length / pageSize)),
  );
  const pageRows = visible.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const filterOptions =
    section === "Bookings"
      ? bookingFilters.map(([key]) => key)
      : ["Customers", "Contractors"].includes(section)
        ? ["ALL", "ACTIVE", "INACTIVE"]
        : section === "Services"
          ? ["ALL", "PUBLISHED", "DRAFT"]
          : section === "Finance"
            ? ["ALL", "PENDING", "DEMO_SETTLED"]
            : null;
  if (!ready) return <div className="ad-login">Loading administration…</div>;
  if (!user) return <AdminLogin signIn={signIn} error={error} busy={busy} />;
  if (section === "Homepage") {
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
            <AdminHomepage />
          </div>
        </div>
      </div>
    );
  }

  if (section === "Categories" || section === "Services") {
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
            {section === "Categories" ? (
              <AdminCategories
                key="categories"
                loading={loading}
                error={error}
                reload={() => load("Categories")}
              />
            ) : (
              <AdminServices
                key="services"
                loading={loading}
                error={error}
                reload={() => load("Services")}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  if (section === "Finance")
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
                <h1>Finance</h1>
                <p>Monitor customer payments and contractor settlements.</p>
              </div>
            </div>

            {error && (
              <div className="ad-error" role="alert">
                {error}
                <button onClick={() => load("Finance")}>Retry</button>
              </div>
            )}

            {success && (
              <div className="ad-success ad-feedback" role="status">
                {success}
                <button
                  aria-label="Dismiss message"
                  onClick={() => setSuccess("")}
                >
                  ×
                </button>
              </div>
            )}

            <AdminFinance
              rows={rows}
              busy={busy}
              loading={loading}
              error={error}
              refresh={() => load("Finance")}
              settle={settle}
            />
          </div>
        </div>
      </div>
    );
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
            <ContractorApplications initialFilter={filter} />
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
          {success && (
            <div className="ad-success ad-feedback" role="status">
              {success}
              <button
                aria-label="Dismiss message"
                onClick={() => setSuccess("")}
              >
                ×
              </button>
            </div>
          )}
          {section === "Dashboard" ? (
            <>
              <AdminDashboard
                stats={stats}
                queueCount={queueCount}
                user={user}
                route={route}
                money={money}
                busy={busy}
                loading={loading}
                refresh={() => load("Dashboard")}
              />
              <div className="ad-panel">
                <div className="ad-panel-title">
                  <h2>Recent bookings</h2>
                  <button onClick={() => route("Bookings")}>View all →</button>
                </div>
                <AdminBookingTable
                  visible={visible.slice(0, 5)}
                  route={route}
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
              {section === "Bookings" && (
                <div
                  className="ad-booking-queue"
                  aria-label="Booking action queues"
                >
                  {[
                    ["ALL", "All bookings"],
                    ["PENDING", "To confirm"],
                    ["CONFIRMED", "To assign"],
                    ["AWAITING_RATING", "Awaiting rating"],
                    ["READY_TO_SETTLE", "Ready to close"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      className={
                        "ad-queue-chip" + (filter === key ? " active" : "")
                      }
                      aria-pressed={filter === key}
                      disabled={busy || loading}
                      onClick={() => {
                        setFilter(key);
                        setPage(1);
                      }}
                    >
                      {label}
                      <strong>{queueCount(key)}</strong>
                    </button>
                  ))}
                </div>
              )}
              <div className="ad-toolbar">
                <div className="ad-search">
                  <input
                    aria-label={"Search " + section.toLowerCase()}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder={"Search " + section.toLowerCase() + "…"}
                  />
                </div>
                {filterOptions && (
                  <select
                    aria-label="Filter by status"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    {filterOptions.map((s) => (
                      <option key={s} value={s}>
                        {section === "Bookings"
                          ? bookingFilters.find(([key]) => key === s)?.[1]
                          : s === "ALL"
                            ? "All statuses"
                            : s
                                .replaceAll("_", " ")
                                .toLowerCase()
                                .replace(/^./, (c) => c.toUpperCase())}
                      </option>
                    ))}
                  </select>
                )}
                <span className="ad-result-count">
                  {loading ? "Loading…" : visible.length + " records"}
                </span>
                <button
                  onClick={() => load(section)}
                  disabled={loading || busy}
                >
                  <AdminIcon name="refresh" size={15} /> Refresh
                </button>
              </div>
              {section === "Bookings" ? (
                <AdminBookingTable
                  visible={pageRows}
                  route={route}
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
                      {pageRows.map((r) => (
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
                              <td>
                                <span
                                  className={
                                    "ad-status " +
                                    (r.active ? "active" : "inactive")
                                  }
                                >
                                  {r.active ? "Active" : "Inactive"}
                                </span>
                              </td>
                            </>
                          ) : section === "Customers" ? (
                            <>
                              <td>{r.email}</td>
                              <td>{r.booking_count}</td>
                              <td>
                                <span
                                  className={
                                    "ad-status " +
                                    (r.active ? "active" : "inactive")
                                  }
                                >
                                  {r.active ? "Active" : "Inactive"}
                                </span>
                              </td>
                            </>
                          ) : section === "Services" ? (
                            <>
                              <td>{r.category_name}</td>
                              <td>{money(r.price)}</td>
                              <td>{r.commission_percent}%</td>
                              <td>{r.duration_minutes} min</td>
                              <td>
                                <span
                                  className={
                                    "ad-status " +
                                    (r.active ? "active" : "draft")
                                  }
                                >
                                  {r.active ? "Published" : "Draft"}
                                </span>
                              </td>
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
              {!loading && (
                <AdminPagination
                  total={visible.length}
                  page={currentPage}
                  pageSize={pageSize}
                  setPage={setPage}
                  setPageSize={setPageSize}
                />
              )}
            </div>
          )}
        </div>
      </div>
      {edit && fields[section] && (
        <div className="ad-overlay">
          <div
            className="ad-edit"
            role="dialog"
            aria-modal="true"
            aria-label={edit.id ? "Edit record" : "Add record"}
          >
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
                      required={key === "description"}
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
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEdit(null)}
                >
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
