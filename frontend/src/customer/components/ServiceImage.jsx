import React, { useState } from "react";

export default function ServiceImage({
  src,
  alt = "",
  fallbackLabel = "Home services",
  className = "",
  priority = false,
  width = 800,
  height = 600,
}) {
  const [failedSrc, setFailedSrc] = useState(null);

  const canDisplay = Boolean(src) && failedSrc !== src;

  return (
    <div className={`oc-photo-frame ${className}`.trim()}>
      {canDisplay ? (
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <div className="oc-photo-fallback" aria-hidden="true">
          <span className="oc-photo-fallback-brand">ontract.</span>

          <span className="oc-photo-fallback-label">{fallbackLabel}</span>
        </div>
      )}
    </div>
  );
}
