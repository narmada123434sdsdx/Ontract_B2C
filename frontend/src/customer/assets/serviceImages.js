
// Resolve image URLs provided by the backend.
export function resolveImageUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
        return null;
    }

    const imageUrl = value.trim();

    try {
        const url = new URL(
            imageUrl,
            window.location.origin
        );

        if (!["http:", "https:"].includes(url.protocol)) {
            return null;
        }

        // Route local Django media through the Vite proxy.
        if (
            import.meta.env.DEV &&
            ["localhost", "127.0.0.1"].includes(url.hostname) &&
            url.pathname.startsWith("/media/")
        ) {
            return url.pathname + url.search;
        }

        // Support production storage and CDN URLs.
        return url.href;

    } catch {
        return null;
    }
}


// Category image managed by admin.
export function getCategoryImage(category) {
    return resolveImageUrl(category?.image_url);
}


// Service image managed by admin.
// Use category image if the service has no image.
export function getServiceImage(service) {
    return (
        resolveImageUrl(service?.image_url) ||
        getCategoryImage(service?.category) ||
        null
    );
}


// Homepage hero image managed by admin.
export function getHeroImage(banner) {
    return resolveImageUrl(banner?.image_url);
}


// Promotional image managed by admin.
export function getBannerImage(banner) {
    return resolveImageUrl(banner?.image_url);
}
