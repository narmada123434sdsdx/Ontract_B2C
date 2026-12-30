import React, { useEffect, useState, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";

import { actions } from "./redux/adminSlice";
import api from "./adminApi";

import AdminNavbar from "./components/AdminNavbar";
import NotificationBell from "../shared/NotificationBell";
import usePortalRealtime from "../shared/usePortalRealtime";
import AdminSidebar from "./components/AdminSidebar";
import AdminBookingTable from "./components/AdminBookingTable";
import AdminDashboard from "./components/AdminDashboard";
import AdminPagination from "./components/AdminPagination";
import AdminIcon from "./components/AdminIcon";
import AdminFinance from "./components/AdminFinance";

import {
  bookingFilters,
  matchesBookingFilter,
} from "./components/bookingWorkflow";

import AdminLogin from "./pages/AdminLogin";
import OtpVerification from "../shared/OtpVerification";
import AdminUsers from "./pages/AdminUsers";
import ContractorApplications from "./pages/ContractorApplications";
import ContractorManagement from "./pages/ContractorManagement";
import AdminCategories from "./pages/AdminCategories";
import AdminServices from "./pages/AdminServices";
import AdminHomepage from "./pages/AdminHomepage";
import AdminComplaints from "./pages/AdminComplaints";

import "./styles/admin.css";

// =========================================================
// ADMIN PORTAL CONFIGURATION
// =========================================================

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
  "Complaints",
  "Finance",
  "Admins",
];

const adminSectionPath = (name) =>
  "/admin/" + name.toLowerCase();

function sectionFromUrl(pathname = window.location.pathname) {
  const path = pathname.replace(/\/+$/, "");

  return (
    sections.find((name) => adminSectionPath(name) === path) || "Dashboard"
  );
}

// =========================================================
// ADMIN PORTAL
// =========================================================

