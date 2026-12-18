import React from "react";
import ServiceImage from "./ServiceImage";
import { getCategoryImage } from "../assets/serviceImages";

export default function CategoryGrid({
  categories = [],
  selectedCategory = 0,
  onSelect,
  loading = false,
}) {
  if (loading) {
    return (
      <div
        className="oc-category-grid"
        role="status"
        aria-label="Loading service categories"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="oc-category-skeleton"
            aria-hidden="true"
          />
        ))}
      </div>
    );
  }

  if (!categories.length) {
    return (
      <p className="oc-empty-message">
        No service categories are currently available.
      </p>
    );
  }

  const allCategories = [{ id: 0, name: "All services" }, ...categories];

  return (
    <div
      className="oc-category-grid"
      role="group"
      aria-label="Service categories"
    >
      {allCategories.map((category) => {
        const isActive = selectedCategory === category.id;

        return (
          <button
            key={category.id}
            type="button"
            className={"oc-category-tile" + (isActive ? " is-active" : "")}
            aria-pressed={isActive}
            onClick={() => onSelect(category.id)}
          >
            <span className="oc-category-image">
              {category.id === 0 ? (
                <span className="oc-all-services-icon" aria-hidden="true">
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                    <rect x="14" y="14" width="7" height="7" rx="1.5" />
                  </svg>
                </span>
              ) : (
                <ServiceImage
                  src={getCategoryImage(category)}
                  fallbackLabel={category.name}
                  width={400}
                  height={400}
                />
              )}
            </span>

            <span className="oc-category-name">{category.name}</span>
          </button>
        );
      })}
    </div>
  );
}
