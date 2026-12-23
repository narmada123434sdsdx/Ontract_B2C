import React from "react";
import AdminIcon from "./AdminIcon";

const groups = [
  [
    "OVERVIEW",
    [
      ["Dashboard", "dashboard"],
      ["Bookings", "booking"],
      ["Complaints", "security"],
    ],
  ],
  [
    "MARKETPLACE",
    [
      ["Customers", "users"],
      ["Services", "services"],
      ["Categories", "category"],
      ["Contractors", "contractor"],
      ["Applications", "applications"],
    ],
  ],
  ["CUSTOMER EXPERIENCE", [["Homepage", "dashboard"]]],
  [
    "BUSINESS",
    [
      ["Finance", "finance"],
      ["Admins", "security"],
    ],
  ],
];

export default function AdminSidebar({ sections, section, busy, route }) {
  return (
    <aside className="ad-sidebar">
      <div className="ad-brand">
        <span className="ad-brand-mark">o.</span>

        <div className="ad-logo">
          ontract<span>.</span>
          <small>ADMIN PORTAL</small>
        </div>
      </div>

      <nav aria-label="Administration">
        {groups.map(([label, items]) => (
          <div className="ad-nav-group" key={label}>
            <div className="ad-nav-label">{label}</div>

            {items
              .filter(([name]) => sections.includes(name))
              .map(([name, icon]) => (
                <button
                  key={name}
                  className={name === section ? "active" : ""}
                  aria-current={name === section ? "page" : undefined}
                  disabled={busy}
                  onClick={() => route(name)}
                >
                  <AdminIcon name={icon} />
                  <span>{name}</span>
                </button>
              ))}
          </div>
        ))}
      </nav>

      <div className="ad-sidebar-bottom">
        <a className="ad-site" href="/">
          Customer website
          <span aria-hidden="true"> ↗</span>
        </a>

        <small>Ontract B2C · Administration</small>
      </div>
    </aside>
  );
}
