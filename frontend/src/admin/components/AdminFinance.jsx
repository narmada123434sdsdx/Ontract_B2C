import React, { useEffect, useMemo, useState } from "react";
import AdminPagination from "./AdminPagination";
import "../styles/admin-finance.css";
import { canDownloadAdminReceipt, downloadAdminReceipt } from "./adminReceipt";

const ref = row => row.booking_reference || "ON-" + String(row.id).padStart(5, "0");

const orderRef = row => row.order_reference ||
  (row.order_id != null ? "ORD-" + String(row.order_id).padStart(5, "0") : null);

const isRecorded = r =>
  r.payment_status === "RECORDED" ||
  (!r.payment_status && !!r.reference);

const isSimulation = r =>
  ["DEMO", "RAZORPAY_TEST", "ONTRACT_SANDBOX"]
    .includes(r.payment_mode) ||
  (r.payment_mode === "RAZORPAY" && r.gateway_mode === "test");

const isSettled = r =>
  ["DEMO_SETTLED", "SETTLED", "CLEARED"].includes(r.settlement_status);

const ratingReady = r =>
  Number(r.rating) >= 1 && Number(r.rating) <= 5;

const paise = n => Math.round((Number(n) || 0) * 100);

const sum = (rows, field) =>
  rows.reduce((total, row) => total + paise(row[field]), 0) / 100;

const amount = n =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(n || 0));

const date = value => {
  if (!value) return "—";

  const d = new Date(value);

  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      });
};

const modeLabel = (value, gatewayMode) =>
  value === "RAZORPAY"
    ? `Razorpay ${gatewayMode || "payment"}`
    :
  ({
    DEMO: "Demo payment",
    RAZORPAY_TEST: "Razorpay test",
    ONTRACT_SANDBOX: "Ontract sandbox",
    RAZORPAY_LIVE: "Razorpay live",
  })[value] || (value ? "Other / " + value : "Not recorded");

function metricData(rows) {
  const simulated = rows.filter(
    r => isRecorded(r) && isSimulation(r)
  );

  const settled = simulated.filter(isSettled);

  const pending = simulated.filter(r => !isSettled(r));

  const unpaid = rows.filter(r => !isRecorded(r));

  return [
    {
      label: "Recorded payments",
      value: sum(simulated, "amount"),
      note: simulated.length + " test/demo payments",
      symbol: "₹",
    },
    {
      label: "Platform commission",
      value: sum(simulated, "commission"),
      note: "Booked commission · test/demo",
      symbol: "%",
    },
    {
      label: "Awaiting settlement",
      value: sum(pending, "provider_amount"),
      note: pending.length + " test/demo records",
      symbol: "↗",
    },
    {
      label: "Provider settled",
      value: sum(settled, "settled_amount"),
      note: settled.length + " simulated closures",
      symbol: "✓",
    },
    {
      label: "Awaiting customer payment",
      value: sum(unpaid, "amount"),
      note: unpaid.length + " unpaid bookings",
      symbol: "○",
    },
  ];
}

function matchesStatus(r, filter) {
  if (filter === "UNPAID") return !isRecorded(r);

  if (filter === "PENDING")
    return isRecorded(r) && !isSettled(r);

  if (filter === "RATING")
    return isRecorded(r) && !isSettled(r) && !ratingReady(r);

  if (filter === "READY")
    return (
      isRecorded(r) &&
      !isSettled(r) &&
      isSimulation(r) &&
      r.booking_status === "PAID" &&
      (r.payment_mode === "RAZORPAY" && r.gateway_mode === "test" || ratingReady(r)) &&
      !["INITIATING", "PROCESSING", "FAILED", "REVIEW", "CLEARED"].includes(r.transfer_status)
    );

  if (filter === "SETTLED") return isSettled(r);

  return true;
}

function PaymentBadge({ row }) {
  return (
    <span
      className={
        "fin-badge " + (isRecorded(row) ? "fin-ok" : "fin-warn")
      }
    >
      {isRecorded(row)
        ? isSimulation(row)
          ? "Paid · test/demo"
          : "Recorded"
        : "Awaiting payment"}
    </span>
  );
}

