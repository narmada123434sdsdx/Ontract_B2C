import React from "react";
import ServiceImage from "./ServiceImage";
import { getServiceImage } from "../assets/serviceImages";

export default function ServiceCard({
  service,
  rupees,
  onBook,
  imageUrl = "",
}) {
  if (!service) return null;

  const categoryName = service.category?.name || "Home service";

  const resolvedImage = imageUrl || getServiceImage(service);

  return (
    <article className="oc-service-card">
      <div className="oc-service-media">
        <ServiceImage
          src={resolvedImage}
          fallbackLabel={categoryName}
          width={800}
          height={600}
        />

        <span className="oc-service-category">{categoryName}</span>
      </div>

      <div className="oc-service-content">
        <h3>{service.name}</h3>

        <div className="oc-service-meta">
          <span className="oc-duration">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            {service.duration_minutes} min
          </span>

          <span>Doorstep service</span>
        </div>

        {service.description && (
          <p className="oc-service-description">{service.description}</p>
        )}

        {service.specifications && (
          <div className="oc-service-includes">
            <strong>Includes</strong>

            <p>{service.specifications}</p>
          </div>
        )}

        <div className="oc-service-card-bottom">
          <div className="oc-service-price">
            <small>Service price</small>

            <strong>{rupees(service.price)}</strong>
          </div>

          <button
            type="button"
            className="oc-book-button"
            aria-label={`Book ${service.name}`}
            onClick={() => onBook(service)}
          >
            Book now
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </article>
  );
}
