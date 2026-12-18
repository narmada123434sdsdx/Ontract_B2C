import React, { useEffect, useRef, useState } from "react";

import api from "../adminApi";
import CatalogImageUpload from "./CatalogImageUpload";
import "../styles/admin-catalog.css";

const CATEGORY_DEFAULTS = {
  name: "",
  icon: "",
  description: "",
  display_order: 0,
  active: true,
};

const SERVICE_DEFAULTS = {
  name: "",
  category: "",
  description: "",
  specifications: "",
  price: "",
  commission_percent: 0,
  duration_minutes: 60,
  display_order: 0,
  active: false,
  is_featured: false,
};

const money = (value) =>
  Number(value).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });

export default function AdminCatalogManager({
  type,
  rows = [],
  categories = [],
  loading = false,
  error = "",
  reload,
}) {
  const isService = type === "services";

  const singular = isService ? "service" : "category";
  const title = isService ? "Services" : "Categories";

  const defaults = isService ? SERVICE_DEFAULTS : CATEGORY_DEFAULTS;

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");

  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(null);
  const [file, setFile] = useState(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");

  const dialogRef = useRef(null);
  const mounted = useRef(true);
  const savingRef = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (form && !dialogRef.current?.open) {
      dialogRef.current?.showModal();
    }
  }, [form]);

  function openForm(record = null) {
    setEditing(record);

    const initial = { ...defaults };

    if (record) {
      Object.keys(defaults).forEach((key) => {
        initial[key] = record[key] ?? defaults[key];
      });
    }

    setForm(initial);
    setFile(null);
    setFormError("");
    setSuccess("");
  }

  function closeForm() {
    if (savingRef.current) return;

    dialogRef.current?.close();

    setForm(null);
    setEditing(null);
    setFile(null);
    setFormError("");
  }

  function updateField(key, value) {
    setForm((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  async function save(event) {
    event.preventDefault();

    if (savingRef.current || !form) return;

    savingRef.current = true;
    setSaving(true);
    setFormError("");
    setSuccess("");

    try {
      const data = new FormData();

      Object.entries(form).forEach(([key, value]) => {
        data.append(key, String(value ?? ""));
      });

      if (file) {
        data.append("image", file);
      }

      const endpoint = `admin/${type}/` + (editing?.id ? `${editing.id}/` : "");

      await api(endpoint, data);

      if (!mounted.current) return;

      setSuccess(
        editing
          ? `${title.slice(0, -1)} updated successfully.`
          : `New ${singular} created successfully.`,
      );

      savingRef.current = false;
      closeForm();

      await reload();
    } catch (err) {
      if (mounted.current) {
        setFormError(err.message || "Unable to save record.");
      }
    } finally {
      savingRef.current = false;

      if (mounted.current) {
        setSaving(false);
      }
    }
  }

  const visibleRows = rows.filter((row) => {
    const query = search.trim().toLowerCase();

    const text = [row.name, row.description, row.category_name]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesSearch = text.includes(query);

    const matchesFilter =
      filter === "ALL" ||
      (filter === "ACTIVE" && row.active) ||
      (filter === "INACTIVE" && !row.active) ||
      (filter === "FEATURED" && row.is_featured);

    return matchesSearch && matchesFilter;
  });

  return (
    <section className="adc-page">
      <div className="adc-heading">
        <div>
          <span className="adc-eyebrow">CATALOG MANAGEMENT</span>

          <h1>{title}</h1>

          <p>
            {isService
              ? "Manage service photographs, pricing and customer visibility."
              : "Manage service categories and their appearance on the customer homepage."}
          </p>
        </div>

        <button
          className="adc-primary"
          disabled={loading || saving}
          onClick={() => openForm()}
        >
          + Add {singular}
        </button>
      </div>

      <div className="adc-summary">
        <div>
          <span>Total {title.toLowerCase()}</span>
          <strong>{loading ? "—" : rows.length}</strong>
        </div>

        <div>
          <span>Active</span>
          <strong>{loading ? "—" : rows.filter((r) => r.active).length}</strong>
        </div>

        <div>
          <span>With photographs</span>
          <strong>
            {loading ? "—" : rows.filter((r) => r.image_url).length}
          </strong>
        </div>

        {isService && (
          <div>
            <span>Featured</span>
            <strong>
              {loading ? "—" : rows.filter((r) => r.is_featured).length}
            </strong>
          </div>
        )}
      </div>

      {error && (
        <div className="adc-error" role="alert">
          {error}
          <button disabled={loading} onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {success && (
        <div className="adc-success" role="status">
          {success}
        </div>
      )}

      <div className="adc-toolbar">
        <input
          type="search"
          aria-label={`Search ${title.toLowerCase()}`}
          placeholder={`Search ${title.toLowerCase()}...`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <select
          aria-label="Filter catalog"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="ALL">All records</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>

          {isService && <option value="FEATURED">Featured</option>}
        </select>

        <button disabled={loading || saving} onClick={reload}>
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="adc-empty" role="status">
          Loading {title.toLowerCase()}...
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="adc-empty">
          No matching {title.toLowerCase()} found.
        </div>
      ) : (
        <div className="adc-grid">
          {visibleRows.map((row) => (
            <article className="adc-card" key={row.id}>
              <div className="adc-card-image">
                {row.image_url ? (
                  <img src={row.image_url} alt={row.name} loading="lazy" />
                ) : (
                  <div className="adc-no-image">No photograph uploaded</div>
                )}
              </div>

              <div className="adc-card-body">
                <div className="adc-card-status">
                  <span
                    className={
                      "adc-status " + (row.active ? "active" : "inactive")
                    }
                  >
                    {row.active ? "Active" : "Inactive"}
                  </span>

                  {isService && row.is_featured && (
                    <span className="adc-featured">Featured</span>
                  )}
                </div>

                <h3>{row.name}</h3>

                {isService && (
                  <span className="adc-muted">{row.category_name}</span>
                )}

                <p>{row.description || "No description added."}</p>

                {isService && (
                  <div className="adc-service-details">
                    <strong>{money(row.price)}</strong>
                    <span>{row.duration_minutes} min</span>
                    <span>{row.commission_percent}% commission</span>
                  </div>
                )}

                <div className="adc-card-footer">
                  <small>Display order: {row.display_order}</small>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => openForm(row)}
                  >
                    Edit details
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {form && (
        <dialog
          ref={dialogRef}
          className="adc-dialog"
          aria-labelledby="adc-dialog-title"
          onCancel={(event) => {
            event.preventDefault();
            closeForm();
          }}
        >
          <div className="adc-dialog-heading">
            <div>
              <h2 id="adc-dialog-title">
                {editing ? "Edit" : "Add"} {singular}
              </h2>

              <p>Configure your customer-facing catalog.</p>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={closeForm}
              aria-label="Close dialog"
            >
              ×
            </button>
          </div>

          <form onSubmit={save}>
            <fieldset disabled={saving}>
              <div className="adc-form-grid">
                <div className="adc-form-fields">
                  <label>
                    {isService ? "Service name" : "Category name"}

                    <input
                      required
                      maxLength={isService ? 120 : 80}
                      value={form.name}
                      onChange={(e) => updateField("name", e.target.value)}
                    />
                  </label>

                  {isService ? (
                    <label>
                      Category
                      <select
                        required
                        value={form.category}
                        onChange={(e) =>
                          updateField("category", e.target.value)
                        }
                      >
                        <option value="">Select category</option>

                        {categories.map((category) => (
                          <option
                            key={category.id}
                            value={category.id}
                            disabled={
                              !category.active &&
                              String(category.id) !== String(editing?.category)
                            }
                          >
                            {category.name}
                            {!category.active ? " (Inactive)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label>
                      Icon (optional)
                      <input
                        maxLength={20}
                        value={form.icon}
                        onChange={(e) => updateField("icon", e.target.value)}
                      />
                    </label>
                  )}

                  <label>
                    Description
                    <textarea
                      required={isService}
                      rows={4}
                      value={form.description}
                      onChange={(e) =>
                        updateField("description", e.target.value)
                      }
                    />
                  </label>

                  {isService && (
                    <>
                      <label>
                        Service specifications
                        <textarea
                          rows={3}
                          value={form.specifications}
                          onChange={(e) =>
                            updateField("specifications", e.target.value)
                          }
                        />
                      </label>

                      <div className="adc-field-row">
                        <label>
                          Price (INR)
                          <input
                            required
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.price}
                            onChange={(e) =>
                              updateField("price", e.target.value)
                            }
                          />
                        </label>

                        <label>
                          Duration (minutes)
                          <input
                            required
                            type="number"
                            min="1"
                            step="1"
                            value={form.duration_minutes}
                            onChange={(e) =>
                              updateField("duration_minutes", e.target.value)
                            }
                          />
                        </label>
                      </div>

                      <label>
                        Platform commission (%)
                        <input
                          required
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={form.commission_percent}
                          onChange={(e) =>
                            updateField("commission_percent", e.target.value)
                          }
                        />
                      </label>
                    </>
                  )}

                  <label>
                    Display order
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={form.display_order}
                      onChange={(e) =>
                        updateField("display_order", e.target.value)
                      }
                    />
                  </label>

                  <label className="adc-checkbox">
                    <input
                      type="checkbox"
                      checked={form.active}
                      onChange={(e) => updateField("active", e.target.checked)}
                    />
                    Visible to customers
                  </label>

                  {isService && (
                    <label className="adc-checkbox">
                      <input
                        type="checkbox"
                        checked={form.is_featured}
                        onChange={(e) =>
                          updateField("is_featured", e.target.checked)
                        }
                      />
                      Featured service
                    </label>
                  )}
                </div>

                <div className="adc-form-media">
                  <h3>Catalog photograph</h3>

                  <CatalogImageUpload
                    existingImage={editing?.image_url}
                    file={file}
                    onChange={setFile}
                    disabled={saving}
                  />

                  <p className="adc-muted">
                    Photographs are automatically optimized by the backend
                    before storage.
                  </p>
                </div>
              </div>
            </fieldset>

            {formError && (
              <div className="adc-error" role="alert">
                {formError}
              </div>
            )}

            <div className="adc-dialog-actions">
              <button type="button" disabled={saving} onClick={closeForm}>
                Cancel
              </button>

              <button type="submit" className="adc-primary" disabled={saving}>
                {saving ? "Saving..." : "Save " + singular}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