function SettlementBadge({ row }) {
  if (!isRecorded(row))
    return (
      <span className="fin-badge fin-neutral">
        Not payable yet
      </span>
    );

  if (row.transfer_status === "PROCESSING" || row.transfer_status === "INITIATING")
    return <span className="fin-badge fin-warn">Razorpay processing</span>;

  if (["FAILED", "REVIEW"].includes(row.transfer_status))
    return <span className="fin-badge fin-warn" title={row.transfer_error || "Transfer failed"}>Transfer failed · review</span>;

  if (isSettled(row))
    return (
      <span className="fin-badge fin-ok">
        {row.payment_mode === "RAZORPAY" && row.gateway_mode === "test"
          ? "Test payout recorded"
          : isSimulation(row) ? "Demo settled" : "Settled"}
      </span>
    );

  return (
    <span className="fin-badge fin-warn">
      {row.payment_mode === "RAZORPAY" && row.gateway_mode === "test"
        ? "Awaiting test payout"
        : ratingReady(row) ? "Pending settlement" : "Awaiting rating"}
    </span>
  );
}

function PaymentDetails({ row, close, settle, busy }) {
  const [receiptError, setReceiptError] = useState("");

  useEffect(() => {
    function handler(event) {
      if (event.key === "Escape" && !busy) close();
    }

    document.addEventListener("keydown", handler);

    return () => document.removeEventListener("keydown", handler);
  }, [close, busy]);

  const details = [
    ["Booking", ref(row)],
    ["Order ID", orderRef(row)],
    ["Service", row.service_name],
    ["Customer", row.customer_name],
    ["Contractor", row.contractor_name],
    ["Booking status", row.booking_status],
    ["Payment mode", modeLabel(row.payment_mode, row.gateway_mode)],
    ["Transaction reference", row.reference],
    ["Gateway order ID", row.gateway_order_id],
    ["Gateway payment ID", row.gateway_payment_id],
    ["Payment recorded", date(row.paid_at)],
    [
      "Customer rating",
      ratingReady(row) ? row.rating + "/5" : "Not submitted",
    ],
    ["Settlement recorded", date(row.settled_at)],
    ["Payout reference", row.payout_reference],
    ["Payout recorded by", row.payout_recorded_by],
  ];

  const canSettle = matchesStatus(row, "READY") && !busy;

  return (
    <div
      className="ad-overlay"
      onClick={event => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <section
        className="fin-details"
        role="dialog"
        aria-modal="true"
        aria-label={"Payment details " + ref(row)}
      >
        <div className="fin-detail-header">
          <div>
            <small>Payment details</small>
            <h2>{ref(row)}</h2>
          </div>

          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="Close payment details"
          >
            ×
          </button>
        </div>

        <div className="fin-detail-amount">
          <small>
            {isRecorded(row) ? "Recorded amount" : "Amount due"}
          </small>

          <strong>{amount(row.amount)}</strong>
          <PaymentBadge row={row} />
        </div>

        <div className="fin-detail-money">
          <div>
            <small>Commission</small>
            <b>{amount(row.commission)}</b>
          </div>

          <div>
            <small>Contractor amount</small>
            <b>{amount(row.provider_amount)}</b>
          </div>

          <div>
            <small>Settlement recorded</small>
            <b>
              {isSettled(row) ? amount(row.settled_amount) : "—"}
            </b>
          </div>
        </div>

        <dl className="fin-detail-fields">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? "—"}</dd>
            </div>
          ))}
        </dl>

        <div className="fin-detail-footer">
          <SettlementBadge row={row} />

          {canDownloadAdminReceipt(row) && (
            <button
              type="button"
              className="ad-primary"
              disabled={busy}
              onClick={() => {
                setReceiptError("");
                try {
                  downloadAdminReceipt(row);
                } catch (error) {
                  setReceiptError(
                    error.message || "Receipt download failed."
                  );
                }
              }}
            >
              Download Receipt (PDF)
            </button>
          )}

          {canSettle && (
            row.payment_mode === "RAZORPAY" && !row.contractor_route_ready ? (
              <p className="fin-help">{!row.contractor_id ? "Assign a contractor first." : row.contractor_route_status === "NOT_LINKED" ? "Contractor must submit bank details from Profile & bank details." : !row.contractor_route_admin_approved ? "Waiting for Ontract admin approval of the contractor's bank setup." : "Waiting for Razorpay to verify and activate the linked account."}</p>
            ) : (
            <button
              type="button"
              className="ad-primary"
              disabled={busy}
              onClick={() => settle(row.id)}
            >
              {row.payment_mode === "RAZORPAY"
                ? "Transfer contractor pending dues"
                : "Demo settle"}
            </button>
            )
          )}

          {isRecorded(row) &&
            !isSimulation(row) &&
            !isSettled(row) && (
              <small>Live payout integration is not configured.</small>
            )}
        </div>

        {receiptError && (
          <p role="alert" style={{ color: "#9b2c2c" }}>
            {receiptError}
          </p>
        )}
      </section>
    </div>
  );
}

