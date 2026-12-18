import React from "react";
import ServiceImage from "./ServiceImage";

export default function PromotionalBanner({
  banners = [],
  onBannerClick,
  onExplore,
}) {
  const banner = banners
    .filter((item) => item.placement === "PROMOTION" && item.image_url)
    .sort((a, b) => a.display_order - b.display_order || a.id - b.id)[0];

  if (!banner) {
    return null;
  }

  function handleExplore() {
    if (onBannerClick) {
      onBannerClick(banner);
    } else {
      onExplore?.();
    }
  }

  return (
    <section
      className="oc-promotional-banner has-photo"
      aria-labelledby="oc-promotion-heading"
    >
      <div className="oc-promotion-content">
        <span className="oc-promotion-label">DISCOVER ONTRACT</span>

        <h2 id="oc-promotion-heading">{banner.title}</h2>

        {banner.subtitle && <p>{banner.subtitle}</p>}

        <button
          type="button"
          className="oc-promotion-button"
          onClick={handleExplore}
        >
          {banner.button_text || "Explore services"}
          <span aria-hidden="true">→</span>
        </button>
      </div>

      <div className="oc-promotion-photo">
        <ServiceImage
          src={banner.image_url}
          alt={banner.image_alt || banner.title}
          fallbackLabel={banner.title}
          width={1920}
          height={1080}
        />
      </div>
    </section>
  );
}
