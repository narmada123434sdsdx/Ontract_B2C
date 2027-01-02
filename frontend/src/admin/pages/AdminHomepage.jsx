import React, { useEffect, useState } from "react";
import api from "../adminApi";
import "../styles/homepageManagement.css";

const BANNER_API = "admin/homepage/banners/";

const initialForm = {
  title: "",
  subtitle: "",
  image_alt: "",
  placement: "HERO",
  category: "",
  service: "",
  button_text: "",
  display_order: 0,
  is_active: false,
  starts_at: "",
  ends_at: "",
};

function localDateTime(value) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);

  return local.toISOString().slice(0, 16);
}

function getBannerStatus(banner) {
  if (!banner.is_active) return "Draft";

  const now = Date.now();

  if (banner.ends_at && new Date(banner.ends_at).getTime() <= now) {
    return "Expired";
  }

  if (banner.starts_at && new Date(banner.starts_at).getTime() > now) {
    return "Scheduled";
  }

  return "Published";
}

function formatDate(value) {
  if (!value) return "Not configured";

  return new Date(value).toLocaleString("en-IN");
}

export default function AdminHomepage() {
  const [banners, setBanners] = useState([]);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");

  const [search, setSearch] = useState("");
  const [placementFilter, setPlacementFilter] = useState("ALL");

  const [statusFilter, setStatusFilter] = useState("ALL");

  const [editorOpen, setEditorOpen] = useState(false);

  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(initialForm);
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState("");

  async function load(silent = false) {
    if (!silent) setLoading(true);
    setError("");

    try {
      const [bannerData, categoryData, serviceData] = await Promise.all([
        api(BANNER_API),
        api("admin/categories/"),
        api("admin/services/"),
      ]);

      setBanners(bannerData);
      setCategories(categoryData);
      setServices(serviceData);
    } catch (err) {
      setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const handlePortalChange = () => { void load(true); };
    window.addEventListener("ontract:portal-data-changed", handlePortalChange);
    return () => window.removeEventListener("ontract:portal-data-changed", handlePortalChange);
  }, []);

  useEffect(() => {
    if (!image) {
      setPreview(editing?.image_url || "");
      return;
    }

    const url = URL.createObjectURL(image);

    setPreview(url);

    return () => URL.revokeObjectURL(url);
  }, [image, editing]);

  function changeField(name, value) {
    setForm((previous) => ({
      ...previous,
      [name]: value,
      ...(name === "category" && value ? { service: "" } : {}),
      ...(name === "service" && value ? { category: "" } : {}),
    }));
  }

  function openCreate() {
    setEditing(null);
    setForm({ ...initialForm });
    setImage(null);
    setFormError("");
    setSuccess("");
    setEditorOpen(true);
  }

  function openEdit(banner) {
    setEditing(banner);

    setForm({
      title: banner.title || "",
      subtitle: banner.subtitle || "",
      image_alt: banner.image_alt || "",
      placement: banner.placement || "HERO",
      category: banner.category?.id ?? banner.category ?? "",
      service: banner.service?.id ?? banner.service ?? "",
      button_text: banner.button_text || "",
      display_order: banner.display_order ?? 0,
      is_active: Boolean(banner.is_active),
      starts_at: localDateTime(banner.starts_at),
      ends_at: localDateTime(banner.ends_at),
    });

    setImage(null);
    setFormError("");
    setSuccess("");
    setEditorOpen(true);
  }

  function closeEditor() {
    if (saving) return;

    setEditorOpen(false);
    setEditing(null);
    setImage(null);
    setFormError("");
  }

  function selectImage(event) {
    const file = event.target.files?.[0];

    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      setFormError("Please select a JPEG, PNG or WebP photograph.");

      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setFormError("Image size must not exceed 5 MB.");
      event.target.value = "";
      return;
    }

    setFormError("");
    setImage(file);
  }

  async function saveBanner(event) {
    event.preventDefault();
    setFormError("");

    if (!form.title.trim()) {
      setFormError("Banner title is required.");
      return;
    }

    if (!image && !editing?.image_url) {
      setFormError("Please upload a banner photograph.");
      return;
    }

    if (
      form.starts_at &&
      form.ends_at &&
      new Date(form.ends_at) <= new Date(form.starts_at)
    ) {
      setFormError("Expiry date must be after the start date.");
      return;
    }

    if (form.category && form.service) {
      setFormError("Select either a category or a service.");
      return;
    }

    const data = new FormData();

    data.append("title", form.title.trim());
    data.append("subtitle", form.subtitle.trim());
    data.append("image_alt", form.image_alt.trim());
    data.append("placement", form.placement);
    data.append("category", form.category);
    data.append("service", form.service);
    data.append("button_text", form.button_text.trim());

    data.append("display_order", String(form.display_order));

    data.append("is_active", String(form.is_active));

    data.append(
      "starts_at",
      form.starts_at ? new Date(form.starts_at).toISOString() : "",
    );

    data.append(
      "ends_at",
      form.ends_at ? new Date(form.ends_at).toISOString() : "",
    );

    if (image) {
      data.append("image", image);
    }

    setSaving(true);

    try {
      await api(editing ? `${BANNER_API}${editing.id}/` : BANNER_API, data);

      setSuccess(
        editing
          ? "Banner updated successfully."
          : "Banner created successfully.",
      );

      setEditorOpen(false);
      setEditing(null);
      setImage(null);

      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleBanner(banner) {
    const nextActive = !banner.is_active;

    const confirmed = window.confirm(
      nextActive
        ? "Enable this banner on the customer homepage?"
        : "Deactivate this homepage banner?",
    );

    if (!confirmed) return;

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      await api(`${BANNER_API}${banner.id}/`, { is_active: nextActive });

      setSuccess(
        nextActive
          ? "Banner enabled successfully."
          : "Banner deactivated successfully.",
      );

      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const visibleBanners = banners.filter((banner) => {
    const matchesSearch = [banner.title, banner.subtitle, banner.placement]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase());

    const matchesPlacement =
      placementFilter === "ALL" || banner.placement === placementFilter;

    const matchesStatus =
      statusFilter === "ALL" || getBannerStatus(banner) === statusFilter;

    return matchesSearch && matchesPlacement && matchesStatus;
  });

  const publishedCount = banners.filter(
    (banner) => getBannerStatus(banner) === "Published",
  ).length;

  const draftCount = banners.filter((banner) => !banner.is_active).length;

  const scheduledCount = banners.filter(
    (banner) => getBannerStatus(banner) === "Scheduled",
  ).length;

  return (
    <section className="ah-page">
      <header className="ah-heading">
        <div>
          <div className="ah-eyebrow">CUSTOMER EXPERIENCE</div>

          <h1>Homepage management</h1>

          <p>
            Manage customer-facing photographs, homepage banners and promotional
            campaigns.
          </p>
        </div>

        <button
          className="ah-primary"
          onClick={openCreate}
          disabled={loading || saving}
        >
          + Add banner
        </button>
      </header>

      {error && (
        <div className="ah-error" role="alert">
          {error}

          <button onClick={load}>Retry</button>
        </div>
      )}

      {success && (
        <div className="ah-success" role="status">
          {success}

          <button onClick={() => setSuccess("")}>Dismiss</button>
        </div>
      )}

      <div className="ah-stats">
        {[
          ["Total banners", banners.length],
          ["Published", publishedCount],
          ["Drafts", draftCount],
          ["Scheduled", scheduledCount],
        ].map(([label, value]) => (
          <article className="ah-stat" key={label}>
            <span>{label}</span>
            <strong>{loading ? "..." : value}</strong>
          </article>
        ))}
      </div>

      <div className="ah-panel">
        <div className="ah-toolbar">
          <input
            aria-label="Search banners"
            placeholder="Search homepage banners..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />

          <select
            aria-label="Filter by placement"
            value={placementFilter}
            onChange={(event) => setPlacementFilter(event.target.value)}
          >
            <option value="ALL">All placements</option>
            <option value="HERO">Hero banners</option>
            <option value="PROMOTION">Promotional banners</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="ALL">All statuses</option>
            <option value="Published">Published</option>
            <option value="Draft">Draft</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Expired">Expired</option>
          </select>

          <button
            className="ah-secondary"
            onClick={load}
            disabled={loading || saving}
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="ah-empty" role="status">
            Loading homepage banners...
          </div>
        ) : error ? (
          <div className="ah-empty">Unable to load homepage data.</div>
        ) : visibleBanners.length === 0 ? (
          <div className="ah-empty">
            <h3>No banners found</h3>

            <p>
              {banners.length === 0
                ? "Create your first homepage banner."
                : "Try changing your search or filters."}
            </p>

            {banners.length === 0 && (
              <button className="ah-primary" onClick={openCreate}>
                Create first banner
              </button>
            )}
          </div>
        ) : (
          <div className="ah-banner-grid">
            {visibleBanners.map((banner) => {
              const status = getBannerStatus(banner);

              return (
                <article className="ah-banner-card" key={banner.id}>
                  <div className="ah-banner-image">
                    {banner.image_url ? (
                      <img
                        src={banner.image_url}
                        alt={banner.image_alt || banner.title}
                        loading="lazy"
                      />
                    ) : (
                      <div className="ah-image-placeholder">No photograph</div>
                    )}

                    <span className="ah-placement">
                      {banner.placement === "HERO" ? "Hero" : "Promotion"}
                    </span>
                  </div>

                  <div className="ah-card-body">
                    <div className="ah-card-title">
                      <h3>{banner.title}</h3>

                      <span className={"ah-status " + status.toLowerCase()}>
                        {status}
                      </span>
                    </div>

                    <p>{banner.subtitle || "No subtitle"}</p>

                    <dl className="ah-details">
                      <div>
                        <dt>Display order</dt>
                        <dd>{banner.display_order}</dd>
                      </div>

                      <div>
                        <dt>Button text</dt>
                        <dd>{banner.button_text || "-"}</dd>
                      </div>

                      <div>
                        <dt>Starts</dt>
                        <dd>{formatDate(banner.starts_at)}</dd>
                      </div>

                      <div>
                        <dt>Expires</dt>
                        <dd>{formatDate(banner.ends_at)}</dd>
                      </div>
                    </dl>

                    <div className="ah-card-actions">
                      <button
                        className="ah-secondary"
                        onClick={() => openEdit(banner)}
                        disabled={saving}
                      >
                        Edit banner
                      </button>

                      <button
                        className={
                          banner.is_active ? "ah-danger" : "ah-primary"
                        }
                        onClick={() => toggleBanner(banner)}
                        disabled={saving}
                      >
                        {banner.is_active ? "Deactivate" : "Enable"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {editorOpen && (
        <div className="ah-editor-panel">
          <div className="ah-editor-heading">
            <div>
              <h2>{editing ? "Edit banner" : "Create banner"}</h2>

              <p>Configure how this banner appears on the customer homepage.</p>
            </div>

            <button
              className="ah-secondary"
              onClick={closeEditor}
              disabled={saving}
            >
              Close
            </button>
          </div>

          <form onSubmit={saveBanner}>
            <fieldset disabled={saving}>
              <div className="ah-editor-grid">
                <div className="ah-upload-section">
                  <label htmlFor="ah-image">Banner photograph</label>

                  <div className="ah-preview">
                    {preview ? (
                      <img
                        src={preview}
                        alt={form.image_alt || "Banner preview"}
                      />
                    ) : (
                      <div className="ah-image-placeholder">
                        <strong>Upload a photograph</strong>
                        <span>Banner preview appears here</span>
                      </div>
                    )}
                  </div>

                  <input
                    id="ah-image"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={selectImage}
                  />

                  <small>
                    JPEG, PNG or WebP. Maximum 5 MB. Recommended landscape size:
                    1920 × 1080.
                  </small>

                  <label>
                    Image alternative text
                    <input
                      maxLength={200}
                      value={form.image_alt}
                      onChange={(event) =>
                        changeField("image_alt", event.target.value)
                      }
                      placeholder="Describe the photograph"
                    />
                  </label>
                </div>

                <div className="ah-form-fields">
                  <label>
                    Banner title *
                    <input
                      required
                      maxLength={150}
                      value={form.title}
                      onChange={(event) =>
                        changeField("title", event.target.value)
                      }
                      placeholder="Enter banner title"
                    />
                  </label>

                  <label>
                    Subtitle
                    <textarea
                      maxLength={300}
                      rows={3}
                      value={form.subtitle}
                      onChange={(event) =>
                        changeField("subtitle", event.target.value)
                      }
                    />
                  </label>

                  <div className="ah-form-row">
                    <label>
                      Placement
                      <select
                        value={form.placement}
                        onChange={(event) =>
                          changeField("placement", event.target.value)
                        }
                      >
                        <option value="HERO">Homepage hero</option>

                        <option value="PROMOTION">Promotional banner</option>
                      </select>
                    </label>

                    <label>
                      Display order
                      <input
                        type="number"
                        min={0}
                        max={2147483647}
                        step={1}
                        required
                        value={form.display_order}
                        onChange={(event) =>
                          changeField("display_order", event.target.value)
                        }
                      />
                    </label>
                  </div>

                  <label>
                    Link to category
                    <select
                      value={form.category}
                      onChange={(event) =>
                        changeField("category", event.target.value)
                      }
                    >
                      <option value="">No category</option>

                      {categories
                        .filter(
                          (category) =>
                            category.active ||
                            String(category.id) === String(form.category),
                        )
                        .map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                    </select>
                  </label>

                  <label>
                    Link to service
                    <select
                      value={form.service}
                      onChange={(event) =>
                        changeField("service", event.target.value)
                      }
                    >
                      <option value="">No service</option>

                      {services
                        .filter(
                          (service) =>
                            service.active ||
                            String(service.id) === String(form.service),
                        )
                        .map((service) => (
                          <option key={service.id} value={service.id}>
                            {service.name}
                          </option>
                        ))}
                    </select>
                  </label>

                  <small>
                    Select either a category or a service. Leave both empty for
                    a general campaign.
                  </small>

                  <label>
                    Button text
                    <input
                      maxLength={50}
                      value={form.button_text}
                      onChange={(event) =>
                        changeField("button_text", event.target.value)
                      }
                      placeholder="Explore services"
                    />
                  </label>

                  <div className="ah-form-row">
                    <label>
                      Start date and time
                      <input
                        type="datetime-local"
                        value={form.starts_at}
                        onChange={(event) =>
                          changeField("starts_at", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      Expiry date and time
                      <input
                        type="datetime-local"
                        value={form.ends_at}
                        onChange={(event) =>
                          changeField("ends_at", event.target.value)
                        }
                      />
                    </label>
                  </div>

                  <label className="ah-publish-option">
                    <input
                      type="checkbox"
                      checked={form.is_active}
                      onChange={(event) =>
                        changeField("is_active", event.target.checked)
                      }
                    />

                    <div>
                      <strong>Enable banner</strong>
                      <small>
                        Display on the customer homepage during its configured
                        schedule.
                      </small>
                    </div>
                  </label>
                </div>
              </div>

              {formError && (
                <div className="ah-error" role="alert">
                  {formError}
                </div>
              )}

              <div className="ah-editor-actions">
                <button
                  type="button"
                  className="ah-secondary"
                  onClick={closeEditor}
                >
                  Cancel
                </button>

                <button type="submit" className="ah-primary">
                  {saving
                    ? "Saving..."
                    : editing
                      ? "Save changes"
                      : "Create banner"}
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      )}
    </section>
  );
}
