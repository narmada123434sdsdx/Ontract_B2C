import React from "react";
import HeroSection from "../components/HeroSection";
import ServiceCard from "../components/ServiceCard";
import PromotionalBanner from "../components/PromotionalBanner";

export default function BrowseServices({
  search,
  setSearch,
  category,
  setCategory,
  categories,
  banners = [],
  services = [],
  visible,
  loading,
  rupees,
  choose,
  catalogError = "",
  onRetry,
}) {
  const isFiltered = category !== 0 || Boolean(search.trim());

  const selectedCategory = categories.find((item) => item.id === category);

  function scrollToCatalog() {
    document.getElementById("catalog")?.scrollIntoView({ behavior: "auto" });
  }

  function handleCategorySelect(categoryId) {
    setCategory(categoryId);
    scrollToCatalog();
  }

  function clearFilters() {
    setCategory(0);
    setSearch("");
  }

  function handleBannerClick(banner) {
    if (banner.service_id) {
      const service = services.find(
        (item) => item.id === banner.service_id
      );

      if (service) {
        choose(service);
        return;
      }
    }

    setSearch("");

    const targetCategory = categories.find(
      (item) => item.id === banner.category_id
    );

    setCategory(targetCategory ? targetCategory.id : 0);
    scrollToCatalog();
  }

  return (
    <div className="oc-homepage">
      <HeroSection
        categories={categories}
        category={category}
        onCategorySelect={handleCategorySelect}
        loading={loading}
        banners={banners}
        onBannerClick={handleBannerClick}
      />

      <PromotionalBanner
        banners={banners}
        onBannerClick={handleBannerClick}
        onExplore={() => {
          clearFilters();
          scrollToCatalog();
        }}
      />

      <section
        id="catalog"
        className="oc-homepage-section"
        aria-labelledby="oc-catalog-heading"
      >
        <div className="oc-section-heading">
          <div>
            <span className="oc-eyebrow">FIND THE RIGHT SERVICE</span>

            <h2 id="oc-catalog-heading">
              {search.trim()
                ? "Search results"
                : selectedCategory
                  ? selectedCategory.name
                  : "Explore home services"}
            </h2>
          </div>

          {!loading && !catalogError && (
            <span className="oc-section-count" aria-live="polite">
              {visible.length} {visible.length === 1 ? "service" : "services"}{" "}
              available
            </span>
          )}
        </div>

        {isFiltered && (
          <div className="oc-filter-summary">
            <div className="oc-filter-tags">
              {selectedCategory && <span>{selectedCategory.name}</span>}

              {search.trim() && <span>Search: {search.trim()}</span>}
            </div>

            <button type="button" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        )}

        {loading ? (
          <div
            className="oc-services-grid"
            role="status"
            aria-label="Loading services"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className="oc-service-skeleton"
                aria-hidden="true"
              >
                <div />
                <span />
                <span />
              </div>
            ))}
          </div>
        ) : catalogError ? (
          <div className="oc-catalog-empty" role="alert">
            <h3>Unable to load services</h3>

            <p>{catalogError}</p>

            <button type="button" className="primary" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="oc-catalog-empty">
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="6" />
              <path d="m15 15 6 6" />
            </svg>

            <h3>No services found</h3>

            <p>
              {isFiltered
                ? "Try another search or category."
                : "Services are currently unavailable."}
            </p>

            {isFiltered && (
              <button type="button" className="primary" onClick={clearFilters}>
                View all services
              </button>
            )}
          </div>
        ) : (
          <div className="oc-services-grid">
            {visible.map((service) => (
              <ServiceCard
                key={service.id}
                service={service}
                rupees={rupees}
                onBook={choose}
              />
            ))}
          </div>
        )}
      </section>

      <section
        className="oc-homepage-section oc-how-it-works"
        aria-labelledby="oc-how-heading"
      >
        <div className="oc-section-heading">
          <div>
            <span className="oc-eyebrow">SIMPLE AND CONVENIENT</span>

            <h2 id="oc-how-heading">How Ontract works</h2>
          </div>
        </div>

        <div className="oc-steps-grid">
          <article className="oc-step">
            <span className="oc-step-number">01</span>

            <h3>Choose a service</h3>

            <p>Explore available services and select what your home needs.</p>
          </article>

          <article className="oc-step">
            <span className="oc-step-number">02</span>

            <h3>Schedule your booking</h3>

            <p>Select your preferred date, time and service address.</p>
          </article>

          <article className="oc-step">
            <span className="oc-step-number">03</span>

            <h3>Get your service</h3>

            <p>Our team confirms your booking and assigns a contractor.</p>
          </article>

          <article className="oc-step">
            <span className="oc-step-number">04</span>

            <h3>Review your experience</h3>

            <p>
              Track your booking and share feedback after the service and
              payment process.
            </p>
          </article>
        </div>
      </section>
    </div>
  );
}
