import React from "react";

import HeroSection from "../components/HeroSection";
import ServiceCard from "../components/ServiceCard";
import PromotionalBanner from "../components/PromotionalBanner";
import CategoryServices from "./CategoryServices";


// =========================================================
// CUSTOMER SERVICE BROWSING
// =========================================================

export default function BrowseServices({
  search = "",
  setSearch,
  category = 0,
  setCategory,
  categories = [],
  banners = [],
  services = [],
  visible = [],
  loading,
  rupees,
  choose,
  catalogError = "",
  onRetry,
  addToCart,
  cartIds = [],
  removeFromCart,
  openCart,
  busy = false,
}) {
  const isFiltered = category !== 0 || Boolean(search.trim());

  const selectedCategory = categories.find((item) => String(item.id) === String(category));
  const featuredServices = isFiltered
    ? []
    : services
        .filter((service) => service.is_featured)
        .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.id - b.id);

  // =======================================================
  // CATALOG NAVIGATION
  // =======================================================

  function scrollToCatalog() {
    document.getElementById("catalog")?.scrollIntoView({
      behavior: "auto",
    });
  }

  function handleCategorySelect(categoryId) {
    setSearch("");
    setCategory(categoryId);
    if (categoryId && String(categoryId) !== "0") {
      window.scrollTo({ top: 0, behavior: "auto" });
    } else {
      scrollToCatalog();
    }
  }

  function clearFilters() {
    setCategory(0);
    setSearch("");
  }

  // =======================================================
  // DYNAMIC HOMEPAGE BANNER ACTIONS
  // =======================================================

  function handleBannerClick(banner) {
    if (banner.service_id) {
      const service = services.find((item) => item.id === banner.service_id);

      if (service) {
        setCategory(service.category?.id || 0);
        setSearch(service.name || "");
        window.scrollTo({ top: 0, behavior: "auto" });
        return;
      }
    }

    setSearch("");

    const targetCategory = categories.find(
      (item) => item.id === banner.category_id,
    );

    setCategory(targetCategory ? targetCategory.id : 0);

    scrollToCatalog();
  }

  // =======================================================
  // SHOPPING CART ACTION
  // =======================================================

  function handleAddToCart(service) {
    if (loading || catalogError) return;

    if (cartIds.includes(service.id)) return;

    addToCart(service);
  }

  // =======================================================
  // CUSTOMER HOMEPAGE
  // =======================================================

  if (selectedCategory) {
    const categoryServices = visible.filter((service) =>
      service.active !== false && String(service.category?.id) === String(selectedCategory.id)
    );
    const categoryBanner = banners.find((banner) =>
      banner.is_active !== false &&
      String(banner.placement || "HERO").toUpperCase() === "HERO" &&
      String(banner.category_id ?? banner.category?.id ?? banner.category) === String(selectedCategory.id)
    );

    return (
      <CategoryServices
        key={selectedCategory.id}
        category={selectedCategory}
        categoryBanner={categoryBanner}
        categoryServices={categoryServices}
        allServices={services}
        query={search.trim()}
        loading={loading}
        catalogError={catalogError}
        onRetry={onRetry}
        onBack={() => { clearFilters(); window.scrollTo({ top: 0, behavior: "auto" }); }}
        clearSearch={() => setSearch("")}
        rupees={rupees}
        cartIds={cartIds}
        addToCart={addToCart}
        removeFromCart={removeFromCart}
        openCart={openCart}
        busy={busy}
      />
    );
  }

  return (
    <div className="oc-homepage">
      {/* DYNAMIC HERO SECTION */}

      <HeroSection
        categories={categories}
        category={category}
        onCategorySelect={handleCategorySelect}
        loading={loading}
        banners={banners}
        onBannerClick={handleBannerClick}
      />

      {featuredServices.length > 0 && (
        <section className="oc-homepage-section oc-featured-services" aria-labelledby="oc-featured-heading">
          <div className="oc-section-heading">
            <div>
              <span className="oc-eyebrow">HANDPICKED FOR YOU</span>
              <h2 id="oc-featured-heading">Featured services</h2>
            </div>
            <span className="oc-section-count">{featuredServices.length} featured</span>
          </div>
          <div className="oc-services-grid">
            {featuredServices.map((service) => {
              const isInCart = cartIds.includes(service.id);
              return (
                <div key={service.id} className="oc-service-item">
                  <ServiceCard service={service} rupees={rupees} />
                  <button
                    type="button"
                    className="primary oc-add-to-cart"
                    disabled={loading || isInCart}
                    onClick={() => handleAddToCart(service)}
                  >
                    {isInCart ? "Added to cart" : "Add to cart"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* DYNAMIC PROMOTIONAL BANNERS */}

      <PromotionalBanner
        banners={banners}
        onBannerClick={handleBannerClick}
        onExplore={() => {
          clearFilters();
          scrollToCatalog();
        }}
      />

      {/* SERVICE CATALOG */}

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

        {/* ACTIVE SEARCH AND CATEGORY FILTERS */}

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

        {/* CATALOG LOADING STATE */}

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
        ) : /* CATALOG ERROR STATE */

        catalogError ? (
          <div className="oc-catalog-empty" role="alert">
            <h3>Unable to load services</h3>

            <p>{catalogError}</p>

            <button type="button" className="primary" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : /* EMPTY SERVICE CATALOG */

        visible.length === 0 ? (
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
          /* DYNAMIC SERVICE CARDS */

          <div className="oc-services-grid">
            {visible.map((service) => {
              const isInCart = cartIds.includes(service.id);

              return (
                <div
                  key={service.id}
                  className="oc-service-item"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    minWidth: 0,
                  }}
                >
                  <ServiceCard
                    service={service}
                    rupees={rupees}
                    onBook={choose}
                  />

                  {/* SHOPPING CART ACTION */}

                  <button
                    type="button"
                    className="primary oc-add-to-cart"
                    disabled={isInCart}
                    aria-label={
                      isInCart
                        ? service.name + " already in cart"
                        : "Add " + service.name + " to cart"
                    }
                    onClick={() => handleAddToCart(service)}
                    style={{
                      width: "100%",
                      minHeight: "42px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                    }}
                  >
                    {isInCart ? (
                      <>
                        <svg
                          width="19"
                          height="19"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m5 12 4 4L19 6" />
                        </svg>
                        Added to cart
                      </>
                    ) : (
                      <>
                        <svg
                          width="19"
                          height="19"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <circle cx="9" cy="21" r="1" />

                          <circle cx="20" cy="21" r="1" />

                          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                        </svg>
                        Add to cart
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* HOW ONTRACT WORKS */}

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
          {/* STEP 1 */}

          <article className="oc-step">
            <span className="oc-step-number">01</span>

            <h3>Choose your services</h3>

            <p>
              Explore available services and book individually or add multiple
              services to your cart.
            </p>
          </article>

          {/* STEP 2 */}

          <article className="oc-step">
            <span className="oc-step-number">02</span>

            <h3>Schedule your booking</h3>

            <p>
              Select an available date, time and provide your service address.
            </p>
          </article>

          {/* STEP 3 */}

          <article className="oc-step">
            <span className="oc-step-number">03</span>

            <h3>Get your service</h3>

            <p>Our team confirms your booking and assigns a contractor.</p>
          </article>

          {/* STEP 4 */}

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
