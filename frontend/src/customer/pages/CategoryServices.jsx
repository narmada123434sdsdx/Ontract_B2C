import React from "react";
import ServiceImage from "../components/ServiceImage";
import { FavouriteButton } from "../components/CustomerFavourites";
import { getServiceImage } from "../assets/serviceImages";
import "../styles/category-services.css";

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const byOrder = (a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0);
const defaultPrice = (value) => "₹" + Number(value).toLocaleString("en-IN");

function imageOf(item) {
  const image = [item?.image_url, item?.imageUrl, item?.image].find(
    (value) => typeof value === "string" && value.trim()
  );
  if (!image) return "";
  return image.startsWith("catalog/") ? "/media/" + image : image;
}

function servicePhoto(service) {
  return service ? imageOf(service) || getServiceImage(service) || "" : "";
}

export default function CategoryServices({
  category, categoryBanner, categoryServices, allServices, query, loading,
  catalogError, onRetry, onBack, clearSearch, rupees, cartIds,
  addToCart, removeFromCart, openCart, busy = false,
}) {
  const categoryImage = imageOf(categoryBanner) || imageOf(category) ||
    servicePhoto(categoryServices[0] || allServices.find((service) => sameId(service.category?.id, category.id)));
  const cartItems = cartIds.map((id) => allServices.find((service) => sameId(id, service.id))).filter(Boolean);
  const total = cartItems.reduce((sum, service) => {
    const value = Number(service.price);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);

  function jumpToService(id) {
    const target = document.getElementById("och-service-" + id);
    if (!target) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    target.focus({ preventScroll: true });
  }

  return (
    <div className="oc-homepage och-category-page">
      <div className="och-category-breadcrumb">
        <button type="button" className="och-link" onClick={onBack}>
          <span aria-hidden="true">←</span> All categories
        </button>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{category.name}</span>
      </div>

      <section className={"och-category-hero" + (!categoryImage ? " och-category-hero-no-photo" : "")}>
        <div className="och-category-hero-copy">
          <h1>{category.name}</h1>
          {category.description && <p>{category.description}</p>}
          {!loading && !catalogError && (
            <span className="och-category-count">
              {categoryServices.length} {query ? "matching" : "available"} {categoryServices.length === 1 ? "service" : "services"}
            </span>
          )}
        </div>
        {categoryImage && (
          <div className="och-category-hero-photo">
            <ServiceImage src={categoryImage}
              fallbackLabel={categoryBanner?.image_alt || category.name}
              width={1200} height={600} />
          </div>
        )}
      </section>

      {!loading && !catalogError && categoryServices.length > 0 && (
        <section className="och-jump-section" aria-labelledby="och-jump-heading">
          <div className="och-heading"><h2 id="och-jump-heading">Choose a service</h2></div>
          <div className="och-jump-track">
            {categoryServices.map((service) => (
              <button key={service.id} type="button" className="och-jump-card"
                onClick={() => jumpToService(service.id)}>
                <div className="och-jump-photo">
                  <ServiceImage src={servicePhoto(service)} fallbackLabel={service.name}
                    width={280} height={200} />
                </div>
                <span>{service.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="och-category-layout">
        <section className="och-category-results" id="catalog" aria-labelledby="oc-catalog-heading">
          <div className="och-heading">
            <h2 id="oc-catalog-heading">{query ? "Search results in " + category.name : category.name + " services"}</h2>
            {!!query && <button type="button" className="och-link" onClick={clearSearch}>Show all</button>}
          </div>

          {loading ? (
            <div className="och-category-skeleton-rows" role="status" aria-label="Loading services">
              {[0, 1, 2].map((i) => (
                <div className="och-skeleton" aria-hidden="true" key={i}><div/><span/><span/></div>
              ))}
            </div>
          ) : catalogError ? (
            <div className="och-empty" role="alert">
              <h3>Unable to load services</h3><p>{catalogError}</p>
              {onRetry && <button type="button" className="och-solid" onClick={onRetry}>Try again</button>}
            </div>
          ) : !categoryServices.length ? (
            <div className="och-empty">
              <h3>No services found</h3>
              <p>{query ? "Try another search in this category." : "No services are currently available in this category."}</p>
              {query && <button type="button" className="och-solid" onClick={clearSearch}>Show all services</button>}
            </div>
          ) : (
            <div className="och-category-service-list">
              {categoryServices.map((service) => {
                const added = cartIds.some((id) => sameId(id, service.id));
                return (
                  <article id={"och-service-" + service.id} className="och-category-service"
                    key={service.id} tabIndex={-1}>
                    <div className="och-category-service-photo">
                      <ServiceImage src={servicePhoto(service)} fallbackLabel={service.name}
                        width={480} height={360} />
                    </div>
                    <div className="och-category-service-info">
                      <h3>{service.name}</h3>
                      <div className="och-category-service-meta">
                        <strong>{rupees(service.price)}</strong>
                        {Number(service.duration_minutes) > 0 && <span>{service.duration_minutes} min</span>}
                      </div>
                      {service.description && <p>{service.description}</p>}
                      {service.specifications && (
                        <details className="och-service-specifications">
                          <summary>What's included</summary>
                          <p>{service.specifications}</p>
                        </details>
                      )}
                      <div className="och-category-service-actions">
                        <FavouriteButton service={service} />
                        <button type="button" className={"och-add" + (added ? " och-added" : "")}
                          disabled={added || busy || !addToCart} onClick={() => addToCart(service)}
                          aria-label={added ? service.name + " already in cart" : "Add " + service.name + " to cart"}>
                          {added ? "✓ Added to cart" : "+ Add to cart"}
                        </button>
                        {added && removeFromCart && (
                          <button type="button" className="och-link och-remove-service"
                            onClick={() => removeFromCart(service.id)} disabled={busy}
                            aria-label={"Remove " + service.name + " from cart"}>Remove</button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="och-category-cart" aria-labelledby="och-category-cart-heading">
          <div className="och-category-cart-title">
            <h2 id="och-category-cart-heading">Your cart</h2>
            <span>{cartIds.length}</span>
          </div>
          {!cartIds.length ? (
            <p className="och-cart-empty">Add a service to start your booking.</p>
          ) : (
            <>
              <ul className="och-category-cart-items">
                {cartItems.map((service) => (
                  <li key={service.id}>
                    <div><strong>{service.name}</strong>
                      {removeFromCart && (
                        <button type="button" className="och-link" onClick={() => removeFromCart(service.id)}
                          disabled={busy} aria-label={"Remove " + service.name + " from cart"}>Remove</button>
                      )}
                    </div>
                    <strong>{rupees(service.price)}</strong>
                  </li>
                ))}
              </ul>
              {cartItems.length < cartIds.length && (
                <p className="och-cart-empty">{cartIds.length - cartItems.length} unavailable or loading service(s). Review in your cart.</p>
              )}
              <div className="och-cart-total"><span>Service subtotal</span><strong>{rupees(total)}</strong></div>
              {openCart && (
                <button type="button" className="och-solid och-category-view-cart" disabled={busy} onClick={openCart}>
                  View cart <span aria-hidden="true">→</span>
                </button>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

