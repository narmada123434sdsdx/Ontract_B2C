import React from "react";
import CategoryGrid from "./CategoryGrid";
import ServiceImage from "./ServiceImage";

export default function HeroSection({
  categories = [],
  category = 0,
  onCategorySelect,
  loading = false,
  banners = [],
  onBannerClick,
}) {
  const heroBanners = banners
    .filter((banner) => banner.placement === "HERO" && banner.image_url)
    .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
    .slice(0, 3);

  return (
    <section
      className={"oc-hero" + (!heroBanners.length ? " oc-hero-no-banners" : "")}
      aria-labelledby="oc-hero-heading"
    >
      <div className="oc-hero-content">
        <span className="oc-eyebrow">HOME SERVICES, MADE SIMPLE</span>

        <h1 id="oc-hero-heading">
          Home services at
          <span> your doorstep.</span>
        </h1>

        <p className="oc-hero-description">
          Discover home services, explore clear pricing and schedule your next
          service at your convenience.
        </p>

        <div className="oc-hero-category-panel">
          <h2>What are you looking for?</h2>

          <CategoryGrid
            categories={categories}
            selectedCategory={category}
            onSelect={onCategorySelect}
            loading={loading}
          />
        </div>

        <div className="oc-hero-benefits">
          <span>✓ Easy booking</span>
          <span>✓ Clear pricing</span>
          <span>✓ Doorstep service</span>
        </div>
      </div>

      {heroBanners.length > 0 && (
        <div
          className={"oc-hero-gallery oc-hero-gallery-" + heroBanners.length}
        >
          {heroBanners.map((banner, index) => (
            <button
              key={banner.id}
              type="button"
              className={
                "oc-hero-photo " +
                (index === 0 ? "oc-hero-photo-main" : "oc-hero-photo-secondary")
              }
              onClick={() => onBannerClick?.(banner)}
              aria-label={banner.button_text || banner.title}
            >
              <ServiceImage
                src={banner.image_url}
                alt={banner.image_alt || banner.title}
                fallbackLabel={banner.title}
                priority={index === 0}
                width={1920}
                height={1080}
              />

              <div className="oc-hero-photo-caption">
                <h3>{banner.title}</h3>

                {banner.subtitle && <p>{banner.subtitle}</p>}

                {banner.button_text && (
                  <span className="oc-hero-banner-action">
                    {banner.button_text} →
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