const filters = [
  ["ALL", "All bookings"],
  ["UNPAID", "Awaiting payment"],
  ["RATING", "Awaiting rating"],
  ["READY", "Ready to settle"],
  ["SETTLED", "Settled"],
];

export default function AdminFinance({
  rows = [],
  busy,
  loading,
  refresh,
  settle,
  error,
}) {
  const [status, setStatus] = useState("ALL");
  const [mode, setMode] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState(null);

  const selected = rows.find(r => r.id === selectedId);

  const metrics = useMemo(() => metricData(rows), [rows]);

  const visible = useMemo(
    () =>
      rows.filter(r => {
        const text = [
          ref(r),
          orderRef(r),
          r.service_name,
          r.customer_name,
          r.contractor_name,
          r.reference,
          r.gateway_payment_id,
          r.gateway_order_id,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return (
          matchesStatus(r, status) &&
          (mode === "ALL" ||
            (mode === "UNPAID"
              ? !isRecorded(r)
              : r.payment_mode === mode)) &&
          text.includes(search.trim().toLowerCase())
        );
      }),
    [rows, status, mode, search]
  );

  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(visible.length / pageSize))
  );

  const pageRows = visible.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const modes = [
    ...new Set(rows.map(r => r.payment_mode).filter(Boolean)),
  ];

  return (
    <div className="fin-workspace">
      <div className="fin-banner">
        <div>
          <b>Payment and settlement overview</b>
          <p>
            Demo and Razorpay test transactions are recorded separately.
            Customer test payments use Razorpay. Contractor payouts follow the configured payout provider.
          </p>
        </div>

        <span className="fin-badge fin-warn">
          {rows.some(row => row.mock_mode) ? "Mock, no real money" : "Test / demo mode"}
        </span>
      </div>
      {rows.some(row => row.mock_mode) && <div className="ad-notice"><b>Mock, no real money</b><p>Contractor payouts in this development environment are simulated. No Razorpay Route call or bank transfer is made. Review setup under Contractors.</p></div>}

      <div className="fin-metrics">
        {metrics.map(m => (
          <article className="fin-metric" key={m.label}>
            <div className="fin-metric-icon" aria-hidden="true">
              {m.symbol}
            </div>

            <small>{m.label}</small>

            <strong>
              {loading || error ? "—" : amount(m.value)}
            </strong>

            <span>{loading || error ? " " : m.note}</span>
          </article>
        ))}
      </div>

      <section className="ad-panel">
        <div className="ad-panel-title">
          <div>
            <h2>Payments &amp; settlements</h2>
            <p className="fin-subtitle">
              Track customer payment and provider settlement independently.
            </p>
          </div>

          <button disabled={busy || loading} onClick={refresh}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        <div className="fin-filterbar">
          {filters.map(([key, label]) => (
            <button
              type="button"
              aria-pressed={key === status}
              className={
                "fin-filter" + (key === status ? " selected" : "")
              }
              key={key}
              onClick={() => {
                setStatus(key);
                setPage(1);
              }}
            >
              {label}
              <span>
                {loading || error
                  ? "—"
                  : rows.filter(r => matchesStatus(r, key)).length}
              </span>
            </button>
          ))}
        </div>

        <div className="ad-toolbar">
          <div className="ad-search">
            <input
              aria-label="Search payments"
              placeholder="Search order, booking, customer or transaction…"
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            aria-label="Payment mode"
            value={mode}
            onChange={e => {
              setMode(e.target.value);
              setPage(1);
            }}
          >
            <option value="ALL">All payment modes</option>
            <option value="UNPAID">Not paid</option>

            {modes.map(value => (
              <option key={value} value={value}>
                {modeLabel(value)}
              </option>
            ))}
          </select>

          <span className="ad-result-count">
            {loading
              ? "Loading…"
              : error
              ? "Unavailable"
              : visible.length + " records"}
          </span>
        </div>

        <div className="ad-table-wrap">
          <table className="ad-table fin-table">
            <thead>
              <tr>
                {[
                  "Booking / service",
                  "Customer / contractor",
                  "Payment",
                  "Commission",
                  "Contractor amount",
                  "Settlement",
                  "Action",
                ].map(label => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>

            <tbody>
              {!pageRows.length ? (
                <tr>
                  <td colSpan={7} className="ad-empty">
                    {loading
                      ? "Loading finance records…"
                      : error
                      ? "Finance records unavailable. Refresh to retry."
                      : "No matching payment records."}
                  </td>
                </tr>
              ) : (
                pageRows.map(r => (
                  <tr key={r.id}>
                    <td>
                      <b>{ref(r)}</b>
                      {orderRef(r) && <small>{orderRef(r)}</small>}
                      <small>{r.service_name || "—"}</small>
                    </td>

                    <td>
                      <b>{r.customer_name || "—"}</b>
                      <small>
                        {r.contractor_name || "Unassigned"}
                      </small>
                    </td>

                    <td>
                      <b>{amount(r.amount)}</b>
                        <small>{modeLabel(r.payment_mode, r.gateway_mode)}</small>
                      <PaymentBadge row={r} />
                    </td>

                    <td>{amount(r.commission)}</td>

                    <td>{amount(r.provider_amount)}</td>

                    <td>
                      <SettlementBadge row={r} />
                      {r.payout_reference && <small>{r.payout_reference}</small>}

                      {ratingReady(r) && (
                        <small>Rating {r.rating}/5</small>
                      )}
                    </td>

                    <td>
                      <div className="fin-table-actions">
                        <button onClick={() => setSelectedId(r.id)}>
                          View details
                        </button>

                        {matchesStatus(r, "READY") && r.payment_mode === "RAZORPAY" && !r.contractor_route_ready && (
                          <small>{!r.contractor_id ? "Assign contractor" : r.contractor_route_status === "NOT_LINKED" ? "Waiting for contractor bank setup" : !r.contractor_route_admin_approved ? "Waiting for admin approval" : "Waiting for Razorpay verification"}</small>
                        )}
                        {matchesStatus(r, "READY") && (
                          <button
                            className="ad-primary"
                            disabled={busy || loading || (r.payment_mode === "RAZORPAY" && !r.contractor_route_ready)}
                            onClick={() => settle(r.id)}
                          >
                            {r.payment_mode === "RAZORPAY"
                              ? (r.mock_mode ? "Run mock contractor payout" : "Transfer contractor pending dues")
                              : "Demo settle"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          total={visible.length}
          page={currentPage}
          pageSize={pageSize}
          setPage={setPage}
          setPageSize={setPageSize}
        />
      </section>

      {selected && (
        <PaymentDetails
          row={selected}
          close={() => setSelectedId(null)}
          settle={settle}
          busy={busy}
        />
      )}
    </div>
  );
}