export default function AdminPortal() {
  const dispatch = useDispatch();

  const user = useSelector((state) => state.admin.user);
  const stats = useSelector((state) => state.admin.stats);
  const rows = useSelector((state) => state.admin.rows);

  const contractors = useSelector((state) => state.admin.contractors);

  const setUser = (value) => dispatch(actions.setUser(value));

  const setStats = (value) => dispatch(actions.setStats(value));

  const setRows = (value) => dispatch(actions.setRows(value));

  const setCats = (value) => dispatch(actions.setCats(value));

  const setContractors = (value) => dispatch(actions.setContractors(value));

  const [ready, setReady] = useState(false);
  const [section, setSection] = useState(sectionFromUrl);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [otpChallenge, setOtpChallenge] = useState(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const requestVersion = useRef(0);

  // =======================================================
  // ADMIN NAVIGATION
  // =======================================================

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
    setError("");
  }

  // =======================================================
  // LOAD SECTION DATA
  // =======================================================

  function load(s, silent = false) {
    const version = ++requestVersion.current;

    if (["Admins", "Applications", "Homepage", "Contractors", "Complaints"].includes(s)) {
      setRows([]);
      setLoading(false);
      return Promise.resolve();
    }

    setError("");
    if (!silent) {
      setLoading(true);
      setRows([]);
    }

    const tasks =
      s === "Dashboard"
        ? [
            api("admin/overview/"),
            api("admin/bookings/"),
            api("admin/contractors/"),
          ]
        : s === "Bookings"
          ? [api("admin/bookings/"), api("admin/contractors/")]
          : s === "Finance"
          ? [api("admin/finance/")]
          : s === "Services"
            ? [api("admin/services/"), api("admin/categories/")]
            : [api("admin/" + s.toLowerCase() + "/")];

    return Promise.all(tasks)
      .then(([a, b, c]) => {
        if (version !== requestVersion.current) return;

        if (s === "Dashboard") {
          setStats(a);
          setRows(b);
          setContractors(c);
        } else if (s === "Finance") {
          setRows(a);
        } else {
          setRows(a);

          if (s === "Services") {
            setCats(b);
          }

          if (s === "Bookings") {
            setContractors(b);
          }
        }
      })
      .catch((e) => {
        if (version === requestVersion.current) {
          setError(e.message);
        }
      })
      .finally(() => {
        if (version === requestVersion.current) {
          setLoading(false);
        }
      });
  }

  // =======================================================
  // RESTORE ADMIN SESSION
  // =======================================================

  useEffect(() => {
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

  // =======================================================
  // BROWSER BACK AND FORWARD NAVIGATION
  // =======================================================

  useEffect(() => {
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

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [section, user]);

  useEffect(() => {
    if (user) {
      load(section);
    }
  }, [user, section]);

  usePortalRealtime({
    portal: "admin",
    enabled: ready && Boolean(user),
    onChange: resource => {
      window.dispatchEvent(new CustomEvent("ontract:portal-data-changed", {
        detail: { resource },
      }));
      if (["Homepage", "Contractors", "Applications", "Complaints"].includes(section)) return;
      if (section !== "Admins") void load(section, true);
    },
  });

  // =======================================================
  // ADMIN SIGN IN
  // =======================================================

  async function signIn(e) {
    e.preventDefault();

    setBusy(true);
    setError("");

    try {
      const r = await api(
        "admin/login/",
        Object.fromEntries(new FormData(e.currentTarget)),
      );

      if (r.challengeId) {
        setOtpChallenge(r);
        return;
      }

      window.history.replaceState(null, "", adminSectionPath(section));

      setUser(r.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event) {
    event.preventDefault();
    if (busy || !otpChallenge) return;
    setBusy(true);
    setError("");
    try {
      const data = new FormData(event.currentTarget);
      const result = await api("otp/verify/", {
        challengeId: otpChallenge.challengeId,
        otp: data.get("otp"),
      });
      setOtpChallenge(null);
      window.history.replaceState(null, "", adminSectionPath(section));
      setUser(result.user);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function resendOtp() {
    if (busy || !otpChallenge) return;
    setBusy(true);
    setError("");
    try {
      setOtpChallenge(await api("otp/resend/", {
        challengeId: otpChallenge.challengeId,
      }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // =======================================================
  // ADMIN SIGN OUT
  // =======================================================

  async function signOut() {
    try {
      await api("logout/", {});

      requestVersion.current++;

      setUser(null);
      setRows([]);
      setStats({});
      setCats([]);
      setContractors([]);

      route("Dashboard", "ALL", false);

      window.history.replaceState(null, "", "/admin/login");
    } catch (e) {
      setError(e.message);
    }
  }

  // =======================================================
  // UPDATE BOOKING STATUS
  // =======================================================

  async function updateStatus(id, status) {
    if (!window.confirm("Change booking status to " + status + "?")) {
      return;
    }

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

  // =======================================================
  // CONTRACTOR ASSIGNMENT
  // =======================================================

  async function assign(id, contractor_id) {
    if (!contractor_id) return;

    setBusy(true);
    setError("");

    try {
      const automatic = contractor_id === "auto";
      await api(
        "admin/bookings/" + id + (automatic ? "/auto-assign/" : "/assign/"),
        automatic ? {} : { contractor_id },
      );

      setSuccess(automatic
        ? "Automatic assignment started. Open booking details to track the current offer."
        : "Contractor assigned successfully.");

      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // =======================================================
  // TEST / DEMO CONTRACTOR SETTLEMENT
  // =======================================================

  async function settle(id) {
    const row = rows.find((item) => item.id === id);
    const testPayout = row?.payment_mode === "RAZORPAY";
    const question = testPayout
      ? `Submit all eligible pending transfers for ${row?.contractor_name} through Razorpay Route? Each booking is transferred separately and may process asynchronously.`
      : "Record DEMO settlement? No money will be transferred.";
    if (!window.confirm(question)) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      await api(
        testPayout
          ? "admin/contractors/" + row.contractor_id + "/payouts/"
          : "admin/bookings/" + id + "/settle-demo/",
        {},
      );

      setSuccess(testPayout ? "Razorpay Route transfer requests submitted. Refresh to see confirmed transfer states." : "Demo settlement recorded.");

      await load(section);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // =======================================================
  // SEARCH AND FILTERING
  // =======================================================

  const visible = rows.filter((r) => {
    const reference =
      section === "Bookings"
        ? [
            r.booking_reference || "ON-" + String(r.id).padStart(5, "0"),
            r.order_reference || "",
          ].join(" ")
        : "";

    const searchableText = [
      ...Object.values(r).map((value) =>
        value !== null && typeof value === "object"
          ? JSON.stringify(value)
          : String(value ?? ""),
      ),
      reference,
    ]
      .join(" ")
      .toLowerCase();

    const matchesSearch = searchableText.includes(search.trim().toLowerCase());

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

  // =======================================================
  // PAGINATION
  // =======================================================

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
      : section === "Customers"
        ? ["ALL", "ACTIVE", "INACTIVE"]
        : section === "Services"
          ? ["ALL", "PUBLISHED", "DRAFT"]
          : section === "Finance"
            ? ["ALL", "PENDING", "DEMO_SETTLED"]
            : null;

  // =======================================================
  // AUTHENTICATION SCREEN
  // =======================================================

  if (!ready) {
    return <div className="ad-login">Loading administration…</div>;
  }

  if (!user) {
    return otpChallenge ? (
      <div className="ad-login">
        <div className="ad-login-card">
          <OtpVerification
            challenge={otpChallenge}
            verify={verifyOtp}
            resend={resendOtp}
            cancel={() => { setOtpChallenge(null); setError(""); }}
            error={error}
            busy={busy}
          />
        </div>
      </div>
    ) : (
      <AdminLogin signIn={signIn} error={error} busy={busy} />
    );
  }

  // =======================================================
  // SHARED ADMIN LAYOUT
  // =======================================================

  function renderLayout(content) {
    return (
      <div className="ad-shell">
        <AdminSidebar
          sections={sections}
          section={section}
          busy={busy}
          route={route}
        />

        <div className="ad-work">
          <div className="oc-portal-notification-header">
            <div className="oc-portal-nav">
          <AdminNavbar user={user} signOut={signOut} />
            </div>
            <NotificationBell
              key={user.id || user.username}
              role="admin"
              api={api}
              onNavigate={(item) => {
                const target = sections.includes(item.section) ? item.section : "Bookings";
                if (target === section) load(target);
                else route(target);
              }}
            />
          </div>

          <div className="ad-content">{content}</div>
        </div>
      </div>
    );
  }

  // =======================================================
  // ERROR AND SUCCESS FEEDBACK
  // =======================================================

  function renderFeedback() {
    return (
      <>
        {error && (
          <div className="ad-error" role="alert">
            {error}

            <button onClick={() => load(section)}>Retry</button>
          </div>
        )}

        {success && (
          <div className="ad-success ad-feedback" role="status">
            {success}

            <button aria-label="Dismiss message" onClick={() => setSuccess("")}>
              ×
            </button>
          </div>
        )}
      </>
    );
  }

  // =======================================================
  // HOMEPAGE BANNER MANAGEMENT
  // =======================================================

  if (section === "Homepage") {
    return renderLayout(<AdminHomepage />);
  }

  // =======================================================
  // CONTRACTOR MANAGEMENT
  // =======================================================

  if (section === "Contractors") {
    return renderLayout(<ContractorManagement route={route} />);
  }

  // =======================================================
  // DYNAMIC CATEGORY MANAGEMENT
  // =======================================================

  if (section === "Categories") {
    return renderLayout(
      <AdminCategories
        key="categories"
        loading={loading}
        error={error}
        reload={() => load("Categories")}
      />,
    );
  }

  // =======================================================
  // DYNAMIC SERVICE MANAGEMENT
  // =======================================================

  if (section === "Services") {
    return renderLayout(
      <AdminServices
        key="services"
        loading={loading}
        error={error}
        reload={() => load("Services")}
      />,
    );
  }

  // =======================================================
  // FINANCE MANAGEMENT
  // =======================================================

  if (section === "Finance") {
    return renderLayout(
      <>
        <div className="ad-heading">
          <div>
            <div className="ad-nav-label">ADMIN PORTAL</div>

            <h1>Finance</h1>

            <p>Monitor customer payments and contractor settlements.</p>
          </div>
        </div>

        {renderFeedback()}

        <AdminFinance
          rows={rows}
          busy={busy}
          loading={loading}
          error={error}
          refresh={() => load("Finance")}
          settle={settle}
        />
      </>,
    );
  }

  // =======================================================
  // ADMIN USER MANAGEMENT
  // =======================================================

  if (section === "Admins") {
    return renderLayout(
      <>
        <div className="ad-heading">
          <div>
            <div className="ad-nav-label">ADMIN PORTAL</div>

            <h1>Administrators</h1>

            <p>Create an account for another trusted administrator.</p>
          </div>
        </div>

        <AdminUsers />
      </>,
    );
  }


  // =======================================================
  // CONTRACTOR APPLICATION MANAGEMENT
  // =======================================================

  if (section === "Applications") {
    return renderLayout(
      <>
        <div className="ad-heading">
          <div>
            <div className="ad-nav-label">ADMIN PORTAL</div>

            <h1>Contractor applications</h1>

            <p>Review and approve or deny contractor signups.</p>
          </div>
        </div>

        <ContractorApplications initialFilter={filter} />
      </>,
    );
  }

  if (section === "Complaints") {
    return renderLayout(<AdminComplaints />);
  }

  // =======================================================
  // DASHBOARD, BOOKINGS AND CUSTOMERS
  // =======================================================

  return renderLayout(
    <>
      <div className="ad-heading">
        <div>
          <div className="ad-nav-label">ADMIN PORTAL</div>

          <h1>{section === "Dashboard" ? "Operations overview" : section}</h1>

          <p>
            {section === "Dashboard"
              ? "Monitor your home services business in one place."
              : "Manage " + section.toLowerCase() + " in your marketplace."}
          </p>
        </div>
      </div>

      {renderFeedback()}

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
              refresh={() => load("Dashboard")}
            />
          </div>
        </>
      ) : (
        <div className="ad-panel">
          {/* BOOKING ACTION QUEUES */}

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

          {/* SEARCH AND FILTER TOOLBAR */}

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

            <button onClick={() => load(section)} disabled={loading || busy}>
              <AdminIcon name="refresh" size={15} /> Refresh
            </button>
          </div>

          {/* BOOKING TABLE */}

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
              refresh={() => load("Bookings")}
            />
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    {["Name", "Email", "Bookings", "Account"].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {pageRows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <b>{r.name}</b>
                      </td>

                      <td>{r.email}</td>

                      <td>{r.booking_count}</td>

                      <td>
                        <span
                          className={
                            "ad-status " + (r.active ? "active" : "inactive")
                          }
                        >
                          {r.active ? "Active" : "Inactive"}
                        </span>
                      </td>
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

          {/* PAGINATION */}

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
    </>,
  );
}
